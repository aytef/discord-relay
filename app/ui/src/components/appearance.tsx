import { Check, Pipette } from "lucide-react";
import { Section } from "@/components/section";
import { Button } from "@/components/ui/button";
import { DEFAULT_ACCENT, PRESETS, accentColors, css } from "@/lib/accent";
import { THEMES, useAccent, useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

const swatch = "relative flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border outline-offset-2";

/** Design (hell, dunkel, System) und Akzentfarbe, wie unter „darstellung“ im harnessey. */
export function Appearance({ onDone }: { onDone: () => void }) {
  const { theme, setTheme } = useTheme();
  const { accent, setAccent } = useAccent();
  const own = accent !== null && !PRESETS.some((p) => p.hex === accent);
  return (
    <>
      <Section label="theme">
        <div role="radiogroup" aria-label="Theme" className="inline-flex overflow-hidden rounded-sm border font-mono text-xs">
          {THEMES.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={theme === t.id} onClick={() => setTheme(t.id)}
              className={cn("cursor-pointer px-4 py-1.5", theme === t.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{t.label}</button>
          ))}
        </div>
        <p className="mt-2 text-xs text-muted-foreground">„system“ folgt der Einstellung von Windows.</p>
      </Section>
      <Section label="akzentfarbe">
        <div role="radiogroup" aria-label="Akzentfarbe" className="flex flex-wrap items-center gap-3">
          {PRESETS.map((p) => {
            const on = accent === p.hex;
            return (
              <button key={p.name} type="button" role="radio" aria-checked={on} aria-label={p.name} title={p.name} onClick={() => setAccent(p.hex)}
                style={{ background: p.hex ? css(accentColors(p.hex).light) : DEFAULT_ACCENT }} className={cn(swatch, on && "outline-2 outline-primary")}>
                {on && <Check className="size-4 text-white" />}
              </button>
            );
          })}
          <label title="eigene farbe" className={cn(swatch, "overflow-hidden", own && "outline-2 outline-primary")} style={own ? { background: css(accentColors(accent).light) } : undefined}>
            <Pipette className={cn("size-4", own ? "text-white" : "text-muted-foreground")} />
            <input type="color" aria-label="Eigene Farbe wählen" value={accent ?? DEFAULT_ACCENT} onChange={(e) => setAccent(e.target.value)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
          </label>
        </div>
        <p className="mt-3 font-mono text-[11px] text-muted-foreground">gewählt: {accent === null ? "lila (standard)" : PRESETS.find((p) => p.hex === accent)?.name ?? accent}</p>
      </Section>
      <div className="px-4 py-3"><Button id="done" variant="outline" className="w-full font-mono text-xs" onClick={onDone}>zurück</Button></div>
    </>
  );
}
