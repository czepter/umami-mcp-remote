// The ONLY module that imports the OAuthProvider value (which pulls in the
// `cloudflare:workers` runtime module). Everything testable lives in oauth-core.ts
// so it can load under plain Node.
import { OAuthProvider, type OAuthHelpers } from "@cloudflare/workers-oauth-provider";
import {
	AUTHORIZE_PATH,
	handleAuthorizeGet,
	handleAuthorizedMcp,
	handleAuthorizePost,
	MCP_PATH,
	REGISTER_PATH,
	TOKEN_PATH,
} from "./oauth-core";

interface OAuthProviderEnv {
	OAUTH_PROVIDER: OAuthHelpers;
}

export interface OAuthWorker<Env> {
	fetch(request: Request, env: Env, ctx: object): Promise<Response>;
}

/**
 * Build the OAuth provider fronting the worker. Implements OAuth 2.1 auth-code
 * flow with PKCE, dynamic client registration, and RFC 8414/9728 discovery —
 * what remote MCP clients such as claude.ai require. The `/mcp` API handler
 * resolves the per-grant Umami credentials from `ctx.props`.
 */
export function createUmamiOAuthProvider<Env extends object>(): OAuthWorker<Env> {
	const provider = new OAuthProvider({
		apiRoute: MCP_PATH,
		apiHandler: {
			fetch: (request: Request, _env: Env, ctx: object) => handleAuthorizedMcp(request, ctx),
		},
		defaultHandler: {
			fetch: async (request: Request, env: Env & OAuthProviderEnv) => {
				const url = new URL(request.url);
				if (url.pathname === "/health") {
					return new Response(JSON.stringify({ status: "ok" }), {
						headers: { "content-type": "application/json" },
					});
				}
				if (url.pathname !== AUTHORIZE_PATH) return new Response("Not found", { status: 404 });
				if (request.method === "GET") return handleAuthorizeGet(request, env.OAUTH_PROVIDER);
				if (request.method === "POST") return handleAuthorizePost(request, env.OAUTH_PROVIDER);
				return new Response("Method not allowed", {
					status: 405,
					headers: { Allow: "GET, POST" },
				});
			},
		},
		authorizeEndpoint: AUTHORIZE_PATH,
		tokenEndpoint: TOKEN_PATH,
		clientRegistrationEndpoint: REGISTER_PATH,
		allowPlainPKCE: false,
		resourceMetadata: { resource_name: "Umami MCP Server" },
	});
	return provider as unknown as OAuthWorker<Env>;
}
