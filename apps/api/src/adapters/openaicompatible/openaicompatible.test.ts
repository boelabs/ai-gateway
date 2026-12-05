import { jsonBody, must, streamOf } from "#test-support/adapters.ts";
import type { CanonicalChatRequest } from "#core/canonical.ts";
import type { AdapterContext } from "#adapters/types.ts";
import { openaicompatibleAdapter } from "./index.ts";
import { GatewayError } from "#core/errors.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

const req: CanonicalChatRequest = {
	callType: "chat",
	model: "grok",
	messages: [{ role: "user", content: "hi" }],
	stream: false,
	maxTokens: 128,
};

function ctx(creds: Record<string, unknown>): AdapterContext {
	return {
		upstreamModel: "grok-2",
		credentials: creds,
		meta: {
			capabilities: {
				tools: true,
				vision: true,
				reasoning: false,
				structuredOutputs: false,
			},
		},
		transport: "chat_completions",
		requestId: "t",
	};
}

function reasoningCtx(creds: Record<string, unknown>): AdapterContext {
	return {
		...ctx(creds),
		meta: {
			capabilities: {
				tools: true,
				vision: true,
				reasoning: true,
				structuredOutputs: false,
			},
			reasoning: {
				kind: "openai_effort",
				levels: ["none", "minimal", "low", "medium", "high"],
			},
		},
	};
}

test("compatible supports chat (and responses by render)", () => {
	assert.ok(openaicompatibleAdapter.supportedCallTypes.has("chat"));
});

test("compatible: baseUrl is required", () => {
	try {
		must(openaicompatibleAdapter, "chat").buildRequest(
			req,
			ctx({ apiKey: "k" }),
		);
		assert.fail("should have thrown");
	} catch (err) {
		assert.ok(GatewayError.is(err));
		assert.match((err as GatewayError).message, /baseUrl/u);
	}
});

test("compatible: uses max_tokens and the given baseUrl", () => {
	const r = must(openaicompatibleAdapter, "chat").buildRequest(
		req,
		ctx({ apiKey: "xai-key", baseUrl: "https://api.x.ai/v1" }),
	);
	assert.equal(r.url, "https://api.x.ai/v1/chat/completions");
	assert.equal(r.headers.authorization, "Bearer xai-key");
	const body = jsonBody(r);
	assert.equal(body.max_tokens, 128);
	assert.equal(body.max_completion_tokens, undefined);
	assert.equal(body.model, "grok-2");
});

test("compatible: canonical format is emitted as chat response_format", () => {
	const schema = { type: "object", properties: { answer: { type: "string" } } };
	const r = must(openaicompatibleAdapter, "chat").buildRequest(
		{
			...req,
			responseFormat: {
				type: "json_schema",
				name: "answer",
				schema,
				strict: true,
			},
		},
		ctx({ apiKey: "xai-key", baseUrl: "https://api.x.ai/v1" }),
	);
	assert.deepEqual(jsonBody(r).response_format, {
		type: "json_schema",
		json_schema: { name: "answer", schema, strict: true },
	});
});

test("compatible: streaming ALWAYS requests usage upstream (for accounting)", () => {
	// The client did NOT request include_usage, but we must still request it upstream.
	const streamReq: CanonicalChatRequest = { ...req, stream: true };
	const r = must(openaicompatibleAdapter, "chat").buildRequest(
		streamReq,
		ctx({ apiKey: "k", baseUrl: "https://api.x.ai/v1" }),
	);
	const body = jsonBody(r);
	assert.equal(body.stream, true);
	assert.equal(body.stream_options?.include_usage, true);
});

test("compatible: emits reasoning_effort and merges extraBody in chat transport", () => {
	const r = must(openaicompatibleAdapter, "chat").buildRequest(
		{ ...req, reasoning: { effort: "xhigh" }, extraBody: { top_k: 40 } },
		reasoningCtx({ apiKey: "k", baseUrl: "https://api.x.ai/v1" }),
	);
	const body = jsonBody(r);
	assert.equal(body.reasoning_effort, "high");
	assert.equal(body.top_k, 40);
});

function chatTemplateFlagCtx(creds: Record<string, unknown>): AdapterContext {
	return {
		...ctx(creds),
		meta: {
			capabilities: {
				tools: true,
				vision: true,
				reasoning: true,
				structuredOutputs: false,
			},
			reasoning: {
				kind: "chat_template_flag",
				levels: ["none", "high"],
				chatTemplateFlag: { param: "thinking" },
			},
		},
	};
}

function openAIBodyReasoningCtx(
	creds: Record<string, unknown>,
): AdapterContext {
	return {
		...ctx(creds),
		meta: {
			capabilities: {
				tools: true,
				vision: false,
				reasoning: true,
				structuredOutputs: true,
			},
			reasoning: {
				kind: "openai_body",
				levels: ["none", "high", "max"],
				bodyField: {
					param: "thinking",
					onValue: { type: "enabled" },
					offValue: { type: "disabled" },
				},
				effortField: "reasoning_effort",
			},
		},
	};
}

test("compatible: chat_template_flag injects the toggle into chat_template_kwargs and does NOT use reasoning_effort", () => {
	const r = must(openaicompatibleAdapter, "chat").buildRequest(
		{ ...req, reasoning: { effort: "high" } },
		chatTemplateFlagCtx({
			apiKey: "k",
			baseUrl: "https://integrate.api.nvidia.com/v1",
		}),
	);
	const body = jsonBody(r);
	assert.deepEqual(body.chat_template_kwargs, { thinking: true });
	assert.equal(body.reasoning_effort, undefined);
});

test("compatible: openai_body injects top-level thinking and optional effort", () => {
	const off = must(openaicompatibleAdapter, "chat").buildRequest(
		{ ...req, extraBody: { thinking: { type: "enabled" }, top_k: 40 } },
		openAIBodyReasoningCtx({
			apiKey: "k",
			baseUrl: "https://api.example.test/v1",
		}),
	);
	let body = jsonBody(off);
	assert.deepEqual(body.thinking, { type: "disabled" });
	assert.equal(body.reasoning_effort, undefined);
	assert.equal(body.top_k, 40);

	const on = must(openaicompatibleAdapter, "chat").buildRequest(
		{ ...req, reasoning: { effort: "xhigh" } },
		openAIBodyReasoningCtx({
			apiKey: "k",
			baseUrl: "https://api.example.test/v1",
		}),
	);
	body = jsonBody(on);
	assert.deepEqual(body.thinking, { type: "enabled" });
	assert.equal(body.reasoning_effort, "high");

	const maximum = must(openaicompatibleAdapter, "chat").buildRequest(
		{ ...req, reasoning: { effort: "max" } },
		openAIBodyReasoningCtx({
			apiKey: "k",
			baseUrl: "https://api.example.test/v1",
		}),
	);
	body = jsonBody(maximum);
	assert.deepEqual(body.thinking, { type: "enabled" });
	assert.equal(body.reasoning_effort, "max");
});

test("compatible: chat_template_flag off by default and preserves other extra_body keys", () => {
	const r = must(openaicompatibleAdapter, "chat").buildRequest(
		// no reasoning -> off (does not emit thinking); the client passes other chat_template_kwargs.
		{ ...req, extraBody: { chat_template_kwargs: { foo: 1 } } },
		chatTemplateFlagCtx({
			apiKey: "k",
			baseUrl: "https://integrate.api.nvidia.com/v1",
		}),
	);
	const body = jsonBody(r);
	assert.deepEqual(body.chat_template_kwargs, { foo: 1 });
});

test("compatible: chat_template_flag wins over the client toggle but keeps the rest", () => {
	const r = must(openaicompatibleAdapter, "chat").buildRequest(
		{
			...req,
			reasoning: { effort: "high" },
			extraBody: { chat_template_kwargs: { thinking: false, foo: 1 } },
		},
		chatTemplateFlagCtx({
			apiKey: "k",
			baseUrl: "https://integrate.api.nvidia.com/v1",
		}),
	);
	const body = jsonBody(r);
	assert.deepEqual(body.chat_template_kwargs, { thinking: true, foo: 1 });
});

test("compatible: extraBody does not overwrite managed fields", () => {
	assert.throws(
		() =>
			must(openaicompatibleAdapter, "chat").buildRequest(
				{ ...req, extraBody: { temperature: 0.2 } },
				reasoningCtx({ apiKey: "k", baseUrl: "https://api.x.ai/v1" }),
			),
		/extra_body.temperature/u,
	);
});

test("compatible: supports responses transport for requests, responses, and streams", async () => {
	const responsesCtx: AdapterContext = {
		...reasoningCtx({ apiKey: "k", baseUrl: "https://api.vendor.test/v1/" }),
		transport: "responses",
	};
	const built = must(openaicompatibleAdapter, "chat").buildRequest(
		{
			...req,
			reasoning: { effort: "medium" },
			responseFormat: {
				type: "json_schema",
				name: "answer",
				schema: { type: "object", properties: { ok: { type: "boolean" } } },
				strict: true,
			},
		},
		responsesCtx,
	);
	assert.equal(built.url, "https://api.vendor.test/v1/responses");
	assert.equal(built.headers.authorization, "Bearer k");
	const body = jsonBody(built);
	assert.equal(body.model, "grok-2");
	assert.equal(body.max_output_tokens, 128);
	assert.equal(body.max_tokens, undefined);
	assert.deepEqual(body.reasoning, { effort: "medium", summary: "auto" });
	assert.deepEqual(body.text, {
		format: {
			type: "json_schema",
			name: "answer",
			schema: { type: "object", properties: { ok: { type: "boolean" } } },
			strict: true,
		},
	});

	const parsed = must(openaicompatibleAdapter, "chat").parseResponse(
		{
			id: "resp_1",
			created_at: 1_700_000_000,
			model: "grok-2",
			status: "completed",
			output: [
				{
					type: "message",
					role: "assistant",
					content: [{ type: "output_text", text: "hello from responses" }],
				},
			],
			usage: { input_tokens: 4, output_tokens: 6, total_tokens: 10 },
		},
		responsesCtx,
	);
	assert.equal(parsed.choices[0]?.message.content, "hello from responses");
	assert.equal(parsed.usage?.totalTokens, 10);

	const stream = streamOf(
		[
			'event: response.output_text.delta\ndata: {"type":"response.output_text.delta","delta":"hi"}\n\n',
			'event: response.completed\ndata: {"type":"response.completed","response":{"id":"resp_1","model":"grok-2","status":"completed","output":[],"usage":{"input_tokens":1,"output_tokens":1,"total_tokens":2}}}\n\n',
		].join(""),
	);
	const chunks: string[] = [];
	for await (const chunk of must(openaicompatibleAdapter, "chat").parseStream(
		stream,
		responsesCtx,
	)) {
		if (chunk.choices[0]?.delta.content) {
			chunks.push(chunk.choices[0].delta.content);
		}
	}
	assert.deepEqual(chunks, ["hi"]);
});

test("compatible: fixed reasoning omits reasoning payload on responses transport", () => {
	const fixedCtx: AdapterContext = {
		...ctx({ apiKey: "k", baseUrl: "https://api.vendor.test/v1" }),
		transport: "responses",
		meta: {
			capabilities: {
				tools: true,
				vision: false,
				reasoning: true,
				structuredOutputs: false,
			},
			reasoning: { kind: "fixed", levels: ["high"] },
		},
	};
	const built = must(openaicompatibleAdapter, "chat").buildRequest(
		req,
		fixedCtx,
	);
	const body = jsonBody(built);
	assert.equal(built.url, "https://api.vendor.test/v1/responses");
	assert.equal(body.reasoning, undefined);
	assert.deepEqual(body.include, ["reasoning.encrypted_content"]);
});
