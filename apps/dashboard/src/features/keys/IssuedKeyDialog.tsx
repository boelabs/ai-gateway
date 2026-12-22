"use client";

import { CopyIcon as IconCopy } from "@phosphor-icons/react/dist/ssr";
import { ScrollArea } from "#/components/ui/primitives/scroll-area";
import { type CreatedVirtualKey, secretState } from "./common.ts";
import type { Translate } from "#/shared/i18n/translate.ts";
import { Button } from "#/components/ui/button";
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

/**
 * Whether this is the last chance to copy decides how blunt the dialog is: a private key is never
 * shown again, and neither, for now, is any key on a gateway that seals copying.
 */
function describe(
	issued: CreatedVirtualKey,
	rotated: boolean,
	t: Translate,
): string {
	const sentences = rotated
		? [t("The previous secret has stopped working.")]
		: [];
	switch (secretState(issued)) {
		case "copyable":
			sentences.push(t("You can copy it again later with Copy key."));
			break;
		case "private":
			sentences.push(
				t(
					"It is a private key: it is not stored and will never be shown again. If you lose it, regenerate it.",
				),
			);
			break;
		case "sealed":
			sentences.push(
				t(
					"Copying keys is turned off on this gateway, so it cannot be copied again until that changes.",
				),
			);
			break;
		default:
			break;
	}
	return sentences.join(" ");
}

function title(
	issued: CreatedVirtualKey | null,
	rotated: boolean,
	t: Translate,
): string {
	if (issued !== null && secretState(issued) !== "copyable") {
		return t("Copy this key now");
	}
	return rotated ? t("Key regenerated") : t("Key created");
}

export function IssuedKeyDialog({
	issued,
	rotated = false,
	onClose,
}: {
	issued: CreatedVirtualKey | null;
	/** The key existed already and this is its new secret. */
	rotated?: boolean;
	onClose: () => void;
}) {
	const t = useT();
	const [copied, setCopied] = useState(false);

	return (
		<Modal isOpen={issued !== null} onOpenChange={(open) => !open && onClose()}>
			<Dialog
				aria-label={rotated ? t("Key regenerated") : t("New key created")}
				layout="sectioned"
			>
				<DialogHeader>
					<DialogTitle>{title(issued, rotated, t)}</DialogTitle>
					<DialogDescription>
						{issued ? describe(issued, rotated, t) : null}
					</DialogDescription>
				</DialogHeader>
				<DialogBody>
					<ScrollArea
						className="h-auto rounded-xl border border-border/50 bg-surface-2"
						scrollbarGutter
						scrollFade
					>
						<pre className="px-3 py-2.5 font-mono text-xs text-fg">
							{issued?.key}
						</pre>
					</ScrollArea>
				</DialogBody>
				<DialogFooter>
					<Button
						onClick={async () => {
							if (issued) {
								await navigator.clipboard.writeText(issued.key);
							}
							setCopied(true);
						}}
						variant="secondary"
					>
						<IconCopy aria-hidden className="size-4" />
						{copied ? t("Copied") : t("Copy")}
					</Button>
					<Button
						onClick={() => {
							setCopied(false);
							onClose();
						}}
					>
						{t("Done")}
					</Button>
				</DialogFooter>
			</Dialog>
		</Modal>
	);
}
