import { makeOpenAIDecisionsHandler } from "#adapters/decisions.ts";
import { makeOpenAIStyleAdapter } from "#adapters/openaiStyle.ts";
import type { Adapter, ProviderModule } from "#adapters/types.ts";
import { looksLikeContextWindowError } from "#core/httpError.ts";
import { OPENAI_SERVICE_MODES } from "../openaiServiceMode.ts";
import type { ErrorClass } from "#core/errors.ts";

/** Refines a 400 based on OpenAI's code (context window / content policy). */
function refineBadRequest(message: string, body: unknown): ErrorClass | null {
	const code = (body as { error?: { code?: string } })?.error?.code;
	// The /responses transport does not always fill `code`; we fall back to the message.
	if (
		code === "context_length_exceeded" ||
		looksLikeContextWindowError(message)
	) {
		return "context_window";
	}
	if (code === "content_policy_violation" || code === "content_filter") {
		return "content_policy";
	}
	return null;
}

/**
 * Adapter for the real OpenAI API. Its native UPSTREAM transport is /responses (whether the client
 * uses chat or responses, internally it speaks /responses). Error refinement by code.
 */
const openAIStyle = makeOpenAIStyleAdapter({
	key: "openai",
	label: "OpenAI",
	serviceModes: OPENAI_SERVICE_MODES,
	defaultBaseUrl: "https://api.openai.com/v1",
	defaultTransport: "responses",
	supportedChatTransports: ["responses", "chat_completions"],
	serverTools: {
		responses: ["web_search", "code_execution"],
		chat_completions: ["web_search"],
	},
	responsesWebSocket: true,
	contentInputs: {
		responses: {
			file: {
				sources: ["provider_file_id", "url", "data_url"],
				maxBytes: 50_000_000,
			},
		},
		chat_completions: {
			file: {
				sources: ["provider_file_id", "data_url"],
				maxBytes: 50_000_000,
			},
		},
	},
	maxTokensField: "max_completion_tokens",
	supportsDeveloperRole: true,
	sendOrganization: true,
	refineBadRequest,
	imageTransports: ["images"],
	defaultImageTransport: "images",
	videoTransports: ["videos"],
	defaultVideoTransport: "videos",
	audioTranscriptions: true,
	realtime: true,
	live: true,
	embeddings: true,
});

export const openaiAdapter: Adapter = {
	...openAIStyle,
	supportedCallTypes: new Set([...openAIStyle.supportedCallTypes, "decisions"]),
	decisions: makeOpenAIDecisionsHandler({
		label: "OpenAI",
		defaultBaseUrl: "https://api.openai.com/v1",
		refineBadRequest,
	}),
	transports: {
		...openAIStyle.transports,
		decisions: { supported: ["openai_decisions"], default: "openai_decisions" },
	},
	contentInputs: {
		...openAIStyle.contentInputs,
		openai_decisions: { image: { sources: ["url", "data_url"] } },
	},
};

export const openaiProvider: ProviderModule = { adapter: openaiAdapter };
