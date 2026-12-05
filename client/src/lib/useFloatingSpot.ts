/**
 * Drag it, reset it, or let it centre itself in the space that is free.
 *
 * One hook for both the hotbar and the calendar, because they want exactly
 * the same three things and had two different half-answers to them. What
 * each one does with the result is its own business: the hotbar docks at
 * the bottom, the calendar pins to the top, and this only says how far to
 * slide from there, or where it was dropped.
 *
 * While a drag is happening the position is written straight to the
 * element rather than through React state. A setState per pointermove
 * re-renders the whole bar on every pixel, which is what made the hotbar
 * visibly lag behind the cursor; the state catches up when the drag stops.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { placementOf, savePlacement, clearPlacement, onScreen, type Placed } from "./devicePlacement";
import { centringOn, centringShift } from "./screenFurniture";

export interface FloatingSpot {
  /** Where it was dropped, or null to sit where it normally goes. */
  at: Placed | null;
  /** How far to slide from centre while it sits where it normally goes. */
  shift: number;
  /** Has this device been set to centre in the open space? */
  centred: boolean;
  setCentred: (on: boolean) => void;
  reset: () => void;
  /** Spread onto the grip: press and drag to move it. */
  grip: {
    onPointerDown: (e: React.PointerEvent) => void;
    onPointerMove: (e: React.PointerEvent) => void;
    onPointerUp: (e: React.PointerEvent) => void;
    onPointerCancel: (e: React.PointerEvent) => void;
  };
}

export function useFloatingSpot(
  what: string,
  ref: React.RefObject<HTMLElement | null>,
  onDoublePress?: () => void,
): FloatingSpot {
  const [at, setAt] = useState<Placed | null>(() => placementOf(what));
  const [centred, setCentredState] = useState(() => centringOn());
  const [shift, setShift] = useState(0);

  // Slide to the middle of what is free, and keep it there: the furniture
  // moves on its own (the side panel opens, the tab row wraps, the phone
  // unfolds), and a position worked out once would be wrong by then.
  useEffect(() => {
    if (at) { setShift(0); return; }
    const fit = () => setShift(centringShift(ref.current, centred));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(document.documentElement);
    if (ref.current) watch.observe(ref.current);
    for (const el of Array.from(document.querySelectorAll("[data-edge]"))) watch.observe(el);
    window.addEventListener("resize", fit);
    // Cheap and dull, and it covers the furniture that appears after this
    // ran: a side panel opening is a new element, which no observer set up
    // beforehand is watching.
    const beat = setInterval(fit, 1000);
    return () => { watch.disconnect(); window.removeEventListener("resize", fit); clearInterval(beat); };
  }, [ref, centred, at]);

  // Switching the setting moves both of them at once rather than on the
  // next reload, since it is the kind of thing you turn on to see.
  useEffect(() => {
    const heard = () => setCentredState(centringOn());
    window.addEventListener("arcana-centring-changed", heard);
    return () => window.removeEventListener("arcana-centring-changed", heard);
  }, []);

  const setCentred = useCallback((on: boolean) => {
    // Written here rather than only in the store so this component is right
    // immediately; the event puts the other one right.
    import("./screenFurniture").then((m) => m.setCentring(on));
    setCentredState(on);
  }, []);

  const reset = useCallback(() => { clearPlacement(what); setAt(null); }, [what]);

  const drag = useRef({ on: false, fromX: 0, fromY: 0, atX: 0, atY: 0 });
  const landed = useRef<Placed | null>(null);
  const lastTap = useRef<{ t: number; x: number; y: number } | null>(null);

  const onPointerDown = useCallback((e: React.PointerEvent) => {
    const el = ref.current;
    if (!el) return;
    // A second press in the same spot is the touch stand-in for a right
    // click, which a phone has not got.
    const now = Date.now();
    const last = lastTap.current;
    if (last && now - last.t < 350 && Math.abs(e.clientX - last.x) < 24 && Math.abs(e.clientY - last.y) < 24) {
      lastTap.current = null;
      onDoublePress?.();
      return;
    }
    lastTap.current = { t: now, x: e.clientX, y: e.clientY };

    const r = el.getBoundingClientRect();
    try { (e.target as HTMLElement).setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    drag.current = { on: true, fromX: e.clientX, fromY: e.clientY, atX: r.left, atY: r.top };
    // Into "somewhere of its own" up front, in one state change, so every
    // move after this can write to the element without the docked layout
    // fighting it back.
    if (!at) setAt({ x: r.left, y: r.top });
  }, [ref, at, onDoublePress]);

  const onPointerMove = useCallback((e: React.PointerEvent) => {
    if (!drag.current.on) return;
    // The button is not held any more, so the drag is over, whatever
    // swallowed the release. Without this the thing follows the pointer
    // for ever and the only way out is to reload.
    if (e.buttons === 0) { drag.current.on = false; return; }
    const el = ref.current;
    if (!el) return;
    const pos = onScreen(
      { x: drag.current.atX + (e.clientX - drag.current.fromX), y: drag.current.atY + (e.clientY - drag.current.fromY) },
      el.offsetWidth, el.offsetHeight,
    );
    landed.current = pos;
    el.style.left = `${pos.x}px`;
    el.style.top = `${pos.y}px`;
  }, [ref]);

  const onPointerUp = useCallback((e: React.PointerEvent) => {
    if (!drag.current.on) return;
    drag.current.on = false;
    try { (e.target as HTMLElement).releasePointerCapture(e.pointerId); } catch { /* already gone */ }
    const pos = landed.current;
    landed.current = null;
    if (pos) { savePlacement(what, pos); setAt(pos); }
  }, [what]);

  return {
    at, shift, centred, setCentred, reset,
    grip: { onPointerDown, onPointerMove, onPointerUp, onPointerCancel: onPointerUp },
  };
}
