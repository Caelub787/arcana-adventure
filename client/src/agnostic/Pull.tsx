/**
 * A slider you can actually hit.
 *
 * The browser's own slider is four pixels tall on a desktop. Miss it by
 * three and the press lands on whatever is behind it, which on a sheet
 * is a window that moves when you drag it, so the whole panel goes
 * flying and the page smears. That is not a styling problem, it is the
 * control being a hairline.
 *
 * So the hit area is the whole row, nearly thirty pixels of it, the
 * line through the middle is only what you see, and the press is
 * captured the moment it starts: once you are pulling, it stays pulled
 * even if your finger wanders off the top of the control, out of the
 * window, anywhere.
 *
 * Holding shift slows it to a fifth, for the last little bit.
 *
 * There is still a real range input in here, under everything and
 * invisible. It takes no pointer events, so it never fights with any of
 * the above, but it keeps the keyboard working: tab to it, then arrows,
 * page up and down, home and end.
 */
import React, { useCallback, useEffect, useRef } from "react";

/** Half the thumb, so the ends of the track are reachable. */
const PAD = 8;
/** How much slower shift makes it. */
const FINE = 5;

/** The colours already in use around the app, so nothing changes look. */
const TONES = {
  amber: { fill: "bg-amber-600", thumb: "border-amber-300 bg-amber-500" },
  violet: { fill: "bg-violet-500", thumb: "border-violet-300 bg-violet-400" },
  sky: { fill: "bg-sky-500", thumb: "border-sky-300 bg-sky-400" },
} as const;
export type PullTone = keyof typeof TONES;

export interface PullProps {
  value: number;
  min: number;
  max: number;
  step?: number;
  onChange: (n: number) => void;
  /** Width and spacing for the row. The height is fixed, so it stays easy to hit. */
  className?: string;
  title?: string;
  label?: string;
  disabled?: boolean;
  testId?: string;
  tone?: PullTone;
}

/** Keep a press on the slider from being read as a drag of the page. */
function holdEverythingElse(): () => void {
  const stop = (e: Event) => { e.preventDefault(); e.stopPropagation(); };
  window.addEventListener("dragstart", stop, true);
  window.addEventListener("selectstart", stop, true);
  return () => {
    window.removeEventListener("dragstart", stop, true);
    window.removeEventListener("selectstart", stop, true);
  };
}

export function Pull({
  value, min, max, step, onChange, className = "", title, label, disabled = false, testId, tone = "amber",
}: PullProps) {
  const paint = TONES[tone] ?? TONES.amber;
  const row = useRef<HTMLSpanElement | null>(null);
  const input = useRef<HTMLInputElement | null>(null);
  const from = useRef<{ x: number; value: number; release: () => void } | null>(null);

  // A slider taken off the screen mid-pull must not leave the page
  // unable to drag anything ever again.
  useEffect(() => () => { from.current?.release(); from.current = null; }, []);

  const span = max - min || 1;
  const tick = step && step > 0 ? step : span / 200;
  const at = Math.max(0, Math.min(1, (value - min) / span));

  const settle = useCallback((raw: number) => {
    const snapped = Math.round((raw - min) / tick) * tick + min;
    // Back through a fixed number of places: 0.1 steps otherwise land on
    // 0.30000000000000004 and the number beside the slider looks broken.
    const places = Math.max(0, Math.min(6, String(tick).split(".")[1]?.length ?? 0));
    return Number(Math.max(min, Math.min(max, snapped)).toFixed(places));
  }, [min, max, tick]);

  const valueAt = (clientX: number, shift: boolean) => {
    const el = row.current;
    const start = from.current;
    if (!el) return value;
    const r = el.getBoundingClientRect();
    const usable = Math.max(1, r.width - PAD * 2);
    // Shift moves it relative to where the press began, a fifth as fast,
    // so the last pixel of a long range is reachable.
    if (shift && start) return settle(start.value + ((clientX - start.x) / usable) * span / FINE);
    return settle(min + Math.max(0, Math.min(1, (clientX - r.left - PAD) / usable)) * span);
  };

  const down = (e: React.PointerEvent) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    from.current = { x: e.clientX, value, release: holdEverythingElse() };
    try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    input.current?.focus();
    // Shift from a standing start means "nudge from here", so the press
    // itself must not jump the value somewhere else first.
    if (!e.shiftKey) onChange(valueAt(e.clientX, false));
  };

  const move = (e: React.PointerEvent) => {
    if (!from.current) return;
    if (e.buttons === 0) { up(e); return; }
    e.preventDefault();
    e.stopPropagation();
    onChange(valueAt(e.clientX, e.shiftKey));
  };

  const up = (e: React.PointerEvent) => {
    if (!from.current) return;
    from.current.release();
    from.current = null;
    try { (e.currentTarget as Element).releasePointerCapture(e.pointerId); } catch { /* already gone */ }
  };

  return (
    <span
      ref={row}
      title={title}
      className={`relative inline-flex h-7 shrink-0 cursor-pointer touch-none select-none items-center ${disabled ? "opacity-40" : ""} ${className}`}
      // The sheet's window moves when its contents are dragged, so a
      // slider being pulled must never read as the block being moved.
      draggable={false}
      onDragStart={(e) => { e.preventDefault(); e.stopPropagation(); }}
      onMouseDown={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onPointerDown={down}
      onPointerMove={move}
      onPointerUp={up}
      onPointerCancel={up}
      data-testid={testId ? `${testId}-row` : undefined}
    >
      <span className="pointer-events-none absolute inset-x-0 top-1/2 h-1 -translate-y-1/2 rounded-full bg-stone-700" />
      <span
        className={`pointer-events-none absolute top-1/2 h-1 -translate-y-1/2 rounded-full ${paint.fill}`}
        style={{ left: PAD, width: `calc((100% - ${PAD * 2}px) * ${at})` }}
      />
      <span
        className={`pointer-events-none absolute top-1/2 h-3.5 w-3.5 -translate-x-1/2 -translate-y-1/2 rounded-full border ${paint.thumb}`}
        style={{ left: `calc(${PAD}px + (100% - ${PAD * 2}px) * ${at})` }}
      />
      <input
        ref={input}
        type="range"
        min={min} max={max} step={step ?? "any"}
        value={value}
        disabled={disabled}
        aria-label={label}
        onChange={(e) => onChange(settle(Number(e.target.value)))}
        className="pointer-events-none absolute inset-0 h-full w-full opacity-0"
        data-testid={testId}
      />
    </span>
  );
}
