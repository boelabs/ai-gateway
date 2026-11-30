import type { CanonicalChatRequest } from "#core/canonical.ts";

/**
 * A request rewritten for a transport other than the client's own wire, and the public parameters
 * that transport cannot carry. Those are already gone from `request`; the parameter policy decides
 * whether that is acceptable (`drop`, `allow`) or rules the deployment out (`error`).
 */
export interface ForeignTransportLowering {
	request: CanonicalChatRequest;
	lost: string[];
}

/** Readable strings in a hosted or server tool payload; encrypted and binary payloads stay out. */
const VISIBLE_KEYS = new Set([
	"title",
	"url",
	"text",
	"query",
	"queries",
	"stdout",
	"stderr",
	"logs",
	"output",
	"content",
	"source",
	"name",
	"error",
	"error_code",
]);

export function visibleText(value: unknown, depth = 0): string[] {
	if (depth > 6) {
		return [];
	}
	if (typeof value === "string") {
		return value.length > 0 ? [value] : [];
	}
	if (Array.isArray(value)) {
		return value.flatMap((item) => visibleText(item, depth + 1));
	}
	if (value === null || typeof value !== "object") {
		return [];
	}
	return Object.entries(value).flatMap(([key, item]) =>
		VISIBLE_KEYS.has(key) ? visibleText(item, depth + 1) : [],
	);
}
