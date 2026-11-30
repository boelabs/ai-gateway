/**
 * SERVER TOOLS: tools the request asks to be run on the server side, not by the client (web search,
 * web fetch, code execution). Every public contract has its own way to ask for them (Anthropic's
 * `web_search_*` tool, Responses' hosted `web_search`, Chat's `web_search_options`...); the canonical
 * request holds them in one provider-agnostic form. Per deployment, each one is either sent in the
 * provider's own form, run by the gateway itself with an operator-configured engine, or lost under
 * the parameter policy. Results come back in the same form whoever ran the tool.
 */

export const SERVER_TOOL_KINDS = [
	"web_search",
	"web_fetch",
	"code_execution",
] as const;

export type ServerToolKind = (typeof SERVER_TOOL_KINDS)[number];

export function isServerToolKind(value: unknown): value is ServerToolKind {
	return (
		typeof value === "string" &&
		(SERVER_TOOL_KINDS as readonly string[]).includes(value)
	);
}

/** How a server tool kind is served when a request asks for it. */
export const SERVER_TOOL_MODES = [
	"native_first",
	"gateway_only",
	"native_only",
	"off",
] as const;

export type ServerToolMode = (typeof SERVER_TOOL_MODES)[number];

/**
 * The operator's server tool configuration (stored in `router_settings.server_tools`): per kind,
 * the mode and the tool provider the gateway runs it with. Web fetch without a provider uses the
 * built-in fetcher; the other kinds need one for the gateway to run them.
 */
export interface ServerToolKindSettings {
	mode?: ServerToolMode | undefined;
	providerId?: string | null | undefined;
}

export interface ServerToolSettings {
	web_search?: ServerToolKindSettings | undefined;
	web_fetch?: ServerToolKindSettings | undefined;
	code_execution?: ServerToolKindSettings | undefined;
	/** Most model rounds one request may spend on gateway-run tools. */
	maxRounds?: number | undefined;
}

export interface ServerToolLocation {
	city?: string;
	region?: string;
	country?: string;
	timezone?: string;
}

export interface CanonicalServerTool {
	kind: ServerToolKind;
	/** The name the model and the client know the tool by (`web_search`, `code_execution`). */
	name: string;
	/** Most calls the model may make to it in this request. */
	maxUses?: number;
	allowedDomains?: string[];
	blockedDomains?: string[];
	userLocation?: ServerToolLocation;
	searchContextSize?: "low" | "medium" | "high";
	/** Upper bound for the text one fetched page contributes. */
	maxContentTokens?: number;
}

export interface ServerToolSource {
	url: string;
	title?: string;
	snippet?: string;
	publishedAt?: string;
}

export type CanonicalServerToolResult =
	| { kind: "web_search"; sources: ServerToolSource[] }
	| {
			kind: "web_fetch";
			url: string;
			title?: string;
			content: string;
			mediaType?: string;
			retrievedAt?: string;
	  }
	| {
			kind: "code_execution";
			stdout: string;
			stderr: string;
			exitCode: number | null;
	  };

export interface CanonicalServerToolCall {
	/** Stable within the response; gateway-run calls use GATEWAY_SERVER_TOOL_ID_PREFIX. */
	id: string;
	kind: ServerToolKind;
	name: string;
	/** `{ query }`, `{ url }` or `{ code }`. */
	input: Record<string, unknown>;
	result?: CanonicalServerToolResult;
	/** Why the call produced no result; the model saw this instead. */
	error?: { code: string; message?: string };
	executedBy: "provider" | "gateway";
}

/**
 * Prefix of the ids the gateway gives the server tool calls it runs itself. A client replays them
 * like any other server tool turn; recognising them keeps them away from a provider that would
 * reject a call it never made.
 */
export const GATEWAY_SERVER_TOOL_ID_PREFIX = "srvtoolu_gw_";

export function isGatewayServerToolId(id: unknown): boolean {
	return typeof id === "string" && id.startsWith(GATEWAY_SERVER_TOOL_ID_PREFIX);
}

/**
 * The id a call is rendered under on a wire other than its provider's own: marked as the
 * gateway's, so a replay of it reaches the next model as text and never a provider that did not
 * make it.
 */
export function portableServerToolId(id: string): string {
	return isGatewayServerToolId(id)
		? id
		: `${GATEWAY_SERVER_TOOL_ID_PREFIX}${id}`;
}

/** The text a model on any transport reads for a finished server tool call. */
export function serverToolCallText(call: CanonicalServerToolCall): string {
	const head = `[${call.name} ${JSON.stringify(call.input)}]`;
	if (call.error !== undefined) {
		return `${head}\nError: ${call.error.code}${call.error.message ? ` (${call.error.message})` : ""}`;
	}
	const { result } = call;
	if (result === undefined) {
		return head;
	}
	switch (result.kind) {
		case "web_search":
			return [
				head,
				...result.sources.map((source, index) =>
					[
						`${index + 1}. ${source.title ?? source.url}`,
						`   ${source.url}`,
						...(source.publishedAt ? [`   ${source.publishedAt}`] : []),
						...(source.snippet ? [`   ${source.snippet}`] : []),
					].join("\n"),
				),
			].join("\n");
		case "web_fetch":
			return `${head}\n${result.title ? `${result.title}\n` : ""}${result.content}`;
		case "code_execution":
			return [
				head,
				`exit code: ${result.exitCode ?? "unknown"}`,
				...(result.stdout ? [`stdout:\n${result.stdout}`] : []),
				...(result.stderr ? [`stderr:\n${result.stderr}`] : []),
			].join("\n");
		default:
			return head;
	}
}

/**
 * Server tool calls a provider made, counted per kind for usage and pricing, for providers that
 * report the calls but not their count (OpenAI, Gemini). Gateway-run calls are counted by the
 * gateway's own loop.
 */
export function providerServerToolCounts(
	calls: readonly CanonicalServerToolCall[] | undefined,
): Record<string, number> | undefined {
	const counts: Record<string, number> = {};
	for (const call of calls ?? []) {
		if (call.executedBy === "provider" && call.error === undefined) {
			counts[call.kind] = (counts[call.kind] ?? 0) + 1;
		}
	}
	return Object.keys(counts).length > 0 ? counts : undefined;
}
