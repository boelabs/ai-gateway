import { buildResponsesRequestBody } from "#contracts/openai/responsesTransport.ts";
import { responsesRequestSchema } from "#contracts/openai/responses.ts";
import { jsonBody, must, streamOf } from "#test-support/adapters.ts";
import { deepseekAdapter } from "#adapters/deepseek/index.ts";
import { createMessageStateCodec } from "./messageState.ts";
import { vercelAdapter } from "#adapters/vercel/index.ts";
import type { AdapterContext } from "#adapters/types.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

import {
	canonicalChunksToResponsesEvents,
	canonicalToResponsesResponse,
	responsesRequestToCanonical,
	withoutGatewayStateItems,
	responseEventForClient,
	isGatewayStateEvent,
	responseForClient,
} from "#contracts/openai/responsesRender.ts";

type Item = Record<string, unknown>;

const INCLUDE = ["reasoning.encrypted_content"];

const deepseekCtx: AdapterContext = {
	upstreamModel: "deepseek-v4-flash",
	credentials: { apiKey: "sk-ds-test" },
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
	transport: "chat_completions",
	requestId: "t",
};

const vercelCtx: AdapterContext = {
	upstreamModel: "anthropic/claude-sonnet-4.5",
	credentials: { apiKey: "vck-test" },
	meta: {
		capabilities: {
			tools: true,
			vision: true,
			reasoning: true,
			structuredOutputs: true,
		},
	},
	transport: "chat_completions",
	requestId: "t",
};

function request(body: Item) {
	return responsesRequestSchema.parse({ model: "m", ...body });
}

function aiSdkReplay(output: Item[]): Item[] {
	return output.flatMap((item): Item[] => {
		if (item.type === "message") {
			return [
				{
					role: "assistant",
					id: item.id,
					content: structuredClone(item.content),
				},
			];
		}
		if (item.type === "function_call") {
			return [
				{
					type: "function_call",
					call_id: item.call_id,
					name: item.name,
					arguments: item.arguments,
				},
			];
		}
		if (
			item.type === "reasoning" &&
			typeof item.encrypted_content === "string"
		) {
			return [
				{
					type: "reasoning",
					id: item.id,
					encrypted_content: item.encrypted_content,
					summary: structuredClone(item.summary ?? []),
				},
			];
		}
		return [];
	});
}

test("chat reasoning_content is sealed on the reasoning item and replayed on /v1/responses tool turns", () => {
	const codec = createMessageStateCodec();
	const chat = must(deepseekAdapter, "chat");
	const turn1 = chat.parseResponse(
		{
			id: "chatcmpl_1",
			created: 1_700_000_000,
			model: "deepseek-v4-flash",
			choices: [
				{
					index: 0,
					finish_reason: "tool_calls",
					message: {
						role: "assistant",
						content: null,
						reasoning_content: "Let me look that up first.",
						tool_calls: [
							{
								id: "call_1",
								type: "function",
								function: { name: "search", arguments: '{"q":"status"}' },
							},
						],
					},
				},
			],
			usage: { prompt_tokens: 4, completion_tokens: 10, total_tokens: 14 },
		},
		deepseekCtx,
	);
	const rendered = canonicalToResponsesResponse(turn1, {
		req: request({ input: "check status", include: INCLUDE }),
		publicModel: "m",
		reasoningEffort: "high",
		messageState: codec,
	});
	const output = rendered.output as Item[];
	assert.deepEqual(
		output.map((item) => item.type),
		["reasoning", "function_call"],
	);
	assert.ok(String(output[0]?.encrypted_content).startsWith("bfrs_1."));

	// Without `include`, the visible reasoning item stays visible and only encrypted_content is stripped.
	const stripped = responseForClient(rendered, undefined).output as Item[];
	assert.deepEqual(
		stripped.map((item) => item.type),
		["reasoning", "function_call"],
	);
	assert.equal(stripped[0]?.encrypted_content, undefined);
	assert.deepEqual(stripped[0]?.summary, [
		{ type: "summary_text", text: "Let me look that up first." },
	]);

	// Replaying the turn restores reasoning_content on the tool-calling assistant message.
	const turn2Input: Item[] = [
		{ role: "user", content: [{ type: "input_text", text: "check status" }] },
		...aiSdkReplay(output),
		{ type: "function_call_output", call_id: "call_1", output: "ok" },
	];
	const canonical = responsesRequestToCanonical(
		request({ input: turn2Input, store: false, include: INCLUDE }),
		{ messageState: codec },
	);
	const body = jsonBody(chat.buildRequest(canonical, deepseekCtx));
	assert.equal(
		body.messages[1]?.reasoning_content,
		"Let me look that up first.",
	);
	assert.equal(body.messages[1]?.tool_calls?.[0]?.id, "call_1");

	// Gateway-sealed chat reasoning items are never forwarded verbatim to a Responses upstream.
	const upstreamInput = withoutGatewayStateItems(turn2Input);
	assert.equal(
		upstreamInput.some((item) => item.type === "reasoning"),
		false,
	);
	const responsesBody = buildResponsesRequestBody(canonical, "gpt-5.4");
	assert.equal(
		(responsesBody.input as Item[]).some((item) => item.type === "reasoning"),
		false,
	);
});

test("chat reasoning_content survives streaming mixed text + tool_call turns and id-less assistant replay", async () => {
	const codec = createMessageStateCodec();
	const chat = must(deepseekAdapter, "chat");
	const sse = [
		{
			choices: [
				{
					index: 0,
					delta: { role: "assistant", reasoning_content: "Step 1. " },
				},
			],
		},
		{ choices: [{ index: 0, delta: { reasoning_content: "Step 2." } }] },
		{ choices: [{ index: 0, delta: { content: "Checking now." } }] },
		{
			choices: [
				{
					index: 0,
					delta: {
						tool_calls: [
							{
								index: 0,
								id: "call_2",
								type: "function",
								function: { name: "lookup", arguments: '{"id":1}' },
							},
						],
					},
					finish_reason: "tool_calls",
				},
			],
		},
	]
		.map((chunk) => `data: ${JSON.stringify(chunk)}\n\n`)
		.join("")
		.concat("data: [DONE]\n\n");

	const rawEvents: Array<{ event: string; data: Item }> = [];
	for await (const ev of canonicalChunksToResponsesEvents(
		chat.parseStream(streamOf(sse), deepseekCtx),
		{
			req: request({ input: "look up 1", stream: true, include: INCLUDE }),
			publicModel: "m",
			reasoningEffort: "high",
			messageState: codec,
		},
	)) {
		// Visible sealed reasoning items are not hidden as carrier-only events.
		assert.equal(isGatewayStateEvent(ev), false);
		const stripped = JSON.parse(responseEventForClient(ev, undefined).data) as {
			item?: Item;
		};
		if (
			ev.event === "response.output_item.done" &&
			stripped.item?.type === "reasoning"
		) {
			assert.equal(stripped.item.encrypted_content, undefined);
		}
		rawEvents.push({ event: ev.event ?? "", data: JSON.parse(ev.data) });
	}

	const completed = rawEvents.at(-1);
	assert.ok(completed);
	assert.equal(completed.event, "response.completed");
	const output = (completed.data.response as Item).output as Item[];
	assert.deepEqual(
		output.map((item) => item.type),
		["reasoning", "message", "function_call"],
	);
	assert.ok(String(output[0]?.encrypted_content).startsWith("bfrs_1."));

	// On mixed text + function_call turns, reasoning_content lands on the tool-calling message.
	const canonical = responsesRequestToCanonical(
		request({
			input: [
				{ role: "user", content: [{ type: "input_text", text: "look up 1" }] },
				...aiSdkReplay(output),
				{ type: "function_call_output", call_id: "call_2", output: "done" },
			],
			store: false,
			include: INCLUDE,
		}),
		{ messageState: codec },
	);
	const body = jsonBody(chat.buildRequest(canonical, deepseekCtx));
	const toolMessage = (body.messages as Item[]).find(
		(message) =>
			Array.isArray(message.tool_calls) && message.tool_calls.length > 0,
	);
	assert.equal(toolMessage?.reasoning_content, "Step 1. Step 2.");

	// A minimal client that drops the assistant message id still restores reasoning_content.
	const replayedWithoutId = responsesRequestToCanonical(
		request({
			input: [
				{ role: "user", content: [{ type: "input_text", text: "hi" }] },
				{
					type: "reasoning",
					id: output[0]?.id,
					encrypted_content: output[0]?.encrypted_content,
					summary: [],
				},
				{ role: "assistant", content: "Checking now." },
				{ role: "user", content: "continue" },
			],
			store: false,
			include: INCLUDE,
		}),
		{ messageState: codec },
	);
	const bodyWithoutId = jsonBody(
		chat.buildRequest(replayedWithoutId, deepseekCtx),
	);
	assert.equal(bodyWithoutId.messages[1]?.reasoning_content, "Step 1. Step 2.");
});

test("Vercel Chat reasoning_details are sealed and restored across /v1/responses turns", () => {
	const codec = createMessageStateCodec();
	const chat = must(vercelAdapter, "chat");
	const details = [
		{ type: "reasoning.text", text: "thought", signature: "sig-v" },
	];
	const turn1 = chat.parseResponse(
		{
			id: "chatcmpl_v1",
			created: 1_700_000_000,
			model: "anthropic/claude-sonnet-4.5",
			choices: [
				{
					index: 0,
					finish_reason: "stop",
					message: {
						role: "assistant",
						content: "Done.",
						reasoning: "thought",
						reasoning_details: details,
					},
				},
			],
			usage: { prompt_tokens: 2, completion_tokens: 3, total_tokens: 5 },
		},
		vercelCtx,
	);
	const rendered = canonicalToResponsesResponse(turn1, {
		req: request({ input: "hi", include: INCLUDE }),
		publicModel: "m",
		reasoningEffort: "high",
		messageState: codec,
	});
	const output = rendered.output as Item[];
	assert.deepEqual(
		output.map((item) => item.type),
		["reasoning", "message", "reasoning"],
	);
	assert.ok(String(output[2]?.encrypted_content).startsWith("bfrs_1."));

	const canonical = responsesRequestToCanonical(
		request({
			input: [
				{ role: "user", content: [{ type: "input_text", text: "hi" }] },
				...aiSdkReplay(output),
				{ role: "user", content: [{ type: "input_text", text: "next" }] },
			],
			store: false,
			include: INCLUDE,
		}),
		{ messageState: codec },
	);
	const body = jsonBody(chat.buildRequest(canonical, vercelCtx));
	assert.deepEqual(body.messages[1]?.reasoning_details, details);
});
