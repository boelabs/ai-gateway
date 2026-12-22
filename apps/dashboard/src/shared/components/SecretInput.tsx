"use client";

import { maskedSecret, replacementFor } from "#/shared/lib/secretMask.ts";
import { Input, type InputProps } from "#/components/ui/input";
import { useState, useSyncExternalStore } from "react";

const never = () => () => {
	// Support does not change while the page is open.
};
const canMask = () => CSS.supports("-webkit-text-security", "disc");
const assumeMask = () => true;

/**
 * A provider's secret: masked, and never filled in by the browser. Password managers treat any
 * `type="password"` input as a sign-in, whatever its `autocomplete` says, and pour the operator's
 * own login into it, so this is a text input masked with CSS. A browser that cannot mask it gets a
 * password input, which never shows the value.
 *
 * With `stored`, the field starts filled with a mask of the secret already held. That mask is never
 * submitted: the field has no name until it is edited, and the first edit replaces all of it.
 */
export function SecretInput({
	stored,
	onEdit,
	name,
	...props
}: Omit<InputProps, "type" | "autoComplete" | "className" | "value"> & {
	stored?: { hint: string | undefined } | undefined;
	/** A new secret is being typed over the stored one. */
	onEdit?: () => void;
}) {
	const masked = useSyncExternalStore(never, canMask, assumeMask);
	/** `null` while the stored secret is untouched. */
	const [typed, setTyped] = useState<string | null>(null);
	const mask = stored ? maskedSecret(stored.hint) : null;
	// The mask is shown as it is: its bullets are the masking, and its last characters identify it.
	const untouched = mask !== null && typed === null;
	const hidden = !untouched && masked;

	return (
		<Input
			{...props}
			autoCapitalize="off"
			autoComplete={masked ? "off" : "new-password"}
			autoCorrect="off"
			{...(hidden ? { className: "[-webkit-text-security:disc]" } : {})}
			data-1p-ignore
			data-bwignore
			data-form-type="other"
			data-lpignore="true"
			name={untouched ? undefined : name}
			spellCheck={false}
			type={masked || untouched ? "text" : "password"}
			{...(mask === null
				? {}
				: {
						value: typed ?? mask,
						onValueChange: (value: string) => {
							const next = untouched ? replacementFor(mask, value) : value;
							setTyped(next);
							if (next) {
								onEdit?.();
							}
						},
						onFocus: (event: React.FocusEvent<HTMLInputElement>) => {
							if (untouched) {
								event.currentTarget.select();
							}
						},
						// Left empty, it goes back to showing what is kept.
						onBlur: () => {
							if (typed === "") {
								setTyped(null);
							}
						},
					})}
		/>
	);
}
