"use client";

import { CommandPalette, CommandPaletteTrigger } from "./CommandPalette";
import { ListIcon as MenuIcon } from "@phosphor-icons/react/dist/ssr";
import { ScrollArea } from "#/components/ui/primitives/scroll-area";
import { AiGatewayLogo } from "#/shared/components/AiGatewayLogo";
import type { OperatorIdentity } from "#/features/auth/common";
import { SidebarNav, SidebarNavFallback } from "./SidebarNav";
import { SessionProvider } from "#/features/auth/session";
import { SIDE_PANEL_SLOT } from "#/shared/lib/sidePanel";
import { DocsLink, DocsProvider } from "./Documentation";
import { KeyboardShortcuts } from "./KeyboardShortcuts";
import { UserMenu, UserMenuFallback } from "./UserMenu";
import { Button } from "#/components/ui/button";
import { Suspense, useState } from "react";
import { CreateMenu } from "./CreateMenu";
import { useT } from "#i18n";
import Link from "next/link";

import {
	SheetTrigger,
	SheetPopup,
	SheetTitle,
	Sheet,
} from "#/components/ui/sheet";

/**
 * The authenticated frame, Billete's: a sidebar with the logo and search on top, the pages in the
 * middle and the operator at its foot. There is no header; on phones a slim bar opens the sidebar
 * as a sheet.
 */
export function AppShell({
	identity,
	docs,
	children,
}: {
	identity: Promise<OperatorIdentity>;
	docs: Promise<string | null>;
	children: React.ReactNode;
}) {
	const t = useT();
	return (
		<SessionProvider identity={identity}>
			<DocsProvider docs={docs}>
				<CommandPalette>
					<KeyboardShortcuts>
						<div className="flex h-dvh overflow-hidden bg-background">
							<a
								className="sr-only fixed top-2 left-2 z-50 rounded-lg bg-primary p-3 text-primary-foreground focus:not-sr-only"
								href="#main-content"
							>
								{t("Skip to content")}
							</a>
							<aside className="hidden w-(--app-sidebar-width) shrink-0 border-r bg-background md:block">
								<SidebarContent />
							</aside>
							<div className="flex min-w-0 flex-1 flex-col">
								<MobileBar />
								<main
									className="min-h-0 min-w-0 flex-1 [scrollbar-gutter:stable] overflow-y-auto fill-viewport:[scrollbar-gutter:auto] fill-viewport:overflow-hidden"
									id="main-content"
									tabIndex={-1}
								>
									{/*
									 * A page that scrolls its own content (the playground's transcript) marks its
									 * root `data-fill-viewport` and gets exactly the main column's height. Read from
									 * the DOM rather than the pathname, which would keep dynamic routes from
									 * prerendering the shell.
									 */}
									{/*
									 * The end of a scrolling page gets more room than its sides: with the same 24px,
									 * the last panel reads as stuck to the window's edge. A page that fills the
									 * viewport is a layout of its own (the playground): no frame, no padding, so its
									 * scroll area reaches the column's edges and it places its own content.
									 */}
									<div className="mx-auto flex min-h-full w-full max-w-6xl flex-col gap-6 px-4 pt-4 pb-12 sm:px-6 sm:pt-6 sm:pb-16 fill-viewport:h-full fill-viewport:min-h-0 fill-viewport:max-w-none fill-viewport:p-0 sm:fill-viewport:p-0">
										{children}
									</div>
								</main>
							</div>
							{/* The window's right edge, for a page's side panel (see SIDE_PANEL_SLOT). */}
							<div className="contents" id={SIDE_PANEL_SLOT} />
						</div>
					</KeyboardShortcuts>
				</CommandPalette>
			</DocsProvider>
		</SessionProvider>
	);
}

function SidebarContent({ onNavigate }: { onNavigate?: () => void }) {
	const t = useT();
	return (
		<div className="flex h-full flex-col gap-3 px-2 py-3">
			<div className="flex shrink-0 items-center justify-between gap-2 border-b pb-3">
				<Link
					className="flex h-10 min-w-0 items-center rounded-md px-2 outline-none focus-visible:ring-2 focus-visible:ring-ring"
					href="/"
					onClick={onNavigate}
				>
					<AiGatewayLogo size={20} />
				</Link>
				<div className="hidden items-center gap-1 md:flex">
					<CommandPaletteTrigger />
					<Suspense fallback={null}>
						<CreateMenu onNavigate={onNavigate} />
					</Suspense>
				</div>
			</div>
			{/*
			 * Long lists scroll under a fade at the edge that has more. The area reaches past the
			 * sidebar's padding so its thin scrollbar sits against the border, clear of the links.
			 */}
			<ScrollArea
				className="-mx-2 min-h-0 w-auto flex-1"
				scrollbar="edge"
				scrollFade
			>
				<nav aria-label={t("Main")} className="flex flex-col gap-4 px-2">
					<Suspense fallback={<SidebarNavFallback onNavigate={onNavigate} />}>
						<SidebarNav onNavigate={onNavigate} />
					</Suspense>
				</nav>
			</ScrollArea>
			<div className="flex shrink-0 flex-col gap-1 border-t pt-3">
				<Suspense fallback={null}>
					<DocsLink onNavigate={onNavigate} />
				</Suspense>
				<Suspense fallback={<UserMenuFallback />}>
					<UserMenu onNavigate={onNavigate} />
				</Suspense>
			</div>
		</div>
	);
}

/** Phones have no room for the sidebar: this bar opens it as a sheet. */
function MobileBar() {
	const t = useT();
	const [open, setOpen] = useState(false);
	return (
		<header className="flex h-12 shrink-0 items-center gap-2 border-b px-2 md:hidden">
			<Sheet onOpenChange={setOpen} open={open}>
				<SheetTrigger
					render={
						<Button aria-label={t("Open menu")} mode="icon" variant="ghost" />
					}
				>
					<MenuIcon aria-hidden="true" />
				</SheetTrigger>
				<SheetPopup className="w-64 p-0" showCloseButton={false} side="left">
					<SheetTitle className="sr-only">{t("Menu")}</SheetTitle>
					<SidebarContent onNavigate={() => setOpen(false)} />
				</SheetPopup>
			</Sheet>
			<Link
				className="flex h-9 items-center rounded-md px-1 outline-none focus-visible:ring-2 focus-visible:ring-ring"
				href="/"
			>
				<AiGatewayLogo size={18} />
			</Link>
			<CommandPaletteTrigger />
			<Suspense fallback={null}>
				<CreateMenu />
			</Suspense>
		</header>
	);
}
