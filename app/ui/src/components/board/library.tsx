import { useDrag } from "@/components/board/drag";
import { GroupSection } from "@/components/board/group-section";
import { SoundCard } from "@/components/board/sound-card";
import { t } from "@/i18n";
import type { BoardState, Sound } from "@/lib/board";
import { cn } from "@/lib/utils";

const grid = "grid grid-cols-[repeat(auto-fill,minmax(5.5rem,1fr))] gap-1.5 p-1.5";

/** Alle Knöpfe: erst die ohne Gruppe, darunter die Ordner. Wer zieht, kann Knöpfe und Ordner umsortieren und Knöpfe in Ordner legen. */
export function Library({ state, renaming, onPlay, onEdit, onToggle, onRename, onRenamed, onRemoveGroup }: {
  state: BoardState; renaming: string | null;
  onPlay: (id: string) => void; onEdit: (id: string) => void; onToggle: (id: string, collapsed: boolean) => void;
  onRename: (id: string) => void; onRenamed: (id: string, name: string | null) => void; onRemoveGroup: (id: string) => void;
}) {
  const { active } = useDrag();
  const { sounds, groups, streaming } = state;
  const cards = (list: Sound[]) => list.map((s) => (
    <SoundCard key={s.id} sound={s} ready={streaming} error={state.shortcutErrors[s.id]} progress={state.playing.find((x) => x.id === s.id)?.progress ?? null}
      onPlay={() => onPlay(s.id)} onEdit={() => onEdit(s.id)} />
  ));
  const loose = sounds.filter((s) => !s.group);
  const rootTarget = active?.indicator?.type === "into" && active.indicator.id === "";
  const movingSound = active?.item.kind === "sound";
  return (
    <div data-board-root className="min-h-full pb-1">
      {(loose.length > 0 || (movingSound && groups.length > 0)) && (
        <div className={cn("min-h-8", rootTarget && "bg-primary/10 ring-1 ring-primary ring-inset")}>
          {loose.length > 0 ? <div className={grid}>{cards(loose)}</div>
            : <p className="p-2 text-center font-mono text-[11px] text-muted-foreground">{t("board.dropOut")}</p>}
        </div>
      )}
      {groups.map((g) => {
        const own = sounds.filter((s) => s.group === g.id);
        return (
          <GroupSection key={g.id} group={g} count={own.length} renaming={renaming === g.id}
            onToggle={() => onToggle(g.id, !g.collapsed)} onRename={() => onRename(g.id)} onRenamed={(name) => onRenamed(g.id, name)} onRemove={() => onRemoveGroup(g.id)}>
            <div className={grid}>{cards(own)}</div>
          </GroupSection>
        );
      })}
      {!streaming && <p className="px-2 py-2 text-center font-mono text-[11px] text-muted-foreground">{t("board.notStreaming")}</p>}
    </div>
  );
}
