import { pdfWorkerPool } from "#files/pdfWorkerPool.ts";
import { providerJson, record, text } from "./http.ts";
import { GatewayError } from "#core/errors.ts";

import {
	type ServerToolEngineContext,
	type ServerToolEngine,
	type ServerToolInput,
	ServerToolError,
} from "../engine.ts";

import {
	DEFAULT_DEPENDENCIES,
	fetchInput,
} from "#files/requestContentInputs.ts";

/** Web fetch engines: one URL in, the page's readable text out. */

/** A page never contributes more than this, whatever `max_content_tokens` allows. */
const MAX_PAGE_CHARACTERS = 100_000;
const MAX_PAGE_BYTES = 10_000_000;
const MAX_PDF_PAGES = 100;
const CHARACTERS_PER_TOKEN = 4;

function contentLimit(context: ServerToolEngineContext): number {
	const tokens = context.tool.maxContentTokens;
	return tokens === undefined
		? MAX_PAGE_CHARACTERS
		: Math.min(MAX_PAGE_CHARACTERS, tokens * CHARACTERS_PER_TOKEN);
}

function assertAllowedDomain(
	url: string,
	context: ServerToolEngineContext,
): void {
	let host: string;
	try {
		host = new URL(url).hostname.toLowerCase();
	} catch {
		throw new ServerToolError("invalid_tool_input", "the URL is not valid");
	}
	const matches = (domain: string) =>
		host === domain.toLowerCase() || host.endsWith(`.${domain.toLowerCase()}`);
	const { allowedDomains, blockedDomains } = context.tool;
	if (allowedDomains?.length && !allowedDomains.some(matches)) {
		throw new ServerToolError(
			"url_not_allowed",
			"the URL is outside the allowed domains",
		);
	}
	if (blockedDomains?.some(matches)) {
		throw new ServerToolError(
			"url_not_allowed",
			"the URL is in a blocked domain",
		);
	}
}

const ENTITIES: Record<string, string> = {
	amp: "&",
	lt: "<",
	gt: ">",
	quot: '"',
	apos: "'",
	nbsp: " ",
};

/** A page's readable text: scripts, styles and markup out, block structure kept as line breaks. */
export function htmlToText(html: string): { title?: string; text: string } {
	const title = /<title[^>]*>([\s\S]*?)<\/title>/iu.exec(html)?.[1]?.trim();
	const body = html
		.replace(
			/<(script|style|noscript|svg|template|head)\b[\s\S]*?<\/\1>/giu,
			" ",
		)
		.replace(/<!--[\s\S]*?-->/gu, " ")
		.replace(
			/<(br|\/p|\/div|\/li|\/h[1-6]|\/tr|\/section|\/article)\b[^>]*>/giu,
			"\n",
		)
		.replace(/<[^>]+>/gu, " ")
		.replace(/&(#x?[0-9a-f]+|[a-z]+);/giu, (entity, code: string) => {
			if (code.startsWith("#")) {
				const value =
					code[1]?.toLowerCase() === "x"
						? Number.parseInt(code.slice(2), 16)
						: Number.parseInt(code.slice(1), 10);
				return Number.isFinite(value) ? String.fromCodePoint(value) : entity;
			}
			return ENTITIES[code.toLowerCase()] ?? entity;
		})
		.replace(/[ \t\f\v]+/gu, " ")
		.replace(/ *\n */gu, "\n")
		.replace(/\n{3,}/gu, "\n\n")
		.trim();
	return { ...(title ? { title } : {}), text: body };
}

function fetchEngine(
	key: string,
	centsPerCall: number | undefined,
	fetchPage: (
		url: string,
		context: ServerToolEngineContext,
	) => Promise<{ title?: string; content: string; mediaType?: string }>,
): ServerToolEngine {
	return {
		kind: "web_fetch",
		key,
		...(centsPerCall === undefined ? {} : { centsPerCall }),
		async run(input: ServerToolInput, context: ServerToolEngineContext) {
			if (input.kind !== "web_fetch") {
				throw new Error(`${key} only fetches`);
			}
			assertAllowedDomain(input.url, context);
			const page = await fetchPage(input.url, context);
			return {
				kind: "web_fetch",
				url: input.url,
				content: page.content.slice(0, contentLimit(context)),
				retrievedAt: new Date().toISOString(),
				...(page.title === undefined ? {} : { title: page.title }),
				...(page.mediaType === undefined ? {} : { mediaType: page.mediaType }),
			};
		},
	};
}

/**
 * The gateway's own fetcher: no credentials, the same SSRF guard as file inputs (public https
 * only, DNS pinned, redirects re-checked, size capped), HTML reduced to text and PDFs read by the
 * same worker pool the file parser uses.
 */
export function builtinWebFetch(): ServerToolEngine {
	return fetchEngine("builtin", undefined, async (url, context) => {
		let file: Awaited<ReturnType<typeof fetchInput>>;
		try {
			file = await fetchInput(
				url,
				context.signal,
				DEFAULT_DEPENDENCIES,
				"file",
				MAX_PAGE_BYTES,
			);
		} catch (error) {
			if (context.signal.aborted) {
				throw error;
			}
			throw new ServerToolError(
				"url_not_accessible",
				GatewayError.is(error)
					? error.publicMessage
					: "the URL could not be fetched",
			);
		}
		const mediaType = file.mimeType;
		if (mediaType === "application/pdf") {
			const result = await pdfWorkerPool().run(
				{
					bytes: file.bytes,
					maxCharacters: MAX_PAGE_CHARACTERS,
					maxPages: MAX_PDF_PAGES,
				},
				context.signal,
			);
			if (!result.ok) {
				throw new ServerToolError("unsupported_content_type", result.message);
			}
			return { content: result.text, mediaType };
		}
		const raw = new TextDecoder().decode(file.bytes);
		if (mediaType.includes("html")) {
			const page = htmlToText(raw);
			return { ...page, content: page.text, mediaType };
		}
		if (
			mediaType.startsWith("text/") ||
			mediaType.includes("json") ||
			mediaType.includes("xml")
		) {
			return { content: raw, mediaType };
		}
		throw new ServerToolError(
			"unsupported_content_type",
			`${mediaType} pages cannot be read as text`,
		);
	});
}

export function firecrawlFetch(
	apiKey: string,
	centsPerCall?: number,
): ServerToolEngine {
	return fetchEngine("firecrawl", centsPerCall, async (url, { signal }) => {
		const data = record(
			record(
				await providerJson(
					"https://api.firecrawl.dev/v2/scrape",
					{
						method: "POST",
						headers: { authorization: `Bearer ${apiKey}` },
						body: { url, formats: ["markdown"], onlyMainContent: true },
					},
					signal,
				),
			).data,
		);
		const title = text(record(data.metadata).title);
		return {
			content: text(data.markdown) ?? "",
			mediaType: "text/markdown",
			...(title === undefined ? {} : { title }),
		};
	});
}

export function jinaFetch(
	apiKey: string,
	centsPerCall?: number,
): ServerToolEngine {
	return fetchEngine("jina", centsPerCall, async (url, { signal }) => {
		const data = record(
			record(
				await providerJson(
					`https://r.jina.ai/${url}`,
					{ method: "GET", headers: { authorization: `Bearer ${apiKey}` } },
					signal,
				),
			).data,
		);
		const title = text(data.title);
		return {
			content: text(data.content) ?? "",
			mediaType: "text/markdown",
			...(title === undefined ? {} : { title }),
		};
	});
}
