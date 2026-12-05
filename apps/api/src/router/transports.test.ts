import type { DeploymentCandidate } from "#gateway/deploymentCandidates.ts";
import { resolveTransport } from "./transport.ts";
import { encryptJson } from "#db/crypto.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

function candidate(): DeploymentCandidate {
	return {
		row: {
			id: "00000000-0000-0000-0000-000000000001",
			publicModel: "image",
			adapterKey: "fake",
			upstreamModel: "image",
			credentials: encryptJson({}, "deployment-credentials"),
			label: null,
			failureDomain: null,
			metadata: {},
			catalogEntry: null,
			pricing: null,
			transportOverrides: {},
			executionPolicyOverrides: {},
			enabled: true,
			weight: 1,
			tpmLimit: null,
			rpmLimit: null,
			createdAt: new Date(0),
			updatedAt: new Date(0),
		},
		upstreamModel: "image",
		meta: {
			capabilities: {
				tools: false,
				vision: true,
				reasoning: false,
				structuredOutputs: false,
			},
			supportedCallTypes: ["images.generations"],
		},
		adapter: {
			key: "fake",
			label: "Test",
			credentials: { required: [] },
			supportedCallTypes: new Set(),
			transports: {
				"images.generations": {
					supported: ["images", "chat_completions"],
					default: "images",
				},
			},
		},
	};
}

test("transport per operation: deployment override > adapter default", () => {
	const c = candidate();
	assert.equal(resolveTransport(c, "images.generations"), "images");
	c.row.transportOverrides = { "image.generate": "chat_completions" };
	assert.equal(resolveTransport(c, "images.generations"), "chat_completions");
});

test("transport per operation: incompatible config fails explicitly", () => {
	const c = candidate();
	c.row.transportOverrides = { "image.generate": "responses" };
	assert.throws(
		() => resolveTransport(c, "images.generations"),
		/does not support/u,
	);
});

test("text generation uses the adapter default until a deployment overrides it", () => {
	const c = candidate();
	c.adapter.transports = {
		chat: {
			supported: ["chat_completions", "responses"],
			default: "responses",
		},
	};
	assert.equal(resolveTransport(c, "chat"), "responses");
	c.row.transportOverrides = { "text.generate": "chat_completions" };
	assert.equal(resolveTransport(c, "chat"), "chat_completions");
});

test("a model that declares its transport outranks the adapter default", () => {
	const c = candidate();
	c.meta.operations = {
		"image.generate": { transport: "chat_completions", maxN: 1 },
	};
	assert.equal(resolveTransport(c, "images.generations"), "chat_completions");
});

test("an operator override still outranks what the model declares", () => {
	const c = candidate();
	c.meta.operations = {
		"image.generate": { transport: "chat_completions", maxN: 1 },
	};
	c.row.transportOverrides = { "image.generate": "images" };
	assert.equal(resolveTransport(c, "images.generations"), "images");
});

test("a declared transport the adapter cannot run names the model, not a setting", () => {
	const c = candidate();
	c.meta.operations = {
		"image.generate": { transport: "responses", maxN: 1 },
	};
	assert.throws(
		() => resolveTransport(c, "images.generations"),
		(error: Error) => {
			assert.match(error.message, /declares transport "responses"/u);
			assert.match(error.message, /"image"/u);
			// The operator has configured nothing here; saying otherwise sends them hunting.
			assert.doesNotMatch(error.message, /is configured with/u);
			return true;
		},
	);
});

test("nothing declared or configured falls back, and says so when it cannot run", () => {
	const c = candidate();
	c.adapter.transports = {
		"images.generations": {
			supported: ["chat_completions"],
			default: "images",
		},
	};
	assert.throws(
		() => resolveTransport(c, "images.generations"),
		/falls back to the default transport "images"/u,
	);
});

test("a request's preferred transport applies below overrides and declarations", () => {
	const plain = candidate();
	assert.equal(
		resolveTransport(plain, "images.generations", "chat_completions"),
		"chat_completions",
	);
	// A transport the adapter does not offer is no preference at all.
	assert.equal(
		resolveTransport(plain, "images.generations", "responses"),
		"images",
	);
	const overridden = candidate();
	overridden.row.transportOverrides = { "image.generate": "images" };
	assert.equal(
		resolveTransport(overridden, "images.generations", "chat_completions"),
		"images",
	);
	const declared = candidate();
	declared.meta.operations = { "image.generate": { transport: "images" } };
	assert.equal(
		resolveTransport(declared, "images.generations", "chat_completions"),
		"images",
	);
});

test("opt-in transports stay off automatic request preference until explicitly chosen", () => {
	const c = candidate();
	c.adapter.transports = {
		chat: {
			supported: ["chat_completions", "responses"],
			default: "chat_completions",
			autoSelectable: ["chat_completions"],
		},
	};
	assert.equal(resolveTransport(c, "chat", "responses"), "chat_completions");
	c.meta.operations = { "text.generate": { transport: "responses" } };
	assert.equal(resolveTransport(c, "chat"), "responses");
	delete c.meta.operations;
	c.row.transportOverrides = { "text.generate": "responses" };
	assert.equal(resolveTransport(c, "chat"), "responses");
});
