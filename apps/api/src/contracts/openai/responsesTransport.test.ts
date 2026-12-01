import { chatRequestSchema, toCanonicalChatRequest } from "./chat.ts";
import { GatewayError } from "#core/errors.ts";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "node:test";

import {
	assertResponsesRequestSupported,
	buildResponsesRequestBody,
	parseResponsesResponse,
	parseResponsesUsage,
} from "./responsesTransport.ts";

test("Chat metadata, safety identity and user survive a Responses upstream", () => {
	const request = toCanonicalChatRequest(
		chatRequestSchema.parse({
			model: "public-model",
			messages: [{ role: "user", content: "hello" }],
			user: "user-1",
			metadata: { trace: "trace-1" },
			safety_identifier: "safety-1",
			service_tier: "default",
			prompt_cache_key: "cache-1",
		}),
	);
	const body = buildResponsesRequestBody(request, "upstream-model");
	assert.equal(body.user, "user-1");
	assert.deepEqual(body.metadata, { trace: "trace-1" });
	assert.equal(body.safety_identifier, "safety-1");
	assert.equal(body.service_tier, "default");
	assert.equal(body.prompt_cache_key, "cache-1");
	assert.equal(body.store, false);
});

test("Responses rejects Chat controls it cannot represent instead of losing them", () => {
	for (const [param, value] of [
		["n", 2],
		["stop", ["END"]],
		["seed", 42],
	] as const) {
		const request = toCanonicalChatRequest(
			chatRequestSchema.parse({
				model: "public-model",
				messages: [{ role: "user", content: "hello" }],
				[param]: value,
			}),
		);
		assert.throws(
			() => assertResponsesRequestSupported(request),
			(error: unknown) =>
				GatewayError.is(error) &&
				error.param === param &&
				error.httpStatus === 400,
		);
	}
});

test("Responses accepts single-choice Chat requests with no stop sequences", () => {
	const request = toCanonicalChatRequest(
		chatRequestSchema.parse({
			model: "public-model",
			messages: [{ role: "user", content: "hello" }],
			n: 1,
			stop: [],
		}),
	);
	assert.doesNotThrow(() => assertResponsesRequestSupported(request));
});

test("Responses usage retains reasoning and cache counts, including zero and absence", () => {
	assert.deepEqual(
		parseResponsesUsage({
			input_tokens: 20,
			output_tokens: 8,
			total_tokens: 28,
			input_tokens_details: { cached_tokens: 12 },
			output_tokens_details: { reasoning_tokens: 5 },
		}),
		{
			promptTokens: 20,
			completionTokens: 8,
			totalTokens: 28,
			cacheReadTokens: 12,
			reasoningTokens: 5,
		},
	);
	assert.equal(
		parseResponsesUsage({ output_tokens_details: { reasoning_tokens: 0 } })
			.reasoningTokens,
		0,
	);
	assert.equal(parseResponsesUsage({}).reasoningTokens, undefined);
});

test("Responses usage carries the service tier the response reports", () => {
	const canonical = parseResponsesResponse({
		status: "completed",
		output: [],
		usage: { input_tokens: 4, output_tokens: 2, total_tokens: 6 },
		service_tier: "default",
	});
	assert.equal(canonical.usage.serviceTier, "default");
});

test("Responses hashes user identifiers above 64 characters with SHA-256", () => {
	const atLimit = "u".repeat(64);
	const overLimit = "u".repeat(150);
	const expectedHash = createHash("sha256").update(overLimit).digest("hex");

	const makeRequest = (user: string) =>
		toCanonicalChatRequest(
			chatRequestSchema.parse({
				model: "public-model",
				messages: [{ role: "user", content: "hello" }],
				user,
			}),
		);

	assert.equal(
		buildResponsesRequestBody(makeRequest(atLimit), "gpt-6.2-astra").user,
		atLimit,
	);
	const hashed = buildResponsesRequestBody(
		makeRequest(overLimit),
		"gpt-6.2-astra",
	).user;
	assert.equal(hashed, expectedHash);
	assert.equal((hashed as string).length, 64);

	const fromTransport = buildResponsesRequestBody(
		{
			callType: "chat",
			publicWire: "responses",
			model: "public-model",
			messages: [{ role: "user", content: "hello" }],
			stream: false,
			responsesTransport: { user: overLimit },
		},
		"gpt-6.2-astra",
	).user;
	assert.equal(fromTransport, expectedHash);
});
