import { advancedCount, advancedDraft, advancedFields } from "./advanced.ts";
import { relevantRates } from "./pricing.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

test("an empty form has nothing set, and zero limits are no limit", () => {
	const draft = advancedDraft();
	assert.equal(advancedCount(draft), 0);
	assert.deepEqual(advancedFields(draft), {
		label: null,
		failureDomain: null,
		enabled: true,
		tpmLimit: null,
		rpmLimit: null,
	});
});

test("the closed section counts what is set", () => {
	const draft = { ...advancedDraft(), label: "eu", rpmLimit: 10 };
	assert.equal(advancedCount(draft), 2);
	assert.equal(advancedCount({ ...draft, enabled: false }), 3);
});

test("pricing asks for the model's rates and never hides one already set", () => {
	assert.deepEqual(relevantRates(["rerank"], undefined), [
		"inputCentsPerMTokens",
		"searchUnitCents",
	]);
	assert.deepEqual(
		relevantRates(["embedding.create"], {
			tiers: [{ aboveInputTokens: 1, audioInputCentsPerMTokens: 0 }],
		}),
		["inputCentsPerMTokens", "audioInputCentsPerMTokens"],
	);
});
