// PATCH (umami-mcp-remote): extracted from upstream src/index.ts main().
// Upstream builds the server and immediately binds StdioServerTransport inside
// main(). We lift the pure server-assembly into a config-parameterized factory
// so any transport (stdio, Streamable HTTP, ...) can attach it, and so a fresh
// server can be built per request/session for multi-tenant hosting.
//
// This is the ONLY new file in the vendored tree — keep it that way to ease
// resyncing with upstream (see scripts/sync-upstream + VENDOR_REV).
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { UmamiClient } from "./client";
import type { Config } from "./config";
import { registerPrompts } from "./prompts";
import { registerResources } from "./resources";
import { registerAuthTools } from "./tools/auth";
import { registerEventTools } from "./tools/events";
import { registerRealtimeTools } from "./tools/realtime";
import { registerReportTools } from "./tools/reports";
import { registerSessionTools } from "./tools/sessions";
import { registerShareTools } from "./tools/shares";
import { registerStatsTools } from "./tools/stats";
import { registerTeamTools } from "./tools/teams";
import { registerUserTools } from "./tools/users";
import { registerWebsiteTools } from "./tools/websites";

export const SERVER_VERSION = "1.0.0";

export const SERVER_INSTRUCTIONS = `Umami Analytics MCP server for querying website analytics from self-hosted or cloud Umami instances.

## Safety Modes
- **UMAMI_READONLY=true**: Only read operations are available (list, get, stats)
- **UMAMI_REQUIRE_CONFIRM=true**: Destructive operations (delete, reset) require confirm: true parameter

## Authentication
- Supports token-based auth (UMAMI_TOKEN) or username/password (UMAMI_USERNAME + UMAMI_PASSWORD)
- Token is obtained automatically via /api/auth/login if using credentials

## Response Format
- List operations return **summaries** (id, name, domain/type) for token efficiency
- Get operations return **full details** with \`_actions\` hints for next steps
- [WRITE] tools modify state (create, update)
- [DESTRUCTIVE] tools may cause data loss (delete, reset)`;

/**
 * Build a fully-registered Umami MCP server for a given config.
 * Transport-agnostic: the caller attaches stdio / Streamable HTTP / etc.
 */
export function buildServer(config: Config): McpServer {
	const client = new UmamiClient(config);

	const server = new McpServer(
		{ name: "umami-mcp-remote", version: SERVER_VERSION },
		{ instructions: SERVER_INSTRUCTIONS },
	);

	registerAuthTools(server, client);
	registerWebsiteTools(server, client, config);
	registerStatsTools(server, client);
	registerRealtimeTools(server, client);
	registerSessionTools(server, client);
	registerEventTools(server, client, config);
	registerUserTools(server, client, config);
	registerTeamTools(server, client, config);
	registerReportTools(server, client, config);
	registerShareTools(server, client, config);

	registerResources(server, client);
	registerPrompts(server);

	return server;
}
