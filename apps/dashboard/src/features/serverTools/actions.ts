"use server";

import { msg } from "#/shared/i18n/translate.ts";
import { attempt } from "#/shared/lib/action.ts";
import { revalidatePath } from "next/cache";

import {
	createToolProvider,
	updateToolProvider,
	deleteToolProvider,
} from "./api.ts";

import type {
	CreateToolProviderBody,
	UpdateToolProviderBody,
} from "./common.ts";

const SETTINGS = "/[locale]/(dash)/settings";

export async function createToolProviderAction(body: CreateToolProviderBody) {
	const result = await attempt(
		() => createToolProvider(body),
		msg("The tool provider could not be added."),
	);
	if (result.ok) {
		revalidatePath(SETTINGS, "layout");
	}
	return result;
}

export async function updateToolProviderAction(
	id: string,
	body: UpdateToolProviderBody,
) {
	const result = await attempt(
		() => updateToolProvider(id, body),
		msg("The tool provider could not be saved."),
	);
	if (result.ok) {
		revalidatePath(SETTINGS, "layout");
	}
	return result;
}

export async function deleteToolProviderAction(id: string) {
	const result = await attempt(
		() => deleteToolProvider(id),
		msg("The tool provider could not be removed."),
	);
	if (result.ok) {
		revalidatePath(SETTINGS, "layout");
	}
	return result;
}
