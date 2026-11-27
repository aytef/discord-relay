import { ArrowLeft, Check, Pipette } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { DEFAULT_ACCENT, PRESETS, accentColors, css } from "@/lib/accent";
import { THEMES, useAccent, useTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";

const swatch = "relative flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border outline-offset-2";

/** `[label]` in Akzentfarbe über einer Einstellung (wie im harnessey). */
function Group({ label, aside, children }: { label: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2.5">
      <h2 className="flex items-center gap-2 font-mono text-xs font-normal text-primary"><span>[{label}]</span><span className="ml-auto text-[11px] text-muted-foreground">{aside}</span></h2>
      {children}
    </section>
  );
}

/** Design (hell, dunkel, System) und Akzentfarbe. */
function Appearance() {
  const { theme, setTheme } = useTheme();
  const { accent, setAccent } = useAccent();
  const own = accent !== null && !PRESETS.some((p) => p.hex === accent);
  return (
    <div className="space-y-5">
      <Group label="theme">
        <div role="radiogroup" aria-label="Theme" title="„system“ folgt der Einstellung deines Betriebssystems." className="inline-flex overflow-hidden rounded-sm border font-mono text-xs">
          {THEMES.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={theme === t.id} onClick={() => setTheme(t.id)}
              className={cn("cursor-pointer px-4 py-1.5", theme === t.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{t.label}</button>
          ))}
        </div>
      </Group>
      <Group label="akzentfarbe" aside={accent === null ? "lila (standard)" : PRESETS.find((p) => p.hex === accent)?.name ?? accent}>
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
      </Group>
    </div>
  );
}

/** Mit welchem Bot die App gekoppelt ist, und das Entkoppeln. */
function Connection({ paired, serverUrl, onUnpair }: { paired: boolean; serverUrl: string; onUnpair: () => void }) {
  const [confirming, setConfirming] = useState(false);
  // die Rückfrage vor dem Entkoppeln verfällt von selbst
  useEffect(() => {
    if (!confirming) return;
    const timer = setTimeout(() => setConfirming(false), 5000);
    return () => clearTimeout(timer);
  }, [confirming]);
  if (!paired) return <p className="text-xs text-muted-foreground">Nicht gekoppelt. Zurück zur Startansicht, um zu koppeln.</p>;
  return (
    <div className="space-y-5">
      <Group label="server">
        <p id="server" className="rounded-sm border px-3 py-2 font-mono text-xs break-all select-text">{serverUrl}</p>
      </Group>
      <Group label="kopplung">
        <p className="text-xs text-muted-foreground">Zum erneuten Koppeln brauchst du einen neuen Code: dem Bot per Direktnachricht /pair schicken.</p>
        <Button id="unpair" variant={confirming ? "destructive" : "outline"} className="w-full font-mono text-xs"
          onClick={() => { if (!confirming) return setConfirming(true); setConfirming(false); onUnpair(); }}>{confirming ? "wirklich entkoppeln?" : "entkoppeln"}</Button>
      </Group>
    </div>
  );
}

type Props = { paired: boolean; serverUrl: string; onUnpair: () => void; onDone: () => void };

export function Settings({ paired, serverUrl, onUnpair, onDone }: Props) {
  return (
    <Tabs defaultValue="appearance" className="gap-0">
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <Button id="done" variant="ghost" size="icon" aria-label="Zurück" title="Zurück" onClick={onDone}><ArrowLeft /></Button>
        <TabsList className="flex-1">
          <TabsTrigger value="appearance" className="font-mono text-xs">darstellung</TabsTrigger>
          <TabsTrigger value="connection" className="font-mono text-xs">verbindung</TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="appearance" className="px-4 py-3"><Appearance /></TabsContent>
      <TabsContent value="connection" className="px-4 py-3"><Connection paired={paired} serverUrl={serverUrl} onUnpair={onUnpair} /></TabsContent>
    </Tabs>
  );
}
