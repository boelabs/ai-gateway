import type { es } from "./messages/es.ts";

/** The English source text is the key, so a component reads as the screen it draws. */
export type Message = keyof typeof es;

export type Catalog = Readonly<Record<Message, string>>;

export type Values = Readonly<Record<string, string | number>>;

/** A message of this dashboard, with `{name}` placeholders filled from `values`. */
export type Translate = (message: Message, values?: Values) => string;

/** `catalog` is absent for English. A text with no entry is shown as written. */
export function translator(catalog: Partial<Catalog> | undefined): Translate {
	return (message, values) => {
		const text = catalog?.[message] ?? message;
		if (!values) {
			return text;
		}
		return text.replace(/\{(\w+)\}/gu, (placeholder, name: string) =>
			Object.hasOwn(values, name) ? String(values[name]) : placeholder,
		);
	};
}

/**
 * Marks a message written outside a component, such as a column header in a constant, so it is
 * type-checked against the catalogs. It is translated where it is drawn.
 */
export function msg<const M extends Message>(message: M): M {
	return message;
}

/** For pure helpers whose caller did not pass a translator. */
export const english: Translate = translator(undefined);
