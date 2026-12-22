import { english, type Translate } from "#/shared/i18n/translate.ts";
import type { PublicEndpoint } from "./api";
import type { FileUIPart } from "ai";

const IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp", "image/gif"];

export function attachmentTypes(
	modalities: string[],
	endpoint: PublicEndpoint,
): string[] {
	return [
		...(modalities.includes("image") ? IMAGE_TYPES : []),
		...(modalities.includes("pdf") || modalities.includes("file")
			? ["application/pdf"]
			: []),
		...(modalities.includes("file") ? ["text/plain"] : []),
		...(endpoint === "chat.completions" && modalities.includes("audio")
			? ["audio/wav", "audio/mpeg"]
			: []),
		...(endpoint === "chat.completions" && modalities.includes("video")
			? ["video/mp4", "video/webm"]
			: []),
	];
}

export function validateAttachments(
	files: File[],
	accepted: string[],
	t: Translate = english,
): void {
	for (const file of files) {
		if (!accepted.includes(file.type)) {
			throw new Error(
				t(
					"{name}: this file type is not supported by the selected model and endpoint.",
					{ name: file.name },
				),
			);
		}
		if (!file.size) {
			throw new Error(t("{name}: the file is empty.", { name: file.name }));
		}
	}
}

export async function readAttachments(
	files: File[],
	accepted: string[],
	t: Translate = english,
): Promise<FileUIPart[]> {
	validateAttachments(files, accepted, t);
	return Promise.all(
		files.map(
			(file) =>
				new Promise<FileUIPart>((resolve, reject) => {
					const reader = new FileReader();
					reader.onerror = () =>
						reject(
							reader.error ??
								new Error(t("Could not read {name}.", { name: file.name })),
						);
					reader.onabort = () =>
						reject(
							new Error(
								t("Reading {name} was cancelled.", { name: file.name }),
							),
						);
					reader.onload = () => {
						if (typeof reader.result !== "string") {
							reject(
								new Error(t("Could not read {name}.", { name: file.name })),
							);
							return;
						}
						resolve({
							type: "file",
							filename: file.name,
							mediaType: file.type,
							url: reader.result,
						});
					};
					reader.readAsDataURL(file);
				}),
		),
	);
}
