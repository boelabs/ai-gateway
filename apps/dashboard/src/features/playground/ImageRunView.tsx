"use client";

import type { Translate } from "#/shared/i18n/translate.ts";
import { ResponseLoader } from "./ResponseLoader";
import { ErrorNote } from "#/components/ui/page";
import { Button } from "#/components/ui/button";
import { Status } from "#/components/ui/status";
import { useLocaleTag, useT } from "#i18n";
import type { ImageRun } from "./images";

import {
	ArrowCounterClockwiseIcon as IconRotate2,
	DownloadSimpleIcon as IconDownload,
} from "@phosphor-icons/react/dist/ssr";

import {
	MESSAGE_ACTION_ICON,
	MESSAGE_ACTION,
	UserBubble,
} from "./MessageParts";

/** The settings a run was made with, so two runs in the same transcript can be told apart. */
function summary(run: ImageRun, t: Translate): string {
	const { size, quality, n, background, outputFormat, outputCompression } =
		run.settings;
	return [
		run.sources.length
			? t("edit of {count}", { count: run.sources.length })
			: undefined,
		size,
		quality,
		n !== undefined && n > 1 ? t("{count} images", { count: n }) : undefined,
		background,
		outputFormat,
		outputCompression === undefined ? undefined : `${outputCompression}%`,
	]
		.filter(Boolean)
		.join(" · ");
}

function duration(ms: number): string {
	return ms >= 1000 ? `${(ms / 1000).toFixed(1)}s` : `${Math.round(ms)}ms`;
}

/**
 * One run: what was asked, what came back, and enough of how it was asked to compare it with the
 * run above. The prompt is rendered as the operator's own message, the way the chat does, because
 * this is the same conversation shape with pictures for answers.
 */
export function ImageRunView({
	run,
	onRetry,
}: {
	run: ImageRun;
	onRetry: () => void;
}) {
	const t = useT();
	const tag = useLocaleTag();
	const detail = summary(run, t);
	return (
		<section
			aria-label={t("Image run")}
			className="flex w-full flex-col gap-4 px-4 last:min-h-[calc(var(--transcript-height,0px)-3.5rem)]"
		>
			<article
				aria-label={t("You message")}
				className="group/message ml-auto flex w-full max-w-[90%] flex-col items-end gap-1"
			>
				{run.sources.length ? (
					<div className="flex flex-wrap justify-end gap-2">
						{run.sources.map((source) => (
							// biome-ignore lint/performance/noImgElement: a data: URL, which next/image cannot optimise
							<img
								alt={t("Source")}
								className="size-20 rounded-xl border border-border/60 object-cover"
								key={source}
								src={source}
							/>
						))}
					</div>
				) : null}
				<UserBubble hasAttachments={run.sources.length > 0} text={run.prompt} />
			</article>
			<article
				aria-label={t("Assistant message")}
				className="flex w-full min-w-0 flex-col gap-2"
			>
				{run.state === "running" ? (
					<ResponseLoader
						words={[
							t("Generating the image"),
							t("Composing the scene"),
							t("Adding the details"),
						]}
					/>
				) : null}
				{run.state === "stopped" ? (
					<div className="text-xs text-fg-muted">
						<Status tone="muted">{t("Stopped")}</Status>
					</div>
				) : null}
				{run.images.length ? (
					<div
						className={`grid gap-3 ${run.images.length > 1 ? "sm:grid-cols-2" : ""}`}
					>
						{run.images.map((image, index) => (
							<figure
								className="group/image relative overflow-hidden rounded-2xl border border-border/60 bg-surface-2"
								key={image.url.slice(-32)}
							>
								{/* biome-ignore lint/performance/noImgElement: a data: URL, which next/image cannot optimise */}
								<img
									alt={`${run.prompt} (${index + 1})`}
									className="block w-full object-contain"
									src={image.url}
								/>
								<a
									aria-label={t("Download image {index}", { index: index + 1 })}
									className="absolute top-2 right-2 inline-flex size-9 items-center justify-center rounded-xl bg-surface/80 text-fg opacity-0 backdrop-blur transition-opacity group-hover/image:opacity-100 focus-visible:opacity-100"
									download={`image-${index + 1}.${image.mediaType.split("/")[1] ?? "png"}`}
									href={image.url}
									title={t("Download")}
								>
									<IconDownload aria-hidden className="size-4.5" />
								</a>
							</figure>
						))}
					</div>
				) : null}
				{run.revisedPrompt ? (
					<p className="text-sm text-fg-muted">
						<span className="font-medium text-fg">{t("Revised prompt:")} </span>
						{run.revisedPrompt}
					</p>
				) : null}
				{run.error ? (
					<ErrorNote width="fit-content">{run.error}</ErrorNote>
				) : null}
				<div className="mt-1 -ml-2 flex h-10 shrink-0 items-center gap-0.5 lg:h-8">
					<Button
						aria-label={t("Generate again")}
						className={MESSAGE_ACTION}
						disabled={run.state === "running"}
						mode="icon"
						onClick={onRetry}
						size="sm"
						title={t("Generate again")}
						type="button"
						variant="ghost"
					>
						<IconRotate2 aria-hidden className={MESSAGE_ACTION_ICON} />
					</Button>
					<p className="px-2 text-xs text-fg-muted">
						{[
							run.model,
							detail,
							run.durationMs === undefined
								? undefined
								: duration(run.durationMs),
							run.usage?.totalTokens === undefined
								? undefined
								: t("{totalTokens} tokens", {
										totalTokens: run.usage.totalTokens.toLocaleString(tag),
									}),
						]
							.filter(Boolean)
							.join(" · ")}
					</p>
				</div>
			</article>
		</section>
	);
}
