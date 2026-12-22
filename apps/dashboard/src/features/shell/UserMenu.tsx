"use client";

import { LOCALE_NAMES, LOCALES } from "#/shared/i18n/locales.ts";
import { TextSkeleton } from "#/shared/components/TextSkeleton";
import { useLocaleChoice } from "#/shared/i18n/localeChoice.ts";
import { isThemePreference } from "#/shared/theme/theme";
import { useTheme } from "#/shared/theme/ThemeProvider";
import { useShowShortcuts } from "./KeyboardShortcuts";
import { useSession } from "#/features/auth/session";
import { msg } from "#/shared/i18n/translate.ts";
import { useState, useTransition } from "react";
import { useT } from "#i18n";
import Link from "next/link";

import {
	MenuRadioGroup,
	MenuSubTrigger,
	MenuSeparator,
	MenuRadioItem,
	MenuShortcut,
	MenuSubPopup,
	MenuTrigger,
	MenuPopup,
	MenuItem,
	MenuSub,
	Menu,
} from "#/components/ui/primitives/menu";

import {
	CaretUpDownIcon as ChevronsUpDownIcon,
	GearSixIcon as SettingsIcon,
	SignOutIcon as LogOutIcon,
	TranslateIcon,
	KeyboardIcon,
} from "@phosphor-icons/react/dist/ssr";

/**
 * The foot while the gateway says who is signed in: the trigger's own row, so nothing moves when
 * the name arrives. The name is the one thing not known yet, so it is the only placeholder.
 */
export function UserMenuFallback() {
	const t = useT();
	return (
		<div
			aria-busy="true"
			aria-label={t("Loading account")}
			className="flex items-center gap-2 p-2"
			role="status"
		>
			<span
				aria-hidden="true"
				className="size-6 shrink-0 rounded-full bg-primary/10"
			/>
			<span className="min-w-0 flex-1 text-sm">
				<TextSkeleton length={10} />
			</span>
			<ChevronsUpDownIcon
				aria-hidden="true"
				className="size-4 shrink-0 text-muted-foreground"
			/>
		</div>
	);
}

const THEMES = [
	{ value: "light", label: msg("Light theme") },
	{ value: "dark", label: msg("Dark theme") },
	{ value: "system", label: msg("Automatic") },
] as const;

/**
 * Who is signed in, at the foot of the sidebar, as Billete's: their name opens, upward, the theme,
 * Settings, the keyboard shortcuts and signing out.
 */
export function UserMenu({ onNavigate }: { onNavigate?: () => void }) {
	const t = useT();
	const { identity, signOut, can } = useSession();
	const { preference, setPreference } = useTheme();
	const showShortcuts = useShowShortcuts();
	const { choice, choose } = useLocaleChoice();
	/**
	 * Signing out is a transition, not a flag that is set and never cleared.
	 *
	 * A `pending` boolean left `true` because "the page is leaving anyway" is only true while the page
	 * actually leaves. This one did not: the router used to keep the tree it navigated away from and
	 * show it again, React state and all, when the tab signed back in — and the menu item read
	 * "Signing out…", disabled, for an operator who had only just arrived. `signOut` loads a document
	 * now (`features/auth/session.tsx`), and the transition runs for exactly as long as the work does:
	 * until the sign-out fails, or until that document replaces this one.
	 */
	const [pending, startSigningOut] = useTransition();
	const [error, setError] = useState<string>();
	const name = identity.user.username ?? t("Operator");
	const roleName = t(identity.user.role);
	const role = identity.user.isRoot
		? t("{role} · root", { role: roleName })
		: roleName;
	function logout() {
		setError(undefined);
		startSigningOut(async () => {
			try {
				await signOut();
			} catch {
				setError(t("Sign out failed. Please try again."));
			}
		});
	}
	return (
		<div className="min-w-0">
			<Menu>
				<MenuTrigger
					aria-label={t("Your account: {name}", { name })}
					className="group flex w-full items-center gap-2 rounded-lg p-2 text-start transition-colors outline-none hover:bg-accent/50 focus-visible:ring-2 focus-visible:ring-ring data-popup-open:bg-accent"
				>
					<span
						aria-hidden="true"
						className="flex size-6 shrink-0 items-center justify-center rounded-full bg-primary/10 text-[0.6875rem] font-medium text-primary select-none"
					>
						{name.slice(0, 1).toUpperCase()}
					</span>
					<span className="min-w-0 flex-1 truncate text-sm font-medium">
						{name}
					</span>
					<ChevronsUpDownIcon
						aria-hidden="true"
						className="size-4 shrink-0 text-muted-foreground"
					/>
				</MenuTrigger>
				<MenuPopup
					align="start"
					className="w-(--anchor-width) max-w-(--available-width) min-w-56"
					side="top"
					sideOffset={6}
				>
					<div className="flex min-w-0 flex-col px-2 py-1.5">
						<span className="truncate text-sm font-medium">{name}</span>
						<span className="truncate text-xs text-muted-foreground">
							{role}
						</span>
					</div>
					<MenuSeparator />
					<MenuRadioGroup
						onValueChange={(value) => {
							if (isThemePreference(value)) {
								setPreference(value);
							}
						}}
						value={preference}
					>
						{THEMES.map((theme) => (
							<MenuRadioItem key={theme.value} value={theme.value}>
								{t(theme.label)}
							</MenuRadioItem>
						))}
					</MenuRadioGroup>
					<MenuSeparator />
					<MenuSub>
						<MenuSubTrigger>
							<TranslateIcon aria-hidden="true" />
							{t("Language")}
						</MenuSubTrigger>
						<MenuSubPopup>
							<MenuRadioGroup onValueChange={choose} value={choice}>
								<MenuRadioItem value="auto">{t("Automatic")}</MenuRadioItem>
								{LOCALES.map((locale) => (
									<MenuRadioItem key={locale} value={locale}>
										{LOCALE_NAMES[locale]}
									</MenuRadioItem>
								))}
							</MenuRadioGroup>
						</MenuSubPopup>
					</MenuSub>
					{can("settings:read") ? (
						<MenuItem onClick={onNavigate} render={<Link href="/settings" />}>
							<SettingsIcon aria-hidden="true" />
							{t("Settings")}
							<MenuShortcut>G ,</MenuShortcut>
						</MenuItem>
					) : null}
					<MenuItem onClick={showShortcuts}>
						<KeyboardIcon aria-hidden="true" />
						{t("Keyboard shortcuts")}
						<MenuShortcut>?</MenuShortcut>
					</MenuItem>
					<MenuSeparator />
					<MenuItem disabled={pending} onClick={logout} variant="destructive">
						<LogOutIcon aria-hidden="true" />
						{pending ? t("Signing out…") : t("Sign out")}
					</MenuItem>
				</MenuPopup>
			</Menu>
			{error ? (
				<p
					className="px-2 py-1 text-xs text-destructive-foreground"
					role="alert"
				>
					{error}
				</p>
			) : null}
		</div>
	);
}
