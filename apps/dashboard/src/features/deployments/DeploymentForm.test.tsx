import {
	LayoutRouterContext,
	AppRouterContext,
} from "next/dist/shared/lib/app-router-context.shared-runtime";

import { afterAll, beforeAll, beforeEach, expect, mock, test } from "bun:test";
import type { AdapterSummary, DeploymentDetail } from "./common.ts";
import { GlobalRegistrator } from "@happy-dom/global-registrator";
import { Activity, act, type ReactNode } from "react";
import type { Root } from "react-dom/client";

/** What the form sent to the gateway, one call per save. */
const saved: { body: Record<string, unknown>; id: string | undefined }[] = [];
mock.module("./actions.ts", () => ({
	saveDeploymentAction: (body: Record<string, unknown>, id?: string) => {
		saved.push({ body, id });
		return Promise.resolve({ ok: true, data: {} });
	},
}));

const adapters: AdapterSummary[] = [
	{
		id: "compatible",
		label: "Compatible",
		credentials: { required: ["apiKey", "baseUrl"] },
		supportedCallTypes: ["chat"],
		models: [{ id: "known-model", operations: ["text.generate"] }],
		operations: [
			{
				id: "text.generate",
				family: "text",
				label: "Text generation",
				callType: "chat",
				publicEndpoints: ["/v1/chat/completions"],
				transports: ["chat_completions"],
				defaultTransport: "chat_completions",
				contentInputs: {},
			},
			{
				id: "embedding.create",
				family: "embedding",
				label: "Embeddings",
				callType: "embeddings",
				publicEndpoints: ["/v1/embeddings"],
				transports: ["embeddings"],
				defaultTransport: "embeddings",
				contentInputs: {},
			},
		],
	},
];
const existing: DeploymentDetail = {
	id: "deployment-1",
	publicModel: "chat",
	adapterKey: "compatible",
	upstreamModel: "known-model",
	label: null,
	failureDomain: null,
	metadata: {},
	custom: false,
	catalogEntry: null,
	pricing: null,
	transportOverrides: {},
	executionPolicyOverrides: {},
	enabled: true,
	weight: 1,
	tpmLimit: null,
	rpmLimit: null,
	createdAt: "2026-01-01T00:00:00Z",
	updatedAt: "2026-01-01T00:00:00Z",
	credentialSummary: {
		fields: ["apiKey", "baseUrl"],
		hint: { apiKey: "WXYZ" },
		values: { baseUrl: "https://proxy.example.com/v1" },
		saved: null,
	},
};

let modules: {
	DeploymentForm: typeof import("./DeploymentForm.tsx").DeploymentForm;
	FreshForm: typeof import("#/shared/components/FreshForm.tsx").FreshForm;
	NotificationProvider: typeof import("#/shared/feedback/notifications.tsx").NotificationProvider;
	createRoot: typeof import("react-dom/client").createRoot;
};
let root: Root;
let host: HTMLElement;

beforeAll(async () => {
	GlobalRegistrator.register({ url: "http://localhost/models/new" });
	(
		globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }
	).IS_REACT_ACT_ENVIRONMENT = true;
	// React DOM decides what it can do when it loads, so it loads after the document exists.
	const [form, fresh, notifications, client] = await Promise.all([
		import("./DeploymentForm.tsx"),
		import("#/shared/components/FreshForm.tsx"),
		import("#/shared/feedback/notifications.tsx"),
		import("react-dom/client"),
	]);
	modules = { ...form, ...fresh, ...notifications, ...client };
});
afterAll(async () => {
	mock.restore();
	await GlobalRegistrator.unregister();
});
beforeEach(() => {
	saved.length = 0;
	document.body.innerHTML = "";
	host = document.body.appendChild(document.createElement("div"));
	root = modules.createRoot(host);
});

/** The page as Next keeps it: hidden rather than unmounted, with one id per fresh navigation. */
async function show(visit: number, visible: boolean, form: ReactNode) {
	const { FreshForm, NotificationProvider } = modules;
	const noop = () => undefined;
	const router = {
		push: noop,
		refresh: noop,
		replace: noop,
		back: noop,
		forward: noop,
		prefetch: noop,
	} as unknown as React.ContextType<typeof AppRouterContext>;
	// Where `useRouter()` reads `bfcacheId` from.
	const layout = {
		parentRenderTree: { data: { bfcacheId: visit } },
	} as unknown as React.ContextType<typeof LayoutRouterContext>;
	await act(async () => {
		root.render(
			<AppRouterContext.Provider value={router}>
				<NotificationProvider>
					<Activity mode={visible ? "visible" : "hidden"}>
						<LayoutRouterContext.Provider value={layout}>
							<FreshForm>{form}</FreshForm>
						</LayoutRouterContext.Provider>
					</Activity>
				</NotificationProvider>
			</AppRouterContext.Provider>,
		);
		await Promise.resolve();
	});
}

function field(label: string): HTMLInputElement {
	const found = [...host.querySelectorAll("label")].find(
		(element) => element.textContent === label,
	);
	const control = found && document.querySelector(`[id="${found.htmlFor}"]`);
	if (!control) {
		throw new Error(`No field called ${label}`);
	}
	return control as HTMLInputElement;
}

async function type(label: string, value: string) {
	const input = field(label);
	await act(async () => {
		Object.getOwnPropertyDescriptor(
			HTMLInputElement.prototype,
			"value",
		)?.set?.call(input, value);
		input.dispatchEvent(new Event("input", { bubbles: true }));
		await Promise.resolve();
	});
}

async function submit() {
	await act(async () => {
		host
			.querySelector("form")
			?.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
		await new Promise((resolve) => setTimeout(resolve, 0));
	});
}

const creating = () => <modules.DeploymentForm adapters={adapters} />;
const editing = () => (
	<modules.DeploymentForm adapters={adapters} existing={existing} />
);

test("a link to the page opens it empty, and going back keeps a draft", async () => {
	await show(1, true, creating());
	await type("Public model", "left-over");
	await show(1, false, creating());
	await show(1, true, creating());
	expect(field("Public model").value).toBe("left-over");
	await show(1, false, creating());
	await show(2, true, creating());
	expect(field("Public model").value).toBe("");
});

test("once saved, not even going back brings the form's contents", async () => {
	await show(1, true, editing());
	await type("API key", "sk-just-saved");
	await submit();
	expect(saved).toHaveLength(1);
	await show(1, false, editing());
	await show(1, true, editing());
	expect(field("API key").value).toBe("••••••••••••WXYZ");
});

test("saving untouched credentials sends none of them", async () => {
	await show(1, true, editing());
	expect(field("API key").value).toBe("••••••••••••WXYZ");
	expect(field("Base URL").value).toBe("https://proxy.example.com/v1");
	await submit();
	expect(saved[0]?.id).toBe("deployment-1");
	expect(saved[0]?.body.credentials).toEqual({});
});

test("the first edit of the key replaces all of it, and only it is sent", async () => {
	await show(1, true, editing());
	await type("API key", "••••••••••••WXYZn");
	expect(field("API key").value).toBe("n");
	await type("API key", "new-key");
	await submit();
	expect(saved[0]?.body.credentials).toEqual({ apiKey: "new-key" });
});

test("a mistake in a closed section opens it instead of blocking the save in silence", async () => {
	await show(1, true, editing());
	const trigger = host.querySelector("[data-slot=collapsible-trigger]");
	expect(trigger?.getAttribute("aria-expanded")).toBe("false");
	const metadata = field("Metadata") as unknown as HTMLTextAreaElement;
	await act(async () => {
		Object.getOwnPropertyDescriptor(
			HTMLTextAreaElement.prototype,
			"value",
		)?.set?.call(metadata, "{oops");
		metadata.dispatchEvent(new Event("input", { bubbles: true }));
		await Promise.resolve();
	});
	await submit();
	expect(saved).toHaveLength(0);
	expect(trigger?.getAttribute("aria-expanded")).toBe("true");
	expect(host.textContent).toContain("Metadata is not valid JSON.");
});

test("a mistake in an operation out of view brings its settings back", async () => {
	const custom: DeploymentDetail = {
		...existing,
		upstreamModel: "own-model",
		custom: true,
		catalogEntry: {
			operations: { "text.generate": {}, "embedding.create": {} },
		},
	};
	await show(
		1,
		true,
		<modules.DeploymentForm adapters={adapters} existing={custom} />,
	);
	const shown = () =>
		[...host.querySelectorAll<HTMLElement>("[data-operation]")]
			.filter((section) => !section.hidden)
			.map((section) => section.dataset.operation);
	await type("Embedding dimensions", "0");
	expect(shown()).toEqual(["text.generate"]);
	// Not whether it saves: Base UI only registers fields when it first loads with a document, and
	// here another test file may have loaded it without one.
	await submit();
	expect(shown()).toEqual(["embedding.create"]);
});
