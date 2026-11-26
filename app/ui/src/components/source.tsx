import { RefreshCw } from "lucide-react";
import { Section } from "@/components/section";
import { Button } from "@/components/ui/button";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Switch } from "@/components/ui/switch";
import type { AudioApp, Selection, Snapshot } from "@/lib/relay";
import { cn } from "@/lib/utils";

const HINT = {
  app: "Nur der Ton dieses Programms. Bei Browsern: alle Tabs dieses Browsers.",
  allExceptDiscord: "Alles, was der PC abspielt, außer der Discord-App (kein Echo). Benachrichtigungen sind dabei. Discord im Browser lässt sich so nicht ausschließen.",
  all: "Wirklich alles, auch die Stimmen aus Discord: das ergibt im Kanal ein Echo.",
};
const NO_APPS = "Die Liste zeigt Programme, die gerade Ton ausgeben oder kürzlich ausgegeben haben. Fehlt eines: dort kurz etwas abspielen und neu laden.";
const appKey = (a: { pid: number; name: string }) => `app:${a.pid}:${a.name}`;

type Props = { state: Snapshot; apps: AudioApp[]; onReload: () => void; onSelect: (s: Selection) => void; onMute: (on: boolean) => void };

export function Source({ state, apps, onReload, onSelect, onMute }: Props) {
  const { settings, streaming, link } = state;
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
  const quiet = single && settings.muteLocal && streaming && link.bot.streaming;
  return (
    <Section label="tonquelle">
      <div className="flex gap-2">
        <Select items={items} value={value} onValueChange={choose}>
          <SelectTrigger id="source" aria-label="Tonquelle" className="min-w-0 flex-1 font-mono text-xs"><SelectValue placeholder="— bitte wählen —" /></SelectTrigger>
          <SelectContent alignItemWithTrigger={false} className="max-h-72">
            {items.map((i) => <SelectItem key={i.value} value={i.value} className="font-mono text-xs">{i.label}</SelectItem>)}
          </SelectContent>
        </Select>
        <Button id="refresh" variant="outline" size="icon" aria-label="Liste neu laden" title="Liste neu laden" onClick={onReload}><RefreshCw /></Button>
      </div>
      <p className="mt-1.5 text-xs text-muted-foreground">{selected ? HINT[selected.kind] : NO_APPS}</p>
      <label id="mute-row" className={cn("mt-2 flex items-center gap-3 rounded-sm border px-3 py-1.5", single ? "cursor-pointer hover:bg-muted/50" : "opacity-50")}>
        <span className="flex-1">
          <span className="block font-mono text-xs font-semibold">hier stumm</span>
          <span id="mute-hint" className="block text-xs text-muted-foreground">{!single ? "nur für ein einzelnes Programm" : quiet ? "hier gerade fast unhörbar. lautstärke dieses programms nicht verstellen" : "am PC fast unhörbar, im Kanal normal"}</span>
        </span>
        <Switch id="mute" checked={settings.muteLocal} disabled={!single} onCheckedChange={onMute} />
      </label>
    </Section>
  );
}
