import { makeOpenAIStyleAdapter } from "#adapters/openaiStyle.ts";
import type { ProviderModule } from "#adapters/types.ts";

/**
 * Generic adapter for any API compatible with OpenAI Chat Completions or Responses
 * (xAI, Mistral, Groq, Together, vLLM, Ollama, LM Studio...).
 *
 * Conservative for maximum compatibility: `baseUrl` is REQUIRED in credentials, Chat Completions is
 * the default transport (using `max_tokens`, since not all upstreams accept
 * `max_completion_tokens`), and `/responses` is opt-in per deployment via `transportOverrides` or
 * `catalogEntry.operations["text.generate"].transport`.
 */
export const openaicompatibleAdapter = makeOpenAIStyleAdapter({
	key: "openaicompatible",
	label: "OpenAI-compatible",
	defaultTransport: "chat_completions",
	supportedChatTransports: ["chat_completions", "responses"],
	autoSelectableChatTransports: ["chat_completions"],
	maxTokensField: "max_tokens",
	supportsTopK: true,
	imageTransports: ["images", "chat_completions"],
	defaultImageTransport: "images",
	videoTransports: ["videos", "videos_async"],
	defaultVideoTransport: "videos",
	audioTranscriptions: true,
	embeddings: true,
});

// Intentionally no catalog: accepts any model with defaults + whatever the operator declares.
export const openaicompatibleProvider: ProviderModule = {
	adapter: openaicompatibleAdapter,
};
