"use client";

import { ButtonSkeleton, TableSkeleton } from "#/shared/components/Skeleton";
import { type Column, DataTable, Mono } from "#/components/ui/datatable";
import { type FallbackPolicy, FALLBACK_KINDS } from "./common.ts";
import { useNotify } from "#/shared/feedback/notifications.tsx";
import { RowActions } from "#/shared/components/RowActions.tsx";
import { TextSkeleton } from "#/shared/components/TextSkeleton";
import { useConfirm } from "#/shared/feedback/confirm.tsx";
import { useRowActions } from "#/shared/lib/mutation.ts";
import { useSession } from "#/features/auth/session.tsx";
import { useRefresh } from "#/shared/lib/useRefresh.ts";
import { Panel } from "#/shared/components/Panel.tsx";
import { FallbackDialog } from "./FallbackDialog.tsx";
import { deleteFallbackAction } from "./actions.ts";
import { EmptyState } from "#/components/ui/page";
import { msg } from "#/shared/i18n/translate.ts";
import { Button } from "#/components/ui/button";
import { useState } from "react";
import { useT } from "#i18n";

import {
	TrashIcon as IconTrash,
	PlusIcon as IconPlus,
} from "@phosphor-icons/react/dist/ssr";

const HEADERS = [msg("Primary model"), msg("Chain"), ""] as const;

/** One panel per case a chain answers, each with its chains and a way to add one. */
export function FallbackSettings({
	fallbacks,
	models,
}: {
	fallbacks: FallbackPolicy[];
	models: string[];
}) {
	const t = useT();
	const { can } = useSession();
	const { refresh } = useRefresh();
	const confirm = useConfirm();
	const notify = useNotify();
	const { rows: chains, act } = useRowActions(fallbacks, (row) => row.id);
	const [adding, setAdding] = useState<FallbackPolicy["reason"] | null>(null);
	const editable = can("settings:write");

	async function removeChain(row: FallbackPolicy) {
		const confirmed = await confirm({
			title: t("Remove the fallback chain for {primaryModel}?", {
				primaryModel: row.primaryModel,
			}),
			description: t(
				"Requests that hit this case stop being redirected to {models} and fail back to the caller instead.",
				{ models: row.fallbackModels.join(" → ") },
			),
			confirmLabel: t("Remove chain"),
		});
		if (!confirmed) {
			return;
		}
		await act(row.id, {
			optimistic: "removed",
			action: () => deleteFallbackAction(row.primaryModel, row.reason),
			success: t("Chain removed for {primaryModel}", {
				primaryModel: row.primaryModel,
			}),
			failure: t("The chain could not be removed."),
		});
	}

	const columns: Column<FallbackPolicy>[] = [
		{
			key: "primary",
			header: HEADERS[0],
			render: (row) => <span className="font-medium">{row.primaryModel}</span>,
		},
		{
			key: "chain",
			header: HEADERS[1],
			render: (row) => <Mono>{row.fallbackModels.join(" → ")}</Mono>,
		},
		{
			key: "actions",
			header: HEADERS[2],
			align: "end",
			render: (row) =>
				editable ? (
					<RowActions
						actions={[
							{
								label: t("Delete chain"),
								icon: <IconTrash aria-hidden className="size-4" />,
								danger: true,
								onSelect: () => void removeChain(row),
							},
						]}
						label={t("Actions for the {reason} chain of {primaryModel}", {
							reason: row.reason,
							primaryModel: row.primaryModel,
						})}
					/>
				) : null,
		},
	];

	return (
		<>
			{FALLBACK_KINDS.map((kind) => {
				const rows = chains.filter((row) => row.reason === kind.reason);
				return (
					<Panel
						action={
							editable ? (
								<Button
									onClick={() => setAdding(kind.reason)}
									size="sm"
									variant="secondary"
								>
									<IconPlus aria-hidden className="size-4" />
									{t("New chain")}
								</Button>
							) : null
						}
						description={t(kind.description)}
						key={kind.reason}
						title={t(kind.title)}
					>
						{rows.length === 0 ? (
							<EmptyState
								description={t(kind.empty)}
								framed={false}
								title={t("No chain configured")}
							/>
						) : (
							<DataTable
								caption={t(kind.title)}
								columns={columns}
								pagination={{ pageSize: 10 }}
								rowKey={(row) => row.id}
								rows={rows}
								variant="plain"
							/>
						)}
					</Panel>
				);
			})}

			<FallbackDialog
				models={models}
				onClose={() => setAdding(null)}
				onSaved={() => {
					refresh();
					notify.success(t("Fallback chain saved"));
				}}
				reason={adding}
			/>
		</>
	);
}

export function FallbackSettingsSkeleton() {
	const t = useT();
	return (
		<div
			aria-busy="true"
			aria-label={t("Loading fallback chains")}
			className="flex flex-col gap-6"
			role="status"
		>
			{FALLBACK_KINDS.map(({ reason, title, description }) => (
				<div aria-hidden="true" className="contents" key={reason}>
					<Panel
						action={<ButtonSkeleton label={9} />}
						description={<TextSkeleton length={t(description).length} />}
						title={<TextSkeleton length={t(title).length} />}
					>
						<TableSkeleton headers={HEADERS} pagination plain rows={3} />
					</Panel>
				</div>
			))}
		</div>
	);
}
