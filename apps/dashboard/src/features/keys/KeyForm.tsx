"use client";

import { useIdempotencyKey } from "#/shared/lib/useIdempotencyKey.ts";
import { ModelListInput } from "#/shared/components/ModelPicker.tsx";
import { FormActions } from "#/shared/components/FormActions.tsx";
import { useFormDone } from "#/shared/components/FreshForm.tsx";
import { FormSkeleton } from "#/shared/components/Skeleton.tsx";
import { createKeyAction, updateKeyAction } from "./actions.ts";
import { LimitField } from "#/shared/components/LimitField.tsx";
import { Suspense, use, useState, useTransition } from "react";
import { Select, SelectItem } from "#/components/ui/select";
import { useConfirm } from "#/shared/feedback/confirm.tsx";
import type { Message } from "#/shared/i18n/translate.ts";
import { PrivateKeySwitch } from "./PrivateKeySwitch.tsx";
import { useSession } from "#/features/auth/session.tsx";
import { IssuedKeyDialog } from "./IssuedKeyDialog.tsx";
import { useMutation } from "#/shared/lib/mutation.ts";
import { Panel } from "#/shared/components/Panel.tsx";
import { msg } from "#/shared/i18n/translate.ts";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Form } from "#/components/ui/form";
import { useRouter } from "next/navigation";
import { useT } from "#i18n";

import {
	type CreatedVirtualKey,
	type SecretState,
	type VirtualKey,
	secretState,
	formatCents,
} from "./common.ts";

import {
	type KeyDraft,
	toCreateBody,
	toUpdateBody,
	draftFromKey,
	EMPTY_DRAFT,
} from "./draft.ts";

const LIST = "/keys";
const RESET_PERIODS = ["hourly", "daily", "weekly", "monthly"] as const;
const NO_RESET = "never";
const RESET_LABELS: Record<(typeof RESET_PERIODS)[number], Message> = {
	hourly: msg("Every hour"),
	daily: msg("Every day"),
	weekly: msg("Every week"),
	monthly: msg("Every month"),
};

/** What an existing key's panel says about its secret. */
const SECRET_STATE: Record<SecretState, Message> = {
	copyable: msg("The secret is stored encrypted: Copy key copies it again."),
	private: msg(
		"Private: the secret was shown once and is not stored. Regenerate the key to get a new one.",
	),
	sealed: msg(
		"The secret is stored, but copying keys is turned off on this gateway.",
	),
};

/**
 * One form for issuing a key and for editing one, on its own page.
 *
 * They were never two different questions — a budget, a rate limit and a scope are the same
 * decisions on day one and on day ninety — and splitting them is how a dashboard ends up able to
 * create a key it cannot afterwards correct.
 *
 * Turning the key on or off and deleting it are the page header's actions, not fields here, so the
 * form never sends `enabled`: a save cannot undo a toggle made after the page loaded.
 */
export function KeyForm({
	existing,
	models,
}: {
	existing?: VirtualKey;
	/** Suggestions for the allowed models; unwrapped by that one field so the form never waits on it. */
	models: Promise<string[]>;
}) {
	const t = useT();
	const router = useRouter();
	const confirm = useConfirm();
	const { can } = useSession();
	const save = useMutation();
	const reset = useMutation();
	const seal = useMutation();
	const issueKey = useIdempotencyKey();
	const done = useFormDone();
	/** Captured once: a refresh after a header action must not wipe unsaved edits. */
	const [draft, setDraft] = useState<KeyDraft>(() =>
		existing ? draftFromKey(existing) : EMPTY_DRAFT,
	);
	const [error, setError] = useState<string | null>(null);
	const [issued, setIssued] = useState<CreatedVirtualKey | null>(null);
	/** Leaving for the list is a transition: the button stays busy until that page is on screen. */
	const [navigating, startNavigating] = useTransition();
	const writable = can("keys:write");

	function leave() {
		startNavigating(() => {
			router.push(LIST);
			router.refresh();
		});
	}

	async function submit(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		setError(null);
		if (draft.name.trim() === "") {
			setError(t("The key needs a name."));
			return;
		}
		if (existing) {
			const body = toUpdateBody(
				{ ...draft, enabled: existing.enabled },
				existing,
			);
			if (Object.keys(body).length === 0) {
				leave();
				return;
			}
			const result = await save.run(() => updateKeyAction(existing.id, body), {
				success: t("{name} updated", { name: draft.name.trim() }),
				failure: t("The key could not be updated."),
			});
			if (!result.ok) {
				setError(result.message);
				return;
			}
			leave();
			return;
		}
		const result = await save.run(
			() => createKeyAction(toCreateBody(draft), issueKey.key()),
			{
				success: t("{name} created", { name: draft.name.trim() }),
				failure: t("The key could not be created."),
			},
		);
		if (!result.ok) {
			setError(result.message);
			return;
		}
		issueKey.rotate();
		done();
		setIssued(result.data);
	}

	async function resetSpend(key: VirtualKey) {
		const confirmed = await confirm({
			title: t("Reset the spend on {name}?", { name: key.name }),
			description: t(
				"The budget counter starts over at zero. Past usage stays in the logs; only the counter moves.",
			),
			confirmLabel: t("Reset spend"),
			tone: "primary",
		});
		if (!confirmed) {
			return;
		}
		await reset.run(() => updateKeyAction(key.id, { resetSpend: true }), {
			success: t("Spend reset on {name}", { name: key.name }),
			failure: t("The spend could not be reset."),
		});
	}

	async function makePrivate(key: VirtualKey) {
		const confirmed = await confirm({
			title: t("Make {name} private?", { name: key.name }),
			description: t(
				"The stored secret is erased, so it can never be copied again. The key keeps working; only regenerating it can make it copyable again.",
			),
			confirmLabel: t("Make private"),
		});
		if (!confirmed) {
			return;
		}
		await seal.run(() => updateKeyAction(key.id, { private: true }), {
			success: t("{name} is now private", { name: key.name }),
			failure: t("The key could not be made private."),
		});
	}

	return (
		<>
			<KeyFields
				disabled={!writable || issued !== null}
				draft={draft}
				editing={existing !== undefined}
				error={error}
				onChange={setDraft}
				onSubmit={submit}
				pending={save.pending || navigating}
				{...(existing
					? {
							spent: formatCents(existing.spendCents),
							secret: secretState(existing),
						}
					: {})}
				{...(existing && writable && !existing.private
					? {
							keyAction: (
								<Button
									disabled={seal.pending}
									onClick={() => void makePrivate(existing)}
									size="sm"
									type="button"
									variant="secondary"
								>
									{t("Make private")}
								</Button>
							),
						}
					: {})}
				{...(existing && writable
					? {
							resetAction: (
								<Button
									disabled={reset.pending}
									onClick={() => void resetSpend(existing)}
									size="sm"
									type="button"
									variant="secondary"
								>
									{t("Reset spend")}
								</Button>
							),
						}
					: {})}
			>
				<Suspense
					fallback={
						<AllowedModels
							models={[]}
							onChange={(value) =>
								setDraft((current) => ({ ...current, allowedModels: value }))
							}
							value={draft.allowedModels}
						/>
					}
				>
					<SuggestedModels
						models={models}
						onChange={(value) =>
							setDraft((current) => ({ ...current, allowedModels: value }))
						}
						value={draft.allowedModels}
					/>
				</Suspense>
			</KeyFields>
			<IssuedKeyDialog
				issued={issued}
				onClose={() => {
					setIssued(null);
					leave();
				}}
			/>
		</>
	);
}

/** The form's panels, without the session or the gateway: the skeleton renders the same thing. */
function KeyFields({
	draft,
	editing,
	spent,
	secret,
	error,
	pending,
	disabled,
	keyAction,
	resetAction,
	onChange,
	onSubmit,
	children,
}: {
	draft: KeyDraft;
	editing: boolean;
	/** What the key has spent in the current period, when editing. */
	spent?: string;
	/** What can be done with the secret, when editing. */
	secret?: SecretState;
	error: string | null;
	pending: boolean;
	disabled: boolean;
	keyAction?: React.ReactNode;
	resetAction?: React.ReactNode;
	onChange: (update: (current: KeyDraft) => KeyDraft) => void;
	onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
	/** The allowed-models field, which may wait on its suggestions. */
	children: React.ReactNode;
}) {
	const t = useT();
	function set<K extends keyof KeyDraft>(field: K, value: KeyDraft[K]) {
		onChange((current) => ({ ...current, [field]: value }));
	}

	return (
		<Form className="flex flex-col gap-3" onSubmit={onSubmit}>
			<fieldset className="contents" disabled={disabled}>
				<Panel
					action={keyAction}
					description={
						secret === undefined
							? t("The secret is shown right after the key is created.")
							: t(SECRET_STATE[secret])
					}
					title={t("Key")}
				>
					<div className="flex flex-col gap-4">
						<Input
							autoFocus={!editing}
							label={t("Name")}
							onValueChange={(value) => set("name", value)}
							placeholder={t("e.g. production-backend")}
							required
							value={draft.name}
						/>
						{editing ? null : (
							<PrivateKeySwitch
								checked={draft.private}
								onCheckedChange={(checked) => set("private", checked)}
							/>
						)}
					</div>
				</Panel>

				<Panel
					description={t(
						"The public models a client holding this key may call.",
					)}
					title={t("Access")}
				>
					{children}
				</Panel>

				<Panel
					action={resetAction}
					description={
						spent === undefined
							? t("Zero means no limit.")
							: t("Spent {spent} in the current period. Zero means no limit.", {
									spent,
								})
					}
					title={t("Limits")}
				>
					<div className="flex flex-col gap-4">
						<div className="grid gap-4 sm:grid-cols-2">
							<LimitField
								decimals={2}
								label={t("Budget (USD)")}
								onValueChange={(value) =>
									set("budget", value === 0 ? "" : String(value))
								}
								value={Number(draft.budget || 0)}
							/>
							<Select
								label={t("Budget resets")}
								onValueChange={(value) =>
									set(
										"budgetReset",
										value === NO_RESET
											? ""
											: (value as (typeof RESET_PERIODS)[number]),
									)
								}
								value={draft.budgetReset === "" ? NO_RESET : draft.budgetReset}
							>
								<SelectItem value={NO_RESET}>
									{t("Never (lifetime total)")}
								</SelectItem>
								{RESET_PERIODS.map((period) => (
									<SelectItem key={period} value={period}>
										{t(RESET_LABELS[period])}
									</SelectItem>
								))}
							</Select>
						</div>
						<div className="grid gap-4 sm:grid-cols-2">
							<LimitField
								label={t("Requests per minute")}
								onValueChange={(value) =>
									set("rpm", value === 0 ? "" : String(value))
								}
								value={Number(draft.rpm || 0)}
							/>
							<LimitField
								label={t("Tokens per minute")}
								onValueChange={(value) =>
									set("tpm", value === 0 ? "" : String(value))
								}
								step={1000}
								value={Number(draft.tpm || 0)}
							/>
						</div>
					</div>
				</Panel>

				<Panel
					description={t(
						"Leave it empty and the key never expires. Times are in your timezone.",
					)}
					title={t("Expiry")}
				>
					<Input
						label={t("Expires")}
						onValueChange={(value) => set("expiresAt", value)}
						type="datetime-local"
						value={draft.expiresAt}
					/>
				</Panel>
			</fieldset>

			<FormActions
				cancelHref={LIST}
				disabled={disabled}
				error={error}
				pending={pending}
				submitLabel={editing ? t("Save changes") : t("Create key")}
			/>
		</Form>
	);
}

function AllowedModels({
	models,
	value,
	onChange,
}: {
	models: readonly string[];
	value: string[];
	onChange: (value: string[]) => void;
}) {
	const t = useT();
	return (
		<ModelListInput
			description={t("Empty allows every public model.")}
			emptyHint={t("Press Enter to allow this model name.")}
			label={t("Allowed public models")}
			models={models}
			onChange={onChange}
			value={value}
		/>
	);
}

/** Unwraps the suggestions where suspending costs one field's list rather than the form. */
function SuggestedModels({
	models,
	...props
}: {
	models: Promise<string[]>;
	value: string[];
	onChange: (value: string[]) => void;
}) {
	return <AllowedModels models={use(models)} {...props} />;
}

/** The form itself, inert: same panels, same heights, nothing moves when it arrives. */
export function KeyFormSkeleton({ editing = false }: { editing?: boolean }) {
	const t = useT();
	return (
		<FormSkeleton>
			<KeyFields
				disabled
				draft={EMPTY_DRAFT}
				editing={editing}
				error={null}
				onChange={noop}
				onSubmit={noop}
				pending={false}
				{...(editing
					? {
							spent: formatCents(0),
							secret: "copyable" as const,
							keyAction: (
								<Button size="sm" type="button" variant="secondary">
									{t("Make private")}
								</Button>
							),
							resetAction: (
								<Button size="sm" type="button" variant="secondary">
									{t("Reset spend")}
								</Button>
							),
						}
					: {})}
			>
				<AllowedModels models={[]} onChange={noop} value={[]} />
			</KeyFields>
		</FormSkeleton>
	);
}

function noop() {
	// The skeleton's controls are inert.
}
