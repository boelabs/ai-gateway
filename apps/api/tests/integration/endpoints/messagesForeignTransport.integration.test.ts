import { createDeployment, deleteDeployment } from "#db/repos/deployments.ts";
import { jsonResponse, withStubbedFetch } from "#test-support/fetch.ts";
import { redisAvailable, pgAvailable } from "#test-support/infra.ts";
import { makeOpenAIContractTestApp } from "#test-support/app.ts";
import { messagesHandler } from "#endpoints/messages.ts";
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
	instance.post("/v1/messages", messagesHandler);
});

function send(body: Record<string, unknown>, requestId = randomUUID()) {
	return app.request("/v1/messages", {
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

function kimi(publicModel: string) {
	return createDeployment({
		publicModel,
		adapterKey: "azurefoundry",
		upstreamModel: "Kimi-K3.1-Pro",
		credentials: {
			apiKey: "test-key",
			baseUrl: "https://resource.services.ai.azure.com",
		},
	});
}

/** Claude Code's shape: cached system and turns, metadata, context editing, deferred tools. */
function claudeCodeRequest(model: string) {
	return {
		model,
		max_tokens: 1024,
		system: [
			{
				type: "text",
				text: "You are a coding agent.",
				cache_control: { type: "ephemeral" },
			},
		],
		metadata: { user_id: "user_abc" },
		context_management: {
			edits: [{ type: "clear_thinking_20251015", keep: "all" }],
		},
		tools: [
			{
				name: "Read",
				description: "Read a file",
				input_schema: { type: "object" },
				cache_control: { type: "ephemeral" },
			},
			{ name: "Later", input_schema: { type: "object" }, defer_loading: true },
			{
				type: "tool_search_tool_regex_20251119",
				name: "tool_search_tool_regex",
			},
		],
		messages: [
			{
				role: "user",
				content: [
					{ type: "text", text: "hi", cache_control: { type: "ephemeral" } },
				],
			},
		],
	};
}

const chatCompletion = {
	id: "chat_1",
	created: 1,
	model: "Kimi-K3.1-Pro",
	choices: [
		{
			index: 0,
			message: { role: "assistant", content: "Hello." },
			finish_reason: "stop",
		},
	],
	usage: { prompt_tokens: 20, completion_tokens: 3, total_tokens: 23 },
};

test("a Claude Code request is served by a Chat Completions-only deployment", {
	skip,
}, async () => {
	const row = await kimi(`messages-foreign-${randomUUID()}`);
	try {
		const requestId = randomUUID();
		await withStubbedFetch(
			(input, init) => {
				assert.match(String(input), /\/chat\/completions/u);
				const body = JSON.parse(String(init?.body));
				assert.equal(body.user, "user_abc");
				assert.deepEqual(
					body.tools.map(
						(tool: { function: { name: string } }) => tool.function.name,
					),
					["Read", "Later"],
				);
				assert.equal(JSON.stringify(body).includes("cache_control"), false);
				return jsonResponse(chatCompletion);
			},
			async () => {
				const response = await send(
					claudeCodeRequest(row.publicModel),
					requestId,
				);
				assert.equal(response.status, 200, await response.clone().text());
				const data = (await response.json()) as {
					content: { type: string; text?: string }[];
				};
				assert.equal(data.content[0]?.text, "Hello.");
			},
		);
		const detail = await operation(requestId);
		assert.equal(detail.attempts[0]?.transport, "chat_completions");
		assert.match(
			JSON.stringify(detail),
			/droppedParameters[^\]]*cache_control/u,
		);
	} finally {
		await deleteDeployment(row.id);
	}
});

test("a mixed pool tries the deployment that keeps every Messages feature first", {
	skip,
}, async () => {
	const publicModel = `messages-mixed-${randomUUID()}`;
	const foreign = await kimi(publicModel);
	const native = await createDeployment({
		publicModel,
		adapterKey: "anthropic",
		upstreamModel: "claude-fable-5-2",
		credentials: { apiKey: "sk-ant-test" },
	});
	try {
		const hosts: string[] = [];
		await withStubbedFetch(
			(input) => {
				const url = new URL(String(input));
				hosts.push(url.hostname);
				return url.hostname === "api.anthropic.com"
					? jsonResponse({
							id: "msg_1",
							type: "message",
							role: "assistant",
							model: "claude-fable-5-2",
							content: [{ type: "text", text: "Hello." }],
							stop_reason: "end_turn",
							stop_sequence: null,
							usage: { input_tokens: 20, output_tokens: 3 },
						})
					: jsonResponse(chatCompletion);
			},
			async () => {
				for (let i = 0; i < 6; i++) {
					const response = await send(claudeCodeRequest(publicModel));
					assert.equal(response.status, 200, await response.text());
				}
			},
		);
		assert.deepEqual(new Set(hosts), new Set(["api.anthropic.com"]));
	} finally {
		await deleteDeployment(foreign.id);
		await deleteDeployment(native.id);
	}
});
