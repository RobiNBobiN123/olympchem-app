import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { olympChemApiPlugin } from "./server/apiPlugin.mjs";

export default defineConfig(({ command }) => ({
  plugins: [react(), olympChemApiPlugin()],
  base: command === "serve" ? "/" : "./",
  build: {
    target: ["es2020", "safari14"],
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/openchemlib")) return "openchemlib";
          if (id.includes("node_modules/katex")) return "katex";
          if (id.includes("node_modules/react") || id.includes("node_modules/scheduler")) {
            return "react-vendor";
          }
          if (id.includes("node_modules/lucide-react")) return "icons";
        },
      },
    },
  },
  server: {
    port: 5173,
    host: true,
    allowedHosts: true,
    watch: {
      ignored: ["**/data_store/**", "**/server_data/**"],
    },
  },
}));
