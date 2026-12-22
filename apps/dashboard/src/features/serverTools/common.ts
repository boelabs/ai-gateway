import { type Message, msg } from "#/shared/i18n/translate.ts";
import type { components } from "#/shared/api/schema";

export type ToolProvider = components["schemas"]["ToolProvider"];
export type ToolProviderType = components["schemas"]["ToolProviderType"];
export type ServerToolSettings = components["schemas"]["ServerToolSettings"];
export type ServerToolKind = ToolProviderType["kind"];
export type ServerToolMode = NonNullable<
	NonNullable<ServerToolSettings["web_search"]>["mode"]
>;
export type CreateToolProviderBody =
	components["schemas"]["CreateToolProvider"];
export type UpdateToolProviderBody =
	components["schemas"]["UpdateToolProvider"];

export const SERVER_TOOL_KINDS: readonly ServerToolKind[] = [
	"web_search",
	"web_fetch",
	"code_execution",
];

export const KIND_LABELS: Record<ServerToolKind, Message> = {
	web_search: msg("Web search"),
	web_fetch: msg("Web fetch"),
	code_execution: msg("Code execution"),
};

export const KIND_DESCRIPTIONS: Record<ServerToolKind, Message> = {
	web_search: msg("Searches the web for the model."),
	web_fetch: msg("Reads a page or PDF by URL."),
	code_execution: msg("Runs Python in a sandbox."),
};

export const SERVER_TOOL_MODES: readonly ServerToolMode[] = [
	"native_first",
	"gateway_only",
	"native_only",
	"off",
];

export const MODE_LABELS: Record<ServerToolMode, Message> = {
	native_first: msg("Provider first"),
	gateway_only: msg("Always the gateway"),
	native_only: msg("Provider only"),
	off: msg("Off"),
};

/** What the gateway runs a kind with when no tool provider is selected. */
export const NO_PROVIDER_LABEL: Record<ServerToolKind, Message> = {
	web_search: msg("None"),
	web_fetch: msg("Built-in fetcher"),
	code_execution: msg("None"),
};

export const DEFAULT_ROUNDS = 8;
