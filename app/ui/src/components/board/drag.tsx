// Ziehen mit dem Zeiger (nicht mit dem HTML5-Ziehen): Tauri fängt unter Windows alle Drag-Ereignisse der Seite ab, um Dateien auf das Fenster
// zu bekommen; der Zeiger-Weg bleibt davon unberührt und funktioniert überall gleich.
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type ReactNode, type RefObject } from "react";
import { createPortal } from "react-dom";
import type { Group, Sound } from "@/lib/board";
import { resolveDrop, type Drop, type DragItem, type Hit, type Indicator } from "@/lib/drop";

/** So weit muss der Zeiger wandern, bevor aus einem Klick ein Ziehen wird. */
const THRESHOLD = 5;
const EDGE = 28;

type Active = { item: DragItem; label: string; x: number; y: number; indicator: Indicator | null };
type Api = {
  active: Active | null;
  begin: (item: DragItem, label: string, e: ReactPointerEvent) => void;
  /** Hat gerade ein Ziehen geendet? Dann ist der Klick danach keiner. */
  justDragged: () => boolean;
};
const Context = createContext<Api>({ active: null, begin: () => {}, justDragged: () => false });
export const useDrag = () => useContext(Context);

/** Was liegt unter dem Zeiger? Die Elemente tragen `data-sound-id`/`data-sound-group`, `data-group-id` und `data-board-root`. */
function hitAt(x: number, y: number): Hit {
  const hit: Hit = { x, y };
  for (const el of document.elementsFromPoint(x, y)) {
    if (!(el instanceof HTMLElement)) continue;
    if (!hit.card && el.dataset.soundId !== undefined) {
      const r = el.getBoundingClientRect();
      hit.card = { id: el.dataset.soundId, group: el.dataset.soundGroup ?? "", left: r.left, width: r.width };
    } else if (!hit.group && el.dataset.groupId !== undefined) {
      const r = el.getBoundingClientRect();
      hit.group = { id: el.dataset.groupId, top: r.top, height: r.height };
    } else if (el.dataset.boardRoot !== undefined) hit.root = true;
  }
  return hit;
}

export function DragProvider({ sounds, groups, scroller, onDrop, children }: {
  sounds: Sound[]; groups: Group[]; scroller: RefObject<HTMLElement | null>; onDrop: (drop: Drop) => void; children: ReactNode;
}) {
  const [active, setActive] = useState<Active | null>(null);
  const world = useRef({ sounds, groups, onDrop });
  world.current = { sounds, groups, onDrop }; // der laufende Zug sieht immer den neuesten Stand
  const endedAt = useRef(-1e9);
  const cancel = useRef<(() => void) | null>(null);
  useEffect(() => () => cancel.current?.(), []);

  const begin = useCallback((item: DragItem, label: string, e: ReactPointerEvent) => {
    if (e.button !== 0 || cancel.current) return;
    const start = { x: e.clientX, y: e.clientY };
    let pointer = start, dragging = false, resolved: ReturnType<typeof resolveDrop> = null, frame = 0;

    const scroll = () => {
      const box = scroller.current?.getBoundingClientRect();
      if (box && scroller.current) {
        if (pointer.y < box.top + EDGE) scroller.current.scrollTop -= 10;
        else if (pointer.y > box.bottom - EDGE) scroller.current.scrollTop += 10;
      }
      frame = requestAnimationFrame(scroll);
    };
    const update = () => {
      resolved = resolveDrop(item, hitAt(pointer.x, pointer.y), world.current.sounds, world.current.groups);
      setActive({ item, label, x: pointer.x, y: pointer.y, indicator: resolved?.indicator ?? null });
    };
    const move = (ev: PointerEvent) => {
      pointer = { x: ev.clientX, y: ev.clientY };
      if (!dragging) {
        if (Math.hypot(pointer.x - start.x, pointer.y - start.y) < THRESHOLD) return;
        dragging = true;
        document.body.classList.add("board-dragging");
        frame = requestAnimationFrame(scroll);
      }
      update();
    };
    const finish = (commit: boolean) => {
      window.removeEventListener("pointermove", move);
      window.removeEventListener("pointerup", up);
      window.removeEventListener("pointercancel", abort);
      window.removeEventListener("keydown", key, true);
      cancelAnimationFrame(frame);
      cancel.current = null;
      document.body.classList.remove("board-dragging");
      setActive(null);
      if (!dragging) return;
      endedAt.current = performance.now();
      if (commit && resolved) world.current.onDrop(resolved.drop);
    };
    const up = () => finish(true);
    const abort = () => finish(false);
    const key = (ev: KeyboardEvent) => { if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); finish(false); } };
    window.addEventListener("pointermove", move);
    window.addEventListener("pointerup", up);
    window.addEventListener("pointercancel", abort);
    window.addEventListener("keydown", key, true);
    cancel.current = () => finish(false);
  }, [scroller]);

  const justDragged = useCallback(() => performance.now() - endedAt.current < 200, []);
  const api = useMemo(() => ({ active, begin, justDragged }), [active, begin, justDragged]);
  return (
    <Context.Provider value={api}>
      {children}
      {active && createPortal(
        <div className="pointer-events-none fixed z-50 max-w-40 truncate rounded-sm border border-primary bg-card px-2 py-1 font-mono text-xs shadow-md" style={{ left: active.x + 12, top: active.y + 12 }}>{active.label}</div>,
        document.body,
      )}
    </Context.Provider>
  );
}
