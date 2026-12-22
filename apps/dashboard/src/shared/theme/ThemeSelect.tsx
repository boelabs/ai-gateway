"use client";

import { MoonIcon, SunIcon, CheckIcon } from "@phosphor-icons/react/dist/ssr";
import { Select, SelectItem } from "#/components/ui/select";
import { msg } from "#/shared/i18n/translate.ts";
import { Button } from "#/components/ui/button";
import type { ThemePreference } from "./theme";
import { useTheme } from "./ThemeProvider";
import { useT } from "#i18n";

import {
	MenuRadioItemIndicator,
	MenuPositioner,
	MenuRadioGroup,
	MenuRadioItem,
	MenuTrigger,
	MenuPortal,
	MenuPopup,
	MenuRoot,
} from "#/components/ui/menu";

const THEME_NAMES = {
	system: msg("System"),
	light: msg("Light"),
	dark: msg("Dark"),
} as const;

export function ThemeSelect({ compact = false }: { compact?: boolean }) {
	const t = useT();
	const { preference, setPreference } = useTheme();
	if (compact) {
		return (
			<MenuRoot>
				<MenuTrigger
					render={
						<Button aria-label={t("Color theme")} mode="icon" variant="ghost" />
					}
				>
					<SunIcon aria-hidden className="hidden dark:inline" />
					<MoonIcon aria-hidden className="dark:hidden" />
				</MenuTrigger>
				<MenuPortal>
					<MenuPositioner align="end" sideOffset={4}>
						<MenuPopup>
							<MenuRadioGroup
								onValueChange={(value) => {
									if (
										value === "system" ||
										value === "light" ||
										value === "dark"
									) {
										setPreference(value);
									}
								}}
								value={preference}
							>
								{(["system", "light", "dark"] as const).map((value) => (
									<MenuRadioItem key={value} value={value}>
										{t(THEME_NAMES[value])}
										<MenuRadioItemIndicator>
											<CheckIcon aria-hidden className="size-4" />
										</MenuRadioItemIndicator>
									</MenuRadioItem>
								))}
							</MenuRadioGroup>
						</MenuPopup>
					</MenuPositioner>
				</MenuPortal>
			</MenuRoot>
		);
	}
	return (
		<Select<ThemePreference>
			aria-label={t("Color theme")}
			onValueChange={(value) => {
				if (value !== null) {
					setPreference(value);
				}
			}}
			size="sm"
			value={preference}
			width="full"
		>
			<SelectItem value="system">{t("System")}</SelectItem>
			<SelectItem value="light">{t("Light")}</SelectItem>
			<SelectItem value="dark">{t("Dark")}</SelectItem>
		</Select>
	);
}
