"use client";

import { type Message, msg } from "#/shared/i18n/translate.ts";
import { FormSkeleton } from "#/shared/components/Skeleton";
import { Select, SelectItem } from "#/components/ui/select";
import { useSession } from "#/features/auth/session.tsx";
import { saveRouterSettingsAction } from "./actions.ts";
import { Input } from "#/components/ui/input";
import { useT } from "#i18n";

import {
	PARAMETER_STRATEGY_LABELS,
	ROUTING_STRATEGY_COPY,
	type RouterNumericKey,
	ROUTER_NUMERIC_FIELDS,
	PARAMETER_STRATEGIES,
	type RouterSettings,
	ROUTING_STRATEGIES,
	type RouterGroup,
	ERROR_CLASSES,
	readNumbers,
} from "./common.ts";

import {
	SettingsCardSkeleton,
	type SettingsCopy,
	SettingsCard,
	SettingRow,
} from "./SettingsCard.tsx";

const ERROR_CLASS_LABELS: Record<(typeof ERROR_CLASSES)[number], Message> = {
	timeout: msg("Timeout"),
	server: msg("Server error"),
	rate_limit: msg("Rate limit"),
	auth: msg("Authentication"),
	not_found: msg("Not found"),
	permission: msg("Permission"),
	content_policy: msg("Content policy"),
	context_window: msg("Context window"),
	bad_request: msg("Bad request"),
};

/** The gateway stores a share; an operator reads a percentage. */
const toPercent = (share: number) => Math.round(share * 1000) / 10;
const toShare = (percent: number) => percent / 100;

/** Until the router settings are first written the gateway runs on its own defaults. */
const NEVER_SAVED = msg(
	"Never saved: the gateway runs on its defaults until you save.",
);

const ROUTING: SettingsCopy = {
	title: msg("Routing"),
	description: msg("How each request picks a deployment."),
	note: "",
};

const QUARANTINE: SettingsCopy = {
	title: msg("Taking a deployment out"),
	description: msg("When a failing deployment is taken out of rotation."),
	note: "",
};

const BUDGETS: SettingsCopy = {
	title: msg("Budget per error class"),
	description: msg(
		"Allowed fails per kind of error. Empty inherits Allowed fails.",
	),
	note: "",
};

const COOLDOWN: SettingsCopy = {
	title: msg("Cooldown"),
	description: msg(
		"How long a deployment stays out. It grows on each failed probe, up to the ceiling.",
	),
	note: "",
};

const fieldsIn = (group: RouterGroup) =>
	ROUTER_NUMERIC_FIELDS.filter((field) => field.group === group);

const keysIn = (group: RouterGroup): RouterNumericKey[] =>
	fieldsIn(group).map((field) => field.key);

function NumberField({
	field,
	settings,
	editable,
}: {
	field: (typeof ROUTER_NUMERIC_FIELDS)[number];
	settings: RouterSettings | null;
	editable: boolean;
}) {
	const t = useT();
	return (
		<Input
			defaultValue={String(settings?.[field.key] ?? "")}
			description={t(field.hint)}
			disabled={!editable}
			label={field.unit ? `${t(field.label)} (${field.unit})` : t(field.label)}
			min={field.min}
			name={field.key}
			type="number"
			{...(field.step === undefined ? {} : { step: field.step })}
		/>
	);
}

interface FieldsProps {
	settings: RouterSettings | null;
	editable: boolean;
}

function RoutingFields({ settings, editable }: FieldsProps) {
	const t = useT();
	return (
		<div className="grid gap-4 sm:grid-cols-2">
			<Select
				defaultValue={settings?.routingStrategy ?? "balanced"}
				disabled={!editable}
				label={t("Routing strategy")}
				name="routingStrategy"
				popoverClassName="w-(--anchor-width) min-w-72"
			>
				{ROUTING_STRATEGIES.map((value) => (
					<SelectItem
						description={t(ROUTING_STRATEGY_COPY[value].description)}
						key={value}
						value={value}
					>
						{t(ROUTING_STRATEGY_COPY[value].label)}
					</SelectItem>
				))}
			</Select>
			<Select
				defaultValue={settings?.unsupportedParameterStrategy ?? "drop"}
				disabled={!editable}
				label={t("Unsupported parameters")}
				name="unsupportedParameterStrategy"
			>
				{PARAMETER_STRATEGIES.map((value) => (
					<SelectItem key={value} value={value}>
						{t(PARAMETER_STRATEGY_LABELS[value])}
					</SelectItem>
				))}
			</Select>
		</div>
	);
}

function QuarantineFields({ settings, editable }: FieldsProps) {
	const t = useT();
	return (
		<>
			<div className="grid gap-4 p-5 sm:grid-cols-2 lg:grid-cols-4">
				<Input
					defaultValue={String(toPercent(settings?.failureRatePercent ?? 0.5))}
					description={t("Share of attempts that must fail.")}
					disabled={!editable}
					label={t("Failure rate (%)")}
					max={100}
					min={1}
					name="failureRatePercent"
					type="number"
				/>
				{fieldsIn("opening").map((field) => (
					<NumberField
						editable={editable}
						field={field}
						key={field.key}
						settings={settings}
					/>
				))}
			</div>
			<SettingRow
				defaultChecked={settings?.protectLastDeployment ?? true}
				description={t(
					"Keep serving when it is the only one left; the caller gets the upstream's own error.",
				)}
				disabled={!editable}
				label={t("Never quarantine the last deployment")}
				name="protectLastDeployment"
			/>
		</>
	);
}

function BudgetFields({ settings, editable }: FieldsProps) {
	const t = useT();
	const ceiling = settings?.allowedFails ?? 3;
	const budgets: Partial<Record<string, number>> =
		settings?.allowedFailsByClass ?? {};
	return (
		<div className="grid gap-4 sm:grid-cols-3 lg:grid-cols-5">
			{ERROR_CLASSES.map((cls) => (
				<Input
					defaultValue={budgets[cls] === undefined ? "" : String(budgets[cls])}
					disabled={!editable}
					key={cls}
					label={t(ERROR_CLASS_LABELS[cls])}
					min={0}
					name={`class:${cls}`}
					placeholder={String(ceiling)}
					type="number"
				/>
			))}
		</div>
	);
}

function CooldownFields({ settings, editable }: FieldsProps) {
	return (
		<div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
			{fieldsIn("cooldown").map((field) => (
				<NumberField
					editable={editable}
					field={field}
					key={field.key}
					settings={settings}
				/>
			))}
		</div>
	);
}

/**
 * The router's scalars, one card per group an operator reasons about together.
 *
 * The gateway's PUT is a partial update, so each card writes only its own fields and a change in
 * one card never sends what another card holds. An empty number box is left out of the write: the
 * gateway keeps what it has, rather than reading the empty box as zero.
 */
export function RoutingSettings({
	settings,
}: {
	settings: RouterSettings | null;
}) {
	const t = useT();
	const { can } = useSession();
	const editable = can("settings:write");
	const props = { settings, editable };
	return (
		<>
			<SettingsCard
				copy={settings ? ROUTING : { ...ROUTING, note: NEVER_SAVED }}
				editable={editable}
				onSave={(form) => {
					const strategy = form.get("routingStrategy");
					const parameters = form.get("unsupportedParameterStrategy");
					const routingStrategy = ROUTING_STRATEGIES.find(
						(value) => value === strategy,
					);
					const unsupportedParameterStrategy = PARAMETER_STRATEGIES.find(
						(value) => value === parameters,
					);
					return saveRouterSettingsAction({
						...(routingStrategy ? { routingStrategy } : {}),
						...(unsupportedParameterStrategy
							? { unsupportedParameterStrategy }
							: {}),
					});
				}}
				success={t("Routing saved")}
			>
				<RoutingFields {...props} />
			</SettingsCard>

			<SettingsCard
				copy={QUARANTINE}
				editable={editable}
				flush
				onSave={(form) => {
					const { failureRatePercent, ...opening } = readNumbers(form, [
						"failureRatePercent",
						...keysIn("opening"),
					]);
					return saveRouterSettingsAction({
						...opening,
						...(failureRatePercent === undefined
							? {}
							: { failureRatePercent: toShare(failureRatePercent) }),
						protectLastDeployment: form.has("protectLastDeployment"),
					});
				}}
				success={t("Quarantine rules saved")}
			>
				<QuarantineFields {...props} />
			</SettingsCard>

			<SettingsCard
				copy={BUDGETS}
				editable={editable}
				onSave={(form) => {
					// An empty box means "inherit the ceiling", which is the ABSENCE of a key rather than
					// a zero: zero would mean "open on the first failure of this class", the opposite.
					const budgets = readNumbers(
						form,
						ERROR_CLASSES.map((cls) => `class:${cls}` as const),
					);
					const allowedFailsByClass: Record<string, number> = {};
					for (const cls of ERROR_CLASSES) {
						const budget = budgets[`class:${cls}`];
						if (budget !== undefined) {
							allowedFailsByClass[cls] = budget;
						}
					}
					return saveRouterSettingsAction({ allowedFailsByClass });
				}}
				success={t("Error budgets saved")}
			>
				<BudgetFields {...props} />
			</SettingsCard>

			<SettingsCard
				copy={COOLDOWN}
				editable={editable}
				onSave={(form) =>
					saveRouterSettingsAction(readNumbers(form, keysIn("cooldown")))
				}
				success={t("Cooldown saved")}
			>
				<CooldownFields {...props} />
			</SettingsCard>
		</>
	);
}

const SKELETON_PROPS: FieldsProps = { settings: null, editable: true };

export function RoutingSettingsSkeleton() {
	const t = useT();
	return (
		<div
			aria-busy="true"
			aria-label={t("Loading routing settings")}
			className="flex flex-col gap-6"
			role="status"
		>
			<SettingsCardSkeleton copy={ROUTING}>
				<FormSkeleton>
					<RoutingFields {...SKELETON_PROPS} />
				</FormSkeleton>
			</SettingsCardSkeleton>
			<SettingsCardSkeleton copy={QUARANTINE} flush>
				<FormSkeleton>
					<QuarantineFields {...SKELETON_PROPS} />
				</FormSkeleton>
			</SettingsCardSkeleton>
			<SettingsCardSkeleton copy={BUDGETS}>
				<FormSkeleton>
					<BudgetFields {...SKELETON_PROPS} />
				</FormSkeleton>
			</SettingsCardSkeleton>
			<SettingsCardSkeleton copy={COOLDOWN}>
				<FormSkeleton>
					<CooldownFields {...SKELETON_PROPS} />
				</FormSkeleton>
			</SettingsCardSkeleton>
		</div>
	);
}
