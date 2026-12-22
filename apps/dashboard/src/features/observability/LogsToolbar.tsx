"use client";

import { SEARCH_WIDTH, SearchField } from "#/shared/components/SearchField.tsx";
import { RefreshControls } from "#/shared/components/RefreshControls.tsx";
import { useSearchWriter } from "#/shared/lib/useSearchWriter.ts";
import { GhostSkeleton } from "#/shared/components/Skeleton.tsx";
import { createTableRows } from "#/shared/lib/tableRows.tsx";
import { SearchableSelect } from "#/components/ui/select";
import { causeLabel, FAILURE_OWNERS } from "./trace.ts";
import { downloadCsv } from "#/shared/lib/csv.ts";
import { Button } from "#/components/ui/button";
import type { OperationRow } from "./api.ts";
import type { ReactNode } from "react";
import { useT } from "#i18n";

import {
	DownloadSimpleIcon as IconDownload,
	FunnelXIcon as IconFilterOff,
} from "@phosphor-icons/react/dist/ssr";

import {
	type LogsFilters,
	DEFAULT_PERIOD,
	LOG_PERIODS,
	isFiltered,
	OUTCOMES,
	ALL,
} from "./logFilters.ts";

import {
	SegmentIcon,
	ListToolbar,
	ListSelect,
} from "#/shared/components/ListToolbar.tsx";

import {
	type Translate,
	type Message,
	english,
	msg,
} from "#/shared/i18n/translate.ts";

import {
	RangeFilterSkeleton,
	RangeFilter,
} from "#/shared/components/RangeFilter.tsx";

const OUTCOME_LABELS: Record<string, Message> = {
	success: msg("Success"),
	incomplete: msg("Incomplete"),
	blocked: msg("Blocked"),
	error: msg("Error"),
	cancelled: msg("Cancelled"),
	abandoned: msg("Abandoned"),
} satisfies Record<(typeof OUTCOMES)[number], Message>;

/**
 * How an outcome (or, while it runs, a lifecycle state) reads on screen. Display only: the URL and
 * the gateway keep the stored values.
 */
export function outcomeLabel(value: string, t: Translate = english): string {
	if (value === "in_progress") {
		return t("In progress");
	}
	const known = OUTCOME_LABELS[value];
	if (known) {
		return t(known);
	}
	const words = value.replaceAll("_", " ");
	return words.charAt(0).toUpperCase() + words.slice(1);
}

const OUTCOME_OPTIONS = [
	{ value: ALL, label: msg("All outcomes") },
	...OUTCOMES.map((value) => ({ value, label: outcomeLabel(value) })),
];

const CAUSE_OPTIONS = [
	{ value: ALL, label: msg("Any cause") },
	...FAILURE_OWNERS.map(({ value, label }) => ({ value, label })),
];

/** The operations the table shows, for *Export*: the toolbar and the table load separately. */
const logRows = createTableRows<OperationRow>();

/** Wraps the toolbar and the table, so *Export* can read the operations on screen. */
export function LogRows({ children }: { children: ReactNode }) {
	return <logRows.Provider>{children}</logRows.Provider>;
}

export const usePublishLogRows = logRows.usePublishRows;

/** The current page of operations as CSV: what is on screen is what is filtered and understood. */
function ExportButton() {
	const t = useT();
	const rows = logRows.useTableRows();
	return (
		<Button
			disabled={!rows?.length}
			onClick={() => {
				if (!rows) {
					return;
				}
				downloadCsv(
					`operations-${new Date().toISOString().slice(0, 10)}.csv`,
					rows,
					[
						["id", (row) => row.id],
						["requestId", (row) => row.requestId],
						["startedAt", (row) => row.startedAt],
						["outcome", (row) => row.outcome ?? row.lifecycleState],
						["httpStatus", (row) => row.httpStatus],
						["publicModel", (row) => row.publicModel],
						["callType", (row) => row.callType],
						["servedBy", (row) => row.servedBy],
						["actor", (row) => row.actor],
						["attempts", (row) => row.attemptCount],
						[
							"cause",
							(row) => (row.lastFailure ? causeLabel(row.lastFailure) : null),
						],
						["firstOutputMs", (row) => row.firstOutputMs],
						["durationMs", (row) => row.durationMs],
						["totalTokens", (row) => row.totalTokens],
						["stream", (row) => row.stream],
						["cacheHit", (row) => row.cacheHit],
					],
				);
			}}
			variant="secondary"
		>
			<IconDownload aria-hidden className="size-4" />
			{t("Export")}
		</Button>
	);
}

/** What a select takes of a phone's row; the toolbar sizes it from 40rem up. */
const FILL = "min-w-0 flex-1";

/** A control's ghost while the page loads, as wide as the control it stands for. */
function Ghost({
	loading,
	width,
	children,
}: {
	loading: boolean;
	width?: string;
	children: ReactNode;
}) {
	if (!loading) {
		return children;
	}
	return <GhostSkeleton className={width}>{children}</GhostSkeleton>;
}

/**
 * Everything above the log table: the period, outcome, cause and model on one side; the searches,
 * Refresh and Export on the other.
 *
 * `models` comes from the deployment list, fetched by the page so a role that cannot read
 * deployments still gets a working page, with one filter fewer. `filters` is the URL as the page's
 * schema parsed it — see `shared/lib/useSearchWriter.ts`. `loading` draws the same toolbar as
 * ghosts for the page's fallback.
 */
export function LogsToolbar({
	models,
	filters,
	loading = false,
}: {
	models: string[];
	filters: LogsFilters;
	loading?: boolean;
}) {
	const t = useT();
	const { filter, clear } = useSearchWriter(filters);
	const { outcome, publicModel } = filters;
	const actor = filters.actor ?? "";
	const requestId = filters.requestId ?? "";
	const filtered = isFiltered(filters);

	const toolbar = (
		<ListToolbar
			controls={
				<>
					<Ghost loading={loading} width={SEARCH_WIDTH}>
						<SearchField
							label={t("Filter by actor")}
							onSearch={(value) => filter({ actor: value })}
							placeholder={t("Actor")}
							value={actor}
						/>
					</Ghost>
					<Ghost loading={loading} width={SEARCH_WIDTH}>
						<SearchField
							label={t("Find a request ID")}
							onSearch={(value) => filter({ requestId: value || undefined })}
							placeholder={t("Request ID")}
							value={requestId}
						/>
					</Ghost>
					{filtered ? (
						<Button
							onClick={() => clear(["period", "from", "to"])}
							variant="ghost"
						>
							<IconFilterOff aria-hidden className="size-4" />
							{t("Clear filters")}
						</Button>
					) : null}
					<Ghost loading={loading}>
						<RefreshControls />
					</Ghost>
					<Ghost loading={loading}>
						<ExportButton />
					</Ghost>
				</>
			}
			selects={
				<>
					{loading ? (
						<RangeFilterSkeleton period={DEFAULT_PERIOD} />
					) : (
						<RangeFilter
							fallback={DEFAULT_PERIOD}
							onChange={(patch) => filter(patch)}
							periods={LOG_PERIODS}
							value={filters}
						/>
					)}
					<Ghost loading={loading} width={FILL}>
						<ListSelect
							kind="segment"
							label={t("Filter by outcome")}
							onValueChange={(key) =>
								filter({ outcome: key === ALL ? undefined : key })
							}
							options={OUTCOME_OPTIONS}
							value={outcome ?? ALL}
						/>
					</Ghost>
					<Ghost loading={loading} width={FILL}>
						<ListSelect
							kind="segment"
							label={t("Filter by failure cause")}
							onValueChange={(key) =>
								filter({ cause: key === ALL ? undefined : key })
							}
							options={CAUSE_OPTIONS}
							value={filters.cause ?? ALL}
						/>
					</Ghost>
					{/* While loading, the model list is not known yet; most roles get the filter. */}
					{loading || models.length > 0 ? (
						<Ghost loading={loading} width={FILL}>
							<div className={FILL}>
								<SearchableSelect
									aria-label={t("Filter by public model")}
									className="w-full"
									clearLabel={t("All models")}
									icon={<SegmentIcon />}
									items={models.map((model) => ({
										value: model,
										label: model,
									}))}
									onValueChange={(key) =>
										filter({
											publicModel: !key || key === ALL ? undefined : key,
										})
									}
									searchPlaceholder={t("Search public models")}
									value={publicModel ?? null}
									width="100%"
								/>
							</div>
						</Ghost>
					) : null}
				</>
			}
		/>
	);
	return loading ? (
		<div aria-hidden="true" inert>
			{toolbar}
		</div>
	) : (
		toolbar
	);
}
