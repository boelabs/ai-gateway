import { messagesRequestToCanonical } from "./messagesRender.ts";
import { anthropicAdapter } from "#adapters/anthropic/index.ts";
import { jsonBody, must } from "#test-support/adapters.ts";
import type { AdapterContext } from "#adapters/types.ts";
import { messagesRequestSchema } from "./messages.ts";
import { GatewayError } from "#core/errors.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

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
