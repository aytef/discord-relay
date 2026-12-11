import { ArrowLeft, ArrowRight, Trash2 } from "lucide-react";
import { useState } from "react";
import { ShortcutField } from "@/components/board/shortcut-field";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Slider } from "@/components/ui/slider";
import { t } from "@/i18n";
import type { Group, Sound } from "@/lib/board";
import { Tip } from "@/components/ui/tooltip";

/** Name, Tastenkürzel und Lautstärke eines Klangs; ersetzt die Knöpfe, solange man bearbeitet. */
export function SoundEditor({ sound, groups, index, count, error, onSave, onRemove, onShift, onMove, onCancel }: {
  sound: Sound; groups: Group[]; index: number; count: number; error?: string; onMove: (group: string) => void;
  onSave: (name: string, shortcut: string, volume: number) => Promise<void>;
  onRemove: () => void; onShift: (delta: number) => void; onCancel: () => void;
}) {
  const [name, setName] = useState(sound.name);
  const [shortcut, setShortcut] = useState(sound.shortcut);
  const [volume, setVolume] = useState(sound.volume);
  const [confirm, setConfirm] = useState(false);
  const [problem, setProblem] = useState("");
  const save = () => { setProblem(""); onSave(name, shortcut, volume).catch((e) => setProblem(String(e))); };
  return (
    <form className="page-enter space-y-3 p-3" onSubmit={(e) => { e.preventDefault(); save(); }}>
      <div className="space-y-1">
        <label htmlFor="sound-name" className="font-mono text-xs text-primary">[{t("board.name")}]</label>
        <Input id="sound-name" value={name} maxLength={40} onChange={(e) => setName(e.target.value)} autoFocus />
      </div>
      <div className="space-y-1">
        <label htmlFor="sound-shortcut" className="font-mono text-xs text-primary">[{t("board.shortcut")}]</label>
        <ShortcutField id="sound-shortcut" label={t("board.shortcut")} value={shortcut} onChange={setShortcut} error={problem || error} />
      </div>
      <div className="space-y-1">
        <div className="flex items-center justify-between font-mono text-xs"><span className="text-primary">[{t("board.volume")}]</span><span className="text-muted-foreground">{Math.round(volume * 100)} %</span></div>
        <Slider label={t("board.volume")} min={0} max={2} step={0.05} value={volume} onValueChange={(v) => setVolume(v as number)} />
      </div>
      {groups.length > 0 && (
        <div className="space-y-1">
          <label htmlFor="sound-group" className="font-mono text-xs text-primary">[{t("board.group")}]</label>
          <select id="sound-group" value={sound.group} onChange={(e) => onMove(e.target.value)}
            className="h-8 w-full cursor-pointer rounded-lg border border-input bg-transparent px-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/50 dark:bg-input/30 dark:[&>option]:bg-popover">
            <option value="">{t("board.noGroup")}</option>
            {groups.map((g) => <option key={g.id} value={g.id}>{g.name}</option>)}
          </select>
        </div>
      )}
      <div className="flex flex-wrap items-center gap-1.5">
        <Button type="submit" size="sm" className="font-mono text-xs">{t("board.save")}</Button>
        <Button type="button" size="sm" variant="outline" className="font-mono text-xs" onClick={onCancel}>{t("board.cancel")}</Button>
        <span className="ml-auto flex gap-1">
          <Tip label={t("board.moveEarlier")}><Button type="button" size="icon-sm" variant="outline" disabled={index === 0} aria-label={t("board.moveEarlier")} onClick={() => onShift(-1)}><ArrowLeft /></Button></Tip>
          <Tip label={t("board.moveLater")}><Button type="button" size="icon-sm" variant="outline" disabled={index >= count - 1} aria-label={t("board.moveLater")} onClick={() => onShift(1)}><ArrowRight /></Button></Tip>
          <Button type="button" size="sm" variant={confirm ? "destructive" : "outline"} className="font-mono text-xs" onBlur={() => setConfirm(false)}
            onClick={() => (confirm ? onRemove() : setConfirm(true))}><Trash2 />{confirm ? t("board.removeConfirm") : t("board.remove")}</Button>
        </span>
      </div>
    </form>
  );
}
