import { AudioLines, Headphones, HeadphoneOff, Play, RefreshCw, Square, Volume1, Volume2, VolumeX } from "lucide-react";
import { useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Slider } from "@/components/ui/slider";
import type { AudioApp, Selection, Snapshot } from "@/lib/relay";
import { cn } from "@/lib/utils";

const SEGMENTS = 32;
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
const NO_APPS = "Fehlt ein Programm: dort kurz etwas abspielen und die Liste neu laden.";
const appKey = (a: { pid: number; name: string }) => `app:${a.pid}:${a.name}`;
// die beiden Knöpfe neben „Start“: Symbol mit kurzer Beschriftung darunter
const side = "mt-1.5 h-[52px] w-24 flex-col gap-1 py-1.5 font-mono text-[11px] font-normal text-muted-foreground";

/** Pegel 0…1000 auf einer Dezibel-Skala (-48 dB … 0 dB): leise Stellen bleiben sichtbar. */
function Level({ value }: { value: number }) {
  const db = value > 0 ? 20 * Math.log10(value / 1000) : -100;
  const share = Math.max(0, Math.min(1, (db + 48) / 48));
  const lit = Math.round(share * SEGMENTS);
  return (
    <div id="level" role="meter" aria-label="Pegel" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(share * 100)} className="flex h-6 w-full gap-[3px]">
      {Array.from({ length: SEGMENTS }, (_, i) => <span key={i} data-on={i < lit || undefined} className="flex-1 rounded-[1px] bg-muted data-on:bg-primary" />)}
    </div>
  );
}

type Props = {
  state: Snapshot;
  apps: AudioApp[];
  onReload: () => void;
  onSelect: (s: Selection) => void;
  onToggle: () => void;
  onMute: (on: boolean) => void;
  onAudio: (volume: number, bitrate: number) => Promise<unknown>;
};

/** Alles zum Abspielen in einer Karte: Quelle, Pegel, Start/Stopp, „hier stumm“, Qualität und Lautstärke. */
export function Player({ state, apps, onReload, onSelect, onToggle, onMute, onAudio }: Props) {
  const { settings, streaming, link, level } = state;
  const bot = link.bot;
  const selected = settings.selection;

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
    { value: "all", label: "gesamter PC-Ton" },
  ];
  const value = !selected ? null : selected.kind === "app" ? appKey(match!) : selected.kind;
  const choose = (next: string | null) => {
    if (!next) return;
    const [kind, pid, ...name] = next.split(":");
    onSelect(kind === "app" ? { kind, pid: Number(pid), name: name.join(":") } : { kind: kind as "all" | "allExceptDiscord" });
  };

  // „hier stumm“ geht nur für ein einzelnes Programm
  const single = selected?.kind === "app";
  const muted = single && settings.muteLocal;
  const quiet = muted && streaming && bot.streaming;

  // während des Ziehens gilt der Wert des Reglers, nicht der (hinterherlaufende) gespeicherte
  const [dragged, setDragged] = useState<number | null>(null);
  const latest = useRef<number | null>(null);
  const percent = dragged ?? Math.round(settings.volume * 100);
  const VolumeIcon = percent === 0 ? VolumeX : percent < 60 ? Volume1 : Volume2;

  // eine Zeile unter dem Pegel; was gerade am wichtigsten ist, gewinnt. Der Kanal selbst steht in der Fußzeile.
  const warning = quiet ? "am PC fast unhörbar: lautstärke dieses programms nicht verstellen" : selected && selected.kind !== "app" ? HINT[selected.kind] : "";
  const stats = bot.streaming ? `puffer ${bot.buffered * 20} ms · aussetzer ${bot.underruns} · verworfen ${bot.dropped}` : "";
  const waiting = bot.channel ? "bereit." : streaming ? "verbinde mit deinem sprachkanal …" : "tritt in discord einem sprachkanal bei und drück start.";

  return (
    <div id="player" className="rounded-md border bg-muted/30 p-3">
      <div className="flex gap-2">
        <Select items={items} value={value} onValueChange={choose}>
          <SelectTrigger id="source" aria-label="Tonquelle" title={selected ? HINT[selected.kind] : NO_APPS} className="min-w-0 flex-1 font-mono text-xs"><SelectValue placeholder="— tonquelle wählen —" /></SelectTrigger>
          <SelectContent alignItemWithTrigger={false} className="max-h-72">
            {items.map((i) => <SelectItem key={i.value} value={i.value} className="font-mono text-xs">{i.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button id="refresh" variant="outline" size="icon" aria-label="Liste neu laden" title={NO_APPS} onClick={onReload}><RefreshCw /></Button>
      </div>

      <div className="mt-3"><Level value={streaming ? level : 0} /></div>
      <p id="info" className="mt-1.5 flex min-h-8 items-center justify-center text-center text-[11px] leading-4 text-muted-foreground">{warning || (stats && <span className="font-mono">{stats}</span>) || waiting}</p>

      <div className="mt-1.5 flex items-start justify-between">
        <span title={single ? "Am PC fast unhörbar, im Kanal normal laut" : "Nur für ein einzelnes Programm"}>
          <Button id="mute" variant="ghost" className={cn(side, muted && "bg-accent text-accent-foreground")} aria-pressed={muted} disabled={!single} onClick={() => onMute(!settings.muteLocal)}>
            {muted ? <HeadphoneOff /> : <Headphones />}hier stumm
          </Button>
        </span>
        <div className="flex flex-col items-center">
          <button type="button" id="toggle" aria-label={streaming ? "stopp" : "start"} disabled={!streaming && !selected} onClick={onToggle}
            className={cn("relative flex size-16 cursor-pointer items-center justify-center rounded-full border border-primary transition-colors outline-none focus-visible:ring-3 focus-visible:ring-ring/50 disabled:cursor-default disabled:opacity-40",
              streaming ? "text-primary hover:bg-accent" : "bg-primary text-primary-foreground hover:bg-primary/80 disabled:hover:bg-primary")}>
            {streaming && <span aria-hidden="true" className="absolute -inset-1.5 animate-pulse rounded-full border border-primary/40" />}
            {streaming ? <Square className="size-5 fill-current" /> : <Play className="size-6 translate-x-0.5 fill-current" />}
          </button>
          <p id="toggle-text" className="mt-2 font-mono text-[11px] tracking-[0.12em] uppercase">{streaming ? (bot.streaming ? "läuft" : "startet …") : "start"}</p>
        </div>
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button id="quality" variant="ghost" className={side} aria-label={`Qualität: ${settings.bitrate} kbit/s`} title="Qualität"><AudioLines />{settings.bitrate} kbit/s</Button>} />
          <DropdownMenuContent align="end" className="w-56">
            <DropdownMenuGroup>
              <DropdownMenuLabel className="font-mono text-[11px]">qualität</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={settings.bitrate} onValueChange={(v) => void onAudio(percent / 100, Number(v))}>
                {QUALITY.map((q) => <DropdownMenuRadioItem key={q.value} value={q.value} closeOnClick className="font-mono text-xs">{q.label}</DropdownMenuRadioItem>)}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
            <p className="px-1.5 pt-1 pb-0.5 text-[11px] text-muted-foreground">Begrenzt auch durch die Bitrate des Sprachkanals.</p>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>

      <div className="mt-2 flex items-center gap-2.5" title="Lautstärke im Kanal">
        <VolumeIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
        <Slider label="Lautstärke im Kanal" min={0} max={150} value={percent}
          onValueChange={(v) => { latest.current = v; setDragged(v); void onAudio(v / 100, settings.bitrate); }}
          onValueCommitted={(v) => { void onAudio(v / 100, settings.bitrate).then(() => { if (latest.current === v) setDragged(null); }); }} />
        <output id="volume-out" className="w-11 shrink-0 text-right font-mono text-[11px]">{percent} %</output>
      </div>
    </div>
  );
}
