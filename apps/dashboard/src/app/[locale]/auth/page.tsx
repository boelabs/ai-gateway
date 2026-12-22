import { Card, CardHeader, CardContent } from "#/components/ui/card";
import { currentSessionIfReachable } from "#/features/auth/api.ts";
import { AiGatewayLogo } from "#/shared/components/AiGatewayLogo";
import { LocaleSelect } from "#/shared/i18n/LocaleSelect.tsx";
import { ThemeSelect } from "#/shared/theme/ThemeSelect.tsx";
import { SignInForm } from "#/features/auth/SignInForm.tsx";
import { safeNextPath } from "#/features/auth/common.ts";
import { redirect } from "next/navigation";
import { getT } from "#i18n";

/**
 * Nobody navigates *to* the login screen from inside the app — they arrive here cold, or get
 * redirected by `src/proxy.ts` after their session expired. There is no click to feel instant, and a
 * loading shell for a form with two inputs would only add a flash, so this segment blocks on its
 * search params rather than streaming.
 */
export const instant = false;

export default async function SignInPage(props: PageProps<"/[locale]/auth">) {
	const t = await getT();
	// Whether a session is live is the gateway's answer, not the cookie's. `src/proxy.ts` cannot ask
	// — it runs in front of every request — so the one place that sends an already-signed-in operator
	// away from the login screen is here, after a real check. Doing it on cookie presence instead
	// would lock out anyone whose session expired.
	if (await currentSessionIfReachable()) {
		redirect("/");
	}

	const { next } = await props.searchParams;
	// Only same-origin paths; anything else would turn the login form into an open redirect.
	const target = safeNextPath(next);

	return (
		<main className="relative grid min-h-dvh place-items-center bg-muted/30 p-6">
			<div className="absolute top-4 right-4 flex gap-2">
				<div className="w-36">
					<LocaleSelect />
				</div>
				<div className="w-28">
					<ThemeSelect />
				</div>
			</div>
			<div className="flex w-full max-w-sm flex-col gap-6">
				<div className="flex justify-center">
					<AiGatewayLogo size={28} />
				</div>
				<Card>
					<CardHeader>
						<h1 className="text-xl font-semibold">{t("Sign in")}</h1>
						<p className="text-sm text-muted-foreground">
							{t("Sign in to the operator dashboard.")}
						</p>
					</CardHeader>
					<CardContent>
						<SignInForm next={target} />
					</CardContent>
				</Card>
			</div>
		</main>
	);
}
