import { handleMcp, type EnvLike } from "./http-handler";
import { isOAuthEnabled } from "./oauth-core";
import { createUmamiOAuthProvider } from "./worker-oauth";

// Cloudflare Workers entrypoint.
//
// Two modes, chosen by whether an OAUTH_KV namespace is bound:
//  - OAuth (KV bound): acts as an OAuth 2.1 auth server so the worker can be
//    added as a native remote connector in claude.ai etc. Users authorize via a
//    login page (instance URL + username + password); creds are stored encrypted
//    in the grant and resolved per request. See src/worker-oauth.ts.
//  - Header/env (no KV): credentials arrive as X-Umami-* request headers with
//    deployment-env fallback. Works with mcp-remote, Inspector, programmatic
//    clients. See src/http-handler.ts.
type WorkerEnv = EnvLike & { OAUTH_KV?: unknown };

const oauthWorker = createUmamiOAuthProvider<WorkerEnv>();

export default {
	fetch(request: Request, env: WorkerEnv, ctx: object): Promise<Response> {
		if (isOAuthEnabled(env)) return oauthWorker.fetch(request, env, ctx);
		return handleMcp(request, env);
	},
};
