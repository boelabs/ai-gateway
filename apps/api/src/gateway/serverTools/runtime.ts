import { loadServerToolsRuntime } from "./config.ts";
import type { ServerToolsRuntime } from "./engine.ts";

/**
 * Where the router reads the operator's server tool configuration from: router settings and tool
 * providers (`config.ts`). Tests replace the loader to run the gateway's tools without a database.
 */
let loader: () => Promise<ServerToolsRuntime> = loadServerToolsRuntime;

export function setServerToolsRuntimeLoader(
	load: () => Promise<ServerToolsRuntime>,
): () => void {
	const previous = loader;
	loader = load;
	return () => {
		loader = previous;
	};
}

export function getServerToolsRuntime(): Promise<ServerToolsRuntime> {
	return loader();
}
