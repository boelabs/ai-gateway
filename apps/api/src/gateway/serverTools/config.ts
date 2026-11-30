import { toolProviderDefinition } from "./engines/registry.ts";
import type { ServerToolKind } from "#core/serverTools.ts";
import { builtinWebFetch } from "./engines/webFetch.ts";
import { getRouterSettings } from "#db/repos/router.ts";

import {
	DEFAULT_SERVER_TOOL_ROUNDS,
	type ServerToolsRuntime,
	type ServerToolEngine,
	type ServerToolMode,
} from "./engine.ts";

import {
	listEnabledToolProviders,
	openToolProviderKey,
} from "#db/repos/toolProviders.ts";

/**
 * The operator's server tool configuration as the router uses it: modes from router settings and
 * one ready engine per kind, built from the selected tool provider with its key decrypted. Kept
 * for a few seconds like the router settings themselves; an admin change invalidates it on this
 * replica at once and on the others within the TTL.
 */

const TTL_MS = 5000;
let cached: { at: number; value: Promise<ServerToolsRuntime> } | undefined;

const KINDS: readonly ServerToolKind[] = [
	"web_search",
	"web_fetch",
	"code_execution",
];

async function build(): Promise<ServerToolsRuntime> {
	const [settingsRow, providers] = await Promise.all([
		getRouterSettings(),
		listEnabledToolProviders(),
	]);
	const settings = settingsRow?.serverTools ?? {};
	const modes: Partial<Record<ServerToolKind, ServerToolMode>> = {};
	const engines: Partial<Record<ServerToolKind, ServerToolEngine>> = {};
	for (const kind of KINDS) {
		const entry = settings[kind];
		if (entry?.mode !== undefined) {
			modes[kind] = entry.mode;
		}
		const row = entry?.providerId
			? providers.find((provider) => provider.id === entry.providerId)
			: undefined;
		const definition = row
			? toolProviderDefinition(row.providerKey)
			: undefined;
		if (row !== undefined && definition?.kind === kind) {
			engines[kind] = definition.create(
				openToolProviderKey(row),
				row.settings,
				row.centsPerCall ?? undefined,
			);
		} else if (kind === "web_fetch") {
			engines.web_fetch = builtinWebFetch();
		}
	}
	return {
		modes,
		engines,
		maxRounds: settings.maxRounds ?? DEFAULT_SERVER_TOOL_ROUNDS,
	};
}

export function loadServerToolsRuntime(): Promise<ServerToolsRuntime> {
	if (cached && Date.now() - cached.at < TTL_MS) {
		return cached.value;
	}
	const value = build();
	cached = { at: Date.now(), value };
	value.catch(() => {
		if (cached?.value === value) {
			cached = undefined;
		}
	});
	return value;
}

export function invalidateServerToolsRuntime(): void {
	cached = undefined;
}
