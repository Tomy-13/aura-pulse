import { defineConfig, searchForWorkspaceRoot } from "vite";
import vue from "@vitejs/plugin-vue";
import { resolve } from "node:path";

const target = process.env.API_TARGET || "http://127.0.0.1:3001";
const cacheDir = process.env.API_TARGET
  ? "/tmp/aura-vite-" + Buffer.from(target).toString("base64url")
  : resolve("node_modules/.vite");
export default defineConfig({
  plugins: [vue()],
  cacheDir,
  optimizeDeps: {
    include: [
      "@lucide/vue",
      "globe.gl",
      "three",
      "three/addons/controls/OrbitControls.js",
      "satellite.js",
      "astronomy-engine",
    ],
    // MapLibre carga su worker con new URL(..., import.meta.url): el preempaquetado de
    // Vite rompe esa ruta en desarrollo, así que se sirve tal cual desde node_modules.
    exclude: ["maplibre-gl"],
  },
  server: {
    fs: { allow: [searchForWorkspaceRoot(process.cwd()), cacheDir] },
    // xfwd: Rails recibe la IP del cliente (X-Forwarded-For) y limita por usuario, no por proxy.
    proxy: { "/api": { target, xfwd: true } },
  },
});
