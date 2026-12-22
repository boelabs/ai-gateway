import { Breadcrumbs } from "#/shared/components/Breadcrumbs.tsx";
import { EmptyState } from "#/components/ui/page";
import { Button } from "#/components/ui/button";
import { useT } from "#i18n";
import Link from "next/link";

/** A link to an operation retention has since removed, or to one that never existed. */
export default function LogNotFound() {
	const t = useT();
	return (
		<>
			<Breadcrumbs items={[{ label: t("Logs"), href: "/logs" }]} />
			<EmptyState
				description={t(
					"It may have passed the retention window, or the link is incomplete.",
				)}
				title={t("Operation not found")}
			>
				<Button
					nativeButton={false}
					render={<Link href="/logs" />}
					variant="secondary"
				>
					{t("Back to logs")}
				</Button>
			</EmptyState>
		</>
	);
}
