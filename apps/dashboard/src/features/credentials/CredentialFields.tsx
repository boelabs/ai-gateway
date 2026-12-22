"use client";

import { SecretInput } from "#/shared/components/SecretInput.tsx";
import type { Message } from "#/shared/i18n/translate.ts";
import { Textarea } from "#/components/ui/textarea";
import { Input } from "#/components/ui/input";
import { useT } from "#i18n";

import {
	type StoredCredentials,
	CREDENTIAL_LABELS,
	inputFields,
} from "./common.ts";

/**
 * The inputs for an adapter's credentials: one per field it requires, then a JSON object for any
 * extra field (headers, organization…). Shared by the deployment editor and the credential pages,
 * so both ask for the same thing in the same way.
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
	// Stored values without an input of their own: shown in the JSON, or only named if secret.
	const values = Object.entries(stored?.values ?? {}).filter(
		([field]) => !fields.includes(field),
	);
	const unshown = (stored?.fields ?? []).filter(
		(field) => !(fields.includes(field) || field in (stored?.values ?? {})),
	);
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
			<div className="sm:col-span-2">
				<Textarea
					className="resize-y font-mono text-xs"
					defaultValue={
						values.length > 0
							? JSON.stringify(Object.fromEntries(values), null, 2)
							: undefined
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
					onChange={onEdit}
					placeholder='{ "baseUrl": "https://…" }'
					rows={2}
					spellCheck={false}
				/>
			</div>
		</div>
	);
}
