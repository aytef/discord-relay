// Bedienelemente, die beide Ansichten (Player und Orb) benutzen: gleiche Logik, jede mit eigenem Aussehen.
import { useRef, useState, type ReactElement } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { t } from "@/i18n";
import { IS_MAC } from "@/lib/platform";
import type { AudioApp, Selection, Snapshot } from "@/lib/relay";
import { cn } from "@/lib/utils";
import { Tip } from "@/components/ui/tooltip";

const QUALITY = [64, 96, 128, 192] as const;
const hint = (kind: Selection["kind"]) => t(kind === "app" ? "hint.app" : kind === "allExceptDiscord" ? "hint.allExceptDiscord" : "hint.all");
const appKey = (a: { pid: number; name: string }) => `app:${a.pid}:${a.name}`;

export type PlaybackProps = {
  state: Snapshot;
  apps: AudioApp[];
  onReload: () => void;
  onSelect: (s: Selection) => void;
  onToggle: () => void;
  onMute: (on: boolean) => void;
  onAudio: (volume: number, bitrate: number) => Promise<unknown>;
};

export function SourceSelect({ selected, apps, onSelect, className }: { selected: Selection | null; apps: AudioApp[]; onSelect: (s: Selection) => void; className?: string }) {
  const list: (AudioApp & { missing?: boolean })[] = [...apps];
  // das gespeicherte Programm bleibt wählbar, auch wenn es gerade nichts abspielt
  let match: AudioApp | undefined;
  if (selected?.kind === "app") {
    const same = (a: AudioApp) => a.name.toLowerCase() === selected.name.toLowerCase();
    match = list.find((a) => a.pid === selected.pid && same(a)) ?? list.find(same);
    if (!match) { match = { name: selected.name, pid: selected.pid, playing: false }; list.push({ ...match, missing: true }); }
  }
  const items = [
    ...list.map((a) => ({ value: appKey(a), label: `${a.playing ? "♪ " : ""}${a.name.replace(/\.exe$/i, "")}${list.filter((b) => b.name === a.name).length > 1 ? ` (${a.pid})` : ""}${a.missing ? ` ${t("source.nothingPlaying")}` : ""}` })),
    { value: "allExceptDiscord", label: t("source.allExceptDiscord") },
    { value: "all", label: IS_MAC ? t("source.allMac") : t("source.allPc") },
  ];
  const value = !selected ? null : selected.kind === "app" ? appKey(match!) : selected.kind;
  const choose = (next: string | null) => {
    if (!next) return;
    const [kind, pid, ...name] = next.split(":");
    onSelect(kind === "app" ? { kind, pid: Number(pid), name: name.join(":") } : { kind: kind as "all" | "allExceptDiscord" });
  };
  return (
    <Select items={items} value={value} onValueChange={choose}>
      <Tip label={selected ? hint(selected.kind) : t("source.noApps")}><SelectTrigger id="source" aria-label={t("source.label")} className={cn("min-w-0 flex-1 font-mono text-xs", className)}><SelectValue placeholder={t("source.placeholder")} /></SelectTrigger></Tip>
      <SelectContent alignItemWithTrigger={false} className="max-h-72">
        {items.map((i) => <SelectItem key={i.value} value={i.value} className="font-mono text-xs">{i.label}</SelectItem>)}
      </SelectContent>
    </Select>
  );
}

/** `trigger`: der Knopf, der das Menü öffnet. */
export function QualityMenu({ bitrate, onChange, trigger }: { bitrate: number; onChange: (bitrate: number) => void; trigger: ReactElement }) {
  return (
    <DropdownMenu>
      <DropdownMenuTrigger render={trigger} />
      <DropdownMenuContent align="end" className="w-56">
        <DropdownMenuGroup>
          <Tip label={t("quality.limit")}><DropdownMenuLabel className="font-mono text-[11px]">{t("quality.label")}</DropdownMenuLabel></Tip>
          <DropdownMenuRadioGroup value={bitrate} onValueChange={(v) => onChange(Number(v))}>
            {QUALITY.map((q) => <DropdownMenuRadioItem key={q} value={q} closeOnClick className="font-mono text-xs">{t(`quality.${q}`)}</DropdownMenuRadioItem>)}
          </DropdownMenuRadioGroup>
        </DropdownMenuGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

/** Während des Ziehens gilt der Wert des Reglers, nicht der (hinterherlaufende) gespeicherte. */
export function useVolume(state: Snapshot, onAudio: PlaybackProps["onAudio"]) {
  const [dragged, setDragged] = useState<number | null>(null);
  const latest = useRef<number | null>(null);
  const { volume, bitrate } = state.settings;
  const percent = dragged ?? Math.round(volume * 100);
  return {
    percent,
    slider: {
      label: t("volume.inChannel"), min: 0, max: 150, value: percent,
      onValueChange: (v: number) => { latest.current = v; setDragged(v); void onAudio(v / 100, bitrate); },
      onValueCommitted: (v: number) => { void onAudio(v / 100, bitrate).then(() => { if (latest.current === v) setDragged(null); }); },
    },
  };
}

/** „hier stumm“ geht nur für ein einzelnes Programm. */
export function muteInfo({ selection, muteLocal }: Snapshot["settings"]) {
  const single = selection?.kind === "app";
  return {
    single,
    muted: single && muteLocal,
    title: !single ? t("mute.single") : IS_MAC ? t("mute.mac") : t("mute.pc"),
  };
}
