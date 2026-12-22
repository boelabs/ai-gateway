"use client";

import { ErrorNote } from "#/components/ui/page";
import { Button } from "#/components/ui/button";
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

/**
 * An owner setting someone else's password is always issuing a temporary one — they are handing it
 * over in person or in a message, so it has to stop working as a credential the moment it is used.
 * That is why `mustChangePassword` is not offered as a choice here.
 */
export function PasswordDialog({
	username,
	isOpen,
	pending,
	onClose,
	onSubmit,
}: {
	username: string;
	isOpen: boolean;
	pending: boolean;
	onClose: () => void;
	onSubmit: (password: string) => Promise<boolean>;
}) {
	const t = useT();
	const [password, setPassword] = useState("");
	const [error, setError] = useState<string | null>(null);

	async function submit(event: React.FormEvent<HTMLFormElement>) {
		event.preventDefault();
		if (password.length < 12) {
			setError(t("At least 12 characters."));
			return;
		}
		setError(null);
		if (await onSubmit(password)) {
			setPassword("");
			onClose();
		}
	}

	return (
		<Modal isOpen={isOpen} onOpenChange={(open) => !open && onClose()}>
			<Dialog
				aria-label={t("Reset password for {username}", { username })}
				layout="sectioned"
			>
				<DialogHeader>
					<DialogTitle>
						{t("Reset password for {username}", { username })}
					</DialogTitle>
					<DialogDescription>
						{t(
							"They must change it the next time they sign in, and every session they have open is revoked.",
						)}
					</DialogDescription>
				</DialogHeader>
				<Form className="flex min-h-0 flex-1 flex-col" onSubmit={submit}>
					<DialogBody>
						<Input
							autoFocus
							description={t("At least 12 characters.")}
							label={t("Temporary password")}
							onValueChange={setPassword}
							required
							type="password"
							value={password}
						/>
						{error ? <ErrorNote>{error}</ErrorNote> : null}
					</DialogBody>
					<DialogFooter>
						<Button onClick={onClose} type="button" variant="secondary">
							{t("Cancel")}
						</Button>
						<Button disabled={pending} type="submit">
							{pending ? t("Saving…") : t("Set password")}
						</Button>
					</DialogFooter>
				</Form>
			</Dialog>
		</Modal>
	);
}
