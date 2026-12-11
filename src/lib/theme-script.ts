export type ThemeScriptOptions = {
  /** localStorage-Schlüssel für "light" | "dark" | "system" */
  storageKey?: string
  /** localStorage-Schlüssel für den Akzent; das fertige CSS liegt unter `${accentStorageKey}-css` */
  accentStorageKey?: string
  defaultTheme?: "light" | "dark" | "system"
}

export const THEME_STORAGE_KEY = "byteforge-theme"
export const ACCENT_STORAGE_KEY = "byteforge-accent"
export const ACCENT_STYLE_ID = "byteforge-accent"

/**
 * Inhalt für ein `<script>` im `<head>`, vor dem CSS: setzt `.light`/`.dark` und den Akzent,
 * bevor die Seite gezeichnet wird. Ohne das Skript blitzt beim Laden kurz das falsche Design auf.
 *
 *   <script>{getThemeScript()}</script>   // bzw. per Vite-Plugin in index.html
 */
export function getThemeScript({
  storageKey = THEME_STORAGE_KEY,
  accentStorageKey = ACCENT_STORAGE_KEY,
  defaultTheme = "system",
}: ThemeScriptOptions = {}) {
  const args = JSON.stringify([storageKey, `${accentStorageKey}-css`, defaultTheme, ACCENT_STYLE_ID])
  return `(${init.toString()}).apply(null, ${args})`
}

function init(storageKey: string, accentCssKey: string, defaultTheme: string, styleId: string) {
  try {
    const root = document.documentElement
    const stored = localStorage.getItem(storageKey) || defaultTheme
    const dark =
      stored === "dark" ||
      (stored === "system" && matchMedia("(prefers-color-scheme: dark)").matches)
    root.classList.add(dark ? "dark" : "light")
    root.style.colorScheme = dark ? "dark" : "light"
    const css = localStorage.getItem(accentCssKey)
    if (css) {
      const style = document.createElement("style")
      style.id = styleId
      style.textContent = css
      document.head.appendChild(style)
    }
  } catch {
    /* localStorage gesperrt: dann eben ohne */
  }
}
