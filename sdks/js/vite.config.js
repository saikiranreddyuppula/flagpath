import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  build: {
    lib: {
      entry: resolve(process.cwd(), "src/browser.js"),
      formats: ["es"],
      fileName: "index.browser",
    },
    outDir: "dist",
    emptyOutDir: false,
  },
  test: {
    environment: "node",
    globals: false,
    include: ["tests/**/*.test.js"],
  },
});
