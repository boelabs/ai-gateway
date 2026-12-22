"use client";

import { catchError, type ErrorInfo } from "next/error";
import { EmptyState } from "#/components/ui/page";
import { Button } from "#/components/ui/button";
import { useT } from "#i18n";

/**
 * What a page shows when the gateway call behind it throws.
 *
 * Without one, a single failing admin call takes the whole shell down and the operator loses the
 * navigation they would use to go somewhere that still works.
 *
 * `catchError` rather than a plain React error boundary for two reasons: it leaves `redirect()` and
 * `notFound()` alone — an expired session still redirects to the login screen instead of being
 * rendered as a failure — and its `retry()` re-runs the Server Components inside the boundary, so
 * "Retry" actually re-asks the gateway rather than just resetting client state.
 *
 *     <RouteBoundary title="Keys could not be loaded">
 *       <Suspense fallback={…}><Keys /></Suspense>
 *     </RouteBoundary>
 */
interface FallbackProps {
	title: string;
	/** Where "Start over" goes, for pages whose own filters can produce the failure. */
	resetHref?: string | undefined;
}

function RouteError({
	title,
	resetHref,
	error,
	retry,
}: FallbackProps & Pick<ErrorInfo, "error" | "retry">) {
	const t = useT();
	return (
		<>
			<EmptyState
				description={
					(error instanceof Error && error.message) || t("Please try again.")
				}
				title={title}
			/>
			<div className="flex justify-center gap-3 pt-4">
				<Button onClick={() => retry()} variant="secondary">
					{t("Retry")}
				</Button>
				{resetHref ? (
					<Button nativeButton={false} render={<a href={resetHref} />}>
						{t("Reset filters")}
					</Button>
				) : null}
			</div>
		</>
	);
}

export const RouteBoundary = catchError(
	({ title, resetHref }: FallbackProps, { error, retry }: ErrorInfo) => (
		<RouteError
			error={error}
			resetHref={resetHref}
			retry={retry}
			title={title}
		/>
	),
);
