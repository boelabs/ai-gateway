import { CustomModelEditor } from "./CustomModelEditor";
import { renderToStaticMarkup } from "react-dom/server";
import { operationTemplate } from "./custom-model";
import { describe, expect, test } from "bun:test";
import type { AdapterOperation } from "./common";

const COMPATIBLE_OPERATIONS: AdapterOperation[] = [
	{
		id: "text.generate",
		family: "text",
		label: "Text generation",
		callType: "chat",
		publicEndpoints: ["/v1/chat/completions", "/v1/responses", "/v1/messages"],
		transports: ["chat_completions", "responses"],
		defaultTransport: "chat_completions",
		contentInputs: {},
	},
	{
		id: "image.generate",
		family: "image",
		label: "Image generation",
		callType: "images.generations",
		publicEndpoints: ["/v1/images/generations"],
		transports: ["images", "chat_completions"],
		defaultTransport: "images",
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
];

describe("CustomModelEditor", () => {
	test("asks for a transport inside each operation that offers more than one", () => {
		const html = renderToStaticMarkup(
			<CustomModelEditor
				onChange={() => undefined}
				onPick={() => undefined}
				onTechnicalChange={() => undefined}
				onTransportsChange={() => undefined}
				operations={COMPATIBLE_OPERATIONS}
				technical={null}
				transports={{}}
				value={{
					operations: {
						"text.generate": operationTemplate("text.generate"),
						"image.generate": operationTemplate("image.generate"),
						"embedding.create": operationTemplate("embedding.create"),
					},
				}}
			/>,
		);

		expect(html).not.toContain("Transport settings");
		expect(html).not.toContain("Adapter default");
		expect(html).toContain("Text generation transport");
		expect(html).toContain("Chat Completions");
		expect(html).toContain("Image generation transport");
		expect(html).toContain("Images");
		// Embeddings has one transport: nothing to choose, so nothing to show.
		expect(html).not.toContain("Embeddings transport");
		expect(html).toContain("Embedding dimensions");
	});

	test("shows one operation's settings at a time: the one picked, or the first that is on", () => {
		const shown = (picked?: string) =>
			[
				...renderToStaticMarkup(
					<CustomModelEditor
						onChange={() => undefined}
						onPick={() => undefined}
						onTechnicalChange={() => undefined}
						onTransportsChange={() => undefined}
						operations={COMPATIBLE_OPERATIONS}
						picked={picked}
						technical={null}
						transports={{}}
						value={{
							operations: {
								"image.generate": operationTemplate("image.generate"),
								"embedding.create": operationTemplate("embedding.create"),
							},
						}}
					/>,
				).matchAll(/<section[^>]*>/gu),
			]
				.map(([tag]) => tag)
				.filter((tag) => !tag.includes("hidden="))
				.map((tag) => tag.match(/data-operation="([^"]+)"/u)?.[1]);

		expect(shown()).toEqual(["image.generate"]);
		expect(shown("embedding.create")).toEqual(["embedding.create"]);
		// Turned off since it was picked.
		expect(shown("text.generate")).toEqual(["image.generate"]);
	});

	test("reflects an explicit responses override in the text capability section", () => {
		const html = renderToStaticMarkup(
			<CustomModelEditor
				onChange={() => undefined}
				onPick={() => undefined}
				onTechnicalChange={() => undefined}
				onTransportsChange={() => undefined}
				operations={COMPATIBLE_OPERATIONS}
				technical={null}
				transports={{ "text.generate": "responses" }}
				value={{
					operations: {
						"text.generate": operationTemplate("text.generate"),
					},
				}}
			/>,
		);

		expect(html).toContain("Text generation transport");
		expect(html).toContain("Responses");
		expect(html).not.toContain("Image generation transport");
	});
});
