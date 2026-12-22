/**
 * What `#i18n` resolves to in Server Components: the same hooks as `client.tsx`, reading the locale
 * from the route instead of from context. Not callable from Server Actions or Route Handlers.
 */

import { type Translate, translator } from "./translate.ts";
import { locale as rootLocale } from "next/root-params";
import { CATALOGS } from "./messages/index.ts";
import { use } from "react";

import {
	DEFAULT_LOCALE,
	type Locale,
	LOCALE_TAGS,
	isLocale,
} from "./locales.ts";

export async function getLocale(): Promise<Locale> {
	const value = await rootLocale();
	return isLocale(value) ? value : DEFAULT_LOCALE;
}

export async function getT(): Promise<Translate> {
	return translator(CATALOGS[await getLocale()]);
}

export function useLocale(): Locale {
	return use(getLocale());
}

export function useT(): Translate {
	return translator(CATALOGS[useLocale()]);
}

export function useLocaleTag(): string {
	return LOCALE_TAGS[useLocale()];
}
