import type { Catalog } from "../translate.ts";
import type { Locale } from "../locales.ts";
import { es } from "./es.ts";
import { pt } from "./pt.ts";
import { zh } from "./zh.ts";

/** English is the source text itself, so it has no catalog. */
export const CATALOGS: Record<Locale, Catalog | undefined> = {
	en: undefined,
	es,
	pt,
	zh,
};
