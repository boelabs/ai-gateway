import { assertStrictTextRequestSupported } from "#gateway/textRequestValidation.ts";
import { lowerMessagesRequest } from "#contracts/anthropic/foreignTransport.ts";
import type { ForeignTransportLowering } from "#contracts/foreignTransport.ts";
import type { DeploymentCandidate } from "#gateway/deploymentCandidates.ts";
import { getServerToolsRuntime } from "#gateway/serverTools/runtime.ts";
import { estimateTokenReservation } from "#router/tokenReservation.ts";
import { resolveServerTools } from "#gateway/serverTools/resolve.ts";
import type { RouteOptions, RouteResult } from "#router/index.ts";
import { NO_SERVER_TOOLS } from "#gateway/serverTools/engine.ts";
import { runServerToolLoop } from "#gateway/serverTools/loop.ts";
import { chatChunkSemantic } from "#gateway/streamLifecycle.ts";
import type { EffectiveSettings } from "#router/settings.ts";
import type { UpstreamTransport } from "#core/transport.ts";
import type { ChatExecResult } from "#gateway/executor.ts";
import type { AdapterContext } from "#adapters/types.ts";
import { resolveTransport } from "#router/transport.ts";
import { usageQuotaForRequest } from "./pipeline.ts";
import { executeChat } from "#gateway/executor.ts";
import { stickySession } from "#router/sticky.ts";
import { GatewayError } from "#core/errors.ts";
import { getAuth } from "#auth/middleware.ts";
import type { AppEnv } from "#auth/types.ts";
import { route } from "#router/index.ts";
import type { Context } from "hono";

import {
	type UnsupportedParameterStrategy,
	applyUnsupportedParameterPolicy,
	assertSupportedChatParameters,
	type ParameterPolicyResult,
	withRequestParameters,
	withAdapterParameters,
} from "#catalog/parameters.ts";

import {
	type ContentInputResolutionMetadata,
	MAX_PORTABLE_CONTENT_INPUT_BYTES,
	createContentInputResolver,
	type ContentInputResolver,
} from "#files/requestContentInputs.ts";

import {
	lowerChatCompletionsRequest,
	lowerResponsesRequest,
} from "#contracts/openai/foreignTransport.ts";

import type {
	CanonicalChatStreamChunk,
	CanonicalChatRequest,
} from "#core/canonical.ts";

export type ParameterPolicyRecorder = (result: ParameterPolicyResult) => void;
export type ChatCandidateExecutor = (
	candidate: DeploymentCandidate,
	ctx: AdapterContext,
	request: CanonicalChatRequest,
) => Promise<ChatExecResult>;

/**
 * The transport a chat request needs when an adapter's default cannot carry it: the client's own
 * wire for features only that wire has, and Chat Completions for its portable controls that
 * Responses lacks (`n` above one, `stop`, `seed`). A deployment override or the model's declared
 * transport still wins; the parameter policy then handles whatever that transport cannot carry.
 */
export function preferredChatTransport(
	req: CanonicalChatRequest,
): UpstreamTransport | undefined {
	if (req.requiresNativeWire) {
		return req.publicWire ?? "chat_completions";
	}
	if (
		(req.n ?? 1) > 1 ||
		(req.stop?.length ?? 0) > 0 ||
		req.seed !== undefined
	) {
		return "chat_completions";
	}
	return undefined;
}

/**
 * The request as one transport receives it, and the public parameters that transport cannot carry.
 * On the client's own wire nothing changes. On any other, the client's contract translates what has
 * an equivalent there (`lowerMessagesRequest`, `lowerChatCompletionsRequest`,
 * `lowerResponsesRequest`); what is left is dropped or refused by the parameter policy like any
 * other unsupported parameter.
 */
export function requestForTransport(
	req: CanonicalChatRequest,
	transport: UpstreamTransport,
): ForeignTransportLowering {
	const publicWire = req.publicWire ?? "chat_completions";
	if (transport === publicWire) {
		return { request: req, lost: [] };
	}
	switch (publicWire) {
		case "messages":
			return lowerMessagesRequest(req);
		case "responses":
			return lowerResponsesRequest(req, transport);
		default:
			return lowerChatCompletionsRequest(req, transport);
	}
}

function lostParametersError(lost: readonly string[]): GatewayError {
	return new GatewayError({
		class: "bad_request",
		code: "unsupported_parameter",
		message: `The selected deployment's transport cannot carry parameter(s): ${lost.join(", ")}`,
		param: lost[0] ?? null,
	});
}

export function parameterEligibility(
	req: CanonicalChatRequest,
	strategy: UnsupportedParameterStrategy,
): RouteOptions["candidateEligibility"] | undefined {
	if (strategy !== "error") {
		return undefined;
	}
	return (candidate) => {
		const transport = resolveTransport(
			candidate,
			"chat",
			preferredChatTransport(req),
		);
		const lowered = requestForTransport(req, transport);
		if (lowered.lost.length > 0) {
			throw lostParametersError(lowered.lost);
		}
		assertSupportedChatParameters(
			lowered.request,
			candidateParameterMeta(candidate, transport, lowered.request),
		);
	};
}

/**
 * The candidate's metadata as the parameter policy sees it for this request: its adapter's
 * per-transport declarations underneath the catalog, and what the request itself rules out on top.
 */
export function candidateParameterMeta(
	candidate: DeploymentCandidate,
	transport: UpstreamTransport,
	req: CanonicalChatRequest,
) {
	const meta = withAdapterParameters(
		candidate.meta,
		candidate.adapter.chatParameters?.[transport],
	);
	return withRequestParameters(
		meta,
		candidate.adapter.chatRequestParameters?.(req, {
			upstreamModel: candidate.upstreamModel,
			meta,
			transport,
		}),
	);
}

/**
 * The request one candidate receives: already translated for its transport (`requestForTransport`),
 * then stripped of what the model cannot take. Parameters the transport could not carry count as dropped; under `error`
 * `parameterEligibility` already ruled the candidate out for them.
 */
export function requestForCandidate(
	lowered: { request: CanonicalChatRequest; lost: readonly string[] },
	candidate: DeploymentCandidate,
	transport: UpstreamTransport,
	strategy: UnsupportedParameterStrategy,
	record: ParameterPolicyRecorder,
): CanonicalChatRequest {
	const result = applyUnsupportedParameterPolicy(
		lowered.request,
		candidateParameterMeta(candidate, transport, lowered.request),
		strategy,
	);
	record(
		lowered.lost.length === 0
			? result
			: {
					...result,
					unsupportedParameters: [
						...new Set([...result.unsupportedParameters, ...lowered.lost]),
					].sort(),
					droppedParameters: [
						...new Set([...result.droppedParameters, ...lowered.lost]),
					].sort(),
				},
	);
	return result.request;
}

/**
 * Shared routing wiring for /v1/chat/completions, /v1/messages, and /v1/responses: resolves parameter
 * eligibility/policy for `canonical.model` and routes to a "chat" candidate. Kept in one place so a
 * fix to this wiring (eligibility, policy application, candidate execution) does not have to be
 * copy-pasted into all three endpoints and risk drifting between them.
 */
export async function routeChat(
	c: Context<AppEnv>,
	canonical: CanonicalChatRequest,
	requestId: string,
	settings: EffectiveSettings,
	options?: {
		signal?: AbortSignal;
		execute?: ChatCandidateExecutor;
		preferredDeploymentId?: string;
		operationId?: string;
	},
): Promise<{
	routing: RouteResult<ChatExecResult>;
	parameterPolicy: ParameterPolicyResult | null;
	contentInputResolution: ContentInputResolutionMetadata | null;
}> {
	let parameterPolicy: ParameterPolicyResult | null = null;
	let contentInputResolution: ContentInputResolutionMetadata | null = null;
	const policy =
		settings.executionPolicies.chat[canonical.stream ? "stream" : "json"];
	const totalDeadlineAt = Date.now() + policy.totalMs;
	const serverTools = canonical.serverTools?.length
		? await getServerToolsRuntime()
		: NO_SERVER_TOOLS;
	const clientSignal = options?.signal ?? c.req.raw.signal;
	const contentSignal = AbortSignal.any([
		clientSignal,
		AbortSignal.timeout(Math.max(1, totalDeadlineAt - Date.now())),
	]);
	const contentInputResolver = createContentInputResolver(
		canonical,
		contentSignal,
	);
	const eligibility = parameterEligibility(
		canonical,
		settings.unsupportedParameterStrategy,
	);
	const preferredTransport = preferredChatTransport(canonical);
	// The request's own input bound is the same for every candidate: computed once.
	const requestInputTokens = estimateTokenReservation(canonical).inputTokens;
	const transportForCandidate = (candidate: DeploymentCandidate) =>
		resolveTransport(candidate, "chat", preferredTransport);
	// One translation per transport, shared by eligibility, preference and execution, with the
	// content resolver for what that transport actually receives.
	const byTransport = new Map<
		UpstreamTransport,
		| {
				lowered: ReturnType<typeof requestForTransport>;
				resolver: ContentInputResolver;
		  }
		| { error: unknown }
	>();
	const forTransport = (transport: UpstreamTransport) => {
		let entry = byTransport.get(transport);
		if (entry === undefined) {
			try {
				const lowered = requestForTransport(canonical, transport);
				entry = {
					lowered,
					resolver:
						lowered.request === canonical
							? contentInputResolver
							: createContentInputResolver(lowered.request, contentSignal),
				};
			} catch (error) {
				entry = { error };
			}
			byTransport.set(transport, entry);
		}
		if ("error" in entry) {
			throw entry.error;
		}
		return entry;
	};
	// Where each server tool runs on a candidate: natively, in the gateway, or nowhere.
	const toolsFor = (
		candidate: DeploymentCandidate,
		transport: UpstreamTransport,
	) =>
		resolveServerTools(
			forTransport(transport).lowered.request,
			candidate,
			transport,
			serverTools,
		);
	const candidateEligibility: NonNullable<
		RouteOptions["candidateEligibility"]
	> = (candidate) => {
		eligibility?.(candidate);
		const transport = transportForCandidate(candidate);
		const { resolver } = forTransport(transport);
		const tools = toolsFor(candidate, transport);
		if (
			settings.unsupportedParameterStrategy === "error" &&
			tools.lost.length > 0
		) {
			throw lostParametersError(tools.lost);
		}
		assertStrictTextRequestSupported(tools.request, candidate.meta);
		candidate.adapter.assertChatRequestSupported?.(tools.request, {
			upstreamModel: candidate.upstreamModel,
			meta: candidate.meta,
			transport,
		});
		resolver.assertCandidate(candidate, transport);
	};
	// A deployment that carries the whole request is tried before one that would lose part of it.
	const losesNothing = (candidate: DeploymentCandidate) => {
		try {
			const transport = transportForCandidate(candidate);
			return (
				forTransport(transport).lowered.lost.length === 0 &&
				toolsFor(candidate, transport).lost.length === 0
			);
		} catch {
			return false;
		}
	};
	const auth = getAuth(c);
	const session =
		settings.routingStrategy === "sticky"
			? stickySession(
					canonical,
					auth.type === "virtual" ? auth.key.id : auth.type,
					c.req.header("x-session-id"),
				)
			: undefined;
	const previouslyFailed = new Set<string>();
	// Shared across every re-entry below, so the whole request spends at most one transient signal
	// per deployment instead of one per retry.
	const countedTransientDeployments = new Set<string>();
	let remainingAttempts = policy.maxAttempts;
	const failedAttemptLog: RouteResult<ChatExecResult>["attemptLog"] = [];
	let failedAttempts = 0;
	let usedFallback = false;
	const runRoute = () =>
		route<ChatExecResult>(
			canonical.model,
			"chat",
			{
				clientSignal,
				requestId,
				executionMode: canonical.stream ? "stream" : "json",
				maxAttempts: remainingAttempts,
				totalDeadlineAt,
				previousDeploymentIds: previouslyFailed,
				attemptOrdinalOffset: failedAttempts,
				countedTransientDeployments,
				...(options?.operationId ? { operationId: options.operationId } : {}),
				...(session === undefined ? {} : { stickySession: session }),
				...(options?.preferredDeploymentId
					? { preferredDeploymentId: options.preferredDeploymentId }
					: {}),
				candidateEligibility,
				prefersCandidate: losesNothing,
				...(preferredTransport === undefined
					? {}
					: { preferredTransport: () => preferredTransport }),
				tokenReservation: (candidate) => ({
					inputTokens:
						requestInputTokens +
						(contentInputResolver.hasOpaqueInputs
							? (candidate.meta.maxInputTokens ??
								MAX_PORTABLE_CONTENT_INPUT_BYTES)
							: 0),
					outputTokens: Math.max(
						0,
						canonical.maxTokens ?? candidate.meta.maxOutputTokens ?? 0,
					),
				}),
				usageQuota: usageQuotaForRequest(c),
			},
			async (cand, ctx) => {
				const { lowered, resolver } = forTransport(ctx.transport);
				const resolved = await resolver.resolveForCandidate(
					cand,
					ctx.transport,
				);
				contentInputResolution = resolved.metadata ?? null;
				const tools = resolveServerTools(
					resolved.request,
					cand,
					ctx.transport,
					serverTools,
				);
				const candidateRequest = requestForCandidate(
					{ request: tools.request, lost: [...lowered.lost, ...tools.lost] },
					cand,
					ctx.transport,
					settings.unsupportedParameterStrategy,
					(result) => {
						parameterPolicy = result;
					},
				);
				const execute = (request: CanonicalChatRequest) =>
					options?.execute
						? options.execute(cand, ctx, request)
						: executeChat(cand.adapter, request, ctx);
				return tools.gateway.length === 0
					? execute(candidateRequest)
					: runServerToolLoop({
							request: candidateRequest,
							gateway: tools.gateway,
							maxRounds: serverTools.maxRounds,
							signal: contentSignal,
							execute,
						});
			},
		);
	let routing = await runRoute();
	while (routing.value.kind === "stream") {
		const iterator = routing.value.chunks[Symbol.asyncIterator]();
		const buffered: CanonicalChatStreamChunk[] = [];
		try {
			while (true) {
				const next = await iterator.next();
				if (next.done) {
					break;
				}
				buffered.push(next.value);
				const semantic = chatChunkSemantic(next.value);
				const terminal = next.value.choices.some(
					(choice) => choice.finishReason !== null,
				);
				if (
					semantic === "reasoning" ||
					semantic === "content" ||
					semantic === "tool" ||
					terminal
				) {
					const remaining = iterator;
					const prefetched = buffered;
					routing.value = {
						...routing.value,
						chunks: (async function* () {
							yield* prefetched;
							while (true) {
								const item = await remaining.next();
								if (item.done) {
									return;
								}
								yield item.value;
							}
						})(),
					};
					routing.attempts += failedAttempts;
					routing.fallbackUsed ||= usedFallback;
					routing.attemptLog.unshift(...failedAttemptLog);
					return { routing, parameterPolicy, contentInputResolution };
				}
			}
			throw new GatewayError({
				class: "server",
				code: "upstream_protocol_error",
				message: "Upstream stream ended before a semantic terminal",
				failureKind: "transient",
				deploymentHealth: "penalize",
			});
		} catch (error) {
			const streamError = GatewayError.is(error)
				? error
				: new GatewayError({
						class: "server",
						message: "Unexpected error while awaiting upstream output",
						failureKind: "gateway",
						deploymentHealth: "neutral",
						retryable: false,
						cause: error,
					});
			await Promise.allSettled([
				routing.finish(null, Date.now(), streamError),
				iterator.return?.(),
			]);
			failedAttemptLog.push(...routing.attemptLog);
			failedAttempts += routing.attempts;
			usedFallback ||= routing.fallbackUsed;
			remainingAttempts = policy.maxAttempts - failedAttempts;
			previouslyFailed.add(routing.candidate.row.id);
			if (
				!streamError.retryable ||
				streamError.routingScope === "request" ||
				(options?.signal ?? c.req.raw.signal).aborted ||
				remainingAttempts <= 0 ||
				Date.now() >= totalDeadlineAt
			) {
				streamError.attempts = failedAttemptLog;
				throw streamError;
			}
			try {
				routing = await runRoute();
			} catch (retryError) {
				// The re-entry reports only its own attempts (often none, when every deployment is in
				// cooldown). Without this merge the attempts that actually failed are dropped from the
				// operation, which is what hides the real cause behind a bare "after 0 attempts".
				if (GatewayError.is(retryError)) {
					retryError.attempts = [
						...failedAttemptLog,
						...((retryError.attempts as typeof failedAttemptLog) ?? []),
					];
				}
				throw retryError;
			}
		}
	}
	return { routing, parameterPolicy, contentInputResolution };
}

export function parameterPolicyLogMetadata(
	result: ParameterPolicyResult | null,
	strategy: UnsupportedParameterStrategy,
): Record<string, unknown> | undefined {
	if (!result || result.droppedParameters.length === 0) {
		return undefined;
	}
	return {
		strategy,
		droppedParameters: result.droppedParameters,
	};
}

export function contentInputResolutionLogMetadata(
	result: ContentInputResolutionMetadata | null,
): Record<string, unknown> | undefined {
	if (!result) {
		return undefined;
	}
	return {
		pdfEngine: result.pdfEngine,
		nativeFiles: result.nativeFiles,
		parsedFiles: result.parsedFiles,
		materializedFiles: result.materializedFiles,
		nativeImages: result.nativeImages,
		materializedImages: result.materializedImages,
	};
}
