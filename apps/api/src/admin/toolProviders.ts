import { invalidateServerToolsRuntime } from "#gateway/serverTools/config.ts";
import { requirePermission } from "#auth/middleware.ts";
import { pageParams, uuidParam } from "./params.ts";
import { GatewayError } from "#core/errors.ts";
import { parseJsonBody } from "#http/body.ts";
import type { AppEnv } from "#auth/types.ts";
import { ok } from "#http/respond.ts";
import type { Context } from "hono";
import { Hono } from "hono";
import { z } from "zod/v4";

import {
	listToolProvidersPage,
	type ToolProviderRow,
	getToolProviderById,
	insertToolProvider,
	updateToolProvider,
	deleteToolProvider,
} from "#db/repos/toolProviders.ts";

import {
	TOOL_PROVIDER_DEFINITIONS,
	toolProviderDefinition,
	TOOL_PROVIDER_KEYS,
} from "#gateway/serverTools/engines/registry.ts";

import {
	type ServerToolSettings,
	SERVER_TOOL_MODES,
	SERVER_TOOL_KINDS,
} from "#core/serverTools.ts";

const nameSchema = z.string().trim().min(1).max(120);
const settingsSchema = z
	.object({ maxResults: z.int().min(1).max(20) })
	.partial()
	.strict();
const centsSchema = z.number().min(0).max(10_000).nullable();

export const createToolProviderSchema = z
	.object({
		name: nameSchema,
		providerKey: z.enum(TOOL_PROVIDER_KEYS as [string, ...string[]]),
		apiKey: z.string().trim().min(1).max(500),
		settings: settingsSchema.optional(),
		centsPerCall: centsSchema.optional(),
		enabled: z.boolean().optional(),
	})
	.strict();

export const updateToolProviderSchema = z
	.object({
		name: nameSchema,
		apiKey: z.string().trim().min(1).max(500),
		settings: settingsSchema,
		centsPerCall: centsSchema,
		enabled: z.boolean(),
	})
	.partial()
	.strict()
	.refine((input) => Object.keys(input).length > 0, {
		message: "send at least one field",
	});

const kindSettingsSchema = z
	.object({
		mode: z.enum(SERVER_TOOL_MODES),
		providerId: z.uuid().nullable(),
	})
	.partial()
	.strict();

/** `router_settings.serverTools`: per kind, its mode and provider; the gateway's round limit. */
export const serverToolSettingsSchema = z
	.object({
		web_search: kindSettingsSchema,
		web_fetch: kindSettingsSchema,
		code_execution: kindSettingsSchema,
		maxRounds: z.int().min(1).max(20),
	})
	.partial()
	.strict();

/** A tool provider as the API shows it: never the key, only its last characters. */
export function toolProviderView(row: ToolProviderRow) {
	const definition = toolProviderDefinition(row.providerKey);
	return {
		id: row.id,
		name: row.name,
		providerKey: row.providerKey,
		kind: definition?.kind ?? null,
		hint: row.hint,
		settings: row.settings,
		centsPerCall: row.centsPerCall,
		enabled: row.enabled,
		createdAt: row.createdAt,
		updatedAt: row.updatedAt,
	};
}

/** Sandboxes run code a model wrote: managing one takes what managing extensions takes. */
async function assertMayManage(
	c: Context<AppEnv>,
	providerKey: string,
): Promise<void> {
	if (toolProviderDefinition(providerKey)?.ownerOnly) {
		await requirePermission("extensions:manage")(c, () => Promise.resolve());
	}
}

function notFound(): GatewayError {
	return new GatewayError({
		class: "not_found",
		message: "Tool provider not found",
	});
}

function nameTaken(error: unknown): boolean {
	return (
		error instanceof Error &&
		/tool_providers_name_idx/u.test(
			`${error.message} ${String((error as { cause?: unknown }).cause ?? "")}`,
		)
	);
}

async function guarded<T>(write: () => Promise<T>): Promise<T> {
	try {
		return await write();
	} catch (error) {
		if (nameTaken(error)) {
			throw new GatewayError({
				class: "bad_request",
				code: "tool_provider_name_taken",
				param: "name",
				message: "A tool provider with this name already exists",
			});
		}
		throw error;
	}
}

/**
 * Router settings may only point a kind at a provider of that kind; anything else would leave the
 * kind silently unserved.
 */
export async function assertServerToolSettings(
	settings: ServerToolSettings,
): Promise<void> {
	for (const kind of SERVER_TOOL_KINDS) {
		const providerId = settings[kind]?.providerId;
		if (!providerId) {
			continue;
		}
		const row = await getToolProviderById(providerId);
		const definition = row
			? toolProviderDefinition(row.providerKey)
			: undefined;
		if (definition?.kind !== kind) {
			throw new GatewayError({
				class: "bad_request",
				code: "invalid_tool_provider",
				param: `serverTools.${kind}.providerId`,
				message: `providerId must name a ${kind} tool provider`,
			});
		}
	}
}

export const toolProvidersAdminApp = new Hono<AppEnv>();

toolProvidersAdminApp.get("/types", (c) =>
	ok(
		c,
		TOOL_PROVIDER_DEFINITIONS.map(({ key, label, kind, ownerOnly }) => ({
			key,
			label,
			kind,
			ownerOnly,
		})),
	),
);

toolProvidersAdminApp.get("/", async (c) => {
	const { limit, offset } = pageParams(c, { defaultLimit: 50, maxLimit: 200 });
	const result = await listToolProvidersPage({ limit, offset });
	return c.json({
		data: result.rows.map(toolProviderView),
		pagination: {
			limit,
			offset,
			total: result.total,
			nextOffset: offset + limit < result.total ? offset + limit : null,
		},
	});
});

toolProvidersAdminApp.post("/", async (c) => {
	const input = await parseJsonBody(c, createToolProviderSchema);
	await assertMayManage(c, input.providerKey);
	const row = await guarded(() =>
		insertToolProvider({
			name: input.name,
			providerKey: input.providerKey,
			apiKey: input.apiKey,
			...(input.settings === undefined ? {} : { settings: input.settings }),
			...(input.centsPerCall === undefined
				? {}
				: { centsPerCall: input.centsPerCall }),
			...(input.enabled === undefined ? {} : { enabled: input.enabled }),
		}),
	);
	invalidateServerToolsRuntime();
	return ok(c, toolProviderView(row), 201);
});

toolProvidersAdminApp.get("/:id", async (c) => {
	const row = await getToolProviderById(uuidParam(c, "id", "Tool provider"));
	if (!row) {
		throw notFound();
	}
	return ok(c, toolProviderView(row));
});

toolProvidersAdminApp.patch("/:id", async (c) => {
	const id = uuidParam(c, "id", "Tool provider");
	const input = await parseJsonBody(c, updateToolProviderSchema);
	const existing = await getToolProviderById(id);
	if (!existing) {
		throw notFound();
	}
	await assertMayManage(c, existing.providerKey);
	const row = await guarded(() =>
		updateToolProvider(id, {
			...(input.name === undefined ? {} : { name: input.name }),
			...(input.apiKey === undefined ? {} : { apiKey: input.apiKey }),
			...(input.settings === undefined ? {} : { settings: input.settings }),
			...(input.centsPerCall === undefined
				? {}
				: { centsPerCall: input.centsPerCall }),
			...(input.enabled === undefined ? {} : { enabled: input.enabled }),
		}),
	);
	if (!row) {
		throw notFound();
	}
	invalidateServerToolsRuntime();
	return ok(c, toolProviderView(row));
});

/** A kind that pointed at it falls back to native-only, or to the built-in fetcher. */
toolProvidersAdminApp.delete("/:id", async (c) => {
	const id = uuidParam(c, "id", "Tool provider");
	const existing = await getToolProviderById(id);
	if (!existing) {
		throw notFound();
	}
	await assertMayManage(c, existing.providerKey);
	await deleteToolProvider(id);
	invalidateServerToolsRuntime();
	return c.body(null, 204);
});
