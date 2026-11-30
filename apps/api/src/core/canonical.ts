import type { CanonicalReasoning } from "./reasoning.ts";
import type { Usage } from "./usage.ts";

import type {
	CanonicalServerToolCall,
	CanonicalServerTool,
} from "./serverTools.ts";

/**
 * CANONICAL internal types, provider-agnostic. The endpoint translates OpenAI->canonical;
 * the adapter translates canonical->upstream and upstream->canonical. No concrete provider surfaces
 * here. For now they cover `chat`; the other CallTypes are added in their phase.
 */

export type CanonicalRole =
	| "system"
	| "developer"
	| "user"
	| "assistant"
	| "tool";

/**
 * Passthrough of `cache_control` (Anthropic-style prompt-caching breakpoint). It is opaque to the
 * core: filled in by the contract that understands it (Anthropic /messages) and emitted by the adapter
 * that supports it. Routing prefers a transport that keeps them; elsewhere they are dropped by the
 * parameter policy.
 */
interface CanonicalCacheControlled {
	cacheControl?: Record<string, unknown>;
	/** End of an explicitly reusable input prefix. */
	cacheBreakpoint?: boolean;
}
interface CanonicalTextPart extends CanonicalCacheControlled {
	type: "text";
	text: string;
}
export interface CanonicalImagePart extends CanonicalCacheControlled {
	type: "image";
	/** Public HTTPS URL or base64 data URL. */
	url: string;
	detail?: "auto" | "low" | "high";
}
interface CanonicalAudioPart extends CanonicalCacheControlled {
	type: "audio";
	/** Base64 audio. */
	data: string;
	format: "wav" | "mp3";
}
export interface CanonicalFilePart extends CanonicalCacheControlled {
	type: "file";
	/** Reference to a previously uploaded file (Files API). */
	fileId?: string;
	/** Direct file URL used by Responses-style inputs. */
	fileUrl?: string;
	/** Inline content as a base64 data URL (e.g. "data:application/pdf;base64,..."). */
	fileData?: string;
	filename?: string;
	/** Responses-only PDF rendering hint; ignored by transports that do not expose it. */
	detail?: "auto" | "low" | "high";
	/**
	 * The provider's own input block, when it holds what no canonical part can (an Anthropic
	 * document with citations, context or a text source, an image by file id, a search result).
	 * Sent unchanged to its own wire; translated for other transports where possible.
	 */
	native?: Record<string, unknown>;
}
export type CanonicalContentPart =
	| CanonicalTextPart
	| CanonicalImagePart
	| CanonicalAudioPart
	| CanonicalFilePart;

interface CanonicalToolCall extends CanonicalCacheControlled {
	/** Original position among content blocks when prefix boundaries depend on tool order. */
	contentIndex?: number;
	id: string;
	name: string;
	/** Arguments as a JSON string (same as OpenAI). */
	arguments: string;
	/**
	 * Opaque provider/tool-call state that must round-trip with the tool call itself.
	 * Example: Gemini thought signatures exposed as `extra_content.google.thought_signature`.
	 */
	extraContent?: Record<string, unknown>;
}

export interface CanonicalMessage extends CanonicalCacheControlled {
	role: CanonicalRole;
	content: string | CanonicalContentPart[] | null;
	name?: string;
	/** Only on assistant messages. */
	toolCalls?: CanonicalToolCall[];
	/** Only on role=tool messages: which tool_call it answers. */
	toolCallId?: string;
	/** Only on role=tool messages: whether the tool execution failed. */
	toolResultError?: boolean;
	/** Responses assistant-message phase; preserved across continuation and native transports. */
	phase?: "commentary" | "final_answer";
	/** Only on assistant messages: the model's refusal, which is not content. */
	refusal?: string;
	/**
	 * Opaque provider-namespaced per-message state that must round-trip with the assistant message
	 * (e.g. OpenAI encrypted reasoning items as `providerFields.openai.reasoning`). Filled and
	 * consumed by contracts/transports; opaque to the core.
	 */
	providerFields?: Record<string, unknown>;
}

interface CanonicalTool extends CanonicalCacheControlled {
	name: string;
	description?: string;
	/** JSON Schema of the parameters. */
	parameters?: Record<string, unknown>;
	strict?: boolean;
}

export type CanonicalToolChoice =
	| "auto"
	| "none"
	| "required"
	| { name: string }
	| {
			allowedTools: string[];
			mode: "auto" | "required";
	  };

export type CanonicalResponseFormat =
	| { type: "text" }
	| { type: "json_object" }
	| {
			type: "json_schema";
			schema: Record<string, unknown>;
			/** Required by OpenAI; other providers do not expose it. */
			name?: string;
			description?: string;
			strict?: boolean;
	  };

export type CanonicalFinishReason =
	| "stop"
	| "length"
	| "tool_calls"
	| "content_filter";

interface CanonicalResponsesTransportOptions {
	include?: string[];
	metadata?: Record<string, unknown>;
	text?: Record<string, unknown>;
	reasoning?: Record<string, unknown>;
	streamOptions?: Record<string, unknown>;
	serviceTier?: string;
	safetyIdentifier?: string;
	promptCacheKey?: string;
	topLogprobs?: number;
	maxToolCalls?: number;
	user?: string;
	truncation?: string;
	contextManagement?: Record<string, unknown>[];
	/** Exact wire items retained when canonical emulation cannot represent them losslessly. */
	rawInput?: Record<string, unknown>[];
	/**
	 * The request's own `instructions`, kept beside `rawInput`: with the raw items sent as they are,
	 * only these may become instructions, since the items already carry every other message.
	 */
	instructions?: string;
	/** Exact wire tools retained for native Responses transports. */
	rawTools?: Record<string, unknown>[];
	/**
	 * The exact `tool_choice` when it names something the canonical choice cannot (a hosted tool, an
	 * MCP server's tool, a custom tool, an allowed list with non-function tools). Sent as given; the
	 * request requires the native wire.
	 */
	rawToolChoice?: Record<string, unknown>;
}

interface CanonicalChatTransportOptions {
	audio?: Record<string, unknown>;
	logprobs?: boolean;
	topLogprobs?: number;
	logitBias?: Record<string, number>;
	metadata?: Record<string, string>;
	modalities?: string[];
	prediction?: Record<string, unknown>;
	serviceTier?: string;
	safetyIdentifier?: string;
	store?: boolean;
	verbosity?: string;
	webSearchOptions?: Record<string, unknown>;
	streamOptions?: Record<string, unknown>;
}

interface CanonicalMessagesTransportOptions {
	cacheControl?: Record<string, unknown>;
	metadata?: Record<string, unknown>;
	/** Exact Anthropic tool definitions when built-in tools cannot be represented as functions. */
	rawTools?: Record<string, unknown>[];
	/**
	 * `output_config.effort` sent with thinking disabled: the effort of the response itself (text and
	 * tool calls), with no reasoning. Canonical reasoning is then off (`effort: "none"`).
	 */
	outputEffort?: string;
	/** The client's `anthropic-beta` features, sent to a Messages upstream with the adapter's own. */
	betas?: string[];
	/**
	 * `thinking.block_binding` as the client sent it: what Anthropic does with a replayed thinking
	 * block whose conversation changed. Sent only with adaptive thinking, the one mode that takes it.
	 */
	thinkingBlockBinding?: Record<string, unknown>;
	/**
	 * Top-level Messages fields with no canonical form (`container`, `mcp_servers`,
	 * `context_management`, `inference_geo`, `service_tier`, `speed`, `diagnostics`), sent as given.
	 * A request carrying them requires the native wire.
	 */
	nativeFields?: Record<string, unknown>;
}

export type PublicChatWire = "chat_completions" | "responses" | "messages";

export type PdfParserEngine = "auto" | "native" | "pdf-text";

export interface CanonicalFileParserOptions {
	pdfEngine: PdfParserEngine;
}

export interface CanonicalChatRequest {
	callType: "chat";
	/** Public wire used by the client; routing uses it as a native-transport preference. */
	publicWire?: PublicChatWire;
	/**
	 * True when the request carries features of its public wire that the canonical form does not
	 * hold. Routing prefers that wire; on another transport the client's contract translates the
	 * request (`requestForTransport`) and it loses only what the parameter policy accepts.
	 */
	requiresNativeWire?: boolean;
	/** Public model requested by the client. */
	model: string;
	messages: CanonicalMessage[];
	stream: boolean;
	/** Emit usage in the final stream chunk (stream_options.include_usage). */
	includeUsage?: boolean;
	temperature?: number;
	topP?: number;
	topK?: number;
	/** Normalized from max_tokens / max_completion_tokens. */
	maxTokens?: number;
	stop?: string[];
	n?: number;
	presencePenalty?: number;
	frequencyPenalty?: number;
	seed?: number;
	user?: string;
	tools?: CanonicalTool[];
	toolChoice?: CanonicalToolChoice;
	parallelToolCalls?: boolean;
	responseFormat?: CanonicalResponseFormat;
	/** Normalized reasoning effort (each adapter translates it to its native form). */
	reasoning?: CanonicalReasoning;
	/**
	 * Prompt-caching hint (OpenAI `prompt_cache_key`): groups requests that share a prefix to improve
	 * the hit ratio of the upstream's automatic prompt cache. Only emitted by transports that support
	 * it (OpenAI chat/responses); the rest ignore it.
	 */
	promptCacheKey?: string;
	/** Request-wide prefix-cache write policy. */
	promptCachePolicy?: {
		mode?: "implicit" | "explicit";
		minimumTtlSeconds?: number;
	};
	/** Maximum retention policy, independent of the minimum write lifetime. */
	promptCacheRetention?: "memory" | "extended" | null;
	/**
	 * Passthrough of "extra" keys to the upstream body that the gateway does NOT manage (e.g. top_k,
	 * repetition_penalty, guided_json in vLLM). Each adapter merges them at the end WITHOUT overwriting
	 * managed fields (see mergeExtraBody). Provider-shaped content, the client's responsibility.
	 */
	extraBody?: Record<string, unknown>;
	/** Options of the /responses contract consumed only by the upstream /responses transport. */
	responsesTransport?: CanonicalResponsesTransportOptions;
	/** Options consumed only by the upstream /chat/completions transport. */
	chatTransport?: CanonicalChatTransportOptions;
	/** Options consumed only by the upstream /messages transport. */
	messagesTransport?: CanonicalMessagesTransportOptions;
	/** Gateway-side file portability policy, normalized from the file-parser plugin. */
	fileParser?: CanonicalFileParserOptions;
	/**
	 * Server-side tools the request asks for (web search, web fetch, code execution), whatever wire
	 * asked. Per deployment each is sent natively, run by the gateway, or lost (`gateway/serverTools`).
	 */
	serverTools?: CanonicalServerTool[];
}

interface CanonicalChatResponseChoice {
	index: number;
	finishReason: CanonicalFinishReason | null;
	/** Exact matched stop sequence when the upstream reports one. */
	stopSequence?: string | null;
	/** Provider-native token log probabilities when available. */
	logprobs?: unknown;
	message: {
		role: "assistant";
		content: string | null;
		phase?: "commentary" | "final_answer";
		/** Visible reasoning/thinking summary, never the raw chain of thought. */
		reasoning?: string | null;
		toolCalls?: CanonicalToolCall[];
		refusal?: string | null;
		/** Native audio output object when the public/upstream chat wire supports it. */
		audio?: Record<string, unknown> | null;
		annotations?: Record<string, unknown>[];
		/** Server-side tool calls made in this turn, in order, by the provider or the gateway. */
		serverToolCalls?: CanonicalServerToolCall[];
		/** Opaque provider-namespaced per-message state (see CanonicalMessage.providerFields). */
		providerFields?: Record<string, unknown>;
	};
}

export interface CanonicalChatResponse {
	id: string;
	/** Epoch in seconds. */
	created: number;
	model: string;
	choices: CanonicalChatResponseChoice[];
	usage: Usage;
	/** The backend configuration fingerprint the provider reported (OpenAI `system_fingerprint`). */
	systemFingerprint?: string;
}

export interface CanonicalChatStreamChunk {
	id: string;
	created: number;
	model: string;
	choices: Array<{
		index: number;
		/** Provider-native token log probabilities when available. */
		logprobs?: unknown;
		delta: {
			role?: "assistant";
			phase?: "commentary" | "final_answer";
			content?: string;
			/** Visible reasoning/thinking summary delta. */
			reasoning?: string;
			/** Zero-based contiguous tool-call ordinal within this choice. */
			toolCalls?: Array<{ index: number } & Partial<CanonicalToolCall>>;
			refusal?: string;
			/** Native streaming audio delta when available. */
			audio?: Record<string, unknown>;
			annotations?: Record<string, unknown>[];
			/** One finished server-side tool call, in the position it happened. */
			serverToolCall?: CanonicalServerToolCall;
			/** Opaque provider-namespaced per-message state (see CanonicalMessage.providerFields). */
			providerFields?: Record<string, unknown>;
		};
		finishReason: CanonicalFinishReason | null;
		/** Exact matched stop sequence when the upstream reports one. */
		stopSequence?: string | null;
	}>;
	/** Only present in the final chunk if includeUsage. */
	usage?: Usage | null;
	/** See CanonicalChatResponse.systemFingerprint. */
	systemFingerprint?: string;
	/**
	 * Usage the provider reported as the stream opened (its input tokens, before any output).
	 * Provisional: the final chunk's `usage` replaces it.
	 */
	initialUsage?: Usage;
}
