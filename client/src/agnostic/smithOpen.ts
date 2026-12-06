/**
 * Whether the Item Smith is open, for the whole page.
 *
 * Not state in a panel, because two places need to agree about it: the
 * button in the notes browser, and the keyboard shortcut, which has to
 * work with that browser shut. A shortcut you have to navigate to first
 * is not a shortcut.
 *
 * So the panel is mounted once near the top of the campaign and both of
 * them flip this.
 */
import { useSyncExternalStore } from "react";

let open = false;
const listeners = new Set<() => void>();

const tell = () => { for (const l of Array.from(listeners)) l(); };

export const smithIsOpen = (): boolean => open;

export function setSmithOpen(on: boolean): void {
  if (open === on) return;
  open = on;
  tell();
}

export const openSmith = () => setSmithOpen(true);
export const closeSmith = () => setSmithOpen(false);
export const toggleSmith = () => setSmithOpen(!open);

export function useSmithOpen(): boolean {
  return useSyncExternalStore(
    (cb) => { listeners.add(cb); return () => { listeners.delete(cb); }; },
    () => open,
    () => false,
  );
}
