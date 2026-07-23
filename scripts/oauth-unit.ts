// Fast checks for the OAuth module that don't need the Workers runtime:
//  - validateUmamiLogin against the REAL instance in .env (valid + invalid)
//  - auth-request encode/decode round-trip + PKCE-S256 schema enforcement
//  - authorize page renders the three Umami fields
import { readFileSync } from "node:fs";
import {
	decodeAuthRequest,
	encodeAuthRequest,
	renderAuthorizePage,
	validateAuthRequest,
	validateUmamiLogin,
} from "../src/oauth-core";

function parseEnv(path: string): Record<string, string> {
	const out: Record<string, string> = {};
	for (const line of readFileSync(path, "utf8").split("\n")) {
		const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
		if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
	}
	return out;
}
const env = parseEnv(new URL("../.env", import.meta.url).pathname);

let fail = 0;
const check = (name: string, cond: boolean) => {
	console.log(`${cond ? "ok  " : "FAIL"} ${name}`);
	if (!cond) fail++;
};

// 1. live login validation
const good = await validateUmamiLogin({
	umamiApiUrl: env.UMAMI_API_URL,
	umamiUsername: env.UMAMI_USERNAME,
	umamiPassword: env.UMAMI_PASSWORD,
});
check(`validateUmamiLogin(real creds) === "valid" (got "${good}")`, good === "valid");

const bad = await validateUmamiLogin({
	umamiApiUrl: env.UMAMI_API_URL,
	umamiUsername: env.UMAMI_USERNAME,
	umamiPassword: "definitely-wrong-password",
});
check(`validateUmamiLogin(bad password) === "invalid" (got "${bad}")`, bad === "invalid");

const unreachable = await validateUmamiLogin({
	umamiApiUrl: "https://nonexistent.invalid",
	umamiUsername: "x",
	umamiPassword: "y",
});
check(`validateUmamiLogin(unreachable) === "unavailable" (got "${unreachable}")`, unreachable === "unavailable");

// 2. auth-request round-trip + schema
const sample = {
	responseType: "code",
	clientId: "client-123",
	redirectUri: "https://claude.ai/api/mcp/auth_callback",
	scope: ["mcp"],
	state: "xyz",
	codeChallenge: "abc123",
	codeChallengeMethod: "S256",
};
const roundTripped = decodeAuthRequest(encodeAuthRequest(sample as never));
check("auth-request round-trips", JSON.stringify(roundTripped) === JSON.stringify(sample));
check("rejects non-PKCE request", validateAuthRequest({ ...sample, codeChallengeMethod: "plain" }) === null);
check("rejects missing code challenge", validateAuthRequest({ ...sample, codeChallenge: "" }) === null);

// 3. authorize page
const html = renderAuthorizePage({ clientName: "Claude", encodedRequest: "ENC" });
check("page has URL field", html.includes('name="umami_api_url"'));
check("page has username field", html.includes('name="umami_username"'));
check("page has password field", html.includes('name="umami_password"'));
check("page names the client", html.includes("Claude"));

console.log(fail === 0 ? "\nALL OK" : `\n${fail} FAILED`);
if (fail) process.exit(1);
