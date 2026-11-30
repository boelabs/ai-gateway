import type {
	CanonicalServerTool,
	ServerToolLocation,
	ServerToolKind,
} from "#core/serverTools.ts";

/** Each wire's way to ask for a server-side tool, read into the canonical form. */

const LOCATION_FIELDS = ["city", "region", "country", "timezone"] as const;

export function locationFrom(value: unknown): ServerToolLocation | undefined {
	if (value === null || typeof value !== "object") {
		return undefined;
	}
	const record = value as Record<string, unknown>;
	const location: ServerToolLocation = {};
	for (const key of LOCATION_FIELDS) {
		if (typeof record[key] === "string") {
			location[key] = record[key];
		}
	}
	return Object.keys(location).length > 0 ? location : undefined;
}

function strings(value: unknown): string[] | undefined {
	return Array.isArray(value) && value.every((item) => typeof item === "string")
		? [...value]
		: undefined;
}

function positiveInteger(value: unknown): number | undefined {
	return typeof value === "number" && Number.isInteger(value) && value > 0
		? value
		: undefined;
}

function contextSize(value: unknown): CanonicalServerTool["searchContextSize"] {
	return value === "low" || value === "medium" || value === "high"
		? value
		: undefined;
}

function tool(
	kind: ServerToolKind,
	name: string,
	options: {
		[K in keyof Omit<CanonicalServerTool, "kind" | "name">]:
			| CanonicalServerTool[K]
			| undefined;
	},
): CanonicalServerTool {
	const out: CanonicalServerTool = { kind, name };
	for (const [key, value] of Object.entries(options)) {
		if (value !== undefined) {
			(out as unknown as Record<string, unknown>)[key] = value;
		}
	}
	return out;
}

const ANTHROPIC_KINDS: readonly [RegExp, ServerToolKind][] = [
	[/^web_search_\d{8}$/u, "web_search"],
	[/^web_fetch_\d{8}$/u, "web_fetch"],
	[/^code_execution_\d{8}$/u, "code_execution"],
];

/** The server tool kind of an Anthropic tool type (`web_search_20250305`), if it is one. */
export function anthropicServerToolKind(
	type: unknown,
): ServerToolKind | undefined {
	return typeof type === "string"
		? ANTHROPIC_KINDS.find(([pattern]) => pattern.test(type))?.[1]
		: undefined;
}

/** An Anthropic server tool definition (`{ type: "web_search_20250305", name, max_uses, ... }`). */
export function serverToolFromAnthropic(
	raw: Record<string, unknown>,
): CanonicalServerTool | undefined {
	const kind = anthropicServerToolKind(raw.type);
	if (kind === undefined) {
		return undefined;
	}
	return tool(kind, typeof raw.name === "string" ? raw.name : kind, {
		maxUses: positiveInteger(raw.max_uses),
		allowedDomains: strings(raw.allowed_domains),
		blockedDomains: strings(raw.blocked_domains),
		userLocation: locationFrom(raw.user_location),
		maxContentTokens: positiveInteger(raw.max_content_tokens),
	});
}

/** A Responses hosted tool (`web_search`, `web_search_preview`, `code_interpreter`). */
export function serverToolFromResponses(
	raw: Record<string, unknown>,
): CanonicalServerTool | undefined {
	const type = typeof raw.type === "string" ? raw.type : "";
	if (type.startsWith("web_search")) {
		const filters = raw.filters as Record<string, unknown> | undefined;
		return tool("web_search", "web_search", {
			allowedDomains: strings(filters?.allowed_domains),
			blockedDomains: strings(filters?.blocked_domains),
			userLocation: locationFrom(raw.user_location),
			searchContextSize: contextSize(raw.search_context_size),
		});
	}
	if (type === "code_interpreter") {
		return tool("code_execution", "code_interpreter", {});
	}
	return undefined;
}

/** Chat Completions `web_search_options`. */
export function serverToolFromChatWebSearch(
	options: Record<string, unknown>,
): CanonicalServerTool {
	const location = options.user_location as
		| { approximate?: unknown }
		| undefined;
	return tool("web_search", "web_search", {
		userLocation: locationFrom(location?.approximate),
		searchContextSize: contextSize(options.search_context_size),
	});
}
