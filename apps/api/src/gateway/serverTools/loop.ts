import {
	observeChatStream,
	terminalForChatResponse,
} from "#gateway/streamLifecycle.ts";
import type { ChatExecResult } from "#gateway/executor.ts";
import type { Usage } from "#core/usage.ts";
import { randomUUID } from "node:crypto";

import {
	GATEWAY_SERVER_TOOL_ID_PREFIX,
	type CanonicalServerToolCall,
	serverToolCallText,
} from "#core/serverTools.ts";

import type {
	CanonicalChatStreamChunk,
	CanonicalChatResponse,
	CanonicalFinishReason,
	CanonicalChatRequest,
	CanonicalMessage,
} from "#core/canonical.ts";

import { type ServerToolInput, ServerToolError } from "./engine.ts";

import type { GatewayServerTool } from "./resolve.ts";

/** How long one gateway-run tool call may take before the model is told it was unavailable. */
const CALL_TIMEOUT_MS = 30_000;

export interface ServerToolLoopOptions {
	request: CanonicalChatRequest;
	gateway: GatewayServerTool[];
	maxRounds: number;
	signal: AbortSignal;
	/** One model round on the same deployment. */
	execute: (request: CanonicalChatRequest) => Promise<ChatExecResult>;
}

interface ModelCall {
	id: string;
	name: string;
	arguments: string;
}

/* ------------------------------------------------------------------ usage */

function sum(left?: number, right?: number): number | undefined {
	return left === undefined && right === undefined
		? undefined
		: (left ?? 0) + (right ?? 0);
}

/** Every round is a request of its own: its tokens add up, as the provider bills them. */
export function addUsage(
	left: Usage | null,
	right: Usage | null,
): Usage | null {
	if (left === null) {
		return right;
	}
	if (right === null) {
		return left;
	}
	const out: Usage = {
		...right,
		promptTokens: left.promptTokens + right.promptTokens,
		completionTokens: left.completionTokens + right.completionTokens,
		totalTokens: left.totalTokens + right.totalTokens,
	};
	for (const key of [
		"cacheReadTokens",
		"cacheWriteTokens",
		"reasoningTokens",
		"providerCostCents",
		"delegatedCostCents",
	] as const) {
		const value = sum(left[key], right[key]);
		if (value !== undefined) {
			out[key] = value;
		}
	}
	if (left.serverToolCalls || right.serverToolCalls) {
		const calls = { ...left.serverToolCalls };
		for (const [kind, count] of Object.entries(right.serverToolCalls ?? {})) {
			calls[kind] = (calls[kind] ?? 0) + count;
		}
		out.serverToolCalls = calls;
	}
	if (left.estimated || right.estimated) {
		out.estimated = true;
	}
	return out;
}

/** The gateway's own calls in usage: counted per kind, priced by the engine's rate. */
function withGatewayCalls(
	usage: Usage | null,
	calls: CanonicalServerToolCall[],
	byKind: ReadonlyMap<string, GatewayServerTool>,
): Usage | null {
	const billed = calls.filter((call) => call.error === undefined);
	if (usage === null || billed.length === 0) {
		return usage;
	}
	const counts: Record<string, number> = {};
	let cents = 0;
	for (const call of billed) {
		counts[call.kind] = (counts[call.kind] ?? 0) + 1;
		cents += byKind.get(call.kind)?.engine.centsPerCall ?? 0;
	}
	return addUsage(usage, {
		promptTokens: 0,
		completionTokens: 0,
		totalTokens: 0,
		serverToolCalls: counts,
		...(cents > 0 ? { delegatedCostCents: cents } : {}),
	});
}

/* -------------------------------------------------------------- execution */

function inputFor(
	gateway: GatewayServerTool,
	args: string,
): ServerToolInput | ServerToolError {
	let parsed: unknown;
	try {
		parsed = JSON.parse(args.length > 0 ? args : "{}");
	} catch {
		return new ServerToolError("invalid_tool_input", "arguments are not JSON");
	}
	const record = (parsed ?? {}) as Record<string, unknown>;
	const field = {
		web_search: "query",
		web_fetch: "url",
		code_execution: "code",
	}[gateway.tool.kind];
	const value = record[field];
	if (typeof value !== "string" || value.trim().length === 0) {
		return new ServerToolError("invalid_tool_input", `${field} is required`);
	}
	switch (gateway.tool.kind) {
		case "web_search":
			return { kind: "web_search", query: value };
		case "web_fetch":
			return { kind: "web_fetch", url: value };
		case "code_execution":
			return { kind: "code_execution", code: value };
		default:
			return new ServerToolError("invalid_tool_input", "unknown tool");
	}
}

async function runCall(
	call: ModelCall,
	gateway: GatewayServerTool,
	uses: Map<string, number>,
	signal: AbortSignal,
): Promise<CanonicalServerToolCall> {
	const base = {
		id: `${GATEWAY_SERVER_TOOL_ID_PREFIX}${randomUUID().replaceAll("-", "")}`,
		kind: gateway.tool.kind,
		name: gateway.tool.name,
		executedBy: "gateway" as const,
	};
	const input = inputFor(gateway, call.arguments);
	if (input instanceof ServerToolError) {
		return {
			...base,
			input: {},
			error: { code: input.code, message: input.message },
		};
	}
	const { kind: _, ...visibleInput } = input;
	const used = (uses.get(gateway.functionName) ?? 0) + 1;
	uses.set(gateway.functionName, used);
	if (gateway.tool.maxUses !== undefined && used > gateway.tool.maxUses) {
		return {
			...base,
			input: visibleInput,
			error: { code: "max_uses_exceeded" },
		};
	}
	try {
		const result = await gateway.engine.run(input, {
			tool: gateway.tool,
			signal: AbortSignal.any([signal, AbortSignal.timeout(CALL_TIMEOUT_MS)]),
		});
		return { ...base, input: visibleInput, result };
	} catch (error) {
		if (signal.aborted) {
			throw error;
		}
		return {
			...base,
			input: visibleInput,
			error:
				error instanceof ServerToolError
					? { code: error.code, message: error.message }
					: { code: "unavailable" },
		};
	}
}

/* --------------------------------------------------------------- requests */

function withoutGatewayFunctions(
	req: CanonicalChatRequest,
	names: ReadonlySet<string>,
): CanonicalChatRequest {
	const next: CanonicalChatRequest = { ...req };
	const tools = req.tools?.filter((tool) => !names.has(tool.name));
	if (tools && tools.length > 0) {
		next.tools = tools;
	} else {
		delete next.tools;
	}
	if (req.messagesTransport?.rawTools) {
		next.messagesTransport = {
			...req.messagesTransport,
			rawTools: req.messagesTransport.rawTools.filter(
				(tool) => !names.has(String(tool.name)),
			),
		};
	}
	if (req.responsesTransport?.rawTools) {
		next.responsesTransport = {
			...req.responsesTransport,
			rawTools: req.responsesTransport.rawTools.filter(
				(tool) => !(tool.type === "function" && names.has(String(tool.name))),
			),
		};
	}
	return next;
}

/** The conversation with one round of gateway-run calls and their results appended. */
function nextRound(
	req: CanonicalChatRequest,
	round: {
		content: string;
		reasoning: string;
		providerFields?: Record<string, unknown>;
	},
	calls: ModelCall[],
	results: CanonicalServerToolCall[],
): CanonicalChatRequest {
	const assistant: CanonicalMessage = {
		role: "assistant",
		content: round.content.length > 0 ? round.content : null,
		toolCalls: calls.map((call) => ({ ...call })),
	};
	const fields =
		round.providerFields ??
		(round.reasoning.length > 0
			? { chat: { reasoning_content: round.reasoning } }
			: undefined);
	if (fields !== undefined) {
		assistant.providerFields = fields;
	}
	const outputs: CanonicalMessage[] = calls.map((call, index) => ({
		role: "tool",
		toolCallId: call.id,
		name: call.name,
		content: results[index] ? serverToolCallText(results[index]) : "",
	}));
	const next: CanonicalChatRequest = {
		...req,
		messages: [...req.messages, assistant, ...outputs],
	};
	// A Responses request sent as raw items reads its history from them, not from `messages`.
	const rawInput = req.responsesTransport?.rawInput;
	if (rawInput !== undefined) {
		next.responsesTransport = {
			...req.responsesTransport,
			rawInput: [
				...rawInput,
				...(round.content.length > 0
					? [
							{
								type: "message",
								role: "assistant",
								content: [{ type: "output_text", text: round.content }],
							},
						]
					: []),
				...calls.map((call) => ({
					type: "function_call",
					call_id: call.id,
					name: call.name,
					arguments: call.arguments,
				})),
				...calls.map((call, index) => ({
					type: "function_call_output",
					call_id: call.id,
					output: results[index] ? serverToolCallText(results[index]) : "",
				})),
			],
		};
	}
	return next;
}

/* ------------------------------------------------------------------- loop */

/**
 * Runs the model with the gateway's function tools and executes the calls it makes to them,
 * round after round on the same deployment, until the model answers or calls a client tool. The
 * client sees one response: the text of every round, the server tool calls in between (rendered in
 * its wire's form), its own tool calls, and the usage of all rounds together. The last round is
 * offered no gateway tools, so the model has to answer with what it found.
 */
export async function runServerToolLoop(
	options: ServerToolLoopOptions,
): Promise<ChatExecResult> {
	const byName = new Map(
		options.gateway.map((tool) => [tool.functionName, tool]),
	);
	const byKind = new Map(options.gateway.map((tool) => [tool.tool.kind, tool]));
	const maxRounds = Math.max(1, options.maxRounds);
	const requestFor = (req: CanonicalChatRequest, round: number) =>
		round >= maxRounds - 1
			? withoutGatewayFunctions(req, new Set(byName.keys()))
			: req;
	const first = await options.execute(requestFor(options.request, 0));
	const uses = new Map<string, number>();
	const run = (calls: ModelCall[]) =>
		Promise.all(
			calls.map((call) => {
				const gateway = byName.get(call.name);
				if (gateway === undefined) {
					throw new Error(`No gateway tool named ${call.name}`);
				}
				return runCall(call, gateway, uses, options.signal);
			}),
		);
	if (first.kind === "json") {
		return jsonLoop(first, options, {
			byName,
			byKind,
			maxRounds,
			requestFor,
			run,
		});
	}
	const observed = observeChatStream(
		streamLoop(first, options, { byName, byKind, maxRounds, requestFor, run }),
	);
	return {
		kind: "stream",
		chunks: observed.items,
		observation: observed.observation,
	};
}

interface LoopState {
	byName: ReadonlyMap<string, GatewayServerTool>;
	byKind: ReadonlyMap<string, GatewayServerTool>;
	maxRounds: number;
	requestFor: (
		req: CanonicalChatRequest,
		round: number,
	) => CanonicalChatRequest;
	run: (calls: ModelCall[]) => Promise<CanonicalServerToolCall[]>;
}

async function jsonLoop(
	first: Extract<ChatExecResult, { kind: "json" }>,
	options: ServerToolLoopOptions,
	state: LoopState,
): Promise<ChatExecResult> {
	let result: ChatExecResult = first;
	let req = options.request;
	let usage: Usage | null = null;
	const texts: string[] = [];
	const reasonings: string[] = [];
	const serverCalls: CanonicalServerToolCall[] = [];
	for (let round = 0; ; round++) {
		if (result.kind !== "json") {
			throw new Error("A JSON request returned a stream");
		}
		const { response } = result;
		usage = addUsage(usage, response.usage);
		const [choice] = response.choices;
		const message = choice?.message;
		if (message?.content) {
			texts.push(message.content);
		}
		if (message?.reasoning) {
			reasonings.push(message.reasoning);
		}
		const calls = message?.toolCalls ?? [];
		const internal = calls.filter((call) => state.byName.has(call.name));
		const client = calls.filter((call) => !state.byName.has(call.name));
		const executed = internal.length > 0 ? await state.run(internal) : [];
		serverCalls.push(...executed);
		if (
			internal.length === 0 ||
			client.length > 0 ||
			round + 1 >= state.maxRounds
		) {
			const final: CanonicalChatResponse = {
				...response,
				usage:
					withGatewayCalls(usage, serverCalls, state.byKind) ?? response.usage,
				choices: [
					{
						...(choice ?? { index: 0, finishReason: "stop" }),
						finishReason:
							client.length > 0
								? "tool_calls"
								: (choice?.finishReason ?? "stop"),
						message: {
							...(message ?? { role: "assistant" }),
							role: "assistant",
							content: texts.length > 0 ? texts.join("\n\n") : null,
							...(reasonings.length > 0
								? { reasoning: reasonings.join("\n\n") }
								: {}),
							...(client.length > 0 ? { toolCalls: client } : {}),
							...(serverCalls.length > 0
								? { serverToolCalls: serverCalls }
								: {}),
						},
					},
				],
			};
			if (client.length === 0 && final.choices[0]) {
				delete final.choices[0].message.toolCalls;
			}
			return {
				kind: "json",
				response: final,
				terminal: terminalForChatResponse(final),
				...(result.diagnostics ? { diagnostics: result.diagnostics } : {}),
			};
		}
		req = nextRound(
			req,
			{
				content: message?.content ?? "",
				reasoning: message?.reasoning ?? "",
				...(message?.providerFields
					? { providerFields: message.providerFields }
					: {}),
			},
			internal,
			executed,
		);
		result = await options.execute(state.requestFor(req, round + 1));
	}
}

async function* streamLoop(
	first: Extract<ChatExecResult, { kind: "stream" }>,
	options: ServerToolLoopOptions,
	state: LoopState,
): AsyncGenerator<CanonicalChatStreamChunk> {
	let result: ChatExecResult = first;
	let req = options.request;
	let usage: Usage | null = null;
	let clientIndex = 0;
	const serverCalls: CanonicalServerToolCall[] = [];
	let last:
		| Pick<CanonicalChatStreamChunk, "id" | "created" | "model">
		| undefined;
	for (let round = 0; ; round++) {
		if (result.kind !== "stream") {
			throw new Error("A streaming request returned JSON");
		}
		const pending = new Map<
			number,
			ModelCall & { internal: boolean; client?: number }
		>();
		let content = "";
		let reasoning = "";
		let finish: CanonicalFinishReason | null = null;
		let roundUsage: Usage | null = null;
		for await (const chunk of result.chunks) {
			last = { id: chunk.id, created: chunk.created, model: chunk.model };
			if (chunk.usage) {
				roundUsage = chunk.usage;
			}
			const choices: CanonicalChatStreamChunk["choices"] = [];
			for (const choice of chunk.choices) {
				if (choice.finishReason !== null) {
					finish = choice.finishReason;
				}
				const delta = { ...choice.delta };
				content += delta.content ?? "";
				reasoning += delta.reasoning ?? "";
				if (delta.toolCalls) {
					const forwarded: NonNullable<typeof delta.toolCalls> = [];
					for (const call of delta.toolCalls) {
						let entry = pending.get(call.index);
						if (entry === undefined) {
							const name = call.name ?? "";
							entry = {
								id: call.id ?? "",
								name,
								arguments: "",
								internal: state.byName.has(name),
							};
							if (!entry.internal) {
								entry.client = clientIndex++;
							}
							pending.set(call.index, entry);
						}
						entry.id ||= call.id ?? "";
						entry.arguments += call.arguments ?? "";
						if (!entry.internal) {
							forwarded.push({ ...call, index: entry.client ?? call.index });
						}
					}
					if (forwarded.length > 0) {
						delta.toolCalls = forwarded;
					} else {
						delete delta.toolCalls;
					}
				}
				choices.push({ ...choice, delta, finishReason: null });
			}
			const { usage: _, ...rest } = chunk;
			const out: CanonicalChatStreamChunk = { ...rest, choices };
			if (choices.some((choice) => Object.keys(choice.delta).length > 0)) {
				yield out;
			}
		}
		usage = addUsage(usage, roundUsage);
		const calls = [...pending.values()];
		const internal = calls.filter((call) => call.internal);
		const hasClient = calls.some((call) => !call.internal);
		const executed = internal.length > 0 ? await state.run(internal) : [];
		serverCalls.push(...executed);
		for (const call of executed) {
			yield {
				...(last ?? { id: "", created: 0, model: "" }),
				choices: [
					{ index: 0, delta: { serverToolCall: call }, finishReason: null },
				],
			};
		}
		if (internal.length === 0 || hasClient || round + 1 >= state.maxRounds) {
			yield {
				...(last ?? { id: "", created: 0, model: "" }),
				choices: [
					{
						index: 0,
						delta: {},
						finishReason: hasClient ? "tool_calls" : (finish ?? "stop"),
					},
				],
				usage: withGatewayCalls(usage, serverCalls, state.byKind),
			};
			return;
		}
		req = nextRound(req, { content, reasoning }, internal, executed);
		result = await options.execute(state.requestFor(req, round + 1));
	}
}
