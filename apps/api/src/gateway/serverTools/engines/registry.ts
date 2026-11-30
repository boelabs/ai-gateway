import type { ServerToolKind } from "#core/serverTools.ts";
import { e2bCodeExecution } from "./codeExecution.ts";
import type { ServerToolEngine } from "../engine.ts";
import { firecrawlFetch, jinaFetch } from "./webFetch.ts";

import {
	type WebSearchSettings,
	perplexitySearch,
	tavilySearch,
	braveSearch,
	exaSearch,
} from "./webSearch.ts";

/**
 * The external services an operator can configure to run server tools in the gateway, keyed as
 * stored. Each runs one kind of tool with one API key. Web fetch also has a built-in engine that
 * needs no provider at all.
 */
export interface ToolProviderDefinition {
	key: string;
	label: string;
	kind: ServerToolKind;
	/** Runs code a model wrote: configuring it is reserved to the owner, like extensions. */
	ownerOnly: boolean;
	create: (
		apiKey: string,
		settings: WebSearchSettings,
		centsPerCall?: number,
	) => ServerToolEngine;
}

export const TOOL_PROVIDER_DEFINITIONS: readonly ToolProviderDefinition[] = [
	{
		key: "exa",
		label: "Exa",
		kind: "web_search",
		ownerOnly: false,
		create: exaSearch,
	},
	{
		key: "tavily",
		label: "Tavily",
		kind: "web_search",
		ownerOnly: false,
		create: tavilySearch,
	},
	{
		key: "brave",
		label: "Brave Search",
		kind: "web_search",
		ownerOnly: false,
		create: braveSearch,
	},
	{
		key: "perplexity",
		label: "Perplexity Search",
		kind: "web_search",
		ownerOnly: false,
		create: perplexitySearch,
	},
	{
		key: "firecrawl",
		label: "Firecrawl",
		kind: "web_fetch",
		ownerOnly: false,
		create: (apiKey, _settings, cents) => firecrawlFetch(apiKey, cents),
	},
	{
		key: "jina",
		label: "Jina Reader",
		kind: "web_fetch",
		ownerOnly: false,
		create: (apiKey, _settings, cents) => jinaFetch(apiKey, cents),
	},
	{
		key: "e2b",
		label: "E2B",
		kind: "code_execution",
		ownerOnly: true,
		create: (apiKey, _settings, cents) => e2bCodeExecution(apiKey, cents),
	},
];

export const TOOL_PROVIDER_KEYS = TOOL_PROVIDER_DEFINITIONS.map(
	(definition) => definition.key,
);

export function toolProviderDefinition(
	key: string,
): ToolProviderDefinition | undefined {
	return TOOL_PROVIDER_DEFINITIONS.find((definition) => definition.key === key);
}
