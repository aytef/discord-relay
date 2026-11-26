import tailwindcss from "@tailwindcss/vite";
import react from "@vitejs/plugin-react";
import path from "node:path";
import { defineConfig } from "vite";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
  // Port muss zu devUrl in tauri.conf.json passen
  server: { port: 1420, strictPort: true },
  clearScreen: false,
  build: { outDir: "dist", sourcemap: false },
});
