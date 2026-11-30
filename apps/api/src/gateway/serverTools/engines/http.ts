import { ServerToolError } from "../engine.ts";

/**
 * One call to a tool provider's fixed API. Provider errors become what the model is told
 * (`too_many_requests`, `unavailable`), never a gateway failure: the model can still answer.
 */
export async function providerJson(
	url: string,
	init: {
		method: "GET" | "POST" | "DELETE";
		headers: Record<string, string>;
		body?: unknown;
	},
	signal: AbortSignal,
): Promise<unknown> {
	let response: Response;
	try {
		response = await fetch(url, {
			method: init.method,
			headers: {
				accept: "application/json",
				...(init.body === undefined
					? {}
					: { "content-type": "application/json" }),
				...init.headers,
			},
			...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
			signal,
		});
	} catch (cause) {
		if (signal.aborted) {
			throw cause;
		}
		throw new ServerToolError(
			"unavailable",
			"the tool provider could not be reached",
		);
	}
	if (response.status === 429) {
		await response.body?.cancel();
		throw new ServerToolError(
			"too_many_requests",
			"the tool provider is rate limiting",
		);
	}
	if (!response.ok) {
		await response.body?.cancel();
		throw new ServerToolError(
			"unavailable",
			`the tool provider answered HTTP ${response.status}`,
		);
	}
	if (init.method === "DELETE") {
		await response.body?.cancel();
		return null;
	}
	try {
		return await response.json();
	} catch {
		throw new ServerToolError(
			"unavailable",
			"the tool provider sent invalid JSON",
		);
	}
}

export function record(value: unknown): Record<string, unknown> {
	return value !== null && typeof value === "object" && !Array.isArray(value)
		? (value as Record<string, unknown>)
		: {};
}

export function list(value: unknown): Record<string, unknown>[] {
	return Array.isArray(value) ? value.map(record) : [];
}

export function text(value: unknown): string | undefined {
	return typeof value === "string" && value.length > 0 ? value : undefined;
}
