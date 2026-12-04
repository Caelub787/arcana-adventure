/**
 * Where a floating thing sits, remembered per device.
 *
 * Deliberately not on the account: dragging the hotbar on a phone should
 * not move it on the desktop. Same store, same clamping and the same reset
 * for every one of them, so the calendar and the hotbar behave identically
 * rather than nearly identically.
 *
 * `null` means "wherever it normally goes", which is each thing's own
 * business: docked bottom centre, pinned to the top, whatever. This only
 * knows about the ones somebody has moved.
 */
export interface Placed { x: number; y: number }

const keyFor = (what: string) => `arcana_placed_${what}`;

export function placementOf(what: string): Placed | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = localStorage.getItem(keyFor(what));
    if (!raw) return null;
    const p = JSON.parse(raw);
    return typeof p?.x === "number" && typeof p?.y === "number" ? { x: p.x, y: p.y } : null;
  } catch {
    return null;
  }
}

export function savePlacement(what: string, pos: Placed): void {
  try { localStorage.setItem(keyFor(what), JSON.stringify(pos)); } catch { /* private window */ }
}

export function clearPlacement(what: string): void {
  try { localStorage.removeItem(keyFor(what)); } catch { /* private window */ }
}

/**
 * Keep it on the screen.
 *
 * A thing dragged to the edge and then opened on a smaller screen, or after
 * the window is made narrower, would otherwise be somewhere nobody can
 * reach it and nobody can drag it back from.
 */
export function onScreen(pos: Placed, width: number, height: number): Placed {
  if (typeof window === "undefined") return pos;
  return {
    x: Math.max(0, Math.min(Math.max(0, window.innerWidth - width), pos.x)),
    y: Math.max(0, Math.min(Math.max(0, window.innerHeight - height), pos.y)),
  };
}
