import { defineConfig } from "tsup";

export default defineConfig({
  entry: { cli: "src/index.ts" },
  format: ["esm"],
  target: "node20",
  platform: "node",
  clean: true,
  // Bundle the core engine so the published CLI has no workspace dependency.
  noExternal: ["@morblet/core"],
  banner: { js: "#!/usr/bin/env node" },
});
