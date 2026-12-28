"use client";

import { SecretInput } from "#/shared/components/SecretInput.tsx";
import { JsonField } from "#/shared/components/JsonField.tsx";
import type { Message } from "#/shared/i18n/translate.ts";
import { Input } from "#/components/ui/input";
import { useT } from "#i18n";

import {
	type StoredCredentials,
	CREDENTIAL_LABELS,
	inputFields,
} from "./common.ts";

/**
 * The inputs for an adapter's credentials, one per field it requires or already holds. Shared by the
 * deployment editor and the credential pages, so both ask for the same thing in the same way.
 */
export function CredentialFields({
	adapterKey,
	required,
	optional,
	stored,
	onEdit,
}: {
	adapterKey: string;
	required: readonly string[];
	/** Editing: a blank input keeps the stored value. */
	optional: boolean;
	/** What is already stored, to fill the inputs with. */
	stored?: StoredCredentials | undefined;
	/** A stored value is being changed. */
	onEdit?: () => void;
}) {
	const t = useT();
	const fields = inputFields(required, stored);
	return (
		<div className="grid gap-4 sm:grid-cols-2">
			{fields.map((field, index) => {
				const label = t((CREDENTIAL_LABELS[field] ?? field) as Message);
				const held = stored?.fields.includes(field) ?? false;
				const mandatory = required.includes(field) && (!optional || held);
				return (
					// Two per row; a field left alone on its row takes the whole of it.
					<div
						className={
							index === fields.length - 1 && index % 2 === 0
								? "sm:col-span-2"
								: undefined
						}
						key={`${adapterKey}:${field}`}
					>
						{field === "baseUrl" ? (
							<Input
								autoComplete="off"
								defaultValue={stored?.values.baseUrl}
								label={label}
								name={`cred_${field}`}
								onValueChange={onEdit}
								required={mandatory}
								type="url"
							/>
						) : (
							<SecretInput
								label={label}
								name={`cred_${field}`}
								onEdit={onEdit}
								required={mandatory}
								stored={
									held
										? {
												hint:
													field === "apiKey" ? stored?.hint.apiKey : undefined,
											}
										: undefined
								}
							/>
						)}
					</div>
				);
			})}
		</div>
	);
}

/** The stored fields that have no input of their own: shown in the JSON, or only named if secret. */
export function extraFields(
	required: readonly string[],
	stored: StoredCredentials | undefined,
): { values: Record<string, string>; unshown: string[] } {
	const fields = inputFields(required, stored);
	const values = Object.fromEntries(
		Object.entries(stored?.values ?? {}).filter(
			([field]) => !fields.includes(field),
		),
	);
	const unshown = (stored?.fields ?? []).filter(
		(field) => !(fields.includes(field) || field in (stored?.values ?? {})),
	);
	return { values, unshown };
}

/** Any other field an adapter takes (a base URL it does not ask for, headers…), as a JSON object. */
export function ExtraCredentials({
	required,
	stored,
	onEdit,
}: {
	required: readonly string[];
	stored?: StoredCredentials | undefined;
	onEdit?: (value: string) => void;
}) {
	const t = useT();
	const { values, unshown } = extraFields(required, stored);
	return (
		<JsonField
			defaultValue={
				Object.keys(values).length > 0 ? JSON.stringify(values, null, 2) : ""
			}
			description={
				unshown.length > 0
					? t("Also stored: {fields}. Left out here, it is kept.", {
							fields: unshown.join(", "),
						})
					: undefined
			}
			label={t("Extra credentials")}
			name="credentialsExtra"
			{...(onEdit ? { onValueChange: onEdit } : {})}
			placeholder={
				required.includes("baseUrl")
					? '{ "apiVersion": "…" }'
					: '{ "baseUrl": "https://…" }'
			}
		/>
	);
}
