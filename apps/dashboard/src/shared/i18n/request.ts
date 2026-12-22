/**
 * The translator for Server Actions, which have no route to read the language from: they resolve it
 * from the request, the way the proxy did.
 */

import { english, type Translate, translator } from "./translate.ts";
import { LOCALE_COOKIE, resolveLocale } from "./locales.ts";
import { cookies, headers } from "next/headers";
import { CATALOGS } from "./messages/index.ts";

export async function requestT(): Promise<Translate> {
	let locale: ReturnType<typeof resolveLocale>;
	try {
		locale = resolveLocale(
			(await cookies()).get(LOCALE_COOKIE)?.value,
			(await headers()).get("accept-language"),
		);
	} catch {
		// Outside a request, as in a unit test.
		return english;
	}
	return translator(CATALOGS[locale]);
}
