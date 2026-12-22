"use client";

import { type Column, DataTable } from "#/components/ui/datatable";
import { numberFormat } from "#/shared/i18n/format.ts";
import { Section } from "#/shared/components/Section";
import { actorName, isKeyActor } from "./actors.ts";
import { EmptyState } from "#/components/ui/page";
import { downloadCsv } from "#/shared/lib/csv.ts";
import { Button } from "#/components/ui/button";
import { cacheReuseRate } from "./cache-usage";
import { useT, useLocaleTag } from "#i18n";
import type { UsageRow } from "./api";

import {
	DownloadSimpleIcon as IconDownload,
	UsersIcon as IconUsers,
} from "@phosphor-icons/react/dist/ssr";

function cost(cents: number, tag: string): string {
	const digits = cents > 0 && cents < 100 ? 4 : 2;
	return numberFormat(tag, {
		style: "currency",
		currency: "USD",
		minimumFractionDigits: digits,
		maximumFractionDigits: digits,
	}).format(cents / 100);
}

/** Spend per key is the number that ends up in someone else's spreadsheet. */
function ExportButton({ rows }: { rows: readonly UsageRow[] }) {
	const t = useT();
	return (
		<Button
			disabled={rows.length === 0}
			onClick={() =>
				downloadCsv(
					`usage-by-key-${new Date().toISOString().slice(0, 10)}.csv`,
					[...rows],
					[
						["actor", (row) => row.key],
						["requests", (row) => row.requests],
						["promptTokens", (row) => row.promptTokens],
						["completionTokens", (row) => row.completionTokens],
						["totalTokens", (row) => row.totalTokens],
						["cacheReadTokens", (row) => row.cacheReadTokens ?? null],
						["uncachedInputTokens", (row) => row.uncachedInputTokens ?? null],
						["consumerCostCents", (row) => row.consumerCostCents],
						["upstreamCostCents", (row) => row.upstreamCostCents],
					],
				)
			}
			variant="secondary"
		>
			<IconDownload aria-hidden />
			{t("Export")}
		</Button>
	);
}

/**
 * Who is spending: one row per API key or operator, named rather than numbered, one value per
 * cell. Ids, the in/out split and each row's share of the cost are in the cells' tooltips.
 */
export function ActorUsage({
	rows,
	keyNames,
}: {
	rows: readonly UsageRow[];
	keyNames: Readonly<Record<string, string>>;
}) {
	const t = useT();
	const tag = useLocaleTag();
	const count = numberFormat(tag);
	const compact = numberFormat(tag, {
		notation: "compact",
		maximumFractionDigits: 1,
	});
	const percent = numberFormat(tag, {
		style: "percent",
		maximumFractionDigits: 1,
	});
	const sorted = [...rows].sort(
		(a, b) => b.consumerCostCents - a.consumerCostCents,
	);
	const totalCost = sorted.reduce((sum, row) => sum + row.consumerCostCents, 0);
	const columns: Column<UsageRow>[] = [
		{
			key: "actor",
			header: t("Name"),
			render: (row) => (
				<span
					className="block truncate font-medium"
					title={`${isKeyActor(row.key) ? t("API key") : t("Operator")} · ${row.key ?? "—"}`}
				>
					{actorName(row.key, keyNames, t)}
				</span>
			),
			compare: (a, b) =>
				actorName(a.key, keyNames, t).localeCompare(
					actorName(b.key, keyNames, t),
				),
		},
		{
			key: "requests",
			header: t("Requests"),
			align: "end",
			render: (row) => (
				<span className="tabular-nums">{count.format(row.requests)}</span>
			),
			compare: (a, b) => a.requests - b.requests,
		},
		{
			key: "tokens",
			header: t("Tokens"),
			align: "end",
			render: (row) => (
				<span
					className="tabular-nums"
					title={t("{count} · {count2} in · {count3} out", {
						count: count.format(row.totalTokens),
						count2: count.format(row.promptTokens),
						count3: count.format(row.completionTokens),
					})}
				>
					{compact.format(row.totalTokens)}
				</span>
			),
			compare: (a, b) => a.totalTokens - b.totalTokens,
		},
		{
			key: "reuse",
			header: t("Cache reuse"),
			align: "end",
			render: (row) => {
				const reuse = cacheReuseRate(row);
				return (
					<span className="tabular-nums">
						{reuse === null ? "—" : percent.format(reuse)}
					</span>
				);
			},
			compare: (a, b) => (cacheReuseRate(a) ?? -1) - (cacheReuseRate(b) ?? -1),
		},
		{
			key: "cost",
			header: t("Cost"),
			align: "end",
			render: (row) => (
				<span
					className="font-medium tabular-nums"
					title={
						totalCost > 0
							? t("{percent} of the period's cost", {
									percent: percent.format(row.consumerCostCents / totalCost),
								})
							: undefined
					}
				>
					{cost(row.consumerCostCents, tag)}
				</span>
			),
			compare: (a, b) => a.consumerCostCents - b.consumerCostCents,
		},
	];
	return (
		<Section
			action={<ExportButton rows={sorted} />}
			description={t("Spend per API key or operator, playground included.")}
			title={t("By API key")}
		>
			<DataTable
				caption={t("Usage by API key or operator")}
				columns={columns}
				emptyMessage={
					<EmptyState
						description={t(
							"Requests, tokens and cost per key appear here as traffic arrives.",
						)}
						framed={false}
						icon={IconUsers}
						title={t("No usage in this period")}
					/>
				}
				pagination={{ pageSize: 10 }}
				rowKey={(row) => row.key ?? "none"}
				rows={sorted}
				search={{
					getText: (row) =>
						`${actorName(row.key, keyNames, t)} ${row.key ?? ""}`,
					placeholder: t("Search keys…"),
				}}
			/>
		</Section>
	);
}
