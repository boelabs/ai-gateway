"use client";

import { Children, isValidElement, type ReactNode, useState } from "react";
import { Select as BaseSelect } from "@base-ui/react/select";
import { ScrollArea } from "./primitives/scroll-area";
import { Combobox } from "./combobox";
import { Field } from "./field";
import { useT } from "#i18n";

import {
	type AppearanceProps,
	type ControlProps,
	descriptionStyles,
	mergeClassName,
	itemStyles,
	mergeStyle,
} from "./appearance";

import {
	selectTriggerIconClassName,
	selectTriggerVariants,
	selectPopupVariants,
} from "./primitives/select";

import {
	CaretUpDownIcon as IconSelector,
	CheckIcon as IconCheck,
} from "@phosphor-icons/react/dist/ssr";

function Trigger({
	className,
	style,
	borderRadius,
	width,
	size,
	variant: _variant,
	...props
}: BaseSelect.Trigger.Props & ControlProps) {
	return (
		<BaseSelect.Trigger
			{...props}
			className={mergeClassName(
				selectTriggerVariants({
					size: ({ xs: "sm", sm: "sm", md: "default", lg: "lg" } as const)[
						size ?? "md"
					],
					className: "min-w-0",
				}),
				className,
			)}
			style={mergeStyle({ borderRadius, width }, style)}
		/>
	);
}
function Popup({
	className,
	style,
	borderRadius,
	width,
	...props
}: BaseSelect.Popup.Props & AppearanceProps) {
	return (
		<BaseSelect.Popup
			{...props}
			className={mergeClassName(
				`${selectPopupVariants()} outline-none`,
				className,
			)}
			style={mergeStyle({ borderRadius, width }, style)}
		/>
	);
}
function Item({
	className,
	style,
	borderRadius,
	width,
	...props
}: BaseSelect.Item.Props & AppearanceProps) {
	return (
		<BaseSelect.Item
			{...props}
			className={mergeClassName(itemStyles, className)}
			style={mergeStyle({ borderRadius, width }, style)}
		/>
	);
}
function List({
	className,
	style,
	borderRadius,
	width,
	...props
}: BaseSelect.List.Props & AppearanceProps) {
	return (
		// coss's scroll area, not the browser's scrollbar: a thin thumb inside the popup's padding.
		<ScrollArea
			className="h-auto"
			scrollbar="popup"
			scrollFade
			viewportClassName="max-h-[min(var(--available-height,24rem),24rem)]"
		>
			<BaseSelect.List
				{...props}
				className={mergeClassName("p-1 outline-none", className)}
				style={mergeStyle({ borderRadius, width }, style)}
			/>
		</ScrollArea>
	);
}
export const SelectPrimitive = { ...BaseSelect, Trigger, Popup, Item, List };
export interface SelectItemProps
	extends BaseSelect.Item.Props,
		AppearanceProps {
	/** What choosing this option does. Always two lines tall, so every option lines up. */
	description?: ReactNode;
}
export function SelectItem({
	children,
	description,
	...props
}: SelectItemProps) {
	return (
		<Item {...props}>
			{description ? (
				<div className="flex min-w-0 flex-1 flex-col gap-0.5 py-1 pe-6">
					<BaseSelect.ItemText>{children}</BaseSelect.ItemText>
					<span
						className={`${descriptionStyles} line-clamp-2 min-h-[2lh] text-pretty`}
					>
						{description}
					</span>
				</div>
			) : (
				<BaseSelect.ItemText>{children}</BaseSelect.ItemText>
			)}
			<BaseSelect.ItemIndicator
				className={description ? "absolute end-2" : "ml-auto"}
			>
				<IconCheck className="size-4" />
			</BaseSelect.ItemIndicator>
		</Item>
	);
}
export interface SelectProps<Value = string>
	extends Omit<BaseSelect.Root.Props<Value>, "children">,
		ControlProps {
	children?: ReactNode;
	label?: ReactNode;
	description?: ReactNode;
	errorMessage?: ReactNode;
	placeholder?: ReactNode;
	className?: BaseSelect.Trigger.Props["className"];
	style?: BaseSelect.Trigger.Props["style"];
	popoverClassName?: BaseSelect.Popup.Props["className"];
	"aria-label"?: string;
	/** An icon before the value, as Billete's toolbar selects (the period's calendar). */
	icon?: ReactNode;
}
export function Select<Value = string>({
	children,
	icon,
	label,
	description,
	errorMessage,
	placeholder,
	className,
	style,
	popoverClassName,
	size,
	variant,
	borderRadius,
	width,
	"aria-label": ariaLabel,
	...props
}: SelectProps<Value>) {
	const items = Children.toArray(children).flatMap((child) =>
		isValidElement<SelectItemProps>(child) && child.type === SelectItem
			? [{ value: child.props.value, label: child.props.children }]
			: [],
	);
	return (
		<Field.Root disabled={props.disabled} name={props.name} width={width}>
			{label ? <Field.Label>{label}</Field.Label> : null}
			{/**
			 * Not modal by default. A modal popup locks page scroll, and locking it toggles the
			 * document's scrollbar: on a platform with classic scrollbars the whole layout shifts by
			 * its width as the list opens and closes — and a select nested in a dialog does it twice,
			 * which reads as the page flashing. Nothing here needs the lock: this app scrolls inside
			 * its own panes, and the select still closes on an outside press.
			 */}
			<BaseSelect.Root modal={false} {...props} items={props.items ?? items}>
				<Trigger
					aria-label={ariaLabel}
					borderRadius={borderRadius}
					className={className}
					size={size}
					style={style}
					variant={variant}
				>
					{icon}
					<BaseSelect.Value
						className="flex-1 truncate text-start data-placeholder:text-fg-muted"
						placeholder={placeholder}
					/>
					<BaseSelect.Icon>
						<IconSelector className="-me-1 size-4.5 shrink-0 text-muted-foreground sm:size-4" />
					</BaseSelect.Icon>
				</Trigger>
				<BaseSelect.Portal>
					{/**
					 * Positioned `fixed`, not `absolute`.
					 *
					 * An absolutely positioned popup is part of the document's flow: for the frame
					 * between being portalled to the end of `body` and being placed, it can make the
					 * page taller, and the browser scrolls the item it just focused into view. The page
					 * lurches and snaps back a frame later, when the popup lands where it belongs.
					 * Fixed, it never contributes to the page's height, so there is nothing to scroll.
					 */}
					<BaseSelect.Positioner
						alignItemWithTrigger={false}
						className="z-50"
						positionMethod="fixed"
						sideOffset={6}
					>
						<Popup className={popoverClassName}>
							<List>{children}</List>
						</Popup>
					</BaseSelect.Positioner>
				</BaseSelect.Portal>
			</BaseSelect.Root>
			{description ? (
				<Field.Description>{description}</Field.Description>
			) : null}
			<Field.Error>{errorMessage}</Field.Error>
		</Field.Root>
	);
}

export interface SearchableSelectOption {
	value: string;
	label: string;
	disabled?: boolean;
}
export interface SearchableSelectProps
	extends Omit<ComboboxRootProps, "items">,
		ControlProps {
	items: readonly SearchableSelectOption[];
	/** Drawn before the value, as a list toolbar's selects draw theirs. */
	icon?: ReactNode;
	label?: ReactNode;
	description?: ReactNode;
	errorMessage?: ReactNode;
	searchPlaceholder?: string;
	placeholder?: string;
	clearLabel?: string;
	className?: string;
	"aria-label"?: string;
}
type ComboboxRootProps =
	import("@base-ui/react/combobox").Combobox.Root.Props<string>;
export function SearchableSelect({
	items,
	icon,
	label,
	description,
	errorMessage,
	searchPlaceholder,
	placeholder: givenPlaceholder,
	clearLabel,
	className,
	size,
	variant,
	borderRadius,
	width,
	"aria-label": ariaLabel,
	onOpenChange,
	onValueChange,
	...props
}: SearchableSelectProps) {
	const t = useT();
	const placeholder = givenPlaceholder ?? t("Select an option");
	const [query, setQuery] = useState("");
	const options = clearLabel
		? [{ value: "", label: clearLabel }, ...items]
		: items;
	const labels = new Map(options.map((item) => [item.value, item.label]));
	return (
		<Field.Root disabled={props.disabled} name={props.name} width={width}>
			{label ? <Field.Label>{label}</Field.Label> : null}
			<Combobox.Root
				{...props}
				inputValue={query}
				items={options.map((item) => item.value)}
				itemToStringLabel={(value) => labels.get(value) ?? value}
				onInputValueChange={setQuery}
				onOpenChange={(open, details) => {
					if (!open) {
						setQuery("");
					}
					onOpenChange?.(open, details);
				}}
				onValueChange={(value, details) =>
					onValueChange?.(clearLabel && value === "" ? null : value, details)
				}
			>
				<Combobox.Trigger
					aria-label={
						ariaLabel ?? (typeof label === "string" ? label : undefined)
					}
					borderRadius={borderRadius}
					className={mergeClassName(
						`${label || width !== undefined ? "w-full" : "w-fit"} justify-between font-normal`,
						className,
					)}
					size={size}
					variant={variant}
				>
					{icon}
					<span className="min-w-0 flex-1 truncate text-start">
						<Combobox.Value>
							{(value: string | null) =>
								value
									? (labels.get(value) ?? value)
									: (clearLabel ?? placeholder)
							}
						</Combobox.Value>
					</span>
					{/* The primitive select's chevron, so both kinds line up in a toolbar. */}
					<IconSelector aria-hidden className={selectTriggerIconClassName} />
				</Combobox.Trigger>
				<Combobox.Portal>
					<Combobox.Positioner className="z-50" sideOffset={6}>
						<Combobox.Popup
							aria-label={
								ariaLabel ?? (typeof label === "string" ? label : undefined)
							}
							className="max-w-[calc(100vw-2rem)] p-0"
						>
							<Combobox.SearchInput
								placeholder={searchPlaceholder ?? t("Search...")}
							/>
							<Combobox.Empty>{t("No results found.")}</Combobox.Empty>
							<Combobox.List className="p-1">
								{(value: string) => (
									<Combobox.Item
										disabled={
											items.find((item) => item.value === value)?.disabled
										}
										key={value}
										value={value}
									>
										{labels.get(value)}
										<Combobox.ItemIndicator />
									</Combobox.Item>
								)}
							</Combobox.List>
						</Combobox.Popup>
					</Combobox.Positioner>
				</Combobox.Portal>
			</Combobox.Root>
			{description ? (
				<Field.Description>{description}</Field.Description>
			) : null}
			<Field.Error>{errorMessage}</Field.Error>
		</Field.Root>
	);
}
