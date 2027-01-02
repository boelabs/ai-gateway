import { type Message, msg } from "#/shared/i18n/translate.ts";
import type { components } from "#/shared/api/schema";

/**
 * The router vocabulary: the settings types, the strategy and reason enumerations, and the field
 * descriptions the cards are generated from.
 *
 * `api.ts` reads cookies through `next/headers`, so the settings cards and the fallback dialog —
 * all Client Components — cannot import it. Everything they need that is not a network call lives
 * here.
 */
export type RouterSettings = components["schemas"]["RouterSettingsState"];
export type RouterSettingsPatch = components["schemas"]["RouterSettings"];
export type FallbackPolicy = components["schemas"]["FallbackPolicy"];
export type ExecutionPolicy = components["schemas"]["ExecutionPolicy"];
export type ExecutionPolicies = NonNullable<
	RouterSettingsPatch["executionPolicies"]
>;

/** Call types with their own deadlines, in the order an operator meets them. */
export const EXECUTION_CALL_TYPES = [
	{ key: "chat", label: msg("Text (chat, responses, messages)") },
	{ key: "images.generations", label: msg("Image generation") },
	{ key: "images.edits", label: msg("Image edits") },
	{ key: "audio.transcriptions", label: msg("Transcription") },
	{ key: "audio.speech", label: msg("Speech") },
	{ key: "realtime.transcription", label: msg("Realtime transcription") },
	{ key: "realtime.conversation", label: msg("Realtime conversation") },
	{ key: "realtime.translation", label: msg("Realtime translation") },
	{ key: "live.session", label: msg("Live voice sessions") },
	{ key: "embeddings", label: msg("Embeddings") },
	{ key: "rerank", label: msg("Rerank") },
	{ key: "decisions", label: msg("Decisions") },
	{ key: "videos.generations", label: msg("Video jobs") },
] as const satisfies readonly {
	key: keyof ExecutionPolicies;
	label: Message;
}[];

export const ROUTING_STRATEGIES = [
	"balanced",
	"sticky",
	"least-busy",
	"fastest",
	"cheapest",
] as const satisfies readonly RouterSettings["routingStrategy"][];

/**
 * How the gateway treats a parameter the target model declares unsupported. It matters in the
 * playground: under `error`, sending one that a model does not support fails the whole request.
 */
export const PARAMETER_STRATEGIES = ["drop", "error", "allow"] as const;

/** What each strategy does, in the words an operator would choose it by. */
export const ROUTING_STRATEGY_COPY: Record<
	RouterSettings["routingStrategy"],
	{ label: Message; description: Message }
> = {
	balanced: {
		label: msg("Balanced"),
		description: msg(
			"Spreads requests across every deployment. Best when they are all alike.",
		),
	},
	sticky: {
		label: msg("Sticky Routing"),
		description: msg(
			"Keeps each conversation on the same deployment. Best for serverless models.",
		),
	},
	"least-busy": {
		label: msg("Least busy"),
		description: msg(
			"Picks the deployment with the fewest requests in progress. Best for traffic spikes.",
		),
	},
	fastest: {
		label: msg("Fastest"),
		description: msg(
			"Picks the deployment that has been answering soonest. Best when speeds differ.",
		),
	},
	cheapest: {
		label: msg("Cheapest"),
		description: msg(
			"Picks the deployment with the lowest price. Best when they serve the same model.",
		),
	},
};

export const PARAMETER_STRATEGY_LABELS: Record<
	(typeof PARAMETER_STRATEGIES)[number],
	Message
> = {
	drop: msg("Drop them silently"),
	error: msg("Reject the request"),
	allow: msg("Send them anyway"),
};

export const FALLBACK_REASONS = [
	"general",
	"context_window",
	"content_policy",
] as const;

/**
 * A chain is stored as (primaryModel, reason), but "reason" is a column name, not a question an
 * operator can answer. Asking someone to pick `content_policy` from a dropdown makes them reverse
 * engineer what the gateway does with it; three named lists say it outright, and each one carries
 * the sentence that explains when it fires.
 */
export const FALLBACK_KINDS: readonly {
	reason: (typeof FALLBACK_REASONS)[number];
	title: Message;
	description: Message;
	empty: Message;
}[] = [
	{
		reason: "general",
		title: msg("When the pool fails"),
		description: msg(
			"Used when every deployment of the primary model failed for ordinary reasons — upstream errors, timeouts, exhausted retries.",
		),
		empty: msg(
			"Without this, a failing pool returns the error to the caller instead of trying another model.",
		),
	},
	{
		reason: "context_window",
		title: msg("When the prompt is too long"),
		description: msg(
			"Used only when the pool rejected the request for exceeding the model's context window. Send it to a model with more room.",
		),
		empty: msg(
			"Without this, an over-long prompt fails instead of moving to a larger model.",
		),
	},
	{
		reason: "content_policy",
		title: msg("When the content filter blocks it"),
		description: msg(
			"Used only when the pool refused the request on content policy grounds. Send it to a model with different moderation.",
		),
		empty: msg(
			"Without this, a blocked request fails instead of trying a differently moderated model.",
		),
	},
];

/** Error classes that can carry their own failure budget. */
export const ERROR_CLASSES = [
	"timeout",
	"server",
	"rate_limit",
	"auth",
	"not_found",
	"permission",
	"content_policy",
	"context_window",
	"bad_request",
] as const;

export type RouterGroup = "opening" | "cooldown";

/**
 * The router's scalar knobs, grouped the way an operator reasons about them rather than the way the
 * table stores them: what opens a circuit and how long it stays open. The deadlines are a nested
 * per-call-type structure and have their own section.
 */
export const ROUTER_NUMERIC_FIELDS: readonly {
	key: keyof Pick<
		RouterSettings,
		| "allowedFails"
		| "minWindowRequests"
		| "failureWindowSeconds"
		| "cooldownSeconds"
		| "maxCooldownSeconds"
		| "halfOpenProbeSeconds"
		| "configurationCooldownSeconds"
		| "throttleCooldownSeconds"
		| "retryAfterSeconds"
	>;
	group: RouterGroup;
	label: Message;
	hint: Message;
	min: number;
	step?: number;
	unit: string | null;
}[] = [
	{
		key: "allowedFails",
		group: "opening",
		label: msg("Allowed fails"),
		hint: msg("Failures that take it out regardless of the rate."),
		min: 0,
		unit: null,
	},
	{
		key: "minWindowRequests",
		group: "opening",
		label: msg("Minimum attempts"),
		hint: msg("Attempts needed before the rate counts."),
		min: 1,
		unit: null,
	},
	{
		key: "failureWindowSeconds",
		group: "opening",
		label: msg("Failure window"),
		hint: msg("How far back failures are counted."),
		min: 1,
		unit: "s",
	},
	{
		key: "cooldownSeconds",
		group: "cooldown",
		label: msg("Cooldown"),
		hint: msg("Time out after it is taken out. 0 disables it."),
		min: 0,
		unit: "s",
	},
	{
		key: "maxCooldownSeconds",
		group: "cooldown",
		label: msg("Max cooldown"),
		hint: msg("Longest a cooldown can grow to."),
		min: 1,
		unit: "s",
	},
	{
		key: "halfOpenProbeSeconds",
		group: "cooldown",
		label: msg("Half-open probe"),
		hint: msg("How long one recovery probe may run."),
		min: 1,
		unit: "s",
	},
	{
		key: "configurationCooldownSeconds",
		group: "cooldown",
		label: msg("Configuration cooldown"),
		hint: msg("After a 401, 403 or 404."),
		min: 1,
		unit: "s",
	},
	{
		key: "throttleCooldownSeconds",
		group: "cooldown",
		label: msg("Throttle cooldown"),
		hint: msg("After a 429, shared across a shared quota."),
		min: 1,
		unit: "s",
	},
	{
		key: "retryAfterSeconds",
		group: "cooldown",
		label: msg("Retry after"),
		hint: msg("Least wait before retrying the same upstream."),
		min: 0,
		unit: "s",
	},
];

export type RouterNumericKey = (typeof ROUTER_NUMERIC_FIELDS)[number]["key"];

/**
 * The number boxes of a form, by name. An empty box is left out rather than read as zero: what the
 * operator did not fill in is not a value to write.
 */
export function readNumbers<K extends string>(
	form: FormData,
	keys: readonly K[],
): Partial<Record<K, number>> {
	const numbers: Partial<Record<K, number>> = {};
	for (const key of keys) {
		const raw = form.get(key);
		if (typeof raw === "string" && raw.trim() !== "") {
			numbers[key] = Number(raw);
		}
	}
	return numbers;
}

export type DashboardSettings = components["schemas"]["DashboardSettingsState"];
export type DashboardSettingsPatch = components["schemas"]["DashboardSettings"];
