import { handleMcp, type EnvLike } from "./http-handler";

// Cloudflare Workers entrypoint. The handler is fetch-native, so the Worker is a
// one-liner: pass the incoming Request through, using `env` bindings as the
// single-tenant fallback for credentials not supplied per-request via headers.
export default {
	fetch(request: Request, env: EnvLike): Promise<Response> {
		return handleMcp(request, env);
	},
};
