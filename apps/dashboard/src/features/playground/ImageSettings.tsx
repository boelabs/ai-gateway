"use client";

import { type ImageSettings, withImageSetting, imageChoices } from "./images";
import { Select, SelectItem } from "#/components/ui/select";
import { NumberField } from "#/components/ui/number-field";
import { buttonStyles } from "#/components/ui/button";
import type { ImageOptions } from "./models";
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

/**
 * One optional control.
 *
 * "Default" is not a value the gateway is told about — it is the absence of one. Image models
 * disagree about which sizes, qualities and formats exist, and the catalog does not describe them
 * per model, so sending a parameter nobody chose is how an operator gets a rejection they did not
 * ask for.
 */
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

export function ImageSettingsDialog({
	open,
	onOpenChange,
	settings,
	onSettings,
	canEdit,
	options,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	settings: ImageSettings;
	onSettings: (settings: ImageSettings) => void;
	/** Whether this model can edit, which is what makes the size control conditional. */
	canEdit: boolean;
	/** What the selected model takes; only those values are offered. */
	options: ImageOptions | undefined;
}) {
	const t = useT();
	const choices = imageChoices(options, canEdit);
	function set<Key extends keyof ImageSettings>(
		key: Key,
		value: ImageSettings[Key],
	) {
		onSettings(withImageSetting(settings, key, value));
	}
	return (
		<DialogRoot onOpenChange={onOpenChange} open={open}>
			<DialogContent className="md:w-xl" layout="sectioned">
				<DialogHeader>
					<DialogTitle>{t("Image settings")}</DialogTitle>
					<DialogDescription>
						{t(
							"Anything left on Default is not sent, so the model applies its own.",
						)}
					</DialogDescription>
				</DialogHeader>
				<DialogBody>
					<div className="grid gap-4 sm:grid-cols-2">
						{choices.sizes.length ? (
							<Optional
								label={t("Size")}
								{...(canEdit
									? {
											description: t(
												"Generation only; an edit keeps the source size.",
											),
										}
									: {})}
								onChange={(value) => set("size", value)}
								value={settings.size}
								values={choices.sizes}
							/>
						) : null}
						{choices.aspectRatios.length ? (
							<Optional
								description={t(
									"Instead of a size: the gateway picks this model's size for it.",
								)}
								label={t("Aspect ratio")}
								onChange={(value) => set("aspectRatio", value)}
								value={settings.aspectRatio}
								values={choices.aspectRatios}
							/>
						) : null}
						{choices.resolutions.length ? (
							<Optional
								description={t(
									"Alone, a model that chooses the proportion keeps choosing it.",
								)}
								label={t("Resolution")}
								onChange={(value) => set("resolution", value)}
								value={settings.resolution}
								values={choices.resolutions}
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
						<Optional
							label={t("Background")}
							onChange={(value) => set("background", value)}
							value={settings.background}
							values={choices.backgrounds}
						/>
						{choices.formats.length ? (
							<Optional
								label={t("Output format")}
								onChange={(value) => set("outputFormat", value)}
								value={settings.outputFormat}
								values={choices.formats}
							/>
						) : null}
						{choices.styles.length ? (
							<Optional
								label={t("Style")}
								onChange={(value) => set("style", value)}
								value={settings.style}
								values={choices.styles}
							/>
						) : null}
						{choices.maxN > 1 ? (
							<NumberField.Root
								max={choices.maxN}
								min={1}
								onValueChange={(value) => set("n", value ?? undefined)}
								step={1}
								value={settings.n ?? null}
							>
								<NumberField.ScrubArea>
									<label
										className="text-sm font-medium"
										htmlFor="playground-image-n"
									>
										{t("Images per run")}
									</label>
								</NumberField.ScrubArea>
								<NumberField.Group>
									<NumberField.Decrement aria-label={t("Fewer images")} />
									<NumberField.Input
										id="playground-image-n"
										placeholder={t("Default")}
									/>
									<NumberField.Increment aria-label={t("More images")} />
								</NumberField.Group>
							</NumberField.Root>
						) : null}
						{choices.compression ? (
							<NumberField.Root
								max={100}
								min={0}
								onValueChange={(value) =>
									set("outputCompression", value ?? undefined)
								}
								step={1}
								value={settings.outputCompression ?? null}
							>
								<NumberField.ScrubArea>
									<label
										className="text-sm font-medium"
										htmlFor="playground-image-compression"
									>
										{t("Compression")}
									</label>
								</NumberField.ScrubArea>
								<NumberField.Group>
									<NumberField.Decrement aria-label={t("Less compression")} />
									<NumberField.Input
										id="playground-image-compression"
										placeholder={t("Default")}
									/>
									<NumberField.Increment aria-label={t("More compression")} />
								</NumberField.Group>
								<p className="text-xs text-fg-muted">
									{t("JPEG and WebP only, 0-100.")}
								</p>
							</NumberField.Root>
						) : null}
					</div>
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
