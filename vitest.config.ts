import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Pure TypeScript only. The domain logic in `packages/shared` and the socket
    // handlers in `server` both run under plain Node with no DOM and no React
    // Native runtime, so no environment shim is needed.
    environment: "node",
    include: ["packages/*/src/**/*.test.ts", "server/src/**/*.test.ts"],
  },
});
