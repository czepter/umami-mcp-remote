# umami-mcp-remote

**Remote-deployable MCP server for [Umami Analytics](https://umami.is).** Serves Umami's analytics over **Streamable HTTP** — multi-tenant, one deployment for many users/instances — plus a **stdio** entrypoint for local use.

It is a thin wrapper around [`0xtlt/umami-mcp`](https://github.com/0xtlt/umami-mcp) by Thomas Tastet (MIT). All **64 tools, 3 resources, 4 prompts** come from that upstream project, vendored unchanged. This repo adds only the transport/hosting layer upstream lacks: HTTP transport, per-request credentials, Node + Cloudflare Worker hosts. See [`NOTICE`](./NOTICE).

## Why this exists

Upstream `umami-mcp` is stdio-only: it runs as a local process with one set of credentials in env vars. `umami-mcp-remote` exposes the same server over HTTP so it works with hosted/web MCP clients and can serve **many** Umami credentials from a single deployment — credentials arrive **per request** as headers instead of being baked into the process.

## Transports & hosts

| Entrypoint | Host | Use |
|---|---|---|
| `src/stdio.ts` (`umami-mcp-remote`) | local process | parity with upstream; local clients |
| `src/http.ts` (`umami-mcp-remote-http`) | any Node / Docker | remote Streamable HTTP |
| `src/worker.ts` | Cloudflare Workers | remote Streamable HTTP at the edge |

## Auth (Umami v3.2 aware)

Umami v3.2 self-hosted **removed the API-key settings page** — the only programmatic path is username/password → `POST /api/auth/login` → bearer. Upstream's client already handles this (caches the token, re-auths on 401). Umami Cloud uses a dashboard API key.

Supply credentials two ways:

- **Per request (multi-tenant, HTTP):** headers
  - `X-Umami-Api-Url: https://umami.example.com`
  - `X-Umami-Token: <token>` **or** `X-Umami-Username` + `X-Umami-Password`
  - optional `X-Umami-Readonly: true`, `X-Umami-Require-Confirm: true`
- **Deployment env (single-tenant fallback):** `UMAMI_API_URL`, `UMAMI_TOKEN` (or `UMAMI_USERNAME`+`UMAMI_PASSWORD`), `UMAMI_READONLY`, `UMAMI_REQUIRE_CONFIRM`, `UMAMI_TIMEOUT`, `DEBUG`.

Headers override env. Endpoint: `POST /mcp`. Health: `GET /health`.

## Multiple Umami instances (multi-tenant)

One deployment serves any number of instances — there is nothing to configure server-side. Each request carries its own instance via headers, and the worker builds a fresh client+server per request, so sessions are isolated. To target N instances, add N client entries (via [`mcp-remote`](https://www.npmjs.com/package/mcp-remote), which forwards `--header` values), each with its own credentials:

```json
{
  "mcpServers": {
    "umami-a": {
      "command": "npx",
      "args": ["mcp-remote", "https://umami-mcp-remote.czpt.de/mcp",
        "--header", "X-Umami-Api-Url:https://umami-a.example.com",
        "--header", "X-Umami-Token:TOKEN_A"]
    },
    "umami-b": {
      "command": "npx",
      "args": ["mcp-remote", "https://umami-mcp-remote.czpt.de/mcp",
        "--header", "X-Umami-Api-Url:https://umami-b.example.com",
        "--header", "X-Umami-Username:admin",
        "--header", "X-Umami-Password:PW_B"]
    }
  }
}
```

Do **not** set `UMAMI_API_URL`/`UMAMI_TOKEN` as worker vars if you want pure per-request tenancy — those are only a single-tenant fallback (headers still override them, but leaving them unset keeps the deployment credential-free).

> Header passthrough works with `mcp-remote`, MCP Inspector, and programmatic clients. Clients that speak only native remote MCP + OAuth (e.g. claude.ai's connector) can't send custom headers — those need an OAuth flow (see Limitations).

## Run

```bash
npm install

# local stdio (parity with upstream)
UMAMI_API_URL=https://umami.example.com UMAMI_TOKEN=xxx npm run dev:stdio

# remote HTTP host (multi-tenant)
npm run dev:http          # listens on :3000 (PORT/HOST configurable)

# build production bundles
npm run build             # -> dist/stdio.js, dist/http.js
```

### Docker (HTTP host)

```bash
docker build -t umami-mcp-remote .
docker run -p 3000:3000 umami-mcp-remote
```

### Cloudflare Workers

```bash
npx wrangler deploy       # uses wrangler.toml (nodejs_compat)
```

## Verify

```bash
npm run typecheck
npx tsx scripts/smoke.ts        # in-memory: lists 64 tools / 3 resources / 4 prompts
npm run dev:http &              # start HTTP host
npx tsx scripts/http-smoke.ts   # real Streamable-HTTP client, creds via headers
```

## Native connector (OAuth) — claude.ai etc.

Clients like claude.ai's custom connector speak OAuth, not custom headers. Bind a KV namespace and the worker becomes an **OAuth 2.1 authorization server** (PKCE, dynamic client registration, RFC 8414/9728 discovery) — the same pattern as hevy-mcp. Add it as a remote connector by URL; no client id/secret needed (DCR).

Flow: Claude opens the worker's `/authorize` page → user enters **Umami instance URL + username + password** → validated against that Umami → credentials stored **encrypted** in the KV-backed grant → Claude gets an OAuth token → `/mcp` calls resolve the grant per request. Multi-instance: every user/instance authorizes independently.

Enable it:

```bash
npx wrangler kv namespace create OAUTH_KV     # prints an id
# put the id into wrangler.toml under [[kv_namespaces]] binding="OAUTH_KV"
npx wrangler deploy
```

With `OAUTH_KV` bound the worker runs in OAuth mode; without it, header/env mode. Connector URL to give the client: `https://<your-worker>/mcp`.

## Limitations / roadmap

- Two auth paths: header/env (mcp-remote, Inspector) and OAuth (native connectors). OAuth requires the `OAUTH_KV` binding.
- OAuth grants store the Umami username/password (encrypted) and log in per request rather than caching the bearer across requests — correctness over a minor efficiency win. A future optimization could cache the token in the grant.
- HTTP runs in **stateless JSON mode** (`enableJsonResponse`, no session id) — no long-lived SSE/GET stream. Fine for request/response tool calls.

## Upstream sync

Vendored source lives in `vendor/umami-mcp/src/` at the commit in `vendor/umami-mcp/VENDOR_REV`. The only added file there is `buildServer.ts` (extracts upstream's inline server-assembly into a factory). To update:

```bash
scripts/sync-upstream.sh [ref]   # default: main
npm run typecheck && npx tsx scripts/smoke.ts
```

## License

MIT. Includes MIT-licensed code from `0xtlt/umami-mcp` (© Thomas Tastet). See [`LICENSE`](./LICENSE) and [`NOTICE`](./NOTICE).
