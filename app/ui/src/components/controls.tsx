// Bedienelemente, die beide Ansichten (Player und Orb) benutzen: gleiche Logik, jede mit eigenem Aussehen.
import { useRef, useState, type ReactElement } from "react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { IS_MAC } from "@/lib/platform";
import type { AudioApp, Selection, Snapshot } from "@/lib/relay";
import { cn } from "@/lib/utils";

const QUALITY = [
  { value: 64, label: "64 kbit/s · sparsam" },
  { value: 96, label: "96 kbit/s" },
  { value: 128, label: "128 kbit/s · standard" },
  { value: 192, label: "192 kbit/s" },
];
const HINT = {
  app: "Nur der Ton dieses Programms. Bei Browsern: alle Tabs dieses Browsers.",
  allExceptDiscord: "Alles außer der Discord-App, auch Benachrichtigungen. Discord im Browser lässt sich nicht ausschließen.",
  all: "Wirklich alles, auch die Stimmen aus Discord: das ergibt im Kanal ein Echo.",
};
export const NO_APPS = "Fehlt ein Programm: dort kurz etwas abspielen und die Liste neu laden.";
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
    ...list.map((a) => ({ value: appKey(a), label: `${a.playing ? "♪ " : ""}${a.name.replace(/\.exe$/i, "")}${list.filter((b) => b.name === a.name).length > 1 ? ` (${a.pid})` : ""}${a.missing ? " (spielt gerade nichts)" : ""}` })),
    { value: "allExceptDiscord", label: "alles außer Discord" },
    { value: "all", label: IS_MAC ? "gesamter Mac-Ton" : "gesamter PC-Ton" },
  ];
  const value = !selected ? null : selected.kind === "app" ? appKey(match!) : selected.kind;
  const choose = (next: string | null) => {
    if (!next) return;
    const [kind, pid, ...name] = next.split(":");
    onSelect(kind === "app" ? { kind, pid: Number(pid), name: name.join(":") } : { kind: kind as "all" | "allExceptDiscord" });
  };
  return (
    <Select items={items} value={value} onValueChange={choose}>
      <SelectTrigger id="source" aria-label="Tonquelle" title={selected ? HINT[selected.kind] : NO_APPS} className={cn("min-w-0 flex-1 font-mono text-xs", className)}><SelectValue placeholder="— tonquelle wählen —" /></SelectTrigger>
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
          <DropdownMenuLabel className="font-mono text-[11px]" title="Was ankommt, begrenzt auch die Bitrate des Sprachkanals.">qualität</DropdownMenuLabel>
          <DropdownMenuRadioGroup value={bitrate} onValueChange={(v) => onChange(Number(v))}>
            {QUALITY.map((q) => <DropdownMenuRadioItem key={q.value} value={q.value} closeOnClick className="font-mono text-xs">{q.label}</DropdownMenuRadioItem>)}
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
      label: "Lautstärke im Kanal", min: 0, max: 150, value: percent,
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
    title: !single ? "Nur für ein einzelnes Programm" : IS_MAC ? "Am Mac stumm, im Kanal normal laut" : "Am PC fast unhörbar, im Kanal normal laut. Währenddessen die Lautstärke dieses Programms nicht verstellen.",
  };
}
