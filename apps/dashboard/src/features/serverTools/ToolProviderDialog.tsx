"use client";

import { SecretInput } from "#/shared/components/SecretInput.tsx";
import { Select, SelectItem } from "#/components/ui/select";
import { ErrorNote } from "#/components/ui/page";
import { Button } from "#/components/ui/button";
import { Switch } from "#/components/ui/switch";
import { Input } from "#/components/ui/input";
import { Form } from "#/components/ui/form";
import { useState } from "react";
import { useT } from "#i18n";

import {
	DialogDescription,
	DialogHeader,
	DialogFooter,
	DialogTitle,
	DialogBody,
	Dialog,
	Modal,
} from "#/components/ui/modal";

import {
	type CreateToolProviderBody,
	type ToolProviderType,
	type ToolProvider,
	KIND_LABELS,
} from "./common.ts";

import {
	createToolProviderAction,
	updateToolProviderAction,
} from "./actions.ts";

/**
 * Adds a tool provider, or edits one. Six fields at most, so a dialog. The key is write-only: when
 * editing, a blank key keeps the stored one.
 */
export function ToolProviderDialog({
	open,
	editing,
	types,
	onClose,
	onSaved,
}: {
	open: boolean;
	editing: ToolProvider | null;
	types: readonly ToolProviderType[];
	onClose: () => void;
	onSaved: () => void;
}) {
	const t = useT();
	const [providerKey, setProviderKey] = useState<string | null>(null);
	const [enabled, setEnabled] = useState(true);
	const [error, setError] = useState<string | null>(null);
	const [pending, setPending] = useState(false);
	const key = editing?.providerKey ?? providerKey;
	const type = types.find((entry) => entry.key === key);
	let submitLabel = editing ? t("Save") : t("Add provider");
	if (pending) {
		submitLabel = t("Saving…");
	}

	function close() {
		setProviderKey(null);
		setEnabled(true);
		setError(null);
		onClose();
	}

	async function onSubmit(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const form = new FormData(event.currentTarget);
		const name = String(form.get("name") ?? "").trim();
		const apiKey = String(form.get("apiKey") ?? "").trim();
		const maxResults = String(form.get("maxResults") ?? "").trim();
		const cents = String(form.get("centsPerCall") ?? "").trim();
		const settings = maxResults ? { maxResults: Number(maxResults) } : {};
		const centsPerCall = cents ? Number(cents) : null;
		setError(null);
		setPending(true);
		try {
			const result = editing
				? await updateToolProviderAction(editing.id, {
						name,
						...(apiKey ? { apiKey } : {}),
						settings,
						centsPerCall,
						enabled: editing ? enabled : true,
					})
				: await createToolProviderAction({
						name,
						providerKey: (key ?? "") as CreateToolProviderBody["providerKey"],
						apiKey,
						settings,
						centsPerCall,
					});
			if (!result.ok) {
				setError(result.message);
				return;
			}
			onSaved();
			close();
		} finally {
			setPending(false);
		}
	}

	return (
		<Modal isOpen={open} onOpenChange={(next) => !next && close()}>
			<Dialog aria-label={t("Tool provider")} layout="sectioned">
				<DialogHeader>
					<DialogTitle>
						{editing ? editing.name : t("New tool provider")}
					</DialogTitle>
					<DialogDescription>
						{t("Runs a server tool when the model's provider cannot.")}
					</DialogDescription>
				</DialogHeader>
				<Form
					className="flex min-h-0 flex-1 flex-col"
					key={editing?.id ?? "new"}
					onSubmit={onSubmit}
				>
					<DialogBody>
						<Select
							disabled={editing !== null}
							label={t("Provider")}
							onValueChange={(value) => setProviderKey(value)}
							placeholder={t("Choose a provider")}
							required
							value={key}
						>
							{types.map((entry) => (
								<SelectItem key={entry.key} value={entry.key}>
									{`${entry.label} · ${t(KIND_LABELS[entry.kind])}`}
								</SelectItem>
							))}
						</Select>
						<Input
							defaultValue={editing?.name ?? type?.label ?? ""}
							key={`name-${type?.key ?? "none"}`}
							label={t("Name")}
							name="name"
							required
						/>
						<SecretInput
							description={
								editing ? t("Leave blank to keep the stored key.") : undefined
							}
							label={t("API key")}
							name="apiKey"
							required={editing === null}
						/>
						{type?.kind === "web_search" ? (
							<Input
								defaultValue={
									editing?.settings.maxResults === undefined
										? ""
										: String(editing.settings.maxResults)
								}
								label={t("Results per search")}
								max={20}
								min={1}
								name="maxResults"
								placeholder="8"
								type="number"
							/>
						) : null}
						<Input
							defaultValue={
								editing?.centsPerCall == null
									? ""
									: String(editing.centsPerCall)
							}
							description={t("Added to each request's cost.")}
							label={t("Cost per call (USD cents)")}
							min={0}
							name="centsPerCall"
							step="any"
							type="number"
						/>
						{editing ? (
							<Switch
								defaultChecked={editing.enabled}
								onCheckedChange={setEnabled}
							>
								{t("Enabled")}
							</Switch>
						) : null}
						{type?.ownerOnly ? (
							<p className="text-sm text-muted-foreground">
								{t("Runs code the model writes. Only the owner can manage it.")}
							</p>
						) : null}
						{error ? <ErrorNote>{error}</ErrorNote> : null}
					</DialogBody>
					<DialogFooter>
						<Button onClick={close} type="button" variant="secondary">
							{t("Cancel")}
						</Button>
						<Button disabled={pending || key === null} type="submit">
							{submitLabel}
						</Button>
					</DialogFooter>
				</Form>
			</Dialog>
		</Modal>
	);
}
