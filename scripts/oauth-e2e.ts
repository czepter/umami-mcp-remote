// Full OAuth connector flow against a running worker (wrangler dev), using REAL
// Umami creds from .env: DCR -> authorize (login page POST) -> token exchange ->
// call /mcp with the Bearer token -> real tool execution. This is exactly what
// claude.ai does when you add the custom connector.
import { createHash, randomBytes } from "node:crypto";
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const B = process.env.OAUTH_BASE ?? "http://127.0.0.1:8787";
const REDIRECT = "https://claude.ai/api/mcp/auth_callback";

function parseEnv(path: string): Record<string, string> {
	const out: Record<string, string> = {};
	for (const line of readFileSync(path, "utf8").split("\n")) {
		const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
		if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
	}
	return out;
}
const env = parseEnv(new URL("../.env", import.meta.url).pathname);
const b64url = (b: Buffer) => b.toString("base64").replaceAll("+", "-").replaceAll("/", "_").replace(/=+$/, "");

// 1. Dynamic client registration
const reg = await (await fetch(`${B}/register`, {
	method: "POST",
	headers: { "content-type": "application/json" },
	body: JSON.stringify({ client_name: "e2e", redirect_uris: [REDIRECT], token_endpoint_auth_method: "none" }),
})).json();
const clientId = reg.client_id as string;
console.log("1. registered client:", clientId);

// 2. PKCE
const verifier = b64url(randomBytes(32));
const challenge = b64url(createHash("sha256").update(verifier).digest());
const state = b64url(randomBytes(8));

// 3. GET /authorize -> extract hidden oauth_request from the login page
const authUrl = `${B}/authorize?response_type=code&client_id=${clientId}&redirect_uri=${encodeURIComponent(REDIRECT)}&scope=mcp&state=${state}&code_challenge=${challenge}&code_challenge_method=S256`;
const page = await (await fetch(authUrl)).text();
const oauthRequest = page.match(/name="oauth_request" value="([^"]+)"/)?.[1];
if (!oauthRequest) throw new Error("no oauth_request in authorize page");
console.log("2. authorize page rendered, got oauth_request token");

// 4. POST /authorize with REAL Umami creds -> 302 with ?code=
const form = new URLSearchParams({
	oauth_request: oauthRequest,
	umami_api_url: env.UMAMI_API_URL,
	umami_username: env.UMAMI_USERNAME,
	umami_password: env.UMAMI_PASSWORD,
});
const authResp = await fetch(`${B}/authorize`, {
	method: "POST",
	headers: { "content-type": "application/x-www-form-urlencoded" },
	body: form,
	redirect: "manual",
});
const location = authResp.headers.get("location");
console.log(`3. POST /authorize -> ${authResp.status}`);
if (!location) throw new Error(`expected 302 redirect, got ${authResp.status}: ${await authResp.text()}`);
const code = new URL(location).searchParams.get("code");
if (!code) throw new Error(`no code in redirect: ${location}`);
console.log("   got authorization code");

// 5. token exchange
const tokenResp = await (await fetch(`${B}/token`, {
	method: "POST",
	headers: { "content-type": "application/x-www-form-urlencoded" },
	body: new URLSearchParams({
		grant_type: "authorization_code",
		code,
		redirect_uri: REDIRECT,
		client_id: clientId,
		code_verifier: verifier,
	}),
})).json();
const accessToken = tokenResp.access_token as string;
if (!accessToken) throw new Error(`no access_token: ${JSON.stringify(tokenResp)}`);
console.log("4. token exchange -> access_token:", `${accessToken.slice(0, 12)}...`);

// 6. call /mcp with Bearer token -> list + real tool execution
const transport = new StreamableHTTPClientTransport(new URL(`${B}/mcp`), {
	requestInit: { headers: { Authorization: `Bearer ${accessToken}` } },
});
const client = new Client({ name: "oauth-e2e", version: "0" });
await client.connect(transport);
const tools = await client.listTools();
console.log(`5. /mcp with Bearer -> ${tools.tools.length} tools`);

const sites = await client.callTool({ name: "umami_list_websites", arguments: {} });
const text = (sites.content as Array<{ type: string; text?: string }>).filter((c) => c.type === "text").map((c) => c.text).join("");
const count = JSON.parse(text).count;
console.log(`6. real tool via OAuth -> umami_list_websites returned count=${count}`);
await client.close();

if (tools.tools.length >= 50 && typeof count === "number") console.log("\nALL OK — full OAuth connector flow works end-to-end.");
else { console.error("\nFAIL"); process.exit(1); }
