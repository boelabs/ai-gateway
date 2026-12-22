"use client";

import { Select, SelectItem, SearchableSelect } from "#/components/ui/select";
import { SEARCH_WIDTH, SearchField } from "#/shared/components/SearchField";
import { numberFormat, dateFormat } from "#/shared/i18n/format.ts";
import { RowActions } from "#/shared/components/RowActions";
import { Frame, FrameFooter } from "#/components/ui/frame";
import { useToday } from "#/shared/lib/useToday.ts";
import { msg } from "#/shared/i18n/translate.ts";
import { useState, type ReactNode } from "react";
import { Button } from "#/components/ui/button";
import { Status } from "#/components/ui/status";
import { useLocaleTag, useT } from "#i18n";
import Link from "next/link";

import {
	CaretRightIcon as ChevronRight,
	CaretLeftIcon as ChevronLeft,
	PencilSimpleIcon as Pencil,
	ColumnsIcon as Columns3,
	FunnelXIcon as FilterX,
	TrashIcon as Trash2,
	ProhibitIcon as Ban,
	CheckIcon as Check,
} from "@phosphor-icons/react/dist/ssr";

import {
	MenuCheckboxItemIndicator,
	MenuCheckboxItem,
	MenuPositioner,
	MenuTrigger,
	MenuPortal,
	MenuPopup,
	MenuRoot,
} from "#/components/ui/menu";

import {
	type AdapterLabels,
	retirementNotice,
	type Deployment,
	retirementLabel,
	adapterLabel,
	retirementOf,
} from "./common";

import {
	type ModelOrder,
	filterModelRows,
	sortModelRows,
	MODEL_ORDERS,
	isModelOrder,
	modelRowPage,
} from "./modelTableState";

import {
	TableHeader,
	TableBody,
	TableHead,
	TableCell,
	TableRow,
	Table,
} from "#/components/ui/table";

import {
	SegmentIcon,
	ListToolbar,
	ListSelect,
} from "#/shared/components/ListToolbar";

import {
	ButtonSkeleton,
	GhostSkeleton,
	Skeleton,
} from "#/shared/components/Skeleton";

interface ModelsTableProps {
	deployments?: Deployment[];
	adapterLabels?: AdapterLabels;
	writable?: boolean;
	loading?: boolean;
	onEdit?: (deployment: Deployment) => void;
	onToggle?: (deployment: Deployment) => void;
	onDelete?: (deployment: Deployment) => void;
}

/** Identity first, as in Billete's lists; the deployment's own id is the last, optional detail. */
const COLUMNS = [
	{ key: "publicModel", label: msg("Public model"), width: 200, visible: true },
	{
		key: "upstreamModel",
		label: msg("Upstream model"),
		width: 160,
		visible: true,
	},
	{ key: "adapterKey", label: msg("Provider"), width: 100, visible: true },
	{ key: "label", label: msg("Label"), width: 100, visible: true },
	{ key: "enabled", label: msg("State"), width: 100, visible: true },
	{ key: "limits", label: msg("Limits"), width: 140, visible: false },
	{ key: "pricing", label: msg("Pricing"), width: 170, visible: false },
	{ key: "createdAt", label: msg("Created"), width: 110, visible: true },
	{ key: "updatedAt", label: msg("Updated"), width: 120, visible: false },
	{ key: "id", label: msg("Deployment ID"), width: 110, visible: true },
] as const;
type ColumnKey = (typeof COLUMNS)[number]["key"];
const LOADING_ROWS = ["first", "second", "third", "fourth", "fifth"];
const ALL = "all";
const STATE_OPTIONS = [
	{ value: ALL, label: msg("All states") },
	{ value: "enabled", label: msg("Enabled") },
	{ value: "disabled", label: msg("Disabled") },
] as const;
/** What a select takes of a phone's row; the toolbar sizes it from 40rem up. */
const FILL = "min-w-0 flex-1";
const DATE_OPTIONS = {
	month: "short",
	day: "numeric",
	year: "numeric",
	timeZone: "UTC",
} as const;
const TIME_OPTIONS = {
	hour: "2-digit",
	minute: "2-digit",
	hourCycle: "h23",
	timeZone: "UTC",
} as const;
const MONEY_OPTIONS = {
	style: "currency",
	currency: "USD",
	minimumFractionDigits: 2,
	maximumFractionDigits: 6,
} as const;

function Placeholder({
	loading,
	children,
	className,
}: {
	loading: boolean;
	children: ReactNode;
	className?: string;
}) {
	return loading ? (
		<GhostSkeleton className={className}>{children}</GhostSkeleton>
	) : (
		children
	);
}

function Timestamp({ value }: { value: string }) {
	const t = useT();
	const tag = useLocaleTag();
	const date = new Date(value);
	const day = dateFormat(tag, DATE_OPTIONS).format(date);
	return (
		// Billete's list dates: one muted line, the day; the exact UTC time on hover.
		<time
			className="whitespace-nowrap text-muted-foreground tabular-nums"
			dateTime={value}
			title={t("{day}, {time} UTC", {
				day,
				time: dateFormat(tag, TIME_OPTIONS).format(date),
			})}
		>
			{day}
		</time>
	);
}

function PricingCell({ deployment }: { deployment: Deployment }) {
	const t = useT();
	const money = numberFormat(useLocaleTag(), MONEY_OPTIONS);
	const { pricing } = deployment;
	if (!pricing) {
		return (
			<span className="text-muted-foreground" title={t("No pricing override")}>
				—
			</span>
		);
	}
	return (
		<div className="flex flex-col gap-1 text-xs tabular-nums">
			<span className="text-muted-foreground">{t("USD / 1M tokens")}</span>
			<span>
				{t("In")}{" "}
				{pricing.inputCentsPerMTokens === undefined
					? "—"
					: money.format(pricing.inputCentsPerMTokens / 100)}{" "}
				· {t("Out")}{" "}
				{pricing.outputCentsPerMTokens === undefined
					? "—"
					: money.format(pricing.outputCentsPerMTokens / 100)}
			</span>
			{pricing.searchUnitCents === undefined ? null : (
				<span className="text-muted-foreground">
					{money.format(pricing.searchUnitCents / 100)} {t("/ search")}
				</span>
			)}
			{pricing.tiers?.length ? (
				<span className="text-muted-foreground">{t("Tiered rates")}</span>
			) : null}
		</div>
	);
}

function CellContent({
	column,
	deployment,
	adapterLabels = {},
}: {
	column: ColumnKey;
	deployment?: Deployment;
	adapterLabels?: AdapterLabels;
}) {
	const t = useT();
	const tag = useLocaleTag();
	if (!deployment) {
		if (["pricing", "limits"].includes(column)) {
			return (
				<div className="flex flex-col gap-1">
					<Skeleton className="h-4 w-3/4" />
					<Skeleton className="h-4 w-3/5" />
				</div>
			);
		}
		return (
			<Skeleton
				className={column === "enabled" ? "h-5 w-20 rounded-md" : "h-3.5 w-20"}
			/>
		);
	}
	switch (column) {
		case "id":
			return (
				<code
					className="w-fit rounded-md bg-muted px-1.5 text-xs text-muted-foreground"
					title={deployment.id}
				>
					{deployment.id.slice(0, 8)}…
				</code>
			);
		case "publicModel":
			return (
				// The row's link: it stretches over the whole row, under the row's own menu.
				<Link
					className="block truncate font-medium outline-none after:absolute after:inset-0 after:rounded-[inherit] hover:underline focus-visible:after:ring-2 focus-visible:after:ring-ring focus-visible:after:ring-inset"
					href={`/models/${deployment.id}`}
					title={deployment.publicModel}
				>
					{deployment.publicModel}
				</Link>
			);
		case "upstreamModel":
			return (
				<div className="flex min-w-0 flex-col items-start gap-1">
					<span
						className="block max-w-full truncate font-mono text-xs text-muted-foreground"
						title={deployment.upstreamModel}
					>
						{deployment.upstreamModel}
					</span>
					<RetirementStatus retiresOn={deployment.retiresOn} />
				</div>
			);
		case "label":
			return deployment.label ? (
				<span
					className="block truncate text-muted-foreground"
					title={deployment.label}
				>
					{deployment.label}
				</span>
			) : (
				<span className="text-muted-foreground">—</span>
			);
		case "adapterKey": {
			const provider = adapterLabel(adapterLabels, deployment.adapterKey);
			return (
				<span className="block truncate text-muted-foreground" title={provider}>
					{provider}
				</span>
			);
		}
		case "enabled":
			return (
				<Status tone={deployment.enabled ? "success" : "neutral"}>
					{deployment.enabled ? t("Enabled") : t("Disabled")}
				</Status>
			);
		case "createdAt":
		case "updatedAt":
			return <Timestamp value={deployment[column]} />;
		case "limits":
			return (
				<div className="flex flex-col gap-1 text-xs text-muted-foreground tabular-nums">
					{deployment.rpmLimit === null ? null : (
						<span>{deployment.rpmLimit.toLocaleString(tag)} rpm</span>
					)}
					{deployment.tpmLimit === null ? null : (
						<span>{deployment.tpmLimit.toLocaleString(tag)} tpm</span>
					)}
					{deployment.rpmLimit === null && deployment.tpmLimit === null ? (
						<span title={t("No limits")}>—</span>
					) : null}
				</div>
			);
		case "pricing":
			return <PricingCell deployment={deployment} />;
		default:
			return null;
	}
}

function DeploymentActions({
	deployment,
	writable,
	onEdit,
	onToggle,
	onDelete,
}: ModelsTableProps & { deployment: Deployment }) {
	const t = useT();
	return writable ? (
		<RowActions
			actions={[
				{
					label: deployment.enabled ? t("Disable") : t("Enable"),
					icon: deployment.enabled ? (
						<Ban aria-hidden className="size-4" />
					) : (
						<Check aria-hidden className="size-4" />
					),
					onSelect: () => onToggle?.(deployment),
				},
				{
					label: t("Edit"),
					icon: <Pencil aria-hidden className="size-4" />,
					onSelect: () => onEdit?.(deployment),
				},
				{
					label: t("Delete"),
					icon: <Trash2 aria-hidden className="size-4" />,
					danger: true,
					onSelect: () => onDelete?.(deployment),
				},
			]}
			label={t("Actions for deployment {id}", { id: deployment.id })}
		/>
	) : null;
}

export function ModelsTable({
	deployments = [],
	adapterLabels = {},
	loading = false,
	...actions
}: ModelsTableProps) {
	const t = useT();
	const [filters, setFilters] = useState({
		query: "",
		provider: "",
		state: "",
	});
	const [requestedPage, setPage] = useState(0);
	const [pageSize, setPageSize] = useState(10);
	const [order, setOrder] = useState<ModelOrder>("model");
	const [visibleKeys, setVisibleKeys] = useState<ColumnKey[]>(
		COLUMNS.filter((column) => column.visible).map((column) => column.key),
	);
	const columns = COLUMNS.filter((column) => visibleKeys.includes(column.key));
	const rows = sortModelRows(
		filterModelRows(deployments, filters, adapterLabels),
		order,
	);
	const pagination = modelRowPage(rows, requestedPage, pageSize);
	const providers = [...new Set(deployments.map((row) => row.adapterKey))]
		.map((value) => ({ value, label: adapterLabel(adapterLabels, value) }))
		.sort((a, b) => a.label.localeCompare(b.label));
	const filtered = Object.values(filters).some(Boolean);
	function updateFilter(key: keyof typeof filters, value: string) {
		setFilters((previous) => ({ ...previous, [key]: value }));
		setPage(0);
	}
	return (
		<div
			aria-busy={loading || undefined}
			className="flex min-w-0 flex-col gap-6"
		>
			{loading ? (
				<span className="sr-only" role="status">
					{t("Loading models")}
				</span>
			) : null}
			{/* Billete's list toolbar, above the table's tray rather than inside it. */}
			<div aria-hidden={loading || undefined} inert={loading || undefined}>
				<ListToolbar
					controls={
						<>
							<Placeholder className={SEARCH_WIDTH} loading={loading}>
								<SearchField
									label={t("Search models and deployments")}
									onSearch={(value) => updateFilter("query", value)}
									placeholder={t("Search models or deployments")}
									value={filters.query}
								/>
							</Placeholder>
							{filtered ? (
								<Button
									onClick={() => {
										setFilters({ query: "", provider: "", state: "" });
										setPage(0);
									}}
									variant="ghost"
								>
									<FilterX aria-hidden className="size-4" />
									{t("Clear filters")}
								</Button>
							) : null}
							<Placeholder loading={loading}>
								<MenuRoot>
									<MenuTrigger render={<Button variant="secondary" />}>
										<Columns3 aria-hidden className="size-4" />
										{/* On a phone the icon alone keeps search, columns and filters on one row. */}
										<span className="@max-[40rem]:sr-only">{t("Columns")}</span>
									</MenuTrigger>
									<MenuPortal>
										<MenuPositioner align="end">
											<MenuPopup>
												{COLUMNS.map((column) => (
													<MenuCheckboxItem
														checked={visibleKeys.includes(column.key)}
														closeOnClick={false}
														disabled={column.key === "publicModel"}
														key={column.key}
														onCheckedChange={(checked) =>
															setVisibleKeys((previous) =>
																checked
																	? [...previous, column.key]
																	: previous.filter(
																			(key) => key !== column.key,
																		),
															)
														}
													>
														{t(column.label)}{" "}
														<MenuCheckboxItemIndicator>
															<Check aria-hidden className="size-4" />
														</MenuCheckboxItemIndicator>
													</MenuCheckboxItem>
												))}
											</MenuPopup>
										</MenuPositioner>
									</MenuPortal>
								</MenuRoot>
							</Placeholder>
						</>
					}
					selects={
						<>
							<Placeholder className={FILL} loading={loading}>
								<div className={FILL}>
									<SearchableSelect
										aria-label={t("Filter by provider")}
										className="w-full"
										clearLabel={t("All providers")}
										icon={<SegmentIcon />}
										items={providers}
										onValueChange={(value) =>
											updateFilter("provider", value ?? "")
										}
										searchPlaceholder={t("Search providers")}
										value={filters.provider || null}
										width="100%"
									/>
								</div>
							</Placeholder>
							<Placeholder className={FILL} loading={loading}>
								<ListSelect
									kind="segment"
									label={t("Filter by state")}
									onValueChange={(value) =>
										updateFilter("state", value === ALL ? "" : value)
									}
									options={STATE_OPTIONS}
									value={filters.state || ALL}
								/>
							</Placeholder>
							<Placeholder className={FILL} loading={loading}>
								<ListSelect
									kind="sort"
									label={t("Order models")}
									onValueChange={(value) => {
										if (isModelOrder(value)) {
											setOrder(value);
											setPage(0);
										}
									}}
									options={MODEL_ORDERS}
									value={order}
								/>
							</Placeholder>
						</>
					}
				/>
			</div>
			<Frame>
				<div aria-hidden={loading || undefined} inert={loading || undefined}>
					<Table
						aria-label={t("Public models and deployments")}
						className="table-fixed"
						style={{
							minWidth: columns.reduce(
								(total, column) => total + column.width,
								52,
							),
						}}
						variant="card"
					>
						<colgroup>
							{columns.map((column) => (
								<col
									key={column.key}
									style={
										column.key === "publicModel"
											? undefined
											: { width: column.width }
									}
								/>
							))}
							<col style={{ width: 52 }} />
						</colgroup>
						<TableHeader>
							<TableRow>
								{/* Plain headers, as in Billete: the order lives in the toolbar. */}
								{columns.map((column) => (
									<TableHead key={column.key}>{t(column.label)}</TableHead>
								))}
								<TableHead>
									<span className="sr-only">{t("Actions")}</span>
								</TableHead>
							</TableRow>
						</TableHeader>
						<TableBody>
							{loading
								? LOADING_ROWS.map((key) => (
										<TableRow className="h-14" key={key}>
											{columns.map((column) => (
												<TableCell className="max-w-0" key={column.key}>
													<CellContent column={column.key} />
												</TableCell>
											))}
											<TableCell>
												<ButtonSkeleton label={0} mode="icon" />
											</TableCell>
										</TableRow>
									))
								: pagination.rows.map((deployment) => (
										<TableRow
											className="relative h-14 cursor-pointer"
											key={deployment.id}
										>
											{columns.map((column) => (
												<TableCell className="max-w-0" key={column.key}>
													<CellContent
														adapterLabels={adapterLabels}
														column={column.key}
														deployment={deployment}
													/>
												</TableCell>
											))}
											<TableCell className="relative z-10">
												<DeploymentActions
													{...actions}
													deployment={deployment}
												/>
											</TableCell>
										</TableRow>
									))}
							{!loading && rows.length === 0 ? (
								<TableRow>
									<TableCell
										className="h-40 text-center"
										colSpan={columns.length + 1}
									>
										<p className="font-medium">
											{deployments.length
												? t("No matching deployments")
												: t("No deployments yet")}
										</p>
										<p className="mt-2 text-sm text-muted-foreground">
											{deployments.length
												? t("Try another search or clear the filters.")
												: t(
														"Create a deployment to make its public model available.",
													)}
										</p>
									</TableCell>
								</TableRow>
							) : null}
						</TableBody>
					</Table>
					<FrameFooter className="flex flex-wrap items-center justify-between gap-3 p-2 text-sm text-muted-foreground">
						<Placeholder loading={loading}>
							<div className="flex items-center gap-2">
								<span>{t("Rows per page")}</span>
								<Select
									aria-label={t("Rows per page")}
									onValueChange={(value) => {
										setPageSize(Number(value ?? 10));
										setPage(0);
									}}
									size="sm"
									value={String(pageSize)}
								>
									{[10, 25, 50].map((size) => (
										<SelectItem key={size} value={String(size)}>
											{size}
										</SelectItem>
									))}
								</Select>
							</div>
						</Placeholder>
						<Placeholder loading={loading}>
							<div className="flex flex-wrap items-center gap-3">
								<span className="tabular-nums" role="status">
									{t("{start}–{end} of {total} deployments", {
										start: pagination.start,
										end: pagination.end,
										total: rows.length,
									})}
								</span>
								<nav
									aria-label={t("Models pagination")}
									className="flex items-center gap-2"
								>
									<Button
										aria-label={t("Previous page")}
										disabled={pagination.page === 0}
										mode="icon"
										onClick={() => setPage(pagination.page - 1)}
										size="sm"
										variant="secondary"
									>
										<ChevronLeft aria-hidden className="size-4" />
									</Button>
									<span className="text-xs tabular-nums">
										{pagination.page + 1} / {pagination.pageCount}
									</span>
									<Button
										aria-label={t("Next page")}
										disabled={pagination.page + 1 >= pagination.pageCount}
										mode="icon"
										onClick={() => setPage(pagination.page + 1)}
										size="sm"
										variant="secondary"
									>
										<ChevronRight aria-hidden className="size-4" />
									</Button>
								</nav>
							</div>
						</Placeholder>
					</FrameFooter>
				</div>
			</Frame>
		</div>
	);
}

/**
 * "Retired Oct 22, 2026" or "Retires Dec 3, 2026" under a catalog model the provider has scheduled
 * for retirement. A retired model still routes (the provider may keep serving it), but new
 * deployments of it are refused.
 */
function RetirementStatus({ retiresOn }: { retiresOn: string | undefined }) {
	const t = useT();
	const tag = useLocaleTag();
	const retirement = retirementOf({ retiresOn }, useToday());
	if (!retirement) {
		return null;
	}
	return (
		<Status
			className="relative z-10"
			title={retirementNotice(retirement, t, tag)}
			tone={retirement.state === "retired" ? "danger" : "warning"}
		>
			{retirementLabel(retirement, t, tag)}
		</Status>
	);
}
