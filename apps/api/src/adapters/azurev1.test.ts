import type { CanonicalEmbeddingsRequest } from "#core/embeddings.ts";
import type { CanonicalChatRequest } from "#core/canonical.ts";
import { azurefoundryAdapter } from "./azurefoundry/index.ts";
import { azureopenaiAdapter } from "./azureopenai/index.ts";
import { jsonBody, must } from "#test-support/adapters.ts";
import { normalizeAzurev1BaseUrl } from "./azurev1.ts";
import type { AdapterContext } from "./types.ts";
import { GatewayError } from "#core/errors.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

const request: CanonicalChatRequest = {
	callType: "chat",
	model: "public-model",
	messages: [{ role: "user", content: "hello" }],
	stream: false,
	maxTokens: 256,
};

const embeddingsRequest: CanonicalEmbeddingsRequest = {
	model: "embed",
	input: ["hello", "world"],
	encodingFormat: "float",
	dimensions: 512,
};

function context(
	transport: AdapterContext["transport"],
	model: string,
): AdapterContext {
	return {
		upstreamModel: model,
		transport,
		credentials: {
			apiKey: "azure-secret",
			baseUrl: "https://omni-resource.openai.azure.com",
		},
		meta: {
			capabilities: {
				tools: true,
				strictTools: true,
				vision: true,
				reasoning: false,
				structuredOutputs: true,
			},
		},
		requestId: "azure-test",
	};
}

test("azureopenai: uses /openai/v1/responses, api-key, and deployment=model", () => {
	const built = must(azureopenaiAdapter, "chat").buildRequest(
		request,
		context("responses", "gpt-5.4"),
	);
	assert.equal(
		built.url,
		"https://omni-resource.openai.azure.com/openai/v1/responses",
	);
	assert.equal(built.headers["api-key"], "azure-secret");
	assert.equal(built.headers.authorization, undefined);
	const body = jsonBody(built);
	assert.equal(body.model, "gpt-5.4");
	assert.equal(body.max_output_tokens, 256);
});

test("azureopenai: strict tools use native schemas and disable parallel calls", () => {
	const strictRequest: CanonicalChatRequest = {
		...request,
		tools: [
			{
				name: "lookup",
				strict: true,
				parameters: {
					type: "object",
					properties: { id: { type: "string" } },
					required: ["id"],
					additionalProperties: false,
				},
			},
		],
	};

	for (const transport of ["chat_completions", "responses"] as const) {
		const built = must(azureopenaiAdapter, "chat").buildRequest(
			strictRequest,
			context(transport, "gpt-5.4"),
		);
		const body = jsonBody(built);
		assert.equal(body.parallel_tool_calls, false);
		assert.equal(
			transport === "responses"
				? body.tools[0].strict
				: body.tools[0].function.strict,
			true,
		);
	}

	assert.throws(
		() =>
			must(azureopenaiAdapter, "chat").buildRequest(
				{ ...strictRequest, parallelToolCalls: true },
				context("responses", "gpt-5.4"),
			),
		(error) =>
			GatewayError.is(error) &&
			error.code === "strict_tools_parallel_conflict" &&
			error.param === "parallel_tool_calls",
	);
});

test("azureopenai: uses /openai/v1/embeddings, api-key, and OpenAI body", () => {
	const handler = azureopenaiAdapter.embeddings;
	assert.ok(handler);
	const built = handler.buildRequest(
		embeddingsRequest,
		context("embeddings", "text-embedding-3-small"),
	);
	assert.equal(
		built.url,
		"https://omni-resource.openai.azure.com/openai/v1/embeddings",
	);
	assert.equal(built.headers["api-key"], "azure-secret");
	assert.equal(built.headers.authorization, undefined);
	const body = jsonBody(built);
	assert.deepEqual(body, {
		model: "text-embedding-3-small",
		input: ["hello", "world"],
		encoding_format: "float",
		dimensions: 512,
	});
});

test("azurefoundry: uses modern Chat Completions and max_completion_tokens", () => {
	const built = must(azurefoundryAdapter, "chat").buildRequest(request, {
		...context("chat_completions", "DeepSeek-V3.1"),
		credentials: {
			apiKey: "azure-secret",
			baseUrl: "https://omni-resource.services.ai.azure.com/openai/v1/",
		},
	});
	assert.equal(
		built.url,
		"https://omni-resource.services.ai.azure.com/openai/v1/chat/completions",
	);
	assert.equal(built.headers["api-key"], "azure-secret");
	const body = jsonBody(built);
	assert.equal(body.model, "DeepSeek-V3.1");
	assert.equal(body.max_completion_tokens, 256);
	assert.equal(body.max_tokens, undefined);
});

test("azureopenai: preserves the OpenAI developer role", () => {
	const built = must(azureopenaiAdapter, "chat").buildRequest(
		{
			...request,
			messages: [{ role: "developer", content: "instructions" }],
		},
		context("chat_completions", "gpt-5.4"),
	);
	assert.equal(jsonBody(built).messages[0].role, "developer");
});

test("azurefoundry: DeepSeek V4 keeps xhigh distinct from native max", () => {
	const reasoning = {
		kind: "openai_effort" as const,
		levels: ["none", "high", "max"] as ("none" | "high" | "max")[],
	};

	for (const [effort, upstream] of [
		["none", "none"],
		["high", "high"],
		["xhigh", "high"],
		["max", "max"],
	] as const) {
		const built = must(azurefoundryAdapter, "chat").buildRequest(
			{ ...request, reasoning: { effort } },
			{
				...context("chat_completions", "DeepSeek-V4-Flash"),
				meta: {
					capabilities: {
						tools: false,
						vision: false,
						reasoning: true,
						structuredOutputs: false,
					},
					reasoning,
				},
			},
		);

		assert.equal(jsonBody(built).reasoning_effort, upstream);
	}
});

test("azurefoundry: Kimi K3.1 Pro sends reasoning_effort", () => {
	const reasoning = {
		kind: "openai_effort" as const,
		levels: ["low", "high", "max"] as ("low" | "high" | "max")[],
	};

	for (const [effort, upstream] of [
		[undefined, "low"],
		["low", "low"],
		["high", "high"],
		["max", "max"],
	] as const) {
		const built = must(azurefoundryAdapter, "chat").buildRequest(
			effort === undefined ? request : { ...request, reasoning: { effort } },
			{
				...context("chat_completions", "Kimi-K3.1-Pro"),
				meta: {
					capabilities: {
						tools: true,
						vision: true,
						reasoning: true,
						structuredOutputs: true,
					},
					reasoning,
				},
			},
		);

		assert.equal(jsonBody(built).reasoning_effort, upstream);
	}
});

test("azurefoundry: Kimi fills tool message names from preceding assistant tool_calls", () => {
	const toolRequest: CanonicalChatRequest = {
		...request,
		messages: [
			{ role: "user", content: "check weather and render a chart" },
			{
				role: "assistant",
				content: null,
				toolCalls: [
					{ id: "call_1", name: "get_weather", arguments: '{"city":"CCS"}' },
					{ id: "call_2", name: "get_time", arguments: '{"tz":"UTC"}' },
					{ id: "call_3", name: "custom_tool", arguments: "{}" },
					{ id: "call_4", name: "render_chart", arguments: "{}" },
				],
			},
			// Parallel tool results answered out of order.
			{ role: "tool", toolCallId: "call_2", content: "12:00Z" },
			{ role: "tool", toolCallId: "call_1", content: "28C" },
			// Client-sent name wins.
			{
				role: "tool",
				toolCallId: "call_3",
				name: "client_override",
				content: "ok",
			},
			// Unresolved id stays unchanged (no invented name).
			{ role: "tool", toolCallId: "call_missing", content: "orphan" },
			// Media-split tool message still gets its resolved name.
			{
				role: "tool",
				toolCallId: "call_4",
				content: [
					{ type: "text", text: "chart" },
					{ type: "image", url: "data:image/png;base64,AAAA" },
				],
			},
		],
	};

	for (const model of ["Kimi-K3.1-Pro", "kimi-k2.6"]) {
		const built = must(azurefoundryAdapter, "chat").buildRequest(
			toolRequest,
			context("chat_completions", model),
		);
		const { messages } = jsonBody(built);
		assert.equal(messages[2].name, "get_time", model);
		assert.equal(messages[3].name, "get_weather", model);
		assert.equal(messages[4].name, "client_override", model);
		assert.equal(messages[5].name, undefined, model);
		assert.equal("name" in messages[5], false, model);
		assert.equal(messages[6].role, "tool", model);
		assert.equal(messages[6].name, "render_chart", model);
		assert.equal(messages[7].role, "user", model);
	}
});

test("azurefoundry: non-Kimi models do not fill tool message names", () => {
	const toolRequest: CanonicalChatRequest = {
		...request,
		messages: [
			{ role: "user", content: "check weather" },
			{
				role: "assistant",
				content: null,
				toolCalls: [
					{ id: "call_1", name: "get_weather", arguments: "{}" },
					{ id: "call_2", name: "get_time", arguments: "{}" },
				],
			},
			{ role: "tool", toolCallId: "call_1", content: "28C" },
			{
				role: "tool",
				toolCallId: "call_2",
				name: "explicit_name",
				content: "12:00Z",
			},
		],
	};

	const built = must(azurefoundryAdapter, "chat").buildRequest(
		toolRequest,
		context("chat_completions", "DeepSeek-V4-Pro"),
	);
	const { messages } = jsonBody(built);
	assert.equal(messages[2].name, undefined);
	assert.equal("name" in messages[2], false);
	assert.equal(messages[3].name, "explicit_name");
});

test("azurefoundry: chat images go upstream inline only", () => {
	assert.deepEqual(
		azurefoundryAdapter.contentInputs?.chat_completions?.image?.sources,
		["data_url"],
	);
});

test("azurefoundry: Kimi is a fixed high reasoner without inventing an upstream knob", () => {
	const fixedReasoning = {
		kind: "fixed" as const,
		levels: ["high"] as "high"[],
	};
	const ctx: AdapterContext = {
		...context("chat_completions", "Kimi-K2.6"),
		meta: {
			capabilities: {
				tools: true,
				vision: true,
				reasoning: true,
				structuredOutputs: false,
			},
			reasoning: fixedReasoning,
		},
	};

	for (const reasoning of [undefined, { effort: "high" as const }]) {
		const req: CanonicalChatRequest =
			reasoning === undefined ? request : { ...request, reasoning };
		const built = must(azurefoundryAdapter, "chat").buildRequest(req, ctx);
		const body = jsonBody(built);
		assert.equal(body.reasoning_effort, undefined);
		assert.equal(body.thinking, undefined);
	}
});

test("azure adapters: modular transports", () => {
	assert.deepEqual(azureopenaiAdapter.transports?.chat?.supported, [
		"responses",
		"chat_completions",
	]);
	assert.equal(azureopenaiAdapter.transports?.chat?.default, "responses");
	assert.deepEqual(azureopenaiAdapter.transports?.embeddings?.supported, [
		"embeddings",
	]);
	assert.equal(
		azureopenaiAdapter.transports?.embeddings?.default,
		"embeddings",
	);
	assert.deepEqual(azurefoundryAdapter.transports?.chat?.supported, [
		"chat_completions",
	]);
	assert.equal(
		azurefoundryAdapter.transports?.chat?.default,
		"chat_completions",
	);
	// Azure OpenAI serves images on its v1 surface; Azure AI Foundry does not.
	assert.ok(azureopenaiAdapter.imageGeneration);
	assert.ok(azureopenaiAdapter.imageEdit);
	assert.ok(azureopenaiAdapter.embeddings);
	assert.equal(azurefoundryAdapter.imageGeneration, undefined);
	assert.equal(azurefoundryAdapter.embeddings, undefined);
});

test("azurefoundry: rejects forced Responses upstream", () => {
	assert.throws(
		() =>
			must(azurefoundryAdapter, "chat").buildRequest(
				request,
				context("responses", "DeepSeek-V3.1"),
			),
		(error) => GatewayError.is(error) && /not supported/u.test(error.message),
	);
});

test("azure v1: normalizes endpoint and rejects legacy deployments/api-version", () => {
	assert.equal(
		normalizeAzurev1BaseUrl("https://resource.openai.azure.com/"),
		"https://resource.openai.azure.com/openai/v1",
	);
	assert.equal(
		normalizeAzurev1BaseUrl(
			"https://resource.services.ai.azure.com/openai/v1/",
		),
		"https://resource.services.ai.azure.com/openai/v1",
	);
	assert.throws(
		() =>
			normalizeAzurev1BaseUrl(
				"https://resource.openai.azure.com/openai/deployments/gpt",
			),
		/legacy/u,
	);
	assert.throws(
		() =>
			normalizeAzurev1BaseUrl(
				"https://resource.openai.azure.com/openai/v1?api-version=2025-01-01",
			),
		/query parameters/u,
	);
});

test("azureopenai: images reach the v1 surface with an api-version selector", async () => {
	const imageRequest = {
		operation: "generation" as const,
		model: "public-model",
		prompt: "a cat",
		stream: false,
		responseFormat: "b64_json" as const,
	};
	const base = context("images", "gpt-image-2.5-flare");
	const generation = await must(
		azureopenaiAdapter,
		"imageGeneration",
	).buildRequest(imageRequest, base);
	// Azure only reaches /images/* with the selector, and its baseUrl may not carry a query string.
	assert.equal(
		generation.url,
		"https://omni-resource.openai.azure.com/openai/v1/images/generations?api-version=preview",
	);
	assert.equal(
		(generation.headers as Record<string, string>)["api-key"],
		"azure-secret",
	);

	const edit = await must(azureopenaiAdapter, "imageEdit").buildRequest(
		{ ...imageRequest, operation: "edit", images: [] },
		base,
	);
	assert.equal(
		edit.url,
		"https://omni-resource.openai.azure.com/openai/v1/images/edits?api-version=preview",
	);

	// An operator may pin a dated version instead of the preview default.
	const pinned = await must(azureopenaiAdapter, "imageGeneration").buildRequest(
		imageRequest,
		{
			...base,
			credentials: { ...base.credentials, apiVersion: "2026-04-01" },
		},
	);
	assert.equal(
		pinned.url,
		"https://omni-resource.openai.azure.com/openai/v1/images/generations?api-version=2026-04-01",
	);

	// Chat keeps the bare v1 path it has always used.
	const chat = must(azureopenaiAdapter, "chat").buildRequest(
		request,
		context("responses", "public-model"),
	);
	assert.equal(chat.url.includes("api-version"), false);
});

test("azurefoundry: Microsoft-Decision goes to the resource's SystemOne path with image: references", () => {
	const { decisions } = azurefoundryAdapter;
	assert.ok(decisions);
	const png = "iVBORw0KGgo=";
	const req = {
		model: "decide",
		input: [
			{
				type: "message" as const,
				role: "user" as const,
				content: [
					{ type: "text" as const, text: "Customer photo:" },
					{
						type: "image" as const,
						source: {
							kind: "data" as const,
							data: png,
							mimeType: "image/png",
						},
					},
				],
			},
		],
		questions: [
			{
				key: "damaged",
				kind: "binary" as const,
				instructions: [
					{ type: "text" as const, text: "Does the photo show damage?" },
				],
			},
		],
	};
	for (const baseUrl of [
		"https://omni-resource.services.ai.azure.com",
		"https://omni-resource.services.ai.azure.com/openai/v1/",
	]) {
		const built = decisions.buildRequest(req, {
			...context("systemone", "my-decision-deployment"),
			credentials: { apiKey: "azure-secret", baseUrl },
		});
		assert.equal(
			built.url,
			"https://omni-resource.services.ai.azure.com/providers/microsoft/v1/systemone",
		);
		assert.equal(built.headers["api-key"], "azure-secret");
		assert.equal(built.headers.authorization, undefined);
		assert.equal(built.headers["typesafe-danger-zone-images"], undefined);
		const body = jsonBody(built);
		assert.equal(body.model, "my-decision-deployment");
		const [ref] = Object.keys(body.assets);
		assert.equal(body.state, `Customer photo: image:${ref}`);
		assert.deepEqual(body.assets[ref ?? ""], {
			type: "image",
			format: "png",
			data_base64: png,
		});
		assert.deepEqual(body.questions.damaged, {
			type: "noul",
			instructions: "Does the photo show damage?",
		});
	}
	assert.deepEqual(azurefoundryAdapter.transports?.decisions, {
		supported: ["systemone"],
		default: "systemone",
	});
});
