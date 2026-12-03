import path from "node:path";
import { fileURLToPath } from "node:url";
import { defineConfig } from "vitest/config";

const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

export default defineConfig({
  root: projectRoot,
  test: {
    projects: [
      path.join(projectRoot, "config/vite.renderer.config.mts"),
      {
        test: {
          name: "ipc",
          environment: "node",
          include: ["tests/ipc/**/*.test.ts"],
          restoreMocks: true,
        },
      },
      {
        resolve: {
          alias: {
            "@lobbycontrol/persistence": path.join(
              projectRoot,
              "packages/persistence/src/index.ts",
            ),
          },
        },
        test: {
          name: "persistence",
          environment: "node",
          include: ["tests/persistence/**/*.test.ts"],
          testTimeout: 30_000,
          hookTimeout: 30_000,
          pool: "forks",
          fileParallelism: false,
        },
      },
      {
        resolve: {
          alias: {
            "@lobbycontrol/identity": path.join(projectRoot, "packages/identity/src/index.ts"),
            "@lobbycontrol/contracts": path.join(projectRoot, "packages/contracts/src/index.ts"),
          },
        },
        test: {
          name: "identity",
          environment: "node",
          include: ["tests/identity/**/*.test.ts"],
          testTimeout: 15_000,
          hookTimeout: 15_000,
          pool: "forks",
          fileParallelism: false,
        },
      },
      {
        resolve: {
          alias: {
            "@lobbycontrol/publication": path.join(
              projectRoot,
              "packages/publication/src/index.ts",
            ),
          },
        },
        test: {
          name: "publication",
          environment: "node",
          include: ["tests/publication/**/*.test.ts"],
          pool: "threads",
          fileParallelism: false,
        },
      },
      {
        resolve: {
          alias: {
            "@lobbycontrol/application": path.join(
              projectRoot,
              "packages/application/src/index.ts",
            ),
            "@lobbycontrol/persistence": path.join(
              projectRoot,
              "packages/persistence/src/index.ts",
            ),
          },
        },
        test: {
          name: "application",
          environment: "node",
          include: ["tests/application/**/*.test.ts"],
          fileParallelism: false,
        },
      },
    ],
  },
});
