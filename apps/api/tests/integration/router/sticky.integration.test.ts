import { redisAvailable, pgAvailable } from "#test-support/infra.ts";
import { invalidateRouterSettingsCache } from "#router/settings.ts";
import { type RouteOptions, route } from "#router/index.ts";
import { after, before, test } from "node:test";
import { GatewayError } from "#core/errors.ts";
import { randomUUID } from "node:crypto";
import assert from "node:assert/strict";

import "#adapters/index.ts";

import {
	type RouterSettingsRow,
	updateRouterSettings,
	getRouterSettings,
} from "#db/repos/router.ts";

import {
	type DeploymentRow,
	createDeployment,
	deleteDeployment,
} from "#db/repos/deployments.ts";

const skip = (await Promise.all([pgAvailable(), redisAvailable()])).every(
	Boolean,
)
	? false
	: "Postgres/Redis unavailable";
let originalSettings: RouterSettingsRow | undefined;

before(async () => {
	if (skip) {
		return;
	}
	originalSettings = await getRouterSettings();
	await updateRouterSettings({ routingStrategy: "sticky" });
	invalidateRouterSettingsCache();
});

after(async () => {
	if (originalSettings) {
		await updateRouterSettings({
			routingStrategy: originalSettings.routingStrategy,
		});
	}
});

function deployment(publicModel: string): Promise<DeploymentRow> {
	return createDeployment({
		publicModel,
		adapterKey: "openaicompatible",
		upstreamModel: `text-${randomUUID()}`,
		credentials: { apiKey: "test", baseUrl: "https://example.test/v1" },
		catalogEntry: {
			operations: {
				"text.generate": {
					capabilities: {
						tools: true,
						vision: false,
						reasoning: false,
						structuredOutputs: true,
					},
				},
			},
		},
	});
}

/** Serves one request to completion and says which deployment answered. */
async function serve(
	publicModel: string,
	options: Partial<RouteOptions> = {},
	failing?: string,
): Promise<string> {
	const result = await route(
		publicModel,
		"chat",
		{
			clientSignal: new AbortController().signal,
			requestId: randomUUID(),
			...options,
		},
		async (candidate) => {
			if (candidate.row.id === failing) {
				throw new GatewayError({ class: "server", message: "synthetic" });
			}
			return {
				terminal: { outcome: "completed", reason: "stop", verified: true },
			};
		},
	);
	await result.finish(null);
	return result.candidate.row.id;
}

test("sticky: conversations stay put, start warm and move for good on failure", {
	skip,
}, async () => {
	const publicModel = `sticky-${randomUUID()}`;
	const deployments = await Promise.all(
		Array.from({ length: 4 }, () => deployment(publicModel)),
	);
	try {
		const first = await serve(publicModel, { stickySession: "one" });
		for (let i = 0; i < 8; i += 1) {
			assert.equal(await serve(publicModel, { stickySession: "one" }), first);
			// A new conversation, and a request without one, use the deployment already awake.
			assert.equal(
				await serve(publicModel, { stickySession: `new-${i}` }),
				first,
			);
			assert.equal(await serve(publicModel), first);
		}

		const second = await serve(publicModel, { stickySession: "one" }, first);
		assert.notEqual(second, first);
		// Both are warm now, so only the pin can explain staying on the second.
		for (let i = 0; i < 8; i += 1) {
			assert.equal(await serve(publicModel, { stickySession: "one" }), second);
		}

		// A stream retry re-enters the router with the failed deployment excluded: it re-pins too.
		const third = await serve(publicModel, {
			stickySession: "one",
			previousDeploymentIds: new Set(
				deployments.map((item) => item.id).filter((id) => id !== first),
			),
		});
		assert.equal(third, first);
		assert.equal(await serve(publicModel, { stickySession: "one" }), first);
	} finally {
		await Promise.all(deployments.map((item) => deleteDeployment(item.id)));
	}
});
