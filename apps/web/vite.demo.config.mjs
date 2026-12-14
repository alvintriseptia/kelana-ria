import { join } from "node:path";
import { defineConfig } from "vite";

// Append the standalone demo without changing the catalog's chunks, manifest or offline shell.
export default defineConfig({
  build: {
    emptyOutDir: false,
    copyPublicDir: false,
    sourcemap: "hidden",
    rolldownOptions: { input: join(import.meta.dirname, "demo.html") },
  },
});
