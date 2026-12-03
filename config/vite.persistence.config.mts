import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export default defineConfig({
  build: {
    target: "node24",
    outDir: path.join(projectRoot, "out/desktop/persistence"),
    emptyOutDir: true,
    sourcemap: true,
    minify: false,
    lib: {
      entry: path.join(projectRoot, "apps/desktop/persistence/src/index.ts"),
      formats: ["cjs"],
      fileName: () => "index.js",
    },
    rollupOptions: {
      external: [/^node:/],
    },
  },
});
