// OAuth 2.1 authorization server for the Umami MCP worker, so it can be added as
// a native remote connector in clients like claude.ai (which speak OAuth, not
// custom headers). Adapted from chrisdoc/hevy-mcp's worker-oauth.ts (MIT).
//
// Difference from hevy: Hevy has one hosted service + a single API key, so its
// authorize form is one field. Umami has many instances and (self-hosted v3.2)
// no API key, so the form collects instance URL + username + password. The
// OAuth machinery — PKCE, dynamic client registration, RFC 8414/9728 discovery,
// encrypted grant props in KV — is identical and provided by the library.
// Type-only imports so this module never pulls in the `cloudflare:workers`
// runtime module — keeps it loadable (and unit-testable) under plain Node.
// The value import of OAuthProvider lives in worker-oauth.ts.
import type { AuthRequest, OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import { z } from "zod";
import type { Config } from "../vendor/umami-mcp/src/config";
import { buildConfig, ConfigError } from "./config";
import { serveMcp } from "./http-handler";

export const MCP_PATH = "/mcp";
export const AUTHORIZE_PATH = "/authorize";
export const TOKEN_PATH = "/token";
export const REGISTER_PATH = "/register";

/** Result of validating Umami credentials by attempting a login. */
export type UmamiValidation = "valid" | "invalid" | "unavailable";

/** Grant props stored (encrypted) by the OAuth provider for each grant. */
export interface UmamiGrantProps {
	umamiApiUrl: string;
	umamiUsername: string;
	umamiPassword: string;
	[key: string]: unknown;
}

function isKvNamespaceLike(value: unknown): boolean {
	if (typeof value !== "object" || value === null) return false;
	const kv = value as Record<string, unknown>;
	return (
		typeof kv.get === "function" &&
		typeof kv.put === "function" &&
		typeof kv.delete === "function" &&
		typeof kv.list === "function"
	);
}

/** OAuth is active only when OAUTH_KV is bound to a real KV namespace. */
export function isOAuthEnabled(env: { OAUTH_KV?: unknown }): boolean {
	return isKvNamespaceLike(env.OAUTH_KV);
}

/**
 * Validate credentials against a specific Umami instance via the login endpoint
 * (self-hosted v3.2's only auth path). A token would also be valid, but the
 * form collects username/password, so we exercise the login flow here.
 */
export async function validateUmamiLogin(
	props: Pick<UmamiGrantProps, "umamiApiUrl" | "umamiUsername" | "umamiPassword">,
): Promise<UmamiValidation> {
	const base = props.umamiApiUrl.replace(/\/$/, "");
	let response: Response;
	try {
		response = await fetch(`${base}/api/auth/login`, {
			method: "POST",
			headers: { "content-type": "application/json" },
			body: JSON.stringify({
				username: props.umamiUsername,
				password: props.umamiPassword,
			}),
		});
	} catch {
		return "unavailable";
	}
	if (response.ok) return "valid";
	if (response.status === 401 || response.status === 400) return "invalid";
	return "unavailable";
}

function propsToConfig(props: Partial<UmamiGrantProps>): Config {
	return buildConfig({
		umamiApiUrl: props.umamiApiUrl,
		umamiUsername: props.umamiUsername,
		umamiPassword: props.umamiPassword,
	});
}

async function deriveUserId(url: string, username: string): Promise<string> {
	const digest = await crypto.subtle.digest(
		"SHA-256",
		new TextEncoder().encode(`${url}\n${username}`),
	);
	return Array.from(new Uint8Array(digest))
		.map((b) => b.toString(16).padStart(2, "0"))
		.join("");
}

// --- auth-request round-tripping (PKCE S256 required by the MCP auth spec) ---

const authRequestSchema = z.looseObject({
	responseType: z.literal("code"),
	clientId: z.string().min(1),
	redirectUri: z.string().min(1),
	scope: z.array(z.string()),
	state: z.string(),
	codeChallenge: z.string().min(1),
	codeChallengeMethod: z.literal("S256"),
	resource: z.union([z.string(), z.array(z.string())]).optional(),
});

export function validateAuthRequest(value: unknown): AuthRequest | null {
	const result = authRequestSchema.safeParse(value);
	return result.success ? (result.data as AuthRequest) : null;
}

export function encodeAuthRequest(authRequest: AuthRequest): string {
	const bytes = new TextEncoder().encode(JSON.stringify(authRequest));
	let binary = "";
	for (const byte of bytes) binary += String.fromCharCode(byte);
	return btoa(binary).replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");
}

export function decodeAuthRequest(encoded: string): AuthRequest | null {
	try {
		const base64 = encoded.replaceAll("-", "+").replaceAll("_", "/");
		const binary = atob(base64);
		const bytes = Uint8Array.from(binary, (c) => c.charCodeAt(0));
		return validateAuthRequest(JSON.parse(new TextDecoder().decode(bytes)));
	} catch {
		return null;
	}
}

// --- authorize page ---

function escapeHtml(v: string): string {
	return v
		.replaceAll("&", "&amp;")
		.replaceAll("<", "&lt;")
		.replaceAll(">", "&gt;")
		.replaceAll('"', "&quot;")
		.replaceAll("'", "&#39;");
}

const HTML_HEADERS: Record<string, string> = {
	"Content-Type": "text/html; charset=utf-8",
	"Cache-Control": "no-store",
	"X-Frame-Options": "DENY",
	"Referrer-Policy": "no-referrer",
	"Content-Security-Policy":
		"default-src 'none'; style-src 'unsafe-inline'; frame-ancestors 'none'; base-uri 'none'",
};

function htmlResponse(body: string, status = 200): Response {
	return new Response(body, { status, headers: HTML_HEADERS });
}

const STYLES = `
	:root { color-scheme: light dark; }
	body { font-family: system-ui, -apple-system, sans-serif; background: #f4f4f5; color: #18181b;
		display: flex; justify-content: center; margin: 0; padding: 2rem 1rem; min-height: 100vh; box-sizing: border-box; }
	main { background: #fff; border: 1px solid #e4e4e7; border-radius: 12px; padding: 2rem; max-width: 26rem; width: 100%; box-sizing: border-box; }
	h1 { font-size: 1.25rem; margin: 0 0 1rem; }
	p { line-height: 1.5; margin: 0 0 1rem; }
	label { display: block; font-weight: 600; margin-bottom: 0.5rem; }
	input { width: 100%; box-sizing: border-box; font-size: 1rem; padding: 0.6rem 0.75rem; margin-bottom: 1rem;
		border: 1px solid #d4d4d8; border-radius: 8px; background: inherit; color: inherit; }
	button { width: 100%; font-size: 1rem; font-weight: 600; padding: 0.7rem; border: none; border-radius: 8px; background: #2563eb; color: #fff; cursor: pointer; }
	.error { background: #fef2f2; border: 1px solid #fecaca; color: #b91c1c; border-radius: 8px; padding: 0.75rem; margin-bottom: 1rem; }
	.hint { font-size: 0.875rem; color: #52525b; }
	@media (prefers-color-scheme: dark) {
		body { background: #18181b; color: #fafafa; } main { background: #27272a; border-color: #3f3f46; }
		input { border-color: #52525b; } .error { background: #450a0a; border-color: #7f1d1d; color: #fca5a5; } .hint { color: #a1a1aa; } }
`;

interface AuthorizePageOptions {
	clientName: string;
	encodedRequest: string;
	values?: { url?: string; username?: string };
	error?: string;
}

export function renderAuthorizePage(o: AuthorizePageOptions): string {
	const clientName = escapeHtml(o.clientName);
	const encoded = escapeHtml(o.encodedRequest);
	const url = escapeHtml(o.values?.url ?? "");
	const username = escapeHtml(o.values?.username ?? "");
	const errorBanner = o.error ? `<div class="error">${escapeHtml(o.error)}</div>` : "";
	return `<!doctype html><html lang="en"><head>
<meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Connect ${clientName} to Umami</title><style>${STYLES}</style></head>
<body><main>
<h1>Connect to Umami</h1>
<p><strong>${clientName}</strong> is requesting access to your Umami Analytics
through the umami-mcp-remote server.</p>
${errorBanner}
<form method="post" action="${AUTHORIZE_PATH}">
<input type="hidden" name="oauth_request" value="${encoded}">
<label for="umami_api_url">Umami instance URL</label>
<input type="url" id="umami_api_url" name="umami_api_url" placeholder="https://umami.example.com" value="${url}" required>
<label for="umami_username">Username</label>
<input type="text" id="umami_username" name="umami_username" autocomplete="username" value="${username}" required>
<label for="umami_password">Password</label>
<input type="password" id="umami_password" name="umami_password" autocomplete="current-password" required>
<button type="submit">Connect</button>
</form>
<p class="hint">Your credentials are validated against your Umami instance and
stored encrypted for this connection only. Changing your Umami password revokes access.</p>
</main></body></html>`;
}

function authorizeError(message: string, status: number): Response {
	return htmlResponse(
		`<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Authorization error</title></head>` +
			`<body><p>${escapeHtml(message)}</p></body></html>`,
		status,
	);
}

export async function handleAuthorizeGet(request: Request, helpers: OAuthHelpers): Promise<Response> {
	let parsed: AuthRequest;
	try {
		parsed = await helpers.parseAuthRequest(request);
	} catch {
		return authorizeError("Invalid authorization request.", 400);
	}
	const authRequest = validateAuthRequest(parsed);
	if (!authRequest) {
		return authorizeError(
			"Invalid authorization request. This server requires the authorization code flow with PKCE (S256).",
			400,
		);
	}
	const client = await helpers.lookupClient(authRequest.clientId);
	if (!client) return authorizeError("Unknown OAuth client.", 400);
	return htmlResponse(
		renderAuthorizePage({
			clientName: client.clientName?.trim() || client.clientId,
			encodedRequest: encodeAuthRequest(authRequest),
		}),
	);
}

export async function handleAuthorizePost(
	request: Request,
	helpers: OAuthHelpers,
): Promise<Response> {
	let form: FormData;
	try {
		form = await request.formData();
	} catch {
		return authorizeError("Invalid form submission.", 400);
	}
	const encoded = form.get("oauth_request");
	const authRequest = typeof encoded === "string" ? decodeAuthRequest(encoded) : null;
	if (!authRequest) return authorizeError("Invalid authorization request.", 400);
	const client = await helpers.lookupClient(authRequest.clientId);
	if (!client) return authorizeError("Unknown OAuth client.", 400);
	const clientName = client.clientName?.trim() || client.clientId;

	const url = String(form.get("umami_api_url") ?? "").trim();
	const username = String(form.get("umami_username") ?? "").trim();
	const password = String(form.get("umami_password") ?? "");

	const rerender = (error: string, status: number): Response =>
		htmlResponse(
			renderAuthorizePage({
				clientName,
				encodedRequest: encoded as string,
				values: { url, username },
				error,
			}),
			status,
		);

	if (!url || !username || !password) {
		return rerender("Enter your Umami URL, username, and password.", 400);
	}
	try {
		propsToConfig({ umamiApiUrl: url, umamiUsername: username, umamiPassword: password });
	} catch (error) {
		if (error instanceof ConfigError) return rerender(error.message, 400);
		throw error;
	}

	const validation = await validateUmamiLogin({
		umamiApiUrl: url,
		umamiUsername: username,
		umamiPassword: password,
	});
	if (validation === "unavailable") {
		return rerender("Umami instance unreachable. Check the URL and try again.", 502);
	}
	if (validation === "invalid") {
		return rerender("Umami rejected these credentials. Check them and try again.", 401);
	}

	const props: UmamiGrantProps = {
		umamiApiUrl: url,
		umamiUsername: username,
		umamiPassword: password,
	};
	const { redirectTo } = await helpers.completeAuthorization({
		request: authRequest,
		userId: await deriveUserId(url, username),
		metadata: {},
		scope: authRequest.scope,
		props,
	});
	return new Response(null, {
		status: 302,
		headers: { Location: redirectTo, "Cache-Control": "no-store" },
	});
}

function unauthorized(request: Request): Response {
	const url = new URL(request.url);
	const resourceMetadataUrl = `${url.origin}/.well-known/oauth-protected-resource${url.pathname}`;
	return new Response("Unauthorized", {
		status: 401,
		headers: {
			"WWW-Authenticate":
				'Bearer error="invalid_token", error_description="The Umami credentials behind this grant are no longer valid", ' +
				`resource_metadata="${resourceMetadataUrl}"`,
		},
	});
}

export async function handleAuthorizedMcp(request: Request, ctx: object): Promise<Response> {
	const props = (ctx as { props?: Partial<UmamiGrantProps> } | null | undefined)?.props;
	if (!props?.umamiApiUrl || !props.umamiUsername || !props.umamiPassword) {
		return unauthorized(request);
	}
	let config: Config;
	try {
		config = propsToConfig(props);
	} catch {
		return unauthorized(request);
	}
	return serveMcp(request, config);
}
