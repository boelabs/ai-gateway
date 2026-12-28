"use client";

import type { Translate } from "#/shared/i18n/translate.ts";
import { parseObject } from "#/shared/lib/parseObject.ts";
import { Textarea } from "#/components/ui/textarea";
import { useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import { useT } from "#i18n";

/** An optional JSON object, checked in its own field: a mistake is said under it on submit. */
export function JsonField({
	label,
	name,
	defaultValue = "",
	description,
	placeholder,
	onValueChange,
}: {
	label: string;
	name: string;
	defaultValue?: string | undefined;
	description?: ReactNode;
	placeholder?: string;
	onValueChange?: (value: string) => void;
}) {
	const t = useT();
	const field = useRef<HTMLInputElement>(null);
	const [text, setText] = useState(defaultValue);
	const mistake = problemWith(text, label, t);
	useEffect(() => {
		field.current?.setCustomValidity(mistake ?? "");
	}, [mistake]);
	return (
		<Textarea
			className="resize-y font-mono text-xs"
			description={description}
			errorMessage={mistake}
			label={label}
			name={name}
			onValueChange={(next) => {
				setText(next);
				onValueChange?.(next);
			}}
			placeholder={placeholder}
			ref={field}
			rows={3}
			spellCheck={false}
			value={text}
		/>
	);
}

function problemWith(
	text: string,
	label: string,
	t: Translate,
): string | undefined {
	try {
		parseObject(text, label, t);
		return undefined;
	} catch (cause) {
		return cause instanceof Error ? cause.message : String(cause);
	}
}
