"use client";

import { visibleCreateActions, visibleNavigation } from "./navigation.ts";
import { usePagePathname } from "#/shared/i18n/usePagePathname.ts";
import type { Icon as PhosphorIcon } from "@phosphor-icons/react";
import type { Message } from "#/shared/i18n/translate.ts";
import { useSession } from "#/features/auth/session.tsx";
import { Suspense, useEffect, useState } from "react";
import { DialogTitle } from "#/components/ui/dialog";
import { Button } from "#/components/ui/button";
import { useRecentPages } from "./RecentPages";
import { useDocsUrl } from "./Documentation";
import { useRouter } from "next/navigation";
import type { ReactNode } from "react";
import { areaOf } from "./recents.ts";
import { useT } from "#i18n";

import {
	CommandDialogTrigger,
	CommandCreateHandle,
	CommandDialogPopup,
	CommandCollection,
	CommandGroupLabel,
	CommandDialog,
	CommandFooter,
	CommandPanel,
	CommandInput,
	CommandEmpty,
	CommandGroup,
	CommandList,
	CommandItem,
	Command,
} from "#/components/ui/command";

import {
	ClockCounterClockwiseIcon as HistoryIcon,
	MagnifyingGlassIcon as SearchIcon,
	PushPinIcon as PinIcon,
	BookOpenIcon,
} from "@phosphor-icons/react/dist/ssr";

/**
 * Ties the search buttons (sidebar, mobile bar) to the palette without the palette's root wrapping
 * the app: a root around the app would make every other dialog a nested one, which Base UI draws
 * without its backdrop.
 */
const palette = CommandCreateHandle();

export function CommandPalette({ children }: { children: ReactNode }) {
	const t = useT();
	const [open, setOpen] = useState(false);
	useEffect(() => {
		const onKeyDown = (event: KeyboardEvent) => {
			if (
				event.key.toLowerCase() !== "k" ||
				!(event.ctrlKey || event.metaKey) ||
				event.altKey ||
				event.shiftKey ||
				event.isComposing ||
				event.repeat
			) {
				return;
			}
			// Never steal focus from a confirmation or an unfinished form in another modal.
			if (
				!open &&
				document.querySelector(
					'[role="dialog"][data-open], [role="alertdialog"][data-open]',
				)
			) {
				return;
			}
			event.preventDefault();
			setOpen((value) => !value);
		};
		document.addEventListener("keydown", onKeyDown);
		return () => document.removeEventListener("keydown", onKeyDown);
	}, [open]);

	return (
		<>
			{children}
			<CommandDialog handle={palette} onOpenChange={setOpen} open={open}>
				<CommandDialogPopup>
					<DialogTitle className="sr-only">
						{t("Search AI Gateway")}
					</DialogTitle>
					{open ? (
						<Suspense fallback={null}>
							<PaletteContent onNavigate={() => setOpen(false)} />
						</Suspense>
					) : null}
				</CommandDialogPopup>
			</CommandDialog>
		</>
	);
}

/** A quiet square search button: its name and title carry the action and its shortcut. */
export function CommandPaletteTrigger() {
	const t = useT();
	return (
		<CommandDialogTrigger
			handle={palette}
			render={
				<Button
					aria-keyshortcuts="Control+k Meta+k"
					aria-label={t("Search AI Gateway")}
					className="text-muted-foreground"
					mode="icon"
					title={t("Search AI Gateway (Ctrl/⌘+K)")}
					variant="ghost"
				/>
			}
		>
			<SearchIcon aria-hidden="true" />
		</CommandDialogTrigger>
	);
}

/** An option of the palette: a page, a create action or a remembered record and its area. */
interface PaletteItem {
	href: string;
	label: string;
	icon: PhosphorIcon;
	detail?: string | undefined;
	/** Outside the dashboard (the documentation): opens in a new tab, never in place of it. */
	external?: boolean;
}

function PaletteContent({ onNavigate }: { onNavigate: () => void }) {
	const t = useT();
	const router = useRouter();
	const pathname = usePagePathname();
	const { can } = useSession();
	const { pages } = useRecentPages();
	const docs = useDocsUrl();
	const [search, setSearch] = useState("");
	const term = search.trim().toLowerCase();
	const translated = (label: Message | undefined) => label && t(label);
	// The page open now is never an option to open.
	const remembered = (pinned: boolean): PaletteItem[] =>
		pages
			.filter((page) => page.pinned === pinned && page.href !== pathname)
			.map((page) => ({
				href: page.href,
				label: page.title,
				detail: translated(areaOf(page.href)),
				icon: pinned ? PinIcon : HistoryIcon,
			}));
	const all: Array<{ value: string; items: PaletteItem[] }> = [
		{ value: t("Pinned"), items: remembered(true) },
		{ value: t("Recent"), items: remembered(false) },
		...visibleNavigation(can).map((group) => ({
			value: t(group.label ?? "Go to"),
			items: group.items.map((item) => ({ ...item, label: t(item.label) })),
		})),
		{
			value: t("Help"),
			items: docs
				? [
						{
							href: docs,
							label: t("Documentation"),
							icon: BookOpenIcon,
							external: true,
						},
					]
				: [],
		},
		{
			value: t("Create"),
			items: visibleCreateActions(can).map((action) => ({
				...action,
				label: t(action.command),
			})),
		},
	];
	const groups = all
		.map((group) => ({
			...group,
			items: group.items.filter((item) =>
				`${group.value} ${item.label} ${item.detail ?? ""}`
					.toLowerCase()
					.includes(term),
			),
		}))
		.filter((group) => group.items.length > 0);
	return (
		<Command
			filter={null}
			items={groups}
			onValueChange={setSearch}
			value={search}
		>
			<CommandInput
				aria-label={t("Search pages and actions")}
				maxLength={100}
				placeholder={t("Pages and actions…")}
			/>
			<CommandPanel>
				<CommandEmpty>{t("No matches.")}</CommandEmpty>
				<CommandList>
					{(group: { value: string; items: PaletteItem[] }) => (
						<CommandGroup items={group.items} key={group.value}>
							<CommandGroupLabel>{group.value}</CommandGroupLabel>
							<CommandCollection>
								{(item: PaletteItem) => (
									<CommandItem
										className="gap-2"
										key={item.href}
										onClick={() => {
											onNavigate();
											if (item.external) {
												window.open(item.href, "_blank", "noopener,noreferrer");
											} else {
												router.push(item.href);
											}
										}}
										value={item.href}
									>
										<item.icon aria-hidden="true" className="size-4 shrink-0" />
										<span className="min-w-0 truncate">{item.label}</span>
										{item.detail ? (
											<span className="ms-auto shrink-0 text-xs text-muted-foreground/72">
												{item.detail}
											</span>
										) : null}
									</CommandItem>
								)}
							</CommandCollection>
						</CommandGroup>
					)}
				</CommandList>
			</CommandPanel>
			<CommandFooter>
				<span>{t("↑ ↓ Choose · Enter Open")}</span>
				<span>{t("Esc Close")}</span>
			</CommandFooter>
		</Command>
	);
}
