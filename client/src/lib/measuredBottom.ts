import { useCallback, useEffect, useRef, useState } from "react";

/**
 * Where an element's bottom edge really is on screen, kept current.
 *
 * For lining one thing up under another when the two are positioned
 * differently: the side panel is `fixed` to the screen, the buttons above
 * it sit inside the page, and a fixed guess at the gap between them is what
 * let the panel ride up over the buttons on an iPad.
 *
 * Nothing (null) until it has been measured. A 0 high box is not kept:
 * that is a hidden element, or iOS mid-relaunch with nothing laid out yet.
 */
export function useMeasuredBottom<T extends HTMLElement>(): [(el: T | null) => void, number | null] {
  const [bottom, setBottom] = useState<number | null>(null);
  const elRef = useRef<T | null>(null);
  const measure = useCallback(() => {
    const el = elRef.current;
    if (!el) return;
    const r = el.getBoundingClientRect();
    if (!r.height) return;
    const b = Math.round(r.bottom);
    setBottom((was) => (was === b ? was : b));
  }, []);
  const [el, setEl] = useState<T | null>(null);
  const ref = useCallback((node: T | null) => { elRef.current = node; setEl(node); }, []);

  useEffect(() => {
    if (!el) return;
    measure();
    const timers: number[] = [];
    // Coming back to an iOS home-screen app is when sizes read wrong, and no
    // resize event is promised to follow and put it right.
    const settle = () => {
      measure();
      requestAnimationFrame(measure);
      timers.push(window.setTimeout(measure, 300), window.setTimeout(measure, 1000));
    };
    const visible = () => { if (document.visibilityState === "visible") settle(); };
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(measure) : null;
    ro?.observe(el);
    ro?.observe(document.documentElement);
    // Not on scroll: nothing these line up sits in anything that scrolls,
    // and reading the layout on every frame of every scroll anywhere on the
    // page (the tracker's cards, a sheet) is work for nothing.
    window.addEventListener("resize", measure);
    window.addEventListener("orientationchange", settle);
    window.addEventListener("pageshow", settle);
    document.addEventListener("visibilitychange", visible);
    return () => {
      ro?.disconnect();
      window.removeEventListener("resize", measure);
      window.removeEventListener("orientationchange", settle);
      window.removeEventListener("pageshow", settle);
      document.removeEventListener("visibilitychange", visible);
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, [el, measure]);

  return [ref, bottom];
}
