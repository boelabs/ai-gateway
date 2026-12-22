const BULLET = "•";

/** What a field shows for a secret it holds but was never given: bullets, then its last characters. */
export function maskedSecret(hint: string | undefined): string {
	return `${BULLET.repeat(12)}${hint ?? ""}`;
}

/**
 * The secret being typed, from the first edit of a mask: the mask is not a value, so touching it
 * drops all of it and keeps only what the edit put in. A deletion leaves nothing.
 */
export function replacementFor(mask: string, edited: string): string {
	// Nothing of the mask is left: the whole field was typed or pasted over.
	if (!edited.includes(BULLET)) {
		return edited;
	}
	let start = 0;
	while (start < edited.length && edited[start] === mask[start]) {
		start += 1;
	}
	let end = 0;
	while (
		end < Math.min(edited.length, mask.length) - start &&
		edited.at(-1 - end) === mask.at(-1 - end)
	) {
		end += 1;
	}
	return edited.slice(start, edited.length - end);
}
