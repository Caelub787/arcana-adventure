/**
 * Centring something in the space that is actually free.
 *
 * The calendar strip and the hotbar are centred on the window. On a desktop
 * that is right: the middle of the window is the middle of the map. On a
 * phone that unfolds into a tablet it is not, because the left edge is a
 * column of tools and a stack of player cards, and the right edge is the
 * panel tabs and often an open side panel. The middle of the window is
 * somewhere under one of them.
 *
 * So: measure what is pinned to each edge, and centre in what is left. Off
 * centre on the device, centred in the part of it you can see.
 *
 * It is a choice per device rather than a setting on the account, for the
 * same reason the hotbar's position is: it is about the screen in front of
 * you, and a phone and a desktop want opposite answers.
 *
 * Nothing here is a list of components. A thing that gets in the way says
 * so with `data-edge="left"` or `data-edge="right"`, and this finds it. A
 * list of names here would be a second place to remember, and the day
 * somebody adds a dock to the left edge is the day it would be wrong.
 */

const CENTRING_KEY = "arcana_centre_in_open_space";

/** 8px, the gap this app leaves between things everywhere else. */
const GAP = 8;

/** Is this device set to centre in the open space rather than the window? */
export function centringOn(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return localStorage.getItem(CENTRING_KEY) === "1";
  } catch {
    return false;
  }
}

export function setCentring(on: boolean): void {
  try {
    if (on) localStorage.setItem(CENTRING_KEY, "1");
    else localStorage.removeItem(CENTRING_KEY);
    // Both the hotbar and the calendar watch for this, so switching it
    // moves them both at once rather than on the next reload.
    window.dispatchEvent(new CustomEvent("arcana-centring-changed"));
  } catch {
    /* private window */
  }
}

/** Edges of the part of the screen nothing is sitting on, within a band. */
export interface OpenSpace { left: number; right: number }

/**
 * What is free between `top` and `bottom`.
 *
 * The band matters: the player cards run down the left edge but start below
 * the calendar, so they are in the hotbar's way and not in the calendar's.
 * Asking "what is in the way of a thing at THIS height" gets that right
 * without either of them knowing the other exists.
 */
export function openSpace(top: number, bottom: number): OpenSpace {
  const vw = typeof window === "undefined" ? 1280 : window.innerWidth;
  let left = 0;
  let right = vw;
  if (typeof document === "undefined") return { left, right };

  for (const el of Array.from(document.querySelectorAll<HTMLElement>("[data-edge]"))) {
    const side = el.dataset.edge;
    if (side !== "left" && side !== "right") continue;
    const r = el.getBoundingClientRect();
    // Nothing of it on screen, or nowhere near this height: not in the way.
    if (r.width <= 0 || r.height <= 0) continue;
    if (r.bottom <= top || r.top >= bottom) continue;
    if (side === "left") left = Math.max(left, r.right + GAP);
    else right = Math.min(right, r.left - GAP);
  }

  // Everything in the way at once, which happens on a narrow phone: fall
  // back to the window rather than to a negative width.
  if (right - left < 80) return { left: 0, right: vw };
  return { left, right };
}

/**
 * How far to slide a window-centred thing. Positive is right.
 *
 * Two rules, and only the second is a choice:
 *
 * Always, it stops short of the furniture. A strip centred on the window
 * on a tablet reached far enough across the top to sit underneath the
 * panel tabs in the corner, which is what started all this.
 *
 * And optionally, it centres in what is free rather than on the window,
 * so on a folding phone it sits in the middle of the map instead of in
 * the middle of the device, which is somewhere under the side panel.
 *
 * Both clamped so it never hangs off an edge either, because out of one
 * corner and into the other is no better.
 */
export function centringShift(el: HTMLElement | null, centred: boolean): number {
  if (!el || typeof window === "undefined") return 0;
  const r = el.getBoundingClientRect();
  if (!r.width) return 0;
  const vw = window.innerWidth;
  const { left, right } = openSpace(r.top, r.bottom);
  const middle = (vw - r.width) / 2;

  let x = centred ? (left + right) / 2 - r.width / 2 : middle;
  // Off the furniture: right edge first, then left, so on a screen with
  // too little room it ends up against the left rather than off it.
  x = Math.min(x, right - r.width);
  x = Math.max(x, left);
  // And on the screen.
  x = Math.max(0, Math.min(Math.max(0, vw - r.width), x));
  return Math.round(x - middle);
}
