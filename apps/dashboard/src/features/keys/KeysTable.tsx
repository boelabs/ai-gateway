"use client";

import { type Column, DataTable, Dash } from "#/components/ui/datatable";
import { type KeysFilters, isFiltered, PAGE_SIZE } from "./filters.ts";
import { useSearchWriter } from "#/shared/lib/useSearchWriter.ts";
import { Pagination } from "#/shared/components/Pagination.tsx";
import { deleteKeyAction, updateKeyAction } from "./actions.ts";
import { RowActions } from "#/shared/components/RowActions.tsx";
import type { Translate } from "#/shared/i18n/translate.ts";
import { formatCents, type VirtualKey } from "./common.ts";
import { useConfirm } from "#/shared/feedback/confirm.tsx";
import { useRowActions } from "#/shared/lib/mutation.ts";
import { useSession } from "#/features/auth/session.tsx";
import { EmptyState } from "#/components/ui/page";
import { NewKeyButton } from "./KeysToolbar.tsx";
import { Button } from "#/components/ui/button";
import { Status } from "#/components/ui/status";
import { useCopyKey } from "./useCopyKey.ts";
import { useRouter } from "next/navigation";
import { useLocaleTag, useT } from "#i18n";

import {
	MagnifyingGlassMinusIcon as IconSearchX,
	PencilSimpleIcon as IconPencil,
	KeyIcon as IconKeyRound,
	ProhibitIcon as IconBan,
	TrashIcon as IconTrash,
	CheckIcon as IconCheck,
	CopyIcon as IconCopy,
} from "@phosphor-icons/react/dist/ssr";

/**
 * A key whose budget is gone stops working, and the first anyone hears about it is a client's 429.
 * The row says so beforehand, which is the whole point of storing a budget at all.
 */
function budgetWarning(key: VirtualKey, t: Translate) {
	if (key.maxBudgetCents === null || key.maxBudgetCents === 0) {
		return null;
	}
	const spent = Number.parseFloat(key.spendCents);
	if (!Number.isFinite(spent)) {
		return null;
	}
	const share = spent / key.maxBudgetCents;
	if (share >= 1) {
		return <Status tone="danger">{t("Budget spent")}</Status>;
	}
	if (share >= 0.9) {
		return (
			<Status tone="warning">
				{t("{percent}% of budget", { percent: Math.round(share * 100) })}
			</Status>
		);
	}
	return null;
}

export function KeysTable({
	keys: loaded,
	total,
	filters,
}: {
	keys: VirtualKey[];
	total: number;
	filters: KeysFilters;
}) {
	const t = useT();
	const tag = useLocaleTag();
	const { set, clear } = useSearchWriter(filters);
	const { can } = useSession();
	const router = useRouter();
	const confirm = useConfirm();
	const { rows: keys, act } = useRowActions(loaded, (key) => key.id);
	const { copy, copying } = useCopyKey();
	const filtered = isFiltered(filters);
	const offset = filters.offset ?? 0;
	const writable = can("keys:write");

	async function remove(key: VirtualKey) {
		const confirmed = await confirm({
			title: t("Delete {name}?", { name: key.name }),
			description: t(
				"Any client still sending this key starts failing immediately, and the secret cannot be restored — a replacement is a new key.",
			),
			confirmLabel: t("Delete key"),
		});
		if (!confirmed) {
			return;
		}
		await act(key.id, {
			optimistic: "removed",
			action: () => deleteKeyAction(key.id),
			success: t("{name} deleted", { name: key.name }),
			failure: t("The key could not be deleted."),
		});
	}

	async function toggle(key: VirtualKey) {
		await act(key.id, {
			optimistic: { enabled: !key.enabled },
			action: () => updateKeyAction(key.id, { enabled: !key.enabled }),
			success: `${key.name} ${key.enabled ? "disabled" : "enabled"}`,
			failure: t("The key could not be updated."),
		});
	}

	const columns: Column<VirtualKey>[] = [
		{
			key: "name",
			header: t("Name"),
			render: (key) => <span className="font-medium">{key.name}</span>,
		},
		{
			key: "models",
			header: t("Models"),
			render: (key) =>
				key.allowedModels.length === 0 ? (
					<span className="text-fg-muted">{t("All")}</span>
				) : (
					// A long list reads as a count; the names are the tooltip and the key's page.
					<span title={key.allowedModels.join(", ")}>
						{key.allowedModels.length === 1
							? key.allowedModels[0]
							: t("{count} models", { count: key.allowedModels.length })}
					</span>
				),
		},
		{
			key: "spend",
			header: t("Spend"),
			align: "end",
			render: (key) => (
				<div className="flex flex-wrap items-center justify-end gap-2">
					<span
						className="tabular-nums"
						title={
							key.budgetReset
								? t("Budget resets {budgetReset}", {
										budgetReset: t(key.budgetReset),
									})
								: undefined
						}
					>
						{formatCents(key.spendCents)}
						{key.maxBudgetCents === null ? null : (
							<span className="text-fg-muted">
								{" "}
								/ {formatCents(key.maxBudgetCents)}
							</span>
						)}
					</span>
					{budgetWarning(key, t)}
				</div>
			),
		},
		{
			key: "limits",
			header: t("Limits"),
			render: (key) => {
				const limits = [
					key.rpm ? t("{rpm} rpm", { rpm: key.rpm }) : null,
					key.tpm ? t("{tpm} tpm", { tpm: key.tpm }) : null,
				].filter(Boolean);
				return limits.length ? (
					<span className="text-xs text-fg-muted">{limits.join(" · ")}</span>
				) : (
					<Dash />
				);
			},
		},
		{
			key: "expires",
			header: t("Expires"),
			render: (key) =>
				key.expiresAt ? (
					// Both the date and the "already expired" colour come from the operator's own clock
					// and timezone, which the server does not have.
					<span
						className={
							Date.parse(key.expiresAt) < Date.now()
								? "text-xs text-danger tabular-nums"
								: "text-xs text-fg-muted tabular-nums"
						}
						suppressHydrationWarning
					>
						{new Date(key.expiresAt).toLocaleDateString(tag)}
					</span>
				) : (
					<Dash />
				),
		},
		{
			key: "state",
			header: t("State"),
			render: (key) => (
				<Status tone={key.enabled ? "success" : "neutral"}>
					{key.enabled ? t("Enabled") : t("Disabled")}
				</Status>
			),
		},
		{
			key: "actions",
			header: "",
			align: "end",
			render: (key) =>
				writable ? (
					<RowActions
						actions={[
							...(key.copyable
								? [
										{
											label: t("Copy key"),
											icon: <IconCopy aria-hidden className="size-4" />,
											disabled: copying === key.id,
											onSelect: () => copy(key),
										},
									]
								: []),
							{
								label: key.enabled ? t("Disable") : t("Enable"),
								icon: key.enabled ? (
									<IconBan aria-hidden className="size-4" />
								) : (
									<IconCheck aria-hidden className="size-4" />
								),
								onSelect: () => void toggle(key),
							},
							{
								label: t("Edit"),
								icon: <IconPencil aria-hidden className="size-4" />,
								onSelect: () => router.push(`/keys/${key.id}`),
							},
							{
								label: t("Delete"),
								icon: <IconTrash aria-hidden className="size-4" />,
								danger: true,
								onSelect: () => void remove(key),
							},
						]}
						label={t("Actions for {name}", { name: key.name })}
					/>
				) : null,
		},
	];

	if (keys.length === 0) {
		return filtered ? (
			<EmptyState
				description={t(
					"Nothing matches the search or the state you chose. Only names and key prefixes are searched.",
				)}
				icon={IconSearchX}
				title={t("No keys match")}
			>
				<Button onClick={() => clear()} variant="secondary">
					{t("Clear filters")}
				</Button>
			</EmptyState>
		) : (
			<EmptyState
				description={t(
					"Create one to give a client scoped access without handing out the master key.",
				)}
				icon={IconKeyRound}
				title={t("No API keys yet")}
			>
				<NewKeyButton />
			</EmptyState>
		);
	}

	return (
		<>
			<DataTable
				caption={t("Virtual keys")}
				columns={columns}
				rowHref={(key) => `/keys/${key.id}`}
				rowKey={(key) => key.id}
				rows={keys}
			/>
			<Pagination
				label={t("keys")}
				limit={PAGE_SIZE}
				offset={offset}
				onOffsetChange={(next) =>
					set({ offset: next === 0 ? undefined : next })
				}
				total={total}
			/>
		</>
	);
}
