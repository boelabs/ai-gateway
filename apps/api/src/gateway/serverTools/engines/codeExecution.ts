import { providerJson, record, text } from "./http.ts";

import {
	type ServerToolEngineContext,
	type ServerToolEngine,
	type ServerToolInput,
	ServerToolError,
} from "../engine.ts";

/**
 * Code execution in an E2B sandbox, through the same REST endpoints its SDK calls: create a
 * code-interpreter sandbox, run the code on its Jupyter server, delete it. One sandbox per call,
 * with internet access off, so nothing a model runs outlives its call or reaches the network.
 */

const API = "https://api.e2b.app";
const SANDBOX_HOST = "https://sandbox.e2b.app";
const TEMPLATE = "code-interpreter-v1";
const JUPYTER_PORT = "49999";
/** The sandbox outlives a call by at most this many seconds even if deleting it fails. */
const SANDBOX_TIMEOUT_SECONDS = 120;
const MAX_OUTPUT_CHARACTERS = 50_000;

interface Sandbox {
	id: string;
	envdAccessToken?: string;
	trafficAccessToken?: string;
}

async function createSandbox(
	apiKey: string,
	signal: AbortSignal,
): Promise<Sandbox> {
	const data = record(
		await providerJson(
			`${API}/v2/sandboxes`,
			{
				method: "POST",
				headers: { "x-api-key": apiKey },
				body: {
					templateID: TEMPLATE,
					timeout: SANDBOX_TIMEOUT_SECONDS,
					allow_internet_access: false,
				},
			},
			signal,
		),
	);
	const id = text(data.sandboxID);
	if (id === undefined) {
		throw new ServerToolError(
			"unavailable",
			"the sandbox provider returned no sandbox",
		);
	}
	const sandbox: Sandbox = { id };
	const envd = text(data.envdAccessToken);
	if (envd !== undefined) {
		sandbox.envdAccessToken = envd;
	}
	const traffic = text(data.trafficAccessToken);
	if (traffic !== undefined) {
		sandbox.trafficAccessToken = traffic;
	}
	return sandbox;
}

/** Runs the code and reads the NDJSON stream of stdout, stderr and error lines it answers with. */
async function execute(
	sandbox: Sandbox,
	code: string,
	signal: AbortSignal,
): Promise<{ stdout: string; stderr: string; exitCode: number }> {
	let response: Response;
	try {
		response = await fetch(`${SANDBOX_HOST}/execute`, {
			method: "POST",
			headers: {
				"content-type": "application/json",
				"e2b-sandbox-id": sandbox.id,
				"e2b-sandbox-port": JUPYTER_PORT,
				...(sandbox.envdAccessToken
					? { "x-access-token": sandbox.envdAccessToken }
					: {}),
				...(sandbox.trafficAccessToken
					? { "e2b-traffic-access-token": sandbox.trafficAccessToken }
					: {}),
			},
			body: JSON.stringify({ code, language: "python" }),
			signal,
		});
	} catch (cause) {
		if (signal.aborted) {
			throw cause;
		}
		throw new ServerToolError(
			"unavailable",
			"the sandbox could not be reached",
		);
	}
	if (!response.ok) {
		await response.body?.cancel();
		throw new ServerToolError(
			"unavailable",
			`the sandbox answered HTTP ${response.status}`,
		);
	}
	let stdout = "";
	let stderr = "";
	let failed = false;
	for (const line of (await response.text()).split("\n")) {
		if (line.trim().length === 0) {
			continue;
		}
		let message: Record<string, unknown>;
		try {
			message = record(JSON.parse(line));
		} catch {
			continue;
		}
		if (message.type === "stdout") {
			stdout += String(message.text ?? "");
		} else if (message.type === "stderr") {
			stderr += String(message.text ?? "");
		} else if (message.type === "result" && typeof message.text === "string") {
			stdout += `${stdout.endsWith("\n") || stdout.length === 0 ? "" : "\n"}${message.text}`;
		} else if (message.type === "error") {
			failed = true;
			const traceback = text(message.traceback);
			stderr += `${stderr ? "\n" : ""}${traceback ?? `${String(message.name)}: ${String(message.value)}`}`;
		}
	}
	return {
		stdout: stdout.slice(0, MAX_OUTPUT_CHARACTERS),
		stderr: stderr.slice(0, MAX_OUTPUT_CHARACTERS),
		exitCode: failed ? 1 : 0,
	};
}

export function e2bCodeExecution(
	apiKey: string,
	centsPerCall?: number,
): ServerToolEngine {
	return {
		kind: "code_execution",
		key: "e2b",
		...(centsPerCall === undefined ? {} : { centsPerCall }),
		async run(input: ServerToolInput, context: ServerToolEngineContext) {
			if (input.kind !== "code_execution") {
				throw new Error("e2b only runs code");
			}
			const sandbox = await createSandbox(apiKey, context.signal);
			try {
				return {
					kind: "code_execution",
					...(await execute(sandbox, input.code, context.signal)),
				};
			} finally {
				// Best effort: the sandbox times out on its own if this fails.
				await providerJson(
					`${API}/sandboxes/${encodeURIComponent(sandbox.id)}`,
					{ method: "DELETE", headers: { "x-api-key": apiKey } },
					AbortSignal.timeout(10_000),
				).catch(() => undefined);
			}
		},
	};
}
