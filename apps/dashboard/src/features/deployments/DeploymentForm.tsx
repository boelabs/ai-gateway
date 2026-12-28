"use client";

import { advancedFields, advancedCount, advancedDraft } from "./advanced.ts";
import { useIdempotencyKey } from "#/shared/lib/useIdempotencyKey.ts";
import { ModelInput } from "#/shared/components/ModelPicker.tsx";
import { useTransition, useState, useMemo, useRef } from "react";
import { FormSkeleton } from "#/shared/components/Skeleton.tsx";
import { useNotify } from "#/shared/feedback/notifications.tsx";
import { useFormDone } from "#/shared/components/FreshForm.tsx";
import { FormActions } from "#/shared/components/FormActions";
import type { Translate } from "#/shared/i18n/translate.ts";
import { parseObject } from "#/shared/lib/parseObject.ts";
import { SearchableSelect } from "#/components/ui/select";
import { AdvancedOptions } from "./AdvancedOptions.tsx";
import { CustomModelEditor } from "./CustomModelEditor";
import { Panel } from "#/shared/components/Panel.tsx";
import { useToday } from "#/shared/lib/useToday.ts";
import { saveDeploymentAction } from "./actions.ts";
import { Button } from "#/components/ui/button";
import { Status } from "#/components/ui/status";
import { Input } from "#/components/ui/input";
import { useRouter } from "next/navigation";
import { Form } from "#/components/ui/form";
import { useLocaleTag, useT } from "#i18n";
import { parsePricing } from "./pricing";
import { flushSync } from "react-dom";

import {
	type CreateDeploymentInput,
	type DeploymentDetail,
	type AdapterSummary,
	type CatalogModel,
	retirementNotice,
	retirementLabel,
	catalogModelFor,
	retirementOf,
} from "./common.ts";

import {
	syncTransportsAfterTechnicalEdit,
	initialCustomEntry,
	selectedTransports,
	parseCustomEntry,
} from "./custom-model";

import {
	ExtraCredentials,
	CredentialFields,
	extraFields,
} from "#/features/credentials/CredentialFields.tsx";

import {
	readCredentialFields,
	type SavedCredential,
	credentialHint,
} from "#/features/credentials/common.ts";

import {
	SlidersHorizontalIcon as IconSliders,
	CodeIcon as IconCode,
} from "@phosphor-icons/react/dist/ssr";

const LIST = "/models";

function invalidFields(within: HTMLElement | null) {
	const fields =
		within?.querySelectorAll<HTMLInputElement | HTMLTextAreaElement>(
			"input, textarea",
		) ?? [];
	return [...fields].filter((field) => !field.validity.valid);
}

/**
 * A deployment's editor, on its own page: what it serves, how to reach the provider and, when the
 * model is not in the catalog, what it can do. Everything a deployment works without waits closed
 * under *Advanced options*.
 */
export function DeploymentForm({
	adapters,
	existing,
	savedCredentials = [],
}: {
	adapters: AdapterSummary[];
	/** Present when editing; the adapter of an existing deployment cannot change. */
	existing?: DeploymentDetail;
	/** Saved credentials that can fill this deployment's; those of other adapters are not offered. */
	savedCredentials?: SavedCredential[];
}) {
	const t = useT();
	const localeTag = useLocaleTag();
	const router = useRouter();
	const notify = useNotify();
	const editing = existing !== undefined;
	const [adapterKey, setAdapterKey] = useState(existing?.adapterKey ?? "");
	/**
	 * The saved credential picked, or `null` to type one. `undefined` until the operator touches it:
	 * the picker then shows the one the deployment already holds.
	 */
	const [choice, setChoice] = useState<string | null>();
	const [upstreamModel, setUpstreamModel] = useState(
		existing?.upstreamModel ?? "",
	);
	const [publicModel, setPublicModel] = useState(existing?.publicModel ?? "");
	const [advanced, setAdvanced] = useState(() => advancedDraft(existing));
	const [advancedOpen, setAdvancedOpen] = useState(false);
	const advancedRef = useRef<HTMLDivElement>(null);
	const [shownOperation, setShownOperation] = useState<string>();
	const customRef = useRef<HTMLDivElement>(null);
	const [customEntry, setCustomEntry] = useState(
		() =>
			existing?.catalogEntry ??
			initialCustomEntry(
				(
					adapters.find((entry) => entry.id === adapterKey)?.operations ?? []
				).map((operation) => operation.id),
			),
	);
	const [technical, setTechnical] = useState<string | null>(null);
	const [technicalError, setTechnicalError] = useState<string | null>(null);
	const [transports, setTransports] = useState(
		existing?.transportOverrides ?? {},
	);
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	/** Leaving for the list is a transition: the button stays busy until that page is on screen. */
	const [navigating, startNavigating] = useTransition();
	const submitting = useRef(false);
	const creation = useIdempotencyKey();
	const done = useFormDone();

	const adapter = useMemo(
		() => adapters.find((entry) => entry.id === adapterKey),
		[adapters, adapterKey],
	);
	const required = adapter?.credentials.required ?? [];
	const offered = savedCredentials.filter(
		(credential) => credential.adapterKey === adapterKey,
	);
	const stored = existing?.credentialSummary ?? undefined;
	const storedExtras = extraFields(required, stored);
	const [extraTyped, setExtraTyped] = useState(
		Object.keys(storedExtras.values).length > 0,
	);
	const heldId = stored?.saved?.id ?? null;
	const selectedId = choice === undefined ? heldId : choice;
	// The one it already holds changes nothing, so its fields stay on screen.
	const filledFrom = offered.find(
		(credential) => credential.id === selectedId && credential.id !== heldId,
	);
	const catalog = adapter?.models ?? [];
	const catalogModel = catalogModelFor(catalog, upstreamModel);
	const known = catalogModel !== undefined;
	const today = useToday();
	const retirement = retirementOf(catalogModel, today);
	// An adapter without a catalog only has custom models, so it asks before the id is typed.
	const custom = !known;
	const describesModel =
		custom &&
		adapter !== undefined &&
		(upstreamModel.trim() !== "" || catalog.length === 0);
	const sameStoredModel = existing?.upstreamModel === upstreamModel.trim();
	const catalogTransports = sameStoredModel
		? (existing?.transportOverrides ?? {})
		: {};

	/**
	 * The public model follows the upstream model until the operator names it something else: an
	 * empty name, or one still equal to the previous upstream id, is taken over; any other name was
	 * typed on purpose and stays.
	 */
	function chooseUpstreamModel(next: string) {
		if (
			publicModel.trim() === "" ||
			publicModel.trim() === upstreamModel.trim()
		) {
			setPublicModel(next.trim());
		}
		setUpstreamModel(next);
	}

	function toggleTechnical() {
		setTechnicalError(null);
		if (technical === null) {
			setTechnical(JSON.stringify(customEntry, null, 2));
			return;
		}
		try {
			const parsed = parseCustomEntry(technical, t);
			setCustomEntry(parsed);
			setTransports((current) =>
				syncTransportsAfterTechnicalEdit(current, parsed),
			);
			setTechnical(null);
		} catch (cause) {
			setTechnicalError(
				cause instanceof Error
					? cause.message
					: t("Invalid custom configuration."),
			);
		}
	}

	/** One snapshot for validation and saving. */
	function readForm(form: FormData): CreateDeploymentInput {
		if (!adapter) {
			throw new Error(t("Choose an adapter."));
		}
		// A saved credential or typed fields, never both: picking one hides the inputs.
		const credentials = filledFrom
			? undefined
			: readCredentialFields(form, required, t, stored);
		const entry = custom
			? parseCustomEntry(technical ?? JSON.stringify(customEntry), t)
			: undefined;
		const effectiveTransports = entry
			? selectedTransports(
					entry,
					technical === null
						? transports
						: syncTransportsAfterTechnicalEdit(transports, entry),
				)
			: catalogTransports;
		const rates = parsePricing(advanced.pricing, t);
		const body: CreateDeploymentInput = {
			publicModel: publicModel.trim(),
			adapterKey,
			upstreamModel: upstreamModel.trim(),
			...(filledFrom
				? { credentialId: filledFrom.id }
				: { credentials: credentials ?? {} }),
			...advancedFields(advanced),
			metadata: parseObject(advanced.metadata, t("Metadata"), t) ?? {},
			transportOverrides: effectiveTransports,
		};
		if (entry) {
			body.catalogEntry = entry;
		}
		if (rates) {
			body.pricing = rates;
		}
		return body;
	}

	async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (submitting.current) {
			return;
		}
		submitting.current = true;
		setError(null);
		setPending(true);
		try {
			const body = readForm(new FormData(event.currentTarget));
			const result = await saveDeploymentAction(
				body,
				existing?.id,
				creation.key(),
			);
			if (!result.ok) {
				setError(result.message);
				return;
			}
			creation.rotate();
			done();
			notify.success(
				editing
					? t("{publicModel} saved", { publicModel: body.publicModel })
					: t("{upstreamModel} deployed as {publicModel}", {
							upstreamModel: body.upstreamModel,
							publicModel: body.publicModel,
						}),
			);
			startNavigating(() => {
				router.push(LIST);
				router.refresh();
			});
		} catch (cause) {
			setError(
				cause instanceof Error
					? cause.message
					: t("Could not save the deployment."),
			);
		} finally {
			submitting.current = false;
			setPending(false);
		}
	}

	return (
		<Form
			className="flex flex-col gap-3"
			onSubmit={onSubmit}
			// A mistake out of sight could not be seen or focused: bring it into view first.
			onSubmitCapture={() => {
				if (invalidFields(advancedRef.current).length > 0) {
					flushSync(() => setAdvancedOpen(true));
				}
				const wrong = invalidFields(customRef.current).map((field) =>
					field.closest<HTMLElement>("[data-operation]"),
				);
				if (wrong.length > 0 && wrong.every((section) => section?.hidden)) {
					flushSync(() => setShownOperation(wrong[0]?.dataset.operation));
				}
			}}
		>
			<Panel
				description={t(
					"Pick the provider and its model, then the name clients send.",
				)}
				title={t("Model")}
			>
				<div className="grid gap-4 md:grid-cols-3">
					<SearchableSelect
						disabled={editing}
						items={adapters.map((entry) => ({
							value: entry.id,
							label: entry.label,
						}))}
						label={t("Adapter")}
						name="adapterKey"
						onValueChange={(key) => {
							if (!key || key === adapterKey) {
								return;
							}
							setAdapterKey(key);
							setChoice(null);
							chooseUpstreamModel("");
							setCustomEntry(
								initialCustomEntry(
									(
										adapters.find((entry) => entry.id === key)?.operations ?? []
									).map((operation) => operation.id),
								),
							);
							setTechnical(null);
							setTechnicalError(null);
							setTransports({});
						}}
						placeholder={t("Choose an adapter")}
						required
						searchPlaceholder={t("Search adapters")}
						value={adapterKey || null}
					/>

					{catalog.length > 0 ? (
						/**
						 * A combo box, not a select: the catalog is a strong suggestion, not a closed
						 * set. A dated snapshot ("gpt-5.5-2026-04-23") resolves through its base entry,
						 * and a genuinely new model can be deployed as custom on an adapter that has a
						 * catalog — a select would make both impossible.
						 */
						<ModelInput
							{...(retirement
								? { description: retirementNotice(retirement, t, localeTag) }
								: {})}
							emptyHint={t(
								"Not in the catalog. Press Enter to use it as a custom model.",
							)}
							label={t("Upstream model")}
							models={catalog.map((model) => model.id)}
							onChange={chooseUpstreamModel}
							placeholder={t("Search the catalog or type an id")}
							renderItem={(id) => (
								<>
									{id}
									<CatalogStatus
										model={catalog.find((model) => model.id === id)}
										today={today}
									/>
								</>
							)}
							required
							value={upstreamModel}
						/>
					) : (
						<Input
							disabled={!adapter}
							label={t("Upstream model")}
							onValueChange={chooseUpstreamModel}
							placeholder={
								adapter ? t("Enter a model ID") : t("Choose an adapter first")
							}
							required
							value={upstreamModel}
						/>
					)}

					<Input
						label={t("Public model")}
						name="publicModel"
						onValueChange={setPublicModel}
						placeholder={t("Same as the upstream model")}
						required
						value={publicModel}
					/>
				</div>
			</Panel>

			{adapter ? (
				<Panel
					description={credentialsDescription(
						editing,
						filledFrom,
						editing && !stored,
						t,
					)}
					title={t("Credentials")}
				>
					<div className="flex flex-col gap-4">
						{offered.length > 0 ? (
							<SearchableSelect
								clearLabel={t("Enter manually")}
								items={offered.map((credential) => {
									const hint = credentialHint(credential);
									return {
										value: credential.id,
										label: hint
											? `${credential.name} · ${hint}`
											: credential.name,
									};
								})}
								label={editing ? t("Saved credential") : t("Reuse credentials")}
								onValueChange={setChoice}
								searchPlaceholder={t("Search credentials")}
								value={selectedId}
							/>
						) : null}
						{filledFrom ? null : (
							<CredentialFields
								adapterKey={adapterKey}
								onEdit={() => setChoice(null)}
								optional={editing}
								required={required}
								stored={stored}
							/>
						)}
					</div>
				</Panel>
			) : null}

			{describesModel ? (
				<Panel
					action={
						<Button
							onClick={toggleTechnical}
							title={t(
								"Parameters, reasoning budgets and every other property.",
							)}
							type="button"
							variant="ghost"
						>
							{technical === null ? (
								<>
									<IconCode aria-hidden />
									{t("Edit JSON")}
								</>
							) : (
								<>
									<IconSliders aria-hidden />
									{t("Guided fields")}
								</>
							)}
						</Button>
					}
					description={t("It is not in the catalog, so say what it can do.")}
					flush
					title={t("Custom model")}
				>
					<div ref={customRef}>
						<CustomModelEditor
							key={adapterKey}
							onChange={setCustomEntry}
							onPick={setShownOperation}
							onTechnicalChange={(next) => {
								setTechnicalError(null);
								setTechnical(next);
							}}
							onTransportsChange={setTransports}
							operations={adapter?.operations ?? []}
							picked={shownOperation}
							technical={technical}
							technicalError={technicalError}
							transports={transports}
							value={customEntry}
						/>
					</div>
				</Panel>
			) : null}

			<div ref={advancedRef}>
				<AdvancedOptions
					count={
						advancedCount(advanced) +
						(extraTyped || storedExtras.unshown.length > 0 ? 1 : 0)
					}
					draft={advanced}
					extraCredentials={
						adapter && !filledFrom ? (
							<ExtraCredentials
								key={adapterKey}
								onEdit={(text) => {
									setChoice(null);
									setExtraTyped(text.trim() !== "");
								}}
								required={required}
								stored={stored}
							/>
						) : null
					}
					onChange={(patch) =>
						setAdvanced((current) => ({ ...current, ...patch }))
					}
					onOpenChange={setAdvancedOpen}
					open={advancedOpen}
					operations={
						catalogModel?.operations ??
						(describesModel ? Object.keys(customEntry.operations) : [])
					}
					storedTransports={known ? catalogTransports : {}}
				/>
			</div>
			<FormActions
				cancelHref={LIST}
				error={error}
				pending={pending || navigating}
				submitLabel={editing ? t("Save changes") : t("Create deployment")}
			/>
		</Form>
	);
}

/** Where this deployment's credentials come from. */
function credentialsDescription(
	editing: boolean,
	filledFrom: SavedCredential | undefined,
	unreadable: boolean,
	t: Translate,
): string {
	if (filledFrom) {
		return editing
			? t("Replaces the stored credentials with a copy of {name}.", {
					name: filledFrom.name,
				})
			: t("A copy of {name} is stored with this model.", {
					name: filledFrom.name,
				});
	}
	// An editor whose stored credentials cannot be read starts empty.
	return unreadable
		? t("Leave a field blank to keep the stored value.")
		: t("What the adapter needs to reach the provider.");
}

const SAMPLE_MODEL = "sample-model-name";
const SAMPLE_ADAPTER: AdapterSummary = {
	id: "sample",
	label: "Sample",
	credentials: { required: ["apiKey", "baseUrl"] },
	supportedCallTypes: ["chat"],
	models: [{ id: SAMPLE_MODEL, operations: ["text.generate"] }],
	operations: [],
};

/**
 * The form itself, inert and with its text masked: same panels, same heights, nothing moves. A new
 * deployment asks for its credentials once an adapter is chosen; an existing one shows them.
 */
export function DeploymentFormSkeleton({
	editing = false,
}: {
	editing?: boolean;
}) {
	return (
		<FormSkeleton>
			<DeploymentForm
				adapters={editing ? [SAMPLE_ADAPTER] : []}
				{...(editing ? { existing: SAMPLE_DEPLOYMENT } : {})}
			/>
		</FormSkeleton>
	);
}

const SAMPLE_DEPLOYMENT: DeploymentDetail = {
	id: "sample",
	publicModel: SAMPLE_MODEL,
	adapterKey: SAMPLE_ADAPTER.id,
	upstreamModel: SAMPLE_MODEL,
	label: null,
	failureDomain: null,
	metadata: {},
	custom: false,
	catalogEntry: null,
	pricing: null,
	transportOverrides: {},
	executionPolicyOverrides: {},
	enabled: true,
	weight: 1,
	tpmLimit: null,
	rpmLimit: null,
	createdAt: "",
	updatedAt: "",
	credentialSummary: null,
};

/** Where a catalog model stands: retired, retiring on a date, or deprecated with no date yet. */
function CatalogStatus({
	model,
	today,
}: {
	model: CatalogModel | undefined;
	today: string | undefined;
}) {
	const t = useT();
	const tag = useLocaleTag();
	const retirement = retirementOf(model, today);
	if (retirement) {
		return (
			<Status tone={retirement.state === "retired" ? "danger" : "warning"}>
				{retirementLabel(retirement, t, tag)}
			</Status>
		);
	}
	return model?.deprecated ? (
		<Status tone="warning">{t("Deprecated")}</Status>
	) : null;
}
