// Oberfläche: fragt den Stand regelmäßig ab (ein Weg für alles, nichts kann auseinanderlaufen).
const invoke = window.__TAURI__.core.invoke;
const $ = (id) => document.getElementById(id);
let apps = [];
let state = null;
let localError = "";
let editingVolume = false;

const BADGE = { offline: ["getrennt", ""], connecting: ["verbinde …", "busy"], retrying: ["neuer versuch …", "busy"], online: ["verbunden", "online"] };
const HINT = {
  app: "Nur der Ton dieses Programms. Bei Browsern: alle Tabs dieses Browsers.",
  allExceptDiscord: "Alles, was der PC abspielt, außer der Discord-App (kein Echo). Benachrichtigungen sind dabei. Discord im Browser lässt sich so nicht ausschließen.",
  all: "Wirklich alles, auch die Stimmen aus Discord: das ergibt im Kanal ein Echo.",
};

async function call(command, args) {
  try {
    const result = await invoke(command, args);
    localError = "";
    return result;
  } catch (e) {
    localError = String(e);
  } finally {
    await refresh();
  }
}

const key = (s) => (!s ? "" : s.kind === "app" ? `app:${s.name.toLowerCase()}:${s.pid}` : s.kind);

function renderSources() {
  const selected = state?.settings.selection;
  const options = [new Option("— bitte wählen —", "")];
  const list = [...apps];
  // das gespeicherte Programm bleibt wählbar, auch wenn es gerade nichts abspielt
  let match = selected?.kind === "app" ? list.find((a) => a.pid === selected.pid && a.name.toLowerCase() === selected.name.toLowerCase()) || list.find((a) => a.name.toLowerCase() === selected.name.toLowerCase()) : null;
  if (selected?.kind === "app" && !match) list.push((match = { name: selected.name, pid: selected.pid, playing: false, missing: true }));
  for (const a of list) {
    const same = list.filter((b) => b.name === a.name).length > 1;
    options.push(new Option(`${a.playing ? "♪ " : ""}${a.name.replace(/\.exe$/i, "")}${same ? ` (${a.pid})` : ""}${a.missing ? " (spielt gerade nichts)" : ""}`, `app:${a.pid}:${a.name}`));
  }
  options.push(new Option("alles außer Discord", "allExceptDiscord"), new Option("gesamter PC-Ton", "all"));
  $("source").replaceChildren(...options);
  $("source").value = !selected ? "" : selected.kind === "app" ? `app:${match.pid}:${match.name}` : selected.kind;
  $("source-hint").textContent = selected ? HINT[selected.kind] : "Die Liste zeigt Programme, die gerade Ton ausgeben oder kürzlich ausgegeben haben. Fehlt eines: dort kurz etwas abspielen und neu laden.";
}

async function loadApps() {
  try {
    apps = await invoke("list_apps");
  } catch (e) {
    localError = String(e);
  }
  renderSources();
}

function render() {
  const { paired, link, streaming, level, settings, captureNote } = state;
  // während des ersten Koppelns bleibt das Formular stehen
  $("pairing").hidden = paired;
  $("main").hidden = !paired;
  if (!paired && !$("url").value) $("url").value = settings.serverUrl;
  const [text, cls] = BADGE[link.state] ?? BADGE.offline;
  $("badge").textContent = text;
  $("badge").className = `badge ${cls}`;
  const message = localError || captureNote || link.message;
  $("message").hidden = !message;
  $("message").textContent = message;
  $("toggle").textContent = streaming ? "stopp" : "start";
  $("toggle").classList.toggle("on", streaming);
  $("toggle").disabled = !streaming && !settings.selection;
  $("level").value = streaming ? level : 0;
  $("channel").textContent = link.bot.channel ? `${link.bot.streaming ? "spielt in" : "bot ist in"} „${link.bot.channel}“` : streaming ? "verbinde mit deinem sprachkanal …" : "tritt in discord einem sprachkanal bei und drück start.";
  $("stats").textContent = link.bot.streaming ? `puffer ${link.bot.buffered * 20} ms · aussetzer ${link.bot.underruns} · verworfen ${link.bot.dropped}` : "";
  $("leave").disabled = !link.bot.channel;
  if (!editingVolume) {
    $("volume").value = Math.round(settings.volume * 100);
    $("volume-out").textContent = `${Math.round(settings.volume * 100)} %`;
  }
  $("bitrate").value = String(settings.bitrate);
}

async function refresh() {
  const before = key(state?.settings.selection);
  const wasPaired = state?.paired;
  state = await invoke("get_state");
  render();
  if (state.paired && !wasPaired) await loadApps();
  else if (key(state.settings.selection) !== before) renderSources();
}

$("pair-form").addEventListener("submit", (e) => {
  e.preventDefault();
  call("pair", { url: $("url").value, code: $("code").value }).then(() => { $("code").value = ""; });
});
$("refresh").addEventListener("click", loadApps);
$("source").addEventListener("change", () => {
  const value = $("source").value;
  if (!value) return;
  const [kind, pid, ...name] = value.split(":");
  call("set_selection", { selection: kind === "app" ? { kind, pid: Number(pid), name: name.join(":") } : { kind } }).then(renderSources);
});
$("toggle").addEventListener("click", () => call(state.streaming ? "stop" : "start"));
const audio = () => call("set_audio", { volume: Number($("volume").value) / 100, bitrate: Number($("bitrate").value) });
$("volume").addEventListener("input", () => { editingVolume = true; $("volume-out").textContent = `${$("volume").value} %`; audio(); });
$("volume").addEventListener("change", () => { editingVolume = false; });
$("bitrate").addEventListener("change", audio);
$("leave").addEventListener("click", () => call("leave"));
$("unpair").addEventListener("click", () => { if (confirm("App entkoppeln? Zum erneuten Koppeln brauchst du einen neuen Code aus /pair.")) call("unpair"); });

(async function loop() {
  try {
    await refresh();
  } catch (e) {
    console.error(e);
  }
  setTimeout(loop, state?.streaming ? 150 : 700);
})();
