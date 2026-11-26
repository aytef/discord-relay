import { StrictMode } from "react";
import { createRoot } from "react-dom/client";
import { App } from "@/app";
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
createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
