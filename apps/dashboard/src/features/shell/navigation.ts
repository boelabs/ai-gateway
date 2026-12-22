import type { Icon as PhosphorIcon } from "@phosphor-icons/react";
import type { Permission } from "#/features/auth/common.ts";
import type { Message } from "#/shared/i18n/translate.ts";
import { msg } from "#/shared/i18n/translate.ts";

import {
	SlidersHorizontalIcon as SlidersHorizontal,
	ShieldCheckIcon as ShieldCheck,
	ChatsIcon as MessagesSquare,
	ChartBarIcon as ChartColumn,
	ChartLineIcon as ChartLine,
	ScrollIcon as ScrollText,
	KeyIcon as KeyRound,
	UsersIcon as Users,
	VaultIcon as Vault,
	CubeIcon as Boxes,
	PlugIcon as Plug,
} from "@phosphor-icons/react/dist/ssr";

/** A quiet sidebar row; the page open is `bg-primary/10 text-primary` (`aria-current`). */
export const NAV_ROW =
	"flex items-center gap-2 rounded-lg p-2 text-muted-foreground outline-none transition-colors hover:bg-accent/50 hover:text-accent-foreground/80 hover:transition-none focus-visible:ring-2 focus-visible:ring-ring aria-[current=page]:bg-primary/10 aria-[current=page]:text-primary [&_svg]:size-4 [&_svg]:shrink-0";

export interface NavItem {
	href: string;
	label: Message;
	icon: PhosphorIcon;
	/** Every permission listed must be granted for the item to appear. */
	requires: Permission[];
	/** Active only on its own path, not on the pages nested under it. */
	exact?: boolean;
	/** The letter that opens it after `g` (`g` then `m`: Models). */
	key?: string;
}

export interface NavGroup {
	label: Message | null;
	items: NavItem[];
}

/**
 * The single list of pages: the sidebar, the command palette and the `g` shortcuts all read it.
 *
 * Navigation is derived from the role, not hardcoded per page: an operator is never shown a section
 * whose API calls would come back 403. The gateway remains the authority — this only avoids dead ends.
 */
export const NAVIGATION: NavGroup[] = [
	{
		label: null,
		items: [
			{
				href: "/",
				label: msg("Overview"),
				icon: ChartLine,
				requires: ["usage:read"],
				exact: true,
				key: "o",
			},
			{
				href: "/metrics",
				label: msg("Metrics"),
				icon: ChartColumn,
				requires: ["usage:read"],
				key: "x",
			},
		],
	},
	{
		label: msg("Gateway"),
		items: [
			{
				href: "/models",
				label: msg("Models"),
				icon: Boxes,
				requires: ["deployments:read"],
				key: "m",
			},
			{
				href: "/keys",
				label: msg("API keys"),
				icon: KeyRound,
				requires: ["keys:read"],
				key: "k",
			},
			{
				href: "/credentials",
				label: msg("Credentials"),
				icon: Vault,
				requires: ["deployments:read"],
				key: "c",
			},
			{
				href: "/playground",
				label: msg("Playground"),
				icon: MessagesSquare,
				requires: ["inference:use"],
				key: "p",
			},
			{
				href: "/logs",
				label: msg("Logs"),
				icon: ScrollText,
				requires: ["logs:read"],
				key: "l",
			},
		],
	},
	{
		label: msg("Administration"),
		items: [
			{
				href: "/extensions",
				label: msg("Extensions"),
				icon: Plug,
				requires: ["settings:read"],
				key: "e",
			},
			{
				href: "/settings",
				label: msg("Settings"),
				icon: SlidersHorizontal,
				requires: ["settings:read"],
				key: ",",
			},
			{
				href: "/users",
				label: msg("Users"),
				icon: Users,
				requires: ["users:manage"],
				key: "u",
			},
			{
				href: "/audit",
				label: msg("Audit"),
				icon: ShieldCheck,
				requires: ["audit:read"],
				key: "a",
			},
		],
	},
];

/** What the command palette and `c` then a letter create, for the roles that may. */
export interface CreateAction extends NavItem {
	command: Message;
}

export const CREATE_ACTIONS: CreateAction[] = [
	{
		href: "/models/new",
		label: msg("Deployment"),
		command: msg("Create deployment"),
		icon: Boxes,
		requires: ["deployments:write"],
		key: "d",
	},
	{
		href: "/keys/new",
		label: msg("API key"),
		command: msg("Create API key"),
		icon: KeyRound,
		requires: ["keys:write"],
		key: "k",
	},
	{
		href: "/credentials/new",
		label: msg("Credential"),
		command: msg("Create credential"),
		icon: Vault,
		requires: ["deployments:write"],
		key: "c",
	},
];

/** Whether an entry is the page open, or a page nested under it. */
export function isActive(item: NavItem, pathname: string): boolean {
	return (
		pathname === item.href ||
		(!item.exact && pathname.startsWith(`${item.href}/`))
	);
}

/** The groups an operator sees: entries their role can use, and no empty group. */
export function visibleNavigation(
	can: (...permissions: Permission[]) => boolean,
): NavGroup[] {
	return NAVIGATION.map((group) => ({
		...group,
		items: group.items.filter((item) => can(...item.requires)),
	})).filter((group) => group.items.length > 0);
}

export function visibleCreateActions(
	can: (...permissions: Permission[]) => boolean,
): CreateAction[] {
	return CREATE_ACTIONS.filter((action) => can(...action.requires));
}

/** Where a two-key shortcut leads: `g` goes to a page, `c` creates; `null` when it is none. */
export function shortcutHref(
	prefix: "g" | "c",
	key: string,
	can: (...permissions: Permission[]) => boolean,
): string | null {
	const items =
		prefix === "g"
			? visibleNavigation(can).flatMap((group) => group.items)
			: visibleCreateActions(can);
	return items.find((item) => item.key === key)?.href ?? null;
}
