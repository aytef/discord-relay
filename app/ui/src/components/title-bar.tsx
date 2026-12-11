import { LayoutGrid, Minus, Orbit, Settings2, X } from "lucide-react";
import { t } from "@/i18n";
import { invoke } from "@/lib/relay";
import { IS_MAC } from "@/lib/platform";
import { cn } from "@/lib/utils";
import { Tip } from "@/components/ui/tooltip";

const control = "flex w-11 cursor-pointer items-center justify-center text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
// zieht das Fenster nur, wenn genau das Element mit dem Attribut angeklickt wird
const drag = { "data-tauri-drag-region": true };

export function Logo({ className }: { className?: string }) {
  return <svg viewBox="0 0 16 16" aria-hidden="true" className={cn("pointer-events-none shrink-0 fill-current", className)}><rect x="2" y="5" width="2.4" height="6" rx="1.2" /><rect x="6.8" y="2" width="2.4" height="12" rx="1.2" /><rect x="11.6" y="4" width="2.4" height="8" rx="1.2" /></svg>;
}

/**
 * Eigene Titelleiste. Windows: das Fenster hat keinen Rahmen, die Knöpfe zum Minimieren und Schließen sind unsere.
 * macOS: die drei Ampel-Knöpfe des Systems liegen links über der Leiste, deshalb dort Platz und keine eigenen.
 */
type Props = { settingsOpen: boolean; onSettings: () => void;
  /** Soundboard in eigenem Fenster öffnen */
  onBoard?: () => void;
  /** Umschalter zwischen Player und Orb; fehlt, solange es nichts abzuspielen gibt. */
  orb?: { on: boolean; toggle: () => void } };

export function TitleBar({ settingsOpen, onSettings, onBoard, orb }: Props) {
  return (
    <header {...drag} className={cn("flex h-10 shrink-0 items-center gap-3 border-b", IS_MAC ? "pl-[78px]" : "pl-4")}>
      <h1 {...drag} className="flex flex-1 items-center gap-2 self-stretch font-mono text-sm font-semibold">
        <Logo className="size-4 text-primary" />
        relay
      </h1>
      <div className="flex self-stretch">
        {onBoard && <Tip label={t("title.board")}><button type="button" id="board" className={control} aria-label={t("title.board")} onClick={onBoard}><LayoutGrid className="size-3.5" /></button></Tip>}
        {orb && <Tip label={orb.on ? t("title.toPlayer") : t("title.toOrb")}><button type="button" id="view" className={cn(control, orb.on && "text-primary")} aria-pressed={orb.on} aria-label={t("title.orbView")} onClick={orb.toggle}><Orbit className="size-3.5" /></button></Tip>}
        <Tip label={t("title.settings")}><button type="button" id="settings" className={cn(control, settingsOpen && "bg-muted text-primary")} aria-pressed={settingsOpen} aria-label={t("title.settings")} onClick={onSettings}><Settings2 className="size-3.5" /></button></Tip>
        {!IS_MAC && <>
          <Tip label={t("title.minimize")}><button type="button" id="minimize" className={control} aria-label={t("title.minimize")} onClick={() => void invoke("window_minimize")}><Minus className="size-3.5" /></button></Tip>
          <Tip label={t("title.close")}><button type="button" id="close" className={cn(control, "hover:bg-destructive hover:text-white")} aria-label={t("title.close")} onClick={() => void invoke("window_close")}><X className="size-3.5" /></button></Tip>
        </>}
      </div>
    </header>
  );
}
