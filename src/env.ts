import type { ConfigInput } from "./config";

/** Map process.env (or any string record) to a ConfigInput. Shared by stdio + HTTP fallback. */
export function envToConfigInput(env: Record<string, string | undefined>): ConfigInput {
	return {
		umamiApiUrl: env.UMAMI_API_URL,
		umamiToken: env.UMAMI_TOKEN,
		umamiUsername: env.UMAMI_USERNAME,
		umamiPassword: env.UMAMI_PASSWORD,
		timeout: env.UMAMI_TIMEOUT ? Number.parseInt(env.UMAMI_TIMEOUT, 10) : undefined,
		debug: env.DEBUG === "true",
		readonly: env.UMAMI_READONLY === "true",
		requireConfirm: env.UMAMI_REQUIRE_CONFIRM === "true",
	};
}
