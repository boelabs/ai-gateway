import { parseObject } from "#/shared/lib/parseObject.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

import {
	syncTransportsAfterTechnicalEdit,
	updateTransportOverride,
	clearProfileTransport,
	transportDescription,
	transportOptionsFor,
	effectiveTransport,
	initialCustomEntry,
	selectedTransports,
	operationTemplate,
	parseCustomEntry,
	transportLabel,
	updateProfile,
} from "./custom-model";

test("guided templates cover every operation without enabling speculative text capabilities", () => {
	const text = initialCustomEntry(["embedding.create", "text.generate"]);
	assert.deepEqual(text.operations["text.generate"], {
		capabilities: {
			tools: false,
			vision: false,
			reasoning: false,
			structuredOutputs: false,
		},
	});
	for (const id of [
		"text.generate",
		"image.generate",
		"image.edit",
		"video.generate",
		"audio.transcribe",
		"audio.speech",
		"audio.live",
		"audio.translate.realtime",
		"embedding.create",
		"rerank",
		"decision.create",
	]) {
		assert.deepEqual(
			parseCustomEntry(
				JSON.stringify({ operations: { [id]: operationTemplate(id) } }),
			).operations[id],
			operationTemplate(id),
		);
	}
	assert.deepEqual(initialCustomEntry(["embedding.create"]), {
		operations: { "embedding.create": {} },
	});
	assert.throws(() => operationTemplate("unknown"), /Unsupported operation/u);
});

test("technical round trips and guided edits preserve advanced properties", () => {
	const entry = {
		operations: {
			"text.generate": {
				...operationTemplate("text.generate"),
				parameters: { temperature: { mode: "range", max: 1 } },
				modalities: { input: ["text", "pdf"] },
				maxInputTokens: 100,
			},
		},
		notes: "Keep these settings",
		pricing: { inputCentsPerMTokens: 5 },
	};
	const parsed = parseCustomEntry(JSON.stringify(entry));
	assert.deepEqual(parsed, entry);
	const changed = updateProfile(parsed, "text.generate", {
		maxOutputTokens: 20,
		maxInputTokens: undefined,
	});
	assert.deepEqual(
		changed.operations["text.generate"]?.parameters,
		entry.operations["text.generate"].parameters,
	);
	assert.equal(changed.operations["text.generate"]?.maxOutputTokens, 20);
	assert.equal(
		"maxInputTokens" in (changed.operations["text.generate"] ?? {}),
		false,
	);
	assert.equal(changed.notes, entry.notes);
	assert.deepEqual(changed.pricing, entry.pricing);
});

test("malformed technical configuration fails explicitly", () => {
	for (const text of [
		"",
		"null",
		"[]",
		"{}",
		'{"operations":{}}',
		'{"operations":{"text.generate":null}}',
	]) {
		assert.throws(() => parseCustomEntry(text));
	}
	assert.throws(() => parseCustomEntry("{"), /not valid JSON/u);
	assert.throws(() => parseObject("[]", "Metadata"), /must be a JSON object/u);
	assert.equal(parseObject(" ", "Metadata"), undefined);
});

test("only enabled custom operations send transport overrides", () => {
	assert.deepEqual(
		selectedTransports(initialCustomEntry(["text.generate"]), {
			"text.generate": "chat_completions",
			"image.generate": "images",
		}),
		{ "text.generate": "chat_completions" },
	);
});

test("transport options place the default first without duplicating it", () => {
	const textOp = {
		id: "text.generate" as const,
		transports: ["chat_completions", "responses"],
		defaultTransport: "chat_completions",
	};
	const options = transportOptionsFor(textOp, "chat_completions");
	assert.deepEqual(
		options.map((option) => ({
			value: option.value,
			label: option.label,
			isDefault: option.isDefault,
			unavailable: option.unavailable,
		})),
		[
			{
				value: "chat_completions",
				label: "Chat Completions",
				isDefault: true,
				unavailable: false,
			},
			{
				value: "responses",
				label: "Responses",
				isDefault: false,
				unavailable: false,
			},
		],
	);

	// Even when the default is listed second upstream, it stays first in the UI.
	const reordered = transportOptionsFor(
		{
			id: "video.generate",
			transports: ["videos_async", "videos"],
			defaultTransport: "videos",
		},
		"videos",
	);
	assert.deepEqual(
		reordered.map((option) => option.value),
		["videos", "videos_async"],
	);

	// An unavailable stored transport remains visible so the operator can replace it.
	const withUnavailable = transportOptionsFor(textOp, "legacy_wire");
	assert.equal(withUnavailable.at(-1)?.value, "legacy_wire");
	assert.equal(withUnavailable.at(-1)?.unavailable, true);

	assert.equal(transportLabel("videos_async"), "Async Videos");
	assert.equal(
		transportDescription("images", "image.edit"),
		"POST /images/edits.",
	);
});

test("effective transport resolves override > profile declaration > adapter default", () => {
	const textOp = {
		id: "text.generate" as const,
		transports: ["chat_completions", "responses"],
		defaultTransport: "chat_completions",
	};
	assert.equal(effectiveTransport(textOp, {}, {}), "chat_completions");
	assert.equal(
		effectiveTransport(textOp, { transport: "responses" }, {}),
		"responses",
	);
	assert.equal(
		effectiveTransport(
			textOp,
			{ transport: "responses" },
			{ "text.generate": "chat_completions" },
		),
		"chat_completions",
	);
});

test("choosing the default transport clears the override, and technical JSON edits reconcile", () => {
	const textOp = {
		id: "text.generate" as const,
		defaultTransport: "chat_completions",
	};
	const withResponses = updateTransportOverride({}, textOp, "responses");
	assert.deepEqual(withResponses, { "text.generate": "responses" });
	assert.deepEqual(
		updateTransportOverride(withResponses, textOp, "chat_completions"),
		{},
	);

	const entry = {
		operations: {
			"text.generate": {
				...operationTemplate("text.generate"),
				transport: "responses",
			},
		},
	};
	assert.equal(
		clearProfileTransport(entry, "text.generate").operations["text.generate"]
			?.transport,
		undefined,
	);
	assert.deepEqual(
		syncTransportsAfterTechnicalEdit(
			{ "text.generate": "chat_completions", "image.generate": "images" },
			entry,
		),
		{},
	);
});
