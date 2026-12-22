"use client";

import { buildUsageSeries, getOverviewMetrics } from "./overview-data";
import { type StatusProps, Status } from "#/components/ui/status";
import { RequestOutcomes, Reliability } from "./RequestOutcomes";
import type { Readiness } from "#/shared/api/health.ts";
import { numberFormat } from "#/shared/i18n/format.ts";
import { aggregateCacheUsage } from "./cache-usage";
import type { UsageBucket } from "./overview-data";
import { ActivityChart } from "./ActivityChart";
import type { Summary, UsageRow } from "./api";
import { useT, useLocaleTag } from "#i18n";
import { CacheUsage } from "./CacheUsage";
import { actorName } from "./actors.ts";
import { StatCard } from "./StatCard";

import {
	CurrencyDollarIcon as IconCurrencyDollar,
	HardDrivesIcon as IconServer,
	PulseIcon as IconActivity,
	StackIcon as IconStack2,
	ClockIcon as IconClock,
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

function duration(ms: number | null): string {
	if (ms === null) {
		return "—";
	}
	return ms < 1000 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(2)} s`;
}

/**
 * Green when the rate is healthy, amber when it needs a look, red only when most requests fail:
 * a red tile at 87% cries wolf, and an operator learns to stop reading the colour.
 */
function successTone(rate: number | null): StatusProps["tone"] {
	if (rate === null) {
		return "neutral";
	}
	if (rate >= 0.95) {
		return "success";
	}
	return rate >= 0.5 ? "warning" : "danger";
}

/**
 * Postgres, Redis, the extension runtime and operation persistence, as the gateway itself reports
 * them. Usage numbers are drawn from the same database this row says is reachable — so when it is
 * not, the tables below are stale rather than empty, and an operator has to be told which.
 */
export function SystemStatus({ ready }: { ready: Readiness | null }) {
	const t = useT();
	if (!ready) {
		return (
			<Status tone="warning">
				<IconServer aria-hidden className="size-3.5" />
				{t("health unreachable")}
			</Status>
		);
	}
	const healthy = ready.status === "ok";
	const failing = [
		ready.dependencies.database ? null : t("database"),
		ready.dependencies.cache ? null : t("cache"),
		ready.observability && !ready.observability.healthy ? t("logging") : null,
		ready.extensions && !ready.extensions.healthy ? t("extensions") : null,
	].filter(Boolean);
	return (
		<Status tone={healthy ? "success" : "danger"}>
			<IconServer aria-hidden className="size-3.5" />
			{healthy
				? t("all systems ready")
				: t("degraded: {failing}", { failing: failing.join(", ") })}
		</Status>
	);
}

export interface OverviewProps {
	health: Summary;
	byModel: UsageRow[];
	byActor: UsageRow[];
	/** API key names for the per-key breakdown; ids show where a name is missing. */
	keyNames?: Readonly<Record<string, string>>;
	/** Grouped by hour or by day, matching `bucket` — the range decides which. */
	byInterval: UsageRow[];
	start: string;
	end: string;
	bucket: UsageBucket;
}

/**
 * The body of the overview, and nothing else.
 *
 * The page header, the system-status badge, the refresh controls and the "Summary" heading with the
 * range control are rendered by the page around this component rather than inside it: they need
 * either no data or a different request, so keeping them out is what lets the page paint its chrome
 * before any of these numbers exist.
 */
export function Overview({
	health,
	byModel,
	byActor,
	byInterval,
	keyNames = {},
	start,
	end,
	bucket,
}: OverviewProps) {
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
	const metrics = getOverviewMetrics(health, byModel);
	const series = buildUsageSeries(byInterval, start, end, bucket);
	const modelCount = byModel.filter(
		(row) => row.key !== null && row.requests > 0,
	).length;

	return (
		<div className="flex flex-col gap-6">
			<section
				aria-label={t("Usage summary")}
				className="grid grid-cols-2 gap-3 lg:grid-cols-4"
			>
				<StatCard
					detail={
						modelCount === 1
							? t("Across 1 public model")
							: t("Across {count} public models", { count: modelCount })
					}
					exact={count.format(metrics.requests)}
					icon={IconActivity}
					label={t("Requests")}
					note={{
						text:
							metrics.successRate === null
								? t("no outcomes")
								: t("{percent} success", {
										percent: percent.format(metrics.successRate),
									}),
						tone: successTone(metrics.successRate),
					}}
					value={compact.format(metrics.requests)}
				/>
				<StatCard
					detail={t("{compact} input", {
						compact: compact.format(metrics.promptTokens),
					})}
					exact={count.format(metrics.totalTokens)}
					icon={IconStack2}
					label={t("Total tokens")}
					note={{
						text: t("{compact} output", {
							compact: compact.format(metrics.completionTokens),
						}),
						exact: t("{count} output tokens", {
							count: count.format(metrics.completionTokens),
						}),
					}}
					value={compact.format(metrics.totalTokens)}
				/>
				<StatCard
					detail={t("{value} upstream cost", {
						value: cost(metrics.upstreamCostCents, tag),
					})}
					icon={IconCurrencyDollar}
					label={t("Consumer cost")}
					note={{
						text:
							metrics.requests > 0
								? t("{cost}/req", {
										cost: cost(
											metrics.consumerCostCents / metrics.requests,
											tag,
										),
									})
								: t("no requests"),
					}}
					value={cost(metrics.consumerCostCents, tag)}
				/>
				<StatCard
					detail={t("Time to first output")}
					icon={IconClock}
					label={t("First output · p95")}
					note={{
						text: t("{count} retried", {
							count: count.format(metrics.retried),
						}),
					}}
					value={duration(metrics.p95FirstOutputMs)}
				/>
			</section>

			<div className="grid gap-3 xl:grid-cols-[minmax(0,2fr)_minmax(0,1fr)]">
				<ActivityChart bucket={bucket} rows={series} updatedAt={end} />
				<div className="grid min-w-0 content-start gap-3">
					<RequestOutcomes metrics={metrics} />
					<Reliability metrics={metrics} />
				</div>
			</div>
			<CacheUsage
				breakdowns={[
					{ id: "model", label: t("By model"), rows: byModel },
					{
						id: "actor",
						label: t("By key"),
						rows: byActor,
						name: (key) => actorName(key, keyNames, t),
					},
				]}
				records={metrics.requests}
				usage={aggregateCacheUsage(byModel)}
			/>
		</div>
	);
}
