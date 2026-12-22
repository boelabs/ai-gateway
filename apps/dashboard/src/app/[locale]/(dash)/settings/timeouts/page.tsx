import { TimeoutSettings } from "#/features/settings/TimeoutSettings.tsx";
import { RouteBoundary } from "#/shared/components/RouteBoundary.tsx";
import { routerSettings } from "#/features/settings/api.ts";
import { useT } from "#i18n";

/** How long the gateway waits on an upstream, per call type. */
export default function TimeoutSettingsPage() {
	const t = useT();
	return (
		<RouteBoundary title={t("Timeouts could not be loaded")}>
			<Timeouts />
		</RouteBoundary>
	);
}

async function Timeouts() {
	return <TimeoutSettings settings={await routerSettings()} />;
}
