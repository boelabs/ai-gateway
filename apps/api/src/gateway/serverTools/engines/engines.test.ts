import { jsonResponse, withStubbedFetch } from "#test-support/fetch.ts";
import { builtinWebFetch, htmlToText } from "./webFetch.ts";
import { braveSearch, exaSearch } from "./webSearch.ts";
import { e2bCodeExecution } from "./codeExecution.ts";
import type { CanonicalServerTool } from "#core/serverTools.ts";
import { ServerToolError } from "../engine.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

function context(tool: Partial<CanonicalServerTool> = {}) {
	return {
		tool: { kind: "web_search" as const, name: "web_search", ...tool },
		signal: new AbortController().signal,
	};
}

test("Exa: domain filters reach the request and highlights become snippets", async () => {
	const sources = await withStubbedFetch(
		(input, init) => {
			assert.equal(String(input), "https://api.exa.ai/search");
			const headers = new Headers(init?.headers);
			assert.equal(headers.get("x-api-key"), "exa-key");
			const body = JSON.parse(String(init?.body));
			assert.equal(body.query, "bun");
			assert.deepEqual(body.includeDomains, ["bun.sh"]);
			return jsonResponse({
				results: [
					{
						url: "https://bun.sh",
						title: "Bun",
						highlights: ["fast", "runtime"],
						publishedDate: "2026-01-01",
					},
					{ title: "no url" },
				],
			});
		},
		() =>
			exaSearch("exa-key", { maxResults: 3 }).run(
				{ kind: "web_search", query: "bun" },
				context({ allowedDomains: ["bun.sh"] }),
			),
	);
	assert.deepEqual(sources, {
		kind: "web_search",
		sources: [
			{
				url: "https://bun.sh",
				title: "Bun",
				snippet: "fast … runtime",
				publishedAt: "2026-01-01",
			},
		],
	});
});

test("Brave filters domains with query operators; a 429 reaches the model as too_many_requests", async () => {
	await withStubbedFetch(
		(input) => {
			const url = new URL(String(input));
			assert.equal(
				url.searchParams.get("q"),
				"bun (site:bun.sh) -site:spam.com",
			);
			return jsonResponse({}, 429);
		},
		async () => {
			await assert.rejects(
				braveSearch("k", {}).run(
					{ kind: "web_search", query: "bun" },
					context({ allowedDomains: ["bun.sh"], blockedDomains: ["spam.com"] }),
				),
				(error) =>
					error instanceof ServerToolError &&
					error.code === "too_many_requests",
			);
		},
	);
});

test("the built-in fetcher refuses private addresses and domains outside the allowed list", async () => {
	const engine = builtinWebFetch();
	await assert.rejects(
		engine.run(
			{ kind: "web_fetch", url: "https://localhost/admin" },
			context({ kind: "web_fetch", name: "web_fetch" }),
		),
		(error) =>
			error instanceof ServerToolError && error.code === "url_not_accessible",
	);
	await assert.rejects(
		engine.run(
			{ kind: "web_fetch", url: "https://example.com" },
			context({
				kind: "web_fetch",
				name: "web_fetch",
				allowedDomains: ["bun.sh"],
			}),
		),
		(error) =>
			error instanceof ServerToolError && error.code === "url_not_allowed",
	);
});

test("HTML becomes readable text without scripts or markup", () => {
	assert.deepEqual(
		htmlToText(
			"<html><head><title>Bun</title><style>x{}</style></head><body><script>bad()</script><h1>Fast</h1><p>A &amp; B&#33;</p></body></html>",
		),
		{ title: "Bun", text: "Fast\nA & B!" },
	);
});

test("E2B: one sandbox per call, created without internet, read as NDJSON, then deleted", async () => {
	const calls: string[] = [];
	const result = await withStubbedFetch(
		(input, init) => {
			const url = String(input);
			calls.push(`${init?.method} ${url}`);
			if (url === "https://api.e2b.app/v2/sandboxes") {
				const body = JSON.parse(String(init?.body));
				assert.equal(body.allow_internet_access, false);
				assert.equal(body.templateID, "code-interpreter-v1");
				return jsonResponse({ sandboxID: "sbx1", envdAccessToken: "tok" });
			}
			if (url === "https://sandbox.e2b.app/execute") {
				const headers = new Headers(init?.headers);
				assert.equal(headers.get("e2b-sandbox-id"), "sbx1");
				assert.equal(headers.get("x-access-token"), "tok");
				return new Response(
					[
						JSON.stringify({ type: "stdout", text: "2\n" }),
						JSON.stringify({ type: "error", name: "ValueError", value: "bad" }),
					].join("\n"),
				);
			}
			return new Response(null, { status: 204 });
		},
		() =>
			e2bCodeExecution("e2b-key").run(
				{ kind: "code_execution", code: "print(1+1)" },
				context({ kind: "code_execution", name: "code_execution" }),
			),
	);
	assert.deepEqual(result, {
		kind: "code_execution",
		stdout: "2\n",
		stderr: "ValueError: bad",
		exitCode: 1,
	});
	assert.deepEqual(calls, [
		"POST https://api.e2b.app/v2/sandboxes",
		"POST https://sandbox.e2b.app/execute",
		"DELETE https://api.e2b.app/sandboxes/sbx1",
	]);
});
