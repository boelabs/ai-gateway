import { RouteBoundary } from "#/shared/components/RouteBoundary.tsx";
import { savedCredentials } from "#/features/credentials/api.ts";
import { adapterRegistry } from "#/features/deployments/api.ts";
import { Breadcrumbs } from "#/shared/components/Breadcrumbs";
import { FreshForm } from "#/shared/components/FreshForm.tsx";
import { PageHeader } from "#/components/ui/page";
import { Suspense } from "react";
import { useT } from "#i18n";

import {
	DeploymentFormSkeleton,
	DeploymentForm,
} from "#/features/deployments/DeploymentForm.tsx";

/** A new deployment: a public model connected to a provider, edited on its own page. */
export default function NewDeploymentPage() {
	const t = useT();
	return (
		<>
			<Breadcrumbs
				items={[{ label: t("Models"), href: "/models" }, { label: t("New") }]}
			/>
			<PageHeader
				description={t("Connect a public model to a provider.")}
				title={t("New deployment")}
			/>
			<RouteBoundary title={t("The adapters could not be loaded")}>
				<Suspense fallback={<DeploymentFormSkeleton />}>
					<Editor />
				</Suspense>
			</RouteBoundary>
		</>
	);
}

async function Editor() {
	const [{ adapters }, credentials] = await Promise.all([
		adapterRegistry(),
		savedCredentials(),
	]);
	return (
		<FreshForm>
			<DeploymentForm adapters={adapters} savedCredentials={credentials} />
		</FreshForm>
	);
}
