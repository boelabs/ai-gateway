import type { CanonicalChatRequest } from "#core/canonical.ts";
import { createHash } from "node:crypto";
import { redis } from "#cache/redis.ts";

/**
 * Sticky routing: which deployment a conversation is being served by, in Redis so every replica
 * agrees. The pin is renewed by each success, so it lasts as long as the conversation stays active
 * and moves with it when another deployment has to take over.
 */
const STICKY_TTL_SECONDS = 3600;

const kSticky = (publicModel: string, session: string) =>
	`rt:sticky:${createHash("sha256").update(publicModel).update("\0").update(session).digest("hex")}`;

export function getStickyDeployment(
	publicModel: string,
	session: string,
): Promise<string | null> {
	return redis.get(kSticky(publicModel, session));
}

export async function setStickyDeployment(
	publicModel: string,
	session: string,
	deploymentId: string,
): Promise<void> {
	await redis.set(
		kSticky(publicModel, session),
		deploymentId,
		"EX",
		STICKY_TTL_SECONDS,
	);
}

/** Text of the first user message: the part of a conversation every later turn repeats. */
function openingText(request: CanonicalChatRequest): string {
	const content = request.messages.find(
		(message) => message.role === "user",
	)?.content;
	if (typeof content === "string") {
		return content;
	}
	return (content ?? [])
		.map((part) => (part.type === "text" ? part.text : ""))
		.join("");
}

/** What tells this conversation apart, and where it came from. */
function identity(
	request: CanonicalChatRequest,
	sessionHeader: string | undefined,
): [source: string, value: string] {
	const header = sessionHeader?.trim();
	if (header) {
		return ["session", header];
	}
	return request.promptCacheKey
		? ["cache", request.promptCacheKey]
		: ["opening", openingText(request)];
}

/**
 * Identifies the conversation a chat request belongs to: what the client says (`x-session-id`, then
 * `prompt_cache_key`), or how the conversation opened. The system prompt is left out because agents
 * change it between turns. Scoped to the caller, so two keys never share a pin.
 */
export function stickySession(
	request: CanonicalChatRequest,
	caller: string,
	sessionHeader: string | undefined,
): string | undefined {
	const [source, value] = identity(request, sessionHeader);
	return value
		? createHash("sha256")
				.update(JSON.stringify([caller, source]))
				.update(value)
				.digest("hex")
		: undefined;
}
