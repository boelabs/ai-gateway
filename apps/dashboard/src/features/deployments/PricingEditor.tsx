"use client";

import { useEffect, useRef, useState, type ChangeEvent } from "react";
import type { Message } from "#/shared/i18n/translate.ts";
import { msg } from "#/shared/i18n/translate.ts";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { useT } from "#i18n";

import {
	type PricingRateField,
	PRICING_RATE_FIELDS,
	type PricingTier,
	relevantRates,
	type Pricing,
} from "./pricing";

import {
	TrashIcon as IconTrash,
	PlusIcon as IconPlus,
} from "@phosphor-icons/react/dist/ssr";

/** The unit is said once, in the panel's description; each label names only the rate. */
const RATE_LABELS: Record<PricingRateField, Message> = {
	inputCentsPerMTokens: msg("Input"),
	outputCentsPerMTokens: msg("Output"),
	cacheReadCentsPerMTokens: msg("Cache read"),
	cacheWriteCentsPerMTokens: msg("Cache write"),
	imageInputCentsPerMTokens: msg("Image input"),
	imageOutputCentsPerMTokens: msg("Image output"),
	audioInputCentsPerMTokens: msg("Audio input"),
	audioOutputCentsPerMTokens: msg("Audio output"),
	videoOutputCentsPerMTokens: msg("Video output"),
	searchUnitCents: msg("Search (per call)"),
};

type TierRateField = Exclude<
	PricingRateField,
	"searchUnitCents" | "videoOutputCentsPerMTokens"
>;
function isTierRate(field: PricingRateField): field is TierRateField {
	return field !== "searchUnitCents" && field !== "videoOutputCentsPerMTokens";
}

/** Operators think in dollars per million tokens; the gateway stores cents. */
function centsToDollars(cents: number | undefined): number | undefined {
	return cents === undefined ? undefined : cents / 100;
}
function dollarsToCents(dollars: number | undefined): number | undefined {
	return dollars === undefined
		? undefined
		: Math.round(dollars * 100 * 1e6) / 1e6;
}

function NumberInput({
	value,
	onChange,
	validate,
	...props
}: {
	value: number | undefined;
	onChange: (value: number | undefined) => void;
	validate?: (value: number) => string;
	label: string;
	min?: number;
	step?: number | "any";
	placeholder?: string;
	required?: boolean;
}) {
	const [draft, setDraft] = useState(value === undefined ? "" : String(value));
	const ref = useRef<HTMLInputElement>(null);
	useEffect(() => {
		// Keep what is being typed ("0.10") when it already means the value; otherwise follow it.
		setDraft((current) => {
			if (current !== "" && Number(current) === value) {
				return current;
			}
			return value === undefined ? "" : String(value);
		});
	}, [value]);
	useEffect(() => {
		ref.current?.setCustomValidity(
			draft ? (validate?.(Number(draft)) ?? "") : "",
		);
	}, [draft, validate]);
	function handleChange(event: ChangeEvent<HTMLInputElement>) {
		const input = event.currentTarget;
		setDraft(input.value);
		input.setCustomValidity(
			input.value ? (validate?.(Number(input.value)) ?? "") : "",
		);
		if (!input.validity.badInput) {
			onChange(input.value === "" ? undefined : Number(input.value));
		}
	}
	return (
		<Input
			{...props}
			inputMode="decimal"
			onChange={handleChange}
			ref={ref}
			type="number"
			value={draft}
		/>
	);
}

function DollarRate({
	field,
	value,
	onChange,
}: {
	field: PricingRateField;
	value: number | undefined;
	onChange: (cents: number | undefined) => void;
}) {
	const t = useT();
	return (
		<NumberInput
			label={t(RATE_LABELS[field])}
			min={0}
			onChange={(dollars) => onChange(dollarsToCents(dollars))}
			placeholder="0.00"
			step="any"
			value={centsToDollars(value)}
		/>
	);
}

/**
 * A deployment's own rates, in USD per million tokens. Resetting to the catalog is the panel's
 * action, so this editor only edits; its parent remounts it to clear every field at once. It asks
 * for the rates the model is billed by; the others are one click away.
 */
export function PricingEditor({
	operations,
	value,
	onChange,
}: {
	/** What the model does, by operation id. */
	operations: readonly string[];
	value: Pricing | undefined;
	onChange: (value: Pricing | undefined) => void;
}) {
	const t = useT();
	const [all, setAll] = useState(false);
	const fields: readonly PricingRateField[] = all
		? PRICING_RATE_FIELDS
		: relevantRates(operations, value);
	const tiers = value?.tiers ?? [];
	const nextId = useRef(tiers.length);
	const [tierIds, setTierIds] = useState(() => tiers.map((_, index) => index));
	function emit(next: Pricing) {
		onChange(Object.keys(next).length === 0 ? undefined : next);
	}
	function updateRate(field: PricingRateField, rate: number | undefined) {
		const next = { ...value };
		if (rate === undefined) {
			delete next[field];
		} else {
			next[field] = rate;
		}
		emit(next);
	}
	function updateTier(index: number, patch: Partial<PricingTier>) {
		emit({
			...value,
			tiers: tiers.map((tier, i) =>
				i === index ? { ...tier, ...patch } : tier,
			),
		});
	}
	function addTier() {
		const taken = new Set(tiers.map((tier) => tier.aboveInputTokens));
		let threshold = 200_000;
		while (taken.has(threshold)) {
			threshold += 1;
		}
		setTierIds([...tierIds, nextId.current++]);
		emit({ ...value, tiers: [...tiers, { aboveInputTokens: threshold }] });
	}
	function removeTier(index: number) {
		setTierIds(tierIds.filter((_, i) => i !== index));
		const next = { ...value };
		const remaining = tiers.filter((_, i) => i !== index);
		if (remaining.length) {
			next.tiers = remaining;
		} else {
			delete next.tiers;
		}
		emit(next);
	}
	return (
		<div className="flex flex-col gap-4">
			<div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
				{fields.map((field) => (
					<DollarRate
						field={field}
						key={field}
						onChange={(rate) => updateRate(field, rate)}
						value={value?.[field]}
					/>
				))}
			</div>

			<div className="flex flex-col gap-3">
				<div className="-mx-2 flex flex-wrap items-center gap-1">
					<Button
						onClick={addTier}
						size="sm"
						title={t(
							"Whole-request rates once the input passes a token threshold.",
						)}
						type="button"
						variant="ghost"
					>
						<IconPlus aria-hidden />
						{t("Add context tier")}
					</Button>
					{fields.length < PRICING_RATE_FIELDS.length ? (
						<Button
							onClick={() => setAll(true)}
							size="sm"
							type="button"
							variant="ghost"
						>
							{t("Show all rates")}
						</Button>
					) : null}
				</div>
				{tiers.map((tier, index) => (
					<div
						className="flex min-w-0 flex-col gap-4 rounded-xl border bg-muted/40 p-4"
						key={tierIds[index]}
					>
						<div className="flex items-end gap-2">
							<div className="min-w-0 flex-1">
								<NumberInput
									label={t("Above input tokens")}
									min={1}
									onChange={(threshold) => {
										if (threshold !== undefined) {
											updateTier(index, { aboveInputTokens: threshold });
										}
									}}
									required
									step={1}
									validate={(threshold) =>
										tiers.some(
											(other, i) =>
												i !== index && other.aboveInputTokens === threshold,
										)
											? t("Each threshold must be unique.")
											: ""
									}
									value={tier.aboveInputTokens}
								/>
							</div>
							<Button
								aria-label={t("Remove context tier {number}", {
									number: index + 1,
								})}
								mode="icon"
								onClick={() => removeTier(index)}
								type="button"
								variant="ghost"
							>
								<IconTrash aria-hidden />
							</Button>
						</div>
						<div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
							{fields.filter(isTierRate).map((field) => (
								<DollarRate
									field={field}
									key={field}
									onChange={(rate) => {
										const next = { ...tier };
										if (rate === undefined) {
											delete next[field];
										} else {
											next[field] = rate;
										}
										emit({
											...value,
											tiers: tiers.map((existing, i) =>
												i === index ? next : existing,
											),
										});
									}}
									value={tier[field]}
								/>
							))}
						</div>
					</div>
				))}
			</div>
		</div>
	);
}
