"use client";

import { DEFAULT_LOCALE, type Locale, LOCALE_TAGS } from "./locales.ts";
import { createContext, use, useMemo } from "react";

import {
	type Translate,
	type Catalog,
	translator,
	english,
} from "./translate.ts";

interface I18n {
	locale: Locale;
	t: Translate;
}

const I18nContext = createContext<I18n>({
	locale: DEFAULT_LOCALE,
	t: translator(undefined),
});

/** The server picks the catalog, so the browser only ever downloads the language it shows. */
export function I18nProvider({
	locale,
	messages,
	children,
}: {
	locale: Locale;
	messages: Catalog | undefined;
	children: React.ReactNode;
}) {
	const value = useMemo(
		() => ({ locale, t: translator(messages) }),
		[locale, messages],
	);
	return <I18nContext value={value}>{children}</I18nContext>;
}

export function useT(): Translate {
	return use(I18nContext).t;
}

export function useLocale(): Locale {
	return use(I18nContext).locale;
}

/** The tag to hand to `Intl` and `toLocaleString`. */
export function useLocaleTag(): string {
	return LOCALE_TAGS[use(I18nContext).locale];
}

/**
 * Types `getT` for Server Components: TypeScript reads `#i18n` from this file, while the bundler
 * gives them `server.ts`. Outside the `react-server` condition, as in tests, it answers in English.
 */
export function getT(): Promise<Translate> {
	return Promise.resolve(english);
}
