import { LogDetailSkeleton } from "#/features/observability/LogDetailSkeleton.tsx";
import { RouteBoundary } from "#/shared/components/RouteBoundary.tsx";
import { LogDetail } from "#/features/observability/LogDetail.tsx";
import { isOperationId } from "#/features/observability/trace.ts";
import { operationDetail } from "#/features/observability/api.ts";
import { adapterLabels } from "#/features/deployments/api.ts";
import { ApiError } from "#/shared/api/errors.ts";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { useT } from "#i18n";

type Params = PageProps<"/[locale]/logs/[id]">["params"];

/**
 * One operation, on a page of its own: what the caller received, every upstream attempt, and the
 * retained payload.
 *
 * The operation is read here, on the server. The payload loads right after, from the client, for a
 * role allowed to read it; the gateway records each read in its payload access audit.
 */
export default function LogPage(props: PageProps<"/[locale]/logs/[id]">) {
	const t = useT();
	return (
		<RouteBoundary title={t("The operation could not be loaded")}>
			<Suspense fallback={<LogDetailSkeleton />}>
				<Operation params={props.params} />
			</Suspense>
		</RouteBoundary>
	);
}

async function Operation({ params }: { params: Params }) {
	const { id } = await params;
	if (!isOperationId(id)) {
		notFound();
	}
	const [detail, labels] = await Promise.all([load(id), adapterLabels()]);
	return <LogDetail adapterLabels={labels} detail={detail} />;
}

async function load(id: string) {
	try {
		return await operationDetail(id);
	} catch (cause) {
		// Retention sweeps operations away, so an old link reaching nothing is expected, not a failure.
		if (cause instanceof ApiError && cause.status === 404) {
			notFound();
		}
		throw cause;
	}
}
