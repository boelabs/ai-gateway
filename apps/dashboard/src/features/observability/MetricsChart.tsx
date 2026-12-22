"use client";

import { ToggleGroup } from "#/components/ui/toggle-group";
import { metricSeries, duration } from "./metrics-data";
import { dateFormat } from "#/shared/i18n/format.ts";
import { Panel } from "#/shared/components/Panel";
import { msg } from "#/shared/i18n/translate.ts";
import { Toggle } from "#/components/ui/toggle";
import { FILL_PANEL } from "./ChartSkeleton";
import type { DetailedMetrics } from "./api";
import { useT, useLocaleTag } from "#i18n";
import { useState } from "react";

import {
	type ChartSeries,
	TimeSeriesChart,
	type ChartPoint,
} from "#/components/ui/chart";

const views = {
	requests: {
		label: msg("Traffic"),
		kind: "area",
		series: [
			{ key: "requests", label: msg("Requests"), color: "var(--chart-1)" },
		],
	},
	latency: {
		label: msg("Latency"),
		kind: "line",
		series: [
			{ key: "p50DurationMs", label: msg("Median"), color: "var(--chart-2)" },
			{ key: "p95DurationMs", label: msg("p95"), color: "var(--chart-4)" },
		],
	},
	errors: {
		label: msg("Errors"),
		kind: "bar",
		series: [{ key: "errors", label: msg("Errors"), color: "var(--danger)" }],
	},
	tokens: {
		label: msg("Tokens"),
		kind: "bar",
		series: [
			{ key: "promptTokens", label: msg("Input"), color: "var(--chart-input)" },
			{
				key: "completionTokens",
				label: msg("Output"),
				color: "var(--chart-output)",
			},
		],
	},
	cache: {
		label: msg("Cache"),
		kind: "bar",
		series: [
			{
				key: "cacheReadTokens",
				label: msg("Cached"),
				color: "var(--chart-input-cached)",
			},
			{
				key: "uncachedInputTokens",
				label: msg("Uncached"),
				color: "var(--chart-input)",
			},
			{
				key: "cacheUnreportedInputTokens",
				label: msg("Unclassified"),
				color: "var(--chart-input-unclassified)",
			},
		],
	},
	writes: {
		label: msg("Writes"),
		kind: "bar",
		series: [
			{
				key: "cacheWriteTokens",
				label: msg("Cache writes"),
				color: "var(--chart-4)",
			},
		],
	},
} satisfies Record<
	string,
	{ label: string; kind: "area" | "line" | "bar"; series: ChartSeries[] }
>;
type View = keyof typeof views;

export function MetricsChart({
	data,
	upstream = false,
}: {
	data: DetailedMetrics;
	upstream?: boolean;
}) {
	const t = useT();
	const tag = useLocaleTag();
	const options: View[] = upstream
		? ["tokens", "cache", "writes", "errors"]
		: ["requests", "latency", "errors"];
	const [view, setView] = useState<View>(options[0]);
	const config = views[view];
	const source = upstream ? "attemptSeries" : "series";
	const points = new Map<number, ChartPoint>();
	for (const item of config.series) {
		for (const point of metricSeries(data, source, item.key)) {
			const row = points.get(point.timestamp) ?? { timestamp: point.timestamp };
			row[item.key] = point.value;
			points.set(point.timestamp, row);
		}
	}
	const date = dateFormat(tag, {
		month: "short",
		day: "numeric",
		hour: "2-digit",
		minute: "2-digit",
		hourCycle: "h23",
		timeZone: "UTC",
	});
	return (
		<Panel
			action={
				<ToggleGroup
					aria-label={
						upstream ? t("Deployment chart metric") : t("Request chart metric")
					}
					className="flex-wrap"
					onValueChange={(values) => {
						if (values[0]) {
							setView(values[0]);
						}
					}}
					value={[view]}
				>
					{options.map((option) => (
						<Toggle key={option} size="xs" value={option} variant="ghost">
							{t(views[option].label)}
						</Toggle>
					))}
				</ToggleGroup>
			}
			className={FILL_PANEL}
			description={`${data.bucket === "hour" ? t("Hourly · UTC") : t("Daily · UTC")}${upstream ? ` · ${t("includes retries")}` : ""}`}
			title={
				<h2>{upstream ? t("Deployment activity") : t("Request activity")}</h2>
			}
		>
			<TimeSeriesChart
				bucket={data.bucket}
				formatTick={view === "latency" ? duration : undefined}
				formatValue={view === "latency" ? duration : undefined}
				intervalLabel={(timestamp) => {
					const end = Math.min(
						timestamp + (data.bucket === "day" ? 86_400_000 : 3_600_000),
						Date.parse(data.end),
					);
					return t("{date} – {date2} UTC", {
						date: date.format(timestamp),
						date2: date.format(end),
					});
				}}
				key={view}
				kind={config.kind}
				label={
					upstream
						? t("{label} by deployment attempt", { label: t(config.label) })
						: t("{label} by request", { label: t(config.label) })
				}
				rows={[...points.values()]}
				series={config.series.map((item) => ({
					...item,
					label: t(item.label),
				}))}
				// Input + output, and the parts of the input, are disjoint: one column per interval.
				stacked={view === "tokens" || view === "cache"}
			/>
		</Panel>
	);
}
