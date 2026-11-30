import { api, unwrap } from "#/shared/api/client.ts";

import type {
	CreateToolProviderBody,
	UpdateToolProviderBody,
} from "./common.ts";

export async function listToolProviders() {
	return unwrap(
		await api.GET("/admin/tool-providers", {
			params: { query: { limit: 200 } },
		}),
	).data;
}

export async function toolProviderTypes() {
	return unwrap(await api.GET("/admin/tool-providers/types")).data;
}

export async function createToolProvider(body: CreateToolProviderBody) {
	return unwrap(await api.POST("/admin/tool-providers", { body })).data;
}

export async function updateToolProvider(
	id: string,
	body: UpdateToolProviderBody,
) {
	return unwrap(
		await api.PATCH("/admin/tool-providers/{id}", {
			params: { path: { id } },
			body,
		}),
	).data;
}

export async function deleteToolProvider(id: string): Promise<void> {
	const result = await api.DELETE("/admin/tool-providers/{id}", {
		params: { path: { id } },
	});
	if (result.error !== undefined) {
		unwrap(result);
	}
}
