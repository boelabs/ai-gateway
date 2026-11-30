import {
	type CanonicalServerToolCall,
	isGatewayServerToolId,
	portableServerToolId,
} from "#core/serverTools.ts";

/**
 * Server tool calls the gateway ran, as the Anthropic blocks a Messages client reads (Claude
 * Code's WebSearch reads `web_search_tool_result`), and those blocks read back as text when the
 * client replays them: no provider ever made these calls, so none may receive them.
 *
 * Anthropic's `encrypted_content` is opaque to clients; here it carries the result's snippet, so a
 * replayed search keeps what the model read.
 */

function encodeSnippet(snippet: string | undefined): string {
	return snippet === undefined
		? ""
		: Buffer.from(JSON.stringify({ snippet }), "utf8").toString("base64url");
}

function decodeSnippet(value: unknown): string | undefined {
	if (typeof value !== "string" || value.length === 0) {
		return undefined;
	}
	try {
		const parsed = JSON.parse(Buffer.from(value, "base64url").toString("utf8"));
		return typeof parsed?.snippet === "string" ? parsed.snippet : undefined;
	} catch {
		return undefined;
	}
}

function resultBlock(call: CanonicalServerToolCall): Record<string, unknown> {
	const base = { tool_use_id: portableServerToolId(call.id) };
	switch (call.kind) {
		case "web_search":
			return {
				type: "web_search_tool_result",
				...base,
				content:
					call.result?.kind === "web_search"
						? call.result.sources.map((source) => ({
								type: "web_search_result",
								url: source.url,
								title: source.title ?? source.url,
								...(source.publishedAt ? { page_age: source.publishedAt } : {}),
								encrypted_content: encodeSnippet(source.snippet),
							}))
						: {
								type: "web_search_tool_result_error",
								error_code: call.error?.code ?? "unavailable",
							},
			};
		case "web_fetch":
			return {
				type: "web_fetch_tool_result",
				...base,
				content:
					call.result?.kind === "web_fetch"
						? {
								type: "web_fetch_result",
								url: call.result.url,
								...(call.result.retrievedAt
									? { retrieved_at: call.result.retrievedAt }
									: {}),
								content: {
									type: "document",
									source: {
										type: "text",
										media_type: "text/plain",
										data: call.result.content,
									},
									...(call.result.title ? { title: call.result.title } : {}),
								},
							}
						: {
								type: "web_fetch_tool_error",
								error_code: call.error?.code ?? "unavailable",
							},
			};
		case "code_execution":
			return {
				type: "code_execution_tool_result",
				...base,
				content:
					call.result?.kind === "code_execution"
						? {
								type: "code_execution_result",
								stdout: call.result.stdout,
								stderr: call.result.stderr,
								return_code: call.result.exitCode ?? 1,
								content: [],
							}
						: {
								type: "code_execution_tool_result_error",
								error_code: call.error?.code ?? "unavailable",
							},
			};
		default:
			throw new Error(`Unknown server tool kind: ${String(call.kind)}`);
	}
}

/** The two blocks of one server tool call: the call and its result. */
export function anthropicServerToolBlocks(
	call: CanonicalServerToolCall,
): Record<string, unknown>[] {
	return [
		{
			type: "server_tool_use",
			id: portableServerToolId(call.id),
			name: call.name,
			input: call.input,
		},
		resultBlock(call),
	];
}

/** Whether a block is the gateway's own server tool call or result. */
export function isGatewayServerToolBlock(
	block: Record<string, unknown>,
): boolean {
	return block.type === "server_tool_use"
		? isGatewayServerToolId(block.id)
		: typeof block.type === "string" &&
				block.type.endsWith("_tool_result") &&
				isGatewayServerToolId(block.tool_use_id);
}

function errorText(content: Record<string, unknown>): string | undefined {
	return typeof content.error_code === "string"
		? `Error: ${content.error_code}`
		: undefined;
}

/** One of the gateway's blocks as the text the model read when the call ran. */
export function gatewayServerToolBlockText(
	block: Record<string, unknown>,
): string {
	if (block.type === "server_tool_use") {
		return `[${String(block.name)} ${JSON.stringify(block.input ?? {})}]`;
	}
	const { content } = block;
	if (Array.isArray(content)) {
		return content
			.map((item, index) => {
				const result = item as Record<string, unknown>;
				const snippet = decodeSnippet(result.encrypted_content);
				return [
					`${index + 1}. ${String(result.title ?? result.url)}`,
					`   ${String(result.url)}`,
					...(typeof result.page_age === "string"
						? [`   ${result.page_age}`]
						: []),
					...(snippet ? [`   ${snippet}`] : []),
				].join("\n");
			})
			.join("\n");
	}
	if (content === null || typeof content !== "object") {
		return "";
	}
	const record = content as Record<string, unknown>;
	const error = errorText(record);
	if (error !== undefined) {
		return error;
	}
	if (record.type === "web_fetch_result") {
		const document = record.content as
			| { source?: { data?: unknown }; title?: unknown }
			| undefined;
		return `${typeof document?.title === "string" ? `${document.title}\n` : ""}${String(document?.source?.data ?? "")}`;
	}
	return [
		`exit code: ${String(record.return_code ?? "unknown")}`,
		...(record.stdout ? [`stdout:\n${String(record.stdout)}`] : []),
		...(record.stderr ? [`stderr:\n${String(record.stderr)}`] : []),
	].join("\n");
}
