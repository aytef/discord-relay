import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/app";
import { BoardView } from "@/components/board/board-view";
import { TooltipProvider } from "@/components/ui/tooltip";
import { applyAccent } from "@/lib/theme";
import "./index.css";

// kein Rechtsklick-Menü des Browsers („Neu laden“, „Drucken“ …). In Textfeldern bleibt es zum Einfügen; beim Entwickeln
// (`cargo tauri dev`) bleibt es überall, wegen „Untersuchen“
if (import.meta.env.PROD) {
  document.addEventListener("contextmenu", (e) => {
    if (!(e.target instanceof Element && e.target.closest('input:not([type="color"]):not([type="checkbox"]):not([type="radio"]):not([type="range"]), textarea'))) e.preventDefault();
  });
}

applyAccent(); // vor dem ersten Zeichnen, damit nichts umspringt
// dieselbe Seite, zwei Fenster: das Soundboard öffnet sie mit ?view=soundboard
const board = new URLSearchParams(location.search).get("view") === "soundboard";
if (board) {
  document.documentElement.classList.add("board");
  // Design, Akzent und Sprache stellt man im Hauptfenster ein; das andere Fenster liest sie beim Wechsel neu
  window.addEventListener("storage", (e) => { if (e.key?.startsWith("relay.")) location.reload(); });
}
createRoot(document.getElementById("root")!).render(<StrictMode><TooltipProvider>{board ? <BoardView /> : <App />}</TooltipProvider></StrictMode>);
