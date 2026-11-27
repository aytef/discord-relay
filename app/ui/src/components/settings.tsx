import { ArrowLeft, Check, Copy, ExternalLink, Pipette } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { About } from "@/components/about";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { NO_LOCAL_BOT } from "@/components/pairing";
import type { About as AboutInfo, LocalBot, Mode } from "@/lib/relay";
import { DEFAULT_ACCENT, PRESETS, accentColors, css } from "@/lib/accent";
import { THEMES, useAccent, useTheme } from "@/lib/theme";
import { VIEWS, useView } from "@/lib/view";
import { cn } from "@/lib/utils";

const swatch = "relative flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border outline-offset-2";

/** `[label]` in Akzentfarbe über einer Einstellung (wie im harnessey). */
function Group({ label, aside, children }: { label: string; aside?: ReactNode; children: ReactNode }) {
  return (
    <section className="space-y-2.5">
      <h2 className="flex items-center gap-2 font-mono text-xs font-normal text-primary"><span>[{label}]</span><span className="ml-auto text-[11px] text-muted-foreground">{aside}</span></h2>
      {children}
    </section>
  );
}

/** Design (hell, dunkel, System) und Akzentfarbe. */
function Appearance() {
  const { theme, setTheme } = useTheme();
  const { accent, setAccent } = useAccent();
  const { view, setView } = useView();
  const own = accent !== null && !PRESETS.some((p) => p.hex === accent);
  return (
    <div className="space-y-5">
      {/* beide nebeneinander, damit alles in das feste Fenster passt */}
      <div className="flex gap-4">
      <Group label="ansicht">
        <div role="radiogroup" aria-label="Ansicht" className="inline-flex overflow-hidden rounded-sm border font-mono text-xs">
          {VIEWS.map((v) => (
            <button key={v.id} type="button" role="radio" aria-checked={view === v.id} onClick={() => setView(v.id)}
              className={cn("cursor-pointer px-3 py-1.5", view === v.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{v.label}</button>
          ))}
        </div>
      </Group>
      <Group label="theme">
        <div role="radiogroup" aria-label="Theme" title="„system“ folgt der Einstellung deines Betriebssystems." className="inline-flex overflow-hidden rounded-sm border font-mono text-xs">
          {THEMES.map((t) => (
            <button key={t.id} type="button" role="radio" aria-checked={theme === t.id} onClick={() => setTheme(t.id)}
              className={cn("cursor-pointer px-3 py-1.5", theme === t.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{t.label}</button>
          ))}
        </div>
      </Group>
      </div>
      <Group label="akzentfarbe" aside={accent === null ? "lila (standard)" : PRESETS.find((p) => p.hex === accent)?.name ?? accent}>
        <div role="radiogroup" aria-label="Akzentfarbe" className="flex flex-wrap items-center gap-3">
          {PRESETS.map((p) => {
            const on = accent === p.hex;
            return (
              <button key={p.name} type="button" role="radio" aria-checked={on} aria-label={p.name} title={p.name} onClick={() => setAccent(p.hex)}
                style={{ background: p.hex ? css(accentColors(p.hex).light) : DEFAULT_ACCENT }} className={cn(swatch, on && "outline-2 outline-primary")}>
                {on && <Check className="size-4 text-white" />}
              </button>
            );
          })}
          <label title="eigene farbe" className={cn(swatch, "overflow-hidden", own && "outline-2 outline-primary")} style={own ? { background: css(accentColors(accent).light) } : undefined}>
            <Pipette className={cn("size-4", own ? "text-white" : "text-muted-foreground")} />
            <input type="color" aria-label="Eigene Farbe wählen" value={accent ?? DEFAULT_ACCENT} onChange={(e) => setAccent(e.target.value)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
          </label>
        </div>
      </Group>
    </div>
  );
}

/** Ein Knopf, der erst beim zweiten Klick wirkt. */
function Confirm({ id, label, question, onConfirm }: { id: string; label: string; question: string; onConfirm: () => void }) {
  const [confirming, setConfirming] = useState(false);
  // die Rückfrage vor dem Entkoppeln verfällt von selbst
  useEffect(() => {
    if (!confirming) return;
    const timer = setTimeout(() => setConfirming(false), 5000);
    return () => clearTimeout(timer);
  }, [confirming]);
  return (
    <Button id={id} variant={confirming ? "destructive" : "outline"} className="w-full font-mono text-xs"
      onClick={() => { if (!confirming) return setConfirming(true); setConfirming(false); onConfirm(); }}>{confirming ? question : label}</Button>
  );
}

const LOCAL_STATE = { stopped: "angehalten", starting: "startet …", running: "läuft", error: "fehler" };

function LocalConnection({ bot, onRestart, onStop, onInvite, onRemove }: { bot: LocalBot; onRestart: () => void; onStop: () => void; onInvite: () => void; onRemove: () => void }) {
  const [copied, setCopied] = useState(false);
  // der Haken verschwindet von selbst wieder
  useEffect(() => {
    if (!copied) return;
    const timer = setTimeout(() => setCopied(false), 2000);
    return () => clearTimeout(timer);
  }, [copied]);
  const on = bot.state === "starting" || bot.state === "running";
  return (
    <div className="space-y-3">
      <Group label="eigener bot" aside={<span id="local-state">{LOCAL_STATE[bot.state]}</span>}>
        <p id="local-bot" className="text-xs break-words text-muted-foreground select-text">
          {bot.state === "running" ? `${bot.bot} · auf ${bot.servers} Server${bot.servers === 1 ? "" : "n"}` : bot.message || (on ? "Läuft nur, solange die App offen ist." : "Der Bot läuft gerade nicht. Beim nächsten Programmstart startet er wieder.")}
        </p>
        {bot.invite && (
          <div className="flex gap-2">
            <p id="invite" className="min-w-0 flex-1 truncate rounded-sm border px-3 py-1.5 font-mono text-[11px] select-text">{bot.invite}</p>
            <Button id="copy-invite" variant="outline" size="icon" aria-label={copied ? "Link kopiert" : "Einladungslink kopieren"} title={copied ? "Link kopiert" : "Einladungslink kopieren"}
              onClick={() => { void navigator.clipboard.writeText(bot.invite).then(() => setCopied(true), () => setCopied(false)); }}>{copied ? <Check /> : <Copy />}</Button>
            <Button id="open-invite" variant="outline" className="font-mono text-xs" title="Im Browser öffnen, um den Bot auf einen Server einzuladen" onClick={onInvite}><ExternalLink />einladen</Button>
          </div>
        )}
      </Group>
      <div className="flex gap-2">
        <Button id="restart" variant="outline" className="flex-1 font-mono text-xs" onClick={onRestart}>{on ? "bot neu starten" : "bot starten"}</Button>
        {on && <Button id="stop-bot" variant="outline" className="flex-1 font-mono text-xs" onClick={onStop}>bot stoppen</Button>}
      </div>
      <Confirm id="unpair" label="eigenen bot entfernen" question="wirklich? der token wird gelöscht" onConfirm={onRemove} />
    </div>
  );
}

const MODES: { id: Mode; label: string }[] = [{ id: "remote", label: "server-adresse" }, { id: "local", label: "eigener bot" }];

/** Zwischen beiden Arten wechseln; die Einrichtung der anderen bleibt gespeichert. */
function ModeSwitch({ mode, onSwitch }: { mode: Mode; onSwitch: (mode: Mode) => void }) {
  return (
    <div role="radiogroup" aria-label="Welcher Bot" title="Wechseln entfernt nichts: beide Einrichtungen bleiben gespeichert." className="flex overflow-hidden rounded-sm border font-mono text-xs">
      {MODES.map((m) => (
        <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} onClick={() => mode !== m.id && onSwitch(m.id)}
          className={cn("flex-1 cursor-pointer px-3 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", mode === m.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{m.label}</button>
      ))}
    </div>
  );
}

/** Mit welchem Bot die App gekoppelt ist, und das Entkoppeln. */
function Connection({ serverUrl, onUnpair }: { serverUrl: string; onUnpair: () => void }) {
  return (
    <div className="space-y-3">
      <Group label="server">
        <p id="server" className="rounded-sm border px-3 py-2 font-mono text-xs break-all select-text">{serverUrl}</p>
      </Group>
      <Group label="kopplung">
        <p className="text-xs text-muted-foreground">Zum erneuten Koppeln brauchst du einen neuen Code: dem Bot per Direktnachricht /pair schicken.</p>
        <Confirm id="unpair" label="entkoppeln" question="wirklich entkoppeln?" onConfirm={onUnpair} />
      </Group>
    </div>
  );
}

type Props = { about?: AboutInfo; onRepository: () => void; localAvailable: boolean; paired: boolean; mode: Mode; onSwitch: (mode: Mode) => void; serverUrl: string; localBot: LocalBot | null; onRestart: () => void; onStop: () => void; onInvite: () => void; onUnpair: () => void; onDone: () => void };

/** `localBot`: gesetzt, wenn die App ihren eigenen Bot benutzt. */
export function Settings({ about, onRepository, localAvailable, paired, mode, onSwitch, serverUrl, localBot, onRestart, onStop, onInvite, onUnpair, onDone }: Props) {
  return (
    <Tabs defaultValue="appearance" className="gap-0">
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <Button id="done" variant="ghost" size="icon" aria-label="Zurück" title="Zurück" onClick={onDone}><ArrowLeft /></Button>
        <TabsList className="flex-1">
          <TabsTrigger value="appearance" className="font-mono text-xs">darstellung</TabsTrigger>
          <TabsTrigger value="connection" className="font-mono text-xs">verbindung</TabsTrigger>
          <TabsTrigger value="info" className="font-mono text-xs">info</TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="appearance" className="px-4 py-3"><Appearance /></TabsContent>
      <TabsContent value="info" className="px-4 py-3"><About about={about} onRepository={onRepository} /></TabsContent>
      <TabsContent value="connection" className="px-4 py-3">
        <div className="space-y-3">
          <ModeSwitch mode={mode} onSwitch={onSwitch} />
          {mode === "local" && !localAvailable ? <p id="no-local-bot" className="text-xs text-muted-foreground">{NO_LOCAL_BOT}</p> : !paired ? (
            <>
              <p id="not-set-up" className="text-xs text-muted-foreground">{mode === "local" ? "Der eigene Bot ist noch nicht eingerichtet." : "Noch mit keinem Server gekoppelt."}</p>
              <Button id="set-up" className="w-full font-mono text-xs" onClick={onDone}>jetzt einrichten</Button>
            </>
          ) : localBot ? <LocalConnection bot={localBot} onRestart={onRestart} onStop={onStop} onInvite={onInvite} onRemove={onUnpair} /> : <Connection serverUrl={serverUrl} onUnpair={onUnpair} />}
        </div>
      </TabsContent>
    </Tabs>
  );
}
