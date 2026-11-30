import { decryptRecord, encryptJson } from "#db/crypto.ts";
import { asc, count, eq, sql } from "drizzle-orm";
import { writtenRow } from "#db/returning.ts";
import { randomUUID } from "node:crypto";
import { db } from "#db/client.ts";

import {
	type ToolProviderSettings,
	type ToolProviderHint,
	toolProviders,
} from "#db/schema.ts";

export type ToolProviderRow = typeof toolProviders.$inferSelect;

const PURPOSE = "tool-provider-credential";

/** The key's last characters, only when the key is long enough not to give itself away. */
export function toolProviderHint(apiKey: string): ToolProviderHint {
	return apiKey.length >= 16 ? { apiKey: apiKey.slice(-4) } : {};
}

function sealed(id: string, apiKey: string) {
	return {
		secret: encryptJson({ apiKey }, PURPOSE, id),
		hint: toolProviderHint(apiKey),
	};
}

/** A tool provider's API key. The ciphertext only opens on its own row. */
export function openToolProviderKey(
	row: Pick<ToolProviderRow, "id" | "secret">,
): string {
	const { apiKey } = decryptRecord(row.secret, PURPOSE, row.id);
	return typeof apiKey === "string" ? apiKey : "";
}

export async function listToolProvidersPage(opts: {
	limit: number;
	offset: number;
}): Promise<{ rows: ToolProviderRow[]; total: number }> {
	const [rows, totalRow] = await Promise.all([
		db
			.select()
			.from(toolProviders)
			.orderBy(asc(sql`lower(${toolProviders.name})`))
			.limit(opts.limit)
			.offset(opts.offset),
		db.select({ value: count() }).from(toolProviders),
	]);
	return { rows, total: Number(totalRow[0]?.value ?? 0) };
}

/** Every enabled provider: few rows, read when the runtime configuration is rebuilt. */
export function listEnabledToolProviders(): Promise<ToolProviderRow[]> {
	return db.select().from(toolProviders).where(eq(toolProviders.enabled, true));
}

export async function getToolProviderById(
	id: string,
): Promise<ToolProviderRow | undefined> {
	const [row] = await db
		.select()
		.from(toolProviders)
		.where(eq(toolProviders.id, id))
		.limit(1);
	return row;
}

export interface NewToolProvider {
	name: string;
	providerKey: string;
	apiKey: string;
	settings?: ToolProviderSettings | undefined;
	centsPerCall?: number | null | undefined;
	enabled?: boolean | undefined;
}

export async function insertToolProvider(
	input: NewToolProvider,
): Promise<ToolProviderRow> {
	const id = randomUUID();
	const [row] = await db
		.insert(toolProviders)
		.values({
			id,
			name: input.name,
			providerKey: input.providerKey,
			...sealed(id, input.apiKey),
			settings: input.settings ?? {},
			centsPerCall: input.centsPerCall ?? null,
			enabled: input.enabled ?? true,
		})
		.returning();
	return writtenRow(row, "insertToolProvider");
}

export interface ToolProviderPatch {
	name?: string | undefined;
	apiKey?: string | undefined;
	settings?: ToolProviderSettings | undefined;
	centsPerCall?: number | null | undefined;
	enabled?: boolean | undefined;
}

export async function updateToolProvider(
	id: string,
	patch: ToolProviderPatch,
): Promise<ToolProviderRow | undefined> {
	const { apiKey, ...rest } = patch;
	const [row] = await db
		.update(toolProviders)
		.set({
			...rest,
			...(apiKey === undefined ? {} : sealed(id, apiKey)),
			updatedAt: new Date(),
		})
		.where(eq(toolProviders.id, id))
		.returning();
	return row;
}

export async function deleteToolProvider(id: string): Promise<boolean> {
	const rows = await db
		.delete(toolProviders)
		.where(eq(toolProviders.id, id))
		.returning({ id: toolProviders.id });
	return rows.length > 0;
}
