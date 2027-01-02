import type { DeploymentCandidate } from "#gateway/deploymentCandidates.ts";
import { pickDeployment, pinnedCandidate } from "./strategies.ts";
import type { RoutingStrategy } from "#core/routingStrategy.ts";
import type { DeploymentMetrics } from "./state.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

function cand(id: string, weight = 1): DeploymentCandidate {
	return {
		row: { id, weight } as DeploymentCandidate["row"],
		adapter: {
			key: "fake",
			label: "Test",
			credentials: { required: [] },
			supportedCallTypes: new Set(["chat"]),
		} as DeploymentCandidate["adapter"],
		upstreamModel: id,
		meta: {
			capabilities: {
				tools: true,
				vision: true,
				reasoning: false,
				structuredOutputs: false,
			},
		},
	};
}

function metrics(
	m: Record<string, Partial<DeploymentMetrics>>,
): Map<string, DeploymentMetrics> {
	const map = new Map<string, DeploymentMetrics>();
	for (const [id, v] of Object.entries(m)) {
		map.set(id, {
			inflight: v.inflight ?? 0,
			rpm: v.rpm ?? 0,
			tpm: v.tpm ?? 0,
			successes: v.successes ?? 0,
			failures: v.failures ?? 0,
			latencyMs: v.latencyMs ?? null,
			ttftMs: v.ttftMs ?? null,
			throughputTps: v.throughputTps ?? null,
			healthScore: v.healthScore ?? 1,
		});
	}
	return map;
}

/** Every deployment the strategy picks over enough draws to see them all. */
function seen(
	strategy: RoutingStrategy,
	candidates: DeploymentCandidate[],
	m: Map<string, DeploymentMetrics>,
): Set<string> {
	return new Set(
		Array.from(
			{ length: 200 },
			() => pickDeployment(strategy, candidates, m).row.id,
		),
	);
}

test("a single candidate is returned as-is", () => {
	const only = cand("a");
	assert.equal(pickDeployment("least-busy", [only], new Map()), only);
});

test("least-busy chooses the lowest inflight", () => {
	const c = [cand("a"), cand("b"), cand("c")];
	const m = metrics({
		a: { inflight: 5 },
		b: { inflight: 1 },
		c: { inflight: 3 },
	});
	assert.equal(pickDeployment("least-busy", c, m).row.id, "b");
});

test("fastest ranks by time to first output when every candidate has it", () => {
	const c = [cand("long-answers"), cand("slow-start")];
	const m = metrics({
		"long-answers": { latencyMs: 9000, ttftMs: 200 },
		"slow-start": { latencyMs: 900, ttftMs: 800 },
	});
	assert.equal(pickDeployment("fastest", c, m).row.id, "long-answers");
});

test("fastest falls back to completion time rather than compare it with first output", () => {
	const c = [cand("a"), cand("b")];
	const m = metrics({
		a: { latencyMs: 900, ttftMs: 100 },
		b: { latencyMs: 120 },
	});
	assert.equal(pickDeployment("fastest", c, m).row.id, "b");
});

test("fastest shares traffic between deployments that are about as fast", () => {
	const c = [cand("a"), cand("b"), cand("slow")];
	const m = metrics({
		a: { latencyMs: 100 },
		b: { latencyMs: 110 },
		slow: { latencyMs: 400 },
	});
	assert.deepEqual(seen("fastest", c, m), new Set(["a", "b"]));
});

test("fastest measures a deployment with no sample yet", () => {
	const c = [cand("measured"), cand("fresh")];
	const m = metrics({ measured: { latencyMs: 10, successes: 50 }, fresh: {} });
	assert.deepEqual(seen("fastest", c, m), new Set(["fresh"]));
});

test("sticky starts a conversation on a warm deployment", () => {
	const c = [cand("cold"), cand("warm"), cand("drained", 0)];
	const m = metrics({ warm: { successes: 1 }, drained: { successes: 9 } });
	assert.deepEqual(seen("sticky", c, m), new Set(["warm"]));
	assert.deepEqual(seen("sticky", c, new Map()), new Set(["cold", "warm"]));
});

test("sticky keeps a conversation where it is unless that deployment is gone or drained", () => {
	const c = [cand("a"), cand("b"), cand("drained", 0)];
	assert.equal(pinnedCandidate(c, "b")?.row.id, "b");
	assert.equal(pinnedCandidate(c, "gone"), undefined);
	assert.equal(pinnedCandidate(c, null), undefined);
	assert.equal(pinnedCandidate(c, "drained"), undefined);
	assert.equal(pinnedCandidate([c[2]!], "drained")?.row.id, "drained");
});

test("cheapest chooses the lowest catalog price", () => {
	const c = [cand("a"), cand("b")];
	c[0]!.meta.pricing = {
		inputCentsPerMTokens: 300,
		outputCentsPerMTokens: 1200,
	};
	c[1]!.meta.pricing = {
		inputCentsPerMTokens: 100,
		outputCentsPerMTokens: 400,
	};
	assert.equal(pickDeployment("cheapest", c, new Map()).row.id, "b");
});

test("cheapest compares search-unit rates when every candidate uses that basis", () => {
	const c = [cand("a"), cand("b")];
	c[0]!.meta.pricing = { searchUnitCents: 0.25 };
	c[1]!.meta.pricing = { searchUnitCents: 0.1 };
	assert.equal(pickDeployment("cheapest", c, new Map()).row.id, "b");
});

test("cheapest never falsely compares token pricing with search-unit pricing", () => {
	const c = [cand("tokens"), cand("search")];
	c[0]!.meta.pricing = { inputCentsPerMTokens: 1 };
	c[1]!.meta.pricing = { searchUnitCents: 10_000 };
	assert.deepEqual(
		seen("cheapest", c, new Map()),
		new Set(["tokens", "search"]),
	);
});

test("balanced draws by weight and skips a deployment with none", () => {
	const c = [cand("a", 1), cand("b", 3), cand("c", 0)];
	assert.deepEqual(seen("balanced", c, new Map()), new Set(["a", "b"]));
});
