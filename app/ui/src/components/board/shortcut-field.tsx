import { Keyboard, X } from "lucide-react";
import { useEffect, useState } from "react";
import { t } from "@/i18n";
import { prettyShortcut, shortcutFromEvent } from "@/lib/board";
import { cn } from "@/lib/utils";
import { Tip } from "@/components/ui/tooltip";

/**
 * Tastenkürzel aufnehmen: anklicken, dann die Tasten drücken. Esc bricht ab. Das Löschen ist ein eigener Knopf, damit auch
 * Rück- und Entfernen-Taste als Kürzel möglich bleiben.
 */
export function ShortcutField({ value, onChange, error, id, label }: { value: string; onChange: (shortcut: string) => void; error?: string; id?: string; label: string }) {
  const [recording, setRecording] = useState(false);
  const [hint, setHint] = useState("");
  useEffect(() => {
    if (!recording) return;
    setHint("");
    const key = (e: KeyboardEvent) => {
      e.preventDefault(); e.stopPropagation();
      if (e.code === "Escape" && !e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) return setRecording(false);
      const found = shortcutFromEvent(e);
      if (!found) return;
      if ("needsModifier" in found) return setHint(t("board.needsModifier"));
      onChange(found.shortcut);
      setRecording(false);
    };
    window.addEventListener("keydown", key, true);
    return () => window.removeEventListener("keydown", key, true);
  }, [recording, onChange]);
  return (
    <div className="space-y-1">
      <div className="flex gap-1">
        <button type="button" id={id} aria-label={label} onClick={() => setRecording((r) => !r)} onBlur={() => setRecording(false)}
          className={cn("flex h-8 min-w-0 flex-1 cursor-pointer items-center gap-2 rounded-sm border px-2 text-left font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring",
            recording && "border-primary text-primary", error && !recording && "border-destructive")}>
          <Keyboard className="size-3.5 shrink-0 text-muted-foreground" />
          <span className={cn("truncate", !value && !recording && "text-muted-foreground")}>{recording ? t("board.pressKeys") : value ? prettyShortcut(value) : t("board.noShortcut")}</span>
        </button>
        {value && !recording && (
          <Tip label={t("board.clearShortcut")}><button type="button" onClick={() => onChange("")} aria-label={t("board.clearShortcut")} className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-sm border text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring"><X className="size-3.5" /></button></Tip>
        )}
      </div>
      {(hint || error) && <p className={cn("text-[11px]", hint ? "text-muted-foreground" : "text-destructive")}>{hint || error}</p>}
    </div>
  );
}
