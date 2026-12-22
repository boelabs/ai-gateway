"use client";

import { ArrowUpRightIcon, BookOpenIcon } from "@phosphor-icons/react/dist/ssr";
import { createContext, use } from "react";
import { NAV_ROW } from "./navigation.ts";
import { useT } from "#i18n";

/**
 * Where operators read the documentation (`DOCS_URL`), or `null` without it. A promise, like the
 * identity: the layout reads the environment per request without awaiting it, so the shell stays
 * prerendered and only what shows the link waits for it.
 */
const DocsContext = createContext<Promise<string | null>>(
	Promise.resolve(null),
);

export function DocsProvider({
	docs,
	children,
}: {
	docs: Promise<string | null>;
	children: React.ReactNode;
}) {
	return <DocsContext value={docs}>{children}</DocsContext>;
}

export function useDocsUrl(): string | null {
	return use(use(DocsContext));
}

/**
 * The sidebar foot's *Documentation*, Billete's: it leaves the dashboard, so it opens in a new tab
 * with a quiet ↗. Nothing at all without `DOCS_URL`.
 */
export function DocsLink({ onNavigate }: { onNavigate?: () => void }) {
	const t = useT();
	const href = useDocsUrl();
	if (!href) {
		return null;
	}
	return (
		<a
			className={NAV_ROW}
			href={href}
			onClick={onNavigate}
			rel="noreferrer"
			target="_blank"
		>
			<BookOpenIcon aria-hidden="true" />
			<span className="min-w-0 flex-1 truncate">{t("Documentation")}</span>
			<ArrowUpRightIcon aria-hidden="true" className="text-muted-foreground" />
			<span className="sr-only">{t("(opens in a new tab)")}</span>
		</a>
	);
}
