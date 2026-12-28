import { KeyForm, KeyFormSkeleton } from "#/features/keys/KeyForm.tsx";
import { Breadcrumbs } from "#/shared/components/Breadcrumbs.tsx";
import { publicModelNames } from "#/features/deployments/api.ts";
import { FreshForm } from "#/shared/components/FreshForm.tsx";
import { PageHeader } from "#/components/ui/page";
import { Suspense } from "react";
import { useT } from "#i18n";

/**
 * A new virtual key, on its own page.
 *
 * The model suggestions are started here but never awaited: only the allowed-models field unwraps
 * them, so the form is on screen before the deployments are read.
 */
export default function NewKeyPage() {
	const t = useT();
	return (
		<>
			<Breadcrumbs
				items={[{ label: t("API keys"), href: "/keys" }, { label: t("New") }]}
			/>
			<PageHeader
				description={t(
					"Scope the key to the models a client may call, and give it limits it cannot exceed.",
				)}
				title={t("New API key")}
			/>
			<Suspense fallback={<KeyFormSkeleton />}>
				<FreshForm>
					<KeyForm models={publicModelNames()} />
				</FreshForm>
			</Suspense>
		</>
	);
}
