"use client";

import { type Message, msg } from "#/shared/i18n/translate.ts";
import { Select, SelectItem } from "#/components/ui/select";
import { NumberField } from "#/components/ui/number-field";
import { defaultEffort, ModelSelect } from "./ModelSelect";
import { buttonStyles } from "#/components/ui/button";
import { Textarea } from "#/components/ui/textarea";
import { ChatSession } from "./ChatSession";
import { Tabs } from "#/components/ui/tabs";
import { useT, useLocaleTag } from "#i18n";

import {
	type PlaygroundModel,
	reasoningEffortsFor,
	type ModelChoice,
	capabilitiesFor,
	parameterValues,
	tunablesFor,
	supports,
	TUNABLE,
} from "./models";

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

import {
	type PlaygroundSettings,
	type PublicEndpoint,
	type ServiceMode,
	isPublicEndpoint,
	PUBLIC_ENDPOINTS,
	emptySettings,
} from "./api";

import {
	type SetStateAction,
	type Dispatch,
	useEffect,
	useState,
	useRef,
} from "react";

/** How each service mode reads in the picker; the gateway docs hold the per-provider detail. */
const SERVICE_MODE_LABELS: Record<ServiceMode | "standard", Message> = {
	standard: msg("Standard"),
	fast: msg("Fast — faster output, premium price"),
	priority: msg("Priority — reserved capacity, premium price"),
	flex: msg("Flex — cheaper and slower, may be unavailable"),
};

/**
 * Text generation: a conversation, under one of the three public chat contracts.
 *
 * The conversation survives a change of model or of transport — comparing two models on the same
 * thread is the point of a playground — but the parameters do not: they were chosen against the old
 * model's declared support, and one the new model rejects fails the whole request.
 */
export function initialSettings(
	model: PlaygroundModel,
	endpoint: PublicEndpoint,
): PlaygroundSettings {
	const settings = emptySettings();
	// Reasoning models always run on a stated effort; the picker never offers "default".
	const effort = defaultEffort(reasoningEffortsFor(model, endpoint));
	if (effort) {
		settings.reasoningEffort = effort;
	}
	if (endpoint === "messages") {
		const control = tunablesFor(model, endpoint).find(
			(entry) => entry.key === "max_tokens",
		);
		const values = parameterValues(model, "max_tokens");
		settings.parameters.max_tokens =
			values?.[0] ??
			control?.fallback ??
			Math.min(1024, model.maxOutputTokens ?? 1024);
	}
	return settings;
}

export function TextWorkspace({
	model,
	models,
	endpoint,
	onSelect,
	onEndpoint,
}: {
	model: PlaygroundModel;
	models: PlaygroundModel[];
	endpoint: PublicEndpoint;
	onSelect: (choice: ModelChoice) => void;
	onEndpoint: (endpoint: PublicEndpoint) => void;
}) {
	const [settings, setSettings] = useState(() =>
		initialSettings(model, endpoint),
	);
	const [generation, setGeneration] = useState(0);
	const [settingsOpen, setSettingsOpen] = useState(false);
	const capabilities = capabilitiesFor(model, endpoint);
	const efforts = reasoningEffortsFor(model, endpoint);
	const tunables = tunablesFor(model, endpoint);

	/**
	 * Switching model or transport keeps the conversation — comparing two models on the same thread is
	 * the point of a playground — but not the parameters: they were chosen against the old model's
	 * declared support, and sending one the new model rejects fails the whole request under an
	 * `unsupportedParameterStrategy` of `error`.
	 */
	const target = `${model.id}:${endpoint}`;
	const lastTarget = useRef(target);
	useEffect(() => {
		if (lastTarget.current === target) {
			return;
		}
		lastTarget.current = target;
		setSettings(initialSettings(model, endpoint));
	}, [target, model, endpoint]);

	function setParameter(key: string, value: number | null) {
		setSettings((current) => {
			const parameters = { ...current.parameters };
			if (value === null && endpoint === "messages" && key === "max_tokens") {
				parameters[key] =
					initialSettings(model, endpoint).parameters.max_tokens ?? 1024;
			} else if (value === null) {
				delete parameters[key];
			} else {
				parameters[key] = value;
			}
			return { ...current, parameters };
		});
	}
	return (
		<div className="mx-auto flex min-h-0 w-full flex-1 flex-col">
			<div className="flex min-h-0 min-w-0 flex-1 flex-col">
				<ChatSession
					endpoint={endpoint}
					key={generation}
					modalities={capabilities.inputModalities}
					modelId={model.id}
					modelPicker={
						<ModelSelect
							capability="text"
							effort={
								efforts.length > 1
									? {
											value:
												efforts.find(
													(level) => level === settings.reasoningEffort,
												) ??
												defaultEffort(efforts) ??
												efforts[0] ??
												"medium",
											options: efforts,
											onChange: (level) =>
												setSettings((current) => ({
													...current,
													reasoningEffort: level,
												})),
										}
									: undefined
							}
							modelId={model.id}
							models={models}
							onSelect={onSelect}
						/>
					}
					onReset={() => setGeneration((current) => current + 1)}
					onSettings={() => setSettingsOpen(true)}
					settings={settings}
				/>
			</div>
			<SettingsDialog
				endpoint={endpoint}
				model={model}
				onEndpoint={onEndpoint}
				onOpenChange={setSettingsOpen}
				open={settingsOpen}
				setParameter={setParameter}
				setSettings={setSettings}
				settings={settings}
				tunables={tunables}
			/>
		</div>
	);
}

function SettingsDialog({
	open,
	onOpenChange,
	model,
	endpoint,
	onEndpoint,
	settings,
	setSettings,
	setParameter,
	tunables,
}: {
	open: boolean;
	onOpenChange: (open: boolean) => void;
	model: PlaygroundModel;
	endpoint: PublicEndpoint;
	onEndpoint: (endpoint: PublicEndpoint) => void;
	settings: PlaygroundSettings;
	setSettings: Dispatch<SetStateAction<PlaygroundSettings>>;
	setParameter: (key: string, value: number | null) => void;
	tunables: ReturnType<typeof tunablesFor>;
}) {
	const t = useT();
	const tag = useLocaleTag();
	const advancedControls = TUNABLE.filter(
		(control) =>
			supports(model, control.key, endpoint) &&
			parameterValues(model, control.key).length > 0,
	);
	const hasStop = supports(model, "stop", endpoint);
	const hasAdvanced = advancedControls.length > 0 || hasStop;
	return (
		<DialogRoot onOpenChange={onOpenChange} open={open}>
			<DialogContent className="md:w-xl" layout="sectioned">
				<DialogHeader>
					<DialogTitle>{t("Settings")}</DialogTitle>
					<DialogDescription>
						{t("Only what this model supports over this transport.")}
					</DialogDescription>
				</DialogHeader>
				<DialogBody>
					{/**
					 * The transport lives here rather than beside the model: it is the public contract the
					 * request is sent under, chosen once per experiment, and it decides which of the
					 * settings below even exist. The model is the knob that changes often — that one is in
					 * the composer.
					 */}
					<Select
						label={t("Transport")}
						onValueChange={(value) => {
							if (isPublicEndpoint(value)) {
								onEndpoint(value);
							}
						}}
						value={endpoint}
					>
						{model.endpoints.map((key) => (
							<SelectItem key={key} value={key}>
								{PUBLIC_ENDPOINTS[key].label}
							</SelectItem>
						))}
					</Select>
					{/**
					 * Sent as a `model:mode` suffix. Only the modes the gateway will route for this model are
					 * offered, so a choice here is never refused; switching model resets it to Standard.
					 */}
					{model.serviceModes.length > 0 ? (
						<Select
							label={t("Service tier")}
							onValueChange={(value) => {
								const mode = model.serviceModes.find(
									(entry) => entry === value,
								);
								setSettings((current) => {
									const { serviceMode: _previous, ...rest } = current;
									return mode ? { ...rest, serviceMode: mode } : rest;
								});
							}}
							value={settings.serviceMode ?? "standard"}
						>
							{(["standard", ...model.serviceModes] as const).map((mode) => (
								<SelectItem key={mode} value={mode}>
									{t(SERVICE_MODE_LABELS[mode])}
								</SelectItem>
							))}
						</Select>
					) : null}
					<Tabs.Root defaultValue="generation">
						<Tabs.List className="w-full">
							<Tabs.Tab className="flex-1" value="generation">
								{t("Generation")}
							</Tabs.Tab>
							<Tabs.Tab className="flex-1" value="instructions">
								{t("Instructions")}
							</Tabs.Tab>
							{hasAdvanced ? (
								<Tabs.Tab className="flex-1" value="advanced">
									{t("Advanced")}
								</Tabs.Tab>
							) : null}
						</Tabs.List>
						<Tabs.Panel className="mt-4 flex flex-col gap-4" value="generation">
							{tunables.map((control) => (
								<NumberField.Root
									key={control.key}
									max={control.max}
									min={control.min}
									onValueChange={(value) => setParameter(control.key, value)}
									required={
										endpoint === "messages" && control.key === "max_tokens"
									}
									step={control.step}
									value={settings.parameters[control.key] ?? null}
								>
									<NumberField.ScrubArea>
										<label
											className="text-sm font-medium"
											htmlFor={`playground-${control.key}`}
										>
											{t(control.label)}
										</label>
									</NumberField.ScrubArea>
									<NumberField.Group>
										<NumberField.Decrement
											aria-label={t("Decrease {label}", {
												label: t(control.label),
											})}
										/>
										<NumberField.Input
											id={`playground-${control.key}`}
											placeholder={
												endpoint === "messages" && control.key === "max_tokens"
													? String(control.fallback)
													: t("Default")
											}
										/>
										<NumberField.Increment
											aria-label={t("Increase {label}", {
												label: t(control.label),
											})}
										/>
									</NumberField.Group>
									<p className="text-xs text-fg-muted">
										{control.min.toLocaleString(tag)} -{" "}
										{control.max.toLocaleString(tag)}
									</p>
								</NumberField.Root>
							))}
						</Tabs.Panel>
						<Tabs.Panel
							className="mt-4 flex flex-col gap-4"
							value="instructions"
						>
							<Textarea
								label={t("System prompt")}
								onChange={(event) =>
									setSettings((current) => ({
										...current,
										systemPrompt: event.target.value,
									}))
								}
								placeholder={t("Optional instructions")}
								rows={6}
								value={settings.systemPrompt}
							/>
						</Tabs.Panel>
						{hasAdvanced ? (
							<Tabs.Panel className="mt-4 flex flex-col gap-4" value="advanced">
								{advancedControls.map((control) => {
									const values = parameterValues(model, control.key);
									return values.length ? (
										<Select
											key={control.key}
											label={t(control.label)}
											onValueChange={(value) =>
												setParameter(
													control.key,
													value === "default" || value === null
														? null
														: Number(value),
												)
											}
											value={
												settings.parameters[control.key]?.toString() ??
												"default"
											}
										>
											<SelectItem value="default">{t("Default")}</SelectItem>
											{values.map((value) => (
												<SelectItem key={value} value={String(value)}>
													{value}
												</SelectItem>
											))}
										</Select>
									) : null;
								})}
								{hasStop ? (
									<Textarea
										label={t("Stop sequences")}
										onChange={(event) =>
											setSettings((current) => ({
												...current,
												stopSequences: event.target.value.split("\n"),
											}))
										}
										placeholder={t("One sequence per line")}
										rows={3}
										value={settings.stopSequences.join("\n")}
									/>
								) : null}
							</Tabs.Panel>
						) : null}
					</Tabs.Root>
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
