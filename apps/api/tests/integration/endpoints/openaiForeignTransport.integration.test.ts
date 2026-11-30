import { createDeployment, deleteDeployment } from "#db/repos/deployments.ts";
import { jsonResponse, withStubbedFetch } from "#test-support/fetch.ts";
import { redisAvailable, pgAvailable } from "#test-support/infra.ts";
import { makeOpenAIContractTestApp } from "#test-support/app.ts";
import { chatCompletionsHandler } from "#endpoints/chat.ts";
import { responsesHandler } from "#endpoints/responses.ts";
import { eventually } from "#test-support/wait.ts";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { env } from "#config/env.ts";
import { test } from "node:test";

import {
	getOperationDetail,
	listOperationsPage,
} from "#db/repos/operations.ts";

import "#adapters/index.ts";

const skip =
	(await pgAvailable()) && (await redisAvailable())
		? false
		: "Postgres/Redis unavailable";
const app = makeOpenAIContractTestApp((instance) => {
	instance.post("/v1/chat/completions", chatCompletionsHandler);
	instance.post("/v1/responses", responsesHandler);
});

function send(
	path: string,
	body: Record<string, unknown>,
	requestId = randomUUID(),
) {
	return app.request(path, {
		method: "POST",
		headers: {
			authorization: `Bearer ${env.MASTER_KEY}`,
			"content-type": "application/json",
			"x-request-id": requestId,
		},
		body: JSON.stringify(body),
	});
}

async function operation(requestId: string) {
	return eventually(
		async () => {
			const { rows } = await listOperationsPage({
				limit: 1,
				offset: 0,
				requestId,
			});
			const [row] = rows;
			const detail = row ? await getOperationDetail(row.id) : null;
			return detail?.lifecycleState === "finished" ? detail : null;
		},
		{ description: `operation ${requestId}` },
	);
}

test("a Chat Completions request with web search and logprobs is served by Anthropic", {
	skip,
}, async () => {
	const row = await createDeployment({
		publicModel: `openai-foreign-${randomUUID()}`,
		adapterKey: "anthropic",
		upstreamModel: "claude-fable-5-2",
		credentials: { apiKey: "sk-ant-test" },
	});
	try {
		const requestId = randomUUID();
		await withStubbedFetch(
			(input, init) => {
				assert.equal(new URL(String(input)).hostname, "api.anthropic.com");
				const body = JSON.parse(String(init?.body));
				assert.deepEqual(body.tools, [
					{ type: "web_search_20250305", name: "web_search" },
				]);
				return jsonResponse({
					id: "msg_1",
					type: "message",
					role: "assistant",
					model: "claude-fable-5-2",
					content: [{ type: "text", text: "Found it." }],
					stop_reason: "end_turn",
					stop_sequence: null,
					usage: { input_tokens: 20, output_tokens: 3 },
				});
			},
			async () => {
				const response = await send(
					"/v1/chat/completions",
					{
						model: row.publicModel,
						messages: [{ role: "user", content: "Search bun" }],
						logprobs: true,
						web_search_options: {},
					},
					requestId,
				);
				assert.equal(response.status, 200, await response.clone().text());
				const data = (await response.json()) as {
					choices: { message: { content: string } }[];
				};
				assert.equal(data.choices[0]?.message.content, "Found it.");
			},
		);
		const detail = await operation(requestId);
		assert.equal(detail.attempts[0]?.transport, "messages");
		assert.match(JSON.stringify(detail), /droppedParameters[^\]]*logprobs/u);
	} finally {
		await deleteDeployment(row.id);
	}
});

test("a Responses request with hosted tools is served by a Chat Completions deployment", {
	skip,
}, async () => {
	const row = await createDeployment({
		publicModel: `openai-foreign-${randomUUID()}`,
		adapterKey: "azurefoundry",
		upstreamModel: "Kimi-K3.1-Pro",
		credentials: {
			apiKey: "test-key",
			baseUrl: "https://resource.services.ai.azure.com",
		},
	});
	try {
		await withStubbedFetch(
			(input, init) => {
				assert.match(String(input), /\/chat\/completions/u);
				const body = JSON.parse(String(init?.body));
				assert.equal(body.logprobs, true);
				assert.equal(body.top_logprobs, 2);
				// Kimi cannot search and no search provider is configured: the search is dropped
				// (recorded as server_tools.web_search) rather than sent where nothing runs it.
				assert.equal(body.web_search_options, undefined);
				assert.ok(
					body.messages.some(
						(message: { content: unknown }) =>
							typeof message.content === "string" &&
							message.content.startsWith("[Called web_search"),
					),
				);
				return jsonResponse({
					id: "chat_1",
					created: 1,
					model: "Kimi-K3.1-Pro",
					choices: [
						{
							index: 0,
							message: { role: "assistant", content: "Bun is fast." },
							finish_reason: "stop",
						},
					],
					usage: { prompt_tokens: 20, completion_tokens: 3, total_tokens: 23 },
				});
			},
			async () => {
				const response = await send("/v1/responses", {
					model: row.publicModel,
					top_logprobs: 2,
					tools: [{ type: "web_search" }],
					input: [
						{ role: "user", content: "Search bun" },
						{
							type: "web_search_call",
							id: "ws_1",
							status: "completed",
							action: { type: "search", query: "bun" },
						},
						{ role: "user", content: "Summarize" },
					],
				});
				assert.equal(response.status, 200, await response.clone().text());
				assert.match(await response.text(), /Bun is fast\./u);
			},
		);
	} finally {
		await deleteDeployment(row.id);
	}
});
