"use client";

import { RadioCard, RadioGroup } from "#/components/ui/radio";
import { Select, SelectItem } from "#/components/ui/select";
import type { Message } from "#/shared/i18n/translate.ts";
import { labelStyles } from "#/components/ui/appearance";
import { Textarea } from "#/components/ui/textarea";
import type { Icon } from "@phosphor-icons/react";
import { msg } from "#/shared/i18n/translate.ts";
import type { AdapterOperation } from "./common";
import { Switch } from "#/components/ui/switch";
import { Toggle } from "#/components/ui/toggle";
import { Badge } from "#/components/ui/badge";
import { Input } from "#/components/ui/input";
import { cn } from "#/shared/lib/classes";
import { useId, useState } from "react";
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
} from "@phosphor-icons/react/dist/ssr";

import {
	updateTransportOverride,
	clearProfileTransport,
	transportOptionsFor,
	effectiveTransport,
	operationTemplate,
	type CustomEntry,
	stringListValue,
	transportLabel,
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
						"Complete catalog entry: operations, capabilities, modalities, limits, parameters, reasoning, pricing and notes. Returning to guided fields preserves technical properties.",
					)}
					label={t("Full custom configuration (JSON)")}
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

	return (
		<div className="flex min-w-0 flex-col gap-2.5">
			{operations.map((operation) => {
				const profile = value.operations[operation.id];
				const activeTransport = effectiveTransport(
					operation,
					profile,
					transports,
				);
				return (
					<CapabilitySection
						activeTransport={activeTransport}
						key={operation.id}
						onProfileChange={(patch) =>
							onChange(updateProfile(value, operation.id, patch))
						}
						onToggle={(checked) => {
							const nextOperations = { ...value.operations };
							if (checked) {
								nextOperations[operation.id] = operationTemplate(operation.id);
							} else {
								delete nextOperations[operation.id];
								if (operation.id in transports) {
									const nextTransports = { ...transports };
									delete nextTransports[operation.id];
									onTransportsChange(nextTransports);
								}
							}
							onChange({ ...value, operations: nextOperations });
						}}
						onTransportChange={(nextTransport) => {
							onChange(clearProfileTransport(value, operation.id));
							onTransportsChange(
								updateTransportOverride(transports, operation, nextTransport),
							);
						}}
						operation={operation}
						profile={profile}
					/>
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

function CapabilitySection({
	operation,
	profile,
	activeTransport,
	onToggle,
	onProfileChange,
	onTransportChange,
}: {
	operation: AdapterOperation;
	profile: Record<string, unknown> | undefined;
	activeTransport: string;
	onToggle: (checked: boolean) => void;
	onProfileChange: (patch: Record<string, unknown>) => void;
	onTransportChange: (transport: string) => void;
}) {
	const t = useT();
	const switchId = useId();
	const enabled = profile !== undefined;
	const OperationIcon = OPERATION_ICONS[operation.id] ?? IconDefault;
	const endpoints = operation.publicEndpoints.join(" · ");
	const transportOptions = transportOptionsFor(operation, activeTransport, t);

	return (
		<section
			className={cn(
				"min-w-0 overflow-hidden rounded-xl border transition-colors",
				enabled
					? "border-border bg-muted/40"
					: "border-border/80 bg-background hover:bg-accent/40",
			)}
		>
			<div
				className={cn(
					"flex min-h-13 items-center justify-between gap-4 px-4 py-3",
					enabled && "border-b border-border/70 bg-background/70",
				)}
			>
				<label
					className="flex min-w-0 flex-1 cursor-pointer items-center gap-3"
					htmlFor={switchId}
				>
					<span
						className={cn(
							"flex size-8 shrink-0 items-center justify-center rounded-lg border transition-colors",
							enabled
								? "border-border bg-background text-foreground shadow-xs/5"
								: "border-transparent bg-muted text-muted-foreground",
						)}
					>
						<OperationIcon aria-hidden className="size-4" />
					</span>
					<span className="flex min-w-0 flex-col gap-0.5">
						<span className="flex flex-wrap items-center gap-2">
							<span className="text-sm font-medium text-foreground">
								{operation.label}
							</span>
							{enabled && activeTransport ? (
								<Badge size="sm" variant="neutral">
									{transportLabel(activeTransport)}
								</Badge>
							) : null}
						</span>
						{endpoints ? (
							<span className="truncate font-mono text-xs text-muted-foreground">
								{endpoints}
							</span>
						) : null}
					</span>
				</label>
				<div className="flex shrink-0">
					<Switch checked={enabled} id={switchId} onCheckedChange={onToggle} />
				</div>
			</div>
			{enabled ? (
				<div className="flex min-w-0 flex-col gap-5 p-4">
					{transportOptions.length > 0 ? (
						<TransportField
							onChange={onTransportChange}
							operationLabel={operation.label}
							options={transportOptions}
							value={activeTransport}
						/>
					) : null}
					<ProfileFields
						id={operation.id}
						onChange={onProfileChange}
						profile={profile}
					/>
				</div>
			) : null}
		</section>
	);
}

function TransportField({
	operationLabel,
	options,
	value,
	onChange,
}: {
	operationLabel: string;
	options: ReturnType<typeof transportOptionsFor>;
	value: string;
	onChange: (transport: string) => void;
}) {
	const t = useT();
	const hasUnavailable = options.some((option) => option.unavailable);

	if (options.length === 1 && !hasUnavailable) {
		const [only] = options;
		if (!only) {
			return null;
		}
		return (
			<div className="flex min-w-0 flex-col gap-2">
				<span className={labelStyles}>{t("Transport")}</span>
				<div className="flex min-h-11 flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-xl border bg-background px-3.5 py-2.5">
					<span className="text-sm font-medium text-foreground">
						{only.label}
					</span>
					{only.description ? (
						<span className="text-xs text-muted-foreground">
							{only.description}
						</span>
					) : null}
				</div>
			</div>
		);
	}

	if (options.length <= 3 && !hasUnavailable) {
		return (
			<div className="flex min-w-0 flex-col gap-2">
				<span className={labelStyles}>{t("Transport")}</span>
				<RadioGroup
					aria-label={t("{operationLabel} transport", { operationLabel })}
					className={cn(
						"grid gap-2.5",
						options.length === 2 ? "sm:grid-cols-2" : "sm:grid-cols-3",
					)}
					onValueChange={(next) => {
						if (typeof next === "string" && next) {
							onChange(next);
						}
					}}
					value={value}
				>
					{options.map((option) => (
						<RadioCard
							description={option.description}
							key={option.value}
							title={
								<span className="inline-flex flex-wrap items-center gap-1.5">
									<span>{option.label}</span>
									{option.isDefault ? (
										<Badge size="sm" variant="neutral">
											{t("Default")}
										</Badge>
									) : null}
								</span>
							}
							value={option.value}
						/>
					))}
				</RadioGroup>
			</div>
		);
	}

	return (
		<Select
			aria-label={t("{operationLabel} transport", { operationLabel })}
			label={t("Transport")}
			onValueChange={(next) => {
				if (next) {
					onChange(next);
				}
			}}
			value={value}
		>
			{options.map((option) => (
				<SelectItem key={option.value} value={option.value}>
					{option.isDefault
						? t("{label} (default)", { label: option.label })
						: option.label}
				</SelectItem>
			))}
		</Select>
	);
}

/** Text generation has a form of its own; every other operation shares the generic one. */
function ProfileFields({
	id,
	profile,
	onChange,
}: {
	id: string;
	profile: Record<string, unknown>;
	onChange: (patch: Record<string, unknown>) => void;
}) {
	if (id === "text.generate") {
		return <TextProfile onChange={onChange} profile={profile} />;
	}
	return <OperationFields id={id} onChange={onChange} profile={profile} />;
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
			<div className="flex min-w-0 flex-col gap-2">
				<span className={labelStyles}>{t("Capabilities")}</span>
				<div className="grid gap-2.5 sm:grid-cols-2">
					{TEXT_CAPABILITIES.map(([key, label]) => (
						<CapabilityToggleTile
							checked={capabilities[key] === true}
							key={key}
							label={t(label)}
							onCheckedChange={(checked) =>
								onChange({ capabilities: { ...capabilities, [key]: checked } })
							}
						/>
					))}
				</div>
			</div>
			<div className="grid gap-4 sm:grid-cols-2">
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
			</div>
			<div className="flex min-w-0 flex-col gap-3">
				<Select
					description={t(
						"Other protocols, budgets and custom effort mappings are available in Edit JSON.",
					)}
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
					{["none", "openai_effort", "fixed"].includes(kind) ? null : (
						<SelectItem value={kind}>
							{t("{kind} (technical JSON)", { kind })}
						</SelectItem>
					)}
				</Select>
				{kind === "none" ? null : (
					<OptionToggleList
						description={t(
							"Select only the levels the upstream model supports.",
						)}
						label={t("Reasoning levels")}
						onChange={(levels) =>
							onChange({ reasoning: { ...reasoning, levels } })
						}
						options={levelOptions}
						value={stringListValue(reasoning.levels)}
					/>
				)}
			</div>
		</>
	);
}

function CapabilityToggleTile({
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
		<label
			className="flex min-h-11 cursor-pointer items-center justify-between gap-3 rounded-xl border bg-background px-3.5 py-2.5 transition-colors hover:bg-accent/50 has-data-checked:border-primary/48 has-data-checked:bg-accent/50"
			htmlFor={id}
		>
			<span className="text-sm font-medium text-foreground">{label}</span>
			<Switch checked={checked} id={id} onCheckedChange={onCheckedChange} />
		</label>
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
		<div className="flex min-w-0 flex-col gap-2">
			<span className={labelStyles}>{label}</span>
			<div className="flex flex-wrap gap-1.5">
				{allOptions.map((option) => {
					const pressed = value.includes(option.value);
					return (
						<Toggle
							className="gap-1.5 px-3 data-pressed:border-primary/48 data-pressed:bg-primary/10 data-pressed:text-foreground dark:data-pressed:border-primary/48 dark:data-pressed:bg-primary/16"
							key={option.value}
							onPressedChange={(next) => toggle(option.value, next)}
							pressed={pressed}
							size="sm"
							variant="outlined"
						>
							{pressed ? <IconCheck aria-hidden className="size-3.5" /> : null}
							{t(option.label as Message)}
						</Toggle>
					);
				})}
			</div>
			{description ? (
				<p className="text-xs text-muted-foreground">{description}</p>
			) : null}
		</div>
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
	if (id === "embedding.create") {
		return (
			<div className="grid gap-4 sm:grid-cols-3">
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
			</div>
		);
	}
	if (id === "audio.transcribe") {
		return (
			<OptionToggleList
				label={t("Transcription response formats")}
				onChange={(responseFormats) => onChange({ responseFormats })}
				options={TRANSCRIPTION_FORMAT_OPTIONS}
				value={stringListValue(profile.responseFormats)}
			/>
		);
	}
	if (id === "audio.speech") {
		return (
			<OptionToggleList
				description={t("First selected format is used as the default.")}
				label={t("Speech response formats")}
				onChange={(responseFormats) => onChange({ responseFormats })}
				options={SPEECH_FORMAT_OPTIONS}
				value={stringListValue(profile.responseFormats)}
			/>
		);
	}
	if (id === "rerank") {
		return (
			<ProfileNumber
				label={t("Maximum documents")}
				onChange={onChange}
				placeholder={t("e.g. {example}", { example: "100" })}
				profile={profile}
				property="maxDocuments"
			/>
		);
	}
	if (id === "decision.create") {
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
	}
	if (
		id === "image.generate" ||
		id === "image.edit" ||
		id === "video.generate"
	) {
		return id === "video.generate" ? (
			<div className="grid gap-4 sm:grid-cols-2">
				<ListInput
					description={t("Comma-separated, e.g. 1280x720.")}
					label={t("Supported sizes")}
					onChange={(sizes) => {
						const previous = objectValue(profile.sizes);
						onChange({
							sizes: Object.fromEntries(
								sizes.map((size) => [size, previous[size] ?? {}]),
							),
						});
					}}
					placeholder="1280x720, 1920x1080"
					value={Object.keys(objectValue(profile.sizes))}
				/>
				<ListInput
					description={t("Comma-separated seconds supported upstream.")}
					label={t("Durations (seconds)")}
					onChange={(durations) => onChange({ durations })}
					placeholder="5, 10"
					value={profile.durations}
				/>
			</div>
		) : (
			<>
				<ListInput
					description={t(
						"Comma-separated, e.g. 1024x1024. Custom mappings stay available in Edit JSON.",
					)}
					label={t("Supported sizes")}
					onChange={(sizes) => {
						const previous = objectValue(profile.sizes);
						onChange({
							sizes: Object.fromEntries(
								sizes.map((size) => [size, previous[size] ?? {}]),
							),
						});
					}}
					placeholder="1024x1024, 1536x1024"
					value={Object.keys(objectValue(profile.sizes))}
				/>
				<OptionToggleList
					label={t("Image output formats")}
					onChange={(outputFormats) => onChange({ outputFormats })}
					options={IMAGE_FORMAT_OPTIONS}
					value={stringListValue(profile.outputFormats)}
				/>
			</>
		);
	}
	return null;
}
