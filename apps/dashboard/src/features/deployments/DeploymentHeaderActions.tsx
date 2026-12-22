"use client";

import { SaveCredentialDialog } from "#/features/credentials/SaveCredentialDialog.tsx";
import { deleteDeploymentAction, toggleDeploymentAction } from "./actions.ts";
import { useConfirm } from "#/shared/feedback/confirm.tsx";
import { useMutation } from "#/shared/lib/mutation.ts";
import type { DeploymentDetail } from "./common.ts";
import { Can } from "#/features/auth/session.tsx";
import { Button } from "#/components/ui/button";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { useT } from "#i18n";

import {
	TrashIcon as Trash2,
	VaultIcon as Vault,
} from "@phosphor-icons/react/dist/ssr";

/**
 * A deployment page's header actions: saving its credentials for reuse, turning it on or off, and
 * deleting it. Only for roles that
 * may write deployments; everyone else reads the form.
 */
export function DeploymentHeaderActions({
	deployment,
	provider,
	siblings,
}: {
	deployment: DeploymentDetail;
	/** The adapter's provider name, as the page header shows it. */
	provider: string;
	/** Other enabled deployments of the same public model, to say what deleting this one does. */
	siblings: number;
}) {
	return (
		<Can permissions={["deployments:write"]}>
			<Actions
				deployment={deployment}
				provider={provider}
				siblings={siblings}
			/>
		</Can>
	);
}

function Actions({
	deployment,
	provider,
	siblings,
}: {
	deployment: DeploymentDetail;
	provider: string;
	siblings: number;
}) {
	const t = useT();
	const router = useRouter();
	const confirm = useConfirm();
	const { pending, run } = useMutation();
	const [saving, setSaving] = useState(false);

	async function toggle() {
		const result = await run(
			() => toggleDeploymentAction(deployment.id, !deployment.enabled),
			{
				success: `${deployment.upstreamModel} ${deployment.enabled ? "disabled" : "enabled"}`,
				failure: t("The deployment could not be updated."),
			},
		);
		if (result.ok) {
			router.refresh();
		}
	}

	async function remove() {
		const last = deployment.enabled && siblings === 0;
		const confirmed = await confirm({
			title: t("Delete this {provider} deployment?", { provider }),
			description: last
				? t(
						"{publicModel} has no other enabled deployment, so deleting this one stops the model from routing at all.",
						{ publicModel: deployment.publicModel },
					)
				: t(
						"Requests for {publicModel} will be spread across its remaining deployments. Credentials stored here are removed with it.",
						{ publicModel: deployment.publicModel },
					),
			confirmLabel: t("Delete deployment"),
		});
		if (!confirmed) {
			return;
		}
		const result = await run(() => deleteDeploymentAction(deployment.id), {
			success: t("{upstreamModel} removed from {publicModel}", {
				upstreamModel: deployment.upstreamModel,
				publicModel: deployment.publicModel,
			}),
			failure: t("The deployment could not be deleted."),
		});
		if (result.ok) {
			router.push("/models");
		}
	}

	return (
		<>
			<Button
				disabled={pending}
				onClick={() => void remove()}
				variant="danger-outline"
			>
				<Trash2 aria-hidden className="size-4" />
				{t("Delete")}
			</Button>
			<Button
				disabled={pending}
				onClick={() => void toggle()}
				variant="secondary"
			>
				{deployment.enabled ? t("Disable") : t("Enable")}
			</Button>
			{/* Already saved: the form below names it, and a second copy would be refused. */}
			{deployment.credentialSummary?.saved ? null : (
				<Button
					disabled={pending}
					onClick={() => setSaving(true)}
					variant="secondary"
				>
					<Vault aria-hidden className="size-4" />
					{t("Save credentials")}
				</Button>
			)}
			<SaveCredentialDialog
				deploymentId={deployment.id}
				isOpen={saving}
				onClose={() => setSaving(false)}
				provider={provider}
			/>
		</>
	);
}
