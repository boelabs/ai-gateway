import { withoutInlineMedia } from "#core/mediaTokens.ts";
import { GatewayError } from "#core/errors.ts";

import {
	anthropicSystemMessageFromProviderFields,
	anthropicContentBlocksFromProviderFields,
	withoutMessageState,
} from "#core/providerSpecificFields.ts";

import type {
	CanonicalChatRequest,
	CanonicalContentPart,
	CanonicalFilePart,
	CanonicalMessage,
} from "#core/canonical.ts";

/**
 * A Messages request rewritten for a transport other than Messages, and the public parameters that
 * transport cannot carry. Those are already gone from `request`; the parameter policy decides
 * whether that is acceptable (`drop`, `allow`) or rules the deployment out (`error`).
 */
export interface ForeignTransportLowering {
	request: CanonicalChatRequest;
	lost: string[];
}

type Tool = NonNullable<CanonicalChatRequest["tools"]>[number];
type RawTool = Record<string, unknown>;

/**
 * Translates what a Messages request carries for Anthropic alone into what every other transport
 * understands:
 *
 * - Anthropic-defined client tools become function tools with the schema the client executes
 *   (`bash`, the text editor); deferred tools are loaded up front and tool search, whose only job
 *   is to load them, is left out; `input_examples` move into the description.
 * - Mid-conversation tool additions and removals settle into the tool list the next turn sees, and
 *   a `clear_at: "next_user_message"` system message is left out once a later turn cleared it.
 * - Context editing runs in the gateway: `clear_tool_uses` clears old tool results, and
 *   `clear_thinking` clears the reasoning other models left in earlier turns (Anthropic thinking
 *   never reaches another transport at all).
 * - Documents with a text or content source, search results and cited text become text; server
 *   tool calls and results in earlier turns become text the next model can read.
 * - `metadata.user_id` becomes the canonical end user.
 *
 * What has no equivalent (prompt-caching breakpoints, citations, server tools, `mcp_servers`,
 * `container`, `inference_geo`, `speed`, ...) is reported in `lost`. Content the gateway cannot
 * represent at all (an image by Anthropic file id, an unknown block type) still needs a Messages
 * deployment and throws.
 */
export function lowerMessagesRequest(
	req: CanonicalChatRequest,
): ForeignTransportLowering {
	const lost = new Set<string>();
	const native = req.messagesTransport?.nativeFields ?? {};
	const next: CanonicalChatRequest = { ...req };
	delete next.requiresNativeWire;
	delete next.messagesTransport;

	const userId = req.messagesTransport?.metadata?.user_id;
	if (next.user === undefined && typeof userId === "string") {
		next.user = userId;
	}
	if (req.messagesTransport?.cacheControl !== undefined) {
		lost.add("cache_control");
	}
	for (const key of Object.keys(native)) {
		if (key !== "context_management") {
			lost.add(key);
		}
	}

	let tools = req.messagesTransport?.rawTools
		? lowerRawTools(req.messagesTransport.rawTools, lost)
		: req.tools?.map((tool) => stripToolCache(tool, lost));
	const toolChanges = new Map<string, Tool | null>();
	next.messages = lowerMessages(req.messages, lost, toolChanges);
	if (toolChanges.size > 0) {
		tools = applyToolChanges(tools ?? [], toolChanges);
	}
	if (tools !== undefined && tools.length > 0) {
		next.tools = tools;
	} else {
		delete next.tools;
	}
	lowerToolChoice(next, lost);

	if (native.context_management !== undefined) {
		next.messages = applyContextManagement(
			next,
			native.context_management,
			lost,
		);
	}
	return { request: next, lost: [...lost].sort() };
}

/* ------------------------------------------------------------------ tools */

const BASH_PARAMETERS = {
	type: "object",
	properties: {
		command: { type: "string", description: "The bash command to run." },
		restart: {
			type: "boolean",
			description: "Set to true to restart the bash session.",
		},
	},
};

const TEXT_EDITOR_PARAMETERS = {
	type: "object",
	properties: {
		command: {
			type: "string",
			enum: ["view", "create", "str_replace", "insert"],
			description: "The operation to perform.",
		},
		path: { type: "string", description: "Path of the file or directory." },
		view_range: {
			type: "array",
			items: { type: "integer" },
			description:
				"For view: the [start, end] lines to show, 1-indexed; -1 as end reads to the end.",
		},
		file_text: { type: "string", description: "For create: the content." },
		old_str: {
			type: "string",
			description: "For str_replace: the exact text to replace, once.",
		},
		new_str: { type: "string", description: "For str_replace: the new text." },
		insert_line: {
			type: "integer",
			description: "For insert: the line after which to insert (0 = start).",
		},
		insert_text: { type: "string", description: "For insert: the text." },
	},
	required: ["command", "path"],
};

/** Anthropic-defined tools the client executes, as function tools with the input it expects. */
function clientToolFunction(raw: RawTool): Tool | undefined {
	const type = String(raw.type);
	const name = typeof raw.name === "string" ? raw.name : undefined;
	if (name === undefined) {
		return undefined;
	}
	if (/^bash_\d{8}$/u.test(type)) {
		return {
			name,
			description:
				"Run a command in a persistent bash shell and return its combined output.",
			parameters: structuredClone(BASH_PARAMETERS),
		};
	}
	if (type === "text_editor_20250728") {
		return {
			name,
			description:
				"View, create and edit text files: view a file or directory, create a file, replace one exact occurrence of a string, or insert text after a line.",
			parameters: structuredClone(TEXT_EDITOR_PARAMETERS),
		};
	}
	return undefined;
}

/** Custom tool fields that only steer Anthropic's own handling of the tool. */
const SATISFIED_TOOL_FIELDS = new Set([
	"defer_loading",
	"eager_input_streaming",
]);
const FUNCTION_TOOL_FIELDS = new Set([
	"type",
	"name",
	"description",
	"input_schema",
	"strict",
	"cache_control",
	"input_examples",
	"allowed_callers",
	...SATISFIED_TOOL_FIELDS,
]);

function customToolFunction(raw: RawTool, lost: Set<string>): Tool | null {
	const callers = raw.allowed_callers;
	if (Array.isArray(callers) && !callers.includes("direct")) {
		// Only code execution may call it, and no other transport runs Anthropic's code execution.
		lost.add("allowed_callers");
		return null;
	}
	for (const key of Object.keys(raw)) {
		if (!FUNCTION_TOOL_FIELDS.has(key)) {
			lost.add(`tools.${key}`);
		}
	}
	if (raw.cache_control !== undefined) {
		lost.add("cache_control");
	}
	let description =
		typeof raw.description === "string" ? raw.description : undefined;
	if (Array.isArray(raw.input_examples) && raw.input_examples.length > 0) {
		const examples = raw.input_examples
			.map((example) => JSON.stringify(example))
			.join("\n");
		description = `${description ?? ""}${description ? "\n\n" : ""}Example inputs:\n${examples}`;
	}
	const tool: Tool = { name: String(raw.name) };
	if (description !== undefined) {
		tool.description = description;
	}
	if (raw.input_schema && typeof raw.input_schema === "object") {
		tool.parameters = structuredClone(raw.input_schema) as Record<
			string,
			unknown
		>;
	}
	if (typeof raw.strict === "boolean") {
		tool.strict = raw.strict;
	}
	return tool;
}

/** One Anthropic tool definition as a function tool; null when it has no form outside Messages. */
function lowerRawTool(raw: RawTool, lost: Set<string>): Tool | null {
	const type = typeof raw.type === "string" ? raw.type : undefined;
	if (type === undefined || type === "custom") {
		return typeof raw.name === "string" ? customToolFunction(raw, lost) : null;
	}
	const client = clientToolFunction(raw);
	if (client !== undefined) {
		return client;
	}
	// Tool search only loads deferred tools, and here every tool is loaded from the start.
	if (!type.startsWith("tool_search_tool_")) {
		lost.add(`tools.${type}`);
	}
	return null;
}

function lowerRawTools(raws: RawTool[], lost: Set<string>): Tool[] {
	return raws.flatMap((raw) => lowerRawTool(raw, lost) ?? []);
}

function stripToolCache(tool: Tool, lost: Set<string>): Tool {
	if (tool.cacheControl === undefined) {
		return tool;
	}
	lost.add("cache_control");
	const { cacheControl: _, ...rest } = tool;
	return rest;
}

/** The tool list after every addition and removal, in order: what the next turn may call. */
function applyToolChanges(
	tools: Tool[],
	changes: Map<string, Tool | null>,
): Tool[] {
	const result = tools.filter((tool) => changes.get(tool.name) !== null);
	for (const [name, change] of changes) {
		if (change === null) {
			continue;
		}
		const index = result.findIndex((tool) => tool.name === name);
		if (index === -1) {
			result.push(change);
		} else {
			result[index] = change;
		}
	}
	return result;
}

function recordToolChange(
	block: Record<string, unknown>,
	changes: Map<string, Tool | null>,
	lost: Set<string>,
): void {
	const tool = block.tool as Record<string, unknown> | undefined;
	if (tool?.type === "tool_reference" && typeof tool.name === "string") {
		if (block.type === "tool_removal") {
			changes.set(tool.name, null);
		} else if (changes.get(tool.name) === null) {
			// Re-adding a removed tool restores the definition declared up front.
			changes.delete(tool.name);
		}
		return;
	}
	const definition = tool?.definition as RawTool | undefined;
	if (
		block.type === "tool_addition" &&
		tool?.type === "tool_definition" &&
		definition !== undefined
	) {
		const lowered = lowerRawTool(definition, lost);
		if (lowered !== null) {
			changes.set(lowered.name, lowered);
		}
		return;
	}
	lost.add(`messages.${String(block.type)}`);
}

function lowerToolChoice(req: CanonicalChatRequest, lost: Set<string>): void {
	const choice = req.toolChoice;
	if (choice === undefined || typeof choice === "string") {
		return;
	}
	const names = new Set(req.tools?.map((tool) => tool.name));
	if ("name" in choice) {
		if (!names.has(choice.name)) {
			lost.add("tool_choice");
			delete req.toolChoice;
		}
		return;
	}
	const allowed = choice.allowedTools.filter((name) => names.has(name));
	if (allowed.length === choice.allowedTools.length) {
		return;
	}
	lost.add("tool_choice");
	if (allowed.length === 0) {
		delete req.toolChoice;
	} else {
		req.toolChoice = { ...choice, allowedTools: allowed };
	}
}

/* --------------------------------------------------------------- messages */

/** Provider state other transports may still use: only Anthropic's own is dropped. */
function withoutAnthropicState(
	fields: Record<string, unknown> | undefined,
): Record<string, unknown> | undefined {
	if (fields?.anthropic === undefined) {
		return fields;
	}
	const { anthropic: _, ...rest } = fields;
	return Object.keys(rest).length > 0 ? rest : undefined;
}

function withProviderFields(
	message: CanonicalMessage,
	fields: Record<string, unknown> | undefined,
): CanonicalMessage {
	const { providerFields: _, ...rest } = message;
	return fields === undefined ? rest : { ...rest, providerFields: fields };
}

function lowerMessages(
	messages: CanonicalMessage[],
	lost: Set<string>,
	toolChanges: Map<string, Tool | null>,
): CanonicalMessage[] {
	const out: CanonicalMessage[] = [];
	for (const [index, message] of messages.entries()) {
		let lowered = stripMessageCache(message, lost);
		const system =
			message.role === "system"
				? anthropicSystemMessageFromProviderFields(message.providerFields)
				: undefined;
		if (system !== undefined) {
			for (const block of system.content_blocks ?? []) {
				if (block.type === "tool_addition" || block.type === "tool_removal") {
					recordToolChange(block, toolChanges, lost);
				} else if (block.type === "output_config") {
					lost.add("messages.output_config");
				}
			}
			if (system.output_config !== undefined) {
				lost.add("messages.output_config");
			}
			const cleared =
				system.clear_at === "next_user_message" &&
				messages
					.slice(index + 1)
					.some((later) => later.role === "user" || later.role === "tool");
			if (cleared || lowered.content === null) {
				continue;
			}
		}
		if (message.role === "assistant") {
			lowered = lowerAssistantContent(lowered);
		} else if (Array.isArray(lowered.content)) {
			lowered = {
				...lowered,
				content: lowered.content.flatMap((part) => lowerPart(part, lost)),
			};
		}
		out.push(
			withProviderFields(
				lowered,
				withoutAnthropicState(lowered.providerFields),
			),
		);
	}
	return out;
}

function stripMessageCache(
	message: CanonicalMessage,
	lost: Set<string>,
): CanonicalMessage {
	let cached = message.cacheControl !== undefined;
	const { cacheControl: _, ...rest } = message;
	const next: CanonicalMessage = rest;
	if (Array.isArray(message.content)) {
		next.content = message.content.map((part) => {
			if (part.cacheControl === undefined) {
				return part;
			}
			cached = true;
			const { cacheControl: __, ...plain } = part;
			return plain as CanonicalContentPart;
		});
	}
	if (message.toolCalls?.some((call) => call.cacheControl !== undefined)) {
		cached = true;
		next.toolCalls = message.toolCalls.map(
			({ cacheControl: ___, ...call }) => call,
		);
	}
	if (cached) {
		lost.add("cache_control");
	}
	return next;
}

/**
 * An assistant turn as its native blocks read, in order: server tool calls and their results
 * (web search, code execution, MCP, ...) become text, so the next model still knows what was
 * found. Thinking stays behind; it belongs to the model that produced it.
 */
function lowerAssistantContent(message: CanonicalMessage): CanonicalMessage {
	const blocks = anthropicContentBlocksFromProviderFields(
		message.providerFields,
	);
	if (blocks === undefined) {
		return message;
	}
	const parts: CanonicalContentPart[] = [];
	for (const block of blocks) {
		const type = String(block.type);
		if (type === "text" && typeof block.text === "string") {
			parts.push({ type: "text", text: block.text });
		} else if (type === "server_tool_use" || type === "mcp_tool_use") {
			parts.push({
				type: "text",
				text: `[Called ${String(block.name)} with ${JSON.stringify(block.input ?? {})}]`,
			});
		} else if (type.endsWith("_tool_result")) {
			const text = visibleText(block.content).join("\n");
			parts.push({
				type: "text",
				text: `[Result of ${type.replace(/_tool_result$/u, "")}]${text ? `\n${text}` : ""}`,
			});
		}
	}
	return { ...message, content: parts.length > 0 ? parts : null };
}

/** Readable strings in a server tool result; encrypted payloads stay out. */
const VISIBLE_KEYS = new Set([
	"title",
	"url",
	"text",
	"stdout",
	"stderr",
	"content",
	"source",
	"name",
	"error_code",
]);

function visibleText(value: unknown, depth = 0): string[] {
	if (depth > 6) {
		return [];
	}
	if (typeof value === "string") {
		return value.length > 0 ? [value] : [];
	}
	if (Array.isArray(value)) {
		return value.flatMap((item) => visibleText(item, depth + 1));
	}
	if (value === null || typeof value !== "object") {
		return [];
	}
	return Object.entries(value).flatMap(([key, item]) =>
		VISIBLE_KEYS.has(key) ? visibleText(item, depth + 1) : [],
	);
}

function contentText(content: unknown): CanonicalContentPart[] {
	if (typeof content === "string") {
		return content.length > 0 ? [{ type: "text", text: content }] : [];
	}
	if (!Array.isArray(content)) {
		return [];
	}
	return content.flatMap((item): CanonicalContentPart[] => {
		const block = item as Record<string, unknown>;
		if (block.type === "text" && typeof block.text === "string") {
			return [{ type: "text", text: block.text }];
		}
		if (block.type === "image") {
			const image = imagePart(block);
			return image === undefined ? [] : [image];
		}
		return [];
	});
}

function imagePart(
	block: Record<string, unknown>,
): CanonicalContentPart | undefined {
	const source = block.source as Record<string, unknown> | undefined;
	if (
		source?.type === "base64" &&
		typeof source.media_type === "string" &&
		typeof source.data === "string"
	) {
		return {
			type: "image",
			url: `data:${source.media_type};base64,${source.data}`,
		};
	}
	if (source?.type === "url" && typeof source.url === "string") {
		return { type: "image", url: source.url };
	}
	return undefined;
}

function citationsEnabled(block: Record<string, unknown>): boolean {
	return (
		(block.citations as { enabled?: unknown } | undefined)?.enabled === true
	);
}

function requiresMessages(what: string): GatewayError {
	return new GatewayError({
		class: "bad_request",
		code: "native_transport_required",
		param: "messages",
		message: `${what} can only be read by an Anthropic Messages deployment; route this model to one or send the content inline`,
	});
}

/** A user or tool content block only Anthropic reads, as parts every transport reads. */
function lowerPart(
	part: CanonicalContentPart,
	lost: Set<string>,
): CanonicalContentPart[] {
	if (part.type !== "file" || part.native === undefined) {
		return [part];
	}
	const block = part.native;
	const title = typeof block.title === "string" ? block.title : undefined;
	if (citationsEnabled(block)) {
		lost.add("citations");
	}
	switch (block.type) {
		case "text":
			return [{ type: "text", text: String(block.text ?? "") }];
		case "search_result": {
			const header = [
				`[Search result${title ? `: ${title}` : ""}]`,
				...(typeof block.source === "string"
					? [`Source: ${block.source}`]
					: []),
			].join("\n");
			return [{ type: "text", text: header }, ...contentText(block.content)];
		}
		case "document":
			return lowerDocument(block, title);
		case "image":
			throw requiresMessages("An image referenced by Anthropic file_id");
		default:
			throw requiresMessages(`A ${String(block.type)} content block`);
	}
}

function lowerDocument(
	block: Record<string, unknown>,
	title: string | undefined,
): CanonicalContentPart[] {
	const source = block.source as Record<string, unknown> | undefined;
	const context =
		typeof block.context === "string" && block.context.length > 0
			? block.context
			: undefined;
	const header = `[Document${title ? `: ${title}` : ""}]${context ? `\n${context}` : ""}`;
	switch (source?.type) {
		case "text":
			return [
				{ type: "text", text: `${header}\n${String(source.data ?? "")}` },
			];
		case "content":
			return [{ type: "text", text: header }, ...contentText(source.content)];
		case "base64":
		case "url":
		case "file": {
			const file: CanonicalFilePart = { type: "file" };
			if (source.type === "base64") {
				file.fileData = `data:${String(source.media_type)};base64,${String(source.data)}`;
			} else if (source.type === "url") {
				file.fileUrl = String(source.url);
			} else {
				file.fileId = String(source.file_id);
			}
			if (title !== undefined) {
				file.filename = title;
			}
			return context === undefined
				? [file]
				: [{ type: "text", text: header }, file];
		}
		default:
			throw requiresMessages("This document source");
	}
}

/* ------------------------------------------------------ context management */

const CLEARED_TOOL_RESULT = "[Tool result cleared to save context]";
const DEFAULT_CLEAR_TRIGGER_TOKENS = 100_000;
const DEFAULT_KEPT_TOOL_USES = 3;
const TEXT_BYTES_PER_TOKEN = 4;

/** Input tokens as a typical tokenizer counts them: about four bytes of text per token. */
function estimatedInputTokens(value: unknown): number {
	const { value: text, tokens } = withoutInlineMedia(value);
	return (
		Math.ceil(
			Buffer.byteLength(JSON.stringify(text) ?? "", "utf8") /
				TEXT_BYTES_PER_TOKEN,
		) + tokens
	);
}

function threshold(
	raw: unknown,
	type: string,
	fallback: number | undefined,
): number | undefined {
	const spec = raw as { type?: unknown; value?: unknown } | undefined;
	return spec?.type === type && typeof spec.value === "number"
		? spec.value
		: fallback;
}

/**
 * Anthropic's context editing, done by the gateway: `clear_tool_uses` replaces the oldest tool
 * results (and, if asked, their inputs) with a placeholder once the prompt passes the trigger,
 * keeping the most recent ones; `clear_thinking` drops the reasoning state replayed from earlier
 * turns (`clearThinking`). Any
 * other edit (server-side compaction) needs Anthropic and is reported as lost.
 */
function applyContextManagement(
	req: CanonicalChatRequest,
	config: unknown,
	lost: Set<string>,
): CanonicalMessage[] {
	const edits = (config as { edits?: unknown } | undefined)?.edits;
	let { messages } = req;
	for (const edit of Array.isArray(edits) ? edits : []) {
		const { type } = edit as { type?: unknown };
		if (type === "clear_thinking_20251015") {
			messages = clearThinking(messages, (edit as { keep?: unknown }).keep);
			continue;
		}
		if (type === "clear_tool_uses_20250919") {
			messages = clearToolUses(
				{ ...req, messages },
				edit as Record<string, unknown>,
			);
			continue;
		}
		lost.add("context_management");
	}
	return messages;
}

function clearToolUses(
	req: CanonicalChatRequest,
	edit: Record<string, unknown>,
): CanonicalMessage[] {
	const excluded = new Set(
		Array.isArray(edit.exclude_tools) ? edit.exclude_tools.map(String) : [],
	);
	const calls = req.messages.flatMap((message) =>
		(message.toolCalls ?? []).filter((call) => !excluded.has(call.name)),
	);
	const tokenTrigger = threshold(edit.trigger, "input_tokens", undefined);
	const useTrigger = threshold(edit.trigger, "tool_uses", undefined);
	const triggered =
		useTrigger === undefined
			? estimatedInputTokens({ messages: req.messages, tools: req.tools }) >
				(tokenTrigger ?? DEFAULT_CLEAR_TRIGGER_TOKENS)
			: calls.length > useTrigger;
	const keep = Math.max(
		0,
		threshold(edit.keep, "tool_uses", DEFAULT_KEPT_TOOL_USES) ??
			DEFAULT_KEPT_TOOL_USES,
	);
	if (!triggered || calls.length <= keep) {
		return req.messages;
	}
	const cleared = new Set(
		calls.slice(0, calls.length - keep).map((call) => call.id),
	);
	const clearInputs = edit.clear_tool_inputs === true;
	let freed = 0;
	const messages = req.messages.map((message): CanonicalMessage => {
		if (
			message.role === "tool" &&
			message.toolCallId !== undefined &&
			cleared.has(message.toolCallId) &&
			message.content !== CLEARED_TOOL_RESULT
		) {
			freed +=
				estimatedInputTokens(message.content) -
				estimatedInputTokens(CLEARED_TOOL_RESULT);
			return { ...message, content: CLEARED_TOOL_RESULT };
		}
		if (clearInputs && message.toolCalls?.some((c) => cleared.has(c.id))) {
			return {
				...message,
				toolCalls: message.toolCalls.map((call) => {
					if (!cleared.has(call.id) || call.arguments === "{}") {
						return call;
					}
					freed +=
						estimatedInputTokens(call.arguments) - estimatedInputTokens("{}");
					return { ...call, arguments: "{}" };
				}),
			};
		}
		return message;
	});
	const atLeast = threshold(edit.clear_at_least, "input_tokens", undefined);
	// Anthropic skips the edit when it cannot free this much: not worth the cache it breaks.
	return atLeast !== undefined && freed < atLeast ? req.messages : messages;
}

const DEFAULT_KEPT_THINKING_TURNS = 1;

/** The reasoning one assistant message replays to its own provider, removed. */
function withoutReasoningState(message: CanonicalMessage): CanonicalMessage {
	let fields = withoutMessageState(message.providerFields, "openai");
	fields = withoutMessageState(fields, "google");
	const chat = fields?.chat as Record<string, unknown> | undefined;
	if (chat?.reasoning_content !== undefined) {
		const { reasoning_content: _, ...rest } = chat;
		const { chat: __, ...others } = fields ?? {};
		fields = Object.keys(rest).length > 0 ? { ...others, chat: rest } : others;
		if (Object.keys(fields).length === 0) {
			fields = undefined;
		}
	}
	return withProviderFields(message, fields);
}

/**
 * `clear_thinking`: the reasoning of all but the last `keep` turns is left out. On another transport
 * that reasoning is the state other models replay (OpenAI encrypted reasoning, Gemini thought
 * parts, `reasoning_content`). Turns count as Anthropic counts them: a user message starts one, tool
 * results continue the turn in progress, and the turn in progress counts even before the assistant
 * has answered in it.
 */
function clearThinking(
	messages: CanonicalMessage[],
	keep: unknown,
): CanonicalMessage[] {
	if (keep === "all") {
		return messages;
	}
	const kept =
		threshold(keep, "thinking_turns", DEFAULT_KEPT_THINKING_TURNS) ??
		DEFAULT_KEPT_THINKING_TURNS;
	const turnOf: number[] = [];
	let turn = 0;
	for (const message of messages) {
		if (message.role === "user") {
			turn += 1;
		}
		turnOf.push(turn);
	}
	const firstKept = turn - Math.max(1, kept) + 1;
	return messages.map((message, index) =>
		message.role === "assistant" && (turnOf[index] ?? 0) < firstKept
			? withoutReasoningState(message)
			: message,
	);
}
