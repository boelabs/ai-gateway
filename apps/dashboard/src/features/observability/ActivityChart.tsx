"use client";

import { dateFormat, numberFormat } from "#/shared/i18n/format.ts";
import type { UsageBucket, UsagePoint } from "./overview-data";
import { ToggleGroup } from "#/components/ui/toggle-group";
import { TimeSeriesChart } from "#/components/ui/chart";
import { Panel } from "#/shared/components/Panel";
import { msg } from "#/shared/i18n/translate.ts";
import { Toggle } from "#/components/ui/toggle";
import { FILL_PANEL } from "./ChartSkeleton";
import { useT, useLocaleTag } from "#i18n";
import { useState } from "react";

const metrics = {
	requests: { label: msg("Requests") },
	totalTokens: { label: msg("Tokens") },
	consumerCostCents: { label: msg("Cost") },
} as const;

type Metric = keyof typeof metrics;

function formatValue(
	value: number,
	metric: Metric,
	tag: string,
	short = false,
) {
	const compact = numberFormat(tag, {
		notation: "compact",
		maximumFractionDigits: 1,
	});
	if (metric === "consumerCostCents") {
		return numberFormat(tag, {
			style: "currency",
			currency: "USD",
			maximumFractionDigits: 4,
			notation: short && value >= 100_000 ? "compact" : "standard",
		}).format(value / 100);
	}
	return (short ? compact : numberFormat(tag)).format(value);
}

const CLOCK = {
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
	timeZone: "UTC",
} as const;

function intervalLabel(row: UsagePoint, bucket: UsageBucket, tag: string) {
	const date = dateFormat(tag, {
		month: "short",
		day: "numeric",
		timeZone: "UTC",
	});
	const hour = dateFormat(tag, CLOCK);
	const startDay = date.format(row.intervalStart);
	if (bucket === "day") {
		return `${startDay} UTC`;
	}
	const endDay = date.format(row.intervalEnd);
	return `${startDay}, ${hour.format(row.intervalStart)}–${startDay === endDay ? "" : `${endDay}, `}${hour.format(row.intervalEnd)} UTC`;
}

export function ActivityChart({
	rows,
	bucket = "hour",
	updatedAt,
}: {
	rows: UsagePoint[];
	bucket?: UsageBucket;
	/** When these numbers were read: the end of the window, which a refresh moves. */
	updatedAt: string;
}) {
	const t = useT();
	const tag = useLocaleTag();
	const [metric, setMetric] = useState<Metric>("totalTokens");
	const series =
		metric === "totalTokens"
			? [
					{
						key: "promptTokens",
						label: t("Input"),
						color: "var(--chart-input)",
					},
					{
						key: "completionTokens",
						label: t("Output"),
						color: "var(--chart-output)",
					},
				]
			: [
					{
						key: metric,
						label: t(metrics[metric].label),
						color: metric === "requests" ? "var(--chart-1)" : "var(--chart-3)",
					},
				];
	const total = rows.reduce((sum, row) => sum + row[metric], 0);
	return (
		<Panel
			action={
				<div className="flex flex-wrap items-center justify-end gap-2">
					<ToggleGroup
						aria-label={t("Activity metric")}
						onValueChange={(values) => {
							if (values[0]) {
								setMetric(values[0]);
							}
						}}
						value={[metric]}
					>
						{(Object.keys(metrics) as Metric[]).map((key) => (
							<Toggle key={key} size="xs" value={key} variant="ghost">
								{t(metrics[key].label)}
							</Toggle>
						))}
					</ToggleGroup>
				</div>
			}
			className={FILL_PANEL}
			description={
				<>
					{bucket === "day" ? t("Daily usage · UTC") : t("Hourly usage · UTC")}
					{" · "}
					<span role="status">
						{t("updated {time}", {
							time: dateFormat(tag, CLOCK).format(new Date(updatedAt)),
						})}
					</span>
				</>
			}
			title={<h2>{t("Activity")}</h2>}
		>
			<p className="mb-6 text-2xl font-semibold tabular-nums">
				{formatValue(total, metric, tag, true)}{" "}
				<span className="text-xs font-normal text-fg-muted">
					{t("{label} in this period", {
						label: t(metrics[metric].label).toLocaleLowerCase(tag),
					})}
				</span>
			</p>
			<TimeSeriesChart
				bucket={bucket}
				formatTick={(value) => formatValue(value, metric, tag, true)}
				formatValue={(value) => formatValue(value, metric, tag)}
				intervalLabel={(timestamp) => {
					const row = rows.find((point) => point.timestamp === timestamp);
					return row ? intervalLabel(row, bucket, tag) : "";
				}}
				kind="bar"
				label={t("{label} over time", { label: t(metrics[metric].label) })}
				rows={rows.map((row) => ({
					timestamp: row.timestamp,
					promptTokens: row.promptTokens,
					completionTokens: row.completionTokens,
					requests: row.requests,
					consumerCostCents: row.consumerCostCents,
				}))}
				series={series}
				stacked={metric === "totalTokens"}
			/>
		</Panel>
	);
}
