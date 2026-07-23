#!/usr/bin/env node
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { buildServer } from "../vendor/umami-mcp/src/buildServer";
import { buildConfig, ConfigError } from "./config";
import { envToConfigInput } from "./env";

async function main() {
	let config;
	try {
		config = buildConfig(envToConfigInput(process.env));
	} catch (error) {
		if (error instanceof ConfigError) {
			console.error(`Configuration error: ${error.message}`);
			process.exit(1);
		}
		throw error;
	}

	const server = buildServer(config);
	const transport = new StdioServerTransport();
	await server.connect(transport);

	if (config.debug) console.error("[DEBUG] umami-mcp-remote (stdio) started");
}

main().catch((error) => {
	console.error("Failed to start umami-mcp-remote:", error);
	process.exit(1);
});
