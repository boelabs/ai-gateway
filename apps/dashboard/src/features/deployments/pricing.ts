import type { components } from "#/shared/api/schema";
import { z } from "zod/v4";

import {
	type Translate,
	type Message,
	english,
	msg,
} from "#/shared/i18n/translate.ts";

export type Pricing = NonNullable<
	components["schemas"]["CreateDeployment"]["pricing"]
>;
export type PricingTier = NonNullable<Pricing["tiers"]>[number];

export const PRICING_RATE_FIELDS = [
	"inputCentsPerMTokens",
	"outputCentsPerMTokens",
	"cacheReadCentsPerMTokens",
	"cacheWriteCentsPerMTokens",
	"imageInputCentsPerMTokens",
	"imageOutputCentsPerMTokens",
	"audioInputCentsPerMTokens",
	"audioOutputCentsPerMTokens",
	"videoOutputCentsPerMTokens",
	"searchUnitCents",
] as const;
export type PricingRateField = (typeof PRICING_RATE_FIELDS)[number];

const TEXT_RATES = [
	"inputCentsPerMTokens",
	"outputCentsPerMTokens",
	"cacheReadCentsPerMTokens",
	"cacheWriteCentsPerMTokens",
] as const;
const AUDIO_RATES = [
	"inputCentsPerMTokens",
	"outputCentsPerMTokens",
	"audioInputCentsPerMTokens",
	"audioOutputCentsPerMTokens",
] as const;
const IMAGE_RATES = [
	"inputCentsPerMTokens",
	"outputCentsPerMTokens",
	"imageInputCentsPerMTokens",
	"imageOutputCentsPerMTokens",
] as const;
/** The rates each operation is billed by. */
const OPERATION_RATES: Record<string, readonly PricingRateField[]> = {
	"text.generate": TEXT_RATES,
	"image.generate": IMAGE_RATES,
	"image.edit": IMAGE_RATES,
	"video.generate": ["inputCentsPerMTokens", "videoOutputCentsPerMTokens"],
	"audio.transcribe": AUDIO_RATES,
	"audio.speech": AUDIO_RATES,
	"audio.transcribe.realtime": AUDIO_RATES,
	"audio.converse.realtime": AUDIO_RATES,
	"audio.translate.realtime": AUDIO_RATES,
	"audio.live": AUDIO_RATES,
	"embedding.create": ["inputCentsPerMTokens"],
	rerank: ["inputCentsPerMTokens", "searchUnitCents"],
	"decision.create": ["inputCentsPerMTokens", "outputCentsPerMTokens"],
};

/**
 * The rates worth showing for a model: those its operations are billed by, plus any already set,
 * in the usual order. An operation nobody knows here shows the text rates.
 */
export function relevantRates(
	operations: readonly string[],
	pricing: Pricing | undefined,
): PricingRateField[] {
	const relevant = new Set<PricingRateField>(
		operations.length > 0
			? operations.flatMap((id) => OPERATION_RATES[id] ?? TEXT_RATES)
			: TEXT_RATES,
	);
	return PRICING_RATE_FIELDS.filter(
		(field) =>
			relevant.has(field) ||
			pricing?.[field] !== undefined ||
			pricing?.tiers?.some(
				(tier) => field in tier && tier[field as keyof typeof tier] != null,
			),
	);
}

const tokenRates = {
	inputCentsPerMTokens: z.number().nonnegative().optional(),
	outputCentsPerMTokens: z.number().nonnegative().optional(),
	cacheReadCentsPerMTokens: z.number().nonnegative().optional(),
	cacheWriteCentsPerMTokens: z.number().nonnegative().optional(),
	cacheWriteCentsPerMTokensByTtl: z
		.record(z.string().regex(/^[1-9][0-9]*$/u), z.number().nonnegative())
		.optional(),
	imageInputCentsPerMTokens: z.number().nonnegative().optional(),
	imageOutputCentsPerMTokens: z.number().nonnegative().optional(),
	audioInputCentsPerMTokens: z.number().nonnegative().optional(),
	audioOutputCentsPerMTokens: z.number().nonnegative().optional(),
};
const pricingSchema = z
	.object({
		...tokenRates,
		videoOutputCentsPerMTokens: z.number().nonnegative().optional(),
		searchUnitCents: z.number().nonnegative().optional(),
		tiers: z
			.array(
				z
					.object({
						aboveInputTokens: z.number().int().positive(),
						...tokenRates,
					})
					.strict(),
			)
			.refine(
				(tiers) =>
					new Set(tiers.map((tier) => tier.aboveInputTokens)).size ===
					tiers.length,
				msg("Context tier thresholds must be unique."),
			)
			.optional(),
	})
	.strict();

export function parsePricing(
	value: unknown,
	t: Translate = english,
): Pricing | undefined {
	if (value === undefined || value === null) {
		return undefined;
	}
	const result = pricingSchema.safeParse(value);
	if (!result.success) {
		throw new Error(
			t("Invalid pricing: {issues}", {
				issues: result.error.issues
					.map(
						(issue) =>
							`${issue.path.join(".")}: ${t(issue.message as Message)}`,
					)
					.join("; "),
			}),
		);
	}
	return result.data;
}
