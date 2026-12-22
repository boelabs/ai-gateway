"use client";

import { type Column, DataTable, Dash, Mono } from "#/components/ui/datatable";
import { outcomeLabel, usePublishLogRows } from "./LogsToolbar.tsx";
import { useSearchWriter } from "#/shared/lib/useSearchWriter.ts";
import { Pagination } from "#/shared/components/Pagination.tsx";
import { Status, outcomeTone } from "#/components/ui/status";
import type { Translate } from "#/shared/i18n/translate.ts";
import { causeLabel, formatDuration } from "./trace.ts";
import { EmptyState } from "#/components/ui/page";
import { Button } from "#/components/ui/button";
import type { OperationRow } from "./api.ts";
import { useT, useLocaleTag } from "#i18n";

import {
	MagnifyingGlassMinusIcon as IconSearchX,
	ScrollIcon as IconScrollText,
} from "@phosphor-icons/react/dist/ssr";

import {
	type LogsFilters,
	DEFAULT_PERIOD,
	isFiltered,
	PAGE_SIZE,
} from "./logFilters.ts";

function errorCode(row: OperationRow): string | null {
	const { error } = row as {
		error?: { code?: unknown; class?: unknown } | null;
	};
	const code = error?.code ?? error?.class;
	return typeof code === "string" ? code.replaceAll("_", " ") : null;
}

/** Why a request failed, or what a recovered one survived. */
function CauseCell({ row }: { row: OperationRow }) {
	const t = useT();
	if (row.lastFailure) {
		const recovered = row.outcome === "success";
		return (
			<span
				className={recovered ? "text-xs text-fg-muted" : "text-xs"}
				title={recovered ? t("Recovered by a retry or fallback") : undefined}
			>
				{causeLabel(row.lastFailure, t)}
				{recovered ? ` · ${t("recovered")}` : ""}
			</span>
		);
	}
	// No attempt failed: the request may have ended at the gateway (an unknown model, a limit),
	// and its own error code is the cause.
	const code = row.outcome === "success" ? null : errorCode(row);
	return code ? <span className="text-xs">Gateway · {code}</span> : <Dash />;
}

function relative(iso: string, t: Translate, tag: string): string {
	const seconds = Math.round((Date.now() - new Date(iso).getTime()) / 1000);
	if (seconds < 60) {
		return t("{seconds}s ago", { seconds });
	}
	if (seconds < 3600) {
		return t("{minutes}m ago", { minutes: Math.round(seconds / 60) });
	}
	if (seconds < 86_400) {
		return t("{hours}h ago", { hours: Math.round(seconds / 3600) });
	}
	return new Date(iso).toLocaleDateString(tag);
}

export function LogsTable({
	rows,
	total,
	totalIsLowerBound = false,
	filters,
}: {
	rows: OperationRow[];
	total: number;
	totalIsLowerBound?: boolean;
	filters: LogsFilters;
}) {
	const t = useT();
	const tag = useLocaleTag();
	const { set, clear } = useSearchWriter(filters);
	usePublishLogRows(rows);
	const filtered = isFiltered(filters);
	// When the window is already "Everything", widening it is not the advice to give.
	const everything = (filters.period ?? DEFAULT_PERIOD) === "all";
	const offset = filters.offset ?? 0;

	const columns: Column<OperationRow>[] = [
		{
			key: "time",
			header: t("Time"),
			render: (row) => (
				// The row's link (`rowHref`): every row opens its operation's page, and the list's
				// filters stay in the URL Back returns to.
				<>
					<span className="sr-only">{t("Open operation started")} </span>
					{/*
					 * Rendered from the operator's own clock and timezone, which the server does not
					 * have: the markup it streamed is expected to differ from what hydration produces.
					 */}
					<span
						className="text-xs whitespace-nowrap text-fg-muted"
						suppressHydrationWarning
						title={new Date(row.startedAt).toLocaleString(tag)}
					>
						{relative(row.startedAt, t, tag)}
					</span>
				</>
			),
		},
		{
			key: "outcome",
			header: t("Outcome"),
			render: (row) => (
				<Status tone={outcomeTone(row.outcome)}>
					{outcomeLabel(row.outcome ?? row.lifecycleState, t)}
				</Status>
			),
		},
		{
			key: "model",
			header: t("Public model"),
			render: (row) =>
				row.publicModel ? (
					// The call type and deployment are on the log's page; the row stays one line.
					<span className="block truncate font-medium">{row.publicModel}</span>
				) : (
					<Dash />
				),
		},
		{
			key: "status",
			header: t("Status"),
			render: (row) => (
				<div className="flex items-center gap-1.5">
					{row.httpStatus === null ? <Dash /> : <Mono>{row.httpStatus}</Mono>}
					{row.stream ? <Status tone="muted">{t("Stream")}</Status> : null}
					{row.cacheHit ? <Status tone="success">{t("Cached")}</Status> : null}
				</div>
			),
		},
		{
			key: "cause",
			header: t("Cause"),
			render: (row) => <CauseCell row={row} />,
		},
		{
			key: "attempts",
			header: t("Attempts"),
			align: "end",
			render: (row) => (
				<span
					className={
						row.attemptCount > 1
							? "font-medium text-warning-foreground tabular-nums"
							: "tabular-nums"
					}
				>
					{row.attemptCount}
				</span>
			),
		},
		{
			key: "firstOutput",
			header: t("First output"),
			align: "end",
			render: (row) =>
				row.firstOutputMs === null ? (
					<Dash />
				) : (
					<span className="tabular-nums">
						{formatDuration(row.firstOutputMs)}
					</span>
				),
		},
		{
			key: "duration",
			header: t("Duration"),
			align: "end",
			render: (row) => (
				<span className="whitespace-nowrap tabular-nums">
					{formatDuration(row.durationMs)}
				</span>
			),
		},
		{
			key: "tokens",
			header: t("Tokens"),
			align: "end",
			render: (row) =>
				row.totalTokens === null ? (
					<Dash />
				) : (
					<span className="tabular-nums">
						{row.totalTokens.toLocaleString(tag)}
					</span>
				),
		},
	];

	if (rows.length === 0) {
		if (filtered) {
			return (
				<EmptyState
					description={t(
						"Nothing in this time range matches the filters you chose.",
					)}
					icon={IconSearchX}
					title={t("No operations match")}
				>
					<Button
						onClick={() => clear(["period", "from", "to"])}
						variant="secondary"
					>
						{t("Clear filters")}
					</Button>
				</EmptyState>
			);
		}
		return (
			<EmptyState
				description={
					everything
						? t("Traffic through /v1 appears here within seconds.")
						: t(
								"Nothing ran in this time range. Widen it to see older traffic.",
							)
				}
				icon={IconScrollText}
				title={
					everything ? t("No operations yet") : t("No operations in this range")
				}
			/>
		);
	}

	return (
		<>
			<DataTable
				caption={t("Gateway operations")}
				columns={columns}
				rowHref={(row) => `/logs/${row.id}`}
				rowKey={(row) => row.id}
				rows={rows}
			/>
			<Pagination
				label={t("operations")}
				limit={PAGE_SIZE}
				offset={offset}
				onOffsetChange={(next) =>
					set({ offset: next === 0 ? undefined : next })
				}
				total={total}
				totalIsLowerBound={totalIsLowerBound}
			/>
		</>
	);
}
