"use client";

import { Select, SelectItem } from "#/components/ui/select";
import type { Message } from "#/shared/i18n/translate.ts";
import { labelStyles } from "#/components/ui/appearance";
import { Textarea } from "#/components/ui/textarea";
import type { Icon } from "@phosphor-icons/react";
import { msg } from "#/shared/i18n/translate.ts";
import type { AdapterOperation } from "./common";
import { type ReactNode, useState } from "react";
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
	CheckIcon as IconCheck,
	PlusIcon as IconAdd,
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
 * What a model outside the catalog can do. First the operations, as one row of toggles; then, only
 * for those that are on and have something to say, their settings. The whole entry stays editable as
 * JSON for what the guided fields do not cover.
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
}: {
	value: CustomEntry;
	onChange: (value: CustomEntry) => void;
	technical: string | null;
	technicalError?: string | null;
	onTechnicalChange: (value: string | null) => void;
	operations: AdapterOperation[];
	transports: Record<string, string>;
	onTransportsChange: (value: Record<string, string>) => void;
}) {
	const t = useT();
	if (technical !== null) {
		return (
			<div className="flex min-w-0 flex-col gap-2">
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
	const emptyOperations = Object.keys(value.operations).length === 0;

	function toggleOperation(id: string, on: boolean) {
		const next = { ...value.operations };
		if (on) {
			next[id] = operationTemplate(id);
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
		<div className="flex min-w-0 flex-col gap-5">
			<ToggleGroup label={t("What it does")}>
				{operations.map((operation) => (
					<ToggleChip
						icon={OPERATION_ICONS[operation.id] ?? IconDefault}
						key={operation.id}
						onPressedChange={(on) => toggleOperation(operation.id, on)}
						pressed={value.operations[operation.id] !== undefined}
						title={operation.publicEndpoints.join(" · ")}
					>
						{operationLabel(operation, t)}
					</ToggleChip>
				))}
			</ToggleGroup>
			{operations.map((operation) => {
				const profile = value.operations[operation.id];
				if (!profile) {
					return null;
				}
				const transport = effectiveTransport(operation, profile, transports);
				const transportField = (
					<TransportField
						onChange={(next) => {
							onChange(clearProfileTransport(value, operation.id));
							onTransportsChange(
								updateTransportOverride(transports, operation, next),
							);
						}}
						operation={operationLabel(operation, t)}
						options={transportOptionsFor(operation, transport, t)}
						value={transport}
					/>
				);
				if (
					!(
						CONFIGURABLE.has(operation.id) ||
						hasTransportChoice(transportOptionsFor(operation, transport, t))
					)
				) {
					return null;
				}
				return (
					<section
						className="flex min-w-0 flex-col gap-4 border-t pt-5"
						key={operation.id}
					>
						<h4 className="text-sm font-semibold">
							{operationLabel(operation, t)}
						</h4>
						<OperationFields
							id={operation.id}
							onChange={(patch) =>
								onChange(updateProfile(value, operation.id, patch))
							}
							profile={profile}
							transport={transportField}
						/>
					</section>
				);
			})}
			{unknownOperations ? (
				<p className="text-sm text-warning-foreground" role="alert">
					{t(
						"This entry contains operations not offered by this adapter. Review them in Edit JSON.",
					)}
				</p>
			) : null}
			{emptyOperations ? (
				<p className="text-sm text-destructive-foreground" role="alert">
					{t("Select at least one operation.")}
				</p>
			) : null}
		</div>
	);
}

/** The operations with fields of their own; the rest are only on or off. */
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

/** Fields of one operation: two per row, one on phones. */
function FieldGrid({ children }: { children: ReactNode }) {
	return (
		<div className="grid gap-4 empty:hidden sm:grid-cols-2">{children}</div>
	);
}

function ToggleGroup({
	label,
	description,
	children,
}: {
	label: string;
	description?: string | undefined;
	children: ReactNode;
}) {
	return (
		<fieldset className="flex min-w-0 flex-col gap-2">
			<legend className={`${labelStyles} mb-2`}>{label}</legend>
			<div className="flex flex-wrap gap-2">{children}</div>
			{description ? (
				<p className="text-xs text-muted-foreground">{description}</p>
			) : null}
		</fieldset>
	);
}

/** On or off, one of several. Its icon never changes width, so pressing one moves nothing. */
function ToggleChip({
	icon,
	pressed,
	onPressedChange,
	title,
	children,
}: {
	/** The option's own icon; without one, a plus that turns into a check. */
	icon?: Icon;
	pressed: boolean;
	onPressedChange: (pressed: boolean) => void;
	title?: string;
	children: ReactNode;
}) {
	const ChipIcon = icon ?? (pressed ? IconCheck : IconAdd);
	return (
		<Toggle
			className="gap-1.5 px-3 not-data-pressed:text-muted-foreground data-pressed:border-primary/48 data-pressed:bg-primary/10 data-pressed:text-foreground dark:data-pressed:border-primary/48 dark:data-pressed:bg-primary/16"
			onPressedChange={onPressedChange}
			pressed={pressed}
			title={title}
			variant="outlined"
		>
			<ChipIcon aria-hidden />
			{children}
		</Toggle>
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
	if (!hasTransportChoice(options)) {
		return null;
	}
	const chosen = options.find((option) => option.value === value);
	return (
		<Select
			aria-label={t("{operationLabel} transport", {
				operationLabel: operation,
			})}
			description={chosen?.unavailable ? chosen.description : undefined}
			label={t("Transport")}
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
	);
}

function TextProfile({
	profile,
	transport,
	onChange,
}: {
	transport: ReactNode;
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
			<ToggleGroup label={t("Capabilities")}>
				{TEXT_CAPABILITIES.map(([key, label]) => (
					<ToggleChip
						key={key}
						onPressedChange={(on) =>
							onChange({ capabilities: { ...capabilities, [key]: on } })
						}
						pressed={capabilities[key] === true}
					>
						{t(label)}
					</ToggleChip>
				))}
			</ToggleGroup>
			<FieldGrid>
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
				<Select
					label={t("Reasoning")}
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
												next === "fixed" ? ["high"] : ["low", "medium", "high"],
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
				{transport}
			</FieldGrid>
			{kind === "none" ? null : (
				<OptionToggleList
					description={t("Select only the levels the upstream model supports.")}
					label={t("Reasoning levels")}
					onChange={(levels) =>
						onChange({ reasoning: { ...reasoning, levels } })
					}
					options={levelOptions}
					value={stringListValue(reasoning.levels)}
				/>
			)}
		</>
	);
}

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
		<ToggleGroup description={description} label={label}>
			{allOptions.map((option) => (
				<ToggleChip
					key={option.value}
					onPressedChange={(next) => toggle(option.value, next)}
					pressed={value.includes(option.value)}
				>
					{t(option.label as Message)}
				</ToggleChip>
			))}
		</ToggleGroup>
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
		<Input
			label={label}
			min={1}
			onValueChange={(value) =>
				onChange({ [property]: value.trim() ? Number(value) : undefined })
			}
			placeholder={placeholder}
			step={1}
			type="number"
			value={
				typeof profile[property] === "number" ? String(profile[property]) : ""
			}
		/>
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
		<Input
			description={description}
			label={label}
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
	);
}

/** One operation's own settings, then how it is called upstream when there is a choice. */
function OperationFields({
	id,
	profile,
	transport,
	onChange,
}: {
	id: string;
	profile: Record<string, unknown>;
	transport: ReactNode;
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
			return (
				<TextProfile
					onChange={onChange}
					profile={profile}
					transport={transport}
				/>
			);
		case "image.generate":
		case "image.edit":
			return (
				<>
					<FieldGrid>
						{sizes}
						{transport}
					</FieldGrid>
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
				<FieldGrid>
					{sizes}
					<ListInput
						description={t("Separated by commas.")}
						label={t("Durations (seconds)")}
						onChange={(durations) => onChange({ durations })}
						placeholder="5, 10"
						value={profile.durations}
					/>
					{transport}
				</FieldGrid>
			);
		case "audio.transcribe":
			return (
				<>
					<OptionToggleList
						label={t("Transcription response formats")}
						onChange={(responseFormats) => onChange({ responseFormats })}
						options={TRANSCRIPTION_FORMAT_OPTIONS}
						value={stringListValue(profile.responseFormats)}
					/>
					<FieldGrid>{transport}</FieldGrid>
				</>
			);
		case "audio.speech":
			return (
				<>
					<OptionToggleList
						description={t("First selected format is used as the default.")}
						label={t("Speech response formats")}
						onChange={(responseFormats) => onChange({ responseFormats })}
						options={SPEECH_FORMAT_OPTIONS}
						value={stringListValue(profile.responseFormats)}
					/>
					<FieldGrid>{transport}</FieldGrid>
				</>
			);
		case "embedding.create":
			return (
				<FieldGrid>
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
					{transport}
				</FieldGrid>
			);
		case "rerank":
			return (
				<FieldGrid>
					<ProfileNumber
						label={t("Maximum documents")}
						onChange={onChange}
						placeholder={t("e.g. {example}", { example: "100" })}
						profile={profile}
						property="maxDocuments"
					/>
					{transport}
				</FieldGrid>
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
					<FieldGrid>
						<ProfileNumber
							label={t("Maximum questions")}
							onChange={onChange}
							placeholder={t("e.g. {example}", { example: "20" })}
							profile={profile}
							property="maxQuestions"
						/>
						{transport}
					</FieldGrid>
				</>
			);
		default:
			return <FieldGrid>{transport}</FieldGrid>;
	}
}
