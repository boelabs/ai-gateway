import type { CanonicalChatRequest } from "#core/canonical.ts";
import { stickySession } from "./sticky.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

function request(
	messages: CanonicalChatRequest["messages"],
	promptCacheKey?: string,
): CanonicalChatRequest {
	return {
		callType: "chat",
		model: "m",
		stream: false,
		messages,
		...(promptCacheKey === undefined ? {} : { promptCacheKey }),
	};
}

const opening = { role: "user", content: "Plan my trip" } as const;

test("later turns of a conversation keep its session, whatever the system prompt does", () => {
	const first = stickySession(
		request([{ role: "system", content: "It is 10:00" }, opening]),
		"key-1",
		undefined,
	);
	const later = stickySession(
		request([
			{ role: "system", content: "It is 10:05" },
			{ role: "user", content: [{ type: "text", text: "Plan my trip" }] },
			{ role: "assistant", content: "Where to?" },
			{ role: "user", content: "Lisbon" },
		]),
		"key-1",
		undefined,
	);
	assert.ok(first);
	assert.equal(later, first);
});

test("the header wins over prompt_cache_key, which wins over the opening message", () => {
	const both = request([opening], "cache-key");
	const other = request([{ role: "user", content: "Hi" }], "cache-key");
	assert.equal(
		stickySession(both, "k", undefined),
		stickySession(other, "k", undefined),
	);
	assert.notEqual(
		stickySession(both, "k", "s-1"),
		stickySession(both, "k", undefined),
	);
	assert.equal(
		stickySession(both, "k", "s-1"),
		stickySession(request([opening]), "k", " s-1 "),
	);
	assert.notEqual(
		stickySession(both, "k", "s-1"),
		stickySession(both, "k", "s-2"),
	);
});

test("two callers never share a session", () => {
	assert.notEqual(
		stickySession(request([opening]), "a", "s"),
		stickySession(request([opening]), "b", "s"),
	);
});

test("a conversation with nothing to identify it has no session", () => {
	assert.equal(stickySession(request([]), "k", undefined), undefined);
	assert.equal(
		stickySession(request([opening]), "k", "  ") === undefined,
		false,
	);
});
