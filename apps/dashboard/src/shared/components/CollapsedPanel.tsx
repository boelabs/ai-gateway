"use client";

import { FrameDescription, FrameTitle, Frame } from "#/components/ui/frame";
import { CaretDownIcon } from "@phosphor-icons/react/dist/ssr";
import type { ReactNode } from "react";

import {
	CollapsibleTrigger,
	CollapsiblePanel,
	Collapsible,
} from "#/components/ui/primitives/collapsible";

/**
 * A `Panel` that starts closed: what a form can do without, one click away. Its fields stay mounted,
 * so they are submitted and validated either way; the form opens it when one of them is wrong.
 * `children` are `FramePanel`s, one per group.
 */
export function CollapsedPanel({
	title,
	description,
	badge,
	open,
	onOpenChange,
	children,
}: {
	title: ReactNode;
	description: ReactNode;
	/** What is set inside, so closing it hides nothing. */
	badge?: ReactNode;
	open: boolean;
	onOpenChange: (open: boolean) => void;
	children: ReactNode;
}) {
	return (
		<Collapsible onOpenChange={onOpenChange} open={open}>
			<Frame className="min-w-0">
				<CollapsibleTrigger
					className="flex w-full cursor-pointer items-center justify-between gap-4 rounded-xl px-5 py-3 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
					type="button"
				>
					<span className="flex min-w-0 flex-col">
						<FrameTitle className="flex items-center gap-2">
							{title}
							{badge}
						</FrameTitle>
						<FrameDescription>{description}</FrameDescription>
					</span>
					<CaretDownIcon
						aria-hidden
						className="size-4 shrink-0 text-muted-foreground transition-transform in-data-panel-open:rotate-180 motion-reduce:transition-none"
					/>
				</CollapsibleTrigger>
				<CollapsiblePanel keepMounted>
					<div className="flex flex-col gap-1">{children}</div>
				</CollapsiblePanel>
			</Frame>
		</Collapsible>
	);
}
