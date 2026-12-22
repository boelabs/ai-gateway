"use client";

import { ArrowsClockwiseIcon as IconRefresh } from "@phosphor-icons/react/dist/ssr";
import { useAutoRefresh } from "#/shared/lib/useAutoRefresh.ts";
import { useRefresh } from "#/shared/lib/useRefresh.ts";
import { Button } from "#/components/ui/button";
import { useT } from "#i18n";

/**
 * The Refresh button, and — where a page is worth leaving open on a second screen — the interval
 * that presses it every thirty seconds on its own.
 */
export function RefreshControls({
	auto = false,
	label,
}: {
	/** Whether this page refreshes itself. A property of the page, not of the operator. */
	auto?: boolean;
	label?: string;
}) {
	const t = useT();
	const { refresh, pending } = useRefresh();
	useAutoRefresh(refresh, auto);
	const text = pending ? t("Refreshing…") : (label ?? t("Refresh"));
	return (
		<Button disabled={pending} onClick={refresh} variant="secondary">
			<IconRefresh aria-hidden className="size-4" />
			{text}
		</Button>
	);
}
