import { defineConfig } from "vitest/config";

// The e2e tests run a real anvil node and scrypt vault encryption; both are slow on a busy machine.
export default defineConfig({
  test: { testTimeout: 30_000, hookTimeout: 60_000 },
});
