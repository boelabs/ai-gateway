"use client";

import { Select, SelectItem } from "#/components/ui/select";
import { LOCALE_NAMES, LOCALES } from "./locales.ts";
import { useLocaleChoice } from "./localeChoice.ts";
import { useT } from "./client.tsx";

export function LocaleSelect() {
	const t = useT();
	const { choice, choose } = useLocaleChoice();
	return (
		<Select<string>
			aria-label={t("Language")}
			onValueChange={(value) => {
				if (value !== null) {
					choose(value);
				}
			}}
			size="sm"
			value={choice}
			width="full"
		>
			<SelectItem value="auto">{t("Automatic")}</SelectItem>
			{LOCALES.map((locale) => (
				<SelectItem key={locale} value={locale}>
					{LOCALE_NAMES[locale]}
				</SelectItem>
			))}
		</Select>
	);
}
