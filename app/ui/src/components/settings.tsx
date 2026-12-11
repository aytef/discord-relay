import { ArrowLeft, Check, Copy, Download, ExternalLink, Pipette, Upload } from "lucide-react";
import { useEffect, useState, type ReactNode } from "react";
import { About } from "@/components/about";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { noLocalBot } from "@/components/pairing";
import { LANGUAGES, t, tn, useLanguage, type Key } from "@/i18n";
import { invoke, type About as AboutInfo, type LocalBot, type Mode } from "@/lib/relay";
import { DEFAULT_ACCENT, PRESETS, accentColors, css } from "@/lib/accent";
import { THEMES, useAccent, useTheme } from "@/lib/theme";
import { VIEWS, useView } from "@/lib/view";
import { cn } from "@/lib/utils";
import { Tip } from "@/components/ui/tooltip";

const accentName = (hex: string) => { const preset = PRESETS.find((p) => p.hex === hex); return preset ? t(`accent.${preset.id}` as Key) : hex; };
const swatch = "relative flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full border outline-offset-2";

/** `[label]` in Akzentfarbe über einer Einstellung. */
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
  const { setting, choose } = useLanguage();
  const own = accent !== null && !PRESETS.some((p) => p.hex === accent);
  const languages = [{ value: "auto", label: t("settings.languageAuto") }, ...LANGUAGES.map((l) => ({ value: l.code, label: l.name }))];
  return (
    <div className="space-y-5">
      {/* beide nebeneinander, damit alles in das feste Fenster passt */}
      <div className="flex gap-4">
      <Group label={t("settings.view")}>
        <div role="radiogroup" aria-label={t("settings.viewLabel")} className="inline-flex overflow-hidden rounded-sm border font-mono text-xs">
          {VIEWS.map((v) => (
            <button key={v} type="button" role="radio" aria-checked={view === v} onClick={() => setView(v)}
              className={cn("cursor-pointer px-3 py-1.5", view === v ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{t(`view.${v}`)}</button>
          ))}
        </div>
      </Group>
      <Group label={t("settings.theme")}>
        <Tip label={t("settings.themeSystemHint")}><div role="radiogroup" aria-label={t("settings.themeLabel")} className="inline-flex overflow-hidden rounded-sm border font-mono text-xs">
          {THEMES.map((id) => (
            <button key={id} type="button" role="radio" aria-checked={theme === id} onClick={() => setTheme(id)}
              className={cn("cursor-pointer px-3 py-1.5", theme === id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{t(`theme.${id}`)}</button>
          ))}
        </div></Tip>
      </Group>
      </div>
      <Group label={t("settings.language")}>
        <Select items={languages} value={setting} onValueChange={(code) => code && choose(code)}>
          <SelectTrigger id="language" aria-label={t("settings.languageLabel")} className="w-full font-mono text-xs"><SelectValue /></SelectTrigger>
          <SelectContent alignItemWithTrigger={false} className="max-h-60">
            {languages.map((l) => <SelectItem key={l.value} value={l.value} className="font-mono text-xs">{l.label}</SelectItem>)}
          </SelectContent>
        </Select>
      </Group>
      <Group label={t("settings.accent")} aside={accent === null ? t("settings.purpleDefault") : accentName(accent)}>
        <div role="radiogroup" aria-label={t("settings.accentLabel")} className="flex flex-wrap items-center gap-3">
          {PRESETS.map((p) => {
            const on = accent === p.hex;
            const name = t(`accent.${p.id}` as Key);
            return (
              <Tip key={p.id} label={name}><button type="button" role="radio" aria-checked={on} aria-label={name} onClick={() => setAccent(p.hex)}
        style={{ background: p.hex ? css(accentColors(p.hex).light) : DEFAULT_ACCENT }} className={cn(swatch, on && "outline-2 outline-primary")}>
                {on && <Check className="size-4 text-white" />}
              </button></Tip>
            );
          })}
          <Tip label={t("settings.accentOwn")}><label className={cn(swatch, "overflow-hidden", own && "outline-2 outline-primary")} style={own ? { background: css(accentColors(accent).light) } : undefined}>
            <Pipette className={cn("size-4", own ? "text-white" : "text-muted-foreground")} />
            <input type="color" aria-label={t("settings.accentPick")} value={accent ?? DEFAULT_ACCENT} onChange={(e) => setAccent(e.target.value)} className="absolute inset-0 size-full cursor-pointer opacity-0" />
          </label></Tip>
        </div>
      </Group>
    </div>
  );
}

const BACKUP_FILTER = { extensions: ["relaybackup"] };
const HEX = /^#[0-9a-f]{6}$/i;

/** Einstellungen und Soundboard (mit den Klängen) in eine Datei sichern oder aus ihr zurückholen. */
function Backup() {
  const { theme, setTheme } = useTheme();
  const { accent, setAccent } = useAccent();
  const { view, setView } = useView();
  const { setting, choose } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ text: string; error: boolean } | null>(null);
  const dialog = window.__TAURI__.dialog;

  const run = async (job: () => Promise<string | null>) => {
    setBusy(true);
    setNote(null);
    try {
      const text = await job();
      if (text !== null) setNote({ text, error: false });
    } catch (e) {
      setNote({ text: String(e), error: true });
    } finally {
      setBusy(false);
    }
  };

  const exportAll = () => run(async () => {
    const path = await dialog?.save({ title: t("backup.exportTitle"), defaultPath: "relay.relaybackup", filters: [{ name: t("backup.fileType"), ...BACKUP_FILTER }] });
    if (!path) return null;
    await invoke("backup_export", { path, ui: { theme, accent, view, language: setting } });
    return t("backup.exported");
  });

  const importAll = () => run(async () => {
    const picked = await dialog?.open({ multiple: false, title: t("backup.importTitle"), filters: [{ name: t("backup.fileType"), ...BACKUP_FILTER }] });
    const path = Array.isArray(picked) ? picked[0] : picked;
    if (!path) return null;
    if (!(await dialog?.ask(t("backup.confirm"), { title: t("backup.importTitle"), kind: "warning" }))) return null;
    const got = await invoke<{ app: { ui?: { theme?: string; accent?: string | null; view?: string; language?: string } } | null; sounds: number | null; skipped: number }>("backup_import", { path });
    const ui = got.app?.ui;
    if (ui) {
      if ((THEMES as string[]).includes(ui.theme ?? "")) setTheme(ui.theme as (typeof THEMES)[number]);
      if (ui.accent === null || HEX.test(ui.accent ?? "")) setAccent(ui.accent ?? null);
      if ((VIEWS as string[]).includes(ui.view ?? "")) setView(ui.view as (typeof VIEWS)[number]);
      if (ui.language && (ui.language === "auto" || LANGUAGES.some((l) => l.code === ui.language))) choose(ui.language);
    }
    const parts = [got.app ? t("backup.settingsRestored") : "", got.sounds === null ? "" : tn("backup.soundsRestored", got.sounds)].filter(Boolean);
    return parts.join(" · ") + (got.skipped ? ` · ${tn("backup.skipped", got.skipped)}` : "");
  });

  return (
    <div className="space-y-5">
      <Group label={t("backup.group")}>
        <p className="text-xs text-muted-foreground">{t("backup.hint")}</p>
        <div className="flex gap-2">
          <Button id="backup-export" variant="outline" className="flex-1 font-mono text-xs" disabled={busy} onClick={() => void exportAll()}><Download />{t("backup.export")}</Button>
          <Button id="backup-import" variant="outline" className="flex-1 font-mono text-xs" disabled={busy} onClick={() => void importAll()}><Upload />{t("backup.import")}</Button>
        </div>
        {note && <p id="backup-note" role="status" className={cn("text-xs break-words select-text", note.error ? "text-destructive" : "text-muted-foreground")}>{note.text}</p>}
      </Group>
      <p className="text-[11px] text-muted-foreground">{t("backup.excluded")}</p>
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

/** Der Name, den Discord für den Bot zeigt. Gespeichert wird er bei Discord; die Antwort kommt vom Bot. */
function BotName({ bot, onRename }: { bot: LocalBot; onRename: (name: string) => void }) {
  // ohne die alte Kennung („name#1234“)
  const current = bot.bot.replace(/#\d{1,4}$/, "");
  const [name, setName] = useState(current);
  useEffect(() => { setName(current); }, [current]);
  const changed = name.trim() !== current && name.trim().length >= 2;
  return (
    <Group label={t("local.name")}>
      <form className="flex gap-2" onSubmit={(e) => { e.preventDefault(); if (changed && !bot.renaming) onRename(name.trim()); }}>
        <Input id="bot-name" value={name} maxLength={32} aria-label={t("local.name")} className="min-w-0 flex-1 font-mono text-xs" onChange={(e) => setName(e.target.value)} />
        <Button id="rename-bot" type="submit" variant="outline" className="font-mono text-xs" disabled={!changed || bot.renaming}>{bot.renaming ? t("local.nameBusy") : t("local.nameSave")}</Button>
      </form>
      <p className="text-[11px] text-muted-foreground">{t("local.nameHint")}</p>
    </Group>
  );
}

function LocalConnection({ bot, onRestart, onStop, onInvite, onRename, onRemove }: { bot: LocalBot; onRestart: () => void; onStop: () => void; onInvite: () => void; onRename: (name: string) => void; onRemove: () => void }) {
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
      <Group label={t("local.group")} aside={<span id="local-state">{t(`local.state.${bot.state}`)}</span>}>
        <p id="local-bot" className="text-xs break-words text-muted-foreground select-text">
          {bot.state === "running" ? tn("local.running", bot.servers, { bot: bot.bot }) : bot.message || (on ? t("local.onlyWhileOpen") : t("local.notRunning"))}
        </p>
        {bot.invite && (
          <div className="flex gap-2">
            <p id="invite" className="min-w-0 flex-1 truncate rounded-sm border px-3 py-1.5 font-mono text-[11px] select-text">{bot.invite}</p>
            <Tip label={copied ? t("local.copied") : t("local.copy")}><Button id="copy-invite" variant="outline" size="icon" aria-label={copied ? t("local.copied") : t("local.copy")} onClick={() => { void navigator.clipboard.writeText(bot.invite).then(() => setCopied(true), () => setCopied(false)); }}>{copied ? <Check /> : <Copy />}</Button></Tip>
            <Tip label={t("local.openTitle")}><Button id="open-invite" variant="outline" className="font-mono text-xs" onClick={onInvite}><ExternalLink />{t("local.invite")}</Button></Tip>
          </div>
        )}
      </Group>
      {bot.state === "running" && <BotName bot={bot} onRename={onRename} />}
      <div className="flex gap-2">
        <Button id="restart" variant="outline" className="flex-1 font-mono text-xs" onClick={onRestart}>{on ? t("local.restart") : t("local.start")}</Button>
        {on && <Button id="stop-bot" variant="outline" className="flex-1 font-mono text-xs" onClick={onStop}>{t("local.stop")}</Button>}
      </div>
      <Confirm id="unpair" label={t("local.remove")} question={t("local.removeConfirm")} onConfirm={onRemove} />
    </div>
  );
}

const MODES: { id: Mode; label: Key }[] = [{ id: "remote", label: "pair.tabServer" }, { id: "local", label: "pair.tabOwn" }];

/** Zwischen beiden Arten wechseln; die Einrichtung der anderen bleibt gespeichert. */
function ModeSwitch({ mode, onSwitch }: { mode: Mode; onSwitch: (mode: Mode) => void }) {
  return (
    <Tip label={t("mode.hint")}><div role="radiogroup" aria-label={t("mode.label")} className="flex overflow-hidden rounded-sm border font-mono text-xs">
      {MODES.map((m) => (
        <button key={m.id} type="button" role="radio" aria-checked={mode === m.id} onClick={() => mode !== m.id && onSwitch(m.id)}
          className={cn("flex-1 cursor-pointer px-3 py-1.5 outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-inset", mode === m.id ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:bg-muted")}>{t(m.label)}</button>
      ))}
    </div></Tip>
  );
}

/** Mit welchem Bot die App gekoppelt ist, und das Entkoppeln. */
function Connection({ serverUrl, onUnpair }: { serverUrl: string; onUnpair: () => void }) {
  return (
    <div className="space-y-3">
      <Group label={t("conn.server")}>
        <p id="server" className="rounded-sm border px-3 py-2 font-mono text-xs break-all select-text">{serverUrl}</p>
      </Group>
      <Group label={t("conn.pairing")}>
        <p className="text-xs text-muted-foreground">{t("conn.newCode")}</p>
        <Confirm id="unpair" label={t("conn.unpair")} question={t("conn.unpairConfirm")} onConfirm={onUnpair} />
      </Group>
    </div>
  );
}

type Props = { about?: AboutInfo; onRepository: () => void; localAvailable: boolean; paired: boolean; mode: Mode; onSwitch: (mode: Mode) => void; serverUrl: string; localBot: LocalBot | null; onRestart: () => void; onStop: () => void; onInvite: () => void; onRename: (name: string) => void; onUnpair: () => void; onDone: () => void };

/** `localBot`: gesetzt, wenn die App ihren eigenen Bot benutzt. */
export function Settings({ about, onRepository, localAvailable, paired, mode, onSwitch, serverUrl, localBot, onRestart, onStop, onInvite, onRename, onUnpair, onDone }: Props) {
  return (
    <Tabs defaultValue="appearance" className="gap-0">
      <div className="flex items-center gap-2 border-b px-3 py-2">
        <Tip label={t("settings.back")}><Button id="done" variant="ghost" size="icon" aria-label={t("settings.back")} onClick={onDone}><ArrowLeft /></Button></Tip>
        <TabsList className="flex-1">
          <TabsTrigger value="appearance" className="font-mono text-xs">{t("settings.tabAppearance")}</TabsTrigger>
          <TabsTrigger value="connection" className="font-mono text-xs">{t("settings.tabConnection")}</TabsTrigger>
          <TabsTrigger value="backup" className="font-mono text-xs">{t("settings.tabBackup")}</TabsTrigger>
          <TabsTrigger value="info" className="font-mono text-xs">{t("settings.tabInfo")}</TabsTrigger>
        </TabsList>
      </div>
      <TabsContent value="appearance" className="px-4 py-3"><Appearance /></TabsContent>
      <TabsContent value="backup" className="px-4 py-3"><Backup /></TabsContent>
      <TabsContent value="info" className="px-4 py-3"><About about={about} onRepository={onRepository} /></TabsContent>
      <TabsContent value="connection" className="px-4 py-3">
        <div className="space-y-3">
          <ModeSwitch mode={mode} onSwitch={onSwitch} />
          {mode === "local" && !localAvailable ? <p id="no-local-bot" className="text-xs text-muted-foreground">{noLocalBot()}</p> : !paired ? (
            <>
              <p id="not-set-up" className="text-xs text-muted-foreground">{mode === "local" ? t("conn.notSetUpLocal") : t("conn.notSetUpRemote")}</p>
              <Button id="set-up" className="w-full font-mono text-xs" onClick={onDone}>{t("conn.setUp")}</Button>
            </>
          ) : localBot ? <LocalConnection bot={localBot} onRestart={onRestart} onStop={onStop} onInvite={onInvite} onRename={onRename} onRemove={onUnpair} /> : <Connection serverUrl={serverUrl} onUnpair={onUnpair} />}
        </div>
      </TabsContent>
    </Tabs>
  );
}
