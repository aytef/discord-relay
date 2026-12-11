// Fenster auf die Höhe des Inhalts bringen, solange eine Seite offen ist (Einstellungen, Handy-Zugang). Beim Schließen kehrt das Fenster
// auf seine alte Höhe zurück. Die Rust-Seite begrenzt die Höhe und schiebt das Fenster zurück auf den Bildschirm.
import { useEffect, type RefObject } from "react";
import { invoke } from "@/lib/relay";

/**
 * `panel`: der Inhalt in natürlicher Höhe (er darf nicht von der Fensterhöhe abhängen). `scroller`: der Bereich, in dem er liegt; alles
 * andere im Fenster (Titelleiste, Statusleiste) bleibt als feste Höhe dazu.
 */
export function useFitHeight(active: boolean, panel: RefObject<HTMLElement | null>, scroller: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const content = panel.current;
    if (!active || !content) return;
    let frame = 0, sent = 0;
    const fit = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => {
        const area = scroller.current;
        if (!area) return;
        const height = Math.ceil(document.documentElement.clientHeight - area.clientHeight + content.offsetHeight);
        if (height === sent) return;
        sent = height;
        void invoke("window_fit", { height }).catch(console.error);
      });
    };
    const watch = new ResizeObserver(fit);
    watch.observe(content);
    fit();
    return () => {
      watch.disconnect();
      cancelAnimationFrame(frame);
      void invoke("window_fit_end").catch(console.error);
    };
  }, [active, panel, scroller]);
}
