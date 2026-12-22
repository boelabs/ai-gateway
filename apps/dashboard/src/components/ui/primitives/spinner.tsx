import { SpinnerGapIcon as Loader2Icon } from "@phosphor-icons/react/dist/ssr";
import { cn } from "#/shared/lib/classes";
import type React from "react";
import { useT } from "#i18n";

export function Spinner({
	className,
	...props
}: React.ComponentProps<typeof Loader2Icon>): React.ReactElement {
	const t = useT();
	return (
		<Loader2Icon
			aria-label={t("Loading")}
			className={cn("animate-spin", className)}
			role="status"
			{...props}
		/>
	);
}
