import type { DeploymentCandidate } from "#gateway/deploymentCandidates.ts";
import type { RoutingStrategy } from "#core/routingStrategy.ts";
import type { DeploymentMetrics } from "./state.ts";
import { pricingAt } from "#catalog/pricing.ts";

/**
 * A pick from a candidate list the caller has already guaranteed is non-empty.
 *
 * Every strategy here is documented as taking a non-empty list, but the type cannot say so. An
 * empty one is a router bug, and this is where it says so rather than surfacing later as a
 * TypeError on a property of undefined.
 */
function pick(candidate: DeploymentCandidate | undefined): DeploymentCandidate {
	if (candidate === undefined) {
		throw new Error("Routing strategy received an empty candidate list");
	}
	return candidate;
}

function weightedRandom(
	candidates: DeploymentCandidate[],
): DeploymentCandidate {
	const total = candidates.reduce((s, c) => s + Math.max(0, c.row.weight), 0);
	if (total <= 0) {
		return pick(candidates[Math.floor(Math.random() * candidates.length)]);
	}
	let r = Math.random() * total;
	for (const c of candidates) {
		r -= Math.max(0, c.row.weight);
		if (r < 0) {
			return c;
		}
	}
	return pick(candidates.at(-1));
}

function randomOf(candidates: DeploymentCandidate[]): DeploymentCandidate {
	return pick(candidates[Math.floor(Math.random() * candidates.length)]);
}

/** Fewest requests in flight; ties are drawn at random. */
function pickLeastBusy(
	candidates: DeploymentCandidate[],
	metrics: Map<string, DeploymentMetrics>,
): DeploymentCandidate {
	const inflight = (candidate: DeploymentCandidate) =>
		metrics.get(candidate.row.id)?.inflight ?? 0;
	const min = Math.min(...candidates.map(inflight));
	return randomOf(
		candidates.filter((candidate) => inflight(candidate) === min),
	);
}

/**
 * Optimistic exploration: a deployment with no sample yet is assumed to be the best, so it gets
 * traffic until it has one. Without this, a strategy that ranks by a measurement never sends a
 * request to a deployment that has none, and a new or recovered deployment stays unmeasured for
 * good. Samples age out of their window, so a deployment that measured badly is tried again later.
 */
function unmeasuredFirst(
	candidates: DeploymentCandidate[],
	score: (candidate: DeploymentCandidate) => number | null,
): DeploymentCandidate | undefined {
	const unmeasured = candidates.filter((candidate) => {
		const value = score(candidate);
		return value === null || !Number.isFinite(value);
	});
	return unmeasured.length > 0 && unmeasured.length < candidates.length
		? weightedRandom(unmeasured)
		: undefined;
}

/** Deployments this close to the fastest one share its traffic, instead of all of it chasing one. */
const FASTEST_TOLERANCE = 1.15;

/**
 * Ranks by time to first output, which does not depend on how long each answer was. It is measured
 * on streams only, so a pool where some deployment lacks it is ranked by completion time instead:
 * the two are never compared with each other.
 */
function pickFastest(
	candidates: DeploymentCandidate[],
	metrics: Map<string, DeploymentMetrics>,
): DeploymentCandidate {
	const latency = (candidate: DeploymentCandidate) =>
		metrics.get(candidate.row.id)?.latencyMs ?? null;
	const unmeasured = unmeasuredFirst(candidates, latency);
	if (unmeasured) {
		return unmeasured;
	}
	const ttft = (candidate: DeploymentCandidate) =>
		metrics.get(candidate.row.id)?.ttftMs ?? null;
	const score = candidates.every((candidate) => ttft(candidate) !== null)
		? ttft
		: latency;
	const best = Math.min(
		...candidates.map(
			(candidate) => score(candidate) ?? Number.POSITIVE_INFINITY,
		),
	);
	return Number.isFinite(best)
		? randomOf(
				candidates.filter(
					(candidate) =>
						(score(candidate) ?? Number.POSITIVE_INFINITY) <=
						best * FASTEST_TOLERANCE,
				),
			)
		: weightedRandom(candidates);
}

/** A deployment with weight 0 takes no share of the traffic while another one can. */
const takesShare = (candidate: DeploymentCandidate) => candidate.row.weight > 0;

/**
 * The deployment already serving the conversation, when it is among the candidates. One drained to
 * weight 0 lets its conversations go.
 */
export function pinnedCandidate(
	candidates: DeploymentCandidate[],
	deploymentId: string | null,
): DeploymentCandidate | undefined {
	const pinned = candidates.find(
		(candidate) => candidate.row.id === deploymentId,
	);
	return pinned && (takesShare(pinned) || !candidates.some(takesShare))
		? pinned
		: undefined;
}

/**
 * Where a conversation starts: a deployment that answered recently, so an upstream that scales to
 * zero is woken only when the warm ones cannot take the request.
 */
function pickWarm(
	candidates: DeploymentCandidate[],
	metrics: Map<string, DeploymentMetrics>,
): DeploymentCandidate {
	const warm = candidates.filter(
		(candidate) =>
			takesShare(candidate) &&
			(metrics.get(candidate.row.id)?.successes ?? 0) > 0,
	);
	return weightedRandom(warm.length > 0 ? warm : candidates);
}

function priceScore(
	candidate: DeploymentCandidate,
): { basis: "tokens" | "search_units"; value: number } | null {
	const pricing = pricingAt(candidate.meta.pricing);
	if (!pricing) {
		return null;
	}
	const input = pricing.inputCentsPerMTokens ?? 0;
	const output = pricing.outputCentsPerMTokens ?? 0;
	const hasTokenPricing =
		pricing.inputCentsPerMTokens !== undefined ||
		pricing.outputCentsPerMTokens !== undefined;
	const { searchUnitCents } = pricing;
	const hasSearchUnitPricing = searchUnitCents !== undefined;
	if (hasTokenPricing === hasSearchUnitPricing) {
		return null;
	}
	return searchUnitCents === undefined
		? { basis: "tokens", value: input + output }
		: { basis: "search_units", value: searchUnitCents };
}

function pickByComparablePrice(
	candidates: DeploymentCandidate[],
): DeploymentCandidate {
	const scores = candidates.map((candidate) => priceScore(candidate));
	const basis = scores[0]?.basis;
	if (!basis || scores.some((score) => !score || score.basis !== basis)) {
		return weightedRandom(candidates);
	}
	const min = Math.min(
		...scores.map((score) => score?.value ?? Number.POSITIVE_INFINITY),
	);
	return randomOf(
		candidates.filter((_, index) => scores[index]?.value === min),
	);
}

/**
 * Pure selector: given a strategy, candidates, and their current metrics, picks one.
 * `candidates` must be non-empty. (Metric fetching lives in the router.)
 */
export function pickDeployment(
	strategy: RoutingStrategy,
	candidates: DeploymentCandidate[],
	metrics: Map<string, DeploymentMetrics>,
): DeploymentCandidate {
	if (candidates.length === 1) {
		return pick(candidates[0]);
	}
	switch (strategy) {
		case "balanced":
			return weightedRandom(candidates);
		case "sticky":
			return pickWarm(candidates, metrics);
		case "least-busy":
			return pickLeastBusy(candidates, metrics);
		case "fastest":
			return pickFastest(candidates, metrics);
		case "cheapest":
			return pickByComparablePrice(candidates);
		default:
			throw new Error(`Unsupported routing strategy: ${strategy as string}`);
	}
}
