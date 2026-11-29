import { tokenCountSuccessMetadata } from "./messagesCountTokens.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

test("messages count_tokens records terminal evidence for native and estimated modes", () => {
	const native = tokenCountSuccessMetadata("native", {
		adapterKey: "anthropic",
	});
	assert.deepEqual(native.tokenCount, { mode: "native" });
	assert.equal(native.adapterKey, "anthropic");
	assert.deepEqual(native.terminal, {
		outcome: "completed",
		reason: "stop",
		usage: null,
	});

	const estimated = tokenCountSuccessMetadata("estimated");
	assert.deepEqual(estimated.tokenCount, { mode: "estimated" });
	assert.deepEqual(estimated.terminal, {
		outcome: "completed",
		reason: "stop",
		usage: null,
	});
});
