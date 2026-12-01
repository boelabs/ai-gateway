import type { DeploymentCandidate } from "#gateway/deploymentCandidates.ts";
import { azurefoundryAdapter } from "#adapters/azurefoundry/index.ts";
import type { ParameterPolicyResult } from "#catalog/parameters.ts";
import { messagesRequestToCanonical } from "./messagesRender.ts";
import { anthropicAdapter } from "#adapters/anthropic/index.ts";
import { lowerMessagesRequest } from "./foreignTransport.ts";
import { jsonBody, must } from "#test-support/adapters.ts";
import { openaiAdapter } from "#adapters/openai/index.ts";
import { resolveModelMetadata } from "#catalog/index.ts";
import type { AdapterContext } from "#adapters/types.ts";
import { messagesRequestSchema } from "./messages.ts";
import { GatewayError } from "#core/errors.ts";
import { createHash } from "node:crypto";
import assert from "node:assert/strict";
import { test } from "node:test";

import {
	parameterEligibility,
	requestForCandidate,
	requestForTransport,
} from "#endpoints/runtime/parameterPolicy.ts";

function canonical(body: Record<string, unknown>) {
	return messagesRequestToCanonical(
		messagesRequestSchema.parse({
			model: "fable",
			max_tokens: 64,
			messages: [{ role: "user", content: "hi" }],
			...body,
		}),
	);
}

const KIMI = "Kimi-K3.1-Pro";
const kimi: DeploymentCandidate = {
	row: { id: "kimi" } as DeploymentCandidate["row"],
	adapter: azurefoundryAdapter,
	upstreamModel: KIMI,
	meta: resolveModelMetadata("azurefoundry", KIMI),
};
const claude: DeploymentCandidate = {
	row: { id: "claude" } as DeploymentCandidate["row"],
	adapter: anthropicAdapter,
	upstreamModel: "claude-fable-5-2",
	meta: resolveModelMetadata("anthropic", "claude-fable-5-2"),
};
const kimiCtx: AdapterContext = {
	upstreamModel: KIMI,
	credentials: {
		apiKey: "k",
		baseUrl: "https://example.services.ai.azure.com",
	},
	meta: kimi.meta,
	transport: "chat_completions",
	requestId: "t",
};

/** The shape Claude Code sends: cached system and turns, signed thinking, context editing. */
const claudeCodeBody = {
	system: [
		{
			type: "text",
			text: "You are a coding agent.",
			cache_control: { type: "ephemeral" },
		},
	],
	metadata: { user_id: "user_abc" },
	thinking: { type: "adaptive" },
	context_management: {
		edits: [{ type: "clear_thinking_20251015", keep: "all" }],
	},
	tools: [
		{
			name: "Read",
			description: "Read a file",
			input_schema: {
				type: "object",
				properties: { path: { type: "string" } },
			},
			eager_input_streaming: true,
		},
		{
			name: "mcp__docs__search",
			description: "Search docs",
			input_schema: { type: "object" },
			defer_loading: true,
		},
		{ type: "tool_search_tool_regex_20251119", name: "tool_search_tool_regex" },
	],
	messages: [
		{ role: "user", content: "Read a.ts" },
		{
			role: "assistant",
			content: [
				{ type: "thinking", thinking: "Let me read it.", signature: "sig" },
				{
					type: "tool_use",
					id: "toolu_1",
					name: "Read",
					input: { path: "a.ts" },
				},
			],
		},
		{
			role: "user",
			content: [
				{
					type: "tool_result",
					tool_use_id: "toolu_1",
					content: "export const a = 1;",
					cache_control: { type: "ephemeral" },
				},
			],
		},
	],
};

test("a Claude Code request reaches a Chat Completions deployment instead of being refused", () => {
	const req = canonical(claudeCodeBody);
	assert.equal(req.requiresNativeWire, true);
	const lowered = requestForTransport(req, "chat_completions");
	assert.deepEqual(lowered.lost, ["cache_control"]);
	assert.equal(lowered.request.user, "user_abc");
	assert.deepEqual(
		lowered.request.tools?.map((tool) => tool.name),
		["Read", "mcp__docs__search"],
	);

	const body = jsonBody(
		must(azurefoundryAdapter, "chat").buildRequest(lowered.request, kimiCtx),
	);
	assert.equal(body.user, "user_abc");
	assert.deepEqual(
		body.tools.map(
			(tool: { function: { name: string } }) => tool.function.name,
		),
		["Read", "mcp__docs__search"],
	);
	assert.deepEqual(
		body.messages.map((message: { role: string }) => message.role),
		["system", "user", "assistant", "tool"],
	);
	assert.equal(JSON.stringify(body).includes("cache_control"), false);
	assert.equal(JSON.stringify(body).includes("sig"), false);
});

test("the request is unchanged on its own wire", () => {
	const req = canonical(claudeCodeBody);
	const lowered = requestForTransport(req, "messages");
	assert.equal(lowered.request, req);
	assert.deepEqual(lowered.lost, []);
});

test("lost parameters are dropped and recorded under drop, and rule the deployment out under error", () => {
	const req = canonical(claudeCodeBody);
	let recorded: ParameterPolicyResult | undefined;
	requestForCandidate(
		requestForTransport(req, "chat_completions"),
		kimi,
		"chat_completions",
		"drop",
		(result) => {
			recorded = result;
		},
	);
	assert.ok(recorded?.droppedParameters.includes("cache_control"));

	const eligible = parameterEligibility(req, "error");
	assert.ok(eligible);
	assert.throws(
		() => eligible(kimi),
		(error) => GatewayError.is(error) && error.code === "unsupported_parameter",
	);
	assert.doesNotThrow(() => eligible(claude));
});

test("Anthropic-defined client tools become function tools; server tools stay canonical", () => {
	const { request, lost } = lowerMessagesRequest(
		canonical({
			tools: [
				{ type: "bash_20250124", name: "bash" },
				{ type: "text_editor_20250728", name: "str_replace_based_edit_tool" },
				{ type: "web_search_20260209", name: "web_search" },
				{
					name: "lookup",
					input_schema: { type: "object" },
					input_examples: [{ q: "x" }],
				},
				{
					name: "batch_only",
					input_schema: { type: "object" },
					allowed_callers: ["code_execution_20260120"],
				},
			],
			tool_choice: { type: "tool", name: "web_search" },
		}),
	);
	assert.deepEqual(lost, ["allowed_callers", "tool_choice"]);
	assert.deepEqual(
		request.tools?.map((tool) => tool.name),
		["bash", "str_replace_based_edit_tool", "lookup"],
	);
	assert.deepEqual(
		Object.keys((request.tools?.[0]?.parameters?.properties ?? {}) as object),
		["command", "restart"],
	);
	assert.match(request.tools?.[2]?.description ?? "", /\{"q":"x"\}/u);
	assert.equal(request.toolChoice, undefined);
	assert.deepEqual(
		request.serverTools?.map((tool) => tool.kind),
		["web_search"],
	);
});

test("documents, search results and cited text become portable content", () => {
	const { request, lost } = lowerMessagesRequest(
		canonical({
			messages: [
				{
					role: "user",
					content: [
						{
							type: "document",
							title: "Notes",
							context: "From the wiki",
							source: { type: "text", media_type: "text/plain", data: "Body" },
							citations: { enabled: true },
						},
						{
							type: "search_result",
							source: "https://example.com",
							title: "Result",
							content: [{ type: "text", text: "Snippet" }],
						},
						{
							type: "document",
							source: {
								type: "base64",
								media_type: "application/pdf",
								data: "JVBERg==",
							},
							citations: { enabled: true },
						},
						{ type: "text", text: "Summarize" },
					],
				},
			],
		}),
	);
	assert.deepEqual(lost, ["citations"]);
	assert.deepEqual(request.messages[0]?.content, [
		{ type: "text", text: "[Document: Notes]\nFrom the wiki\nBody" },
		{
			type: "text",
			text: "[Search result: Result]\nSource: https://example.com",
		},
		{ type: "text", text: "Snippet" },
		{ type: "file", fileData: "data:application/pdf;base64,JVBERg==" },
		{ type: "text", text: "Summarize" },
	]);
});

test("an image by Anthropic file id still needs a Messages deployment", () => {
	assert.throws(
		() =>
			lowerMessagesRequest(
				canonical({
					messages: [
						{
							role: "user",
							content: [
								{ type: "image", source: { type: "file", file_id: "file_1" } },
							],
						},
					],
				}),
			),
		(error) =>
			GatewayError.is(error) && error.code === "native_transport_required",
	);
});

test("server tool turns in the history become text the next model can read", () => {
	const { request, lost } = lowerMessagesRequest(
		canonical({
			messages: [
				{ role: "user", content: "Search" },
				{
					role: "assistant",
					content: [
						{
							type: "server_tool_use",
							id: "srvtoolu_1",
							name: "web_search",
							input: { query: "bun" },
						},
						{
							type: "web_search_tool_result",
							tool_use_id: "srvtoolu_1",
							content: [
								{
									type: "web_search_result",
									title: "Bun",
									url: "https://bun.sh",
									encrypted_content: "opaque",
								},
							],
						},
						{ type: "text", text: "Bun is a runtime." },
					],
				},
				{ role: "user", content: "Thanks" },
			],
		}),
	);
	assert.deepEqual(lost, []);
	assert.deepEqual(request.messages[1]?.content, [
		{ type: "text", text: '[Called web_search with {"query":"bun"}]' },
		{ type: "text", text: "[Result of web_search]\nBun\nhttps://bun.sh" },
		{ type: "text", text: "Bun is a runtime." },
	]);
	assert.equal(request.messages[1]?.providerFields, undefined);
});

test("mid-conversation tool changes and turn-scoped system messages settle for the next turn", () => {
	const { request, lost } = lowerMessagesRequest(
		canonical({
			tools: [
				{ name: "a", input_schema: { type: "object" } },
				{ name: "b", input_schema: { type: "object" }, defer_loading: true },
			],
			messages: [
				{ role: "user", content: "one" },
				{
					role: "system",
					content: "Reminder",
					clear_at: "next_user_message",
				},
				{ role: "assistant", content: "ok" },
				{ role: "user", content: "two" },
				{
					role: "system",
					content: [
						{
							type: "tool_removal",
							tool: { type: "tool_reference", name: "a" },
						},
					],
				},
			],
		}),
	);
	assert.deepEqual(lost, []);
	assert.deepEqual(
		request.tools?.map((tool) => tool.name),
		["b"],
	);
	assert.deepEqual(
		request.messages.map((message) => message.role),
		["user", "assistant", "user"],
	);
});

test("clear_tool_uses runs in the gateway once the prompt passes its trigger", () => {
	const turns = [1, 2, 3, 4].flatMap((n) => [
		{
			role: "assistant",
			content: [
				{ type: "tool_use", id: `toolu_${n}`, name: "Read", input: { n } },
			],
		},
		{
			role: "user",
			content: [
				{
					type: "tool_result",
					tool_use_id: `toolu_${n}`,
					content: "x".repeat(400),
				},
			],
		},
	]);
	const body = (edit: Record<string, unknown>) => ({
		context_management: {
			edits: [{ type: "clear_tool_uses_20250919", ...edit }],
		},
		messages: [{ role: "user", content: "go" }, ...turns],
	});
	const tool = (edit: Record<string, unknown>) =>
		lowerMessagesRequest(canonical(body(edit)))
			.request.messages.filter((message) => message.role === "tool")
			.map((message) => message.content);

	const cleared = tool({
		trigger: { type: "input_tokens", value: 100 },
		keep: { type: "tool_uses", value: 1 },
	});
	assert.deepEqual(cleared.slice(0, 3), [
		"[Tool result cleared to save context]",
		"[Tool result cleared to save context]",
		"[Tool result cleared to save context]",
	]);
	assert.equal(cleared[3], "x".repeat(400));
	// Below the default 100,000-token trigger nothing changes.
	assert.equal(
		tool({}).every((content) => content === "x".repeat(400)),
		true,
	);
	// An edit that cannot free clear_at_least is skipped.
	assert.equal(
		tool({
			trigger: { type: "input_tokens", value: 100 },
			clear_at_least: { type: "input_tokens", value: 1_000_000 },
		}).every((content) => content === "x".repeat(400)),
		true,
	);
});

test("context edits only Anthropic can run are reported as lost", () => {
	const { lost } = lowerMessagesRequest(
		canonical({
			context_management: { edits: [{ type: "compact_20260112" }] },
			speed: "fast",
			inference_geo: "us",
		}),
	);
	assert.deepEqual(lost, ["context_management", "inference_geo", "speed"]);
});

test("clear_thinking leaves out the reasoning other models replay from earlier turns", () => {
	const reasoning = {
		openai: { reasoning: [{ type: "reasoning", encrypted_content: "x" }] },
		google: { content_parts: [{ text: "a", thoughtSignature: "s" }] },
		chat: { reasoning_content: "thought" },
	};
	const assistant = (text: string) => ({
		role: "assistant" as const,
		content: text,
		providerFields: structuredClone(reasoning),
	});
	const request = (keep?: unknown) =>
		lowerMessagesRequest({
			callType: "chat",
			publicWire: "messages",
			model: "fable",
			stream: false,
			messages: [
				{ role: "user", content: "one" },
				assistant("first"),
				{ role: "user", content: "two" },
				{
					role: "assistant",
					content: null,
					toolCalls: [{ id: "c1", name: "Read", arguments: "{}" }],
					providerFields: structuredClone(reasoning),
				},
				// A tool result continues the turn in progress.
				{ role: "tool", toolCallId: "c1", content: "ok" },
				assistant("second"),
			],
			messagesTransport: {
				nativeFields: {
					context_management: {
						edits: [
							{
								type: "clear_thinking_20251015",
								...(keep === undefined ? {} : { keep }),
							},
						],
					},
				},
			},
		});
	const kept = (keep?: unknown) =>
		request(keep)
			.request.messages.filter((message) => message.role === "assistant")
			.map((message) => message.providerFields !== undefined);

	assert.deepEqual(request().lost, []);
	assert.deepEqual(kept(), [false, true, true]);
	assert.deepEqual(kept({ type: "thinking_turns", value: 2 }), [
		true,
		true,
		true,
	]);
	assert.deepEqual(kept("all"), [true, true, true]);
	assert.equal(
		request().request.messages[1]?.content,
		"first",
		"content stays; only reasoning state goes",
	);
});

test("long Claude Code metadata.user_id is hashed for OpenAI Responses and Chat Completions while staying verbatim on Anthropic", () => {
	const longUserId =
		'{"device_id":"0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef","account_uuid":"","session_id":"11111111-2222-3333-4444-555555555555"}';
	assert.equal(longUserId.length, 150);
	const expectedHash = createHash("sha256").update(longUserId).digest("hex");

	const req = canonical({
		...claudeCodeBody,
		metadata: { user_id: longUserId },
	});

	const responsesLowered = requestForTransport(req, "responses");
	const openAICtx: AdapterContext = {
		upstreamModel: "gpt-6.2-astra",
		credentials: { apiKey: "sk-test" },
		meta: resolveModelMetadata("openai", "gpt-6.2-astra"),
		transport: "responses",
		requestId: "t",
	};
	const responsesBody = jsonBody(
		must(openaiAdapter, "chat").buildRequest(
			responsesLowered.request,
			openAICtx,
		),
	);
	assert.equal(responsesBody.user, expectedHash);
	assert.equal(responsesBody.user.length, 64);

	const chatLowered = requestForTransport(req, "chat_completions");
	const chatBody = jsonBody(
		must(openaiAdapter, "chat").buildRequest(chatLowered.request, {
			...openAICtx,
			transport: "chat_completions",
		}),
	);
	assert.equal(chatBody.user, expectedHash);

	const nativeLowered = requestForTransport(req, "messages");
	const anthropicBody = jsonBody(
		must(anthropicAdapter, "chat").buildRequest(nativeLowered.request, {
			upstreamModel: "claude-fable-5-2",
			credentials: { apiKey: "sk-ant-test" },
			meta: claude.meta,
			transport: "messages",
			requestId: "t",
		}),
	);
	assert.equal(anthropicBody.metadata.user_id, longUserId);

	const emptyUser = lowerMessagesRequest(
		canonical({ metadata: { user_id: "" } }),
	);
	assert.equal(emptyUser.request.user, undefined);
});
