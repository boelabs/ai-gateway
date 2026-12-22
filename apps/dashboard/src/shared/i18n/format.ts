/** `Intl` formatters by locale tag, built once each: constructing one costs more than using it. */

const numbers = new Map<string, Intl.NumberFormat>();
const dates = new Map<string, Intl.DateTimeFormat>();

function cached<T>(cache: Map<string, T>, key: string, create: () => T): T {
	let value = cache.get(key);
	if (!value) {
		value = create();
		cache.set(key, value);
	}
	return value;
}

export function numberFormat(
	tag: string,
	options: Intl.NumberFormatOptions = {},
): Intl.NumberFormat {
	return cached(
		numbers,
		`${tag}${JSON.stringify(options)}`,
		() => new Intl.NumberFormat(tag, options),
	);
}

export function dateFormat(
	tag: string,
	options: Intl.DateTimeFormatOptions = {},
): Intl.DateTimeFormat {
	return cached(
		dates,
		`${tag}${JSON.stringify(options)}`,
		() => new Intl.DateTimeFormat(tag, options),
	);
}
