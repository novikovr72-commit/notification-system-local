import path from "node:path";
import { defineConfig, loadEnv } from "vite";
import react from "@vitejs/plugin-react";

const shellRoot = path.resolve(__dirname);

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "");
  const port = Number(env.VITE_NOTIFICATION_LOCAL_UI_PORT || env.VITE_NOTIFICATION_BUILDER_UI_PORT || 5291) || 5291;
  const devApiProxy = env.VITE_DEV_API_PROXY === "true";
  const devApiProxyTarget = String(env.VITE_DEV_API_PROXY_TARGET || "http://127.0.0.1:3022").replace(/\/+$/, "");
  const apiProxyConfig = devApiProxy
    ? {
        proxy: {
          "/api": {
            target: devApiProxyTarget,
            changeOrigin: true
          }
        }
      }
    : {};

  return {
    plugins: [react()],
    root: shellRoot,
    envDir: shellRoot,
    base: mode === "monolith" ? "./" : "/",
    resolve: {
      dedupe: ["react", "react-dom"],
      alias: {
        "@nlmk/ds-2.0/styles.css": path.resolve(
          shellRoot,
          "node_modules/@nlmk/ds-2.0/lib/css/main.css"
        ),
        // Подкомпонент не экспортируется из package exports; нужен для ячеек фильтра как на claims.
        "@nlmk/ds-2.0/FilterInput": path.resolve(
          shellRoot,
          "node_modules/@nlmk/ds-2.0/lib/Filter/subcomponents/FilterInput/index.js"
        )
      }
    },
    server: {
      host: true,
      port,
      strictPort: false,
      fs: {
        allow: [shellRoot]
      },
      ...apiProxyConfig
    },
    preview: {
      host: true,
      port,
      strictPort: false,
      ...apiProxyConfig
    }
  };
});
