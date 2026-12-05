// Eigene Akzentfarbe (rein, ohne Importe, damit `bun test` den Kontrast prüfen kann).
// Gewählt wird Farbton und Sättigung; die Helligkeit legt jedes Design selbst fest, sonst wären z. B. Gelb auf Hell
// oder Dunkelblau auf Dunkel nicht lesbar.
export type Oklch = { l: number; c: number; h: number };

export const DEFAULT_ACCENT = "#6a4fd0"; // nur für die Anzeige: ohne eigene Wahl gelten die Werte aus index.css
/** `id`: the name is accent.<id> in the language files. */
export const PRESETS: { id: string; hex: string | null }[] = [
  { id: "purple", hex: null }, { id: "blue", hex: "#2563eb" }, { id: "teal", hex: "#0d9488" }, { id: "green", hex: "#16a34a" },
  { id: "yellow", hex: "#eab308" }, { id: "orange", hex: "#d97757" }, { id: "red", hex: "#dc2626" }, { id: "pink", hex: "#db2777" }, { id: "grey", hex: "#6b7280" },
];

export const isHex = (v: unknown): v is string => typeof v === "string" && /^#[0-9a-f]{6}$/i.test(v);

const linear = (v: number) => (v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4);

export function hexToOklch(hex: string): Oklch {
  const [r, g, b] = [1, 3, 5].map((i) => linear(parseInt(hex.slice(i, i + 2), 16) / 255)) as [number, number, number];
  const l = Math.cbrt(0.4122214708 * r + 0.5363325363 * g + 0.0514459929 * b);
  const m = Math.cbrt(0.2119034982 * r + 0.6806995451 * g + 0.1073969566 * b);
  const s = Math.cbrt(0.0883024619 * r + 0.2817188376 * g + 0.6299787005 * b);
  const L = 0.2104542553 * l + 0.793617785 * m - 0.0040720468 * s;
  const A = 1.9779984951 * l - 2.428592205 * m + 0.4505937099 * s;
  const B = 0.0259040371 * l + 0.7827717662 * m - 0.808675766 * s;
  return { l: L, c: Math.hypot(A, B), h: ((Math.atan2(B, A) * 180) / Math.PI + 360) % 360 };
}

/** Lineares sRGB, ungekappt: Werte außerhalb 0…1 heißen „nicht darstellbar“. */
export function oklchToRgb({ l, c, h }: Oklch): [number, number, number] {
  const a = c * Math.cos((h * Math.PI) / 180), b = c * Math.sin((h * Math.PI) / 180);
  const L = (l + 0.3963377774 * a + 0.2158037573 * b) ** 3, M = (l - 0.1055613458 * a - 0.0638541728 * b) ** 3, S = (l - 0.0894841775 * a - 1.291485548 * b) ** 3;
  return [4.0767416621 * L - 3.3077115913 * M + 0.2309699292 * S, -1.2684380046 * L + 2.6097574011 * M - 0.3413193965 * S, -0.0041960863 * L - 0.7034186147 * M + 1.707614701 * S];
}

/** Sättigung so weit zurücknehmen, bis der Bildschirm die Farbe zeigen kann (sonst kappt jeder Browser anders). */
function inGamut(color: Oklch): Oklch {
  let c = color.c;
  while (c > 0 && oklchToRgb({ ...color, c }).some((v) => v < -0.0005 || v > 1.0005)) c -= 0.004;
  return { ...color, c: Math.max(0, c) };
}

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));
export function accentColors(hex: string) {
  const { c, h } = hexToOklch(hex), l = hexToOklch(hex).l;
  // Grautöne haben keinen verlässlichen Farbton: bleiben sie grau, entsteht kein Zufallsstich
  const sat = c < 0.02 ? c : clamp(c, 0.05, 0.22);
  return { light: inGamut({ l: clamp(l, 0.42, 0.53), c: sat, h }), dark: inGamut({ l: clamp(l, 0.7, 0.82), c: Math.min(sat, 0.17), h }) };
}

export const css = ({ l, c, h }: Oklch) => `oklch(${l.toFixed(3)} ${c.toFixed(3)} ${h.toFixed(1)})`;

/** Stylesheet, das die Akzent-Variablen beider Designs überschreibt. */
export function accentSheet(hex: string): string {
  const { light, dark } = accentColors(hex);
  const vars = (p: Oklch, fg: string, soft: number, softFg: number) => {
    const tint = Math.min(p.c, soft === 0.95 ? 0.015 : 0.03);
    return `--primary: ${css(p)}; --ring: ${css(p)}; --primary-foreground: ${fg}; --accent: ${css({ l: soft, c: tint, h: p.h })}; --accent-foreground: ${css({ l: softFg, c: Math.min(p.c, 0.02), h: p.h })};`;
  };
  return `:root:root { ${vars(light, "oklch(0.99 0 0)", 0.95, 0.25)} }\n:root.dark { ${vars(dark, `oklch(0.16 0.01 ${dark.h.toFixed(1)})`, 0.25, 0.92)} }`;
}
