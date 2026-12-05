import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";

export default defineConfig({
  base: "./",
  plugins: [react()],
  server: {
    port: 5173,
    proxy: {
      // Ảnh Docs trong wwwroot API
      "/uploads": {
        target: "http://localhost:5291",
        changeOrigin: true,
      },
    },
  },
});
