import type {
	CanonicalServerToolResult,
	CanonicalServerToolCall,
	CanonicalServerTool,
	ServerToolKind,
} from "#core/serverTools.ts";

/**
 * Anthropic's server tools in both directions: canonical server tools as the tool definitions
 * Anthropic runs itself, and the blocks it answers with as canonical calls and citations, so a
 * client on any wire sees what Anthropic searched, read or ran.
 */

type Block = Record<string, unknown>;

/** Anthropic takes either an allow list or a block list, not both; the allow list wins. */
function domainFilter(tool: CanonicalServerTool): Block {
	if (tool.allowedDomains?.length) {
		return { allowed_domains: [...tool.allowedDomains] };
	}
	if (tool.blockedDomains?.length) {
		return { blocked_domains: [...tool.blockedDomains] };
	}
	return {};
}

/** The tool version every web-search-capable Claude model accepts, with its fixed name. */
export function anthropicServerToolDefinitions(
	tools: readonly CanonicalServerTool[],
): Block[] {
	return tools.map((tool) => {
		const domains = domainFilter(tool);
		const maxUses =
			tool.maxUses === undefined ? {} : { max_uses: tool.maxUses };
		switch (tool.kind) {
			case "web_search":
				return {
					type: "web_search_20250305",
					name: "web_search",
					...maxUses,
					...domains,
					...(tool.userLocation
						? { user_location: { type: "approximate", ...tool.userLocation } }
						: {}),
				};
			case "web_fetch":
				return {
					type: "web_fetch_20250910",
					name: "web_fetch",
					...maxUses,
					...domains,
					...(tool.maxContentTokens === undefined
						? {}
						: { max_content_tokens: tool.maxContentTokens }),
				};
			case "code_execution":
				return { type: "code_execution_20250825", name: "code_execution" };
			default:
				throw new Error(`Unknown server tool kind: ${String(tool.kind)}`);
		}
	});
}

function kindOf(name: unknown): ServerToolKind | undefined {
	switch (name) {
		case "web_search":
			return "web_search";
		case "web_fetch":
			return "web_fetch";
		case "code_execution":
		case "bash_code_execution":
		case "text_editor_code_execution":
			return "code_execution";
		default:
			return undefined;
	}
}

function errorCode(content: Block): string | undefined {
	return typeof content.error_code === "string"
		? content.error_code
		: undefined;
}

function resultOf(
	kind: ServerToolKind,
	content: unknown,
): { result?: CanonicalServerToolResult; error?: { code: string } } {
	if (Array.isArray(content)) {
		return {
			result: {
				kind: "web_search",
				sources: content.map((item) => {
					const source = item as Block;
					return {
						url: String(source.url ?? ""),
						...(typeof source.title === "string"
							? { title: source.title }
							: {}),
						...(typeof source.page_age === "string"
							? { publishedAt: source.page_age }
							: {}),
					};
				}),
			},
		};
	}
	if (content === null || typeof content !== "object") {
		return { error: { code: "unavailable" } };
	}
	const record = content as Block;
	const code = errorCode(record);
	if (code !== undefined) {
		return { error: { code } };
	}
	if (kind === "web_fetch") {
		const document = record.content as
			| { source?: { data?: unknown; type?: unknown }; title?: unknown }
			| undefined;
		const data = document?.source?.type === "text" ? document.source.data : "";
		return {
			result: {
				kind: "web_fetch",
				url: String(record.url ?? ""),
				content: typeof data === "string" ? data : "",
				...(typeof document?.title === "string"
					? { title: document.title }
					: {}),
				...(typeof record.retrieved_at === "string"
					? { retrievedAt: record.retrieved_at }
					: {}),
			},
		};
	}
	return {
		result: {
			kind: "code_execution",
			stdout: typeof record.stdout === "string" ? record.stdout : "",
			stderr: typeof record.stderr === "string" ? record.stderr : "",
			exitCode:
				typeof record.return_code === "number" ? record.return_code : null,
		},
	};
}

/** One server tool call from its `server_tool_use` block and its result block. */
export function anthropicServerToolCall(
	use: Block,
	result: Block | undefined,
): CanonicalServerToolCall | undefined {
	const kind = kindOf(use.name);
	if (kind === undefined) {
		return undefined;
	}
	const rawInput = (use.input ?? {}) as Block;
	const input =
		kind === "code_execution" && typeof rawInput.command === "string"
			? { code: rawInput.command }
			: rawInput;
	return {
		id: String(use.id ?? ""),
		kind,
		name: String(use.name),
		input,
		executedBy: "provider",
		...(result === undefined ? {} : resultOf(kind, result.content)),
	};
}

/** Every finished server tool call among a response's blocks, in order. */
export function anthropicServerToolCalls(
	blocks: readonly Block[],
): CanonicalServerToolCall[] {
	const results = new Map(
		blocks
			.filter(
				(block) =>
					typeof block.type === "string" && block.type.endsWith("_tool_result"),
			)
			.map((block) => [String(block.tool_use_id), block]),
	);
	return blocks.flatMap((block) => {
		if (block.type !== "server_tool_use") {
			return [];
		}
		const call = anthropicServerToolCall(block, results.get(String(block.id)));
		return call === undefined ? [] : [call];
	});
}

/** Anthropic citations as canonical `url_citation` annotations over the joined text. */
export function anthropicCitationAnnotations(
	blocks: readonly Block[],
): Record<string, unknown>[] {
	const annotations: Record<string, unknown>[] = [];
	let offset = 0;
	for (const block of blocks) {
		if (block.type !== "text" || typeof block.text !== "string") {
			continue;
		}
		const start = offset;
		offset += block.text.length;
		for (const citation of Array.isArray(block.citations)
			? block.citations
			: []) {
			const record = citation as Block;
			if (typeof record.url !== "string") {
				continue;
			}
			annotations.push({
				type: "url_citation",
				url_citation: {
					url: record.url,
					title: typeof record.title === "string" ? record.title : record.url,
					start_index: start,
					end_index: offset,
				},
			});
		}
	}
	return annotations;
}
