"use client";

import { useEffect } from "react";

import {
	DEFAULT_LOCALE,
	LOCALE_COOKIE,
	resolveLocale,
	LOCALE_TAGS,
	type Locale,
} from "#/shared/i18n/locales.ts";

/** Kept here, not in the catalogs: this screen must not depend on anything that could have failed. */
const COPY: Record<
	Locale,
	{ title: string; body: string; retry: string; reference: string }
> = {
	en: {
		title: "AI Gateway could not be displayed",
		body: "Reload the page. If it keeps happening, the dashboard process is failing to render — its logs will say why.",
		retry: "Try again",
		reference: "Reference",
	},
	es: {
		title: "No se pudo mostrar AI Gateway",
		body: "Recarga la página. Si sigue ocurriendo, el proceso del panel no logra renderizar; sus registros dirán por qué.",
		retry: "Reintentar",
		reference: "Referencia",
	},
	pt: {
		title: "Não foi possível exibir o AI Gateway",
		body: "Recarregue a página. Se continuar acontecendo, o processo do painel não está conseguindo renderizar; os logs dirão o motivo.",
		retry: "Tentar novamente",
		reference: "Referência",
	},
	zh: {
		title: "无法显示 AI Gateway",
		body: "请刷新页面。如果问题持续出现，说明控制台进程渲染失败，原因见其日志。",
		retry: "重试",
		reference: "参考编号",
	},
};

/** No server is left to ask, so this reads what the browser knows. */
function browserLocale(): Locale {
	if (typeof document === "undefined") {
		return DEFAULT_LOCALE;
	}
	const chosen = document.cookie
		.split("; ")
		.find((cookie) => cookie.startsWith(`${LOCALE_COOKIE}=`))
		?.split("=")[1];
	return resolveLocale(chosen, navigator.languages.join(","));
}

/**
 * The root layout failed, so React has no document to render into and this one has to supply its own
 * `<html>`. Nothing from `globals.css` is guaranteed to be there either — the failure may be the
 * stylesheet — so the few styles this needs are inline.
 *
 * Reaching this means something broke above every feature. It is deliberately plain.
 */
export default function GlobalError({
	error,
	reset,
}: {
	error: Error & { digest?: string };
	reset: () => void;
}) {
	useEffect(() => {
		console.error("The dashboard failed to render", error);
	}, [error]);

	const locale = browserLocale();
	const copy = COPY[locale];

	return (
		<html lang={LOCALE_TAGS[locale]}>
			<body
				style={{
					display: "flex",
					minHeight: "100dvh",
					flexDirection: "column",
					alignItems: "center",
					justifyContent: "center",
					gap: "1rem",
					fontFamily: "system-ui, sans-serif",
					textAlign: "center",
				}}
			>
				<h1 style={{ fontSize: "1.25rem", fontWeight: 600 }}>{copy.title}</h1>
				<p style={{ maxWidth: "32rem", opacity: 0.7 }}>{copy.body}</p>
				<button onClick={reset} type="button">
					{copy.retry}
				</button>
				{error.digest ? (
					<p style={{ fontSize: "0.75rem", opacity: 0.6 }}>
						{copy.reference} {error.digest}
					</p>
				) : null}
			</body>
		</html>
	);
}
