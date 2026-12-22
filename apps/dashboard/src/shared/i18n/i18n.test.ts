import { resolveLocale, stripLocale } from "./locales.ts";
import { translator } from "./translate.ts";
import assert from "node:assert/strict";
import { es } from "./messages/es.ts";
import { pt } from "./messages/pt.ts";
import { zh } from "./messages/zh.ts";
import { test } from "node:test";

test("follows the browser, whatever the region", () => {
	assert.equal(resolveLocale(null, "es-DO,es;q=0.9,en;q=0.8"), "es");
	assert.equal(resolveLocale(null, "pt-PT"), "pt");
	assert.equal(resolveLocale(null, "zh-Hant-TW,zh;q=0.9"), "zh");
	assert.equal(resolveLocale(null, "en-GB"), "en");
});

test("takes the most preferred supported language", () => {
	assert.equal(resolveLocale(null, "fr-FR,es;q=0.5,pt;q=0.7"), "pt");
	assert.equal(resolveLocale(null, "es;q=0,zh;q=0.1"), "zh");
});

test("falls back to English", () => {
	assert.equal(resolveLocale(null, "fr-FR,de;q=0.9"), "en");
	assert.equal(resolveLocale(null, ""), "en");
	assert.equal(resolveLocale("fr", null), "en");
});

test("a picked language wins over the browser", () => {
	assert.equal(resolveLocale("zh", "es-ES"), "zh");
});

test("hides the internal locale segment", () => {
	assert.equal(stripLocale("/es/keys/abc"), "/keys/abc");
	assert.equal(stripLocale("/zh"), "/");
	assert.equal(stripLocale("/keys"), "/keys");
});

test("every translation keeps the placeholders of its source text", () => {
	const names = (text: string) =>
		(text.match(/\{[A-Za-z_]\w*\}/gu) ?? []).sort();
	for (const catalog of [es, pt, zh]) {
		for (const [source, translated] of Object.entries(catalog)) {
			assert.deepEqual(names(translated), names(source), source);
		}
	}
});

test("fills placeholders in the translated text", () => {
	const t = translator(es);
	assert.equal(t("{name} saved", { name: "prod" }), "prod guardado");
});
