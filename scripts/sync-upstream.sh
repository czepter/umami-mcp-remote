#!/usr/bin/env bash
# Resync the vendored upstream (0xtlt/umami-mcp) to a given commit/ref.
# Our only change inside the vendored tree is buildServer.ts, which is preserved.
#
# Usage: scripts/sync-upstream.sh [ref]   (default: main)
set -euo pipefail

REF="${1:-main}"
REPO="https://github.com/0xtlt/umami-mcp.git"
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
VENDOR="$ROOT/vendor/umami-mcp"
TMP="$(mktemp -d)"
trap 'rm -rf "$TMP"' EXIT

git clone --depth 1 --branch "$REF" "$REPO" "$TMP" 2>/dev/null \
  || git clone "$REPO" "$TMP" && git -C "$TMP" checkout "$REF"

SHA="$(git -C "$TMP" rev-parse HEAD)"

# Preserve our patch, replace the rest of src/, restore patch.
PATCH="$VENDOR/src/buildServer.ts"
cp "$PATCH" "$TMP/buildServer.ts.keep"
rm -rf "$VENDOR/src"
cp -R "$TMP/src" "$VENDOR/src"
cp "$TMP/buildServer.ts.keep" "$VENDOR/src/buildServer.ts"
cp "$TMP/LICENSE" "$VENDOR/LICENSE"
echo "$SHA" > "$VENDOR/VENDOR_REV"

echo "Vendored 0xtlt/umami-mcp @ $SHA"
echo "Now run: npm run typecheck && npx tsx scripts/smoke.ts"
