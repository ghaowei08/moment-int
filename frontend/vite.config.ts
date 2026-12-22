import react from "@vitejs/plugin-react";
import { defineConfig, loadEnv } from "vite";

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, process.cwd(), "BACKEND_");
  const proxy = {
    "/api": {
      target: env.BACKEND_ORIGIN || "http://127.0.0.1:3000",
      changeOrigin: true,
      rewrite: (path: string) => path.replace(/^\/api/, ""),
    },
  };
  return { plugins: [react()], server: { proxy }, preview: { proxy } };
});
