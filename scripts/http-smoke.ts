// End-to-end HTTP wedge test: connects a real Streamable-HTTP MCP client to the
// running Node host, passing Umami credentials as per-request headers (multi-tenant
// path). Lists tools to prove the remote transport + per-request buildServer works.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";

const base = process.env.MCP_URL ?? "http://127.0.0.1:3000/mcp";

const transport = new StreamableHTTPClientTransport(new URL(base), {
	requestInit: {
		headers: {
			"x-umami-api-url": "https://umami.example.com",
			"x-umami-token": "dummy-token-for-listing",
		},
	},
});

const client = new Client({ name: "http-smoke", version: "0" });
await client.connect(transport);
const tools = await client.listTools();
console.log(`http tools: ${tools.tools.length}`);
await client.close();
if (tools.tools.length < 50) {
	console.error("FAIL");
	process.exit(1);
}
console.log("OK");
