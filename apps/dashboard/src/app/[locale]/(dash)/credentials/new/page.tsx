import { RouteBoundary } from "#/shared/components/RouteBoundary.tsx";
import { adapterRegistry } from "#/features/deployments/api.ts";
import { Breadcrumbs } from "#/shared/components/Breadcrumbs";
import { FreshForm } from "#/shared/components/FreshForm.tsx";
import { PageHeader } from "#/components/ui/page";
import { Suspense } from "react";
import { useT } from "#i18n";

import {
	CredentialFormSkeleton,
	CredentialForm,
} from "#/features/credentials/CredentialForm.tsx";

export default function NewCredentialPage() {
	const t = useT();
	return (
		<>
			<Breadcrumbs
				items={[
					{ label: t("Credentials"), href: "/credentials" },
					{ label: t("New") },
				]}
			/>
			<PageHeader
				description={t(
					"Save a provider's credentials to reuse them across models.",
				)}
				title={t("New credential")}
			/>
			<RouteBoundary title={t("The adapters could not be loaded")}>
				<Suspense fallback={<CredentialFormSkeleton />}>
					<Editor />
				</Suspense>
			</RouteBoundary>
		</>
	);
}

async function Editor() {
	const { adapters } = await adapterRegistry();
	return (
		<FreshForm>
			<CredentialForm adapters={adapters} />
		</FreshForm>
	);
}
