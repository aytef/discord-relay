import { Smartphone, SlidersHorizontal } from "lucide-react";
import { useState } from "react";
import { ShortcutField } from "@/components/board/shortcut-field";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { Slider } from "@/components/ui/slider";
import { t } from "@/i18n";
import type { Prefs, PrefsPatch } from "@/lib/board";
import { cn } from "@/lib/utils";
import { Tip } from "@/components/ui/tooltip";

/** Durchsichtigkeit, Gesamtlautstärke und das Tastenkürzel „alle stoppen“. */
export function BoardSettings({ prefs, error, onChange, onRemote, remoteOn, className }: { prefs: Prefs; error?: string; onChange: (patch: PrefsPatch) => void; onRemote: () => void; remoteOn: boolean; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <Popover open={open} onOpenChange={setOpen}>
      <Tip label={t("board.settings")}><PopoverTrigger aria-label={t("board.settings")} className={cn("flex w-7 cursor-pointer self-stretch items-center justify-center text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", className)}>
        <SlidersHorizontal className="size-3.5" />
      </PopoverTrigger></Tip>
      <PopoverContent align="end" className="w-[min(16rem,calc(100vw-1rem))] gap-3 rounded-sm p-3">
        <div className="space-y-1">
          <div className="flex items-center justify-between font-mono text-xs"><span className="text-primary">[{t("board.opacity")}]</span><span className="text-muted-foreground">{Math.round(prefs.opacity * 100)} %</span></div>
          <Slider label={t("board.opacity")} min={0} max={1} step={0.05} value={prefs.opacity} onValueChange={(v) => onChange({ opacity: v as number })} />
          <p className="text-[11px] text-muted-foreground">{t("board.opacityHint")}</p>
        </div>
        <div className="space-y-1">
          <div className="flex items-center justify-between font-mono text-xs"><span className="text-primary">[{t("board.masterVolume")}]</span><span className="text-muted-foreground">{Math.round(prefs.volume * 100)} %</span></div>
          <Slider label={t("board.masterVolume")} min={0} max={2} step={0.05} value={prefs.volume} onValueChange={(v) => onChange({ volume: v as number })} />
        </div>
        <div className="space-y-1">
          <span className="font-mono text-xs text-primary">[{t("board.stopShortcut")}]</span>
          <ShortcutField label={t("board.stopShortcut")} value={prefs.stopShortcut} error={error} onChange={(shortcut) => onChange({ stopShortcut: shortcut })} />
        </div>
        <button type="button" onClick={() => { setOpen(false); onRemote(); }}
          className="flex w-full cursor-pointer items-center gap-2 rounded-sm border px-2 py-1.5 text-left font-mono text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
          <Smartphone className="size-3.5 shrink-0" /><span className="flex-1">{t("board.remote")}</span><span className={remoteOn ? "text-primary" : "text-muted-foreground"}>{remoteOn ? t("board.remoteOnShort") : t("board.remoteOffShort")}</span>
        </button>
      </PopoverContent>
    </Popover>
  );
}
