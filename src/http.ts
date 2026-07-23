#!/usr/bin/env node
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { handleMcp } from "./http-handler";

const PORT = Number.parseInt(process.env.PORT ?? "3000", 10);
const HOST = process.env.HOST ?? "0.0.0.0";

/** Collect a node request body into a Buffer (undefined for bodyless methods). */
function readBody(req: IncomingMessage): Promise<Buffer | undefined> {
	if (req.method === "GET" || req.method === "HEAD") return Promise.resolve(undefined);
	return new Promise((resolve, reject) => {
		const chunks: Buffer[] = [];
		req.on("data", (c) => chunks.push(c));
		req.on("end", () => resolve(chunks.length ? Buffer.concat(chunks) : undefined));
		req.on("error", reject);
	});
}

function toWebRequest(req: IncomingMessage, body: Buffer | undefined): Request {
	const url = `http://${req.headers.host ?? `${HOST}:${PORT}`}${req.url ?? "/"}`;
	const headers = new Headers();
	for (const [k, v] of Object.entries(req.headers)) {
		if (v === undefined) continue;
		for (const item of Array.isArray(v) ? v : [v]) headers.append(k, item);
	}
	return new Request(url, {
		method: req.method,
		headers,
		body: body ?? undefined,
	});
}

async function writeWebResponse(res: ServerResponse, response: Response): Promise<void> {
	res.statusCode = response.status;
	response.headers.forEach((value, key) => res.setHeader(key, value));
	if (!response.body) {
		res.end();
		return;
	}
	const reader = response.body.getReader();
	for (;;) {
		const { done, value } = await reader.read();
		if (done) break;
		res.write(Buffer.from(value));
	}
	res.end();
}

const server = createServer(async (req, res) => {
	try {
		const body = await readBody(req);
		const response = await handleMcp(toWebRequest(req, body), process.env);
		await writeWebResponse(res, response);
	} catch (error) {
		console.error("Request handling failed:", error);
		if (!res.headersSent) res.statusCode = 500;
		res.end(JSON.stringify({ error: "internal error" }));
	}
});

server.listen(PORT, HOST, () => {
	console.error(`umami-mcp-remote HTTP listening on http://${HOST}:${PORT}/mcp`);
});
