import path from "node:path"
import tailwindcss from "@tailwindcss/vite"
import react from "@vitejs/plugin-react"
import { defineConfig, type Plugin } from "vite"

import { getThemeScript } from "./src/lib/theme-script"

/** Design und Akzent schon im <head> setzen, damit nichts aufblitzt */
function themeScript(): Plugin {
  return {
    name: "theme-script",
    transformIndexHtml: () => [{ tag: "script", children: getThemeScript(), injectTo: "head-prepend" }],
  }
}

// Relative Pfade: die Seite liegt unter https://pages.bytefor.ge/aytef/discord-audio-relay/
export default defineConfig({
  base: "./",
  plugins: [react(), tailwindcss(), themeScript()],
  resolve: { alias: { "@": path.resolve(import.meta.dirname, "src") } },
})
