import { Minus, Settings2, X } from "lucide-react";
import type { Snapshot } from "@/lib/relay";
import { invoke } from "@/lib/relay";
import { cn } from "@/lib/utils";

const BADGE = { offline: "getrennt", connecting: "verbinde …", retrying: "neuer versuch …", online: "verbunden" };
const control = "flex w-11 cursor-pointer items-center justify-center text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
// zieht das Fenster nur, wenn genau das Element mit dem Attribut angeklickt wird
const drag = { "data-tauri-drag-region": true };

/** Eigene Titelleiste: das Fenster hat keinen Windows-Rahmen. */
export function TitleBar({ link, settingsOpen, onSettings }: { link: Snapshot["link"]["state"]; settingsOpen: boolean; onSettings: () => void }) {
  return (
    <header {...drag} className="flex h-10 shrink-0 items-center gap-3 border-b pl-4">
      <h1 {...drag} className="flex flex-1 items-center gap-2 self-stretch font-mono text-sm font-semibold">
        <svg viewBox="0 0 16 16" aria-hidden="true" className="pointer-events-none size-4 fill-primary"><rect x="2" y="5" width="2.4" height="6" rx="1.2" /><rect x="6.8" y="2" width="2.4" height="12" rx="1.2" /><rect x="11.6" y="4" width="2.4" height="8" rx="1.2" /></svg>
        relay
      </h1>
      <span {...drag} id="badge" data-state={link} className={cn("flex items-center gap-1.5 font-mono text-[11px] text-muted-foreground")}>
        <span className={cn("pointer-events-none size-1.5 rounded-full", link === "online" ? "bg-emerald-400" : link === "offline" ? "bg-muted-foreground/50" : "animate-pulse bg-amber-400")} />
        {BADGE[link]}
      </span>
      <div className="flex self-stretch">
        <button type="button" id="settings" className={cn(control, settingsOpen && "bg-muted text-primary")} aria-pressed={settingsOpen} aria-label="Darstellung" title="Darstellung" onClick={onSettings}><Settings2 className="size-3.5" /></button>
        <button type="button" id="minimize" className={control} aria-label="Minimieren" title="Minimieren" onClick={() => void invoke("window_minimize")}><Minus className="size-3.5" /></button>
        <button type="button" id="close" className={cn(control, "hover:bg-destructive hover:text-white")} aria-label="In den Infobereich schließen" title="In den Infobereich schließen" onClick={() => void invoke("window_close")}><X className="size-3.5" /></button>
      </div>
    </header>
  );
}
