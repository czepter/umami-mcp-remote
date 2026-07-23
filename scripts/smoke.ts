// Parity smoke test: builds the server via the extracted buildServer() and lists
// its tools/resources/prompts over an in-memory transport. No live Umami needed —
// listing does not call the API. Proves the extraction registers the full surface.
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { InMemoryTransport } from "@modelcontextprotocol/sdk/inMemory.js";
import { buildServer } from "../vendor/umami-mcp/src/buildServer";
import { buildConfig } from "../src/config";

const config = buildConfig({
	umamiApiUrl: "https://umami.example.com",
	umamiToken: "dummy-token-for-listing",
});

const server = buildServer(config);
const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
await server.connect(serverTransport);

const client = new Client({ name: "smoke", version: "0" });
await client.connect(clientTransport);

const tools = await client.listTools();
const resources = await client.listResources();
const prompts = await client.listPrompts();

console.log(`tools: ${tools.tools.length}`);
console.log(`resources: ${resources.resources.length}`);
console.log(`prompts: ${prompts.prompts.length}`);
console.log("sample tools:", tools.tools.slice(0, 5).map((t) => t.name).join(", "));

await client.close();
await server.close();

if (tools.tools.length < 50) {
	console.error("FAIL: expected ~62 tools");
	process.exit(1);
}
console.log("OK");
