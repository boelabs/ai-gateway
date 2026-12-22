import { EFFORT_ORDER, type ReasoningControlKind } from "#core/reasoning.ts";
import { ADAPTER_KEY_PATTERN, ADAPTER_KEY_RULE } from "#adapters/key.ts";
import { LIVE_DELEGATION_TYPES, LIVE_TRANSPORTS } from "#core/live.ts";
import type { OperationProfiles } from "#profiles/types.ts";
import { SPEECH_RESPONSE_FORMATS } from "#core/speech.ts";
import { PARAMETER_SUPPORT_MODES } from "./parameters.ts";
import type { CatalogEntry } from "./types.ts";
import { VIDEO_TASKS } from "#core/videos.ts";
import { readFileSync } from "node:fs";

interface CatalogProviderInfo {
	id: string;
	adapterKey: string;
	docs?: string[];
	notes?: string;
}

export interface CatalogDocument {
	$schema?: string;
	schemaVersion: 1;
	provider: CatalogProviderInfo;
	models: Record<string, CatalogEntry>;
}

export interface LoadCatalogOptions {
	adapterKey?: string;
}

const OPERATION_IDS = new Set<keyof OperationProfiles>([
	"text.generate",
	"image.generate",
	"image.edit",
	"video.generate",
	"audio.transcribe",
	"audio.speech",
	"audio.transcribe.realtime",
	"audio.converse.realtime",
	"audio.translate.realtime",
	"audio.live",
	"embedding.create",
	"rerank",
	"decision.create",
]);

const REASONING_KINDS = new Set<ReasoningControlKind>([
	"openai_effort",
	"openai_body",
	"anthropic_adaptive",
	"anthropic_budget",
	"gemini_level",
	"gemini_budget",
	"chat_template_flag",
	"fixed",
]);

// Deliberately minimal: only data the gateway actually consumes (operations/pricing) plus the few
// human-facing fields (deprecated/retiresOn/notes/needsHumanReview). Descriptive metadata (lifecycle, modalities,
// sources, aliases...) was removed on purpose - anything else here is an unknown-field failure.
const MODEL_KEYS = new Set([
	"deprecated",
	"retiresOn",
	"operations",
	"pricing",
	"notes",
	"needsHumanReview",
]);

/** The provider's display name is the adapter's `label`, so a catalog does not carry one. */
const PROVIDER_KEYS = new Set(["id", "adapterKey", "docs", "notes"]);

const PARAMETER_MODES = new Set<string>(PARAMETER_SUPPORT_MODES);
const VIDEO_TASK_SET = new Set<string>(VIDEO_TASKS);

function isRecord(value: unknown): value is Record<string, unknown> {
	return typeof value === "object" && value !== null && !Array.isArray(value);
}

function fail(path: string, message: string): never {
	throw new Error(`Invalid JSON catalog at ${path}: ${message}`);
}

function assertString(value: unknown, path: string): asserts value is string {
	if (typeof value !== "string" || value.length === 0) {
		fail(path, "must be a non-empty string");
	}
}

function assertAdapterKey(
	value: unknown,
	path: string,
): asserts value is string {
	assertString(value, path);
	if (!ADAPTER_KEY_PATTERN.test(value)) {
		fail(path, ADAPTER_KEY_RULE);
	}
}

function assertNumber(value: unknown, path: string): asserts value is number {
	if (typeof value !== "number" || !Number.isFinite(value)) {
		fail(path, "must be a finite number");
	}
}

function assertBoolean(value: unknown, path: string): asserts value is boolean {
	if (typeof value !== "boolean") {
		fail(path, "must be a boolean");
	}
}

function assertStringArray(
	value: unknown,
	path: string,
): asserts value is string[] {
	if (!Array.isArray(value)) {
		fail(path, "must be an array");
	}
	for (const [i, item] of value.entries()) {
		assertString(item, `${path}[${i}]`);
	}
}

function validateCacheWritePrices(value: unknown, path: string): void {
	if (value === undefined) {
		return;
	}
	if (!isRecord(value)) {
		fail(path, "must be an object");
	}
	for (const [ttl, rate] of Object.entries(value)) {
		if (!/^[1-9][0-9]*$/u.test(ttl)) {
			fail(path, "keys must be positive lifetimes in seconds");
		}
		assertNumber(rate, `${path}.${ttl}`);
		if (rate < 0) {
			fail(`${path}.${ttl}`, "must be nonnegative");
		}
	}
}

function validatePricing(value: unknown, path: string): void {
	if (value === undefined) {
		return;
	}
	if (!isRecord(value)) {
		fail(path, "must be an object");
	}
	validateTokenPricing(value, path);
	validateScheduledPricing(value.scheduled, `${path}.scheduled`, value);
	if (value.serviceTiers !== undefined) {
		if (!isRecord(value.serviceTiers)) {
			fail(`${path}.serviceTiers`, "must be an object");
		}
		for (const [tier, rates] of Object.entries(value.serviceTiers)) {
			if (!/^[a-z][a-z0-9_-]{0,31}$/u.test(tier)) {
				fail(`${path}.serviceTiers.${tier}`, "is not a service tier name");
			}
			if (!isRecord(rates)) {
				fail(`${path}.serviceTiers.${tier}`, "must be an object");
			}
			if (rates.serviceTiers !== undefined) {
				fail(`${path}.serviceTiers.${tier}.serviceTiers`, "cannot be nested");
			}
			validateTokenPricing(rates, `${path}.serviceTiers.${tier}`);
		}
	}
}

/**
 * Announced price changes: dated, in ascending order, each a complete pricing of its own (it replaces
 * the base rates from that day, so a partial one would silently price the missing fields at zero).
 */
function validateScheduledPricing(
	value: unknown,
	path: string,
	base: Record<string, unknown>,
): void {
	if (value === undefined) {
		return;
	}
	const baseServiceTiers = isRecord(base.serviceTiers)
		? Object.keys(base.serviceTiers).sort()
		: [];
	const baseToolCalls = isRecord(base.serverToolCallCents)
		? Object.keys(base.serverToolCallCents)
		: [];
	if (!Array.isArray(value) || value.length === 0) {
		fail(path, "must be a non-empty array");
	}
	let previous = "";
	for (const [index, entry] of value.entries()) {
		const at = `${path}[${index}]`;
		if (!isRecord(entry)) {
			fail(at, "must be an object");
		}
		const { effectiveFrom, pricing } = entry;
		if (typeof effectiveFrom !== "string" || !isCalendarDate(effectiveFrom)) {
			fail(`${at}.effectiveFrom`, "must be a YYYY-MM-DD date");
		}
		if (effectiveFrom <= previous) {
			fail(`${at}.effectiveFrom`, "must be later than the previous entry");
		}
		previous = effectiveFrom;
		if (!isRecord(pricing) || Object.keys(pricing).length === 0) {
			fail(
				`${at}.pricing`,
				"must declare the full pricing in effect from that date",
			);
		}
		if (pricing.scheduled !== undefined) {
			fail(`${at}.pricing.scheduled`, "cannot be nested");
		}
		// The entry replaces the whole pricing, tiers included: one that dropped a tier would make the
		// model stop serving that mode (`model:flex`) on the day it takes effect.
		const tiers = isRecord(pricing.serviceTiers)
			? Object.keys(pricing.serviceTiers).sort()
			: [];
		if (tiers.join(",") !== baseServiceTiers.join(",")) {
			fail(
				`${at}.pricing.serviceTiers`,
				`must price the same service tiers as the current pricing (${baseServiceTiers.join(", ") || "none"})`,
			);
		}
		for (const kind of baseToolCalls) {
			const rates = pricing.serverToolCallCents;
			if (!(isRecord(rates) && kind in rates)) {
				fail(
					`${at}.pricing.serverToolCallCents.${kind}`,
					"must keep pricing the server tool calls of the current pricing",
				);
			}
		}
		validatePricing(pricing, `${at}.pricing`);
	}
}

function validateDurationLimits(value: unknown, path: string): void {
	if (value === undefined) {
		return;
	}
	if (!isRecord(value)) {
		fail(path, "must be an object");
	}
	for (const key of Object.keys(value)) {
		if (
			![
				"maxSecondsWithLastFrame",
				"maxSecondsByTask",
				"videoReferences",
			].includes(key)
		) {
			fail(`${path}.${key}`, "is not a duration limit");
		}
	}
	if (value.maxSecondsWithLastFrame !== undefined) {
		assertNumber(
			value.maxSecondsWithLastFrame,
			`${path}.maxSecondsWithLastFrame`,
		);
	}
	if (value.maxSecondsByTask !== undefined) {
		if (!isRecord(value.maxSecondsByTask)) {
			fail(`${path}.maxSecondsByTask`, "must be an object");
		}
		for (const [task, seconds] of Object.entries(value.maxSecondsByTask)) {
			if (!VIDEO_TASK_SET.has(task)) {
				fail(`${path}.maxSecondsByTask`, `unknown video task "${task}"`);
			}
			assertNumber(seconds, `${path}.maxSecondsByTask.${task}`);
		}
	}
	if (value.videoReferences !== undefined) {
		const refs = value.videoReferences;
		if (!isRecord(refs)) {
			fail(`${path}.videoReferences`, "must be an object");
		}
		assertNumber(refs.aboveSeconds, `${path}.videoReferences.aboveSeconds`);
		assertNumber(refs.max, `${path}.videoReferences.max`);
	}
}

function validateTokenPricing(
	value: Record<string, unknown>,
	path: string,
): void {
	for (const key of [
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
		"imageOutputCentsPerImage",
		"audioInputCentsPerSecond",
	]) {
		if (value[key] !== undefined) {
			assertNumber(value[key], `${path}.${key}`);
		}
	}
	validateCacheWritePrices(
		value.cacheWriteCentsPerMTokensByTtl,
		`${path}.cacheWriteCentsPerMTokensByTtl`,
	);
	if (value.serverToolCallCents !== undefined) {
		if (!isRecord(value.serverToolCallCents)) {
			fail(`${path}.serverToolCallCents`, "must be an object");
		}
		for (const [kind, cents] of Object.entries(value.serverToolCallCents)) {
			assertNumber(cents, `${path}.serverToolCallCents.${kind}`);
		}
	}
	if (value.imageOutputCentsPerImageByVariant !== undefined) {
		if (!isRecord(value.imageOutputCentsPerImageByVariant)) {
			fail(`${path}.imageOutputCentsPerImageByVariant`, "must be an object");
		}
		for (const [variant, cents] of Object.entries(
			value.imageOutputCentsPerImageByVariant,
		)) {
			assertNumber(
				cents,
				`${path}.imageOutputCentsPerImageByVariant.${variant}`,
			);
		}
	}
	if (value.tiers !== undefined) {
		if (!Array.isArray(value.tiers)) {
			fail(`${path}.tiers`, "must be an array");
		}
		for (const [i, tier] of value.tiers.entries()) {
			if (!isRecord(tier)) {
				fail(`${path}.tiers[${i}]`, "must be an object");
			}
			validateCacheWritePrices(
				tier.cacheWriteCentsPerMTokensByTtl,
				`${path}.tiers[${i}].cacheWriteCentsPerMTokensByTtl`,
			);
			assertNumber(
				tier.aboveInputTokens,
				`${path}.tiers[${i}].aboveInputTokens`,
			);
			for (const key of [
				"inputCentsPerMTokens",
				"outputCentsPerMTokens",
				"cacheReadCentsPerMTokens",
				"cacheWriteCentsPerMTokens",
				"imageInputCentsPerMTokens",
				"imageOutputCentsPerMTokens",
				"audioInputCentsPerMTokens",
				"audioOutputCentsPerMTokens",
			]) {
				if (tier[key] !== undefined) {
					assertNumber(tier[key], `${path}.tiers[${i}].${key}`);
				}
			}
		}
	}
}

function validateCapabilities(value: unknown, path: string): void {
	if (value === undefined) {
		return;
	}
	if (!isRecord(value)) {
		fail(path, "must be an object");
	}
	for (const key of [
		"tools",
		"strictTools",
		"vision",
		"reasoning",
		"structuredOutputs",
	]) {
		if (value[key] !== undefined) {
			assertBoolean(value[key], `${path}.${key}`);
		}
	}
}

const GEMINI_THINKING_LEVELS: ReadonlySet<string> = new Set([
	"minimal",
	"low",
	"medium",
	"high",
	"xhigh",
]);

function validateReasoning(value: unknown, path: string): void {
	if (value === undefined) {
		return;
	}
	if (!isRecord(value)) {
		fail(path, "must be an object");
	}
	assertString(value.kind, `${path}.kind`);
	if (!REASONING_KINDS.has(value.kind as ReasoningControlKind)) {
		fail(`${path}.kind`, `unknown kind "${value.kind}"`);
	}
	assertStringArray(value.levels, `${path}.levels`);
	for (const level of value.levels) {
		if (!(EFFORT_ORDER as readonly string[]).includes(level)) {
			fail(`${path}.levels`, `unknown effort "${level}"`);
		}
	}
	if (value.budgets !== undefined) {
		if (!isRecord(value.budgets)) {
			fail(`${path}.budgets`, "must be an object");
		}
		for (const [level, tokens] of Object.entries(value.budgets)) {
			if (!(EFFORT_ORDER as readonly string[]).includes(level)) {
				fail(`${path}.budgets`, `unknown effort "${level}"`);
			}
			assertNumber(tokens, `${path}.budgets.${level}`);
		}
	}
	if (value.upstreamEffortMap !== undefined) {
		if (!isRecord(value.upstreamEffortMap)) {
			fail(`${path}.upstreamEffortMap`, "must be an object");
		}
		for (const [level, upstream] of Object.entries(value.upstreamEffortMap)) {
			if (!(EFFORT_ORDER as readonly string[]).includes(level)) {
				fail(`${path}.upstreamEffortMap`, `unknown effort "${level}"`);
			}
			assertString(upstream, `${path}.upstreamEffortMap.${level}`);
		}
	}
	if (value.kind === "gemini_level") {
		const mapped = isRecord(value.upstreamEffortMap)
			? value.upstreamEffortMap
			: {};
		for (const level of value.levels) {
			if (!(GEMINI_THINKING_LEVELS.has(level) || level in mapped)) {
				fail(
					`${path}.levels`,
					`"${level}" is not a Gemini thinkingLevel; declare only levels the model accepts`,
				);
			}
		}
	}
	if (value.effortField !== undefined) {
		assertString(value.effortField, `${path}.effortField`);
	}
	if (value.bodyField !== undefined) {
		if (!isRecord(value.bodyField)) {
			fail(`${path}.bodyField`, "must be an object");
		}
		assertString(value.bodyField.param, `${path}.bodyField.param`);
	}
	if (value.chatTemplateFlag !== undefined) {
		if (!isRecord(value.chatTemplateFlag)) {
			fail(`${path}.chatTemplateFlag`, "must be an object");
		}
		assertString(
			value.chatTemplateFlag.param,
			`${path}.chatTemplateFlag.param`,
		);
	}
	if (value.kind === "openai_body" && value.bodyField === undefined) {
		fail(`${path}.bodyField`, 'is required when kind is "openai_body"');
	}
	if (value.kind !== "openai_body" && value.bodyField !== undefined) {
		fail(`${path}.bodyField`, 'is only allowed when kind is "openai_body"');
	}
	if (value.kind !== "openai_body" && value.effortField !== undefined) {
		fail(`${path}.effortField`, 'is only allowed when kind is "openai_body"');
	}
	if (
		value.kind === "chat_template_flag" &&
		value.chatTemplateFlag === undefined
	) {
		fail(
			`${path}.chatTemplateFlag`,
			'is required when kind is "chat_template_flag"',
		);
	}
	if (
		value.kind !== "chat_template_flag" &&
		value.chatTemplateFlag !== undefined
	) {
		fail(
			`${path}.chatTemplateFlag`,
			'is only allowed when kind is "chat_template_flag"',
		);
	}
	if (
		(value.kind === "anthropic_budget" || value.kind === "gemini_budget") &&
		value.levels.includes("max") &&
		(!isRecord(value.budgets) || value.budgets.max === undefined)
	) {
		fail(
			`${path}.budgets.max`,
			'is required when a budget-based reasoning spec declares "max"',
		);
	}
}

function validateParameterSupport(value: unknown, path: string): void {
	if (typeof value === "boolean") {
		return;
	}
	if (!isRecord(value)) {
		fail(path, "must be a boolean or object");
	}
	if (value.mode !== undefined) {
		assertString(value.mode, `${path}.mode`);
		if (!PARAMETER_MODES.has(value.mode)) {
			fail(`${path}.mode`, `unknown mode "${value.mode}"`);
		}
	}
	if (value.min !== undefined) {
		assertNumber(value.min, `${path}.min`);
	}
	if (value.max !== undefined) {
		assertNumber(value.max, `${path}.max`);
	}
	if (value.values !== undefined) {
		if (!Array.isArray(value.values)) {
			fail(`${path}.values`, "must be an array");
		}
		for (const [i, item] of value.values.entries()) {
			if (
				typeof item !== "string" &&
				typeof item !== "number" &&
				typeof item !== "boolean"
			) {
				fail(`${path}.values[${i}]`, "must be a string, number, or boolean");
			}
		}
	}
	if (value.upstreamField !== undefined) {
		assertString(value.upstreamField, `${path}.upstreamField`);
	}
	if (value.notes !== undefined) {
		assertString(value.notes, `${path}.notes`);
	}
}

function validateParameters(value: unknown, path: string): void {
	if (value === undefined) {
		return;
	}
	if (!isRecord(value)) {
		fail(path, "must be an object");
	}
	for (const [name, support] of Object.entries(value)) {
		assertString(name, `${path} key`);
		validateParameterSupport(support, `${path}.${name}`);
	}
}

function validateOperations(value: unknown, path: string): void {
	if (!isRecord(value)) {
		fail(path, "must be an object");
	}
	for (const [operation, profile] of Object.entries(value)) {
		if (!OPERATION_IDS.has(operation as keyof OperationProfiles)) {
			fail(path, `unknown operation "${operation}"`);
		}
		if (!isRecord(profile)) {
			fail(`${path}.${operation}`, "must be an object");
		}
		if (operation === "text.generate") {
			validateCapabilities(
				profile.capabilities,
				`${path}.${operation}.capabilities`,
			);
			if (profile.maxInputTokens !== undefined) {
				assertNumber(
					profile.maxInputTokens,
					`${path}.${operation}.maxInputTokens`,
				);
			}
			if (profile.maxOutputTokens !== undefined) {
				assertNumber(
					profile.maxOutputTokens,
					`${path}.${operation}.maxOutputTokens`,
				);
			}
			validateReasoning(profile.reasoning, `${path}.${operation}.reasoning`);
			validateParameters(profile.parameters, `${path}.${operation}.parameters`);
		} else if (operation === "embedding.create") {
			for (const key of [
				"dimensions",
				"minDimensions",
				"maxDimensions",
				"maxInputs",
				"maxInputTokens",
				"maxTotalTokens",
				"maxInputBytes",
				"maxTotalInputBytes",
			]) {
				if (profile[key] !== undefined) {
					assertNumber(profile[key], `${path}.${operation}.${key}`);
				}
			}
			for (const key of ["supportsDimensions", "supportsTokenInput"]) {
				if (profile[key] !== undefined) {
					assertBoolean(profile[key], `${path}.${operation}.${key}`);
				}
			}
			if (profile.encodingFormats !== undefined) {
				assertStringArray(
					profile.encodingFormats,
					`${path}.${operation}.encodingFormats`,
				);
				for (const format of profile.encodingFormats) {
					if (format !== "float" && format !== "base64") {
						fail(
							`${path}.${operation}.encodingFormats`,
							`unknown format "${format}"`,
						);
					}
				}
			}
		} else if (operation === "audio.speech") {
			assertStringArray(
				profile.responseFormats,
				`${path}.${operation}.responseFormats`,
			);
			if (profile.responseFormats.length === 0) {
				fail(`${path}.${operation}.responseFormats`, "must not be empty");
			}
			for (const format of profile.responseFormats) {
				if (!(SPEECH_RESPONSE_FORMATS as readonly string[]).includes(format)) {
					fail(
						`${path}.${operation}.responseFormats`,
						`unknown format "${format}"`,
					);
				}
			}
			if (profile.voices !== undefined) {
				assertStringArray(profile.voices, `${path}.${operation}.voices`);
			}
			for (const key of ["supportsInstructions", "supportsSpeed"]) {
				if (profile[key] !== undefined) {
					assertBoolean(profile[key], `${path}.${operation}.${key}`);
				}
			}
			for (const key of ["maxInputCharacters", "maxOutputTokens"]) {
				if (profile[key] !== undefined) {
					assertNumber(profile[key], `${path}.${operation}.${key}`);
				}
			}
		} else if (operation === "audio.live") {
			const allowed: Record<string, readonly string[]> = {
				delegationTypes: LIVE_DELEGATION_TYPES,
				transports: LIVE_TRANSPORTS,
			};
			for (const [key, values] of Object.entries(allowed)) {
				if (profile[key] === undefined) {
					continue;
				}
				assertStringArray(profile[key], `${path}.${operation}.${key}`);
				for (const entry of profile[key]) {
					if (!values.includes(entry)) {
						fail(`${path}.${operation}.${key}`, `unknown value "${entry}"`);
					}
				}
			}
			if (profile.voices !== undefined) {
				assertStringArray(profile.voices, `${path}.${operation}.voices`);
			}
		} else if (operation === "audio.translate.realtime") {
			if (profile.languages !== undefined) {
				assertStringArray(profile.languages, `${path}.${operation}.languages`);
			}
			for (const key of [
				"supportsInputTranscription",
				"separateInputTranscription",
				"supportsNoiseReduction",
			]) {
				if (profile[key] !== undefined) {
					assertBoolean(profile[key], `${path}.${operation}.${key}`);
				}
			}
		} else if (operation === "rerank") {
			assertStringArray(
				profile.documentModalities,
				`${path}.${operation}.documentModalities`,
			);
			for (const modality of profile.documentModalities as string[]) {
				if (modality !== "text" && modality !== "image") {
					fail(
						`${path}.${operation}.documentModalities`,
						`unknown modality "${modality}"`,
					);
				}
			}
			if (profile.imageSources !== undefined) {
				assertStringArray(
					profile.imageSources,
					`${path}.${operation}.imageSources`,
				);
				for (const source of profile.imageSources) {
					if (source !== "url" && source !== "data_url") {
						fail(
							`${path}.${operation}.imageSources`,
							`unknown source "${source}"`,
						);
					}
				}
			}
			for (const key of [
				"maxDocuments",
				"maxQueryBytes",
				"maxDocumentBytes",
				"maxTotalDocumentBytes",
				"maxTokensPerDocument",
				"maxTotalTokens",
				"documentsPerSearchUnit",
			]) {
				if (profile[key] !== undefined) {
					assertNumber(profile[key], `${path}.${operation}.${key}`);
				}
			}
		} else if (operation === "decision.create") {
			const allowed: Record<string, readonly string[]> = {
				questionKinds: ["binary", "choice", "score", "box"],
				inputModalities: ["text", "image", "audio", "video", "document"],
				instructionModalities: ["image", "json"],
			};
			for (const [key, values] of Object.entries(allowed)) {
				if (key !== "instructionModalities" || profile[key] !== undefined) {
					assertStringArray(profile[key], `${path}.${operation}.${key}`);
					for (const entry of profile[key] as string[]) {
						if (!values.includes(entry)) {
							fail(`${path}.${operation}.${key}`, `unknown value "${entry}"`);
						}
					}
				}
			}
			for (const key of [
				"maxQuestions",
				"minChoices",
				"maxChoices",
				"minScoreLevels",
				"maxScoreLevels",
				"contextWindow",
			]) {
				if (profile[key] !== undefined) {
					assertNumber(profile[key], `${path}.${operation}.${key}`);
				}
			}
		} else if (operation === "video.generate") {
			for (const key of [
				"maxPromptChars",
				"maxInputReferences",
				"pollIntervalSeconds",
			]) {
				if (profile[key] !== undefined) {
					assertNumber(profile[key], `${path}.${operation}.${key}`);
				}
			}
			for (const key of [
				"supportsImageUrl",
				"supportsAudioUrl",
				"supportsVideoUrl",
				"supportsFileId",
				"supportsFrameImages",
				"supportsSeed",
				"supportsGenerateAudio",
			]) {
				if (profile[key] !== undefined) {
					assertBoolean(profile[key], `${path}.${operation}.${key}`);
				}
			}
			for (const key of [
				"tasks",
				"durations",
				"qualities",
				"contentVariants",
			]) {
				if (profile[key] !== undefined) {
					assertStringArray(profile[key], `${path}.${operation}.${key}`);
				}
			}
			validateDurationLimits(
				profile.durationLimits,
				`${path}.${operation}.durationLimits`,
			);
			if (Array.isArray(profile.tasks)) {
				for (const task of profile.tasks) {
					if (!VIDEO_TASK_SET.has(task)) {
						fail(`${path}.${operation}.tasks`, `unknown video task "${task}"`);
					}
				}
			}
			if (profile.sizes !== undefined) {
				if (!isRecord(profile.sizes)) {
					fail(`${path}.${operation}.sizes`, "must be an object");
				}
				for (const [size, mapping] of Object.entries(profile.sizes)) {
					assertString(size, `${path}.${operation}.sizes key`);
					if (!isRecord(mapping)) {
						fail(`${path}.${operation}.sizes.${size}`, "must be an object");
					}
					for (const key of ["size", "aspectRatio", "resolution"]) {
						if (mapping[key] !== undefined) {
							assertString(
								mapping[key],
								`${path}.${operation}.sizes.${size}.${key}`,
							);
						}
					}
					if (mapping.outputTokensPerSecond !== undefined) {
						assertNumber(
							mapping.outputTokensPerSecond,
							`${path}.${operation}.sizes.${size}.outputTokensPerSecond`,
						);
					}
				}
			}
		}
	}
}

function validateModelMetadata(
	model: Record<string, unknown>,
	path: string,
): void {
	for (const key of Object.keys(model)) {
		if (!MODEL_KEYS.has(key)) {
			fail(path, `unknown field "${key}"`);
		}
	}
	if (model.notes !== undefined) {
		assertString(model.notes, `${path}.notes`);
	}
	if (model.needsHumanReview !== undefined) {
		assertStringArray(model.needsHumanReview, `${path}.needsHumanReview`);
	}
}

function validateDocument(
	value: unknown,
	path: string,
	opts: LoadCatalogOptions,
): asserts value is CatalogDocument {
	if (!isRecord(value)) {
		fail(path, "the root must be an object");
	}
	if (value.$schema !== undefined) {
		assertString(value.$schema, `${path}.$schema`);
	}
	if (value.schemaVersion !== 1) {
		fail(`${path}.schemaVersion`, "must be 1");
	}
	if (!isRecord(value.provider)) {
		fail(`${path}.provider`, "must be an object");
	}
	for (const key of Object.keys(value.provider)) {
		if (!PROVIDER_KEYS.has(key)) {
			fail(`${path}.provider`, `unknown field "${key}"`);
		}
	}
	assertString(value.provider.id, `${path}.provider.id`);
	assertAdapterKey(value.provider.adapterKey, `${path}.provider.adapterKey`);
	if (
		opts.adapterKey !== undefined &&
		value.provider.adapterKey !== opts.adapterKey
	) {
		fail(
			`${path}.provider.adapterKey`,
			`expected "${opts.adapterKey}", received "${value.provider.adapterKey}"`,
		);
	}
	if (value.provider.docs !== undefined) {
		assertStringArray(value.provider.docs, `${path}.provider.docs`);
	}
	if (!isRecord(value.models)) {
		fail(`${path}.models`, "must be an object keyed by model id");
	}
	for (const [modelId, model] of Object.entries(value.models)) {
		if (!isRecord(model)) {
			fail(`${path}.models.${modelId}`, "must be an object");
		}
		validateModelMetadata(model, `${path}.models.${modelId}`);
		validateOperations(
			model.operations,
			`${path}.models.${modelId}.operations`,
		);
		validatePricing(model.pricing, `${path}.models.${modelId}.pricing`);
		if (model.deprecated !== undefined) {
			assertBoolean(model.deprecated, `${path}.models.${modelId}.deprecated`);
		}
		if (model.retiresOn !== undefined) {
			assertRetirementDate(
				model.retiresOn,
				model.deprecated,
				`${path}.models.${modelId}.retiresOn`,
			);
		}
	}
}

/** A real calendar day, so a typo like 2026-02-30 fails here instead of rolling over into March. */
function isCalendarDate(value: string): boolean {
	if (!/^[0-9]{4}-[0-9]{2}-[0-9]{2}$/u.test(value)) {
		return false;
	}
	const date = new Date(`${value}T00:00:00Z`);
	return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(value);
}

/** A retirement is a deprecation with a date: one without the other is a half-applied sync. */
function assertRetirementDate(
	value: unknown,
	deprecated: unknown,
	path: string,
): void {
	if (typeof value !== "string" || !isCalendarDate(value)) {
		fail(path, "must be a YYYY-MM-DD date");
	}
	if (deprecated !== true) {
		fail(path, "requires deprecated: true");
	}
}

export function loadCatalogDocument(
	url: URL,
	opts: LoadCatalogOptions = {},
): CatalogDocument {
	const path = url.pathname;
	const parsed = JSON.parse(readFileSync(url, "utf8")) as unknown;
	validateDocument(parsed, path, opts);
	return parsed;
}

export function loadProviderCatalog(
	url: URL,
	opts: LoadCatalogOptions = {},
): Record<string, CatalogEntry> {
	return loadCatalogDocument(url, opts).models;
}
