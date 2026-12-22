"use client";

import { type AdapterLabels, type Deployment, adapterLabel } from "./common.ts";
import { deleteDeploymentAction, toggleDeploymentAction } from "./actions.ts";
import { PlusIcon as IconPlus } from "@phosphor-icons/react/dist/ssr";
import { ButtonSkeleton } from "#/shared/components/Skeleton.tsx";
import { Can, useSession } from "#/features/auth/session.tsx";
import { useConfirm } from "#/shared/feedback/confirm.tsx";
import { useRowActions } from "#/shared/lib/mutation.ts";
import { Button } from "#/components/ui/button";
import { useRouter } from "next/navigation";
import { ModelsTable } from "./ModelsTable";
import { Suspense } from "react";
import { useT } from "#i18n";
import Link from "next/link";

/** The "New deployment" button: the editor is a page of its own. */
function NewDeployment() {
	const t = useT();
	return (
		<Can permissions={["deployments:write"]}>
			<Button nativeButton={false} render={<Link href="/models/new" />}>
				<IconPlus aria-hidden className="size-4" />
				{t("New deployment")}
			</Button>
		</Can>
	);
}

/**
 * Its own `<Suspense>` boundary: the button waits on the operator's permissions, and a `<Suspense>`
 * the page passes *into* `PageHeader` does not count as one during prerendering.
 */
export function NewDeploymentButton() {
	return (
		<Suspense fallback={<ButtonSkeleton label={14} size="md" />}>
			<NewDeployment />
		</Suspense>
	);
}

/**
 * The models page below its header.
 *
 * Each row opens its deployment's page; the row menu toggles or deletes it in place, and deletion
 * checks the complete public model pool.
 */
export function ModelsView({
	deployments,
	adapterLabels,
}: {
	deployments: Deployment[];
	adapterLabels: AdapterLabels;
}) {
	const t = useT();
	const router = useRouter();
	const confirm = useConfirm();
	const { rows, act } = useRowActions(deployments, (row) => row.id);
	const { can } = useSession();

	async function remove(deployment: Deployment) {
		const siblings = rows.filter(
			(row) => row.publicModel === deployment.publicModel && row.enabled,
		);
		const last = deployment.enabled && siblings.length === 1;
		const confirmed = await confirm({
			title: t("Delete this {value} deployment?", {
				value: adapterLabel(adapterLabels, deployment.adapterKey),
			}),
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
		await act(deployment.id, {
			optimistic: "removed",
			action: () => deleteDeploymentAction(deployment.id),
			success: t("{upstreamModel} removed from {publicModel}", {
				upstreamModel: deployment.upstreamModel,
				publicModel: deployment.publicModel,
			}),
			failure: t("The deployment could not be deleted."),
		});
	}

	async function toggle(deployment: Deployment) {
		await act(deployment.id, {
			optimistic: { enabled: !deployment.enabled },
			action: () => toggleDeploymentAction(deployment.id, !deployment.enabled),
			success: deployment.enabled
				? t("{upstreamModel} disabled", {
						upstreamModel: deployment.upstreamModel,
					})
				: t("{upstreamModel} enabled", {
						upstreamModel: deployment.upstreamModel,
					}),
			failure: t("The deployment could not be updated."),
		});
	}

	return (
		<ModelsTable
			adapterLabels={adapterLabels}
			deployments={[...rows]}
			onDelete={(deployment) => void remove(deployment)}
			onEdit={(deployment) => router.push(`/models/${deployment.id}`)}
			onToggle={(deployment) => void toggle(deployment)}
			writable={can("deployments:write")}
		/>
	);
}
