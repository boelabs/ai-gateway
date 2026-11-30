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

export const KIND_LABELS: Record<ServerToolKind, string> = {
	web_search: "Web search",
	web_fetch: "Web fetch",
	code_execution: "Code execution",
};

export const KIND_DESCRIPTIONS: Record<ServerToolKind, string> = {
	web_search: "Searches the web for the model.",
	web_fetch: "Reads a page or PDF by URL.",
	code_execution: "Runs Python in a sandbox.",
};

export const SERVER_TOOL_MODES: readonly ServerToolMode[] = [
	"native_first",
	"gateway_only",
	"native_only",
	"off",
];

export const MODE_LABELS: Record<ServerToolMode, string> = {
	native_first: "Provider first",
	gateway_only: "Always the gateway",
	native_only: "Provider only",
	off: "Off",
};

/** What the gateway runs a kind with when no tool provider is selected. */
export const NO_PROVIDER_LABEL: Record<ServerToolKind, string> = {
	web_search: "None",
	web_fetch: "Built-in fetcher",
	code_execution: "None",
};

export const DEFAULT_ROUNDS = 8;
