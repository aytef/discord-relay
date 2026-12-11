import { ChevronRight, Folder, FolderOpen, Pencil, Trash2 } from "lucide-react";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { useDrag } from "@/components/board/drag";
import { t } from "@/i18n";
import type { Group } from "@/lib/board";
import { cn } from "@/lib/utils";
import { Tip } from "@/components/ui/tooltip";

const small = "flex size-5 shrink-0 cursor-pointer items-center justify-center rounded-sm text-muted-foreground outline-none hover:bg-background hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring";

/** Ein Ordner: Kopf zum Auf- und Zuklappen, Umbenennen und Löschen, darunter die Knöpfe. Als Ganzes verschiebbar. */
export function GroupSection({ group, count, renaming, onToggle, onRename, onRenamed, onRemove, children }: {
  group: Group; count: number; renaming: boolean;
  onToggle: () => void; onRename: () => void; onRenamed: (name: string | null) => void; onRemove: () => void; children: ReactNode;
}) {
  const { active, begin, justDragged } = useDrag();
  const [confirm, setConfirm] = useState(false);
  const name = useRef<HTMLInputElement>(null);
  useEffect(() => { if (renaming) { name.current?.focus(); name.current?.select(); } }, [renaming]);
  const lifted = active?.item.kind === "group" && active.item.id === group.id;
  const mark = active?.indicator;
  const into = mark?.type === "into" && mark.id === group.id;
  const line = mark?.type === "group-line" && mark.id === group.id ? mark.side : null;
  const Icon = group.collapsed ? Folder : FolderOpen;
  // die Knöpfe im Kopf sollen kein Ziehen auslösen
  const own = (e: React.PointerEvent) => e.stopPropagation();
  return (
    <section data-group-id={group.id} aria-label={group.name} className={cn("relative border-t first:border-t-0", lifted && "opacity-40", into && "bg-primary/10 ring-1 ring-primary ring-inset")}>
      {line && <span aria-hidden className={cn("pointer-events-none absolute inset-x-0 z-10 h-0.5 bg-primary", line === "before" ? "-top-px" : "-bottom-px")} />}
      <div className="group/head flex h-7 items-center gap-1 px-1.5" onPointerDown={(e) => begin({ kind: "group", id: group.id }, group.name, e)}>
        {renaming ? (
          <input ref={name} defaultValue={group.name} maxLength={40} aria-label={t("board.renameGroup")} onPointerDown={own}
            className="h-6 min-w-0 flex-1 rounded-sm border border-primary bg-background px-1.5 font-mono text-xs outline-none"
            onKeyDown={(e) => { if (e.key === "Enter") onRenamed(e.currentTarget.value); else if (e.key === "Escape") onRenamed(null); }}
            onBlur={(e) => onRenamed(e.currentTarget.value)} />
        ) : (
          <button type="button" aria-expanded={!group.collapsed} onClick={() => { if (!justDragged()) onToggle(); }}
            className="flex h-6 min-w-0 flex-1 cursor-pointer items-center gap-1 rounded-sm text-left font-mono text-xs outline-none focus-visible:ring-2 focus-visible:ring-ring">
            <ChevronRight className={cn("size-3 shrink-0 text-muted-foreground transition-transform", !group.collapsed && "rotate-90")} />
            <Icon className="size-3.5 shrink-0 text-primary" />
            <span className="truncate font-medium">{group.name}</span>
            <span className="ml-1 shrink-0 text-[10px] text-muted-foreground">{count}</span>
          </button>
        )}
        {!renaming && (
          <span className="flex shrink-0 items-center opacity-0 group-focus-within/head:opacity-100 group-hover/head:opacity-100">
            <Tip label={t("board.renameGroup")}><button type="button" className={small} onPointerDown={own} onClick={onRename} aria-label={t("board.renameGroup")}><Pencil className="size-3" /></button></Tip>
            {confirm ? (
              <button type="button" className={cn(small, "w-auto px-1.5 font-mono text-[10px] text-destructive")} onPointerDown={own} onBlur={() => setConfirm(false)} onClick={onRemove}>{t("board.removeConfirm")}</button>
            ) : (
              <Tip label={t("board.removeGroupHint")}><button type="button" className={small} onPointerDown={own} onClick={() => setConfirm(true)} aria-label={t("board.removeGroup")}><Trash2 className="size-3" /></button></Tip>
            )}
          </span>
        )}
      </div>
      {!group.collapsed && (count > 0 ? children : <p className="px-2 pb-2 font-mono text-[11px] text-muted-foreground">{t("board.groupEmpty")}</p>)}
    </section>
  );
}
