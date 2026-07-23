import { defineConfig } from "tsup";

// Bundle each entrypoint (esbuild). Vendored src uses extensionless imports,
// which esbuild resolves — no need to rewrite the vendored tree.
export default defineConfig({
  entry: ["src/stdio.ts", "src/http.ts"],
  format: ["esm"],
  target: "node20",
  platform: "node",
  clean: true,
  splitting: false,
  // SDK + zod stay external; everything under src/ and vendor/ is bundled in.
  external: ["@modelcontextprotocol/sdk", "zod"],
});
