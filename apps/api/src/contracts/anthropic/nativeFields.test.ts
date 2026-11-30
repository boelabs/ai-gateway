import { anthropicAdapter } from "#adapters/anthropic/index.ts";
import { jsonBody, must } from "#test-support/adapters.ts";
import type { AdapterContext } from "#adapters/types.ts";
import { messagesRequestSchema } from "./messages.ts";
import { GatewayError } from "#core/errors.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

import {
	canonicalChunksToMessagesEvents,
	canonicalToMessagesResponse,
	messagesRequestToCanonical,
} from "./messagesRender.ts";

const ctx: AdapterContext = {
	upstreamModel: "claude-sonnet-4-5",
	credentials: { apiKey: "sk-ant-test" },
	meta: {
		capabilities: {
			tools: true,
			vision: true,
			reasoning: false,
			structuredOutputs: true,
		},
	},
	transport: "messages",
	requestId: "t",
};

function canonical(body: Record<string, unknown>, betas?: string[]) {
	return messagesRequestToCanonical(
		messagesRequestSchema.parse({
			model: "claude",
			max_tokens: 64,
			messages: [{ role: "user", content: "hi" }],
			...body,
		}),
		betas === undefined ? {} : { betas },
	);
}

test("documented native top-level fields reach Anthropic and require its wire", () => {
	const fields = {
		container: "container_1",
		mcp_servers: [{ type: "url", url: "https://mcp.example", name: "x" }],
		context_management: { edits: [{ type: "clear_tool_uses_20250919" }] },
		inference_geo: "us",
		service_tier: "standard_only",
		safeguards: [
			{
				type: "dangerous_tool_use",
				classifier_context: { v: 1, permission_mode: "auto" },
			},
		],
	};
	const req = canonical(fields);
	assert.equal(req.requiresNativeWire, true);
	const body = jsonBody(must(anthropicAdapter, "chat").buildRequest(req, ctx));
	for (const [key, value] of Object.entries(fields)) {
		assert.deepEqual(body[key], value);
	}
});

test("an unknown top-level field is rejected instead of dropped", () => {
	assert.throws(
		() => canonical({ temprature: 0.2 }),
		(error) =>
			GatewayError.is(error) &&
			error.code === "unknown_parameter" &&
			error.param === "temprature",
	);
});

test("client betas reach Anthropic beside the adapter's own", () => {
	const req = canonical({}, [
		"claude-code-20250219, context-management-2025-06-27, interleaved-thinking-2025-05-14, prompt-caching",
	]);
	const built = must(anthropicAdapter, "chat").buildRequest(req, {
		...ctx,
		upstreamModel: "claude-opus-5",
		serviceMode: "fast",
	});
	const betas = String(built.headers["anthropic-beta"]).split(",");
	assert.ok(betas.includes("claude-code-20250219"));
	assert.ok(betas.includes("context-management-2025-06-27"));
	assert.ok(betas.includes("interleaved-thinking-2025-05-14"));
	assert.ok(betas.includes("prompt-caching"));
	assert.ok(betas.includes("fast-mode-2026-02-01"));
	assert.equal(req.requiresNativeWire, undefined);
});

test("thinking.block_binding travels without pinning the request to Anthropic", () => {
	const binding = { prefix_mismatch_behavior: "drop_block" };
	const req = canonical({
		thinking: { type: "adaptive", block_binding: binding },
	});
	assert.deepEqual(req.messagesTransport?.thinkingBlockBinding, binding);
	assert.equal(req.requiresNativeWire, undefined);
});

test("a thinking.block_binding that is not an object is rejected", () => {
	for (const blockBinding of ["drop_block", null, ["drop_block"]]) {
		assert.throws(
			() =>
				canonical({
					thinking: { type: "adaptive", block_binding: blockBinding },
				}),
			(error) =>
				GatewayError.is(error) && error.param === "thinking.block_binding",
		);
	}
});

test("a malformed beta name is rejected", () => {
	for (const value of [
		"context-management\r\nx-api-key: stolen",
		"beta with spaces",
		"beta;injected=1",
		"a".repeat(129),
	]) {
		assert.throws(
			() => canonical({}, [value]),
			(error) => GatewayError.is(error) && error.param === "anthropic-beta",
		);
	}
});

test("a native field that contradicts the model's own setting is rejected", () => {
	const req = canonical({ speed: "standard" });
	assert.throws(
		() =>
			must(anthropicAdapter, "chat").buildRequest(req, {
				...ctx,
				upstreamModel: "claude-opus-5",
				serviceMode: "fast",
			}),
		(error) => GatewayError.is(error) && error.param === "speed",
	);
});

test("effort with thinking disabled keeps thinking off and reaches Anthropic", () => {
	const req = canonical({
		thinking: { type: "disabled" },
		output_config: { effort: "high" },
	});
	assert.equal(req.reasoning?.effort, "none");
	const body = jsonBody(
		must(anthropicAdapter, "chat").buildRequest(req, {
			...ctx,
			upstreamModel: "claude-opus-4-6",
			meta: {
				...ctx.meta,
				capabilities: { ...ctx.meta.capabilities, reasoning: true },
				reasoning: {
					kind: "anthropic_adaptive",
					levels: ["none", "low", "medium", "high", "max"],
				},
			},
		}),
	);
	assert.deepEqual(body.thinking, { type: "disabled" });
	assert.deepEqual(body.output_config, { effort: "high" });
});

test("disable_parallel_tool_use survives the canonical round trip", () => {
	const req = canonical({
		tools: [{ name: "lookup", input_schema: { type: "object" } }],
		tool_choice: { type: "any", disable_parallel_tool_use: true },
	});
	assert.equal(req.parallelToolCalls, false);
	const body = jsonBody(must(anthropicAdapter, "chat").buildRequest(req, ctx));
	assert.deepEqual(body.tool_choice, {
		type: "any",
		disable_parallel_tool_use: true,
	});
});

test("the canonical end user becomes metadata.user_id", () => {
	const body = jsonBody(
		must(anthropicAdapter, "chat").buildRequest(
			{ ...canonical({}), user: "user-42" },
			ctx,
		),
	);
	assert.deepEqual(body.metadata, { user_id: "user-42" });
});

test("an unknown tool_choice type is rejected instead of becoming auto", () => {
	assert.throws(
		() => canonical({ tool_choice: { type: "sometimes" } }),
		(error) => GatewayError.is(error) && error.param === "tool_choice",
	);
});

test("safeguard_results and diagnostics round-trip on JSON and streaming Messages responses", async () => {
	const safeguardResults = [
		{
			type: "dangerous_tool_use",
			status: {
				type: "available",
				tool_uses: {
					toolu_1: { type: "evaluated", outcome: "not_flagged" },
				},
			},
		},
	];
	const diagnostics = { cache_miss_reason: null };
	const chat = must(anthropicAdapter, "chat");

	// JSON response passthrough
	const parsed = chat.parseResponse(
		{
			id: "msg_1",
			type: "message",
			role: "assistant",
			model: "claude-sonnet-5-5",
			content: [{ type: "text", text: "ok" }],
			stop_reason: "end_turn",
			stop_sequence: null,
			usage: { input_tokens: 10, output_tokens: 2 },
			safeguard_results: safeguardResults,
			diagnostics,
		},
		ctx,
	);
	const renderedJson = canonicalToMessagesResponse(parsed, {
		publicModel: "claude-sonnet-5-5",
	});
	assert.deepEqual(renderedJson.safeguard_results, safeguardResults);
	assert.deepEqual(renderedJson.diagnostics, diagnostics);

	// SSE stream passthrough (message_start + message_delta event-level and delta-level fields)
	const sseText = [
		`event: message_start\ndata: ${JSON.stringify({
			type: "message_start",
			message: {
				id: "msg_2",
				type: "message",
				role: "assistant",
				model: "claude-sonnet-5-5",
				content: [],
				stop_reason: null,
				stop_sequence: null,
				usage: { input_tokens: 10, output_tokens: 0 },
				diagnostics,
			},
		})}\n\n`,
		`event: content_block_start\ndata: ${JSON.stringify({
			type: "content_block_start",
			index: 0,
			content_block: { type: "text", text: "" },
		})}\n\n`,
		`event: content_block_delta\ndata: ${JSON.stringify({
			type: "content_block_delta",
			index: 0,
			delta: { type: "text_delta", text: "ok" },
		})}\n\n`,
		`event: content_block_stop\ndata: ${JSON.stringify({
			type: "content_block_stop",
			index: 0,
		})}\n\n`,
		`event: message_delta\ndata: ${JSON.stringify({
			type: "message_delta",
			delta: {
				stop_reason: "end_turn",
				stop_sequence: null,
				safeguard_results: safeguardResults,
			},
			context_management: { applied_edits: [] },
			usage: { output_tokens: 2 },
		})}\n\n`,
		`event: message_stop\ndata: ${JSON.stringify({ type: "message_stop" })}\n\n`,
	].join("");
	const stream = new ReadableStream<Uint8Array>({
		start(controller) {
			controller.enqueue(new TextEncoder().encode(sseText));
			controller.close();
		},
	});
	const renderedEvents: Record<string, unknown>[] = [];
	for await (const ev of canonicalChunksToMessagesEvents(
		chat.parseStream(stream, ctx),
		{ publicModel: "claude-sonnet-5-5" },
	)) {
		renderedEvents.push(JSON.parse(ev.data) as Record<string, unknown>);
	}
	const start = renderedEvents.find((e) => e.type === "message_start") as {
		message: Record<string, unknown>;
	};
	const delta = renderedEvents.find((e) => e.type === "message_delta") as {
		delta: Record<string, unknown>;
		context_management?: unknown;
	};
	assert.deepEqual(start.message.diagnostics, diagnostics);
	assert.deepEqual(delta.delta.safeguard_results, safeguardResults);
	assert.deepEqual(delta.context_management, { applied_edits: [] });
});
