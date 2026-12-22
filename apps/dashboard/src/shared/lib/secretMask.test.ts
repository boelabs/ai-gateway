import { maskedSecret, replacementFor } from "./secretMask.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

const mask = maskedSecret("A1B2");

test("any edit of a masked secret drops the mask", () => {
	assert.equal(replacementFor(mask, `${mask}x`), "x");
	assert.equal(replacementFor(mask, `x${mask}`), "x");
	assert.equal(replacementFor(mask, mask.slice(0, -1)), "");
	assert.equal(replacementFor(mask, mask.slice(1)), "");
	assert.equal(replacementFor(mask, ""), "");
});

test("a pasted secret is kept whole, even when it ends like the old one", () => {
	assert.equal(replacementFor(mask, "sk-new-A1B2"), "sk-new-A1B2");
	assert.equal(replacementFor(mask, `${mask}sk-new-A1B2`), "sk-new-A1B2");
});
