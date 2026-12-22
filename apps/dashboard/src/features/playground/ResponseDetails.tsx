import { InfoIcon as IconInfoCircle } from "@phosphor-icons/react/dist/ssr";
import { MESSAGE_ACTION, MESSAGE_ACTION_ICON } from "./MessageParts";
import { buttonStyles } from "#/components/ui/button";
import type { ResponseMetrics } from "./transport";
import { useT, useLocaleTag } from "#i18n";
import { cn } from "#/shared/lib/classes";

import {
	DialogDescription,
	DialogTrigger,
	DialogContent,
	DialogHeader,
	DialogFooter,
	DialogTitle,
	DialogClose,
	DialogRoot,
	DialogBody,
} from "#/components/ui/dialog";

export function ResponseDetails({
	metrics,
	disabled = false,
}: {
	metrics: ResponseMetrics;
	disabled?: boolean;
}) {
	const t = useT();
	return (
		<DialogRoot>
			{/* Styled as the buttons it sits with, not as a dialog trigger: same box, same hover. */}
			<DialogTrigger
				aria-label={t("Response details")}
				className={cn(
					buttonStyles({ variant: "ghost", size: "sm", mode: "icon" }),
					MESSAGE_ACTION,
				)}
				disabled={disabled}
				title={t("Response details")}
			>
				<IconInfoCircle aria-hidden className={MESSAGE_ACTION_ICON} />
			</DialogTrigger>
			<DialogContent className="md:w-xl" layout="sectioned">
				<DialogHeader>
					<DialogTitle>{t("Response details")}</DialogTitle>
					<DialogDescription>
						{t("Timing and token usage for this response.")}
					</DialogDescription>
				</DialogHeader>
				<DialogBody>
					<Metrics metrics={metrics} />
				</DialogBody>
				<DialogFooter>
					<DialogClose
						className={buttonStyles({ variant: "primary", size: "sm" })}
					>
						{t("Done")}
					</DialogClose>
				</DialogFooter>
			</DialogContent>
		</DialogRoot>
	);
}

function Metric({
	label,
	value,
	unit = "",
}: {
	label: string;
	value?: number;
	unit?: string;
}) {
	const t = useT();
	const tag = useLocaleTag();
	return (
		<div>
			<dt className="text-fg-muted">{label}</dt>
			<dd className="font-mono text-fg">
				{value === undefined
					? t("Unavailable")
					: `${value.toLocaleString(tag, { maximumFractionDigits: 2 })}${unit}`}
			</dd>
		</div>
	);
}

export function Metrics({ metrics }: { metrics: ResponseMetrics }) {
	const t = useT();
	return (
		<div className="flex flex-col gap-4">
			<dl className="grid grid-cols-2 gap-x-5 gap-y-2 text-sm sm:grid-cols-3">
				<Metric label="TTFT" unit=" ms" value={metrics.ttftMs} />
				<Metric
					label={t("First text")}
					unit=" ms"
					value={metrics.firstTextMs}
				/>
				<Metric
					label={t("Total duration")}
					unit=" ms"
					value={metrics.durationMs}
				/>
				<Metric
					label={t("Text streaming")}
					unit=" ms"
					value={metrics.textDurationMs}
				/>
				<Metric
					label={t("Text speed (est.)")}
					unit=" tok/s"
					value={metrics.outputTokensPerSecond}
				/>
				<Metric
					label={t("Request average")}
					unit=" tok/s"
					value={metrics.requestTokensPerSecond}
				/>
				<Metric label={t("Input tokens")} value={metrics.inputTokens} />
				<Metric label={t("Output tokens")} value={metrics.outputTokens} />
				<Metric label={t("Total tokens")} value={metrics.totalTokens} />
				<Metric label={t("Reasoning tokens")} value={metrics.reasoningTokens} />
				<Metric label={t("Cached input")} value={metrics.cachedInputTokens} />
			</dl>
			<p className="text-xs leading-5 text-fg-muted">
				{t(
					"Text speed excludes the initial wait, reported reasoning tokens and the final stream closure. It is estimated between the first and last text chunks; buffered delivery can distort it. Request average includes the entire request and all output tokens.",
				)}
			</p>
			{metrics.outputTokensPerSecond === undefined ? (
				<p className="text-xs text-fg-muted">
					{t(
						"Text speed needs multiple timed text chunks and sufficient token usage details.",
					)}
				</p>
			) : null}
			{metrics.finishReason ? (
				<p className="text-xs text-fg-muted">
					{t("Finish reason: {reason}", { reason: metrics.finishReason })}
				</p>
			) : null}
			{metrics.requestedServiceTier || metrics.servedServiceTier ? (
				<p className="text-xs text-fg-muted">
					{t("Service tier: {tier} requested", {
						tier: metrics.requestedServiceTier ?? "standard",
					})}
					{metrics.servedServiceTier
						? t(", {servedServiceTier} served", {
								servedServiceTier: metrics.servedServiceTier,
							})
						: t(", served tier not reported")}
				</p>
			) : null}
			{metrics.warnings?.map((warning) => (
				<p className="text-xs wrap-break-word text-warning" key={warning}>
					{warning}
				</p>
			))}{" "}
		</div>
	);
}
