import type { DeploymentDetail } from "./common.ts";
import type { Pricing } from "./pricing";

/** What a deployment works without: everything its form keeps under *Advanced options*. */
export interface AdvancedDraft {
	enabled: boolean;
	label: string;
	failureDomain: string;
	/** Zero is "no limit" in the form and `null` at the gateway. */
	rpmLimit: number;
	tpmLimit: number;
	pricing: Pricing | undefined;
	/** JSON, as typed. */
	metadata: string;
}

export function advancedDraft(existing?: DeploymentDetail): AdvancedDraft {
	const metadata = existing?.metadata ?? {};
	return {
		enabled: existing?.enabled ?? true,
		label: existing?.label ?? "",
		failureDomain: existing?.failureDomain ?? "",
		rpmLimit: existing?.rpmLimit ?? 0,
		tpmLimit: existing?.tpmLimit ?? 0,
		pricing: existing?.pricing ?? undefined,
		metadata:
			Object.keys(metadata).length > 0 ? JSON.stringify(metadata, null, 2) : "",
	};
}

/** How many of them differ from an empty form, to say so while the section is closed. */
export function advancedCount(draft: AdvancedDraft): number {
	return [
		!draft.enabled,
		draft.label.trim() !== "",
		draft.failureDomain.trim() !== "",
		draft.rpmLimit > 0,
		draft.tpmLimit > 0,
		draft.pricing !== undefined,
		draft.metadata.trim() !== "",
	].filter(Boolean).length;
}

function textOrNull(value: string): string | null {
	return value.trim() || null;
}

function limitOrNull(value: number): number | null {
	return value > 0 ? Math.floor(value) : null;
}

/** The draft's plain fields as the gateway takes them; pricing and metadata are parsed apart. */
export function advancedFields(draft: AdvancedDraft) {
	return {
		label: textOrNull(draft.label),
		failureDomain: textOrNull(draft.failureDomain),
		enabled: draft.enabled,
		tpmLimit: limitOrNull(draft.tpmLimit),
		rpmLimit: limitOrNull(draft.rpmLimit),
	};
}
