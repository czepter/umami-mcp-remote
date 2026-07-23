import { z } from "zod";
import type { Config } from "../vendor/umami-mcp/src/config";

// Mirrors the vendored config schema, but THROWS instead of process.exit() so it
// is safe to call per-request in an HTTP server (upstream's loadConfig/validateConfig
// call process.exit on bad input — fine for a CLI, fatal for a long-lived server).
const configSchema = z.object({
	umamiApiUrl: z.string().url(),
	umamiToken: z.string().min(1).optional(),
	umamiUsername: z.string().min(1).optional(),
	umamiPassword: z.string().min(1).optional(),
	timeout: z.number().default(30000),
	debug: z.boolean().default(false),
	readonly: z.boolean().default(false),
	requireConfirm: z.boolean().default(false),
});

export interface ConfigInput {
	umamiApiUrl?: string;
	umamiToken?: string;
	umamiUsername?: string;
	umamiPassword?: string;
	timeout?: number;
	debug?: boolean;
	readonly?: boolean;
	requireConfirm?: boolean;
}

export class ConfigError extends Error {}

export function buildConfig(input: ConfigInput): Config {
	const parsed = configSchema.safeParse(input);
	if (!parsed.success) {
		throw new ConfigError(
			`Invalid Umami config: ${JSON.stringify(parsed.error.flatten().fieldErrors)}`,
		);
	}
	const config = parsed.data;
	if (!config.umamiToken && (!config.umamiUsername || !config.umamiPassword)) {
		throw new ConfigError(
			"Provide either a token (UMAMI_TOKEN) or both username and password.",
		);
	}
	return config;
}
