// Scrolling the player tracker's cards: by wheel, trackpad or finger, a card
// at a time once it comes to rest, and never the map underneath.
//
// It used to be left to the browser, with CSS scroll snapping, and two things
// went wrong on an iPad with a trackpad. The strip itself let the pointer
// through (only the cards caught it), so whenever the pointer was over the
// gap between two cards the scroll went to the map, which zoomed. And as the
// cards slid under the pointer it was over a card, then a gap, then a card,
// so the strip jerked while the whole map zoomed in and out behind it. Safari
// also fights a trackpad's stream of small scroll steps when snapping is on,
// pulling the strip back to the card it was leaving.
//
// So the strip takes every wheel event over it, moves by exactly what the
// trackpad says, and once the scrolling stops it glides to the nearest whole
// card. A finger scrolls it natively and gets the same tidy finish when it
// lets go.
import { useCallback, useEffect, useRef, useState } from "react";

/** How long scrolling has to stop for before the strip settles on a card. */
export const SETTLE_MS = 140;

/**
 * How far one wheel event moves the strip, in pixels along it. A trackpad
 * swipe is never perfectly straight, so the bigger of the two directions
 * counts, which also lets a sideways swipe move a strip that runs up and
 * down. A mouse wheel that counts in lines or pages is turned into pixels.
 */
export function wheelAlong(
  e: Pick<WheelEvent, "deltaX" | "deltaY" | "deltaMode">,
  vertical: boolean,
  page: number,
): number {
  const unit = e.deltaMode === 1 ? 16 : e.deltaMode === 2 ? page : 1;
  const main = vertical ? e.deltaY : e.deltaX;
  const cross = vertical ? e.deltaX : e.deltaY;
  return (Math.abs(main) >= Math.abs(cross) ? main : cross) * unit;
}

/** Where the nearest whole card starts, kept within how far the strip can go. */
export function wholeCardAt(pos: number, step: number, max: number): number {
  if (!(step > 0)) return pos;
  return Math.max(0, Math.min(Math.max(0, max), Math.round(pos / step) * step));
}

/**
 * Hooks a strip of cards up to scroll as above. `step` is one card and the
 * gap after it (or a ref holding it, when it is only worked out later in the
 * render). Returns the ref to put on the strip; `ref` is kept pointing at it
 * too, for whoever else needs the element.
 */
export function useCardStripScroll(
  ref: { current: HTMLDivElement | null },
  vertical: boolean,
  step: number | { current: number },
): (el: HTMLDivElement | null) => void {
  const [el, setEl] = useState<HTMLDivElement | null>(null);
  const live = useRef({ vertical, step });
  live.current = { vertical, step };
  const bind = useCallback((node: HTMLDivElement | null) => { ref.current = node; setEl(node); }, [ref]);

  useEffect(() => {
    if (!el) return;
    let timer = 0;
    let touching = false;
    const settle = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => {
        if (touching) return;
        const { vertical: v, step: st } = live.current;
        const s = typeof st === "number" ? st : st.current;
        const pos = v ? el.scrollTop : el.scrollLeft;
        const max = v ? el.scrollHeight - el.clientHeight : el.scrollWidth - el.clientWidth;
        const to = wholeCardAt(pos, s, max);
        if (Math.abs(to - pos) > 1) el.scrollTo(v ? { top: to, behavior: "smooth" } : { left: to, behavior: "smooth" });
      }, SETTLE_MS);
    };
    const onWheel = (e: WheelEvent) => {
      // Always ours, even with nothing to scroll: a wheel over the tracker
      // should never zoom the map or bounce the page.
      e.preventDefault();
      // A pinch on the trackpad arrives as a wheel with Ctrl held: nothing
      // to zoom here, and not the page either.
      if (e.ctrlKey) return;
      const { vertical: v } = live.current;
      const d = wheelAlong(e, v, v ? el.clientHeight : el.clientWidth);
      if (!d) return;
      if (v) el.scrollTop += d;
      else el.scrollLeft += d;
      settle();
    };
    const down = () => { touching = true; window.clearTimeout(timer); };
    const up = () => { touching = false; settle(); };
    el.addEventListener("wheel", onWheel, { passive: false });
    el.addEventListener("touchstart", down, { passive: true });
    el.addEventListener("touchend", up, { passive: true });
    el.addEventListener("touchcancel", up, { passive: true });
    // A flicked finger keeps it moving after it lets go: settle once it stops.
    el.addEventListener("scroll", settle, { passive: true });
    return () => {
      window.clearTimeout(timer);
      el.removeEventListener("wheel", onWheel);
      el.removeEventListener("touchstart", down);
      el.removeEventListener("touchend", up);
      el.removeEventListener("touchcancel", up);
      el.removeEventListener("scroll", settle);
    };
  }, [el]);

  return bind;
}
