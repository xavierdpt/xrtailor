import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

export default defineConfig({
  base: "./", // GitHub Pages serves the site from a subfolder
  plugins: [react()],
  worker: { format: "es" },
  build: { target: "es2024", chunkSizeWarningLimit: 1200 },
});
