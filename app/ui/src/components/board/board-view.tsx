import { FolderPlus, LockKeyhole, LockKeyholeOpen, Pin, PinOff, Play, Plus, Square, VolumeOff, X } from "lucide-react";
import { useCallback, useRef, useState, type CSSProperties } from "react";
import { DragProvider } from "@/components/board/drag";
import { Library } from "@/components/board/library";
import { RemotePanel } from "@/components/board/remote-panel";
import { BoardSettings } from "@/components/board/board-settings";
import { SoundEditor } from "@/components/board/sound-editor";
import { Toaster, toast } from "@/components/ui/toast";
import { t, useLanguage } from "@/i18n";
import { pickSounds, useBoard, useFileDrop, useTauriEvent, type Group, type PrefsPatch } from "@/lib/board";
import type { Drop } from "@/lib/drop";
import { useFitHeight } from "@/lib/fit";
import { invoke } from "@/lib/relay";
import { useApplyTheme } from "@/lib/theme";
import { cn } from "@/lib/utils";
import { Tip } from "@/components/ui/tooltip";

const bar = "flex w-7 shrink-0 cursor-pointer self-stretch items-center justify-center text-muted-foreground outline-none hover:bg-muted hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset";
const drag = { "data-tauri-drag-region": true };

/** Das Soundboard-Fenster: Knöpfe mit eigenen Klängen und Tastenkürzeln, durchsichtig und anheftbar. */
export function BoardView() {
  useApplyTheme();
  useLanguage(); // zeichnet bei einem Sprachwechsel neu
  const { state, call } = useBoard();
  const [editing, setEditing] = useState<string | null>(null);
  const [renaming, setRenaming] = useState<string | null>(null);
  const [remoteOpen, setRemoteOpen] = useState(false);
  const body = useRef<HTMLDivElement>(null), remotePanel = useRef<HTMLDivElement>(null);
  // der Handy-Zugang braucht Platz für den QR-Code: das Fenster wächst, solange er offen ist
  useFitHeight(remoteOpen, remotePanel, body);

  const say = useCallback((text: string, type: "error" | "warning" = "error") => { toast.add({ id: "board", type, description: text, timeout: 6000 }); }, []);
  const run = useCallback((command: string, args?: Record<string, unknown>) => { call(command, args).catch((e) => say(String(e), "warning")); }, [call, say]);
  useTauriEvent<string>("board-note", (message) => say(message, "warning"));

  const add = useCallback(async (paths: string[]) => {
    try {
      const result = await call<{ added: number; errors: string[] }>("board_add", { paths });
      if (result.errors.length) say(result.errors.join("\n"));
    } catch (e) { say(String(e)); }
  }, [call, say]);
  const dragging = useFileDrop(add);
  const choose = () => void pickSounds(t("board.addTitle"), t("board.audioFiles")).then((paths) => (paths.length ? add(paths) : undefined), (e) => say(String(e)));
  const addGroup = () => void call<Group>("board_group_add", { name: "" }).then((g) => setRenaming(g.id), (e) => say(String(e)));
  const drop = (d: Drop) => run(d.kind === "sound" ? "board_move_sound" : "board_group_move", d.kind === "sound" ? { id: d.id, group: d.group, before: d.before } : { id: d.id, before: d.before });
  const prefs = (patch: PrefsPatch) => void call("board_prefs", { patch }).catch((e) => say(String(e)));

  if (!state) return <div className="board-root h-full" />;
  const { sounds, prefs: p, streaming } = state;
  const sound = sounds.find((s) => s.id === editing);
  const style = { "--board-alpha": p.opacity } as CSSProperties;

  return (
    <div className="board-root flex h-full flex-col border" style={style}>
      <header {...(p.locked ? {} : drag)} className="board-bar flex h-8 shrink-0 items-center border-b">
        <h1 {...(p.locked ? {} : drag)} className="flex min-w-0 flex-1 items-center gap-1.5 self-stretch pl-2.5 font-mono text-xs font-semibold">
          <span className={cn("pointer-events-none size-1.5 shrink-0 rounded-full", streaming ? "bg-green-500" : "bg-muted-foreground/60")} aria-hidden />
          <span className="pointer-events-none truncate">{t("board.title")}</span>
        </h1>
        <Tip label={streaming ? t("board.stopStream") : t("board.startStream")}><button type="button" id="board-toggle" className={cn(bar, streaming && "text-primary")} aria-pressed={streaming}
     aria-label={streaming ? t("board.stopStream") : t("board.startStream")} onClick={() => run(streaming ? "stop" : "start")}>{streaming ? <Square className="size-3.5" /> : <Play className="size-3.5" />}</button></Tip>
        <Tip label={t("board.add")}><button type="button" id="board-add" className={bar} aria-label={t("board.add")} onClick={choose}><Plus className="size-3.5" /></button></Tip>
        <Tip label={t("board.addGroup")}><button type="button" id="board-add-group" className={bar} aria-label={t("board.addGroup")} onClick={addGroup}><FolderPlus className="size-3.5" /></button></Tip>
        <Tip label={t("board.stopAll")}><button type="button" id="board-stop-all" className={bar} aria-label={t("board.stopAll")} disabled={!state.playing.length} onClick={() => run("board_stop_all")}><VolumeOff className="size-3.5" /></button></Tip>
        <BoardSettings prefs={p} error={state.shortcutErrors.stop} onChange={prefs} onRemote={() => { setEditing(null); setRemoteOpen(true); }} remoteOn={state.remote.enabled} className="shrink-0" />
        <Tip label={p.pinned ? t("board.unpin") : t("board.pin")}><button type="button" id="board-pin" className={cn(bar, p.pinned && "text-primary")} aria-pressed={p.pinned} aria-label={t("board.pin")} onClick={() => prefs({ pinned: !p.pinned })}>{p.pinned ? <Pin className="size-3.5" /> : <PinOff className="size-3.5" />}</button></Tip>
        <Tip label={p.locked ? t("board.unlock") : t("board.lock")}><button type="button" id="board-lock" className={cn(bar, p.locked && "text-primary")} aria-pressed={p.locked} aria-label={t("board.lock")} onClick={() => prefs({ locked: !p.locked })}>{p.locked ? <LockKeyhole className="size-3.5" /> : <LockKeyholeOpen className="size-3.5" />}</button></Tip>
        <Tip label={t("title.close")}><button type="button" id="board-close" className={cn(bar, "hover:bg-destructive hover:text-white")} aria-label={t("title.close")} onClick={() => void invoke("window_close")}><X className="size-3.5" /></button></Tip>
      </header>

      <DragProvider sounds={sounds} groups={state.groups} scroller={body} onDrop={drop}>
        <div ref={body} className="board-body relative min-h-0 flex-1 overflow-y-auto">
          {remoteOpen ? (
            <div ref={remotePanel}><RemotePanel remote={state.remote} onBack={() => setRemoteOpen(false)}
              onSet={(enabled, port, publicUrl) => call("board_remote_set", { enabled, port, publicUrl })} onNewCode={() => call("board_remote_code")} /></div>
          ) : sound ? (
            <SoundEditor key={sound.id} sound={sound} groups={state.groups} index={sounds.filter((s) => s.group === sound.group).indexOf(sound)} count={sounds.filter((s) => s.group === sound.group).length} error={state.shortcutErrors[sound.id]}
              onSave={async (name, shortcut, volume) => { await call("board_update", { id: sound.id, name, shortcut, volume }); setEditing(null); }}
              onRemove={() => { setEditing(null); run("board_remove", { id: sound.id }); }}
              onMove={(group) => run("board_move_sound", { id: sound.id, group, before: null })}
              onShift={(delta) => run("board_shift", { id: sound.id, delta })} onCancel={() => setEditing(null)} />
          ) : sounds.length === 0 && state.groups.length === 0 ? (
            <div className="flex h-full flex-col items-center justify-center gap-2 p-4 text-center">
              <p className="font-mono text-xs text-muted-foreground">{t("board.empty")}</p>
              <button type="button" onClick={choose} className="cursor-pointer rounded-sm border px-3 py-1.5 font-mono text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">{t("board.add")}</button>
            </div>
          ) : (
            <Library state={state} renaming={renaming} onPlay={(id) => run("board_play", { id })} onEdit={setEditing}
              onToggle={(id, collapsed) => run("board_group_collapse", { id, collapsed })} onRename={setRenaming}
              onRenamed={(id, name) => { setRenaming(null); if (name !== null && name.trim()) run("board_group_rename", { id, name }); }}
              onRemoveGroup={(id) => run("board_group_remove", { id })} />
          )}
        {dragging && <div className="pointer-events-none absolute inset-1 flex items-center justify-center rounded-sm border-2 border-dashed border-primary bg-background/80 font-mono text-xs text-primary">{t("board.drop")}</div>}
        </div>
      </DragProvider>
      <Toaster />
    </div>
  );
}
