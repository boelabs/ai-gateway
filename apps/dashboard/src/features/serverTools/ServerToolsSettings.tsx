"use client";

import { saveRouterSettingsAction } from "#/features/settings/actions.ts";
import { type Column, DataTable, Mono } from "#/components/ui/datatable";
import { useNotify } from "#/shared/feedback/notifications.tsx";
import { RowActions } from "#/shared/components/RowActions.tsx";
import { TextSkeleton } from "#/shared/components/TextSkeleton";
import { ToolProviderDialog } from "./ToolProviderDialog.tsx";
import { Select, SelectItem } from "#/components/ui/select";
import { useConfirm } from "#/shared/feedback/confirm.tsx";
import { useRowActions } from "#/shared/lib/mutation.ts";
import { useSession } from "#/features/auth/session.tsx";
import { useRefresh } from "#/shared/lib/useRefresh.ts";
import { deleteToolProviderAction } from "./actions.ts";
import { Panel } from "#/shared/components/Panel.tsx";
import { EmptyState } from "#/components/ui/page";
import { msg } from "#/shared/i18n/translate.ts";
import { Button } from "#/components/ui/button";
import { Badge } from "#/components/ui/badge";
import { Input } from "#/components/ui/input";
import { useState } from "react";
import { useT } from "#i18n";

import {
	type ServerToolSettings,
	type ToolProviderType,
	type ServerToolKind,
	type ServerToolMode,
	NO_PROVIDER_LABEL,
	SERVER_TOOL_MODES,
	SERVER_TOOL_KINDS,
	KIND_DESCRIPTIONS,
	type ToolProvider,
	DEFAULT_ROUNDS,
	MODE_LABELS,
	KIND_LABELS,
} from "./common.ts";

import {
	PencilSimpleIcon as IconEdit,
	TrashIcon as IconTrash,
	PlusIcon as IconPlus,
} from "@phosphor-icons/react/dist/ssr";

import {
	SettingsCardSkeleton,
	type SettingsCopy,
	SettingsCard,
} from "#/features/settings/SettingsCard.tsx";

import {
	ButtonSkeleton,
	TableSkeleton,
	FormSkeleton,
} from "#/shared/components/Skeleton";

const SERVING: SettingsCopy = {
	title: msg("Server tools"),
	description: msg(
		"Web search, web fetch and code execution for any model: the model's provider runs them when it can, the gateway otherwise.",
	),
	note: "",
};

const HEADERS = [
	msg("Name"),
	msg("Runs"),
	msg("Key"),
	msg("Cost per call"),
	"",
] as const;
const NONE = "none";

function KindFields({
	kind,
	settings,
	providers,
	editable,
}: {
	kind: ServerToolKind;
	settings: ServerToolSettings;
	providers: readonly ToolProvider[];
	editable: boolean;
}) {
	const t = useT();
	const current = settings[kind];
	const options = providers.filter((provider) => provider.kind === kind);
	return (
		<div className="grid gap-4 sm:grid-cols-[1fr_1fr]">
			<Select
				defaultValue={current?.mode ?? "native_first"}
				description={t(KIND_DESCRIPTIONS[kind])}
				disabled={!editable}
				label={t(KIND_LABELS[kind])}
				name={`${kind}:mode`}
			>
				{SERVER_TOOL_MODES.map((mode) => (
					<SelectItem key={mode} value={mode}>
						{t(MODE_LABELS[mode])}
					</SelectItem>
				))}
			</Select>
			<Select
				defaultValue={current?.providerId ?? NONE}
				disabled={!editable}
				label={t("Run in the gateway with")}
				name={`${kind}:provider`}
			>
				<SelectItem value={NONE}>{t(NO_PROVIDER_LABEL[kind])}</SelectItem>
				{options.map((provider) => (
					<SelectItem key={provider.id} value={provider.id}>
						{provider.name}
					</SelectItem>
				))}
			</Select>
		</div>
	);
}

function ServingFields(props: {
	settings: ServerToolSettings;
	providers: readonly ToolProvider[];
	editable: boolean;
}) {
	const t = useT();
	return (
		<div className="flex flex-col gap-5">
			{SERVER_TOOL_KINDS.map((kind) => (
				<KindFields key={kind} kind={kind} {...props} />
			))}
			<Input
				className="sm:max-w-60"
				defaultValue={String(props.settings.maxRounds ?? DEFAULT_ROUNDS)}
				description={t("Model calls one request may spend on gateway tools.")}
				disabled={!props.editable}
				label={t("Rounds per request")}
				max={20}
				min={1}
				name="maxRounds"
				type="number"
			/>
		</div>
	);
}

function readServing(form: FormData): ServerToolSettings {
	const out: ServerToolSettings = {};
	for (const kind of SERVER_TOOL_KINDS) {
		const mode = SERVER_TOOL_MODES.find(
			(value) => value === form.get(`${kind}:mode`),
		);
		const provider = String(form.get(`${kind}:provider`) ?? NONE);
		out[kind] = {
			...(mode ? { mode: mode as ServerToolMode } : {}),
			providerId: provider === NONE ? null : provider,
		};
	}
	const rounds = Number(form.get("maxRounds"));
	if (Number.isInteger(rounds) && rounds >= 1) {
		out.maxRounds = rounds;
	}
	return out;
}

/** How each server tool kind is served, and the external services the gateway runs them with. */
export function ServerToolsSettings({
	settings,
	providers,
	types,
}: {
	settings: ServerToolSettings;
	providers: ToolProvider[];
	types: ToolProviderType[];
}) {
	const t = useT();
	const { can } = useSession();
	const { refresh } = useRefresh();
	const confirm = useConfirm();
	const notify = useNotify();
	const editable = can("settings:write");
	const manageable = (provider: { providerKey: string }) =>
		editable &&
		(!types.find((type) => type.key === provider.providerKey)?.ownerOnly ||
			can("extensions:manage"));
	const { rows, act } = useRowActions(providers, (row) => row.id);
	const [dialog, setDialog] = useState<{ editing: ToolProvider | null } | null>(
		null,
	);
	const typeLabel = (key: string) =>
		types.find((type) => type.key === key)?.label ?? key;

	async function remove(row: ToolProvider) {
		const confirmed = await confirm({
			title: t("Remove {name}?", { name: row.name }),
			description: t(
				"Requests that it served are then served by the model's provider only, or by the built-in fetcher for web fetch.",
			),
			confirmLabel: t("Remove provider"),
		});
		if (!confirmed) {
			return;
		}
		await act(row.id, {
			optimistic: "removed",
			action: () => deleteToolProviderAction(row.id),
			success: t("{name} removed", { name: row.name }),
			failure: t("The tool provider could not be removed."),
		});
	}

	const columns: Column<ToolProvider>[] = [
		{
			key: "name",
			header: HEADERS[0],
			render: (row) => (
				<span className="flex items-center gap-2 font-medium">
					{row.name}
					{row.enabled ? null : (
						<Badge variant="outlined">{t("Disabled")}</Badge>
					)}
				</span>
			),
		},
		{
			key: "runs",
			header: HEADERS[1],
			render: (row) =>
				`${typeLabel(row.providerKey)} · ${t(row.kind ? KIND_LABELS[row.kind] : "Unknown")}`,
		},
		{
			key: "key",
			header: HEADERS[2],
			render: (row) => (
				<Mono>{row.hint.apiKey ? `…${row.hint.apiKey}` : t("Saved")}</Mono>
			),
		},
		{
			key: "cost",
			header: HEADERS[3],
			render: (row) =>
				row.centsPerCall == null ? (
					<span className="text-muted-foreground">{t("Not priced")}</span>
				) : (
					`${row.centsPerCall}¢`
				),
		},
		{
			key: "actions",
			header: HEADERS[4],
			align: "end",
			render: (row) =>
				manageable(row) ? (
					<RowActions
						actions={[
							{
								label: t("Edit"),
								icon: <IconEdit aria-hidden className="size-4" />,
								onSelect: () => setDialog({ editing: row }),
							},
							{
								label: t("Delete"),
								icon: <IconTrash aria-hidden className="size-4" />,
								danger: true,
								onSelect: () => void remove(row),
							},
						]}
						label={t("Actions for {name}", { name: row.name })}
					/>
				) : null,
		},
	];

	return (
		<>
			<SettingsCard
				copy={SERVING}
				editable={editable}
				onSave={(form) =>
					saveRouterSettingsAction({ serverTools: readServing(form) })
				}
				success={t("Server tools saved")}
			>
				{/* Remounted when the stored settings change, so each select starts from them. */}
				<ServingFields
					editable={editable}
					key={JSON.stringify(settings)}
					providers={providers}
					settings={settings}
				/>
			</SettingsCard>

			<Panel
				action={
					editable ? (
						<Button
							onClick={() => setDialog({ editing: null })}
							size="sm"
							variant="secondary"
						>
							<IconPlus aria-hidden className="size-4" />
							{t("New provider")}
						</Button>
					) : null
				}
				description={t(
					"Search APIs, page readers and code sandboxes the gateway calls.",
				)}
				flush={rows.length > 0}
				title={t("Tool providers")}
			>
				{rows.length === 0 ? (
					<EmptyState
						description={t(
							"Add Exa, Tavily, Brave or Perplexity to give every model web search.",
						)}
						framed={false}
						title={t("No tool providers")}
					/>
				) : (
					<DataTable
						caption={t("Tool providers")}
						columns={columns}
						rowKey={(row) => row.id}
						rows={rows}
						variant="plain"
					/>
				)}
			</Panel>

			<ToolProviderDialog
				editing={dialog?.editing ?? null}
				onClose={() => setDialog(null)}
				onSaved={() => {
					refresh();
					notify.success(t("Tool provider saved"));
				}}
				open={dialog !== null}
				types={types.filter(
					(type) => !type.ownerOnly || can("extensions:manage"),
				)}
			/>
		</>
	);
}

export function ServerToolsSettingsSkeleton() {
	const t = useT();
	return (
		<div
			aria-busy="true"
			aria-label={t("Loading server tools")}
			className="flex flex-col gap-6"
			role="status"
		>
			<SettingsCardSkeleton copy={SERVING}>
				<FormSkeleton>
					<ServingFields editable providers={[]} settings={{}} />
				</FormSkeleton>
			</SettingsCardSkeleton>
			<Panel
				action={<ButtonSkeleton label={12} />}
				description={<TextSkeleton length={58} />}
				flush
				title={<TextSkeleton length={14} />}
			>
				<TableSkeleton headers={HEADERS} plain rows={2} />
			</Panel>
		</div>
	);
}
