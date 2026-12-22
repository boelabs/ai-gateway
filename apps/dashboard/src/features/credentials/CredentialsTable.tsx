"use client";

import { type Column, DataTable, Dash } from "#/components/ui/datatable";
import { RowActions } from "#/shared/components/RowActions.tsx";
import { NewCredentialButton } from "./NewCredentialButton.tsx";
import { useConfirm } from "#/shared/feedback/confirm.tsx";
import { useRowActions } from "#/shared/lib/mutation.ts";
import { useSession } from "#/features/auth/session.tsx";
import { deleteCredentialAction } from "./actions.ts";
import { EmptyState } from "#/components/ui/page";
import { useRouter } from "next/navigation";
import { useLocaleTag, useT } from "#i18n";

import {
	PencilSimpleIcon as IconPencil,
	TrashIcon as IconTrash,
	VaultIcon as IconVault,
} from "@phosphor-icons/react/dist/ssr";

import {
	DELETE_CREDENTIAL_DESCRIPTION,
	type SavedCredential,
	credentialHint,
} from "./common.ts";

import {
	type AdapterLabels,
	adapterLabel,
} from "#/features/deployments/common.ts";

export function CredentialsTable({
	credentials: loaded,
	adapterLabels = {},
}: {
	credentials: SavedCredential[];
	adapterLabels?: AdapterLabels;
}) {
	const t = useT();
	const tag = useLocaleTag();
	const { can } = useSession();
	const router = useRouter();
	const confirm = useConfirm();
	const { rows: credentials, act } = useRowActions(
		loaded,
		(credential) => credential.id,
	);
	const writable = can("deployments:write");

	async function remove(credential: SavedCredential) {
		const confirmed = await confirm({
			title: t("Delete {name}?", { name: credential.name }),
			description: t(DELETE_CREDENTIAL_DESCRIPTION),
			confirmLabel: t("Delete credential"),
		});
		if (!confirmed) {
			return;
		}
		await act(credential.id, {
			optimistic: "removed",
			action: () => deleteCredentialAction(credential.id),
			success: t("{name} deleted", { name: credential.name }),
			failure: t("The credential could not be deleted."),
		});
	}

	const columns: Column<SavedCredential>[] = [
		{
			key: "name",
			header: t("Name"),
			render: (credential) => (
				<span className="font-medium">{credential.name}</span>
			),
		},
		{
			key: "adapter",
			header: t("Adapter"),
			render: (credential) =>
				adapterLabel(adapterLabels, credential.adapterKey),
		},
		{
			key: "key",
			header: t("Key"),
			render: (credential) => {
				const hint = credentialHint(credential);
				return hint ? (
					<span className="font-mono text-xs text-fg-muted">{hint}</span>
				) : (
					<Dash />
				);
			},
		},
		{
			key: "updated",
			header: t("Updated"),
			render: (credential) => (
				<span
					className="text-xs text-fg-muted tabular-nums"
					suppressHydrationWarning
				>
					{new Date(credential.updatedAt).toLocaleDateString(tag)}
				</span>
			),
		},
		{
			key: "actions",
			header: "",
			align: "end",
			render: (credential) =>
				writable ? (
					<RowActions
						actions={[
							{
								label: t("Edit"),
								icon: <IconPencil aria-hidden className="size-4" />,
								onSelect: () => router.push(`/credentials/${credential.id}`),
							},
							{
								label: t("Delete"),
								icon: <IconTrash aria-hidden className="size-4" />,
								danger: true,
								onSelect: () => void remove(credential),
							},
						]}
						label={t("Actions for {name}", { name: credential.name })}
					/>
				) : null,
		},
	];

	if (credentials.length === 0) {
		return (
			<EmptyState
				description={t(
					"Save a provider's credentials once, then pick them whenever you create a model.",
				)}
				icon={IconVault}
				title={t("No saved credentials yet")}
			>
				<NewCredentialButton />
			</EmptyState>
		);
	}

	return (
		<DataTable
			caption={t("Saved credentials")}
			columns={columns}
			rowHref={(credential) => `/credentials/${credential.id}`}
			rowKey={(credential) => credential.id}
			rows={credentials}
		/>
	);
}
