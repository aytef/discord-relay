import { Play, Square } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import type { Snapshot } from "@/lib/relay";
import { cn } from "@/lib/utils";

const SEGMENTS = 32;

/** Pegel 0…1000 auf einer Dezibel-Skala (-48 dB … 0 dB): leise Stellen bleiben sichtbar. */
function Level({ value }: { value: number }) {
  const db = value > 0 ? 20 * Math.log10(value / 1000) : -100;
  const share = Math.max(0, Math.min(1, (db + 48) / 48));
  const lit = Math.round(share * SEGMENTS);
  return (
    <div id="level" role="meter" aria-label="Pegel" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} className="mt-2 flex h-3 w-full gap-[3px]">
      {Array.from({ length: SEGMENTS }, (_, i) => <span key={i} data-on={i < lit || undefined} className="flex-1 rounded-[1px] bg-muted data-on:bg-primary" />)}
    </div>
  );
}

type Props = { state: Snapshot; onToggle: () => void; onLeave: () => void; onUnpair: () => void };

export function Transport({ state, onToggle, onLeave, onUnpair }: Props) {
  const [confirming, setConfirming] = useState(false);
  // die Rückfrage vor dem Entkoppeln verfällt von selbst
  useEffect(() => {
    if (!confirming) return;
    const timer = setTimeout(() => setConfirming(false), 5000);
    return () => clearTimeout(timer);
  }, [confirming]);
  const { streaming, link, settings, level } = state;
  const bot = link.bot;
  // eine Zeile, die je nach Lage Hilfe oder Messwerte zeigt; der Kanal selbst steht in der Fußzeile
  const stats = bot.streaming ? `puffer ${bot.buffered * 20} ms · aussetzer ${bot.underruns} · verworfen ${bot.dropped}` : "";
  const hint = bot.channel ? "" : streaming ? "verbinde mit deinem sprachkanal …" : "tritt in discord einem sprachkanal bei und drück start.";
  return (
    <section className="flex flex-col items-center border-b px-4 py-3">
      <button type="button" id="toggle" aria-label={streaming ? "stopp" : "start"} disabled={!streaming && !settings.selection} onClick={onToggle}
        className={cn("relative flex size-[72px] cursor-pointer items-center justify-center rounded-full border border-primary transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-40",
          streaming ? "text-primary hover:bg-accent" : "bg-primary text-primary-foreground hover:bg-primary/80 disabled:hover:bg-primary")}>
        {streaming && <span aria-hidden="true" className="absolute -inset-1.5 animate-pulse rounded-full border border-primary/40" />}
        {streaming ? <Square className="size-6 fill-current" /> : <Play className="size-7 translate-x-0.5 fill-current" />}
      </button>
      <p id="toggle-text" className="mt-2.5 font-mono text-xs tracking-[0.12em] uppercase">{streaming ? (link.bot.streaming ? "läuft" : "startet …") : "start"}</p>
      <Level value={streaming ? level : 0} />
      <p id={stats ? "stats" : "hint"} className={cn("mt-1.5 min-h-[18px] text-center text-muted-foreground", stats ? "font-mono text-[11px]" : "text-xs")}>{stats || hint}</p>
      <div className="mt-1.5 flex w-full gap-2">
        <Button id="leave" variant="outline" className="flex-1 font-mono text-xs" disabled={!bot.channel} onClick={onLeave}>kanal verlassen</Button>
        <Button id="unpair" variant={confirming ? "destructive" : "outline"} className="flex-1 font-mono text-xs" title="Zum erneuten Koppeln brauchst du einen neuen Code aus /pair."
          onClick={() => { if (!confirming) return setConfirming(true); setConfirming(false); onUnpair(); }}>{confirming ? "wirklich entkoppeln?" : "entkoppeln"}</Button>
      </div>
    </section>
  );
}
