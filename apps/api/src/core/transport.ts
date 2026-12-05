/**
 * UPSTREAM TRANSPORT: the interface an adapter uses to talk to the provider. Resolved by CallType,
 * independent of the public endpoint that renders the canonical result.
 *   - chat_completions: POST /chat/completions (OpenAI and compatibles)
 *   - responses:        POST /responses (OpenAI native)
 *   - generate_content: Google AI Studio (Gemini)
 *   - messages:         Anthropic
 *   - images:           OpenAI Images API (/images/generations and /images/edits)
 *   - audio_transcriptions: OpenAI Audio API (/audio/transcriptions, multipart)
 *   - azure_audio_transcriptions_legacy: Azure deployment-based Audio API
 *   - embeddings:       OpenAI-compatible Embeddings API (/embeddings)
 *   - embed_content:    Google Gemini Embeddings API (:embedContent/:batchEmbedContents)
 *   - openrouter_rerank: OpenRouter Rerank API (/rerank)
 *   - cohere_rerank:     Cohere-compatible Rerank API (/rerank)
 *   - openai_decisions:  OpenAI Decisions API (/decisions)
 *   - gemini_decisions:  Google Gemini Decisions API (/v1beta/decisions)
 *   - systemone:         TypeSafe Jev decisions API (/v1/systemone)
 *   - openrouter_decisions: OpenRouter Decisions API (/api/alpha/decisions)
 *   - videos:           OpenAI-compatible Videos API (/videos)
 *   - videos_async:     Async job Videos API (POST /videos -> 202 + polling_url, GET /videos/{job},
 *                       GET /videos/{job}/content?index=N)
 *   - generate_videos:  Google Veo long-running video generation (:predictLongRunning)
 *   - interactions:     Google Interactions API (/interactions)
 *   - bidi_generate_content: Google Live API (BidiGenerateContent WebSocket)
 *   - realtime: OpenAI Realtime API (/v1/realtime WebSocket)
 *   - live: OpenAI GPT-Live (/v1/live/sessions WebSocket, WebRTC and SIP)
 */
export const UPSTREAM_TRANSPORTS = [
	"chat_completions",
	"responses",
	"generate_content",
	"messages",
	"images",
	"audio_transcriptions",
	"azure_audio_transcriptions_legacy",
	"embeddings",
	"embed_content",
	"openrouter_rerank",
	"cohere_rerank",
	"openai_decisions",
	"gemini_decisions",
	"systemone",
	"openrouter_decisions",
	"videos",
	"videos_async",
	"generate_videos",
	"interactions",
	"bidi_generate_content",
	"realtime",
	"live",
] as const;

export type UpstreamTransport = (typeof UPSTREAM_TRANSPORTS)[number];

export function isUpstreamTransport(
	value: unknown,
): value is UpstreamTransport {
	return (
		typeof value === "string" &&
		(UPSTREAM_TRANSPORTS as readonly string[]).includes(value)
	);
}

/** Transports supported by an adapter and which one it uses by default. */
export interface AdapterTransports {
	supported: readonly UpstreamTransport[];
	default: UpstreamTransport;
	/**
	 * Transports a request may switch to automatically when the default cannot carry it. Defaults to
	 * `supported`. Adapters for arbitrary upstreams (`openaicompatible`) restrict this so a server
	 * that only implements Chat Completions is never sent `/responses` without an explicit choice.
	 */
	autoSelectable?: readonly UpstreamTransport[];
}
