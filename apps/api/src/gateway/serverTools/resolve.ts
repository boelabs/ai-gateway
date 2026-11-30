import type { DeploymentCandidate } from "#gateway/deploymentCandidates.ts";
import type { CanonicalChatRequest } from "#core/canonical.ts";
import { supportedParameterNames } from "#catalog/parameters.ts";
import type { UpstreamTransport } from "#core/transport.ts";

import {
	anthropicServerToolKind,
	serverToolFromResponses,
} from "#contracts/serverTools.ts";

import type { CanonicalServerTool, ServerToolKind } from "#core/serverTools.ts";

import type {
	ServerToolsRuntime,
	ServerToolEngine,
	ServerToolMode,
} from "./engine.ts";

type Tool = NonNullable<CanonicalChatRequest["tools"]>[number];

/** A server tool the gateway runs for this request, under the function name the model sees. */
export interface GatewayServerTool {
	tool: CanonicalServerTool;
	functionName: string;
	engine: ServerToolEngine;
}

export interface ServerToolResolution {
	request: CanonicalChatRequest;
	/** Server tools neither the provider nor the gateway can run here, as public parameter names. */
	lost: string[];
	gateway: GatewayServerTool[];
}

/** The server tools a candidate's provider runs itself on this transport. */
export function nativeServerToolKinds(
	candidate: Pick<DeploymentCandidate, "adapter" | "meta">,
	transport: UpstreamTransport,
): ReadonlySet<ServerToolKind> {
	const kinds = new Set(candidate.adapter.serverTools?.[transport] ?? []);
	// On Chat Completions only the search models search; the catalog says which ones they are.
	if (
		transport === "chat_completions" &&
		kinds.has("web_search") &&
		!supportedParameterNames(candidate.meta).includes("web_search_options")
	) {
		kinds.delete("web_search");
	}
	return kinds;
}

const FUNCTION_SCHEMAS: Record<
	ServerToolKind,
	{ description: string; parameters: Record<string, unknown> }
> = {
	web_search: {
		description:
			"Search the web. Returns the title, URL, date and a snippet of each relevant page. Use it for current events and facts you are not sure of.",
		parameters: {
			type: "object",
			properties: {
				query: { type: "string", description: "The search query." },
			},
			required: ["query"],
			additionalProperties: false,
		},
	},
	web_fetch: {
		description:
			"Fetch a public web page or PDF by its URL and return its text. Use it to read a page in full.",
		parameters: {
			type: "object",
			properties: {
				url: { type: "string", description: "The https URL to fetch." },
			},
			required: ["url"],
			additionalProperties: false,
		},
	},
	code_execution: {
		description:
			"Run Python code in an isolated sandbox and return its standard output, standard error and exit code.",
		parameters: {
			type: "object",
			properties: {
				code: { type: "string", description: "The Python code to run." },
			},
			required: ["code"],
			additionalProperties: false,
		},
	},
};

function functionName(base: string, taken: Set<string>): string {
	let name = base;
	for (let suffix = 2; taken.has(name); suffix++) {
		name = `${base}_${suffix}`;
	}
	taken.add(name);
	return name;
}

function functionTool(gateway: GatewayServerTool): Tool {
	const schema = FUNCTION_SCHEMAS[gateway.tool.kind];
	return {
		name: gateway.functionName,
		description: schema.description,
		parameters: structuredClone(schema.parameters),
	};
}

/**
 * Where each server tool of the request runs on this candidate: natively (the adapter renders it
 * in the provider's form), in the gateway (the model gets a function tool and the gateway runs it),
 * or nowhere (lost under the parameter policy). The operator's mode per kind orders the first two.
 * Client tools are never touched: only the typed server tools of each wire are server tools, so a
 * client function called `web_search` stays the client's, and the gateway's own function takes
 * another name.
 */
export function resolveServerTools(
	req: CanonicalChatRequest,
	candidate: Pick<DeploymentCandidate, "adapter" | "meta">,
	transport: UpstreamTransport,
	runtime: ServerToolsRuntime,
): ServerToolResolution {
	const tools = req.serverTools ?? [];
	if (tools.length === 0) {
		return { request: req, lost: [], gateway: [] };
	}
	const native = nativeServerToolKinds(candidate, transport);
	const taken = new Set((req.tools ?? []).map((tool) => tool.name));
	const kept: CanonicalServerTool[] = [];
	const gateway: GatewayServerTool[] = [];
	const lost = new Set<string>();
	for (const tool of tools) {
		const mode: ServerToolMode = runtime.modes[tool.kind] ?? "native_first";
		const engine = runtime.engines[tool.kind];
		const canNative = native.has(tool.kind) && mode !== "gateway_only";
		const canGateway =
			engine !== undefined &&
			mode !== "native_only" &&
			mode !== "off" &&
			(req.n ?? 1) === 1;
		if (mode !== "off" && canNative) {
			kept.push(tool);
		} else if (canGateway) {
			gateway.push({
				tool,
				functionName: functionName(tool.name, taken),
				engine,
			});
		} else {
			lost.add(`server_tools.${tool.kind}`);
		}
	}
	if (kept.length === tools.length) {
		return { request: req, lost: [], gateway: [] };
	}
	const nativeKinds = new Set(kept.map((tool) => tool.kind));
	const next: CanonicalChatRequest = { ...req };
	if (kept.length > 0) {
		next.serverTools = kept;
	} else {
		delete next.serverTools;
	}
	const functions = gateway.map(functionTool);
	if (functions.length > 0) {
		next.tools = [...(req.tools ?? []), ...functions];
	}
	withoutNativeDefinitions(next, nativeKinds, functions);
	return { request: next, lost: [...lost].sort(), gateway };
}

/**
 * The wire-native copies of server tools that are no longer native here, removed from the raw
 * carriers a transport sends as written, with the gateway's functions added in that wire's form.
 */
function withoutNativeDefinitions(
	req: CanonicalChatRequest,
	nativeKinds: ReadonlySet<ServerToolKind>,
	functions: Tool[],
): void {
	const messagesRaw = req.messagesTransport?.rawTools;
	if (messagesRaw !== undefined) {
		req.messagesTransport = {
			...req.messagesTransport,
			rawTools: [
				...messagesRaw.filter((raw) => {
					const kind = anthropicServerToolKind(raw.type);
					return kind === undefined || nativeKinds.has(kind);
				}),
				...functions.map((tool) => ({
					name: tool.name,
					...(tool.description === undefined
						? {}
						: { description: tool.description }),
					input_schema: tool.parameters,
				})),
			],
		};
	}
	const responsesRaw = req.responsesTransport?.rawTools;
	if (responsesRaw !== undefined) {
		req.responsesTransport = {
			...req.responsesTransport,
			rawTools: [
				...responsesRaw.filter((raw) => {
					const kind = serverToolFromResponses(raw)?.kind;
					return kind === undefined || nativeKinds.has(kind);
				}),
				...functions.map((tool) => ({
					type: "function",
					name: tool.name,
					...(tool.description === undefined
						? {}
						: { description: tool.description }),
					parameters: tool.parameters,
				})),
			],
		};
	}
	if (
		req.chatTransport?.webSearchOptions !== undefined &&
		!nativeKinds.has("web_search")
	) {
		const { webSearchOptions: _, ...chat } = req.chatTransport;
		if (Object.keys(chat).length > 0) {
			req.chatTransport = chat;
		} else {
			delete req.chatTransport;
		}
	}
}
