import type { AdapterOperation, CreateDeploymentInput } from "./common";
import { parseObject } from "#/shared/lib/parseObject.ts";
import { z } from "zod/v4";

import {
	type Translate,
	type Message,
	english,
	msg,
} from "#/shared/i18n/translate.ts";

export type CustomEntry = NonNullable<CreateDeploymentInput["catalogEntry"]>;

/** The gateway names operations in English; these are the same names, translated. */
const OPERATION_LABELS: Record<string, Message> = {
	"text.generate": msg("Text generation"),
	"image.generate": msg("Image generation"),
	"image.edit": msg("Image editing"),
	"video.generate": msg("Video generation"),
	"audio.transcribe": msg("Audio transcription"),
	"audio.speech": msg("Speech generation"),
	"audio.transcribe.realtime": msg("Realtime transcription"),
	"audio.converse.realtime": msg("Realtime conversation"),
	"audio.translate.realtime": msg("Realtime translation"),
	"audio.live": msg("Live voice sessions"),
	"embedding.create": msg("Embeddings"),
	rerank: msg("Reranking"),
	"decision.create": msg("Decisions"),
};

export function operationLabel(
	operation: Pick<AdapterOperation, "id" | "label">,
	t: Translate = english,
): string {
	const known = OPERATION_LABELS[operation.id];
	return known ? t(known) : operation.label;
}

interface TransportInfo {
	label: string;
	description: string;
	byOperation?: Record<string, string>;
}

const TRANSPORT_INFO: Record<string, TransportInfo> = {
	chat_completions: {
		label: "Chat Completions",
		description: "POST /chat/completions — broadest compatibility.",
		byOperation: {
			"image.generate": "POST /chat/completions — omni chat image generation.",
			"image.edit": "POST /chat/completions — omni chat image editing.",
		},
	},
	responses: {
		label: "Responses",
		description: "POST /responses — native Responses API.",
	},
	generate_content: {
		label: "Generate Content",
		description: "Gemini :generateContent API.",
	},
	messages: {
		label: "Messages",
		description: "POST /messages — Anthropic Messages API.",
	},
	images: {
		label: "Images",
		description: "POST /images/generations & /images/edits.",
		byOperation: {
			"image.generate": "POST /images/generations.",
			"image.edit": "POST /images/edits.",
		},
	},
	audio_transcriptions: {
		label: "Audio Transcriptions",
		description: "POST /audio/transcriptions (multipart).",
	},
	azure_audio_transcriptions_legacy: {
		label: "Azure Audio (legacy)",
		description: "Deployment-based Azure audio API.",
	},
	embeddings: {
		label: "Embeddings",
		description: "POST /embeddings.",
	},
	embed_content: {
		label: "Embed Content",
		description: "Gemini :embedContent API.",
	},
	openrouter_rerank: {
		label: "OpenRouter Rerank",
		description: "POST /rerank.",
	},
	cohere_rerank: {
		label: "Cohere Rerank",
		description: "POST /rerank (Cohere shape).",
	},
	openai_decisions: {
		label: "OpenAI Decisions",
		description: "POST /decisions.",
	},
	gemini_decisions: {
		label: "Gemini Decisions",
		description: "POST /v1beta/decisions.",
	},
	systemone: {
		label: "SystemOne",
		description: "POST /v1/systemone.",
	},
	openrouter_decisions: {
		label: "OpenRouter Decisions",
		description: "POST /api/alpha/decisions.",
	},
	videos: {
		label: "Videos",
		description: "POST /videos — OpenAI-shaped video API.",
	},
	videos_async: {
		label: "Async Videos",
		description: "POST /videos — async job polling API.",
	},
	generate_videos: {
		label: "Generate Videos",
		description: "Veo :predictLongRunning API.",
	},
	interactions: {
		label: "Interactions",
		description: "POST /interactions.",
	},
	bidi_generate_content: {
		label: "Gemini Live",
		description: "BidiGenerateContent WebSocket.",
	},
	realtime: {
		label: "Realtime",
		description: "/realtime WebSocket.",
	},
	live: {
		label: "Live Sessions",
		description: "/live/sessions.",
	},
};

export interface TransportOption {
	value: string;
	label: string;
	description?: string;
	isDefault: boolean;
	unavailable: boolean;
}

export function transportLabel(transport: string): string {
	return TRANSPORT_INFO[transport]?.label ?? transport;
}

export function transportDescription(
	transport: string,
	operationId?: string,
): string | undefined {
	const info = TRANSPORT_INFO[transport];
	if (!info) {
		return undefined;
	}
	return (
		(operationId ? info.byOperation?.[operationId] : undefined) ??
		info.description
	);
}

/**
 * Deduplicated transports for one operation, default first. Never emits a separate "Adapter
 * default" placeholder alongside the same transport; an unavailable stored override is kept
 * visible so the operator can replace it.
 */
export function transportOptionsFor(
	operation: Pick<AdapterOperation, "id" | "transports" | "defaultTransport">,
	current: string,
	t: Translate = english,
): TransportOption[] {
	const ordered: string[] = [];
	const seen = new Set<string>();
	const push = (value: string | null | undefined) => {
		if (!value || seen.has(value)) {
			return;
		}
		seen.add(value);
		ordered.push(value);
	};
	if (
		operation.defaultTransport &&
		operation.transports.includes(operation.defaultTransport)
	) {
		push(operation.defaultTransport);
	}
	for (const transport of operation.transports) {
		push(transport);
	}
	const options: TransportOption[] = ordered.map((value) => {
		const description = transportDescription(value, operation.id);
		return {
			value,
			label: transportLabel(value),
			...(description === undefined ? {} : { description }),
			isDefault: value === operation.defaultTransport,
			unavailable: false,
		};
	});
	if (current && !seen.has(current)) {
		options.push({
			value: current,
			label: t("{transport} (unavailable)", {
				transport: transportLabel(current),
			}),
			description: t("Stored on this deployment, not offered by this adapter."),
			isDefault: false,
			unavailable: true,
		});
	}
	return options;
}

export function declaredTransport(
	profile: Record<string, unknown> | undefined,
): string | undefined {
	return typeof profile?.transport === "string" && profile.transport.trim()
		? profile.transport
		: undefined;
}

export function effectiveTransport(
	operation: Pick<AdapterOperation, "id" | "transports" | "defaultTransport">,
	profile: Record<string, unknown> | undefined,
	transports: Record<string, string>,
): string {
	return (
		transports[operation.id] ??
		declaredTransport(profile) ??
		operation.defaultTransport ??
		operation.transports[0] ??
		""
	);
}

export function updateTransportOverride(
	transports: Record<string, string>,
	operation: Pick<AdapterOperation, "id" | "defaultTransport">,
	nextTransport: string,
): Record<string, string> {
	const next = { ...transports };
	if (!nextTransport || nextTransport === operation.defaultTransport) {
		delete next[operation.id];
	} else {
		next[operation.id] = nextTransport;
	}
	return next;
}

export function clearProfileTransport(
	entry: CustomEntry,
	operationId: string,
): CustomEntry {
	const profile = entry.operations[operationId];
	if (!profile || profile.transport === undefined) {
		return entry;
	}
	return updateProfile(entry, operationId, { transport: undefined });
}

/**
 * Reconciles deployment-level overrides after a Technical JSON edit: drops overrides for removed
 * operations, and yields to any explicit `transport` the operator wrote inside an operation.
 */
export function syncTransportsAfterTechnicalEdit(
	transports: Record<string, string>,
	entry: CustomEntry,
): Record<string, string> {
	return Object.fromEntries(
		Object.entries(transports).filter(([id]) => {
			const profile = entry.operations[id];
			return profile !== undefined && declaredTransport(profile) === undefined;
		}),
	);
}

const objectSchema = z.record(z.string(), z.unknown());
const entrySchema = z
	.object({
		operations: z
			.record(z.string(), objectSchema)
			.refine(
				(operations) => Object.keys(operations).length > 0,
				msg("Select at least one operation."),
			),
	})
	.catchall(z.unknown());

export function parseCustomEntry(
	text: string,
	t: Translate = english,
): CustomEntry {
	const result = entrySchema.safeParse(
		parseObject(text, t("Custom configuration"), t),
	);
	if (!result.success) {
		throw new Error(
			t(
				"Custom configuration must contain at least one operation with an object profile.",
			),
		);
	}
	return result.data;
}

export function objectValue(value: unknown): Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value)
		? Object.fromEntries(Object.entries(value))
		: {};
}

export function stringListValue(value: unknown): string[] {
	return Array.isArray(value)
		? value.filter(
				(item): item is string =>
					typeof item === "string" && item.trim().length > 0,
			)
		: [];
}

export function operationTemplate(id: string): Record<string, unknown> {
	switch (id) {
		case "text.generate":
			return {
				capabilities: {
					tools: false,
					vision: false,
					reasoning: false,
					structuredOutputs: false,
				},
			};
		case "image.generate":
		case "image.edit":
			return {
				outputFormats: ["png"],
				responseFormats: ["b64_json"],
				sizes: { "1024x1024": {} },
			};
		case "video.generate":
			return { durations: ["5"], sizes: { "1280x720": {} } };
		case "audio.transcribe":
			return { responseFormats: ["json"] };
		case "audio.speech":
			return { responseFormats: ["mp3"] };
		case "audio.live":
		case "audio.translate.realtime":
			return {};
		case "embedding.create":
			return {};
		case "rerank":
			return { documentModalities: ["text"] };
		case "decision.create":
			return {
				questionKinds: ["binary", "choice", "score"],
				inputModalities: ["text"],
			};
		default:
			throw new Error(`Unsupported operation: ${id}`);
	}
}

export function initialCustomEntry(operationIds: string[]): CustomEntry {
	const first = operationIds.includes("text.generate")
		? "text.generate"
		: operationIds[0];
	return { operations: first ? { [first]: operationTemplate(first) } : {} };
}

export function updateProfile(
	entry: CustomEntry,
	id: string,
	patch: Record<string, unknown>,
): CustomEntry {
	const profile = { ...entry.operations[id], ...patch };
	return {
		...entry,
		operations: {
			...entry.operations,
			[id]: Object.fromEntries(
				Object.entries(profile).filter(([, value]) => value !== undefined),
			),
		},
	};
}

export function selectedTransports(
	entry: CustomEntry,
	transports: Record<string, string>,
): Record<string, string> {
	return Object.fromEntries(
		Object.entries(transports).filter(
			([id]) => entry.operations[id] !== undefined,
		),
	);
}
