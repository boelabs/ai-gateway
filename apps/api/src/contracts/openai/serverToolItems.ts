import {
	type CanonicalServerToolCall,
	type CanonicalServerTool,
	portableServerToolId,
} from "#core/serverTools.ts";

/**
 * A server tool call as the Responses output item that names it: `web_search_call` for searches
 * and page reads (OpenAI reads pages through its search tool, action `open_page`), and
 * `code_interpreter_call` for code.
 */
export function responsesServerToolItem(
	call: CanonicalServerToolCall,
): Record<string, unknown> {
	const status = call.error === undefined ? "completed" : "failed";
	switch (call.kind) {
		case "web_search":
			return {
				type: "web_search_call",
				id: portableServerToolId(call.id),
				status,
				action: {
					type: "search",
					query: String(call.input.query ?? ""),
					...(call.result?.kind === "web_search"
						? {
								sources: call.result.sources.map((source) => ({
									type: "url",
									url: source.url,
								})),
							}
						: {}),
				},
			};
		case "web_fetch":
			return {
				type: "web_search_call",
				id: portableServerToolId(call.id),
				status,
				action: { type: "open_page", url: String(call.input.url ?? "") },
			};
		case "code_execution": {
			const logs =
				call.result?.kind === "code_execution"
					? [call.result.stdout, call.result.stderr].filter(Boolean).join("\n")
					: (call.error?.code ?? "");
			return {
				type: "code_interpreter_call",
				id: portableServerToolId(call.id),
				status,
				code: String(call.input.code ?? ""),
				container_id: "",
				outputs: logs ? [{ type: "logs", logs }] : [],
			};
		}
		default:
			throw new Error(`Unknown server tool kind: ${String(call.kind)}`);
	}
}

/** Server tool calls for Chat Completions, which has no field for them: `provider_specific_fields`. */
export function chatServerToolCalls(
	calls: CanonicalServerToolCall[] | undefined,
): Record<string, unknown> | undefined {
	if (calls === undefined || calls.length === 0) {
		return undefined;
	}
	return {
		server_tool_calls: calls.map((call) => ({
			id: call.id,
			type: call.kind,
			name: call.name,
			input: call.input,
			executed_by: call.executedBy,
			...(call.result === undefined ? {} : { result: call.result }),
			...(call.error === undefined ? {} : { error: call.error }),
		})),
	};
}

function location(
	tool: CanonicalServerTool,
): Record<string, unknown> | undefined {
	return tool.userLocation === undefined
		? undefined
		: { type: "approximate", ...tool.userLocation };
}

/** Canonical server tools as the hosted tools a Responses upstream runs itself. */
export function responsesServerToolDefinitions(
	tools: readonly CanonicalServerTool[],
): Record<string, unknown>[] {
	return tools.flatMap((tool): Record<string, unknown>[] => {
		if (tool.kind === "web_search") {
			const userLocation = location(tool);
			const filters = {
				...(tool.allowedDomains?.length
					? { allowed_domains: [...tool.allowedDomains] }
					: {}),
				...(tool.blockedDomains?.length
					? { blocked_domains: [...tool.blockedDomains] }
					: {}),
			};
			return [
				{
					type: "web_search",
					...(tool.searchContextSize === undefined
						? {}
						: { search_context_size: tool.searchContextSize }),
					...(userLocation === undefined
						? {}
						: { user_location: userLocation }),
					...(Object.keys(filters).length > 0 ? { filters } : {}),
				},
			];
		}
		if (tool.kind === "code_execution") {
			return [{ type: "code_interpreter", container: { type: "auto" } }];
		}
		return [];
	});
}

/** A canonical web search as Chat Completions `web_search_options` (search models only). */
export function chatWebSearchOptions(
	tools: readonly CanonicalServerTool[] | undefined,
): Record<string, unknown> | undefined {
	const tool = tools?.find((candidate) => candidate.kind === "web_search");
	if (tool === undefined) {
		return undefined;
	}
	return {
		...(tool.searchContextSize === undefined
			? {}
			: { search_context_size: tool.searchContextSize }),
		...(tool.userLocation === undefined
			? {}
			: {
					user_location: {
						type: "approximate",
						approximate: { ...tool.userLocation },
					},
				}),
	};
}

/** A hosted tool item an OpenAI upstream returned, as a canonical server tool call. */
export function openAIServerToolCall(
	item: Record<string, unknown>,
): CanonicalServerToolCall | undefined {
	const id = String(item.id ?? "");
	const failed = item.status === "failed";
	if (item.type === "web_search_call") {
		const action = (item.action ?? {}) as Record<string, unknown>;
		if (action.type === "open_page" || action.type === "find_in_page") {
			return {
				id,
				kind: "web_fetch",
				name: "web_search",
				input: { url: String(action.url ?? "") },
				executedBy: "provider",
				...(failed ? { error: { code: "unavailable" } } : {}),
			};
		}
		const sources = Array.isArray(action.sources) ? action.sources : [];
		return {
			id,
			kind: "web_search",
			name: "web_search",
			input: { query: String(action.query ?? "") },
			executedBy: "provider",
			...(failed
				? { error: { code: "unavailable" } }
				: {
						result: {
							kind: "web_search",
							sources: sources
								.map((source) => (source as { url?: unknown }).url)
								.filter((url): url is string => typeof url === "string")
								.map((url) => ({ url })),
						},
					}),
		};
	}
	if (item.type === "code_interpreter_call") {
		const outputs = Array.isArray(item.outputs) ? item.outputs : [];
		const logs = outputs
			.map((output) => (output as { logs?: unknown }).logs)
			.filter((value): value is string => typeof value === "string")
			.join("\n");
		return {
			id,
			kind: "code_execution",
			name: "code_interpreter",
			input: { code: String(item.code ?? "") },
			executedBy: "provider",
			...(failed
				? { error: { code: "unavailable" } }
				: {
						result: {
							kind: "code_execution",
							stdout: logs,
							stderr: "",
							exitCode: null,
						},
					}),
		};
	}
	return undefined;
}
