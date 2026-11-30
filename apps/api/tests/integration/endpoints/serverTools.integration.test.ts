import { createDeployment, deleteDeployment } from "#db/repos/deployments.ts";
import { jsonResponse, withStubbedFetch } from "#test-support/fetch.ts";
import { redisAvailable, pgAvailable } from "#test-support/infra.ts";
import { messagesHandler } from "#endpoints/messages.ts";
import { eventually } from "#test-support/wait.ts";
import { adminApp } from "#admin/index.ts";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";
import { env } from "#config/env.ts";
import { test } from "node:test";

import {
	makeOpenAIContractTestApp,
	makeGatewayTestApp,
} from "#test-support/app.ts";

import {
	getOperationDetail,
	listOperationsPage,
} from "#db/repos/operations.ts";

import "#adapters/index.ts";

const skip =
	(await pgAvailable()) && (await redisAvailable())
		? false
		: "Postgres/Redis unavailable";

const admin = makeGatewayTestApp((routes) => {
	routes.route("/admin", adminApp);
});
const gateway = makeOpenAIContractTestApp((routes) => {
	routes.post("/v1/messages", messagesHandler);
});

function call(
	method: string,
	path: string,
	body?: unknown,
	requestId?: string,
) {
	return (path.startsWith("/v1/") ? gateway : admin).request(path, {
		method,
		headers: {
			authorization: `Bearer ${env.MASTER_KEY}`,
			...(requestId === undefined ? {} : { "x-request-id": requestId }),
			...(body === undefined ? {} : { "content-type": "application/json" }),
		},
		...(body === undefined ? {} : { body: JSON.stringify(body) }),
	});
}

async function data<T>(response: Response): Promise<T> {
	return ((await response.json()) as { data: T }).data;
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

test("tool providers are write-only, validated, and owned by the right permission", {
	skip,
}, async () => {
	const apiKey = `exa-${randomUUID()}`;
	const created = await call("POST", "/admin/tool-providers", {
		name: `Exa ${randomUUID()}`,
		providerKey: "exa",
		apiKey,
		centsPerCall: 0.7,
	});
	assert.equal(created.status, 201, await created.clone().text());
	const provider = await data<{
		id: string;
		kind: string;
		hint: { apiKey?: string };
	}>(created);
	try {
		assert.equal(provider.kind, "web_search");
		assert.equal(provider.hint.apiKey, apiKey.slice(-4));
		assert.ok(!JSON.stringify(provider).includes(apiKey));
		// A kind may only point at a provider of that kind.
		const wrongKind = await call("PUT", "/admin/router-settings", {
			serverTools: { code_execution: { providerId: provider.id } },
		});
		assert.equal(wrongKind.status, 400);
		const types = await data<Array<{ key: string; ownerOnly: boolean }>>(
			await call("GET", "/admin/tool-providers/types"),
		);
		assert.equal(types.find((type) => type.key === "e2b")?.ownerOnly, true);
	} finally {
		assert.equal(
			(await call("DELETE", `/admin/tool-providers/${provider.id}`)).status,
			204,
		);
	}
});

test("Claude Code's WebSearch on Kimi: the gateway searches with Exa and answers in Anthropic's blocks", {
	skip,
}, async () => {
	const exa = await data<{ id: string }>(
		await call("POST", "/admin/tool-providers", {
			name: `Exa ${randomUUID()}`,
			providerKey: "exa",
			apiKey: "exa-test-key",
			centsPerCall: 0.7,
		}),
	);
	const deployment = await createDeployment({
		publicModel: `server-tools-${randomUUID()}`,
		adapterKey: "azurefoundry",
		upstreamModel: "Kimi-K3.1-Pro",
		credentials: {
			apiKey: "test-key",
			baseUrl: "https://resource.services.ai.azure.com",
		},
	});
	try {
		const settings = await call("PUT", "/admin/router-settings", {
			serverTools: { web_search: { providerId: exa.id } },
		});
		assert.equal(settings.status, 200, await settings.clone().text());
		let round = 0;
		const requestId = randomUUID();
		await withStubbedFetch(
			(input, init) => {
				const url = String(input);
				if (url === "https://api.exa.ai/search") {
					assert.equal(JSON.parse(String(init?.body)).query, "bun runtime");
					return jsonResponse({
						results: [
							{ url: "https://bun.sh", title: "Bun", highlights: ["fast"] },
						],
					});
				}
				assert.match(url, /\/chat\/completions/u);
				const body = JSON.parse(String(init?.body));
				round++;
				if (round === 1) {
					assert.deepEqual(
						body.tools.map(
							(tool: { function: { name: string } }) => tool.function.name,
						),
						["web_search"],
					);
					return jsonResponse({
						id: "c1",
						created: 1,
						model: "Kimi-K3.1-Pro",
						choices: [
							{
								index: 0,
								finish_reason: "tool_calls",
								message: {
									role: "assistant",
									content: null,
									tool_calls: [
										{
											id: "call_1",
											type: "function",
											function: {
												name: "web_search",
												arguments: '{"query":"bun runtime"}',
											},
										},
									],
								},
							},
						],
						usage: {
							prompt_tokens: 20,
							completion_tokens: 5,
							total_tokens: 25,
						},
					});
				}
				const toolMessage = body.messages.at(-1);
				assert.equal(toolMessage.role, "tool");
				assert.match(toolMessage.content, /https:\/\/bun\.sh/u);
				return jsonResponse({
					id: "c2",
					created: 1,
					model: "Kimi-K3.1-Pro",
					choices: [
						{
							index: 0,
							finish_reason: "stop",
							message: { role: "assistant", content: "Bun is a fast runtime." },
						},
					],
					usage: { prompt_tokens: 40, completion_tokens: 6, total_tokens: 46 },
				});
			},
			async () => {
				const response = await call(
					"POST",
					"/v1/messages",
					{
						model: deployment.publicModel,
						max_tokens: 512,
						messages: [{ role: "user", content: "Search: what is Bun?" }],
						tools: [
							{ type: "web_search_20250305", name: "web_search", max_uses: 3 },
						],
					},
					requestId,
				);
				assert.equal(response.status, 200, await response.clone().text());
				const message = (await response.json()) as {
					content: Array<{
						type: string;
						text?: string;
						content?: Array<{ url: string }>;
					}>;
					usage: { server_tool_use?: { web_search_requests?: number } };
				};
				assert.deepEqual(
					message.content.map((block) => block.type),
					["server_tool_use", "web_search_tool_result", "text"],
				);
				assert.equal(message.content[1]?.content?.[0]?.url, "https://bun.sh");
				assert.equal(message.content[2]?.text, "Bun is a fast runtime.");
				assert.equal(message.usage.server_tool_use?.web_search_requests, 1);
			},
		);
		assert.equal(round, 2);
		const detail = await operation(requestId);
		assert.equal(detail.attempts.length, 1);
		assert.equal(detail.promptTokens, 60);
	} finally {
		await call("PUT", "/admin/router-settings", { serverTools: {} });
		await deleteDeployment(deployment.id);
		await call("DELETE", `/admin/tool-providers/${exa.id}`);
	}
});
