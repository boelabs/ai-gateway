import { readCredentialFields, type StoredCredentials } from "./common.ts";
import assert from "node:assert/strict";
import { test } from "node:test";

const stored: StoredCredentials = {
	fields: ["apiKey", "apiVersion", "baseUrl"],
	values: { apiVersion: "preview", baseUrl: "https://proxy.example.com/v1" },
	hint: { apiKey: "A1B2" },
};

function form(entries: Record<string, string>): FormData {
	const data = new FormData();
	for (const [name, value] of Object.entries(entries)) {
		data.set(name, value);
	}
	return data;
}

/** A filled editor as submitted untouched: the masked key has no name, so it is not sent. */
const filled = {
	cred_baseUrl: "https://proxy.example.com/v1",
	credentialsExtra: '{ "apiVersion": "preview" }',
};

test("an untouched filled editor changes nothing", () => {
	assert.deepEqual(
		readCredentialFields(form(filled), ["apiKey"], undefined, stored),
		{},
	);
});

test("only what was changed is sent, and a removed value as null", () => {
	assert.deepEqual(
		readCredentialFields(
			form({ cred_apiKey: "sk-new", cred_baseUrl: "", credentialsExtra: "" }),
			["apiKey"],
			undefined,
			stored,
		),
		{ apiKey: "sk-new", apiVersion: null, baseUrl: null },
	);
});
