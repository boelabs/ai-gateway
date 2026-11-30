import type {
	CanonicalServerToolCall,
	CanonicalServerTool,
} from "#core/serverTools.ts";

/**
 * Gemini's built-in tools in both directions: canonical server tools as `googleSearch`,
 * `urlContext` and `codeExecution`, and what Gemini reports about them (grounding, URL context,
 * executed code) as canonical calls and `url_citation` annotations.
 */

type Record_ = Record<string, unknown>;

export function geminiServerToolDefinitions(
	tools: readonly CanonicalServerTool[],
): Record_[] {
	return tools.map((tool) => {
		switch (tool.kind) {
			case "web_search":
				return { googleSearch: {} };
			case "web_fetch":
				return { urlContext: {} };
			case "code_execution":
				return { codeExecution: {} };
			default:
				throw new Error(`Unknown server tool kind: ${String(tool.kind)}`);
		}
	});
}

export interface GeminiGrounding {
	groundingMetadata?: {
		webSearchQueries?: string[];
		groundingChunks?: Array<{ web?: { uri?: string; title?: string } }>;
		groundingSupports?: Array<{
			segment?: { startIndex?: number; endIndex?: number };
			groundingChunkIndices?: number[];
		}>;
	};
	urlContextMetadata?: {
		urlMetadata?: Array<{ retrievedUrl?: string; urlRetrievalStatus?: string }>;
	};
}

export interface GeminiToolPart {
	executableCode?: { language?: string; code?: string };
	codeExecutionResult?: { outcome?: string; output?: string };
}

/** Server tool calls a Gemini candidate reports, in the order searches, page reads, then code. */
export function geminiServerToolCalls(
	candidate: GeminiGrounding,
	parts: readonly GeminiToolPart[],
	idPrefix: string,
): CanonicalServerToolCall[] {
	const calls: CanonicalServerToolCall[] = [];
	const grounding = candidate.groundingMetadata;
	const sources = (grounding?.groundingChunks ?? []).flatMap((chunk) =>
		typeof chunk.web?.uri === "string"
			? [
					{
						url: chunk.web.uri,
						...(typeof chunk.web.title === "string"
							? { title: chunk.web.title }
							: {}),
					},
				]
			: [],
	);
	for (const [index, query] of (grounding?.webSearchQueries ?? []).entries()) {
		calls.push({
			id: `${idPrefix}_search_${index}`,
			kind: "web_search",
			name: "google_search",
			input: { query },
			executedBy: "provider",
			// Gemini reports the pages its answer used, not which query found each one.
			result: { kind: "web_search", sources: index === 0 ? sources : [] },
		});
	}
	for (const [index, entry] of (
		candidate.urlContextMetadata?.urlMetadata ?? []
	).entries()) {
		const ok = entry.urlRetrievalStatus === "URL_RETRIEVAL_STATUS_SUCCESS";
		calls.push({
			id: `${idPrefix}_fetch_${index}`,
			kind: "web_fetch",
			name: "url_context",
			input: { url: entry.retrievedUrl ?? "" },
			executedBy: "provider",
			...(ok
				? {
						result: {
							kind: "web_fetch",
							url: entry.retrievedUrl ?? "",
							content: "",
						},
					}
				: { error: { code: "url_not_accessible" } }),
		});
	}
	let pendingCode: string | undefined;
	let codeIndex = 0;
	for (const part of parts) {
		if (part.executableCode !== undefined) {
			pendingCode = part.executableCode.code ?? "";
		}
		if (part.codeExecutionResult !== undefined) {
			const ok = part.codeExecutionResult.outcome === "OUTCOME_OK";
			calls.push({
				id: `${idPrefix}_code_${codeIndex++}`,
				kind: "code_execution",
				name: "code_execution",
				input: { code: pendingCode ?? "" },
				executedBy: "provider",
				result: {
					kind: "code_execution",
					stdout: ok ? (part.codeExecutionResult.output ?? "") : "",
					stderr: ok ? "" : (part.codeExecutionResult.output ?? ""),
					exitCode: ok ? 0 : 1,
				},
			});
			pendingCode = undefined;
		}
	}
	return calls;
}

/** Gemini grounding supports as `url_citation` annotations over the candidate's text. */
export function geminiCitationAnnotations(
	candidate: GeminiGrounding,
): Record_[] {
	const grounding = candidate.groundingMetadata;
	const chunks = grounding?.groundingChunks ?? [];
	return (grounding?.groundingSupports ?? []).flatMap((support) =>
		(support.groundingChunkIndices ?? []).flatMap((index) => {
			const web = chunks[index]?.web;
			if (typeof web?.uri !== "string") {
				return [];
			}
			return [
				{
					type: "url_citation",
					url_citation: {
						url: web.uri,
						title: web.title ?? web.uri,
						start_index: support.segment?.startIndex ?? 0,
						end_index: support.segment?.endIndex ?? 0,
					},
				},
			];
		}),
	);
}
