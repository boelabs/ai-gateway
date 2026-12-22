import { type BaseCreds, requireApiKeyCreds } from "#adapters/creds.ts";
import { mapUpstreamHttpError } from "#adapters/upstreamError.ts";
import type { ParameterSupportMap } from "#catalog/parameters.ts";
import { assertNoPrefixCachePolicy } from "#core/promptCache.ts";
import { looksLikeContextWindowError } from "#core/httpError.ts";
import { resolveAdapterReasoning } from "#adapters/reasoning.ts";
import type { ReasoningControlKind } from "#core/reasoning.ts";
import type { ServiceMode } from "#core/serviceMode.ts";
import { toAnthropicStrictSchema } from "./schema.ts";
import { mergeExtraBody } from "#core/extraBody.ts";
import { GatewayError } from "#core/errors.ts";
import type { Usage } from "#core/usage.ts";
import { randomUUID } from "node:crypto";
import { parseSSE } from "#core/sse.ts";

import {
	providerFieldsWithAnthropicMessageStartFields,
	providerFieldsWithAnthropicMessageDeltaFields,
	providerFieldsWithAnthropicResponseFields,
	anthropicContentBlocksFromProviderFields,
	anthropicSystemMessageFromProviderFields,
	providerFieldsWithAnthropicContentBlocks,
	providerFieldsWithAnthropicStreamBlock,
	providerFieldsWithAnthropicStopReason,
	providerFieldsWithAnthropicThinking,
	anthropicThinkingFromProviderFields,
	type AnthropicMessageDeltaFields,
	hasNonCanonicalAnthropicContent,
	type AnthropicThinkingBlock,
	anthropicContentMatches,
	mergeProviderFields,
	isGatewayState,
} from "#core/providerSpecificFields.ts";

import type {
	CanonicalChatStreamChunk,
	CanonicalChatResponse,
	CanonicalFinishReason,
	CanonicalChatRequest,
	CanonicalContentPart,
	CanonicalMessage,
} from "#core/canonical.ts";

import type {
	MessageTokenCountRequest,
	MessageTokenCountHandler,
	ChatSupportContext,
	AdapterContext,
	ProviderModule,
	ChatHandler,
	Adapter,
} from "#adapters/types.ts";

import {
	anthropicServerToolDefinitions,
	anthropicCitationAnnotations,
	anthropicServerToolCalls,
	anthropicServerToolCall,
} from "./serverTools.ts";

import {
	recordUnknownAdapterEvent,
	adapterContextDiagnostics,
	attachAdapterDiagnostics,
} from "#adapters/diagnostics.ts";

import {
	toUpstreamReasoningEffort,
	summaryVisible,
	thinkingBudget,
} from "#core/reasoning.ts";

interface AnthropicCreds extends BaseCreds {
	version?: string;
}

interface AnthropicUsage {
	input_tokens?: number;
	output_tokens?: number;
	output_tokens_details?: { thinking_tokens?: number | null } | null;
	cache_read_input_tokens?: number;
	cache_creation_input_tokens?: number;
	cache_creation?: {
		ephemeral_5m_input_tokens?: number;
		ephemeral_1h_input_tokens?: number;
	};
	/** Requests to tools Anthropic runs itself: `web_search_requests`, `web_fetch_requests`, ... */
	server_tool_use?: Record<string, unknown> | null;
	/** `fast` or `standard`: the speed the request was actually served at. */
	speed?: string | null;
}

interface AnthropicContentBlock {
	type?: string;
	text?: string;
	thinking?: string;
	signature?: string;
	data?: string;
	id?: string;
	name?: string;
	input?: unknown;
}

interface AnthropicMessage {
	id?: string;
	model?: string;
	content?: AnthropicContentBlock[];
	stop_reason?: string | null;
	stop_sequence?: string | null;
	usage?: AnthropicUsage;
}

interface AnthropicStreamEvent {
	type?: string;
	message?: AnthropicMessage;
	index?: number;
	content_block?: AnthropicContentBlock;
	delta?: {
		type?: string;
		text?: string;
		thinking?: string;
		signature?: string;
		partial_json?: string;
		citation?: unknown;
		stop_reason?: string | null;
		stop_sequence?: string | null;
	};
	usage?: AnthropicUsage;
	error?: { type?: string; message?: string };
}

const DEFAULT_BASE = "https://api.anthropic.com/v1";
const DEFAULT_VERSION = "2023-06-01";
const DEFAULT_MAX_TOKENS = 4096;
const FAST_MODE_BETA = "fast-mode-2026-02-01";
const THINKING_BINDING_BETA = "thinking-binding-controls-2026-08-01";
/**
 * Fast mode is `speed: "fast"` on the standard model id, chosen with a `model:fast` slug. Which models
 * have it is the catalog's `pricing.serviceTiers.fast`; the response's `usage.speed` says whether it
 * was served fast, and only then is the fast rate billed.
 */
const SERVICE_MODES: ReadonlySet<ServiceMode> = new Set(["fast"]);
const ANTHROPIC_BODY_MANAGED_KEYS = [
	"model",
	"max_tokens",
	"stream",
	"system",
	"messages",
	"temperature",
	"top_p",
	"stop_sequences",
	"tools",
	"tool_choice",
	"thinking",
	"output_config",
	"speed",
] as const;
const DEFAULT_ANTHROPIC_BUDGETS = {
	minimal: 1024,
	low: 2048,
	medium: 8192,
	high: 16_000,
	xhigh: 32_000,
} as const;

function creds(ctx: AdapterContext): AnthropicCreds & { apiKey: string } {
	return requireApiKeyCreds<AnthropicCreds>(
		ctx.credentials,
		"Anthropic adapter",
	);
}

function withPartCacheControl(
	part: CanonicalContentPart,
	block: Record<string, unknown>,
): Record<string, unknown> {
	return part.cacheControl === undefined
		? block
		: { ...block, cache_control: part.cacheControl };
}

function dataUrlSource(value: string): Record<string, unknown> | null {
	const match = /^data:([^;,]+);base64,(.*)$/su.exec(value);
	if (!match) {
		return null;
	}
	return { type: "base64", media_type: match[1], data: match[2] };
}

function textPartToAnthropic(
	part: CanonicalContentPart,
): Record<string, unknown> {
	if (part.type === "text") {
		return withPartCacheControl(part, {
			type: "text",
			text: part.text,
		});
	}
	throw new GatewayError({
		class: "bad_request",
		message: `Anthropic adapter: content part "${part.type}" is not supported in this phase`,
		param: "messages",
	});
}

function partToAnthropic(part: CanonicalContentPart): Record<string, unknown> {
	if (part.type === "text") {
		return textPartToAnthropic(part);
	}
	if (part.type === "image") {
		const source =
			dataUrlSource(part.url) ??
			(/^https:\/\//iu.test(part.url) ? { type: "url", url: part.url } : null);
		if (source !== null) {
			return withPartCacheControl(part, { type: "image", source });
		}
	}
	if (part.type === "file" && part.native !== undefined) {
		return structuredClone(part.native);
	}
	if (part.type === "file") {
		let source: Record<string, unknown> | null = null;
		if (part.fileData !== undefined) {
			source = dataUrlSource(part.fileData);
		} else if (part.fileUrl !== undefined) {
			source = { type: "url", url: part.fileUrl };
		} else if (part.fileId !== undefined) {
			source = { type: "file", file_id: part.fileId };
		}
		if (source !== null) {
			return withPartCacheControl(part, {
				type: "document",
				source,
				...(part.filename === undefined ? {} : { title: part.filename }),
			});
		}
	}
	throw new GatewayError({
		class: "bad_request",
		message: `Anthropic adapter: content part "${part.type}" is not supported`,
		param: "messages",
	});
}

function contentToAnthropic(
	content: CanonicalMessage["content"],
): string | Record<string, unknown>[] {
	if (content === null) {
		return "";
	}
	if (typeof content === "string") {
		return content;
	}
	return content.map(partToAnthropic);
}

function requestUsesProviderFileId(req: CanonicalChatRequest): boolean {
	return req.messages.some(
		(message) =>
			Array.isArray(message.content) &&
			message.content.some(
				(part) => part.type === "file" && part.fileId !== undefined,
			),
	);
}

function parseToolArguments(args: string): Record<string, unknown> {
	if (!args) {
		return {};
	}
	try {
		const parsed = JSON.parse(args) as unknown;
		return parsed && typeof parsed === "object" && !Array.isArray(parsed)
			? (parsed as Record<string, unknown>)
			: {};
	} catch {
		return {};
	}
}

function assistantBlocks(message: CanonicalMessage): Record<string, unknown>[] {
	const blocks: Record<string, unknown>[] = [];
	blocks.push(
		...(anthropicThinkingFromProviderFields(message.providerFields) ?? []),
	);
	const content = contentToAnthropic(message.content);
	if (typeof content === "string" && content.length > 0) {
		blocks.push({ type: "text", text: content });
	} else if (Array.isArray(content)) {
		blocks.push(...content);
	}
	for (const toolCall of message.toolCalls ?? []) {
		const block = {
			type: "tool_use",
			id: toolCall.id,
			name: toolCall.name,
			input: parseToolArguments(toolCall.arguments),
			...(toolCall.cacheControl === undefined
				? {}
				: { cache_control: toolCall.cacheControl }),
		};
		if (toolCall.contentIndex === undefined) {
			blocks.push(block);
		} else {
			blocks.splice(toolCall.contentIndex, 0, block);
		}
	}
	return blocks;
}

function cacheMarked(messages: CanonicalMessage[]): boolean {
	return messages.some(
		(message) =>
			message.cacheControl !== undefined ||
			message.toolCalls?.some((call) => call.cacheControl !== undefined) ||
			(Array.isArray(message.content) &&
				message.content.some((part) => part.cacheControl !== undefined)),
	);
}

/**
 * The turn's content as Anthropic returned it, when the client replayed it (`content_blocks`) and
 * the turn still says the same. Anthropic rejects thinking whose preceding content changed, block
 * order included, so an edited turn falls back to the canonical rebuild. So does a turn whose cache
 * breakpoints the native blocks do not carry.
 */
function replayedTurnContent(
	turn: CanonicalMessage[],
): Record<string, unknown>[] | undefined {
	const native = anthropicContentBlocksFromProviderFields(
		turn[0]?.providerFields,
	);
	if (native === undefined) {
		return undefined;
	}
	const nonText = turn.some(
		(message) =>
			Array.isArray(message.content) &&
			message.content.some((part) => part.type !== "text"),
	);
	if (
		nonText ||
		(cacheMarked(turn) &&
			!native.some((block) => block.cache_control !== undefined))
	) {
		return undefined;
	}
	return anthropicContentMatches(
		native,
		turn.map((message) => message.content),
		turn.flatMap((message) => message.toolCalls ?? []),
	)
		? native
		: undefined;
}

function assistantTurnBlocks(
	turn: CanonicalMessage[],
): Record<string, unknown>[] {
	return replayedTurnContent(turn) ?? turn.flatMap(assistantBlocks);
}

/** A mid-conversation system/developer text part, tagged so the model still reads it as instructions. */
function midInstructionBlock(
	role: "system" | "developer",
	part: CanonicalContentPart,
): Record<string, unknown> {
	const block = textPartToAnthropic(part);
	return {
		...block,
		text: `<${role}_message>\n${String(block.text)}\n</${role}_message>`,
	};
}

/**
 * Anthropic supports native mid-conversation `role: "system"` messages starting with Claude Opus
 * 4.8 and the Claude 5 family (5.x, Fable 5, Mythos 5). Older Claude models reject `role: "system"`
 * in `messages[]` and receive tagged instructions inside a `user` turn instead.
 */
const CLAUDE_FAMILY_VERSION = /^claude-[a-z]+-(\d+)(?:[-.](\d{1,2})(?=$|-))?/iu;

function supportsMidConversationSystem(upstreamModel: string): boolean {
	const match = CLAUDE_FAMILY_VERSION.exec(upstreamModel);
	if (!match) {
		return false;
	}
	const major = Number(match[1]);
	const minor = match[2] === undefined ? 0 : Number(match[2]);
	return major > 4 || (major === 4 && minor >= 8);
}

interface AnthropicWireMessage {
	role: "user" | "assistant" | "system";
	content: unknown;
	clear_at?: "never" | "next_user_message";
	output_config?: Record<string, unknown>;
}

function systemContentParts(
	content: CanonicalMessage["content"],
): CanonicalContentPart[] {
	if (typeof content === "string") {
		return content.length > 0 ? [{ type: "text", text: content }] : [];
	}
	return content ?? [];
}

function nativeSystemWireContent(
	content: CanonicalMessage["content"],
	nativeBlocks: Record<string, unknown>[] | undefined,
): string | Record<string, unknown>[] {
	if (nativeBlocks !== undefined) {
		return nativeBlocks;
	}
	if (typeof content === "string") {
		return content;
	}
	return systemContentParts(content).map(textPartToAnthropic);
}

/**
 * Anthropic accepts a native mid-conversation `role: "system"` message after a `user` turn (or an
 * `assistant` turn ending in a server tool result). An ordinary `assistant` turn cannot precede it.
 */
function lastMessageAllowsMidSystem(messages: AnthropicWireMessage[]): boolean {
	const prev = messages.at(-1);
	if (prev === undefined) {
		return false;
	}
	if (prev.role === "user" || prev.role === "system") {
		return true;
	}
	if (prev.role === "assistant" && Array.isArray(prev.content)) {
		const lastBlock = prev.content.at(-1) as { type?: unknown } | undefined;
		return (
			typeof lastBlock?.type === "string" &&
			lastBlock.type.endsWith("_tool_result")
		);
	}
	return false;
}

function buildMessages(
	req: CanonicalChatRequest,
	ctx: AdapterContext,
): {
	system?: string | Record<string, unknown>[];
	messages: AnthropicWireMessage[];
} {
	// We accumulate the system as text blocks. If any carries cache_control we emit it as an array
	// (to place the prompt-caching breakpoint); otherwise we flatten it to a string (back-compat).
	const systemBlocks: Record<string, unknown>[] = [];
	let systemHasCacheControl = false;
	const messages: AnthropicWireMessage[] = [];
	const nativeMidSystem = supportsMidConversationSystem(ctx.upstreamModel);
	// Consecutive assistant messages are one turn: /v1/responses splits a turn into a message item
	// and function_call items, and Anthropic binds thinking to the turn as it was returned.
	let turn: CanonicalMessage[] = [];
	const flushTurn = (): void => {
		const blocks = assistantTurnBlocks(turn);
		if (blocks.length > 0) {
			messages.push({ role: "assistant", content: blocks });
		}
		turn = [];
	};

	// Only the leading system/developer messages form the top-level `system`. Mid-conversation
	// system/developer messages stay in position, held back until pending tool results are emitted so
	// `tool_result` blocks keep immediately following their `tool_use`. On Claude 4.8+ / 5+ models
	// (and whenever Anthropic-only directives like `output_config` / `tool_addition` / `clear_at`
	// are carried) they emit natively as `role: "system"` in valid positions; otherwise they fall
	// back to tagged instructions inside a `user` turn so older models and cross-wire turns still work.
	let conversationStarted = false;
	let pendingMidSystems: Array<{ message: CanonicalMessage; index: number }> =
		[];
	const flushMidSystems = (
		nextRole: "user" | "assistant" | undefined,
	): void => {
		if (pendingMidSystems.length === 0) {
			return;
		}
		let fallbackBlocks: Record<string, unknown>[] = [];
		const flushFallback = (): void => {
			if (fallbackBlocks.length > 0) {
				messages.push({ role: "user", content: fallbackBlocks });
				fallbackBlocks = [];
			}
		};
		for (const { message, index } of pendingMidSystems) {
			const native = anthropicSystemMessageFromProviderFields(
				message.providerFields,
			);
			const hasNativeDirective =
				native?.output_config !== undefined ||
				native?.content_blocks !== undefined;
			if (
				native?.clear_at === "next_user_message" &&
				!hasNativeDirective &&
				!nativeMidSystem
			) {
				const cleared = req.messages
					.slice(index + 1)
					.some((later) => later.role === "user" || later.role === "tool");
				if (!cleared) {
					for (const part of systemContentParts(message.content)) {
						fallbackBlocks.push(
							midInstructionBlock(message.role as "system" | "developer", part),
						);
					}
				}
				continue;
			}
			const emitNative =
				hasNativeDirective ||
				(nativeMidSystem &&
					(native?.clear_at === "next_user_message" ||
						(lastMessageAllowsMidSystem(messages) &&
							(nextRole === undefined || nextRole === "assistant"))));
			if (emitNative) {
				flushFallback();
				messages.push({
					role: "system",
					content: nativeSystemWireContent(
						message.content,
						native?.content_blocks,
					),
					...(native?.clear_at === undefined
						? {}
						: { clear_at: native.clear_at }),
					...(native?.output_config === undefined
						? {}
						: { output_config: native.output_config }),
				});
				continue;
			}
			for (const part of systemContentParts(message.content)) {
				fallbackBlocks.push(
					midInstructionBlock(message.role as "system" | "developer", part),
				);
			}
		}
		flushFallback();
		pendingMidSystems = [];
	};

	for (const [index, message] of req.messages.entries()) {
		if (message.role === "system" || message.role === "developer") {
			const native = anthropicSystemMessageFromProviderFields(
				message.providerFields,
			);
			const hasNativeDirective =
				native?.output_config !== undefined ||
				native?.content_blocks !== undefined;
			if (conversationStarted || hasNativeDirective) {
				flushTurn();
				pendingMidSystems.push({ message, index });
			} else {
				for (const part of systemContentParts(message.content)) {
					const block = textPartToAnthropic(part);
					if (block.cache_control !== undefined) {
						systemHasCacheControl = true;
					}
					systemBlocks.push(block);
				}
			}
			continue;
		}
		conversationStarted = true;

		if (message.role !== "tool") {
			flushMidSystems(message.role === "assistant" ? "assistant" : "user");
		}

		if (message.role === "tool") {
			flushTurn();
			messages.push({
				role: "user",
				content: [
					{
						type: "tool_result",
						tool_use_id: message.toolCallId ?? "",
						content: contentToAnthropic(message.content),
						...(message.cacheControl === undefined
							? {}
							: { cache_control: message.cacheControl }),
						...(message.toolResultError === undefined
							? {}
							: { is_error: message.toolResultError }),
					},
				],
			});
			continue;
		}

		if (message.role === "assistant") {
			turn.push(message);
			continue;
		}

		flushTurn();
		messages.push({
			role: "user",
			content: contentToAnthropic(message.content),
		});
	}
	flushTurn();
	flushMidSystems(undefined);

	let system: string | Record<string, unknown>[] | undefined;
	if (systemBlocks.length > 0) {
		system = systemHasCacheControl
			? systemBlocks
			: systemBlocks.map((b) => b.text as string).join("\n\n");
	}

	return {
		...(system === undefined ? {} : { system }),
		messages,
	};
}

function applyReasoning(
	body: Record<string, unknown>,
	req: CanonicalChatRequest,
	ctx: AdapterContext,
): void {
	const resolved = resolveAdapterReasoning(req, ctx, [
		"anthropic_adaptive",
		"anthropic_budget",
	]);
	const outputEffort = req.messagesTransport?.outputEffort;
	if (outputEffort !== undefined) {
		// The response's own effort with thinking off, as the client sent it.
		body.thinking = { type: "disabled" };
		body.output_config = { effort: outputEffort };
		return;
	}
	if (resolved === undefined) {
		return;
	}
	const { effort } = resolved;
	const { spec } = resolved;
	const display = summaryVisible(resolved.summary) ? "summarized" : "omitted";

	if (spec.kind === "anthropic_adaptive") {
		if (effort === "none") {
			// Claude Opus 5 enables adaptive thinking when the field is omitted. Emit the literal off
			// switch for every optional adaptive reasoner so canonical `none` stays provider-independent.
			body.thinking = { type: "disabled" };
			return;
		}
		body.thinking = { type: "adaptive", display };
		body.output_config = { effort: toUpstreamReasoningEffort(effort, spec) };
		return;
	}

	if (effort === "none") {
		body.thinking = { type: "disabled" };
		return;
	}
	const budget = thinkingBudget(
		req.reasoning,
		spec.budgets?.[effort] ??
			(effort === "max" ? undefined : DEFAULT_ANTHROPIC_BUDGETS[effort]),
	);
	if (budget === undefined) {
		throw new Error(
			'Anthropic budget-based reasoning requires an explicit budget for effort "max"',
		);
	}
	body.thinking = {
		type: "enabled",
		budget_tokens: budget.fromClient
			? budget.tokens
			: fitThinkingBudget(budget.tokens, Number(body.max_tokens)),
		display,
	};
}

/**
 * The client's `thinking.block_binding`. Anthropic takes it only with adaptive thinking; models
 * thinking on a budget or not at all do not bind blocks to the conversation, so it is left out.
 */
function applyBlockBinding(
	body: Record<string, unknown>,
	req: CanonicalChatRequest,
): void {
	const binding = req.messagesTransport?.thinkingBlockBinding;
	const thinking = body.thinking as Record<string, unknown> | undefined;
	if (binding === undefined || thinking?.type !== "adaptive") {
		return;
	}
	body.thinking = { ...thinking, block_binding: structuredClone(binding) };
}

/** Whether the body sends `thinking.block_binding`, which Anthropic rejects without its beta. */
function hasBlockBinding(body: Record<string, unknown>): boolean {
	const thinking = body.thinking as Record<string, unknown> | undefined;
	return thinking?.block_binding !== undefined;
}

/** Whether the request forces a tool call, which `tool_choice` any or tool means on Anthropic. */
function forcesToolUse(choice: CanonicalChatRequest["toolChoice"]): boolean {
	if (choice === undefined || typeof choice === "string") {
		return choice === "required";
	}
	return "name" in choice || choice.mode === "required";
}

/** Which thinking the request turns on for this model, if any. */
function thinkingMode(
	req: CanonicalChatRequest,
	ctx: ChatSupportContext,
): "manual" | "adaptive" | undefined {
	let resolved: ReturnType<typeof resolveAdapterReasoning>;
	try {
		resolved = resolveAdapterReasoning(
			req,
			{ ...ctx, credentials: {}, requestId: "" },
			["anthropic_adaptive", "anthropic_budget"],
		);
	} catch {
		// An unusable reasoning request is rejected when the request is built.
		return undefined;
	}
	if (resolved === undefined || resolved.effort === "none") {
		return undefined;
	}
	return resolved.spec.kind === "anthropic_budget" ? "manual" : "adaptive";
}

const THINKING_CONFLICT = "Not accepted by Anthropic while thinking is on.";

/**
 * Anthropic has no schema-less JSON mode: `output_config.format` takes a JSON schema whose objects
 * must set `additionalProperties: false`, so an open object would only ever produce `{}`.
 */
const JSON_OBJECT_UNSUPPORTED =
	'Anthropic has no JSON mode without a schema; use response_format "json_schema"';

/**
 * What this request makes unsupported, from Anthropic's documented limits. While thinking is on,
 * temperature and top_k are rejected and top_p must lie between 0.95 and 1 (models that reject
 * sampling parameters outright declare that in the catalog). Manual (budget) thinking cannot be
 * combined with forced tool use, and a catalog `tool_choice` whose `values` leave out forcing marks a
 * model that rejects it on every request. The parameter policy then drops and records these, or
 * rejects them, instead of Anthropic answering with a 400.
 */
function anthropicRequestParameters(
	req: CanonicalChatRequest,
	ctx: ChatSupportContext,
): ParameterSupportMap | undefined {
	const parameters: ParameterSupportMap = {};
	if (req.responseFormat?.type === "json_object") {
		parameters.response_format = {
			mode: "unsupported",
			notes: JSON_OBJECT_UNSUPPORTED,
		};
	}
	const forced = forcesToolUse(req.toolChoice);
	const toolChoice =
		ctx.meta.operations?.["text.generate"]?.parameters?.tool_choice;
	if (
		forced &&
		typeof toolChoice === "object" &&
		toolChoice.values !== undefined &&
		!toolChoice.values.includes("required")
	) {
		parameters.tool_choice = {
			mode: "unsupported",
			notes: "This model rejects forced tool use.",
		};
	}
	const thinking = thinkingMode(req, ctx);
	if (thinking !== undefined) {
		if (req.temperature !== undefined) {
			parameters.temperature = {
				mode: "unsupported",
				notes: THINKING_CONFLICT,
			};
		}
		if (req.topK !== undefined) {
			parameters.top_k = { mode: "unsupported", notes: THINKING_CONFLICT };
		}
		if (req.topP !== undefined && (req.topP < 0.95 || req.topP > 1)) {
			parameters.top_p = {
				mode: "unsupported",
				notes: "Must lie between 0.95 and 1 while thinking is on.",
			};
		}
		if (thinking === "manual" && forced) {
			parameters.tool_choice = {
				mode: "unsupported",
				notes: "Forced tool use is not accepted with budget-based thinking.",
			};
		}
	}
	return Object.keys(parameters).length > 0 ? parameters : undefined;
}

/** Anthropic's floor for `thinking.budget_tokens`. */
const MIN_THINKING_BUDGET = 1024;

/**
 * Fits a budget the gateway chose for an effort into the request: Anthropic requires
 * `budget_tokens` of at least 1024 and below `max_tokens`, which thinking counts against. A budget
 * the client set is sent as given, for Anthropic to judge.
 */
function fitThinkingBudget(budget: number, maxTokens: number): number {
	if (budget < maxTokens) {
		return budget;
	}
	const fitted = maxTokens - 1;
	if (fitted < MIN_THINKING_BUDGET) {
		throw new GatewayError({
			class: "bad_request",
			code: "invalid_reasoning_budget",
			param: "max_tokens",
			message: `Thinking on this model needs max_tokens above ${MIN_THINKING_BUDGET}; raise max_tokens or turn reasoning off`,
		});
	}
	return fitted;
}

function applyResponseFormat(
	body: Record<string, unknown>,
	req: CanonicalChatRequest,
): void {
	const format = req.responseFormat;
	if (format === undefined || format.type === "text") {
		return;
	}
	if (format.type === "json_object") {
		// Reaches here only under the allow strategy; the parameter policy drops or rejects it first.
		throw new GatewayError({
			class: "bad_request",
			code: "unsupported_parameter",
			param: "response_format",
			message: JSON_OBJECT_UNSUPPORTED,
		});
	}
	// Anthropic always decodes `output_config.format` under strict-mode schema limits.
	const schema = toAnthropicStrictSchema(format.schema);
	const outputConfig = (body.output_config ?? {}) as Record<string, unknown>;
	body.output_config = {
		...outputConfig,
		format: { type: "json_schema", schema },
	};
}

function buildBody(
	req: CanonicalChatRequest,
	ctx: AdapterContext,
): Record<string, unknown> {
	if (req.n !== undefined && req.n > 1) {
		throw new GatewayError({
			class: "bad_request",
			message: "Anthropic adapter: n > 1 is not supported",
			param: "n",
		});
	}
	assertNoPrefixCachePolicy(req);
	const body: Record<string, unknown> = {
		model: ctx.upstreamModel,
		max_tokens: req.maxTokens ?? ctx.meta.maxOutputTokens ?? DEFAULT_MAX_TOKENS,
		stream: req.stream,
		...buildMessages(req, ctx),
	};
	if (ctx.serviceMode === "fast") {
		body.speed = "fast";
	}
	if (req.temperature !== undefined) {
		body.temperature = req.temperature;
	}
	if (req.topP !== undefined) {
		body.top_p = req.topP;
	}
	if (req.topK !== undefined) {
		body.top_k = req.topK;
	}
	if (req.messagesTransport?.cacheControl !== undefined) {
		body.cache_control = req.messagesTransport.cacheControl;
	} else if (
		req.publicWire !== "messages" &&
		!cacheMarked(req.messages) &&
		!req.tools?.some((tool) => tool.cacheControl !== undefined)
	) {
		// OpenAI-shaped clients expect the provider to cache prefixes on its own; Anthropic only caches
		// marked ones. Native Messages clients and explicit breakpoints keep their own placement.
		body.cache_control = { type: "ephemeral" };
	}
	if (req.messagesTransport?.metadata !== undefined) {
		body.metadata = req.messagesTransport.metadata;
	}
	// The end user the request is for: OpenAI's `user` and Anthropic's `metadata.user_id` both mean
	// an opaque, stable identifier of the end user. Native metadata from the client wins.
	if (req.user !== undefined) {
		const metadata = (body.metadata ?? {}) as Record<string, unknown>;
		if (metadata.user_id === undefined) {
			body.metadata = { ...metadata, user_id: req.user };
		}
	}
	if (req.stop !== undefined) {
		body.stop_sequences = req.stop;
	}
	if (req.messagesTransport?.rawTools) {
		body.tools = structuredClone(req.messagesTransport.rawTools);
	} else if (req.tools || req.serverTools) {
		body.tools = (req.tools ?? []).map((tool) => {
			const schema = tool.parameters ?? { type: "object", properties: {} };
			return {
				name: tool.name,
				...(tool.description === undefined
					? {}
					: { description: tool.description }),
				input_schema:
					tool.strict === true ? toAnthropicStrictSchema(schema) : schema,
				...(tool.strict === undefined ? {} : { strict: tool.strict }),
				...(tool.cacheControl === undefined
					? {}
					: { cache_control: tool.cacheControl }),
			};
		});
		(body.tools as Record<string, unknown>[]).push(
			...anthropicServerToolDefinitions(req.serverTools ?? []),
		);
	}
	if (req.toolChoice !== undefined) {
		if (req.toolChoice === "auto") {
			body.tool_choice = { type: "auto" };
		} else if (req.toolChoice === "none") {
			body.tool_choice = { type: "none" };
		} else if (req.toolChoice === "required") {
			body.tool_choice = { type: "any" };
		} else if ("name" in req.toolChoice) {
			body.tool_choice = { type: "tool", name: req.toolChoice.name };
		} else {
			const allowed = new Set(req.toolChoice.allowedTools);
			if (Array.isArray(body.tools)) {
				body.tools = body.tools.filter((tool) =>
					allowed.has(String((tool as { name?: unknown }).name ?? "")),
				);
			}
			body.tool_choice = {
				type: req.toolChoice.mode === "required" ? "any" : "auto",
			};
		}
	}
	if (req.parallelToolCalls === false) {
		// Anthropic spells it on tool_choice; `none` calls no tools, so there is nothing to limit.
		const choice = (body.tool_choice ?? { type: "auto" }) as Record<
			string,
			unknown
		>;
		if (choice.type !== "none") {
			body.tool_choice = { ...choice, disable_parallel_tool_use: true };
		}
	}
	applyReasoning(body, req, ctx);
	applyBlockBinding(body, req);
	applyResponseFormat(body, req);
	for (const [key, value] of Object.entries(
		req.messagesTransport?.nativeFields ?? {},
	)) {
		if (
			body[key] !== undefined &&
			JSON.stringify(body[key]) !== JSON.stringify(value)
		) {
			// `speed` is set by the fast-mode aliases.
			throw new GatewayError({
				class: "bad_request",
				code: "invalid_request_error",
				param: key,
				message: `${key} conflicts with the value the selected model requires`,
			});
		}
		body[key] = structuredClone(value);
	}
	const extraBody = req.extraBody ? { ...req.extraBody } : undefined;
	if (extraBody !== undefined) {
		if (body.top_k === undefined && typeof extraBody.top_k === "number") {
			body.top_k = extraBody.top_k;
		}
		if (
			body.metadata === undefined &&
			extraBody.metadata !== null &&
			typeof extraBody.metadata === "object" &&
			!Array.isArray(extraBody.metadata)
		) {
			body.metadata = extraBody.metadata;
		}
		delete extraBody.top_k;
		delete extraBody.metadata;
	}
	return mergeExtraBody(body, extraBody, ANTHROPIC_BODY_MANAGED_KEYS);
}

function mapUsage(usage: AnthropicUsage | undefined): Usage {
	// Anthropic reports the three input buckets as DISJOINT: input_tokens is only the NON-cached part.
	// The canonical invariant requires cache read/write to be SUBSETS of promptTokens, so we add them
	// to the prompt (otherwise promptTokens would be undercounted and the write cost would be lost).
	const cacheRead = usage?.cache_read_input_tokens ?? 0;
	const cacheWrite = usage?.cache_creation_input_tokens ?? 0;
	const prompt = (usage?.input_tokens ?? 0) + cacheRead + cacheWrite;
	const completion = usage?.output_tokens ?? 0;
	const out: Usage = {
		promptTokens: prompt,
		completionTokens: completion,
		totalTokens: prompt + completion,
	};
	if (usage?.cache_read_input_tokens != null) {
		out.cacheReadTokens = cacheRead;
	}
	if (usage?.cache_creation_input_tokens != null) {
		out.cacheWriteTokens = cacheWrite;
	}
	if (usage?.cache_creation != null) {
		out.cacheWriteTokensByTtl = {
			...(usage.cache_creation.ephemeral_5m_input_tokens === undefined
				? {}
				: { "300": usage.cache_creation.ephemeral_5m_input_tokens }),
			...(usage.cache_creation.ephemeral_1h_input_tokens === undefined
				? {}
				: { "3600": usage.cache_creation.ephemeral_1h_input_tokens }),
		};
	}
	if (usage?.output_tokens_details?.thinking_tokens != null) {
		out.reasoningTokens = usage.output_tokens_details.thinking_tokens;
	}
	const serverToolCalls = serverToolCallsOf(usage?.server_tool_use);
	if (serverToolCalls !== undefined) {
		out.serverToolCalls = serverToolCalls;
	}
	if (usage?.speed === "fast") {
		out.serviceTier = "fast";
	}
	return out;
}

/** `{ web_search_requests: 2 }` -> `{ web_search: 2 }`. */
function serverToolCallsOf(
	counters: Record<string, unknown> | null | undefined,
): Record<string, number> | undefined {
	const calls: Record<string, number> = {};
	for (const [key, value] of Object.entries(counters ?? {})) {
		if (typeof value === "number" && Number.isFinite(value)) {
			calls[key.replace(/_requests$/u, "")] = value;
		}
	}
	return Object.keys(calls).length > 0 ? calls : undefined;
}

/** Stop reasons the canonical finish reason folds into another, kept for the native wire. */
const FOLDED_STOP_REASONS = new Set([
	"pause_turn",
	"schema_enforcement_failed",
]);

/**
 * Native Anthropic response/stream fields with no canonical equivalent (`safeguard_results`,
 * `diagnostics`, `container`, `context_management`, `stop_details`), passed through verbatim to
 * Messages clients.
 */
const ANTHROPIC_NATIVE_RESPONSE_FIELDS = [
	"safeguard_results",
	"diagnostics",
	"container",
	"context_management",
	"stop_details",
] as const;

function pickNativeResponseFields(
	source: unknown,
): Record<string, unknown> | undefined {
	if (source === null || typeof source !== "object" || Array.isArray(source)) {
		return undefined;
	}
	const record = source as Record<string, unknown>;
	const picked: Record<string, unknown> = {};
	for (const key of ANTHROPIC_NATIVE_RESPONSE_FIELDS) {
		if (record[key] !== undefined) {
			picked[key] = structuredClone(record[key]);
		}
	}
	return Object.keys(picked).length > 0 ? picked : undefined;
}

function mergeDeltaFields(
	prev: AnthropicMessageDeltaFields | undefined,
	eventExtra: Record<string, unknown> | undefined,
	deltaExtra: Record<string, unknown> | undefined,
): AnthropicMessageDeltaFields | undefined {
	if (
		prev === undefined &&
		eventExtra === undefined &&
		deltaExtra === undefined
	) {
		return undefined;
	}
	const event =
		prev?.event === undefined && eventExtra === undefined
			? undefined
			: { ...prev?.event, ...eventExtra };
	const delta =
		prev?.delta === undefined && deltaExtra === undefined
			? undefined
			: { ...prev?.delta, ...deltaExtra };
	return {
		...(event === undefined ? {} : { event }),
		...(delta === undefined ? {} : { delta }),
	};
}

function mapFinishReason(
	reason: string | null | undefined,
	hasToolCalls: boolean,
): CanonicalFinishReason | null {
	switch (reason) {
		case "end_turn":
		case "stop_sequence":
		case "pause_turn":
			return "stop";
		case "max_tokens":
		case "model_context_window_exceeded":
		// The output never matched its schema and may be cut short: unusable, like a truncation.
		case "schema_enforcement_failed":
			return "length";
		case "tool_use":
			return "tool_calls";
		case "refusal":
			return "content_filter";
		case null:
		case undefined:
			return hasToolCalls ? "tool_calls" : null;
		default: {
			const normalized = reason.toLowerCase();
			if (/max.?tokens?|context.?window|length/u.test(normalized)) {
				return "length";
			}
			if (/tool.?use|function.?call/u.test(normalized)) {
				return "tool_calls";
			}
			if (/filter|safety|guardrail|block|prohibit|refus/u.test(normalized)) {
				return "content_filter";
			}
			return hasToolCalls ? "tool_calls" : "stop";
		}
	}
}

function parseResponse(
	raw: unknown,
	ctx: AdapterContext,
): CanonicalChatResponse {
	const message = (raw ?? {}) as AnthropicMessage;
	const texts: string[] = [];
	const reasoning: string[] = [];
	const thinkingBlocks: AnthropicThinkingBlock[] = [];
	const toolCalls: NonNullable<
		CanonicalChatResponse["choices"][number]["message"]["toolCalls"]
	> = [];
	for (const block of message.content ?? []) {
		if (block.type === "text" && block.text !== undefined) {
			texts.push(block.text);
		}
		if (block.type === "thinking" && block.thinking !== undefined) {
			reasoning.push(block.thinking);
			if (typeof block.signature === "string") {
				thinkingBlocks.push({
					type: "thinking",
					thinking: block.thinking,
					signature: block.signature,
				});
			}
		}
		if (block.type === "redacted_thinking" && typeof block.data === "string") {
			thinkingBlocks.push({ type: "redacted_thinking", data: block.data });
		}
		if (block.type === "tool_use") {
			toolCalls.push({
				id: block.id ?? `toolu_${randomUUID()}`,
				name: block.name ?? "",
				arguments: JSON.stringify(block.input ?? {}),
			});
		}
	}
	const outMessage: CanonicalChatResponse["choices"][number]["message"] = {
		role: "assistant",
		content: texts.length > 0 ? texts.join("") : null,
	};
	if (reasoning.length > 0) {
		outMessage.reasoning = reasoning.join("");
	}
	if (thinkingBlocks.length > 0) {
		const providerFields = mergeProviderFields(
			outMessage.providerFields,
			providerFieldsWithAnthropicThinking(thinkingBlocks),
		);
		if (providerFields !== undefined) {
			outMessage.providerFields = providerFields;
		}
	}
	const contentBlocks = replayableContent(
		(message.content ?? []) as Record<string, unknown>[],
	);
	if (contentBlocks !== undefined) {
		const fields = providerFieldsWithAnthropicContentBlocks(contentBlocks);
		outMessage.providerFields =
			mergeProviderFields(outMessage.providerFields, fields) ?? fields;
	}
	if (toolCalls.length > 0) {
		outMessage.toolCalls = toolCalls;
	}
	const responseBlocks = (message.content ?? []) as Record<string, unknown>[];
	const serverToolCalls = anthropicServerToolCalls(responseBlocks);
	if (serverToolCalls.length > 0) {
		outMessage.serverToolCalls = serverToolCalls;
	}
	const annotations = anthropicCitationAnnotations(responseBlocks);
	if (annotations.length > 0) {
		outMessage.annotations = annotations;
	}
	if (message.stop_reason && FOLDED_STOP_REASONS.has(message.stop_reason)) {
		const fields = providerFieldsWithAnthropicStopReason(message.stop_reason);
		outMessage.providerFields =
			mergeProviderFields(outMessage.providerFields, fields) ?? fields;
	}
	const nativeResponseFields = pickNativeResponseFields(raw);
	if (nativeResponseFields !== undefined) {
		const fields =
			providerFieldsWithAnthropicResponseFields(nativeResponseFields);
		outMessage.providerFields =
			mergeProviderFields(outMessage.providerFields, fields) ?? fields;
	}
	const response: CanonicalChatResponse = {
		id: message.id ?? `msg_${randomUUID()}`,
		created: Math.floor(Date.now() / 1000),
		model: message.model ?? ctx.upstreamModel,
		choices: [
			{
				index: 0,
				finishReason: mapFinishReason(
					message.stop_reason,
					toolCalls.length > 0,
				),
				stopSequence: message.stop_sequence ?? null,
				message: outMessage,
			},
		],
		usage: mapUsage(message.usage),
	};
	return attachAdapterDiagnostics(response, {
		...(message.id ? { providerRequestId: message.id } : {}),
		...(message.model ? { modelVersion: message.model } : {}),
		...(message.stop_reason
			? { originalTerminalReason: message.stop_reason }
			: {}),
	});
}

function mapStreamError(event: AnthropicStreamEvent): GatewayError {
	const typ = event.error?.type;
	const message = event.error?.message ?? "Anthropic stream error";
	return new GatewayError({
		class:
			typ === "rate_limit_error" || typ === "overloaded_error"
				? "rate_limit"
				: "server",
		message,
		provider: { body: event },
	});
}

function mergeStreamUsage(
	previous: AnthropicUsage,
	update: AnthropicUsage | undefined,
): AnthropicUsage {
	if (update === undefined) {
		return previous;
	}
	const merged = { ...previous, ...update };
	// The speed is reported once; a later event without it must not erase it.
	if (update.speed == null) {
		if (previous.speed == null) {
			delete merged.speed;
		} else {
			merged.speed = previous.speed;
		}
	}
	for (const field of [
		"input_tokens",
		"output_tokens",
		"cache_read_input_tokens",
		"cache_creation_input_tokens",
	] as const) {
		if (update[field] == null) {
			if (previous[field] === undefined) {
				delete merged[field];
			} else {
				merged[field] = previous[field];
			}
		}
	}
	if (
		update.cache_creation_input_tokens != null &&
		update.cache_creation_input_tokens !==
			previous.cache_creation_input_tokens &&
		update.cache_creation == null
	) {
		delete merged.cache_creation;
	}
	if (
		update.output_tokens_details == null &&
		previous.output_tokens_details !== undefined
	) {
		merged.output_tokens_details = previous.output_tokens_details;
	}
	return merged;
}

/**
 * The assistant content exactly as Anthropic returned it, whenever it holds something the canonical
 * message cannot (thinking, server-tool calls and results, citations). Anthropic binds each thinking
 * signature to the content before it and needs server-tool results (their `encrypted_content`) sent
 * back unchanged, so a later turn must replay these blocks as they were.
 */
function replayableContent(
	blocks: Record<string, unknown>[],
): Record<string, unknown>[] | undefined {
	return hasNonCanonicalAnthropicContent(blocks)
		? structuredClone(blocks)
		: undefined;
}

/** Blocks whose input streams as input_json_delta: client, server and MCP tool calls. */
function streamsInput(type: string | undefined): boolean {
	return (
		type === "tool_use" || type === "server_tool_use" || type === "mcp_tool_use"
	);
}

/** Rebuilds streamed content blocks for `replayableContent`. */
interface StreamedContent {
	blocks: Map<number, Record<string, unknown>>;
	json: Map<number, string>;
	/** False once a streamed input could not be parsed back, so the blocks are no longer exact. */
	exact: boolean;
}

function startStreamedBlock(
	content: StreamedContent,
	index: number,
	block: AnthropicContentBlock | undefined,
): void {
	if (block?.type === "text") {
		content.blocks.set(index, { type: "text", text: block.text ?? "" });
	} else if (block?.type === "redacted_thinking") {
		content.blocks.set(index, { type: block.type, data: block.data });
	} else {
		// Thinking blocks are replaced whole when they stop. Every other block (client and server
		// tool calls, server-tool results, MCP blocks) starts complete except for a streamed input.
		const started = structuredClone(
			(block ?? { type: "unknown" }) as Record<string, unknown>,
		);
		if (streamsInput(block?.type)) {
			started.input = {};
			content.json.set(index, "");
		}
		content.blocks.set(index, started);
	}
}

function streamedDelta(
	content: StreamedContent,
	index: number,
	delta: NonNullable<AnthropicStreamEvent["delta"]>,
): void {
	const block = content.blocks.get(index);
	if (delta.type === "text_delta" && block?.type === "text") {
		block.text = `${String(block.text)}${delta.text ?? ""}`;
	} else if (delta.type === "input_json_delta") {
		content.json.set(
			index,
			`${content.json.get(index) ?? ""}${delta.partial_json ?? ""}`,
		);
	} else if (delta.type === "citations_delta" && block?.type === "text") {
		const citations = Array.isArray(block.citations) ? block.citations : [];
		block.citations = [...citations, structuredClone(delta.citation)];
	}
}

function stopStreamedBlock(
	content: StreamedContent,
	index: number,
	thinking: AnthropicThinkingBlock | undefined,
): void {
	if (thinking !== undefined) {
		content.blocks.set(index, structuredClone(thinking));
		return;
	}
	const block = content.blocks.get(index);
	const json = content.json.get(index);
	if (block === undefined || json === undefined) {
		return;
	}
	try {
		block.input = json.trim() === "" ? {} : (JSON.parse(json) as unknown);
	} catch {
		content.exact = false;
	}
}

function streamedContent(
	content: StreamedContent,
): Record<string, unknown>[] | undefined {
	return content.exact
		? replayableContent(
				[...content.blocks.entries()]
					.sort(([left], [right]) => left - right)
					.map(([, block]) => block),
			)
		: undefined;
}

async function* parseStream(
	stream: ReadableStream<Uint8Array>,
	ctx: AdapterContext,
): AsyncGenerator<CanonicalChatStreamChunk> {
	let id = `msg_${randomUUID()}`;
	let model = ctx.upstreamModel;
	const created = Math.floor(Date.now() / 1000);
	// Usage events are cumulative snapshots; omitted fields retain their previous values.
	let streamUsage: AnthropicUsage = {};
	let pendingTerminal:
		| {
				finishReason: CanonicalFinishReason | null;
				stopSequence: string | null;
				originalTerminalReason: string;
				usage: Usage;
				messageDeltaFields?: AnthropicMessageDeltaFields;
		  }
		| undefined;
	let messageStopped = false;
	const thinkingBlocks = new Map<number, AnthropicThinkingBlock>();
	const native: StreamedContent = {
		blocks: new Map(),
		json: new Map(),
		exact: true,
	};
	const toolCallIndexes = new Map<number, number>();
	let nextToolCallIndex = 0;
	const toolCallIndex = (blockIndex: number): number => {
		const existing = toolCallIndexes.get(blockIndex);
		if (existing !== undefined) {
			return existing;
		}
		const index = nextToolCallIndex++;
		toolCallIndexes.set(blockIndex, index);
		return index;
	};

	for await (const sse of parseSSE(stream)) {
		let event: AnthropicStreamEvent;
		try {
			event = JSON.parse(sse.data) as AnthropicStreamEvent;
		} catch (cause) {
			throw new GatewayError({
				class: "server",
				code: "upstream_protocol_error",
				message: "Anthropic emitted malformed JSON in its stream",
				provider: { body: sse.data },
				cause,
			});
		}
		if (event.type === "error") {
			throw mapStreamError(event);
		}
		if (event.type === "message_start") {
			id = event.message?.id ?? id;
			model = event.message?.model ?? model;
			streamUsage = mergeStreamUsage(streamUsage, event.message?.usage);
			const startFields = pickNativeResponseFields(event.message);
			yield attachAdapterDiagnostics(
				{
					id,
					created,
					model,
					choices: [
						{
							index: 0,
							delta: {
								role: "assistant",
								...(startFields === undefined
									? {}
									: {
											providerFields:
												providerFieldsWithAnthropicMessageStartFields(
													startFields,
												),
										}),
							},
							finishReason: null,
						},
					],
					...(event.message?.usage === undefined
						? {}
						: { initialUsage: mapUsage(streamUsage) }),
				},
				{
					...(event.message?.id ? { providerRequestId: event.message.id } : {}),
					...(event.message?.model
						? { modelVersion: event.message.model }
						: {}),
				},
			);
			continue;
		}
		if (event.type === "content_block_start") {
			startStreamedBlock(native, event.index ?? 0, event.content_block);
		}
		if (
			event.type === "content_block_start" &&
			event.content_block?.type === "tool_use"
		) {
			const index = toolCallIndex(event.index ?? 0);
			const toolCall: {
				index: number;
				id?: string;
				name?: string;
				arguments: string;
			} = {
				index,
				arguments: "",
			};
			if (event.content_block.id !== undefined) {
				toolCall.id = event.content_block.id;
			}
			if (event.content_block.name !== undefined) {
				toolCall.name = event.content_block.name;
			}
			yield {
				id,
				created,
				model,
				choices: [
					{
						index: 0,
						delta: {
							toolCalls: [toolCall],
						},
						finishReason: null,
					},
				],
			};
			continue;
		}
		if (event.type === "content_block_start") {
			const index = event.index ?? 0;
			if (event.content_block?.type === "thinking") {
				thinkingBlocks.set(index, {
					type: "thinking",
					thinking: event.content_block.thinking ?? "",
					signature: event.content_block.signature ?? "",
				});
				yield {
					id,
					created,
					model,
					choices: [
						{
							index: 0,
							delta: {
								providerFields: { anthropic: { thinking_stream: true } },
							},
							finishReason: null,
						},
					],
				};
				continue;
			}
			if (
				event.content_block?.type === "redacted_thinking" &&
				typeof event.content_block.data === "string"
			) {
				const redacted = {
					type: "redacted_thinking",
					data: event.content_block.data,
				} as const;
				thinkingBlocks.set(index, redacted);
				yield {
					id,
					created,
					model,
					choices: [
						{
							index: 0,
							delta: {
								providerFields: providerFieldsWithAnthropicThinking([redacted]),
							},
							finishReason: null,
						},
					],
				};
				thinkingBlocks.delete(index);
				continue;
			}
		}
		if (event.type === "content_block_delta") {
			if (event.delta !== undefined) {
				streamedDelta(native, event.index ?? 0, event.delta);
			}
			if (
				event.delta?.type === "text_delta" &&
				event.delta.text !== undefined
			) {
				yield {
					id,
					created,
					model,
					choices: [
						{
							index: 0,
							delta: { content: event.delta.text },
							finishReason: null,
						},
					],
				};
			} else if (
				event.delta?.type === "thinking_delta" &&
				event.delta.thinking !== undefined
			) {
				const block = thinkingBlocks.get(event.index ?? 0);
				if (block?.type === "thinking") {
					block.thinking += event.delta.thinking;
				}
				yield {
					id,
					created,
					model,
					choices: [
						{
							index: 0,
							delta: { reasoning: event.delta.thinking },
							finishReason: null,
						},
					],
				};
			} else if (
				event.delta?.type === "signature_delta" &&
				event.delta.signature !== undefined
			) {
				const block = thinkingBlocks.get(event.index ?? 0);
				if (block?.type === "thinking") {
					block.signature += event.delta.signature;
				}
			} else if (
				event.delta?.type === "input_json_delta" &&
				event.delta.partial_json !== undefined &&
				// Only client tool calls reach the client as tool calls: a server tool's input is
				// Anthropic's own and travels whole with its block when that block stops.
				native.blocks.get(event.index ?? 0)?.type === "tool_use"
			) {
				const index = toolCallIndex(event.index ?? 0);
				yield {
					id,
					created,
					model,
					choices: [
						{
							index: 0,
							delta: {
								toolCalls: [
									{
										index,
										arguments: event.delta.partial_json,
									},
								],
							},
							finishReason: null,
						},
					],
				};
			}
			continue;
		}
		if (event.type === "content_block_stop") {
			const index = event.index ?? 0;
			const block = thinkingBlocks.get(index);
			stopStreamedBlock(native, index, block);
			const stopped = native.blocks.get(index);
			if (
				block === undefined &&
				stopped !== undefined &&
				stopped.type !== "text" &&
				hasNonCanonicalAnthropicContent([stopped])
			) {
				// A block the canonical delta cannot carry, handed on whole in its streamed position. A
				// server tool result also closes its call, which every other wire renders its own way.
				const use =
					typeof stopped.type === "string" &&
					stopped.type.endsWith("_tool_result")
						? [...native.blocks.values()].find(
								(candidate) =>
									candidate.type === "server_tool_use" &&
									candidate.id === stopped.tool_use_id,
							)
						: undefined;
				const serverToolCall =
					use === undefined ? undefined : anthropicServerToolCall(use, stopped);
				yield {
					id,
					created,
					model,
					choices: [
						{
							index: 0,
							delta: {
								providerFields: providerFieldsWithAnthropicStreamBlock(stopped),
								...(serverToolCall === undefined ? {} : { serverToolCall }),
							},
							finishReason: null,
						},
					],
				};
			}
			if (block !== undefined) {
				thinkingBlocks.delete(index);
				yield {
					id,
					created,
					model,
					choices: [
						{
							index: 0,
							delta: {
								providerFields: providerFieldsWithAnthropicThinking([block]),
							},
							finishReason: null,
						},
					],
				};
			}
			continue;
		}
		if (event.type === "message_delta") {
			// The SDK keeps the last delta; so does the gateway. A missing stop_reason is left for the
			// stream observer to infer from the output once message_stop confirms the end.
			streamUsage = mergeStreamUsage(streamUsage, event.usage);
			const messageDeltaFields = mergeDeltaFields(
				pendingTerminal?.messageDeltaFields,
				pickNativeResponseFields(event),
				pickNativeResponseFields(event.delta),
			);
			pendingTerminal = {
				finishReason:
					mapFinishReason(
						event.delta?.stop_reason,
						event.delta?.stop_reason === "tool_use",
					) ??
					pendingTerminal?.finishReason ??
					null,
				stopSequence:
					event.delta?.stop_sequence ?? pendingTerminal?.stopSequence ?? null,
				originalTerminalReason:
					event.delta?.stop_reason ??
					pendingTerminal?.originalTerminalReason ??
					"unknown",
				usage: mapUsage(streamUsage),
				...(messageDeltaFields === undefined ? {} : { messageDeltaFields }),
			};
			continue;
		}
		if (event.type === "message_stop") {
			if (messageStopped) {
				continue;
			}
			messageStopped = true;
			adapterContextDiagnostics(ctx).transportTerminator = "semantic_event";
			pendingTerminal ??= {
				finishReason: null,
				stopSequence: null,
				originalTerminalReason: "unknown",
				usage: mapUsage(streamUsage),
			};
			const contentBlocks = streamedContent(native);
			if (contentBlocks !== undefined) {
				yield {
					id,
					created,
					model,
					choices: [
						{
							index: 0,
							delta: {
								providerFields:
									providerFieldsWithAnthropicContentBlocks(contentBlocks),
							},
							finishReason: null,
						},
					],
				};
			}
			yield terminalChunk(pendingTerminal);
			continue;
		}
		const metadataChunk: CanonicalChatStreamChunk = {
			id,
			created,
			model,
			choices: [],
		};
		if (event.type !== "ping") {
			recordUnknownAdapterEvent(
				adapterContextDiagnostics(ctx),
				event.type ?? "missing_type",
			);
		}
		yield attachAdapterDiagnostics(metadataChunk, {
			metadata:
				event.type === "ping"
					? { heartbeat: true }
					: { unknownEvents: [event.type ?? "missing_type"] },
		});
	}
	// A stop_reason that arrived before the connection dropped still finished the message.
	if (pendingTerminal && !messageStopped) {
		yield terminalChunk(pendingTerminal);
	}

	function terminalChunk(terminal: NonNullable<typeof pendingTerminal>) {
		const providerFields = mergeProviderFields(
			FOLDED_STOP_REASONS.has(terminal.originalTerminalReason)
				? providerFieldsWithAnthropicStopReason(terminal.originalTerminalReason)
				: undefined,
			terminal.messageDeltaFields === undefined
				? undefined
				: providerFieldsWithAnthropicMessageDeltaFields(
						terminal.messageDeltaFields,
					),
		);
		return attachAdapterDiagnostics(
			{
				id,
				created,
				model,
				choices: [
					{
						index: 0,
						delta: providerFields === undefined ? {} : { providerFields },
						finishReason: terminal.finishReason,
						stopSequence: terminal.stopSequence,
					},
				],
				usage: terminal.usage,
			},
			{
				originalTerminalReason: terminal.originalTerminalReason,
			},
		);
	}
}

function mapError(err: unknown, ctx: AdapterContext): GatewayError {
	return mapUpstreamHttpError(
		err,
		{
			label: "Anthropic",
			// Anthropic classifies by `error.type` before looking at the HTTP status.
			classifyBody: (_status, body) => {
				const typ = (body as { error?: { type?: string } })?.error?.type;
				if (typ === "rate_limit_error" || typ === "overloaded_error") {
					return "rate_limit";
				}
				if (typ === "authentication_error" || typ === "permission_error") {
					return "auth";
				}
				return null;
			},
			refineBadRequest: (message) =>
				looksLikeContextWindowError(message) ? "context_window" : null,
		},
		ctx,
	);
}

function addBetaHeader(headers: Record<string, string>, beta: string): void {
	const betaName = Object.keys(headers).find(
		(name) => name.toLowerCase() === "anthropic-beta",
	);
	if (betaName === undefined) {
		headers["anthropic-beta"] = beta;
		return;
	}
	const existing = headers[betaName] ?? "";
	const betas = existing.split(",").map((value) => value.trim());
	if (!betas.includes(beta)) {
		headers[betaName] = `${existing},${beta}`;
	}
}

function requestHeaders(
	ctx: AdapterContext,
	options: {
		fastMode?: boolean;
		providerFileId?: boolean;
		betas?: readonly string[];
	} = {},
): { base: string; headers: Record<string, string> } {
	const c = creds(ctx);
	const headers: Record<string, string> = {
		"content-type": "application/json",
		"x-api-key": c.apiKey,
		"anthropic-version": c.version ?? DEFAULT_VERSION,
		...(c.headers ?? {}),
	};
	if (options.fastMode) {
		addBetaHeader(headers, FAST_MODE_BETA);
	}
	if (options.providerFileId) {
		addBetaHeader(headers, "files-api-2025-04-14");
	}
	for (const beta of options.betas ?? []) {
		addBetaHeader(headers, beta);
	}
	return {
		base: (c.baseUrl ?? DEFAULT_BASE).replace(/\/+$/u, ""),
		headers,
	};
}

function buildTokenCountBody(
	req: MessageTokenCountRequest,
	ctx: AdapterContext,
): Record<string, unknown> {
	const body = structuredClone(req.rawBody);
	// Gateway state carriers hold other providers' state for the client to replay; they mean nothing
	// to Anthropic, which would count them as thinking.
	if (Array.isArray(body.messages)) {
		body.messages = body.messages.map((message: unknown) => {
			const content = (message as { content?: unknown })?.content;
			return Array.isArray(content)
				? {
						...(message as Record<string, unknown>),
						content: content.filter(
							(block: { type?: unknown; data?: unknown }) =>
								!(
									block?.type === "redacted_thinking" &&
									isGatewayState(block.data)
								),
						),
					}
				: message;
		});
	}
	const extraBody =
		body.extra_body !== null &&
		typeof body.extra_body === "object" &&
		!Array.isArray(body.extra_body)
			? (body.extra_body as Record<string, unknown>)
			: undefined;
	delete body.extra_body;
	for (const key of [
		"max_tokens",
		"stream",
		"temperature",
		"top_p",
		"top_k",
		"stop_sequences",
		"metadata",
		"safeguards",
	]) {
		delete body[key];
	}
	body.model = ctx.upstreamModel;
	return mergeExtraBody(body, extraBody, [
		"model",
		"messages",
		"system",
		"tools",
		"tool_choice",
		"thinking",
		"output_config",
		"cache_control",
	]);
}

const chat: ChatHandler = {
	buildRequest(req, ctx) {
		const body = buildBody(req, ctx);
		const betas = [...(req.messagesTransport?.betas ?? [])];
		if (hasBlockBinding(body)) {
			betas.push(THINKING_BINDING_BETA);
		}
		const { base, headers } = requestHeaders(ctx, {
			fastMode: ctx.serviceMode === "fast",
			providerFileId: requestUsesProviderFileId(req),
			...(betas.length > 0 ? { betas } : {}),
		});
		return {
			method: "POST",
			url: `${base}/messages`,
			headers,
			body: JSON.stringify(body),
		};
	},
	parseResponse,
	parseStream,
	mapError,
};

const messageTokenCount: MessageTokenCountHandler = {
	buildRequest(req, ctx) {
		const body = buildTokenCountBody(req, ctx);
		const betas = [...(req.canonical.messagesTransport?.betas ?? [])];
		if (hasBlockBinding(body)) {
			betas.push(THINKING_BINDING_BETA);
		}
		const { base, headers } = requestHeaders(ctx, {
			providerFileId: requestUsesProviderFileId(req.canonical),
			...(betas.length > 0 ? { betas } : {}),
		});
		return {
			method: "POST",
			url: `${base}/messages/count_tokens`,
			headers,
			body: JSON.stringify(body),
		};
	},
	parseResponse(raw) {
		return {
			inputTokens: (raw as { input_tokens?: number })?.input_tokens ?? -1,
		};
	},
	mapError,
};

export const anthropicAdapter: Adapter = {
	key: "anthropic",
	label: "Anthropic",
	credentials: { required: ["apiKey"] },
	supportedCallTypes: new Set(["chat"]),
	serviceModes: SERVICE_MODES,
	chat,
	messageTokenCount,
	reasoningKinds: new Set<ReasoningControlKind>([
		"anthropic_adaptive",
		"anthropic_budget",
	]),
	contentInputs: {
		messages: {
			file: {
				sources: ["provider_file_id", "url", "data_url"],
				mimeTypes: ["application/pdf"],
				maxBytes: 32_000_000,
			},
			image: {
				sources: ["url", "data_url"],
				mimeTypes: ["image/jpeg", "image/png", "image/gif", "image/webp"],
			},
		},
	},
	transports: { chat: { supported: ["messages"], default: "messages" } },
	serverTools: { messages: ["web_search", "web_fetch", "code_execution"] },
	chatRequestParameters: anthropicRequestParameters,
	// The Messages request has no sampling seed, no repetition penalties and no cache key (caching is
	// marked per block with cache_control).
	chatParameters: {
		messages: {
			seed: { mode: "unsupported" },
			presence_penalty: { mode: "unsupported" },
			frequency_penalty: { mode: "unsupported" },
			prompt_cache_key: { mode: "unsupported" },
		},
	},
};

export const anthropicProvider: ProviderModule = { adapter: anthropicAdapter };
