import { join } from "node:path";
import { defineConfig } from "vite";

// Append the full-screen game and standalone demo without changing the catalog's chunks, manifest or offline shell.
export default defineConfig({
  build: {
    emptyOutDir: false,
    copyPublicDir: false,
    sourcemap: "hidden",
    rolldownOptions: { input: ["demo.html", "play.html"].map(page => join(import.meta.dirname, page)) },
  },
});
