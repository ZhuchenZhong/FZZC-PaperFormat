import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import { fileURLToPath, URL } from "node:url";

const apiUrl =
  process.env.FZZC_PAPERFORMAT_DEV_API_URL ||
  process.env.AIBASE_DEV_API_URL ||
  "http://127.0.0.1:8000";

export default defineConfig({
  plugins: [react()],
  resolve: { alias: { "@": fileURLToPath(new URL("./src", import.meta.url)) } },
  server: {
    host: "127.0.0.1",
    port: 5173,
    proxy: {
      "/api": {
        target: apiUrl,
        changeOrigin: true,
      },
      "/downloads": {
        target: apiUrl,
        changeOrigin: true,
      },
    },
  },
});
