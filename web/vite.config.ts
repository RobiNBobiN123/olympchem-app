import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { olympChemApiPlugin } from "./server/apiPlugin.mjs";

export default defineConfig(({ command }) => ({
  plugins: [react(), olympChemApiPlugin()],
  base: command === "serve" ? "/" : "./",
  server: {
    port: 5173,
    host: true,
    allowedHosts: true,
    watch: {
      ignored: ["**/data_store/**", "**/server_data/**"],
    },
  },
}));
