import { RangeFilterSkeleton } from "#/shared/components/RangeFilter.tsx";
import { ActivitySkeleton, BreakdownSkeleton } from "./ChartSkeleton";
import { CacheUsageSkeleton } from "./OverviewSkeleton";
import { Section } from "#/shared/components/Section";
import { msg } from "#/shared/i18n/translate.ts";
import { useT } from "#i18n";

import {
	StatGridSkeleton,
	ButtonSkeleton,
	TableSkeleton,
	Skeleton,
} from "#/shared/components/Skeleton.tsx";

/** The tables `Metrics` renders, with the headings and headers it gives them. */
const TABLES = [
	{
		title: msg("By deployment"),
		description: msg(
			"Select one to inspect it. Error rates use finished attempts.",
		),
		headers: [
			msg("Deployment"),
			msg("Attempts"),
			msg("Tokens"),
			msg("Cache reuse"),
			msg("Error rate"),
			msg("Latency p95"),
		],
		toolbar: true,
	},
	{
		title: msg("By public model"),
		description: msg(
			"Each request counts once, however many attempts it took.",
		),
		headers: [
			msg("Public model"),
			msg("Requests"),
			msg("Tokens"),
			msg("Errors"),
			msg("Cost"),
			msg("Latency p95"),
		],
		toolbar: true,
	},
	{
		title: msg("By API key"),
		description: msg("Spend per API key or operator, playground included."),
		headers: [
			msg("Name"),
			msg("Requests"),
			msg("Tokens"),
			msg("Cache reuse"),
			msg("Cost"),
		],
		toolbar: true,
		action: true,
	},
	{
		title: msg("Deployment failures"),
		description: msg(
			"Failed attempts, including failures recovered by retries or fallback.",
		),
		headers: [msg("Deployment"), msg("Failure"), msg("Phase"), msg("Errors")],
		toolbar: false,
	},
];

export function MetricsSkeleton() {
	const t = useT();
	return (
		<div
			aria-busy="true"
			aria-label={t("Loading metrics")}
			className="flex flex-col gap-6"
			role="status"
		>
			<div className="flex flex-wrap items-center gap-2">
				<RangeFilterSkeleton period="today" />
				{["13rem", "13rem", "15rem"].map((width, index) => (
					<Skeleton
						className="h-9 rounded-lg"
						// biome-ignore lint/suspicious/noArrayIndexKey: fixed, positional placeholders.
						key={index}
						width={width}
					/>
				))}
			</div>
			<StatGridSkeleton
				className="grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3"
				count={6}
				icon={false}
				note={false}
			/>
			<div className="grid gap-3 xl:grid-cols-2">
				<ActivitySkeleton source="requests" />
				<ActivitySkeleton source="attempts" />
			</div>
			<CacheUsageSkeleton upstream />
			<BreakdownSkeleton />
			{TABLES.map(({ title, description, headers, toolbar, ...rest }) => (
				<Section
					action={"action" in rest ? <ButtonSkeleton label={6} /> : undefined}
					description={t(description)}
					key={title}
					title={t(title)}
				>
					<TableSkeleton
						headers={headers}
						pagination
						rows={5}
						toolbar={toolbar}
					/>
				</Section>
			))}
		</div>
	);
}
