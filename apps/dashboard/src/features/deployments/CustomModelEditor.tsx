"use client";

import { Select, SelectItem } from "#/components/ui/select";
import type { Message } from "#/shared/i18n/translate.ts";
import { labelStyles } from "#/components/ui/appearance";
import { Textarea } from "#/components/ui/textarea";
import type { Icon } from "@phosphor-icons/react";
import { msg } from "#/shared/i18n/translate.ts";
import type { AdapterOperation } from "./common";
import { type ReactNode, useId, useState } from "react";
import { Switch } from "#/components/ui/switch";
import { Field } from "#/components/ui/field";
import { cn } from "#/shared/lib/classes";
import { Toggle } from "#/components/ui/toggle";
import { Input } from "#/components/ui/input";
import { useT } from "#i18n";

import {
	SortAscendingIcon as IconRerank,
	PaintBrushIcon as IconImageEdit,
	SpeakerHighIcon as IconSpeech,
	MicrophoneIcon as IconAudio,
	FilmStripIcon as IconVideo,
	ScalesIcon as IconDecision,
	GraphIcon as IconEmbedding,
	WaveformIcon as IconLive,
	ChatTextIcon as IconText,
	CubeIcon as IconDefault,
	ImageIcon as IconImage,
} from "@phosphor-icons/react/dist/ssr";

import {
	updateTransportOverride,
	clearProfileTransport,
	type TransportOption,
	transportOptionsFor,
	effectiveTransport,
	operationTemplate,
	type CustomEntry,
	stringListValue,
	operationLabel,
	updateProfile,
	objectValue,
} from "./custom-model";

const OPERATION_ICONS: Record<string, Icon> = {
	"text.generate": IconText,
	"image.generate": IconImage,
	"image.edit": IconImageEdit,
	"video.generate": IconVideo,
	"audio.transcribe": IconAudio,
	"audio.speech": IconSpeech,
	"audio.transcribe.realtime": IconLive,
	"audio.converse.realtime": IconLive,
	"audio.translate.realtime": IconLive,
	"audio.live": IconLive,
	"embedding.create": IconEmbedding,
	rerank: IconRerank,
	"decision.create": IconDecision,
};

interface ChipOption {
	value: string;
	label: string;
}

const REASONING_LEVEL_OPTIONS: readonly ChipOption[] = [
	{ value: "none", label: msg("None") },
	{ value: "minimal", label: msg("Minimal") },
	{ value: "low", label: msg("Low") },
	{ value: "medium", label: msg("Medium") },
	{ value: "high", label: msg("High") },
	{ value: "xhigh", label: msg("XHigh") },
	{ value: "max", label: msg("Max") },
];

const IMAGE_FORMAT_OPTIONS: readonly ChipOption[] = [
	{ value: "png", label: "PNG" },
	{ value: "jpeg", label: "JPEG" },
	{ value: "webp", label: "WebP" },
];

const TRANSCRIPTION_FORMAT_OPTIONS: readonly ChipOption[] = [
	{ value: "json", label: "JSON" },
	{ value: "text", label: msg("Text") },
	{ value: "srt", label: "SRT" },
	{ value: "verbose_json", label: msg("Verbose JSON") },
	{ value: "vtt", label: "VTT" },
	{ value: "diarized_json", label: msg("Diarized JSON") },
];

const SPEECH_FORMAT_OPTIONS: readonly ChipOption[] = [
	{ value: "mp3", label: "MP3" },
	{ value: "opus", label: "Opus" },
	{ value: "aac", label: "AAC" },
	{ value: "flac", label: "FLAC" },
	{ value: "wav", label: "WAV" },
	{ value: "pcm", label: "PCM" },
];

const DECISION_KIND_OPTIONS: readonly ChipOption[] = [
	{ value: "binary", label: msg("Binary") },
	{ value: "choice", label: msg("Choice") },
	{ value: "score", label: msg("Score") },
	{ value: "box", label: msg("Box") },
];

const DECISION_MODALITY_OPTIONS: readonly ChipOption[] = [
	{ value: "text", label: msg("Text") },
	{ value: "image", label: msg("Image") },
	{ value: "audio", label: msg("Audio") },
	{ value: "video", label: msg("Video") },
	{ value: "document", label: msg("Document") },
];

const TEXT_CAPABILITIES = [
	["tools", msg("Tool calling")],
	["strictTools", msg("Strict tool schemas")],
	["vision", msg("Image input (vision)")],
	["structuredOutputs", msg("Structured outputs")],
] as const;

/** What the reasoning select shows, and what each choice starts with. */
const GUIDED_REASONING = ["none", "openai_effort", "fixed"];

/**
 * What a model outside the catalog can do. The operations on the left, each with its switch; on the
 * right, the settings of the one picked, a row each with its control on the same edge. It sits in a
 * flush `Panel`. The whole entry stays editable as JSON for what the guided fields do not cover.
 */
export function CustomModelEditor({
	value,
	onChange,
	technical,
	technicalError = null,
	onTechnicalChange,
	operations,
	transports,
	onTransportsChange,
	picked,
	onPick,
}: {
	value: CustomEntry;
	onChange: (value: CustomEntry) => void;
	technical: string | null;
	technicalError?: string | null;
	onTechnicalChange: (value: string | null) => void;
	operations: AdapterOperation[];
	transports: Record<string, string>;
	onTransportsChange: (value: Record<string, string>) => void;
	/** The operation whose settings show; without one that is on, the first that is. */
	picked?: string | undefined;
	onPick: (id: string) => void;
}) {
	const t = useT();
	if (technical !== null) {
		return (
			<div className="flex min-w-0 flex-col gap-2 p-5">
				<Textarea
					aria-invalid={technicalError !== null}
					className="resize-y font-mono text-xs"
					description={t(
						"The complete catalog entry. Going back to the guided fields keeps everything written here.",
					)}
					label={t("Configuration (JSON)")}
					onValueChange={onTechnicalChange}
					rows={16}
					spellCheck={false}
					value={technical}
				/>
				{technicalError ? (
					<p className="text-sm text-destructive-foreground" role="alert">
						{technicalError}
					</p>
				) : null}
			</div>
		);
	}

	const unknownOperations = Object.keys(value.operations).some(
		(id) => !operations.some((operation) => operation.id === id),
	);
	const enabled = operations.filter(
		(operation) => value.operations[operation.id] !== undefined,
	);
	const open =
		enabled.find((operation) => operation.id === picked) ?? enabled[0];

	function toggleOperation(id: string, on: boolean) {
		const next = { ...value.operations };
		if (on) {
			next[id] = operationTemplate(id);
			onPick(id);
		} else {
			delete next[id];
			if (id in transports) {
				const kept = { ...transports };
				delete kept[id];
				onTransportsChange(kept);
			}
		}
		onChange({ ...value, operations: next });
	}

	return (
		<div className="@container min-w-0">
			<div className="grid @2xl:grid-cols-[16rem_minmax(0,1fr)]">
				<ul
					aria-label={t("What it does")}
					className="flex min-w-0 flex-col gap-0.5 border-b p-2 @2xl:border-r @2xl:border-b-0"
				>
					{operations.map((operation) => (
						<OperationItem
							icon={OPERATION_ICONS[operation.id] ?? IconDefault}
							key={operation.id}
							label={operationLabel(operation, t)}
							on={value.operations[operation.id] !== undefined}
							onPick={() =>
								value.operations[operation.id] === undefined
									? toggleOperation(operation.id, true)
									: onPick(operation.id)
							}
							onToggle={(on) => toggleOperation(operation.id, on)}
							open={operation.id === open?.id}
						/>
					))}
				</ul>
				{/* The others stay mounted, hidden: the form still checks what is typed in them. */}
				{enabled.map((operation) => (
					<OperationSettings
						hidden={operation.id !== open?.id}
						key={operation.id}
						onChange={onChange}
						onTransportsChange={onTransportsChange}
						operation={operation}
						transports={transports}
						value={value}
					/>
				))}
				{open ? null : (
					<p
						className="flex min-h-24 items-center justify-center p-5 text-sm text-destructive-foreground"
						role="alert"
					>
						{t("Select at least one operation.")}
					</p>
				)}
			</div>
			{unknownOperations ? (
				<p
					className="border-t px-5 py-4 text-sm text-warning-foreground"
					role="alert"
				>
					{t(
						"This entry contains operations not offered by this adapter. Review them in Edit JSON.",
					)}
				</p>
			) : null}
		</div>
	);
}

/** An operation in the list: its name opens its settings (turning it on first), its switch toggles it. */
function OperationItem({
	icon: OperationIcon,
	label,
	on,
	open,
	onPick,
	onToggle,
}: {
	icon: Icon;
	label: string;
	on: boolean;
	open: boolean;
	onPick: () => void;
	onToggle: (on: boolean) => void;
}) {
	return (
		<li
			className={cn(
				"flex h-10 items-center rounded-lg pr-3 transition-colors",
				open ? "bg-accent" : "hover:bg-accent/50",
			)}
		>
			<button
				aria-current={open ? "true" : undefined}
				className={cn(
					"flex h-full min-w-0 flex-1 cursor-pointer items-center gap-2.5 rounded-lg px-3 text-left text-base outline-none focus-visible:ring-2 focus-visible:ring-ring sm:text-sm",
					on ? "font-medium text-foreground" : "text-muted-foreground",
				)}
				onClick={onPick}
				type="button"
			>
				<OperationIcon aria-hidden className="size-4 shrink-0" />
				<span className="truncate">{label}</span>
			</button>
			<Switch aria-label={label} checked={on} onCheckedChange={onToggle} />
		</li>
	);
}

/** The operations with settings of their own; the rest are only on or off. */
const CONFIGURABLE = new Set([
	"text.generate",
	"image.generate",
	"image.edit",
	"video.generate",
	"audio.transcribe",
	"audio.speech",
	"embedding.create",
	"rerank",
	"decision.create",
]);

function OperationSettings({
	hidden,
	operation,
	value,
	onChange,
	transports,
	onTransportsChange,
}: {
	hidden: boolean;
	operation: AdapterOperation;
	value: CustomEntry;
	onChange: (value: CustomEntry) => void;
	transports: Record<string, string>;
	onTransportsChange: (value: Record<string, string>) => void;
}) {
	const t = useT();
	const profile = value.operations[operation.id] ?? {};
	const transport = effectiveTransport(operation, profile, transports);
	const options = transportOptionsFor(operation, transport, t);
	const label = operationLabel(operation, t);
	return (
		<section
			aria-label={label}
			className="@container min-w-0 px-5 py-2"
			data-operation={operation.id}
			hidden={hidden}
		>
			<header className="flex min-w-0 flex-col gap-0.5 py-3">
				<h4 className="text-base font-semibold sm:text-sm">{label}</h4>
				<p className="font-mono text-xs text-pretty text-muted-foreground">
					{operation.publicEndpoints.join(" · ")}
				</p>
			</header>
			<div className="divide-y border-t">
				<OperationFields
					id={operation.id}
					onChange={(patch) =>
						onChange(updateProfile(value, operation.id, patch))
					}
					profile={profile}
				/>
				{hasTransportChoice(options) ? (
					<TransportField
						onChange={(next) => {
							onChange(clearProfileTransport(value, operation.id));
							onTransportsChange(
								updateTransportOverride(transports, operation, next),
							);
						}}
						operation={label}
						options={options}
						value={transport}
					/>
				) : null}
				{CONFIGURABLE.has(operation.id) ||
				hasTransportChoice(options) ? null : (
					<p className="py-4 text-sm text-muted-foreground">
						{t("Nothing else to set.")}
					</p>
				)}
			</div>
		</section>
	);
}

/** A setting, inside the element that draws its line: its name on the left, its control on the right edge; stacked where they do not fit. */
function SettingField({
	label,
	hint,
	children,
}: {
	label: ReactNode;
	hint?: ReactNode;
	children: ReactNode;
}) {
	return (
		<div className="flex min-h-13 flex-col justify-center gap-2 py-3 @md:flex-row @md:items-center @md:justify-between @md:gap-6 @md:py-1.5">
			<div className="flex min-w-0 flex-col gap-1">
				{label}
				{hint ? (
					<span className="text-xs text-muted-foreground">{hint}</span>
				) : null}
			</div>
			<div className="flex w-full shrink-0 flex-col gap-2 @md:w-60">
				{children}
			</div>
		</div>
	);
}

/** An on/off setting: the whole row is its target. */
function SettingSwitch({
	label,
	checked,
	onCheckedChange,
}: {
	label: string;
	checked: boolean;
	onCheckedChange: (checked: boolean) => void;
}) {
	const id = useId();
	return (
		<div>
			<label
				className="flex min-h-13 cursor-pointer items-center justify-between gap-6"
				htmlFor={id}
			>
				<span className={labelStyles}>{label}</span>
				<Switch checked={checked} id={id} onCheckedChange={onCheckedChange} />
			</label>
		</div>
	);
}

/** One transport is not a choice: there is nothing to ask. */
function hasTransportChoice(options: TransportOption[]): boolean {
	return options.length > 1 || options.some((option) => option.unavailable);
}

function TransportField({
	operation,
	options,
	value,
	onChange,
}: {
	/** The operation's name. */
	operation: string;
	options: TransportOption[];
	value: string;
	onChange: (transport: string) => void;
}) {
	const t = useT();
	const chosen = options.find((option) => option.value === value);
	return (
		<div>
			<SettingField
				hint={chosen?.unavailable ? chosen.description : undefined}
				label={<span className={labelStyles}>{t("Transport")}</span>}
			>
				<Select
					aria-label={t("{operationLabel} transport", {
						operationLabel: operation,
					})}
					onValueChange={(next) => {
						if (next) {
							onChange(next);
						}
					}}
					value={value}
				>
					{options.map((option) => (
						<SelectItem
							key={option.value}
							title={option.description}
							value={option.value}
						>
							{option.isDefault
								? t("{label} (default)", { label: option.label })
								: option.label}
						</SelectItem>
					))}
				</Select>
			</SettingField>
		</div>
	);
}

function TextProfile({
	profile,
	onChange,
}: {
	profile: Record<string, unknown>;
	onChange: (patch: Record<string, unknown>) => void;
}) {
	const t = useT();
	const capabilities = objectValue(profile.capabilities);
	const reasoning = objectValue(profile.reasoning);
	const kind =
		capabilities.reasoning === true
			? String(reasoning.kind ?? "unconfigured")
			: "none";
	const levelOptions =
		kind === "fixed"
			? REASONING_LEVEL_OPTIONS.filter((option) => option.value !== "none")
			: REASONING_LEVEL_OPTIONS;

	return (
		<>
			{TEXT_CAPABILITIES.map(([key, label]) => (
				<SettingSwitch
					checked={capabilities[key] === true}
					key={key}
					label={t(label)}
					onCheckedChange={(on) =>
						onChange({ capabilities: { ...capabilities, [key]: on } })
					}
				/>
			))}
			<div>
				<SettingField
					label={<span className={labelStyles}>{t("Reasoning")}</span>}
				>
					<Select
						aria-label={t("Reasoning")}
						onValueChange={(next) => {
							if (!next || next === kind) {
								return;
							}
							onChange({
								capabilities: { ...capabilities, reasoning: next !== "none" },
								reasoning:
									next === "none"
										? undefined
										: {
												kind: next,
												levels:
													next === "fixed"
														? ["high"]
														: ["low", "medium", "high"],
											},
							});
						}}
						value={kind}
					>
						<SelectItem value="none">{t("No reasoning")}</SelectItem>
						<SelectItem value="openai_effort">
							{t("OpenAI effort levels")}
						</SelectItem>
						<SelectItem value="fixed">{t("Always on (fixed)")}</SelectItem>
						{GUIDED_REASONING.includes(kind) ? null : (
							<SelectItem value={kind}>
								{t("{kind} (technical JSON)", { kind })}
							</SelectItem>
						)}
					</Select>
				</SettingField>
				{kind === "none" ? null : (
					<OptionToggleList
						label={t("Reasoning levels")}
						onChange={(levels) =>
							onChange({ reasoning: { ...reasoning, levels } })
						}
						options={levelOptions}
						value={stringListValue(reasoning.levels)}
					/>
				)}
			</div>
			<ProfileNumber
				label={t("Maximum input tokens")}
				onChange={onChange}
				placeholder={t("e.g. {example}", { example: "128000" })}
				profile={profile}
				property="maxInputTokens"
			/>
			<ProfileNumber
				label={t("Maximum output tokens")}
				onChange={onChange}
				placeholder={t("e.g. {example}", { example: "16384" })}
				profile={profile}
				property="maxOutputTokens"
			/>
		</>
	);
}

/** Equal columns, so every option lines up; as many as leave no odd one out. */
function optionColumns(count: number): string {
	if (count === 7) {
		return "grid-cols-4 @md:grid-cols-7";
	}
	if (count === 4) {
		return "grid-cols-2 @md:grid-cols-4";
	}
	return count === 5 ? "grid-cols-3 @md:grid-cols-5" : "grid-cols-3";
}

/** Several of a few options, under their name, across the whole row. */
function OptionToggleList({
	label,
	description,
	options,
	value,
	onChange,
}: {
	label: string;
	description?: string;
	options: readonly ChipOption[];
	value: string[];
	onChange: (next: string[]) => void;
}) {
	const t = useT();
	const known = new Set(options.map((option) => option.value));
	const allOptions: ChipOption[] = [
		...options,
		...value
			.filter((entry) => !known.has(entry))
			.map((entry) => ({ value: entry, label: entry })),
	];

	function toggle(item: string, pressed: boolean) {
		if (pressed) {
			if (!value.includes(item)) {
				onChange([...value, item]);
			}
			return;
		}
		if (value.length <= 1) {
			return;
		}
		onChange(value.filter((entry) => entry !== item));
	}

	return (
		<fieldset className="flex min-w-0 flex-col pt-3 pb-4">
			<legend className="contents">
				<span className={labelStyles}>{label}</span>
			</legend>
			{description ? (
				<p className="mt-1 text-xs text-muted-foreground">{description}</p>
			) : null}
			<div
				className={cn("mt-2.5 grid gap-1.5", optionColumns(allOptions.length))}
			>
				{allOptions.map((option) => (
					<Toggle
						className="min-w-0 px-2 font-normal not-data-pressed:text-muted-foreground data-pressed:border-foreground/40 data-pressed:bg-accent data-pressed:font-medium data-pressed:text-foreground dark:data-pressed:border-foreground/40 dark:data-pressed:bg-accent"
						key={option.value}
						onPressedChange={(next) => toggle(option.value, next)}
						pressed={value.includes(option.value)}
						variant="outlined"
					>
						<span className="truncate">{t(option.label as Message)}</span>
					</Toggle>
				))}
			</div>
		</fieldset>
	);
}

function ProfileNumber({
	label,
	placeholder,
	property,
	profile,
	onChange,
}: {
	label: string;
	placeholder?: string;
	property: string;
	profile: Record<string, unknown>;
	onChange: (patch: Record<string, unknown>) => void;
}) {
	return (
		<Field.Root className="block">
			<SettingField label={<Field.Label>{label}</Field.Label>}>
				<Input
					min={1}
					onValueChange={(value) =>
						onChange({ [property]: value.trim() ? Number(value) : undefined })
					}
					placeholder={placeholder}
					step={1}
					type="number"
					value={
						typeof profile[property] === "number"
							? String(profile[property])
							: ""
					}
				/>
			</SettingField>
		</Field.Root>
	);
}

function ListInput({
	label,
	placeholder,
	description,
	value,
	onChange,
}: {
	label: string;
	placeholder?: string;
	description?: string;
	value: unknown;
	onChange: (value: string[]) => void;
}) {
	const serialized = Array.isArray(value) ? value.join(", ") : "";
	const [text, setText] = useState(serialized);
	return (
		<Field.Root className="block">
			<SettingField
				hint={description}
				label={<Field.Label>{label}</Field.Label>}
			>
				<Input
					onValueChange={(next) => {
						setText(next);
						onChange(
							next
								.split(",")
								.map((part) => part.trim())
								.filter(Boolean),
						);
					}}
					placeholder={placeholder}
					value={text}
				/>
			</SettingField>
		</Field.Root>
	);
}

/** One operation's own settings, a row each. */
function OperationFields({
	id,
	profile,
	onChange,
}: {
	id: string;
	profile: Record<string, unknown>;
	onChange: (patch: Record<string, unknown>) => void;
}) {
	const t = useT();
	const sizes = (
		<ListInput
			description={t("Separated by commas.")}
			label={t("Supported sizes")}
			onChange={(next) => {
				const previous = objectValue(profile.sizes);
				onChange({
					sizes: Object.fromEntries(
						next.map((size) => [size, previous[size] ?? {}]),
					),
				});
			}}
			placeholder={
				id === "video.generate" ? "1280x720, 1920x1080" : "1024x1024, 1536x1024"
			}
			value={Object.keys(objectValue(profile.sizes))}
		/>
	);
	switch (id) {
		case "text.generate":
			return <TextProfile onChange={onChange} profile={profile} />;
		case "image.generate":
		case "image.edit":
			return (
				<>
					{sizes}
					<OptionToggleList
						label={t("Image output formats")}
						onChange={(outputFormats) => onChange({ outputFormats })}
						options={IMAGE_FORMAT_OPTIONS}
						value={stringListValue(profile.outputFormats)}
					/>
				</>
			);
		case "video.generate":
			return (
				<>
					{sizes}
					<ListInput
						description={t("Separated by commas.")}
						label={t("Durations (seconds)")}
						onChange={(durations) => onChange({ durations })}
						placeholder="5, 10"
						value={profile.durations}
					/>
				</>
			);
		case "audio.transcribe":
			return (
				<OptionToggleList
					label={t("Transcription response formats")}
					onChange={(responseFormats) => onChange({ responseFormats })}
					options={TRANSCRIPTION_FORMAT_OPTIONS}
					value={stringListValue(profile.responseFormats)}
				/>
			);
		case "audio.speech":
			return (
				<OptionToggleList
					description={t("First selected format is used as the default.")}
					label={t("Speech response formats")}
					onChange={(responseFormats) => onChange({ responseFormats })}
					options={SPEECH_FORMAT_OPTIONS}
					value={stringListValue(profile.responseFormats)}
				/>
			);
		case "embedding.create":
			return (
				<>
					<ProfileNumber
						label={t("Embedding dimensions")}
						onChange={onChange}
						placeholder={t("e.g. {example}", { example: "1536" })}
						profile={profile}
						property="dimensions"
					/>
					<ProfileNumber
						label={t("Maximum inputs")}
						onChange={onChange}
						placeholder={t("e.g. {example}", { example: "2048" })}
						profile={profile}
						property="maxInputs"
					/>
					<ProfileNumber
						label={t("Maximum input tokens")}
						onChange={onChange}
						placeholder={t("e.g. {example}", { example: "8192" })}
						profile={profile}
						property="maxInputTokens"
					/>
				</>
			);
		case "rerank":
			return (
				<ProfileNumber
					label={t("Maximum documents")}
					onChange={onChange}
					placeholder={t("e.g. {example}", { example: "100" })}
					profile={profile}
					property="maxDocuments"
				/>
			);
		case "decision.create":
			return (
				<>
					<OptionToggleList
						label={t("Question kinds")}
						onChange={(questionKinds) => onChange({ questionKinds })}
						options={DECISION_KIND_OPTIONS}
						value={stringListValue(profile.questionKinds)}
					/>
					<OptionToggleList
						label={t("Input modalities")}
						onChange={(inputModalities) => onChange({ inputModalities })}
						options={DECISION_MODALITY_OPTIONS}
						value={stringListValue(profile.inputModalities)}
					/>
					<ProfileNumber
						label={t("Maximum questions")}
						onChange={onChange}
						placeholder={t("e.g. {example}", { example: "20" })}
						profile={profile}
						property="maxQuestions"
					/>
				</>
			);
		default:
			return null;
	}
}
