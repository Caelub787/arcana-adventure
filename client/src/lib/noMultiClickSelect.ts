/**
 * Pressing a button quickly, twice or more, highlighted the text around it.
 *
 * A second click straight after the first is a double-click, and a browser
 * answers a double-click by selecting the word under the pointer (a third
 * selects the whole block). On a sheet that meant tapping an item's − / +
 * a few times painted its name, Value and Sells blue. Stopping the browser's
 * own handling of that second press (or third) on a control keeps the
 * selection away. The click still happens, and so does a double-click, so
 * a value that opens on a double-click still opens. Text you're typing in
 * selects as usual.
 */
const CONTROLS = 'button, [role="button"], [data-dblclick-edit], summary, select';
const TYPING = 'input, textarea, [contenteditable=""], [contenteditable="true"]';

export function stopsSelection(e: Pick<MouseEvent, "detail" | "button" | "target">): boolean {
  if (e.detail < 2 || e.button !== 0) return false;
  const t = e.target as Element | null;
  if (!t || typeof t.closest !== "function") return false;
  if (t.closest(TYPING)) return false;
  return !!t.closest(CONTROLS);
}

export function installNoMultiClickSelect(): () => void {
  if (typeof document === "undefined") return () => {};
  const down = (e: MouseEvent) => { if (stopsSelection(e)) e.preventDefault(); };
  document.addEventListener("mousedown", down, true);
  return () => document.removeEventListener("mousedown", down, true);
}
