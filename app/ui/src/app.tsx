import { useCallback, useEffect, useRef, useState } from "react";
import { OrbView } from "@/components/orb-view";
import { Player } from "@/components/player";
import { Pairing } from "@/components/pairing";
import { Settings } from "@/components/settings";
import { StatusBar } from "@/components/status-bar";
import { TitleBar } from "@/components/title-bar";
import type { PlaybackProps } from "@/components/controls";
import { Button } from "@/components/ui/button";
import { Toaster } from "@/components/ui/toast";
import { useMessageToast } from "@/lib/messages";
import { useLanguage, resolveLanguage, t } from "@/i18n";
import { invoke, useRelay, type AudioApp, type Snapshot } from "@/lib/relay";
import { useFitHeight } from "@/lib/fit";
import { useApplyTheme } from "@/lib/theme";
import { useView } from "@/lib/view";

export function App() {
  useApplyTheme();
  const { setting, language } = useLanguage(); // this render again on a change of language: every text below follows it
  const { state, error, setError, call } = useRelay();
  const [apps, setApps] = useState<AudioApp[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const paired = state?.paired ?? false;
  const { view, setView } = useView();
  // die Einstellungen sind höher als der Player: das Fenster wächst mit ihrem Inhalt und geht danach auf seine Größe zurück
  const scroller = useRef<HTMLDivElement>(null), settingsPanel = useRef<HTMLDivElement>(null);
  useFitHeight(settingsOpen, settingsPanel, scroller);

  // tell the Rust side (tray menu, error messages, the own bot) which language is in use
  useEffect(() => { void invoke("set_language", { setting, resolved: resolveLanguage(setting) }).catch(console.error); }, [setting, language]);
  const loadApps = useCallback(() => { invoke<AudioApp[]>("list_apps").then(setApps, (e) => setError(String(e))); }, [setError]);
  useEffect(() => { if (paired) loadApps(); }, [paired, loadApps]);
  useMessageToast("command", error);
  useMessageToast("link", state?.link.message);
  // "the program is not running right now" is no error (the Rust side says so with captureWaiting)
  useMessageToast("capture", state?.captureNote, state?.captureWaiting ? "warning" : "error");
  useMessageToast("mute", state?.muteNote);
  // beide Ansichten bedienen dasselbe
  const playback = (current: Snapshot): PlaybackProps => ({
    state: current, apps, onReload: loadApps,
    onSelect: (selection) => void call("set_selection", { selection }),
    onToggle: () => void call(current.streaming ? "stop" : "start"),
    onMute: (on) => void call("set_mute_local", { on }),
    onAudio: (volume, bitrate) => call("set_audio", { volume, bitrate }),
  });
  return (
    <div className="flex h-full flex-col">
      <TitleBar settingsOpen={settingsOpen} onSettings={() => setSettingsOpen((o) => !o)} onBoard={() => void call("board_open")}
        orb={paired ? { on: view === "orb" && !settingsOpen, toggle: () => { setView(settingsOpen || view !== "orb" ? "orb" : "player"); setSettingsOpen(false); } } : undefined} />
      <div ref={scroller} className="content min-h-0 flex-1 overflow-y-auto">
        {settingsOpen ? (
          <div ref={settingsPanel} className="page-enter">
            <Settings about={state?.about} onRepository={() => void call("open_repository")} localAvailable={state?.localAvailable ?? true} paired={paired} mode={state?.settings.mode ?? "remote"} onSwitch={(mode) => void call("set_mode", { mode })} serverUrl={state?.settings.serverUrl ?? ""} onDone={() => setSettingsOpen(false)}
              localBot={state?.settings.mode === "local" ? state.local : null} onRestart={() => void call("restart_local")} onStop={() => void call("stop_local")} onInvite={() => void call("open_invite")} onRename={(name) => void call("rename_bot", { name })}
              onUnpair={() => void call("unpair").then((ok) => ok && setSettingsOpen(false))} />
          </div>
        ) : state && !paired ? (
          <div className="page-enter"><Pairing mode={state.settings.mode} onMode={(mode) => void call("set_mode", { mode })} serverUrl={state.settings.serverUrl} ownerId={state.settings.localOwnerId} localAvailable={state.localAvailable}
              onPair={(url, code) => call("pair", { url, code })} onSetup={(ownerId, token) => call("setup_local", { ownerId, token })} /></div>
        ) : state && view === "orb" ? (
          <main className="page-enter h-full">
            <OrbView {...playback(state)} onLeave={() => void call("leave")} />
          </main>
        ) : state && (
          <main className="page-enter p-3">
            <Player {...playback(state)} />
            <Button id="leave" variant="outline" className="mt-2 w-full font-mono text-xs" disabled={!state.link.bot.channel} onClick={() => void call("leave")}>{t("app.leaveChannel")}</Button>
          </main>
        )}
      </div>
      <StatusBar link={state?.link} localBot={state?.paired && state.settings.mode === "local" ? state.local : null} />
      <Toaster />
    </div>
  );
}
