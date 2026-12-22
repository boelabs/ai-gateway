import { ButtonSkeleton, TableSkeleton } from "#/shared/components/Skeleton";
import { Panel } from "#/shared/components/Panel.tsx";
import { msg } from "#/shared/i18n/translate.ts";
import { useT } from "#i18n";

const panels = [
	{
		title: msg("Instances"),
		description: msg(
			"One definition running with one configuration. Status is read from the replica answering this page — a breaker trip disables an instance there, not in the database, so another replica may still be running it.",
		),
		headers: [
			msg("Instance"),
			msg("Definition"),
			msg("In this replica"),
			msg("Priority"),
			"",
		],
	},
	{
		title: msg("Code"),
		description: msg(
			"Uploaded modules, versioned. Uploading the same key adds a version and activates it; older versions stay and can be activated again.",
		),
		headers: [
			msg("Key"),
			msg("Active version"),
			msg("Size"),
			msg("Uploaded by"),
			"",
		],
	},
];

/** The two panels `ExtensionsView` renders, their copy in place and their tables still loading. */
export function ExtensionsSkeleton() {
	const t = useT();
	return (
		<div
			aria-busy="true"
			aria-label={t("Loading extensions")}
			className="flex flex-col gap-6"
			role="status"
		>
			{panels.map(({ title, description, headers }) => (
				<Panel
					action={
						title === "Instances" ? <ButtonSkeleton label={12} /> : undefined
					}
					description={
						<span className="block max-w-2xl">{t(description)}</span>
					}
					key={title}
					title={<h2>{t(title)}</h2>}
				>
					<TableSkeleton headers={headers} pagination plain rows={3} />
				</Panel>
			))}
		</div>
	);
}
