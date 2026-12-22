"use client";

import { type VideoSettings, type VideoTask, videoChoices } from "./videos";
import { Select, SelectItem } from "#/components/ui/select";
import { ToggleGroup } from "#/components/ui/toggle-group";
import { NumberField } from "#/components/ui/number-field";
import { buttonStyles } from "#/components/ui/button";
import { Toggle } from "#/components/ui/toggle";
import { Input } from "#/components/ui/input";
import type { VideoOptions } from "./models";
import { useState } from "react";
import { useT } from "#i18n";

import {
	DialogDescription,
	DialogContent,
	DialogFooter,
	DialogHeader,
	DialogClose,
	DialogTitle,
	DialogBody,
	DialogRoot,
} from "#/components/ui/dialog";

const DEFAULT = "default";

/** The select's value for a tri-state toggle whose third state is "leave it to the model". */
function audioChoice(generateAudio: boolean | undefined): string {
	if (generateAudio === undefined) {
		return DEFAULT;
	}
	return generateAudio ? "on" : "off";
}

/**
 * How the dimensions are being said. The gateway takes `size` or `aspect_ratio`/`resolution` and
 * refuses both at once, so the choice is made here, once — the invalid combination cannot be
 * expressed rather than being validated after the fact.
 */
type Dimensions = "default" | "ratio" | "size";

export function dimensionsOf(settings: VideoSettings): Dimensions {
	if (settings.size !== undefined) {
		return "size";
	}
	if (settings.aspectRatio !== undefined || settings.resolution !== undefined) {
		return "ratio";
	}
	return "default";
}

/** One optional control. "Default" is the absence of a value, not a value. */
function Optional({
	label,
	description,
	value,
	values,
	onChange,
}: {
	label: string;
	description?: string;
	value: string | undefined;
	values: readonly string[];
	onChange: (value: string | undefined) => void;
}) {
	const t = useT();
	return (
		<Select
			label={label}
			{...(description ? { description } : {})}
			onValueChange={(next) =>
				onChange(next === DEFAULT || next === null ? undefined : next)
			}
			value={value ?? DEFAULT}
		>
			<SelectItem value={DEFAULT}>{t("Default")}</SelectItem>
			{values.map((entry) => (
				<SelectItem key={entry} value={entry}>
					{entry}
				</SelectItem>
			))}
		</Select>
	);
}

export function VideoSettingsDialog({
	open,
	onOpenChange,
	settings,
	onSettings,
	options,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	settings: VideoSettings;
	onSettings: (settings: VideoSettings) => void;
	/** What the selected model takes; only those values are offered. */
	options: VideoOptions | undefined;
}) {
	const t = useT();
	const choices = videoChoices(options, settings);
	/**
	 * Which form is on screen is the operator's choice, not a reading of the settings: picking
	 * "Proportion" has to show the two selects before either of them has a value. The settings still
	 * win when they change from outside — a reset empties them, and the panel follows.
	 */
	const chosen = dimensionsOf(settings);
	const [dimensions, setDimensions] = useState<Dimensions>(chosen);
	const [tracked, setTracked] = useState<Dimensions>(chosen);
	if (tracked !== chosen) {
		setTracked(chosen);
		setDimensions(chosen);
	}

	function set<Key extends keyof VideoSettings>(
		key: Key,
		value: VideoSettings[Key],
	) {
		const next = { ...settings };
		if (value === undefined || value === "") {
			delete next[key];
		} else {
			next[key] = value;
		}
		onSettings(next);
	}

	/** Switching how dimensions are said drops the other form, which is what keeps the two apart. */
	function chooseDimensions(next: Dimensions) {
		setDimensions(next);
		const cleared = { ...settings };
		delete cleared.size;
		delete cleared.aspectRatio;
		delete cleared.resolution;
		onSettings(cleared);
	}

	return (
		<DialogRoot onOpenChange={onOpenChange} open={open}>
			<DialogContent className="md:w-xl" layout="sectioned">
				<DialogHeader>
					<DialogTitle>{t("Video settings")}</DialogTitle>
					<DialogDescription>
						{t(
							"Anything left on Default is not sent, so the model applies its own.",
						)}
					</DialogDescription>
				</DialogHeader>
				<DialogBody>
					<div className="grid gap-4 sm:grid-cols-2">
						{choices.tasks.length ? (
							<Optional
								description={t(
									"What kind of generation this is. Left out, the model decides from the attachments.",
								)}
								label={t("Task")}
								onChange={(value) =>
									set("task", value as VideoTask | undefined)
								}
								value={settings.task}
								values={choices.tasks}
							/>
						) : null}
						{choices.qualities.length ? (
							<Optional
								label={t("Quality")}
								onChange={(value) => set("quality", value)}
								value={settings.quality}
								values={choices.qualities}
							/>
						) : null}
						{choices.durations?.length ? (
							<Optional
								description={t("Seconds.")}
								label={t("Duration")}
								onChange={(value) =>
									set(
										"seconds",
										value === undefined ? undefined : Number(value),
									)
								}
								value={
									settings.seconds === undefined
										? undefined
										: String(settings.seconds)
								}
								values={choices.durations.map(String)}
							/>
						) : null}
						{choices.durations ? null : (
							<NumberField.Root
								max={300}
								min={1}
								onValueChange={(value) => set("seconds", value ?? undefined)}
								step={1}
								value={settings.seconds ?? null}
							>
								<NumberField.ScrubArea>
									<label
										className="text-sm font-medium"
										htmlFor="playground-video-seconds"
									>
										{t("Duration")}
									</label>
								</NumberField.ScrubArea>
								<NumberField.Group>
									<NumberField.Decrement aria-label={t("Shorter video")} />
									<NumberField.Input
										id="playground-video-seconds"
										placeholder={t("Default")}
									/>
									<NumberField.Increment aria-label={t("Longer video")} />
								</NumberField.Group>
								<p className="text-xs text-fg-muted">
									{t("Seconds. Most models accept only a few fixed lengths.")}
								</p>
							</NumberField.Root>
						)}
						{choices.seed ? (
							<NumberField.Root
								max={2_147_483_647}
								min={0}
								onValueChange={(value) => set("seed", value ?? undefined)}
								step={1}
								value={settings.seed ?? null}
							>
								<NumberField.ScrubArea>
									<label
										className="text-sm font-medium"
										htmlFor="playground-video-seed"
									>
										{t("Seed")}
									</label>
								</NumberField.ScrubArea>
								<NumberField.Group>
									<NumberField.Decrement aria-label={t("Lower seed")} />
									<NumberField.Input
										id="playground-video-seed"
										placeholder={t("Default")}
									/>
									<NumberField.Increment aria-label={t("Higher seed")} />
								</NumberField.Group>
								<p className="text-xs text-fg-muted">
									{t(
										"The same seed and prompt should give the same video again.",
									)}
								</p>
							</NumberField.Root>
						) : null}
						{choices.generateAudio ? (
							<Select
								description={t("Whether the model should score the video.")}
								label={t("Audio")}
								onValueChange={(value) =>
									set(
										"generateAudio",
										value === DEFAULT || value === null
											? undefined
											: value === "on",
									)
								}
								value={audioChoice(settings.generateAudio)}
							>
								<SelectItem value={DEFAULT}>{t("Default")}</SelectItem>
								<SelectItem value="on">{t("Generate audio")}</SelectItem>
								<SelectItem value="off">{t("Silent")}</SelectItem>
							</Select>
						) : null}
					</div>
					{choices.dimensions ? (
						<fieldset className="flex flex-col gap-3">
							<legend className="text-sm font-medium">{t("Dimensions")}</legend>
							<p className="-mt-1 text-xs text-fg-muted">
								{t(
									"A proportion or exact pixels — the two are the same setting said two ways, and a model takes one of them.",
								)}
							</p>
							<ToggleGroup
								aria-label={t("How to give the dimensions")}
								onValueChange={(value) => {
									const [next] = value;
									if (next) {
										chooseDimensions(next as Dimensions);
									}
								}}
								value={[dimensions]}
							>
								<Toggle size="xs" value="default" variant="ghost">
									{t("Default")}
								</Toggle>
								{choices.proportions ? (
									<Toggle size="xs" value="ratio" variant="ghost">
										{t("Proportion")}
									</Toggle>
								) : null}
								<Toggle size="xs" value="size" variant="ghost">
									{t("Exact size")}
								</Toggle>
							</ToggleGroup>
							{dimensions === "ratio" ? (
								<div className="grid gap-4 sm:grid-cols-2">
									<Optional
										label={t("Aspect ratio")}
										onChange={(value) => set("aspectRatio", value)}
										value={settings.aspectRatio}
										values={choices.aspectRatios}
									/>
									<Optional
										label={t("Resolution")}
										onChange={(value) => set("resolution", value)}
										value={settings.resolution}
										values={choices.resolutions}
									/>
								</div>
							) : null}
							{dimensions === "size" && choices.sizes ? (
								<Optional
									description={t("Width by height in pixels.")}
									label={t("Size")}
									onChange={(value) => set("size", value)}
									value={settings.size}
									values={choices.sizes}
								/>
							) : null}
							{dimensions === "size" && !choices.sizes ? (
								<Input
									description={t(
										"Width by height in pixels, such as 1280x720.",
									)}
									label={t("Size")}
									onChange={(event) => set("size", event.target.value.trim())}
									placeholder="1280x720"
									value={settings.size ?? ""}
								/>
							) : null}
						</fieldset>
					) : null}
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
