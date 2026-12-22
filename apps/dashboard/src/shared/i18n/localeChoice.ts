import { isLocale, type Locale, LOCALE_COOKIE } from "./locales.ts";
import { useSyncExternalStore } from "react";

const ONE_YEAR = 60 * 60 * 24 * 365;

function readChoice(): "auto" | Locale {
	const value = document.cookie
		.split("; ")
		.find((cookie) => cookie.startsWith(`${LOCALE_COOKIE}=`))
		?.slice(LOCALE_COOKIE.length + 1);
	return isLocale(value) ? value : "auto";
}

/** Nothing to subscribe to: choosing loads the document again. */
const subscribe = () => () => undefined;

/**
 * The language the operator picked, or `auto` for the browser's. Picking one reloads, because the
 * page is served from the other language's route.
 */
export function useLocaleChoice(): {
	choice: "auto" | Locale;
	choose: (value: string) => void;
} {
	const choice = useSyncExternalStore(
		subscribe,
		readChoice,
		() => "auto" as const,
	);
	function choose(value: string) {
		const age = isLocale(value) ? ONE_YEAR : 0;
		// biome-ignore lint/suspicious/noDocumentCookie: the Cookie Store API is missing outside secure contexts, and a dashboard on a private network is served over plain HTTP
		document.cookie = `${LOCALE_COOKIE}=${value}; Path=/; Max-Age=${age}; SameSite=Lax`;
		window.location.reload();
	}
	return { choice, choose };
}
