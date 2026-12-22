"use client";

import { msg, type Translate } from "#/shared/i18n/translate.ts";
import { useNotify } from "#/shared/feedback/notifications.tsx";
import { ButtonSkeleton } from "#/shared/components/Skeleton";
import { useConfirm } from "#/shared/feedback/confirm.tsx";
import { useSession } from "#/features/auth/session.tsx";
import { useMutation } from "#/shared/lib/mutation.ts";
import { Button } from "#/components/ui/button";
import { clearCacheAction } from "./actions.ts";
import { useState } from "react";
import { useT } from "#i18n";

import {
	SettingsCardSkeleton,
	type SettingsCopy,
	SettingsFrame,
} from "./SettingsCard.tsx";

const CACHE: SettingsCopy = {
	title: msg("Response cache"),
	description: msg(
		"Drops every cached response across the fleet. The next request for each of them is paid for upstream again.",
	),
	note: msg("Takes effect at once."),
};

function clearedNote(cleared: number | null, t: Translate) {
	if (cleared === null) {
		return CACHE.note && t(CACHE.note);
	}
	return cleared === 1
		? t("Removed 1 cached entry.")
		: t("Removed {count} cached entries.", { count: cleared });
}

/** The response cache has nothing to configure here, only an action: clearing it. */
export function CacheSettings() {
	const t = useT();
	const { can } = useSession();
	const confirm = useConfirm();
	const notify = useNotify();
	const { pending, run } = useMutation();
	const [cleared, setCleared] = useState<number | null>(null);

	async function clear() {
		const confirmed = await confirm({
			title: t("Clear every cached response?"),
			description: t(
				"Cached answers are dropped across the fleet, so the next request for each of them is paid for upstream again.",
			),
			confirmLabel: t("Clear cache"),
		});
		if (!confirmed) {
			return;
		}
		const result = await run(() => clearCacheAction(), {
			failure: t("The cache could not be cleared."),
		});
		if (result.ok) {
			setCleared(result.data.deleted);
			notify.success(
				result.data.deleted === 1
					? t("Removed 1 cached entry")
					: t("Removed {count} cached entries", { count: result.data.deleted }),
			);
		}
	}

	if (!can("settings:write")) {
		return (
			<SettingsFrame
				description={t(CACHE.description)}
				note={t("Your role cannot clear the cache.")}
				title={t(CACHE.title)}
			/>
		);
	}
	return (
		<SettingsFrame
			action={
				<Button
					loading={pending}
					onClick={() => void clear()}
					size="sm"
					variant="secondary"
				>
					{t("Clear cache")}
				</Button>
			}
			description={t(CACHE.description)}
			note={clearedNote(cleared, t)}
			title={t(CACHE.title)}
		/>
	);
}

export function CacheSettingsSkeleton() {
	const t = useT();
	return (
		<div aria-busy="true" aria-label={t("Loading cache")} role="status">
			<SettingsCardSkeleton
				action={<ButtonSkeleton label={11} size="sm" />}
				copy={CACHE}
			/>
		</div>
	);
}
