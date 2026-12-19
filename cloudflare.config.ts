import { bindings, defineConfig, exports } from "cf/config";

export default defineConfig({
  worker: {
    name: "two-player-chess",
    compatibilityDate: "2026-02-01",
    entrypoint: "src/worker.js",
    assets: {
      runWorkerFirst: ["/api/*"],
    },
    env: {
      GAMES: bindings.durableObject({
        // Preserve the existing production Game namespace and binding.
        worker: "two-player-chess",
        exportName: "Game",
      }),
      LIMIT: bindings.rateLimit({
        namespace: "1001",
        simple: {
          limit: 60,
          period: 60,
        },
      }),
    },
    exports: {
      Game: exports.durableObject({
        storage: "sqlite",
      }),
    },
  },
});
