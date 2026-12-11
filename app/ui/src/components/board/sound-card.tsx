import { Pencil, TriangleAlert } from "lucide-react";
import { useDrag } from "@/components/board/drag";
import { t } from "@/i18n";
import { prettyShortcut, type Sound } from "@/lib/board";
import { cn } from "@/lib/utils";
import { Tip } from "@/components/ui/tooltip";

/** Ein Klang als Knopf: Name, Tastenkürzel, Fortschritt solange er spielt. */
export function SoundCard({ sound, progress, ready, error, onPlay, onEdit }: {
  sound: Sound; progress: number | null; ready: boolean; error?: string; onPlay: () => void; onEdit: () => void;
}) {
  const playing = progress !== null;
  const { active, begin, justDragged } = useDrag();
  const lifted = active?.item.kind === "sound" && active.item.id === sound.id;
  const mark = active?.indicator?.type === "card" && active.indicator.id === sound.id ? active.indicator.side : null;
  return (
    <div className={cn("group/card relative", lifted && "opacity-40")} data-sound-id={sound.id} data-sound-group={sound.group}>
      {mark && <span aria-hidden className={cn("pointer-events-none absolute inset-y-0 z-10 w-0.5 rounded-full bg-primary", mark === "before" ? "-left-1" : "-right-1")} />}
      <button type="button" onClick={() => { if (!justDragged()) onPlay(); }} onPointerDown={(e) => begin({ kind: "sound", id: sound.id }, sound.name, e)} onContextMenu={(e) => { e.preventDefault(); onEdit(); }}
        aria-label={`${sound.name}${sound.shortcut ? `, ${prettyShortcut(sound.shortcut)}` : ""}`}
        className={cn("relative flex h-full min-h-14 w-full cursor-pointer flex-col justify-between gap-1 overflow-hidden rounded-sm border bg-card px-2 py-1.5 text-left outline-none transition-colors",
          "hover:border-primary/60 hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring active:translate-y-px", playing && "border-primary", !ready && "text-muted-foreground")}>
        {/* Fortschritt hinter dem Text */}
        {playing && <span aria-hidden className="absolute inset-y-0 left-0 bg-primary/20" style={{ width: `${Math.min(100, progress * 100)}%` }} />}
        <span className="relative line-clamp-2 break-words pr-4 text-xs font-medium leading-tight">{sound.name}</span>
        <span className="relative flex items-center gap-1 font-mono text-[10px] text-muted-foreground">
          {error && <TriangleAlert className="size-3 shrink-0 text-destructive" aria-label={error} />}
          <span className="truncate">{sound.shortcut ? prettyShortcut(sound.shortcut) : `${sound.seconds.toFixed(sound.seconds < 10 ? 1 : 0)} s`}</span>
        </span>
      </button>
      <Tip label={t("board.edit", { name: sound.name })}><button type="button" onClick={onEdit} aria-label={t("board.edit", { name: sound.name })} className="absolute top-0.5 right-0.5 flex size-5 cursor-pointer items-center justify-center rounded-sm text-muted-foreground opacity-0 outline-none group-hover/card:opacity-100 hover:bg-background hover:text-foreground focus-visible:opacity-100 focus-visible:ring-2 focus-visible:ring-ring">
        <Pencil className="size-3" />
      </button></Tip>
    </div>
  );
}
