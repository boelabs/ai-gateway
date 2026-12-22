"use client";

import { SearchableSelect, Select, SelectItem } from "#/components/ui/select";
import { dateFormat, numberFormat } from "#/shared/i18n/format.ts";
import { type Column, DataTable } from "#/components/ui/datatable";
import { RangeFilter } from "#/shared/components/RangeFilter.tsx";
import { cacheReuseRate, tokenCount } from "./cache-usage";
import { Section } from "#/shared/components/Section";
import { phaseLabel, kindLabel } from "./trace.ts";
import { Panel } from "#/shared/components/Panel";
import { EmptyState } from "#/components/ui/page";
import { msg } from "#/shared/i18n/translate.ts";
import { Button } from "#/components/ui/button";
import { ActorUsage } from "./ActorUsage.tsx";
import { MetricsChart } from "./MetricsChart";
import type { DetailedMetrics } from "./api";
import { useT, useLocaleTag } from "#i18n";
import { CacheUsage } from "./CacheUsage";
import type { UsageRow } from "./api.ts";
import { StatCard } from "./StatCard";

import {
	MagnifyingGlassMinusIcon as IconSearchX,
	CheckCircleIcon as IconCircleCheck,
	PulseIcon as IconActivity,
	CubeIcon as IconBoxes,
	PathIcon as IconRoute,
	XIcon as IconX,
} from "@phosphor-icons/react/dist/ssr";

import {
	type MetricsSearch,
	reportedTokens,
	compactFormat,
	countFormat,
	duration,
	money,
	rate,
} from "./metrics-data";

import {
	type AdapterLabels,
	adapterLabel,
} from "#/features/deployments/common.ts";

type Deployment = DetailedMetrics["deployments"][number];
type Model = DetailedMetrics["models"][number];
type Failure = DetailedMetrics["failures"][number];

const operations = [
	["text.generate", msg("Text generation")],
	["image.generate", msg("Image generation")],
	["image.edit", msg("Image editing")],
	["embedding.create", msg("Embeddings")],
	["audio.transcribe", msg("Audio transcription")],
	["audio.speech", msg("Speech generation")],
	["audio.transcribe.realtime", msg("Realtime transcription")],
	["audio.converse.realtime", msg("Realtime conversation")],
	["audio.translate.realtime", msg("Realtime translation")],
	["audio.live", msg("Live voice sessions")],
	["video.generate", msg("Video generation")],
	["rerank", msg("Reranking")],
	["decision.create", msg("Decisions")],
] as const;

function Breakdown({ data }: { data: DetailedMetrics }) {
	const t = useT();
	const tag = useLocaleTag();
	const count = countFormat(tag);
	const { requests } = data;
	const outcomes = [
		{ label: t("Success"), value: requests.success, color: "bg-success" },
		{ label: t("Error"), value: requests.errors, color: "bg-danger" },
		{ label: t("Incomplete"), value: requests.incomplete, color: "bg-warning" },
		{ label: t("Blocked"), value: requests.blocked, color: "bg-chart-3" },
		{ label: t("Cancelled"), value: requests.cancelled, color: "bg-chart-4" },
		{
			label: t("Abandoned / unknown"),
			value: requests.abandoned + requests.unknown,
			color: "bg-chart-5",
		},
		{
			label: t("In progress"),
			value: requests.requests - requests.finished,
			color: "bg-chart-1",
		},
	];
	const tokens = data.attempts;
	return (
		<div className="grid gap-3 lg:grid-cols-2">
			<Panel
				description={t("Share of all requests by their latest outcome.")}
				title={<h2>{t("Request outcomes")}</h2>}
			>
				<div className="flex flex-col gap-4">
					{outcomes.map((row) => (
						<div key={row.label}>
							<div className="mb-2 flex items-center justify-between gap-3 text-xs">
								<span>{row.label}</span>
								<span className="tabular-nums">
									{count.format(row.value)}{" "}
									<span className="ml-2 inline-block min-w-12 text-right text-fg-muted">
										{rate(row.value, requests.requests, tag)}
									</span>
								</span>
							</div>
							<div aria-hidden className="h-4 border-l border-border/50">
								<div
									className={`h-full rounded-r ${row.color}`}
									style={{
										width: `${
											requests.requests
												? (row.value / requests.requests) * 100
												: 0
										}%`,
									}}
								/>
							</div>
						</div>
					))}
				</div>
			</Panel>
			<Panel
				description={t(
					"Upstream usage, retries included. Reasoning and cache are part of these totals.",
				)}
				title={<h2>{t("Deployment token breakdown")}</h2>}
			>
				<div className="flex flex-col gap-4">
					{(
						[
							[t("Input"), tokens.promptTokens, "bg-chart-input"],
							[t("Output"), tokens.completionTokens, "bg-chart-output"],
						] as const
					).map(([label, value, color]) => (
						<div key={label}>
							<div className="mb-2 flex justify-between gap-3 text-sm">
								<span>{label}</span>
								<span className="tabular-nums">{tokenCount(value, tag)}</span>
							</div>
							<div aria-hidden className="h-6 border-l border-border/50">
								<div
									className={`h-full rounded-r ${color}`}
									style={{
										width: `${
											tokens.totalTokens
												? ((value ?? 0) / tokens.totalTokens) * 100
												: 0
										}%`,
									}}
								/>
							</div>
						</div>
					))}
				</div>
				<dl className="mt-5 divide-y divide-border/50 text-sm">
					{(
						[
							[t("Reasoning"), tokens.reasoningTokens],
							[t("Cache read"), tokens.cacheReadTokens],
							[t("Cache write"), tokens.cacheWriteTokens],
							[t("Search units"), tokens.searchUnits],
						] as const
					).map(([label, value]) => (
						<div className="flex justify-between gap-3 py-2" key={label}>
							<dt className="text-fg-muted">{label}</dt>
							<dd className="tabular-nums">
								{value === null ? "—" : count.format(value)}
							</dd>
						</div>
					))}
				</dl>
				<p className="mt-3 text-xs text-fg-muted">
					{t("Reported by {reported} of {attempts} attempts.", {
						reported: count.format(tokens.usageReported),
						attempts: count.format(tokens.attempts),
					})}
				</p>
			</Panel>
		</div>
	);
}

const METRICS_PERIODS = ["today", "yesterday", "7d", "30d", "custom"] as const;

/** "Nov 12, 00:00 – 10:13 UTC": the exact window the numbers cover. */
function windowLabel(start: string, end: string, tag: string): string {
	const day = dateFormat(tag, {
		month: "short",
		day: "numeric",
		timeZone: "UTC",
	});
	const time = dateFormat(tag, {
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
		timeZone: "UTC",
	});
	const [from, to] = [new Date(start), new Date(end)];
	const until =
		day.format(from) === day.format(to)
			? time.format(to)
			: `${day.format(to)}, ${time.format(to)}`;
	return `${day.format(from)}, ${time.format(from)} – ${until} UTC`;
}

export function Metrics({
	data,
	options,
	search,
	refreshing,
	onChange,
	actors = [],
	keyNames = {},
	adapterLabels = {},
}: {
	data: DetailedMetrics;
	/** Usage per API key or operator for the same window (unfiltered by model or deployment). */
	actors?: readonly UsageRow[];
	keyNames?: Readonly<Record<string, string>>;
	adapterLabels?: AdapterLabels;
	options: Pick<DetailedMetrics, "models" | "deployments">;
	search: MetricsSearch;
	/** Covers a filter navigation as well as a refresh: both replace what is on screen. */
	refreshing: boolean;
	onChange: (patch: Partial<MetricsSearch>) => void;
}) {
	const t = useT();
	const tag = useLocaleTag();
	const count = countFormat(tag);
	const compact = compactFormat(tag);
	const dollars = numberFormat(tag, {
		style: "currency",
		currency: "USD",
		minimumFractionDigits: 2,
		maximumFractionDigits: 2,
	});
	const { requests } = data;
	const { attempts } = data;
	const provider = (key: string | null | undefined) =>
		key ? adapterLabel(adapterLabels, key) : null;
	const modelOptions = options.models.flatMap((row) =>
		row.key ? [{ value: row.key, label: row.key }] : [],
	);
	if (
		search.publicModel &&
		!modelOptions.some((row) => row.value === search.publicModel)
	) {
		modelOptions.push({ value: search.publicModel, label: search.publicModel });
	}
	const deploymentOptions = options.deployments.flatMap((row) =>
		row.key
			? [
					{
						value: row.key,
						label: `${row.label ?? row.key.slice(0, 8)} · ${provider(row.adapter) ?? t("unknown adapter")} · ${row.key.slice(0, 8)}`,
					},
				]
			: [],
	);
	if (
		search.deploymentId &&
		!deploymentOptions.some((row) => row.value === search.deploymentId)
	) {
		deploymentOptions.push({
			value: search.deploymentId,
			label: search.deploymentId,
		});
	}
	const deployments: Column<Deployment>[] = [
		{
			key: "label",
			header: t("Deployment"),
			render: (row) => (
				<Button
					className="px-0"
					disabled={!row.key}
					onClick={() => onChange({ deploymentId: row.key ?? undefined })}
					size="sm"
					title={[provider(row.adapter), row.key].filter(Boolean).join(" · ")}
					variant="link"
				>
					{row.label ?? row.key?.slice(0, 8) ?? t("Unattributed")}
				</Button>
			),
			compare: (a, b) => (a.label ?? "").localeCompare(b.label ?? ""),
		},
		{
			key: "attempts",
			header: t("Attempts"),
			align: "end",
			render: (row) => count.format(row.attempts),
			compare: (a, b) => a.attempts - b.attempts,
		},
		{
			key: "tokens",
			header: t("Tokens"),
			align: "end",
			render: (row) => (
				<span
					title={t(
						"{value} · {usageReported} of {attempts} attempts reported",
						{
							value: reportedTokens(row, false, tag),
							usageReported: row.usageReported,
							attempts: row.attempts,
						},
					)}
				>
					{reportedTokens(row, true, tag)}
				</span>
			),
			compare: (a, b) => a.totalTokens - b.totalTokens,
		},
		{
			key: "cache",
			header: t("Cache reuse"),
			align: "end",
			render: (row) => (
				<span
					title={t(
						"{value} cached input tokens · reads reported by {value2} of {attempts} attempts",
						{
							value: tokenCount(row.cacheReadTokens, tag),
							value2: tokenCount(row.cacheReadReported, tag),
							attempts: row.attempts,
						},
					)}
				>
					{cacheReuseRate(row) === null
						? "—"
						: rate(
								row.cacheReadTokens ?? 0,
								(row.cacheReadTokens ?? 0) + (row.uncachedInputTokens ?? 0),
								tag,
							)}
				</span>
			),
			compare: (a, b) => (cacheReuseRate(a) ?? -1) - (cacheReuseRate(b) ?? -1),
		},
		{
			key: "rate",
			header: t("Error rate"),
			align: "end",
			render: (row) => (
				<span
					className={
						row.finished && row.errors / row.finished >= 0.1
							? "text-destructive-foreground"
							: undefined
					}
					title={t("{count} errors of {count2} finished attempts", {
						count: count.format(row.errors),
						count2: count.format(row.finished),
					})}
				>
					{rate(row.errors, row.finished, tag)}
				</span>
			),
			compare: (a, b) =>
				a.errors / (a.finished || 1) - b.errors / (b.finished || 1),
		},
		{
			key: "latency",
			header: t("Latency p95"),
			align: "end",
			render: (row) => duration(row.p95DurationMs),
			compare: (a, b) => (a.p95DurationMs ?? -1) - (b.p95DurationMs ?? -1),
		},
	];
	const models: Column<Model>[] = [
		{
			key: "model",
			header: t("Public model"),
			render: (row) => (
				<Button
					className="px-0"
					disabled={!row.key}
					onClick={() =>
						onChange({
							publicModel: row.key ?? undefined,
							deploymentId: undefined,
						})
					}
					size="sm"
					variant="link"
				>
					{row.key ?? t("Unattributed")}
				</Button>
			),
			compare: (a, b) => (a.key ?? "").localeCompare(b.key ?? ""),
		},
		{
			key: "requests",
			header: t("Requests"),
			align: "end",
			render: (row) => count.format(row.requests),
			compare: (a, b) => a.requests - b.requests,
		},
		{
			key: "tokens",
			header: t("Tokens"),
			align: "end",
			render: (row) => (
				<span title={reportedTokens(row, false, tag)}>
					{reportedTokens(row, true, tag)}
				</span>
			),
			compare: (a, b) => a.totalTokens - b.totalTokens,
		},
		{
			key: "errors",
			header: t("Errors"),
			align: "end",
			render: (row) => count.format(row.errors),
			compare: (a, b) => a.errors - b.errors,
		},
		{
			key: "cost",
			header: t("Cost"),
			align: "end",
			render: (row) => (
				<span title={money(row.consumerCostCents, tag)}>
					{dollars.format(row.consumerCostCents / 100)}
				</span>
			),
			compare: (a, b) => a.consumerCostCents - b.consumerCostCents,
		},
		{
			key: "latency",
			header: t("Latency p95"),
			align: "end",
			render: (row) => duration(row.p95DurationMs),
			compare: (a, b) => (a.p95DurationMs ?? -1) - (b.p95DurationMs ?? -1),
		},
	];
	const failures: Column<Failure>[] = [
		{
			key: "deployment",
			header: t("Deployment"),
			render: (row) => (
				<span title={row.deploymentId ?? undefined}>
					{row.label ?? row.deploymentId?.slice(0, 8) ?? t("Unattributed")}
				</span>
			),
		},
		{
			key: "kind",
			header: t("Failure"),
			render: (row) => {
				const kind = kindLabel(row.kind, t) ?? t("Unclassified");
				const label = kind.charAt(0).toUpperCase() + kind.slice(1);
				return row.status ? `${label} · ${row.status}` : label;
			},
		},
		{
			key: "phase",
			header: t("Phase"),
			render: (row) => phaseLabel(row.phase, t) ?? "—",
		},

		{
			key: "count",
			header: t("Errors"),
			align: "end",
			render: (row) => count.format(row.count),
			compare: (a, b) => a.count - b.count,
		},
	];
	return (
		<div aria-busy={refreshing} className="flex flex-col gap-6">
			{/* One row of filters, no frame: the controls are the toolbar. */}
			<div className="flex flex-wrap items-center gap-2">
				<RangeFilter
					fallback="today"
					onChange={(patch) => onChange(patch as Partial<MetricsSearch>)}
					periods={METRICS_PERIODS}
					value={search}
				/>
				<Select
					aria-label={t("Operation")}
					onValueChange={(value) =>
						onChange({
							operation:
								value === "all"
									? undefined
									: (value as MetricsSearch["operation"]),
							publicModel: undefined,
							deploymentId: undefined,
						})
					}
					value={search.operation ?? "all"}
					width="13rem"
				>
					<SelectItem value="all">{t("All operations")}</SelectItem>
					{operations.map(([value, label]) => (
						<SelectItem key={value} value={value}>
							{t(label)}
						</SelectItem>
					))}
				</Select>
				<SearchableSelect
					aria-label={t("Public model")}
					clearLabel={t("All public models")}
					items={modelOptions}
					onValueChange={(value) =>
						onChange({
							publicModel: value ?? undefined,
							deploymentId: undefined,
						})
					}
					searchPlaceholder={t("Search public models")}
					value={search.publicModel ?? null}
					width="13rem"
				/>
				<SearchableSelect
					aria-label={t("Deployment")}
					clearLabel={t("All deployments")}
					items={deploymentOptions}
					onValueChange={(value) =>
						onChange({ deploymentId: value ?? undefined })
					}
					searchPlaceholder={t("Search deployments")}
					value={search.deploymentId ?? null}
					width="15rem"
				/>
				{search.publicModel || search.deploymentId || search.operation ? (
					<Button
						onClick={() =>
							onChange({
								publicModel: undefined,
								deploymentId: undefined,
								operation: undefined,
							})
						}
						variant="ghost"
					>
						<IconX aria-hidden />
						{t("Clear filters")}
					</Button>
				) : null}
				<p
					className="ms-auto text-xs text-muted-foreground tabular-nums"
					role="status"
					title={t("Retained records, grouped by request start")}
				>
					{windowLabel(data.start, data.end, tag)}
				</p>
			</div>
			{search.deploymentId ? (
				<p className="rounded-lg border border-border bg-secondary/40 p-3 text-sm text-fg-muted">
					{t(
						"Request metrics cover requests that used this deployment, including any fallback. Deployment tokens and errors cover only its own attempts.",
					)}
				</p>
			) : null}
			<section
				aria-label={t("Metrics summary")}
				className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3"
			>
				<StatCard
					detail={t("Includes retries")}
					exact={reportedTokens(attempts, false, tag)}
					label={t("Deployment tokens")}
					value={reportedTokens(attempts, true, tag)}
				/>
				<StatCard
					detail={t("{value} successful", {
						value: rate(requests.success, requests.finished, tag),
					})}
					exact={count.format(requests.requests)}
					label={t("Requests")}
					value={compact.format(requests.requests)}
				/>
				<StatCard
					detail={t("{dollars} upstream", {
						dollars: dollars.format(requests.upstreamCostCents / 100),
					})}
					exact={money(requests.consumerCostCents, tag)}
					label={t("Consumer cost")}
					value={dollars.format(requests.consumerCostCents / 100)}
				/>
				<StatCard
					detail={t("{value} of attempts", {
						value: rate(attempts.errors, attempts.finished, tag),
					})}
					label={t("Deployment errors")}
					value={count.format(attempts.errors)}
				/>
				<StatCard
					detail={t("{value} median", {
						value: duration(requests.p50DurationMs),
					})}
					label={t("Request latency · p95")}
					value={duration(requests.p95DurationMs)}
				/>
				<StatCard
					detail={t("{count} cache hits", {
						count: count.format(requests.cacheHits),
					})}
					exact={reportedTokens(requests, false, tag)}
					label={t("Request tokens")}
					value={reportedTokens(requests, true, tag)}
				/>
			</section>
			{requests.requests === 0 ? (
				<EmptyState
					description={t(
						"Change the dates or clear filters. Metrics appear after the gateway records traffic.",
					)}
					icon={IconActivity}
					title={t("No activity in this period")}
				/>
			) : (
				<>
					<div className="grid gap-3 xl:grid-cols-2">
						<MetricsChart data={data} />
						<MetricsChart data={data} upstream />
					</div>
					<CacheUsage records={attempts.attempts} upstream usage={attempts} />
					<Breakdown data={data} />
					<Section
						description={t(
							"Select one to inspect it. Error rates use finished attempts.",
						)}
						title={t("By deployment")}
					>
						<DataTable
							caption={t("Deployment metrics")}
							columns={deployments}
							emptyMessage={
								data.deployments.length === 0 ? (
									<EmptyState
										description={t(
											"Requests may have been cached or rejected before routing.",
										)}
										framed={false}
										icon={IconRoute}
										title={t("No upstream attempts")}
									/>
								) : (
									<EmptyState
										description={t("Try another name, adapter or ID.")}
										framed={false}
										icon={IconSearchX}
										title={t("No deployments match")}
									/>
								)
							}
							pagination={{ pageSize: 10 }}
							rowKey={(row) => row.key ?? "none"}
							rows={[...data.deployments].sort(
								(a, b) => b.totalTokens - a.totalTokens,
							)}
							search={{
								getText: (row) =>
									`${row.label} ${row.adapter} ${provider(row.adapter) ?? ""} ${row.key}`,
								placeholder: t("Search deployments…"),
							}}
						/>
					</Section>
					<Section
						description={t(
							"Each request counts once, however many attempts it took.",
						)}
						title={t("By public model")}
					>
						<DataTable
							caption={t("Public model metrics")}
							columns={models}
							emptyMessage={
								data.models.length === 0 ? (
									<EmptyState
										description={t(
											"Requests in this period named no public model.",
										)}
										framed={false}
										icon={IconBoxes}
										title={t("No public models")}
									/>
								) : (
									<EmptyState
										description={t("Try another public model name.")}
										framed={false}
										icon={IconSearchX}
										title={t("No public models match")}
									/>
								)
							}
							pagination={{ pageSize: 10 }}
							rowKey={(row) => row.key ?? "none"}
							rows={data.models}
							search={{
								getText: (row) => row.key ?? "",
								placeholder: t("Search public models…"),
							}}
						/>
					</Section>
					<ActorUsage keyNames={keyNames} rows={actors} />
					<Section
						description={t(
							"Failed attempts, including failures recovered by retries or fallback.",
						)}
						title={t("Deployment failures")}
					>
						<DataTable
							caption={t("Deployment failure breakdown")}
							columns={failures}
							emptyMessage={
								<EmptyState
									description={t(
										"Every deployment attempt in this period finished without an error.",
									)}
									framed={false}
									icon={IconCircleCheck}
									title={t("No deployment errors")}
								/>
							}
							pagination={{ pageSize: 10 }}
							rowKey={(row) =>
								JSON.stringify([
									row.deploymentId,
									row.kind,
									row.phase,
									row.status,
								])
							}
							rows={[...data.failures].sort((a, b) => b.count - a.count)}
						/>
					</Section>
				</>
			)}
		</div>
	);
}
