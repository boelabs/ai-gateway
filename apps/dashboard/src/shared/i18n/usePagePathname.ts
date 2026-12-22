import { usePathname } from "next/navigation";
import { stripLocale } from "./locales.ts";

/**
 * The pathname as the address bar shows it. The proxy serves each page from `/{locale}/…`, so a
 * prerender sees that segment where the browser does not.
 */
export function usePagePathname(): string {
	return stripLocale(usePathname());
}
