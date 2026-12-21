import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["scripts/**/*.test.mjs"],
    root: new URL("..", import.meta.url).pathname,
  },
});
