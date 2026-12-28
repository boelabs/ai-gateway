"use client";

import { ArrowCounterClockwiseIcon } from "@phosphor-icons/react/dist/ssr";
import { CollapsedPanel } from "#/shared/components/CollapsedPanel.tsx";
import { LimitField } from "#/shared/components/LimitField.tsx";
import { JsonField } from "#/shared/components/JsonField.tsx";
import type { AdvancedDraft } from "./advanced.ts";
import { FramePanel } from "#/components/ui/frame";
import { type ReactNode, useState } from "react";
import { transportLabel } from "./custom-model";
import { PricingEditor } from "./PricingEditor";
import { Button } from "#/components/ui/button";
import { Switch } from "#/components/ui/switch";
import { Badge } from "#/components/ui/badge";
import { Input } from "#/components/ui/input";
import { useT } from "#i18n";

/** Everything a deployment works without, closed until someone needs it. */
export function AdvancedOptions({
	draft,
	onChange,
	count,
	open,
	onOpenChange,
	operations,
	extraCredentials,
	storedTransports,
}: {
	draft: AdvancedDraft;
	onChange: (patch: Partial<AdvancedDraft>) => void;
	/** How many options are set, to say so while closed. */
	count: number;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	/** What the model does, by operation id: it decides which rates are asked for. */
	operations: readonly string[];
	/** The JSON of credentials without a field of their own, when they can be typed. */
	extraCredentials: ReactNode;
	/** Transports stored for a catalog model, which the form keeps but does not edit. */
	storedTransports: Record<string, string>;
}) {
	const t = useT();
	/** Bumped to clear every pricing field at once when the override is dropped. */
	const [pricingReset, setPricingReset] = useState(0);
	const transports = Object.entries(storedTransports);
	return (
		<CollapsedPanel
			badge={
				count > 0 ? (
					<Badge size="sm" variant="neutral">
						{t("{count} set", { count })}
					</Badge>
				) : null
			}
			description={t("Limits, pricing and other optional settings.")}
			onOpenChange={onOpenChange}
			open={open}
			title={t("Advanced options")}
		>
			<Group
				action={
					<Switch
						checked={draft.enabled}
						onCheckedChange={(enabled) => onChange({ enabled })}
					>
						{t("Enabled")}
					</Switch>
				}
				title={t("Routing")}
			>
				<div className="grid gap-4 sm:grid-cols-2">
					<Input
						label={t("Label")}
						onValueChange={(label) => onChange({ label })}
						placeholder={t("e.g. primary key, EU region")}
						value={draft.label}
					/>
					<Input
						label={t("Shared quota")}
						onValueChange={(failureDomain) => onChange({ failureDomain })}
						placeholder={t("e.g. openai-main-account")}
						title={t(
							"Deployments with the same value share one provider quota: when one is throttled, all of them back off.",
						)}
						value={draft.failureDomain}
					/>
					<LimitField
						label={t("Requests per minute")}
						onValueChange={(rpmLimit) => onChange({ rpmLimit })}
						value={draft.rpmLimit}
					/>
					<LimitField
						label={t("Tokens per minute")}
						onValueChange={(tpmLimit) => onChange({ tpmLimit })}
						step={1000}
						value={draft.tpmLimit}
					/>
				</div>
			</Group>

			<Group
				action={
					draft.pricing ? (
						<Button
							onClick={() => {
								setPricingReset((current) => current + 1);
								onChange({ pricing: undefined });
							}}
							size="sm"
							type="button"
							variant="ghost"
						>
							<ArrowCounterClockwiseIcon aria-hidden />
							{t("Use catalog pricing")}
						</Button>
					) : null
				}
				description={
					draft.pricing
						? t(
								"USD per million tokens. Replaces every catalog rate; blank rates are not charged.",
							)
						: t("USD per million tokens. Empty uses the catalog's pricing.")
				}
				title={t("Pricing")}
			>
				<PricingEditor
					key={pricingReset}
					onChange={(pricing) => onChange({ pricing })}
					operations={operations}
					value={draft.pricing}
				/>
			</Group>

			<FramePanel className="grid gap-4 md:grid-cols-2">
				{extraCredentials}
				<div className="last:odd:md:col-span-2">
					<JsonField
						defaultValue={draft.metadata}
						label={t("Metadata")}
						name="metadata"
						onValueChange={(metadata) => onChange({ metadata })}
						placeholder='{ "owner": "platform-team" }'
					/>
				</div>
				{transports.length > 0 ? (
					<div className="text-sm text-muted-foreground md:col-span-2">
						<p>{t("Stored transport overrides (kept as they are):")}</p>
						<ul className="mt-2 list-inside list-disc">
							{transports.map(([operation, transport]) => (
								<li key={operation}>
									{operation}: {transportLabel(transport)}
								</li>
							))}
						</ul>
					</div>
				) : null}
			</FramePanel>
		</CollapsedPanel>
	);
}

function Group({
	title,
	description,
	action,
	children,
}: {
	title: string;
	description?: string;
	action?: ReactNode;
	children: ReactNode;
}) {
	return (
		<FramePanel className="flex flex-col gap-4">
			<div className="flex min-h-9 items-center justify-between gap-4">
				<div className="flex min-w-0 flex-col">
					<h3 className="text-sm font-semibold">{title}</h3>
					{description ? (
						<p className="text-sm text-muted-foreground">{description}</p>
					) : null}
				</div>
				{action}
			</div>
			{children}
		</FramePanel>
	);
}
