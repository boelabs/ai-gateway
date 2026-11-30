import type {
	CanonicalServerToolResult,
	CanonicalServerTool,
	ServerToolKind,
	ServerToolMode,
} from "#core/serverTools.ts";

/**
 * Something that runs one kind of server tool for the gateway: a search API, the built-in page
 * fetcher, a code sandbox. It receives the model's arguments, already checked against the tool's
 * schema, and returns the provider-agnostic result. A failure it can explain is a
 * `ServerToolError`; the model then sees that error instead of a result.
 */
export interface ServerToolEngine {
	kind: ServerToolKind;
	/** `exa`, `tavily`, `builtin`, `e2b`... recorded on the operation. */
	key: string;
	/** What one call costs, in USD cents, when the operator priced it. */
	centsPerCall?: number;
	run: (
		input: ServerToolInput,
		context: ServerToolEngineContext,
	) => Promise<CanonicalServerToolResult>;
}

export type ServerToolInput =
	| { kind: "web_search"; query: string }
	| { kind: "web_fetch"; url: string }
	| { kind: "code_execution"; code: string };

export interface ServerToolEngineContext {
	/** The request's tool definition: domain filters, location, content limits. */
	tool: CanonicalServerTool;
	signal: AbortSignal;
}

/** A failure the model is told about, named like Anthropic's `error_code`. */
export class ServerToolError extends Error {
	readonly code: string;

	constructor(code: string, message: string) {
		super(message);
		this.name = "ServerToolError";
		this.code = code;
	}
}

export {
	SERVER_TOOL_MODES,
	type ServerToolMode,
} from "#core/serverTools.ts";

/** The operator's choice per kind, with the engine the gateway uses when it runs the tool. */
export interface ServerToolsRuntime {
	modes: Partial<Record<ServerToolKind, ServerToolMode>>;
	engines: Partial<Record<ServerToolKind, ServerToolEngine>>;
	/** Most model rounds one request may spend on gateway-run tools. */
	maxRounds: number;
}

export const DEFAULT_SERVER_TOOL_ROUNDS = 8;

export const NO_SERVER_TOOLS: ServerToolsRuntime = {
	modes: {},
	engines: {},
	maxRounds: DEFAULT_SERVER_TOOL_ROUNDS,
};
