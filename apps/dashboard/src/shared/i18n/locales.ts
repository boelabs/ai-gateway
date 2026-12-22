/** The languages the dashboard speaks. English is the source text and the fallback. */
export const LOCALES = ["en", "es", "pt", "zh"] as const;

export type Locale = (typeof LOCALES)[number];

export const DEFAULT_LOCALE: Locale = "en";

/** Set only when an operator picks a language; without it the browser's preference decides. */
export const LOCALE_COOKIE = "ai_gateway_locale";

/** For `<html lang>` and `Intl`. */
export const LOCALE_TAGS: Record<Locale, string> = {
	en: "en-US",
	es: "es",
	pt: "pt-BR",
	zh: "zh-CN",
};

/** Each language named in itself, so it can be found by someone who reads nothing else. */
export const LOCALE_NAMES: Record<Locale, string> = {
	en: "English",
	es: "Español",
	pt: "Português",
	zh: "中文",
};

export function isLocale(value: unknown): value is Locale {
	return (LOCALES as readonly unknown[]).includes(value);
}

/**
 * The first supported language in an `Accept-Language` header, by preference. Regions and scripts are
 * ignored: any Spanish is Spanish, any Chinese is the one Chinese there is.
 */
function fromAcceptLanguage(header: string): Locale | undefined {
	return header
		.split(",")
		.map((entry) => {
			const [tag = "", ...params] = entry.trim().split(";");
			const quality = params
				.map((param) => param.trim())
				.find((param) => param.startsWith("q="));
			return {
				language: tag.split("-")[0]?.toLowerCase(),
				quality: quality ? Number(quality.slice(2)) : 1,
			};
		})
		.filter((entry) => entry.quality > 0)
		.sort((a, b) => b.quality - a.quality)
		.map((entry) => entry.language)
		.find(isLocale);
}

export function resolveLocale(
	chosen: string | null | undefined,
	acceptLanguage: string | null | undefined,
): Locale {
	if (isLocale(chosen)) {
		return chosen;
	}
	return fromAcceptLanguage(acceptLanguage ?? "") ?? DEFAULT_LOCALE;
}

/** The path as the address bar shows it: the proxy adds the locale segment only internally. */
export function stripLocale(pathname: string): string {
	const [, first, ...rest] = pathname.split("/");
	return isLocale(first) ? `/${rest.join("/")}` : pathname;
}
