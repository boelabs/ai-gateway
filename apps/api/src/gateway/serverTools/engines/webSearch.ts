import type { ServerToolSource } from "#core/serverTools.ts";
import { list, providerJson, record, text } from "./http.ts";

import type {
	ServerToolEngineContext,
	ServerToolEngine,
	ServerToolInput,
} from "../engine.ts";

/** Web search engines: one query in, ranked pages (title, URL, date, snippet) out. */

export interface WebSearchSettings {
	/** Pages per search; providers cap it at 10-20. */
	maxResults?: number | undefined;
}

const DEFAULT_RESULTS = 8;
const SNIPPET_CHARACTERS = 1000;

function snippet(value: string | undefined): string | undefined {
	return value === undefined ? undefined : value.slice(0, SNIPPET_CHARACTERS);
}

function source(
	url: unknown,
	title: unknown,
	body: unknown,
	date: unknown,
): ServerToolSource[] {
	const href = text(url);
	if (href === undefined) {
		return [];
	}
	const out: ServerToolSource = { url: href };
	const name = text(title);
	if (name !== undefined) {
		out.title = name;
	}
	const summary = snippet(text(body));
	if (summary !== undefined) {
		out.snippet = summary;
	}
	const published = text(date);
	if (published !== undefined) {
		out.publishedAt = published;
	}
	return [out];
}

function searchEngine(
	key: string,
	centsPerCall: number | undefined,
	search: (
		query: string,
		context: ServerToolEngineContext,
	) => Promise<ServerToolSource[]>,
): ServerToolEngine {
	return {
		kind: "web_search",
		key,
		...(centsPerCall === undefined ? {} : { centsPerCall }),
		async run(input: ServerToolInput, context: ServerToolEngineContext) {
			if (input.kind !== "web_search") {
				throw new Error(`${key} only searches`);
			}
			return {
				kind: "web_search",
				sources: await search(input.query, context),
			};
		},
	};
}

export function exaSearch(
	apiKey: string,
	settings: WebSearchSettings,
	centsPerCall?: number,
): ServerToolEngine {
	return searchEngine("exa", centsPerCall, async (query, { tool, signal }) => {
		const data = record(
			await providerJson(
				"https://api.exa.ai/search",
				{
					method: "POST",
					headers: { "x-api-key": apiKey },
					body: {
						query,
						type: "auto",
						numResults: settings.maxResults ?? DEFAULT_RESULTS,
						contents: { highlights: true },
						...(tool.allowedDomains?.length
							? { includeDomains: tool.allowedDomains }
							: {}),
						...(tool.blockedDomains?.length
							? { excludeDomains: tool.blockedDomains }
							: {}),
					},
				},
				signal,
			),
		);
		return list(data.results).flatMap((result) =>
			source(
				result.url,
				result.title,
				Array.isArray(result.highlights)
					? result.highlights
							.filter((item) => typeof item === "string")
							.join(" … ")
					: result.text,
				result.publishedDate,
			),
		);
	});
}

export function tavilySearch(
	apiKey: string,
	settings: WebSearchSettings,
	centsPerCall?: number,
): ServerToolEngine {
	return searchEngine(
		"tavily",
		centsPerCall,
		async (query, { tool, signal }) => {
			const data = record(
				await providerJson(
					"https://api.tavily.com/search",
					{
						method: "POST",
						headers: { authorization: `Bearer ${apiKey}` },
						body: {
							query,
							search_depth: "basic",
							max_results: settings.maxResults ?? DEFAULT_RESULTS,
							...(tool.allowedDomains?.length
								? { include_domains: tool.allowedDomains }
								: {}),
							...(tool.blockedDomains?.length
								? { exclude_domains: tool.blockedDomains }
								: {}),
						},
					},
					signal,
				),
			);
			return list(data.results).flatMap((result) =>
				source(result.url, result.title, result.content, result.published_date),
			);
		},
	);
}

/** Brave filters by domain only through its query operators. */
function braveQuery(
	query: string,
	allowed: readonly string[] | undefined,
	blocked: readonly string[] | undefined,
): string {
	const sites = allowed?.length
		? ` (${allowed.map((domain) => `site:${domain}`).join(" OR ")})`
		: "";
	const exclusions = (blocked ?? [])
		.map((domain) => ` -site:${domain}`)
		.join("");
	return `${query}${sites}${exclusions}`;
}

export function braveSearch(
	apiKey: string,
	settings: WebSearchSettings,
	centsPerCall?: number,
): ServerToolEngine {
	return searchEngine(
		"brave",
		centsPerCall,
		async (query, { tool, signal }) => {
			const url = new URL("https://api.search.brave.com/res/v1/web/search");
			url.searchParams.set(
				"q",
				braveQuery(query, tool.allowedDomains, tool.blockedDomains),
			);
			url.searchParams.set(
				"count",
				String(Math.min(20, settings.maxResults ?? DEFAULT_RESULTS)),
			);
			if (tool.userLocation?.country) {
				url.searchParams.set("country", tool.userLocation.country);
			}
			const data = record(
				await providerJson(
					url.href,
					{ method: "GET", headers: { "x-subscription-token": apiKey } },
					signal,
				),
			);
			return list(record(data.web).results).flatMap((result) =>
				source(
					result.url,
					result.title,
					result.description,
					result.page_age ?? result.age,
				),
			);
		},
	);
}

export function perplexitySearch(
	apiKey: string,
	settings: WebSearchSettings,
	centsPerCall?: number,
): ServerToolEngine {
	return searchEngine(
		"perplexity",
		centsPerCall,
		async (query, { tool, signal }) => {
			const domains = [
				...(tool.allowedDomains ?? []),
				...(tool.blockedDomains ?? []).map((domain) => `-${domain}`),
			];
			const data = record(
				await providerJson(
					"https://api.perplexity.ai/search",
					{
						method: "POST",
						headers: { authorization: `Bearer ${apiKey}` },
						body: {
							query,
							max_results: Math.min(20, settings.maxResults ?? DEFAULT_RESULTS),
							...(domains.length > 0 ? { search_domain_filter: domains } : {}),
						},
					},
					signal,
				),
			);
			return list(data.results).flatMap((result) =>
				source(result.url, result.title, result.snippet, result.date),
			);
		},
	);
}
