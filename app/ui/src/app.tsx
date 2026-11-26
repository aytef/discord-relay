import { useCallback, useEffect, useState } from "react";
import { Appearance } from "@/components/appearance";
import { Pairing } from "@/components/pairing";
import { Sound } from "@/components/sound";
import { Source } from "@/components/source";
import { StatusBar } from "@/components/status-bar";
import { TitleBar } from "@/components/title-bar";
import { Transport } from "@/components/transport";
import { invoke, useRelay, type AudioApp } from "@/lib/relay";
import { useApplyTheme } from "@/lib/theme";

export function App() {
  useApplyTheme();
  const { state, error, setError, call } = useRelay();
  const [apps, setApps] = useState<AudioApp[]>([]);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const paired = state?.paired ?? false;

  const loadApps = useCallback(() => { invoke<AudioApp[]>("list_apps").then(setApps, (e) => setError(String(e))); }, [setError]);
  useEffect(() => { if (paired) loadApps(); }, [paired, loadApps]);
  const message = error || state?.captureNote || state?.muteNote || state?.link.message;
  return (
    <div className="flex h-full flex-col">
      <TitleBar settingsOpen={settingsOpen} onSettings={() => setSettingsOpen((o) => !o)} />
      <div className="content min-h-0 flex-1 overflow-y-auto">
        {message && <p id="message" role="status" className="border-b border-l-2 border-l-primary bg-accent px-4 py-2 text-[13px] break-words text-accent-foreground select-text">{message}</p>}
        {settingsOpen ? <div className="page-enter"><Appearance onDone={() => setSettingsOpen(false)} /></div> : state && !paired ? (
          <div className="page-enter"><Pairing serverUrl={state.settings.serverUrl} onPair={(url, code) => call("pair", { url, code })} /></div>
        ) : state && (
          <main className="page-enter">
            <Transport state={state} onToggle={() => void call(state.streaming ? "stop" : "start")} onLeave={() => void call("leave")} onUnpair={() => void call("unpair")} />
            <Source state={state} apps={apps} onReload={loadApps} onSelect={(selection) => void call("set_selection", { selection })} onMute={(on) => void call("set_mute_local", { on })} />
            <Sound volume={state.settings.volume} bitrate={state.settings.bitrate} onChange={(volume, bitrate) => call("set_audio", { volume, bitrate })} />
          </main>
        )}
      </div>
      <StatusBar link={state?.link} />
    </div>
  );
}
