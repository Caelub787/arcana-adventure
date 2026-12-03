/**
 * Scrolling a list while you are dragging something over it.
 *
 * A browser does not do this. While a drag is in progress the wheel and the
 * trackbar are both out of reach, so a list taller than its box can only be
 * dropped into as far as you can already see — and the folder you want is
 * always the one just off the bottom. The only way out is to drop it
 * somewhere wrong and drag it again, which is not a way out.
 *
 * So: while something is being dragged over the list, holding near its top or
 * bottom edge scrolls it, faster the closer to the edge you are. The same
 * thing every file manager does, and for the same reason.
 */
import { useEffect, type RefObject } from "react";

/** How close to an edge counts as asking to scroll. */
export const EDGE = 64;
/** The fastest it goes, in pixels per frame, right at the edge. */
export const FASTEST = 16;

/**
 * How far to scroll this frame, from where the pointer is.
 *
 * Negative is up. Zero anywhere but near an edge, so an ordinary drag across
 * the middle of a list does nothing at all — a list that crept while you were
 * aiming would be worse than one that did not move.
 *
 * It ramps rather than switching on: right at the edge it is quick, a
 * hair inside the band it is a crawl, which is what makes it possible to stop
 * where you meant to.
 */
export function scrollNudge(pointerY: number, top: number, bottom: number, edge = EDGE, fastest = FASTEST): number {
  if (bottom - top < edge * 2) return 0;   // too short a box to have edges
  const intoTop = pointerY - top;
  if (intoTop < edge) {
    // Outside the box entirely still counts: dragging above it means up.
    const how = Math.min(1, Math.max(0, (edge - intoTop) / edge));
    return -Math.ceil(how * fastest);
  }
  const intoBottom = bottom - pointerY;
  if (intoBottom < edge) {
    const how = Math.min(1, Math.max(0, (edge - intoBottom) / edge));
    return Math.ceil(how * fastest);
  }
  return 0;
}

/** Is there anywhere left to go in that direction? */
export const canScroll = (el: { scrollTop: number; scrollHeight: number; clientHeight: number }, by: number): boolean =>
  by < 0 ? el.scrollTop > 0 : el.scrollTop + el.clientHeight < el.scrollHeight - 1;

/**
 * Make one scrollable element scroll itself while a drag hovers near its
 * edges.
 *
 * Driven by animation frames rather than by the dragover events themselves:
 * a browser fires those every few hundred milliseconds when the pointer is
 * still, so a drag held steady at the bottom edge — which is exactly how
 * somebody asks for "keep going" — would otherwise scroll in lurches and
 * then stop.
 */
export function useDragScroll(ref: RefObject<HTMLElement | null>): void {
  useEffect(() => {
    const el = ref.current;
    if (!el) return;

    let pointerY: number | null = null;
    let frame = 0;

    const tick = () => {
      frame = 0;
      const box = ref.current;
      if (box && pointerY !== null) {
        const r = box.getBoundingClientRect();
        const by = scrollNudge(pointerY, r.top, r.bottom);
        if (by !== 0 && canScroll(box, by)) box.scrollTop += by;
        frame = requestAnimationFrame(tick);
      }
    };

    const follow = (e: DragEvent) => {
      pointerY = e.clientY;
      if (!frame) frame = requestAnimationFrame(tick);
    };
    const stop = () => {
      pointerY = null;
      if (frame) cancelAnimationFrame(frame);
      frame = 0;
    };

    el.addEventListener("dragover", follow);
    el.addEventListener("dragenter", follow);
    el.addEventListener("dragleave", stop);
    el.addEventListener("drop", stop);
    // The drag can end anywhere — dropped on something else, or cancelled
    // with Escape — and the list must not be left scrolling.
    document.addEventListener("dragend", stop);
    document.addEventListener("drop", stop);
    return () => {
      stop();
      el.removeEventListener("dragover", follow);
      el.removeEventListener("dragenter", follow);
      el.removeEventListener("dragleave", stop);
      el.removeEventListener("drop", stop);
      document.removeEventListener("dragend", stop);
      document.removeEventListener("drop", stop);
    };
  }, [ref]);
}
