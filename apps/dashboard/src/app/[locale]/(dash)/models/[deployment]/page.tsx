import { DeploymentHeaderActions } from "#/features/deployments/DeploymentHeaderActions.tsx";
import { RouteBoundary } from "#/shared/components/RouteBoundary.tsx";
import { ButtonSkeleton } from "#/shared/components/Skeleton.tsx";
import { savedCredentials } from "#/features/credentials/api.ts";
import { adapterLabel } from "#/features/deployments/common.ts";
import { TextSkeleton } from "#/shared/components/TextSkeleton";
import { Breadcrumbs } from "#/shared/components/Breadcrumbs";
import { FreshForm } from "#/shared/components/FreshForm.tsx";
import { PageHeader } from "#/components/ui/page";
import { Status } from "#/components/ui/status";
import { notFound } from "next/navigation";
import { getT, useT } from "#i18n";
import { Suspense } from "react";

import {
	listDeployments,
	adapterRegistry,
	adapterLabels,
	getDeployment,
} from "#/features/deployments/api.ts";

import {
	DeploymentFormSkeleton,
	DeploymentForm,
} from "#/features/deployments/DeploymentForm.tsx";

/** One deployment's page: its identity and state up top, its editor below. */
export default function DeploymentPage(
	props: PageProps<"/[locale]/models/[deployment]">,
) {
	const t = useT();
	return (
		<RouteBoundary title={t("The deployment could not be loaded")}>
			<Suspense fallback={<DeploymentPageSkeleton />}>
				<Deployment params={props.params} />
			</Suspense>
		</RouteBoundary>
	);
}

async function Deployment({
	params,
}: {
	params: PageProps<"/[locale]/models/[deployment]">["params"];
}) {
	const t = await getT();
	const { deployment: id } = await params;
	const [deployment, registry, labels, credentials] = await Promise.all([
		getDeployment(id),
		adapterRegistry(),
		adapterLabels(),
		savedCredentials(),
	]);
	if (!deployment) {
		notFound();
	}
	// Only to say, when deleting, whether the model keeps routing; a failed read just says less.
	const siblings = await listDeployments({
		limit: 200,
		publicModel: deployment.publicModel,
		enabled: true,
	})
		.then((page) => page.data.filter((row) => row.id !== deployment.id).length)
		.catch(() => 1);
	const provider = adapterLabel(labels, deployment.adapterKey);
	return (
		<>
			<Breadcrumbs
				items={[
					{ label: t("Models"), href: "/models" },
					{ label: deployment.publicModel },
				]}
				recent={`${deployment.publicModel} · ${provider}`}
			/>
			<PageHeader
				actions={
					<DeploymentHeaderActions
						deployment={deployment}
						provider={provider}
						siblings={siblings}
					/>
				}
				badge={
					<Status tone={deployment.enabled ? "success" : "neutral"}>
						{deployment.enabled ? t("Enabled") : t("Disabled")}
					</Status>
				}
				description={`${provider} · ${deployment.upstreamModel}`}
				title={deployment.publicModel}
			/>
			<FreshForm key={`${deployment.id}:${deployment.updatedAt}`}>
				<DeploymentForm
					adapters={registry.adapters}
					existing={deployment}
					savedCredentials={credentials}
				/>
			</FreshForm>
		</>
	);
}

function DeploymentPageSkeleton() {
	const t = useT();
	return (
		<>
			<Breadcrumbs
				items={[{ label: t("Models"), href: "/models" }, { label: "…" }]}
			/>
			<header className="flex flex-wrap items-start justify-between gap-4">
				<div className="flex min-w-0 flex-col gap-1">
					<h1 className="text-xl font-semibold">
						<TextSkeleton length={18} />
					</h1>
					<p className="text-sm">
						<TextSkeleton length={32} />
					</p>
				</div>
				<div className="flex gap-2">
					<ButtonSkeleton label={6} size="md" />
					<ButtonSkeleton label={7} size="md" />
				</div>
			</header>
			<DeploymentFormSkeleton editing />
		</>
	);
}
