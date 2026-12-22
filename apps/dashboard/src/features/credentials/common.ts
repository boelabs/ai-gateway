import { english, type Translate, msg } from "#/shared/i18n/translate.ts";
import { parseObject } from "#/features/deployments/custom-model.ts";
import type { Message } from "#/shared/i18n/translate.ts";
import type { components } from "#/shared/api/schema";

/**
 * The saved-credential vocabulary, in a module with no server import: the table, the forms and the
 * deployment editor need it on both sides of the client/server boundary.
 */
export type SavedCredential = components["schemas"]["ProviderCredential"];
export type CreateCredentialInput =
	components["schemas"]["CreateProviderCredential"];
export type UpdateCredentialInput =
	components["schemas"]["UpdateProviderCredential"];
/** One saved credential as its own page reads it: with the values that are not secrets. */
export type CredentialDetail =
	components["schemas"]["ProviderCredentialDetail"];

/** What an editor is told about the credentials already stored: enough to fill its fields. */
export interface StoredCredentials {
	fields: readonly string[];
	/** The values that are not secrets. */
	values: { baseUrl?: string; apiVersion?: string };
	hint: { apiKey?: string };
}

/** Human labels for the credential fields adapters ask for; anything else shows its own name. */
export const CREDENTIAL_LABELS: Record<string, Message> = {
	apiKey: msg("API key"),
	baseUrl: msg("Base URL"),
};

/** What recognizes a credential without revealing it: `…mnop · example.com`. */
export function credentialHint(credential: SavedCredential): string | null {
	const parts = [
		credential.hint.apiKey ? `…${credential.hint.apiKey}` : null,
		credential.hint.baseUrl ?? null,
	].filter((part): part is string => part !== null);
	return parts.length > 0 ? parts.join(" · ") : null;
}

/** Deleting one never touches a model: each deployment keeps its own copy of what it was filled with. */
export const DELETE_CREDENTIAL_DESCRIPTION = msg(
	"Models filled from it keep working with their own copy. It is only no longer offered when creating one.",
);

/** The table's headers, shared with the page's skeleton (a Server Component). */
export const CREDENTIAL_HEADERS = [
	msg("Name"),
	msg("Adapter"),
	msg("Key"),
	msg("Updated"),
	"",
] as const;

/**
 * The fields that get an input of their own: the adapter's required ones, plus a stored key or base
 * URL it does not require.
 */
export function inputFields(
	required: readonly string[],
	stored?: StoredCredentials,
): string[] {
	const extra = ["apiKey", "baseUrl"].filter(
		(field) => stored?.fields.includes(field) && !required.includes(field),
	);
	return [...required, ...extra];
}

/**
 * The credential fields a form typed: one input per field (`cred_<field>`) and the optional JSON of
 * extra fields. Blank inputs are left out, so an editor keeps what is stored. A stored value the form
 * was filled with is left out when unchanged, and sent as `null` when it was removed.
 */
export function readCredentialFields(
	form: FormData,
	required: readonly string[],
	t: Translate = english,
	stored?: StoredCredentials,
): Record<string, unknown> {
	const credentials: Record<string, unknown> = {};
	for (const field of inputFields(required, stored)) {
		const value = String(form.get(`cred_${field}`) ?? "").trim();
		if (value) {
			credentials[field] = value;
		}
	}
	const extra = parseObject(
		String(form.get("credentialsExtra") ?? ""),
		t("Extra credentials"),
		t,
	);
	Object.assign(credentials, extra);
	for (const [field, value] of Object.entries(stored?.values ?? {})) {
		if (!(field in credentials)) {
			credentials[field] = null;
		} else if (credentials[field] === value) {
			delete credentials[field];
		}
	}
	return credentials;
}
