import { defineConfig } from "vite";
import vue from "@vitejs/plugin-vue";
export default defineConfig({
  plugins: [vue()],
  cacheDir: process.env.API_TARGET ? "/tmp/aura-vite" : "node_modules/.vite",
  server: {
    proxy: { "/api": process.env.API_TARGET || "http://127.0.0.1:3001" },
  },
});
