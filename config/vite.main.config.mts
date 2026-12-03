import path from "node:path";
import { builtinModules } from "node:module";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vite";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const nodeBuiltins = [...builtinModules, ...builtinModules.map((name) => `node:${name}`)];

export default defineConfig({
  build: {
    target: "node24",
    outDir: path.join(projectRoot, "out/desktop/main"),
    emptyOutDir: true,
    sourcemap: true,
    minify: false,
    lib: {
      entry: path.join(projectRoot, "apps/desktop/main/src/index.ts"),
      formats: ["cjs"],
      fileName: () => "index.js",
    },
    rollupOptions: {
      external: ["electron", ...nodeBuiltins],
    },
  },
});
