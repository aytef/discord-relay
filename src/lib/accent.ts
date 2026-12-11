export type AccentPreset = { name: string; label: string; value: string | null }

/** Vorgaben aus dem Design System. `null` = Standard-Akzent der Tokens. */
export const ACCENT_PRESETS: AccentPreset[] = [
  { name: "default", label: "Default", value: null },
  { name: "blue", label: "Blue", value: "#2563eb" },
  { name: "teal", label: "Teal", value: "#0d9488" },
  { name: "green", label: "Green", value: "#16a34a" },
  { name: "yellow", label: "Yellow", value: "#eab308" },
  { name: "orange", label: "Orange", value: "#d97757" },
  { name: "red", label: "Red", value: "#dc2626" },
  { name: "pink", label: "Pink", value: "#db2777" },
  { name: "gray", label: "Gray", value: "#6b7280" },
]

/** Standard-Akzent der Tokens (`--primary`), für Vorschauflächen */
export const DEFAULT_ACCENT = {
  light: "oklch(0.5 0.19 268)",
  dark: "oklch(0.72 0.15 268)",
} as const

export type Oklch = { l: number; c: number; h: number }
export type AccentMode = "light" | "dark"

const LIMITS = {
  light: { l: [0.42, 0.53], c: [0.05, 0.22] },
  dark: { l: [0.7, 0.82], c: [0, 0.17] },
} as const

const GRAY_BELOW = 0.02

const clamp = (v: number, min: number, max: number) => Math.min(max, Math.max(min, v))
const round = (v: number, digits = 3) => Number(v.toFixed(digits))

/* ------------------------------ Umrechnung ------------------------------ */

function srgbToLinear(c: number) {
  return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4
}

function rgbToOklch(r: number, g: number, b: number): Oklch {
  const [lr, lg, lb] = [r, g, b].map(srgbToLinear) as [number, number, number]
  const l = Math.cbrt(0.4122214708 * lr + 0.5363325363 * lg + 0.0514459929 * lb)
  const m = Math.cbrt(0.2119034982 * lr + 0.6806995451 * lg + 0.1073969566 * lb)
  const s = Math.cbrt(0.0883024619 * lr + 0.2817188376 * lg + 0.6299787005 * lb)
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s
  const h = (Math.atan2(B, A) * 180) / Math.PI
  return { l: L, c: Math.hypot(A, B), h: h < 0 ? h + 360 : h }
}

/** Lineares sRGB einer OKLCH-Farbe (Werte außerhalb 0–1 = nicht darstellbar) */
function oklchToLinearRgb({ l: L, c, h }: Oklch): [number, number, number] {
  const rad = (h * Math.PI) / 180
  const A = c * Math.cos(rad)
  const B = c * Math.sin(rad)
  const l = (L + 0.3963377774 * A + 0.2158037573 * B) ** 3
  const m = (L - 0.1055613458 * A - 0.0638541728 * B) ** 3
  const s = (L - 0.0894841775 * A - 1.291485548 * B) ** 3
  return [
    4.0767416621 * l - 3.3077115913 * m + 0.2309699292 * s,
    -1.2684380046 * l + 2.6097574011 * m - 0.3413193965 * s,
    -0.0041960863 * l - 0.7034186147 * m + 1.707614701 * s,
  ]
}

function inGamut(color: Oklch) {
  const eps = 1e-4
  return oklchToLinearRgb(color).every((v) => v >= -eps && v <= 1 + eps)
}

/**
 * Liest `#rgb`, `#rrggbb` (Alpha wird ignoriert) und `oklch(L C H)` mit L als Zahl oder Prozent.
 * Gibt `null` zurück, wenn der Wert nicht lesbar ist.
 */
export function parseAccent(value: string): Oklch | null {
  const v = value.trim().toLowerCase()

  const hex = v.match(/^#([\da-f]{3,4}|[\da-f]{6}|[\da-f]{8})$/)
  if (hex) {
    let digits = hex[1]!
    if (digits.length <= 4) digits = [...digits].map((d) => d + d).join("")
    const [r, g, b] = [0, 2, 4].map((i) => parseInt(digits.slice(i, i + 2), 16) / 255)
    return rgbToOklch(r!, g!, b!)
  }

  const fn = v.match(/^oklch\(\s*([\d.]+)(%?)\s+([\d.]+)\s+([\d.]+)(?:deg)?\s*(?:\/[^)]*)?\)$/)
  if (fn) {
    const l = Number(fn[1]) / (fn[2] ? 100 : 1)
    const c = Number(fn[3])
    const h = Number(fn[4])
    if ([l, c, h].some(Number.isNaN)) return null
    return { l, c, h }
  }

  return null
}

/** Die Akzentfarbe für ein Design, nach den Grenzen oben */
export function fitAccent(color: Oklch, mode: AccentMode): Oklch {
  const limits = LIMITS[mode]
  const l = clamp(color.l, limits.l[0], limits.l[1])
  if (color.c < GRAY_BELOW) return { l, c: 0, h: 0 }

  let c = clamp(color.c, limits.c[0], limits.c[1])
  while (c > 0 && !inGamut({ l, c, h: color.h })) c = Math.max(0, c - 0.005)
  return { l, c, h: color.h }
}

const css = ({ l, c, h }: Oklch) => `oklch(${round(l)} ${round(c)} ${round(h, 1)})`

/**
 * Die CSS-Variablen, die der Akzent in einem Design überschreibt:
 * primary, ring (der Akzent), primary-foreground sowie die getönte Fläche accent.
 */
export function accentVars(value: string, mode: AccentMode): Record<string, string> | null {
  const parsed = parseAccent(value)
  if (!parsed) return null

  const fit = fitAccent(parsed, mode)
  const { c, h } = fit
  const tint = (l: number, max: number) => css({ l, c: Math.min(c, max), h })

  return mode === "light"
    ? {
        "--primary": css(fit),
        "--ring": css(fit),
        "--primary-foreground": "oklch(0.99 0 0)",
        "--accent": tint(0.93, 0.025),
        "--accent-foreground": tint(0.25, 0.03),
      }
    : {
        "--primary": css(fit),
        "--ring": css(fit),
        "--primary-foreground": tint(0.16, 0.01),
        "--accent": tint(0.26, 0.04),
        "--accent-foreground": tint(0.93, 0.01),
      }
}

/**
 * Ein Stylesheet für beide Designs. Die Selektoren sind spezifischer als die der Tokens
 * (`:root`, `:root.dark`), damit sie gewinnen, egal in welcher Reihenfolge das CSS lädt.
 */
export function accentStylesheet(value: string | null): string {
  if (!value) return ""
  const light = accentVars(value, "light")
  const dark = accentVars(value, "dark")
  if (!light || !dark) return ""
  const block = (vars: Record<string, string>) =>
    Object.entries(vars)
      .map(([k, v]) => `${k}: ${v};`)
      .join(" ")
  return `html:root:not(.dark) { ${block(light)} }\nhtml:root.dark { ${block(dark)} }`
}
