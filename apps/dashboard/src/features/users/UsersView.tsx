"use client";

import { type DashboardUser, type Role, ROLE_LABELS, ROLES } from "./common.ts";
import { type Column, DataTable, Dash, Mono } from "#/components/ui/datatable";
import { useMutation, useRowActions } from "#/shared/lib/mutation.ts";
import { useSearchWriter } from "#/shared/lib/useSearchWriter.ts";
import { RowActions } from "#/shared/components/RowActions.tsx";
import { Pagination } from "#/shared/components/Pagination.tsx";
import { Select, SelectItem } from "#/components/ui/select";
import { type UsersFilters, PAGE_SIZE } from "./filters.ts";
import { useConfirm } from "#/shared/feedback/confirm.tsx";
import { useSession } from "#/features/auth/session.tsx";
import { SessionsDialog } from "./SessionsDialog.tsx";
import { PasswordDialog } from "./PasswordDialog.tsx";
import { EmptyState } from "#/components/ui/page";
import { msg } from "#/shared/i18n/translate.ts";
import { Status } from "#/components/ui/status";
import { Button } from "#/components/ui/button";
import { useLocaleTag, useT } from "#i18n";
import { useState } from "react";

import {
	MagnifyingGlassMinusIcon as IconSearchX,
	ProhibitIcon as IconBan,
	TrashIcon as IconTrash,
	CheckIcon as IconCheck,
	UsersIcon as IconUsers,
	KeyIcon as IconKey,
} from "@phosphor-icons/react/dist/ssr";

import {
	setPasswordAction,
	deleteUserAction,
	updateUserAction,
} from "./actions.ts";

const ROLE_QUESTIONS = {
	owner: msg("Make {username} an owner?"),
	admin: msg("Make {username} an admin?"),
	viewer: msg("Make {username} a viewer?"),
} as const;

export function UsersTable({
	users: loaded,
	total,
	filters,
}: {
	users: DashboardUser[];
	total: number;
	filters: UsersFilters;
}) {
	const t = useT();
	const tag = useLocaleTag();
	const { set, clear } = useSearchWriter(filters);
	const { identity } = useSession();
	const confirm = useConfirm();
	const { pending, run } = useMutation();
	const { rows: users, act } = useRowActions(loaded, (user) => user.id);
	const [inspecting, setInspecting] = useState<DashboardUser | null>(null);
	const [resetting, setResetting] = useState<DashboardUser | null>(null);
	const searched = Boolean(filters.q);
	const offset = filters.offset ?? 0;

	async function changeRole(user: DashboardUser, role: Role) {
		if (role === user.role) {
			return;
		}
		const confirmed = await confirm({
			title: t(ROLE_QUESTIONS[role], { username: user.username }),
			description:
				role === "owner"
					? t(
							"An owner can manage users and load runtime extensions, which execute code inside the gateway.",
						)
					: t(
							"Their open sessions are revoked, so the new role takes effect on their next sign in.",
						),
			confirmLabel: t("Change role"),
			tone: "primary",
		});
		if (!confirmed) {
			return;
		}
		await act(user.id, {
			optimistic: { role },
			action: () => updateUserAction(user.id, { role }),
			success: t("{username} is now {role}", {
				username: user.username,
				role: t(role),
			}),
			failure: t("The role could not be changed."),
		});
	}

	async function toggle(user: DashboardUser) {
		await act(user.id, {
			optimistic: { enabled: !user.enabled },
			action: () => updateUserAction(user.id, { enabled: !user.enabled }),
			success: t(user.enabled ? "{username} disabled" : "{username} enabled", {
				username: user.username,
			}),
			failure: t("The account could not be updated."),
		});
	}

	async function remove(user: DashboardUser) {
		const confirmed = await confirm({
			title: t("Delete {username}?", { username: user.username }),
			description: t(
				"Their sessions end immediately and the account is gone. Their past actions stay in the audit trail.",
			),
			confirmLabel: t("Delete operator"),
		});
		if (!confirmed) {
			return;
		}
		await act(user.id, {
			optimistic: "removed",
			action: () => deleteUserAction(user.id),
			success: t("{username} deleted", { username: user.username }),
			failure: t("The operator could not be deleted."),
		});
	}

	const columns: Column<DashboardUser>[] = [
		{
			key: "username",
			header: t("Username"),
			render: (user) => <span className="font-medium">{user.username}</span>,
		},
		{
			key: "role",
			header: t("Role"),
			render: (user) => (
				<Select
					aria-label={t("Role for {username}", { username: user.username })}
					disabled={user.id === identity.user.id}
					onValueChange={(key) => void changeRole(user, key as Role)}
					value={user.role}
				>
					{ROLES.map((role) => (
						<SelectItem key={role} value={role}>
							{t(ROLE_LABELS[role])}
						</SelectItem>
					))}
				</Select>
			),
		},
		{
			key: "state",
			header: t("State"),
			render: (user) => (
				<Status tone={user.enabled ? "success" : "neutral"}>
					{user.enabled ? t("Enabled") : t("Disabled")}
				</Status>
			),
		},
		{
			key: "mustChange",
			header: t("Password"),
			render: (user) =>
				user.mustChangePassword ? (
					<Status tone="warning">{t("Must change")}</Status>
				) : (
					<Dash />
				),
		},
		{
			key: "lastLogin",
			header: t("Last login"),
			render: (user) =>
				user.lastLoginAt ? (
					// The operator's own timezone, which the server does not have.
					<span className="text-xs text-fg-muted" suppressHydrationWarning>
						{new Date(user.lastLoginAt).toLocaleString(tag)}
					</span>
				) : (
					<Dash />
				),
		},
		{
			key: "createdBy",
			header: t("Created by"),
			render: (user) =>
				user.createdBy ? <Mono>{user.createdBy}</Mono> : <Dash />,
		},
		{
			key: "actions",
			header: "",
			align: "end",
			render: (user) => {
				// You cannot disable or delete yourself: the rule is shown, not hidden, so the row
				// reads the same as everyone else's.
				const self = user.id === identity.user.id;
				return (
					<RowActions
						actions={[
							{
								label: t("Sessions"),
								icon: <IconUsers aria-hidden className="size-4" />,
								onSelect: () => setInspecting(user),
							},
							{
								label: t("Reset password"),
								icon: <IconKey aria-hidden className="size-4" />,
								onSelect: () => setResetting(user),
							},
							{
								label: user.enabled ? t("Disable") : t("Enable"),
								icon: user.enabled ? (
									<IconBan aria-hidden className="size-4" />
								) : (
									<IconCheck aria-hidden className="size-4" />
								),
								disabled: self,
								onSelect: () => void toggle(user),
							},
							{
								label: t("Delete"),
								icon: <IconTrash aria-hidden className="size-4" />,
								danger: true,
								disabled: self,
								onSelect: () => void remove(user),
							},
						]}
						label={t("Actions for {username}", { username: user.username })}
					/>
				);
			},
		},
	];

	return (
		<>
			{users.length === 0 ? (
				<EmptyState
					description={
						searched
							? t("Nothing matches the search. Only usernames are searched.")
							: t(
									"Only the root operator can sign in. It lives in the environment, not here, so it never appears in this list.",
								)
					}
					icon={searched ? IconSearchX : IconUsers}
					title={searched ? t("No operators match") : t("No operators yet")}
				>
					{searched ? (
						<Button onClick={() => clear()} variant="secondary">
							{t("Clear search")}
						</Button>
					) : null}
				</EmptyState>
			) : (
				<>
					<DataTable
						caption={t("Dashboard users")}
						columns={columns}
						rowKey={(user) => user.id}
						rows={users}
					/>
					<Pagination
						label={t("operators")}
						limit={PAGE_SIZE}
						offset={offset}
						onOffsetChange={(next) =>
							set({ offset: next === 0 ? undefined : next })
						}
						total={total}
					/>
				</>
			)}

			<SessionsDialog
				onClose={() => setInspecting(null)}
				userId={inspecting?.id ?? null}
				username={inspecting?.username ?? ""}
			/>

			<PasswordDialog
				isOpen={resetting !== null}
				onClose={() => setResetting(null)}
				onSubmit={async (password) => {
					const target = resetting;
					if (!target) {
						return false;
					}
					const result = await run(
						() => setPasswordAction(target.id, password),
						{
							success: t("Password reset for {username}", {
								username: target.username,
							}),
							failure: t("The password could not be set."),
						},
					);
					return result.ok;
				}}
				pending={pending}
				username={resetting?.username ?? ""}
			/>
		</>
	);
}
