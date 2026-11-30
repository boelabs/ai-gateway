import type { DeploymentCandidate } from "#gateway/deploymentCandidates.ts";
import { messagesRequestSchema } from "#contracts/anthropic/messages.ts";
import { azurefoundryAdapter } from "#adapters/azurefoundry/index.ts";
import { anthropicAdapter } from "#adapters/anthropic/index.ts";
import { observeChatStream } from "#gateway/streamLifecycle.ts";
import type { ChatExecResult } from "#gateway/executor.ts";
import { resolveModelMetadata } from "#catalog/index.ts";
import { resolveServerTools } from "./resolve.ts";
import { runServerToolLoop } from "./loop.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

import {
	canonicalChunksToMessagesEvents,
	canonicalToMessagesResponse,
	messagesRequestToCanonical,
} from "#contracts/anthropic/messagesRender.ts";

import type {
	CanonicalChatStreamChunk,
	CanonicalChatResponse,
	CanonicalChatRequest,
} from "#core/canonical.ts";

import {
	type ServerToolsRuntime,
	type ServerToolEngine,
	ServerToolError,
} from "./engine.ts";

const kimi = {
	adapter: azurefoundryAdapter,
	meta: resolveModelMetadata("azurefoundry", "Kimi-K3.1-Pro"),
} satisfies Pick<DeploymentCandidate, "adapter" | "meta">;
const claude = {
	adapter: anthropicAdapter,
	meta: resolveModelMetadata("anthropic", "claude-fable-5-2"),
} satisfies Pick<DeploymentCandidate, "adapter" | "meta">;

const queries: string[] = [];
const search: ServerToolEngine = {
	kind: "web_search",
	key: "fake",
	centsPerCall: 1,
	run(input) {
		if (input.kind !== "web_search") {
			throw new Error("search only");
		}
		queries.push(input.query);
		if (input.query === "broken") {
			throw new ServerToolError("too_many_requests", "slow down");
		}
		return Promise.resolve({
			kind: "web_search",
			sources: [
				{ url: "https://bun.sh", title: "Bun", snippet: "A fast runtime" },
			],
		});
	},
};
const runtime: ServerToolsRuntime = {
	modes: {},
	engines: { web_search: search },
	maxRounds: 4,
};

/** What Claude Code's WebSearch sends: a Messages request with Anthropic's server tool. */
function webSearchRequest(
	extra: Record<string, unknown> = {},
): CanonicalChatRequest {
	return messagesRequestToCanonical(
		messagesRequestSchema.parse({
			model: "fable",
			max_tokens: 256,
			messages: [{ role: "user", content: "What is Bun?" }],
			tools: [{ type: "web_search_20250305", name: "web_search", max_uses: 2 }],
			...extra,
		}),
	);
}

function usage(prompt: number, completion: number) {
	return {
		promptTokens: prompt,
		completionTokens: completion,
		totalTokens: prompt + completion,
	};
}

function jsonRound(
	message: CanonicalChatResponse["choices"][number]["message"],
	finishReason: "stop" | "tool_calls",
	tokens = usage(10, 5),
): ChatExecResult {
	const response: CanonicalChatResponse = {
		id: "r",
		created: 1,
		model: "Kimi-K3.1-Pro",
		choices: [{ index: 0, finishReason, message }],
		usage: tokens,
	};
	return {
		kind: "json",
		response,
		terminal: { outcome: "completed", reason: finishReason, usage: tokens },
	};
}

test("each server tool runs natively, in the gateway, or nowhere", () => {
	const req = webSearchRequest();
	const native = resolveServerTools(req, claude, "messages", runtime);
	assert.equal(native.request, req);
	assert.deepEqual(native.gateway, []);

	const gateway = resolveServerTools(req, kimi, "chat_completions", runtime);
	assert.deepEqual(gateway.lost, []);
	assert.equal(gateway.request.serverTools, undefined);
	assert.deepEqual(
		gateway.request.tools?.map((tool) => tool.name),
		["web_search"],
	);
	assert.equal(gateway.gateway[0]?.engine, search);

	const none = resolveServerTools(req, kimi, "chat_completions", {
		...runtime,
		engines: {},
	});
	assert.deepEqual(none.lost, ["server_tools.web_search"]);

	const forced = resolveServerTools(req, claude, "messages", {
		...runtime,
		modes: { web_search: "gateway_only" },
	});
	assert.deepEqual(
		forced.request.messagesTransport?.rawTools?.map((tool) => tool.name),
		["web_search"],
	);
	assert.equal(
		forced.request.messagesTransport?.rawTools?.[0]?.type,
		undefined,
		"Anthropic's own tool is replaced by the gateway's function",
	);
});

test("a client function called web_search stays the client's", () => {
	const req = webSearchRequest({
		tools: [
			{ type: "web_search_20250305", name: "web_search" },
			{ name: "web_search", input_schema: { type: "object" } },
		],
	});
	const { request, gateway } = resolveServerTools(
		req,
		kimi,
		"chat_completions",
		runtime,
	);
	assert.equal(gateway[0]?.functionName, "web_search_2");
	assert.deepEqual(
		request.tools?.map((tool) => tool.name),
		["web_search", "web_search_2"],
	);
});

test("the gateway runs the search and the model answers with it, in one response", async () => {
	queries.length = 0;
	const sent: CanonicalChatRequest[] = [];
	const rounds = [
		jsonRound(
			{
				role: "assistant",
				content: "Let me search.",
				toolCalls: [
					{ id: "c1", name: "web_search", arguments: '{"query":"bun"}' },
				],
			},
			"tool_calls",
		),
		jsonRound(
			{ role: "assistant", content: "Bun is a fast runtime." },
			"stop",
			usage(30, 8),
		),
	];
	const { request, gateway } = resolveServerTools(
		webSearchRequest(),
		kimi,
		"chat_completions",
		runtime,
	);
	const result = await runServerToolLoop({
		request,
		gateway,
		maxRounds: 4,
		signal: new AbortController().signal,
		execute: (next) => {
			sent.push(next);
			return Promise.resolve(rounds.shift() as ChatExecResult);
		},
	});
	assert.equal(result.kind, "json");
	if (result.kind !== "json") {
		return;
	}
	const message = result.response.choices[0]?.message;
	assert.deepEqual(queries, ["bun"]);
	assert.equal(message?.content, "Let me search.\n\nBun is a fast runtime.");
	assert.equal(message?.serverToolCalls?.[0]?.executedBy, "gateway");
	assert.equal(result.response.choices[0]?.finishReason, "stop");
	assert.deepEqual(result.response.usage, {
		promptTokens: 40,
		completionTokens: 13,
		totalTokens: 53,
		serverToolCalls: { web_search: 1 },
		delegatedCostCents: 1,
	});
	const followUp = sent[1]?.messages.at(-1);
	assert.equal(followUp?.role, "tool");
	assert.match(String(followUp?.content), /https:\/\/bun\.sh/u);

	// Claude Code reads the result as Anthropic's own blocks.
	const rendered = canonicalToMessagesResponse(result.response, {
		publicModel: "fable",
	}) as { content: Record<string, unknown>[] };
	assert.deepEqual(
		rendered.content.map((block) => block.type),
		["server_tool_use", "web_search_tool_result", "text"],
	);
	const toolResult = rendered.content[1] as {
		tool_use_id: string;
		content: Array<{ url: string; title: string }>;
	};
	assert.match(toolResult.tool_use_id, /^srvtoolu_gw_/u);
	assert.equal(toolResult.content[0]?.url, "https://bun.sh");

	// Replayed by the client, those blocks reach the next model as text and nowhere natively.
	const replay = messagesRequestToCanonical(
		messagesRequestSchema.parse({
			model: "fable",
			max_tokens: 64,
			messages: [
				{ role: "user", content: "What is Bun?" },
				{ role: "assistant", content: rendered.content },
				{ role: "user", content: "Thanks" },
			],
		}),
	);
	const [, assistant] = replay.messages;
	assert.equal(assistant?.providerFields, undefined);
	assert.match(JSON.stringify(assistant?.content), /A fast runtime/u);
});

test("a failed call reaches the model as an error, max_uses is enforced, and the last round has no gateway tools", async () => {
	queries.length = 0;
	const sent: CanonicalChatRequest[] = [];
	const call = (id: string, query: string) => ({
		id,
		name: "web_search",
		arguments: JSON.stringify({ query }),
	});
	const rounds = [
		jsonRound(
			{ role: "assistant", content: null, toolCalls: [call("a", "broken")] },
			"tool_calls",
		),
		jsonRound(
			{
				role: "assistant",
				content: null,
				toolCalls: [call("b", "one"), call("c", "two")],
			},
			"tool_calls",
		),
		jsonRound({ role: "assistant", content: "Done." }, "stop"),
	];
	const { request, gateway } = resolveServerTools(
		webSearchRequest(),
		kimi,
		"chat_completions",
		runtime,
	);
	const result = await runServerToolLoop({
		request,
		gateway,
		maxRounds: 3,
		signal: new AbortController().signal,
		execute: (next) => {
			sent.push(next);
			return Promise.resolve(rounds.shift() as ChatExecResult);
		},
	});
	assert.equal(result.kind, "json");
	if (result.kind !== "json") {
		return;
	}
	const calls = result.response.choices[0]?.message.serverToolCalls ?? [];
	assert.deepEqual(
		calls.map((entry) => entry.error?.code ?? "ok"),
		["too_many_requests", "ok", "max_uses_exceeded"],
	);
	assert.deepEqual(queries, ["broken", "one"]);
	// Failed calls are not billed.
	assert.deepEqual(result.response.usage.serverToolCalls, { web_search: 1 });
	assert.equal(
		sent[2]?.tools?.some((tool) => tool.name === "web_search"),
		undefined,
	);
});

test("a client tool call ends the loop and goes back to the client", async () => {
	const req = webSearchRequest({
		tools: [
			{ type: "web_search_20250305", name: "web_search" },
			{ name: "Read", input_schema: { type: "object" } },
		],
	});
	const { request, gateway } = resolveServerTools(
		req,
		kimi,
		"chat_completions",
		runtime,
	);
	const result = await runServerToolLoop({
		request,
		gateway,
		maxRounds: 4,
		signal: new AbortController().signal,
		execute: () =>
			Promise.resolve(
				jsonRound(
					{
						role: "assistant",
						content: null,
						toolCalls: [
							{ id: "s", name: "web_search", arguments: '{"query":"x"}' },
							{ id: "r", name: "Read", arguments: '{"path":"a"}' },
						],
					},
					"tool_calls",
				),
			),
	});
	assert.equal(result.kind, "json");
	if (result.kind !== "json") {
		return;
	}
	const [choice] = result.response.choices;
	assert.equal(choice?.finishReason, "tool_calls");
	assert.deepEqual(
		choice?.message.toolCalls?.map((entry) => entry.name),
		["Read"],
	);
	assert.equal(choice?.message.serverToolCalls?.length, 1);
});

function streamRound(chunks: CanonicalChatStreamChunk[]): ChatExecResult {
	const observed = observeChatStream(
		(async function* () {
			yield* chunks;
		})(),
	);
	return {
		kind: "stream",
		chunks: observed.items,
		observation: observed.observation,
	};
}

function chunk(
	delta: CanonicalChatStreamChunk["choices"][number]["delta"],
	finishReason: "stop" | "tool_calls" | null = null,
	tokens?: ReturnType<typeof usage>,
): CanonicalChatStreamChunk {
	return {
		id: "s",
		created: 1,
		model: "Kimi-K3.1-Pro",
		choices: [{ index: 0, delta, finishReason }],
		...(tokens === undefined ? {} : { usage: tokens }),
	};
}

test("streaming: text flows live, the search shows in place, and one terminal carries all usage", async () => {
	const rounds = [
		streamRound([
			chunk({ role: "assistant", content: "Searching. " }),
			chunk({
				toolCalls: [
					{ index: 0, id: "c1", name: "web_search", arguments: '{"query":' },
				],
			}),
			chunk({ toolCalls: [{ index: 0, arguments: '"bun"}' }] }),
			chunk({}, "tool_calls", usage(10, 5)),
		]),
		streamRound([
			chunk({ role: "assistant", content: "Bun is fast." }),
			chunk({}, "stop", usage(30, 8)),
		]),
	];
	const { request, gateway } = resolveServerTools(
		{ ...webSearchRequest(), stream: true },
		kimi,
		"chat_completions",
		runtime,
	);
	const result = await runServerToolLoop({
		request,
		gateway,
		maxRounds: 4,
		signal: new AbortController().signal,
		execute: () => Promise.resolve(rounds.shift() as ChatExecResult),
	});
	assert.equal(result.kind, "stream");
	if (result.kind !== "stream") {
		return;
	}
	const events: string[] = [];
	for await (const event of canonicalChunksToMessagesEvents(result.chunks, {
		publicModel: "fable",
	})) {
		const data = JSON.parse(event.data) as {
			type: string;
			content_block?: { type: string };
			delta?: { text?: string };
		};
		events.push(
			data.content_block?.type ??
				(data.delta?.text ? `text:${data.delta.text}` : data.type),
		);
	}
	assert.deepEqual(
		events.filter(
			(event) =>
				!["content_block_stop", "content_block_delta", "ping"].includes(event),
		),
		[
			"message_start",
			"text",
			"text:Searching. ",
			"server_tool_use",
			"web_search_tool_result",
			"text",
			"text:Bun is fast.",
			"message_delta",
			"message_stop",
		],
	);
	assert.equal(result.observation.terminal?.reason, "stop");
	assert.deepEqual(result.observation.usage?.serverToolCalls, {
		web_search: 1,
	});
	assert.equal(result.observation.usage?.promptTokens, 40);
});
