import { defineConfig, type Plugin } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import path from "path";

const host = process.env.TAURI_DEV_HOST;

/**
 * Components and styles hot-swap in place. Anything else in src (services,
 * stores, routing) may already be running as a timer or listener that would
 * keep the old code, so a change there reloads the window instead.
 */
function reloadOnLogicChange(): Plugin {
  const src = path.resolve(__dirname, "src") + path.sep;
  return {
    name: "velo-reload-on-logic-change",
    handleHotUpdate({ file, server }) {
      if (!file.startsWith(src) || /\.(tsx|css)$/.test(file) || /\.test\.ts$/.test(file)) return;
      server.ws.send({ type: "full-reload" });
      return [];
    },
  };
}

export default defineConfig({
  plugins: [react(), tailwindcss(), reloadOnLogicChange()],
  resolve: {
    alias: {
      "@": path.resolve(__dirname, "./src"),
    },
  },
  build: {
    rollupOptions: {
      input: {
        main: path.resolve(__dirname, "index.html"),
        splashscreen: path.resolve(__dirname, "splashscreen.html"),
      },
    },
  },
  clearScreen: false,
  server: {
    port: 1420,
    strictPort: true,
    host: host || false,
    hmr: host
      ? {
          protocol: "ws",
          host,
          port: 1421,
        }
      : undefined,
    watch: {
      ignored: ["**/src-tauri/**"],
    },
  },
});
