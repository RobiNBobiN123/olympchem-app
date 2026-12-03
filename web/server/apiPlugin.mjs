import { createApiMiddleware, loadKeysStore, ROOT_ADMIN_KEY } from "./apiCore.mjs";

export { ROOT_ADMIN_KEY };

export function olympChemApiPlugin() {
  return {
    name: "olympchem-api-plugin",
    configureServer(server) {
      loadKeysStore();
      server.middlewares.use(createApiMiddleware());
    },
    configurePreviewServer(server) {
      loadKeysStore();
      server.middlewares.use(createApiMiddleware());
    },
  };
}
