import { defineConfig } from "tsup";

// One self-contained file (no node_modules needed) that the website serves for download.
export default defineConfig({
  entry: { morblet: "src/index.ts" },
  outDir: "dist-standalone",
  outExtension: () => ({ js: ".mjs" }),
  format: ["esm"],
  target: "node20",
  platform: "node",
  clean: true,
  minify: false,
  splitting: false,
  noExternal: [/.*/],
  banner: { js: "#!/usr/bin/env node\nimport { createRequire as __hfCreateRequire } from 'node:module';\nconst require = __hfCreateRequire(import.meta.url);" },
});
