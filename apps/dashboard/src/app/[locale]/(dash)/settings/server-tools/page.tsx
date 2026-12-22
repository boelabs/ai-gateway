import { ServerToolsSettings } from "#/features/serverTools/ServerToolsSettings.tsx";
import { RouteBoundary } from "#/shared/components/RouteBoundary.tsx";
import { routerSettings } from "#/features/settings/api.ts";
import { useT } from "#i18n";

import {
	listToolProviders,
	toolProviderTypes,
} from "#/features/serverTools/api.ts";

/** Web search, web fetch and code execution for any model, and the services that run them. */
export default function ServerToolsPage() {
	const t = useT();
	return (
		<RouteBoundary title={t("Server tools could not be loaded")}>
			<ServerTools />
		</RouteBoundary>
	);
}

async function ServerTools() {
	const [settings, providers, types] = await Promise.all([
		routerSettings(),
		listToolProviders(),
		toolProviderTypes(),
	]);
	return (
		<ServerToolsSettings
			providers={providers}
			settings={settings?.serverTools ?? {}}
			types={types}
		/>
	);
}
