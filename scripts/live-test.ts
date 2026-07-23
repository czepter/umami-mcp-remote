// Live end-to-end test against a REAL Umami instance THROUGH the deployed worker.
// Reads .env (UMAMI_API_URL / UMAMI_USERNAME / UMAMI_PASSWORD), sends them as
// per-request headers, exercises real tool execution (list -> stats -> active).
import { readFileSync } from "node:fs";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

function parseEnv(path: string): Record<string, string> {
	const out: Record<string, string> = {};
	for (const line of readFileSync(path, "utf8").split("\n")) {
		const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
		if (m) out[m[1]] = m[2].replace(/^["']|["']$/g, "");
	}
	return out;
}

const env = parseEnv(new URL("../.env", import.meta.url).pathname);
const url = process.env.MCP_URL ?? "https://umami-mcp-remote.czpt.de/mcp";

const transport = new StreamableHTTPClientTransport(new URL(url), {
	requestInit: {
		headers: {
			"x-umami-api-url": env.UMAMI_API_URL,
			"x-umami-username": env.UMAMI_USERNAME,
			"x-umami-password": env.UMAMI_PASSWORD,
		},
	},
});

const client = new Client({ name: "live-test", version: "0" });
await client.connect(transport);

const text = (r: { content?: Array<{ type: string; text?: string }> }) =>
	r.content?.filter((c) => c.type === "text").map((c) => c.text).join("\n") ?? "";

console.log(`instance: ${env.UMAMI_API_URL}`);

const sites = await client.callTool({ name: "umami_list_websites", arguments: {} });
const sitesText = text(sites);
console.log("=== list_websites ===");
console.log(sitesText.slice(0, 800));

// Pull a website id out of the response.
const idMatch = sitesText.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/);
if (!idMatch) {
	console.log("No website id found; stopping after list.");
	await client.close();
	process.exit(0);
}
const websiteId = idMatch[0];
const endAt = Date.now();
const startAt = endAt - 7 * 24 * 60 * 60 * 1000;

console.log(`\n=== get_website_stats (${websiteId}, last 7d) ===`);
const stats = await client.callTool({
	name: "umami_get_website_stats",
	arguments: { websiteId, startAt, endAt },
});
console.log(text(stats).slice(0, 800));

console.log(`\n=== get_website_active (${websiteId}) ===`);
const active = await client.callTool({
	name: "umami_get_website_active",
	arguments: { websiteId },
});
console.log(text(active).slice(0, 400));

await client.close();
console.log("\nOK — live tool execution through the worker succeeded.");
