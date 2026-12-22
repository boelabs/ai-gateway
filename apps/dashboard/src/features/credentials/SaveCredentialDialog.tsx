"use client";

import { useIdempotencyKey } from "#/shared/lib/useIdempotencyKey.ts";
import { useMutation } from "#/shared/lib/mutation.ts";
import { createCredentialAction } from "./actions.ts";
import { Button } from "#/components/ui/button";
import { Input } from "#/components/ui/input";
import { Form } from "#/components/ui/form";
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
 * Saves the credentials a deployment already holds under a name, so the next model can be filled
 * from them. The gateway copies them itself: nobody has to find or retype the key.
 */
export function SaveCredentialDialog({
	deploymentId,
	provider,
	isOpen,
	onClose,
}: {
	deploymentId: string;
	/** The provider's name, for the copy only: the gateway copies the credentials itself. */
	provider: string;
	isOpen: boolean;
	onClose: () => void;
}) {
	const t = useT();
	const { pending, run } = useMutation();
	const creation = useIdempotencyKey();

	async function submit(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		const name = String(
			new FormData(event.currentTarget).get("name") ?? "",
		).trim();
		const result = await run(
			() =>
				createCredentialAction(
					{ name, fromDeploymentId: deploymentId },
					creation.key(),
				),
			{
				success: t("Saved as {name}", { name }),
				failure: t("The credentials could not be saved."),
			},
		);
		if (result.ok) {
			creation.rotate();
			onClose();
		}
	}

	return (
		<Modal
			isOpen={isOpen}
			onOpenChange={(open) => {
				if (!open) {
					onClose();
				}
			}}
		>
			<Dialog aria-label={t("Save credentials")} layout="sectioned">
				<DialogHeader>
					<DialogTitle>{t("Save credentials")}</DialogTitle>
					<DialogDescription>
						{t(
							"Reuse this deployment's {provider} credentials when creating other models.",
							{
								provider,
							},
						)}
					</DialogDescription>
				</DialogHeader>
				<Form className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
					<DialogBody>
						<Input
							autoComplete="off"
							autoFocus
							label={t("Name")}
							maxLength={120}
							name="name"
							placeholder={t("{provider} production", { provider })}
							required
						/>
					</DialogBody>
					<DialogFooter>
						<Button onClick={onClose} type="button" variant="secondary">
							{t("Cancel")}
						</Button>
						<Button disabled={pending} type="submit">
							{pending ? t("Saving…") : t("Save credentials")}
						</Button>
					</DialogFooter>
				</Form>
			</Dialog>
		</Modal>
	);
}
