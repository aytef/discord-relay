// Oberfläche: fragt den Stand regelmäßig ab (ein Weg für alles, nichts kann auseinanderlaufen).
const invoke = window.__TAURI__.core.invoke;
const $ = (id) => document.getElementById(id);
let apps = [];
let state = null;
let localError = "";
let editingVolume = false;

const SEGMENTS = 32;
const segments = Array.from({ length: SEGMENTS }, () => document.createElement("b"));
$("level").append(...segments);
/** Pegel 0…1000 auf einer Dezibel-Skala (-48 dB … 0 dB): leise Stellen bleiben sichtbar. */
function showLevel(value) {
  const db = value > 0 ? 20 * Math.log10(value / 1000) : -100;
  const share = Math.max(0, Math.min(1, (db + 48) / 48));
  const lit = Math.round(share * SEGMENTS);
  segments.forEach((s, i) => s.classList.toggle("on", i < lit));
  $("level").setAttribute("aria-valuenow", String(Math.round(share * 100)));
}

const BADGE = { offline: "getrennt", connecting: "verbinde …", retrying: "neuer versuch …", online: "verbunden" };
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
  const { paired, link, streaming, level, settings, captureNote, muteNote } = state;
  // während des ersten Koppelns bleibt das Formular stehen
  $("pairing").hidden = paired;
  $("main").hidden = !paired;
  if (!paired && !$("url").value) $("url").value = settings.serverUrl;
  const text = BADGE[link.state] ?? BADGE.offline;
  $("badge-text").textContent = text;
  $("badge").dataset.state = link.state;
  const message = localError || captureNote || muteNote || link.message;
  $("message").hidden = !message;
  $("message").textContent = message;
  $("toggle").classList.toggle("on", streaming);
  $("toggle").setAttribute("aria-label", streaming ? "stopp" : "start");
  $("toggle-text").textContent = streaming ? (link.bot.streaming ? "läuft" : "startet …") : "start";
  $("toggle").disabled = !streaming && !settings.selection;
  showLevel(streaming ? level : 0);
  // „hier stumm“ geht nur für ein einzelnes Programm
  const single = settings.selection?.kind === "app";
  $("mute").checked = settings.muteLocal;
  $("mute").disabled = !single;
  $("mute-row").classList.toggle("disabled", !single);
  const muted = single && settings.muteLocal && streaming && link.bot.streaming;
  $("mute-hint").textContent = !single ? "nur für ein einzelnes Programm" : muted ? "hier gerade fast unhörbar. lautstärke dieses programms nicht verstellen" : "während des Sendens am PC fast unhörbar, im Kanal normal";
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
$("mute").addEventListener("change", () => call("set_mute_local", { on: $("mute").checked }));
$("minimize").addEventListener("click", () => invoke("window_minimize"));
$("close").addEventListener("click", () => invoke("window_close"));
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
