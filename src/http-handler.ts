import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import type { Config } from "../vendor/umami-mcp/src/config";
import { buildServer } from "../vendor/umami-mcp/src/buildServer";
import { buildConfig, ConfigError, type ConfigInput } from "./config";

/** Any string-keyed record (process.env, Cloudflare `env`, ...) used as fallback config. */
export type EnvLike = Record<string, string | undefined>;

/**
 * Resolve per-request Umami credentials. Precedence: request headers (multi-tenant)
 * override deployment env (single-tenant fallback). This is the whole point of the
 * remote wrapper — upstream can only read one credential set from process env.
 */
export function credentialsFromRequest(headers: Headers, env: EnvLike): ConfigInput {
	const h = (name: string) => headers.get(name) ?? undefined;
	const bool = (v: string | undefined) => (v === undefined ? undefined : v === "true");
	return {
		umamiApiUrl: h("x-umami-api-url") ?? env.UMAMI_API_URL,
		umamiToken: h("x-umami-token") ?? env.UMAMI_TOKEN,
		umamiUsername: h("x-umami-username") ?? env.UMAMI_USERNAME,
		umamiPassword: h("x-umami-password") ?? env.UMAMI_PASSWORD,
		timeout: env.UMAMI_TIMEOUT ? Number.parseInt(env.UMAMI_TIMEOUT, 10) : undefined,
		debug: env.DEBUG === "true",
		readonly: bool(h("x-umami-readonly")) ?? env.UMAMI_READONLY === "true",
		requireConfirm: bool(h("x-umami-require-confirm")) ?? env.UMAMI_REQUIRE_CONFIRM === "true",
	};
}

function json(status: number, body: unknown): Response {
	return new Response(JSON.stringify(body), {
		status,
		headers: { "content-type": "application/json" },
	});
}

/**
 * Serve one MCP request from an already-resolved Config. Stateless: a fresh
 * server + transport is built per request, so sessions are isolated. Shared by
 * the header/env path (below) and the OAuth path (src/worker-oauth.ts), which
 * resolves the Config from an encrypted grant instead of headers.
 */
export async function serveMcp(request: Request, config: Config): Promise<Response> {
	const server = buildServer(config);
	const transport = new WebStandardStreamableHTTPServerTransport({
		sessionIdGenerator: undefined, // stateless
		enableJsonResponse: true,
	});
	await server.connect(transport);
	const response = await transport.handleRequest(request);
	// Best-effort cleanup once the response is dispatched.
	request.signal?.addEventListener?.("abort", () => void server.close());
	return response;
}

/**
 * Fetch-native MCP handler for the header/env path (no OAuth). Credentials come
 * from X-Umami-* request headers with deployment-env fallback. Runs on Node
 * (via a bridge) and Cloudflare Workers.
 */
export async function handleMcp(request: Request, env: EnvLike): Promise<Response> {
	const url = new URL(request.url);

	if (url.pathname === "/health") return json(200, { status: "ok" });

	if (url.pathname !== "/mcp") return json(404, { error: "not found; use POST /mcp" });

	let config: Config;
	try {
		config = buildConfig(credentialsFromRequest(request.headers, env));
	} catch (error) {
		if (error instanceof ConfigError) {
			return json(400, {
				error: error.message,
				hint: "Send X-Umami-Api-Url and X-Umami-Token (or X-Umami-Username + X-Umami-Password), or set them as deployment env vars.",
			});
		}
		throw error;
	}

	return serveMcp(request, config);
}
