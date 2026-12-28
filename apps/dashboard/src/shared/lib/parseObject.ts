import { english, type Translate } from "#/shared/i18n/translate.ts";
import { z } from "zod/v4";

const objectSchema = z.record(z.string(), z.unknown());

/** A JSON object typed by hand; blank text is `undefined`. */
export function parseObject(
	text: string,
	label: string,
	t: Translate = english,
): Record<string, unknown> | undefined {
	if (!text.trim()) {
		return undefined;
	}
	let value: unknown;
	try {
		value = JSON.parse(text);
	} catch (cause) {
		throw new Error(t("{label} is not valid JSON.", { label }), { cause });
	}
	const result = objectSchema.safeParse(value);
	if (!result.success) {
		throw new Error(t("{label} must be a JSON object.", { label }));
	}
	return result.data;
}
