import { toGatewayError } from "#endpoints/runtime/pipeline.ts";
import { GatewayError } from "#core/errors.ts";
import { startServer } from "./bunServer.ts";
import type { AppEnv } from "#auth/types.ts";
import assert from "node:assert/strict";
import { connect } from "node:net";
import { test } from "node:test";
import { Hono } from "hono";

import {
	ADMIN_JSON_BODY_MAX_BYTES,
	readBodyBytes,
	readJsonBody,
} from "./body.ts";

function chunked(chunks: number, size: number): ReadableStream<Uint8Array> {
	let sent = 0;
	return new ReadableStream({
		pull(controller) {
			if (sent >= chunks) {
				controller.close();
				return;
			}
			sent += 1;
			controller.enqueue(new Uint8Array(size).fill(0x20));
		},
	});
}

test("a chunked body over the cap is refused while it is read", async () => {
	const app = new Hono<AppEnv>();
	let status = 0;
	app.post("/", async (c) => {
		try {
			await readBodyBytes(c, 1024);
		} catch (error) {
			status = GatewayError.is(error) ? error.httpStatus : 500;
		}
		return c.text("done");
	});
	await app.request("http://gateway.test/", {
		method: "POST",
		body: chunked(64, 256),
		duplex: "half",
	} as RequestInit);
	assert.equal(status, 413);
});

test("middleware and handler share one read of the body", async () => {
	const app = new Hono<AppEnv>();
	let parsed: unknown;
	app.use("*", async (c, next) => {
		await readBodyBytes(c, ADMIN_JSON_BODY_MAX_BYTES);
		return next();
	});
	app.post("/", async (c) => {
		parsed = await readJsonBody(c, ADMIN_JSON_BODY_MAX_BYTES);
		return c.text("done");
	});
	await app.request("http://gateway.test/", {
		method: "POST",
		body: JSON.stringify({ name: "k" }),
	});
	assert.deepEqual(parsed, { name: "k" });
});

test("an upload cut off by a closed connection reports how far it got", async () => {
	let settle!: (error: unknown) => void;
	const failed = new Promise<unknown>((resolve) => {
		settle = resolve;
	});
	const app = new Hono<AppEnv>();
	app.post("/", async (c) => {
		await readJsonBody(c, ADMIN_JSON_BODY_MAX_BYTES).then(
			() => settle(null),
			settle,
		);
		return c.text("done");
	});
	const server = startServer({
		fetch: (request) => app.fetch(request),
		port: 0,
		hostname: "127.0.0.1",
		maxRequestBodySize: 1024 * 1024,
	});
	try {
		const socket = connect(Number(server.port), "127.0.0.1");
		socket.write(
			`POST / HTTP/1.1\r\nHost: gateway.test\r\nContent-Length: 5000\r\n\r\n${" ".repeat(1200)}`,
		);
		setTimeout(() => socket.destroy(), 100);
		const error = await failed;
		assert.ok(GatewayError.is(error));
		assert.equal(error.httpStatus, 408);
		assert.equal(error.code, "request_body_interrupted");
		assert.match(error.message, /received 1200 of 5000 bytes in \d+ ms/u);
		assert.equal(error.publicMessage, error.message);
	} finally {
		await server.stop(true);
	}
});

test("an unexpected error is logged with the status the client receives", () => {
	assert.equal(toGatewayError(new Error("boom")).httpStatus, 500);
	const down = Object.assign(new Error("down"), { code: "ECONNREFUSED" });
	assert.equal(toGatewayError(down).httpStatus, 503);
});
