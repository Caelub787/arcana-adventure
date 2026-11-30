/**
 * Undo that works the way people expect it to: Ctrl+Z puts back the last
 * thing you did, wherever in the app you did it, and wherever you happen to
 * be standing when you press it.
 *
 * Why this needs to exist
 * -----------------------
 * The sheet editor is a collaborative document, so undo is Yjs's UndoManager
 * rather than a plain stack — it has to put back *your* change without
 * stamping on what everyone else has done since. That part was already right.
 * Three things around it were not:
 *
 *   1. Every editor built its own UndoManager, and a sheet is not one editor.
 *      Each section on a page is a nested editor bound to its own document.
 *      Delete something in a section, press Ctrl+Z anywhere else, and the
 *      manager being asked had never heard of it.
 *   2. The manager was made inside the component, so anything that rebuilt
 *      the component threw the history away. Switching between GM and Player
 *      view does exactly that, which is why undo would go quiet for no
 *      visible reason.
 *   3. ProseMirror's own Ctrl+Z only fires while ProseMirror has focus. Blocks
 *      are React views that keep their own clicks, so clicking a button or a
 *      box inside one takes focus out of the editor, and from then on the key
 *      went nowhere.
 *
 * How it works now
 * ----------------
 * One manager per document, kept alive for as long as the document is, and
 * every live one registered here. Each change gets a number as it goes on a
 * stack, so "the last thing you did" is a real question with a real answer
 * across every open document rather than a guess about which editor to ask.
 * Undo takes the highest number anywhere; redo takes the highest number
 * sitting on a redo stack, which is the same thing in reverse.
 *
 * The key handler is on the document and installs itself when the first
 * editor registers. It stands back where it should: if ProseMirror had focus
 * and already did the undo, the event comes through handled and we leave it
 * alone, and typing in an ordinary box still gets the browser's own undo
 * rather than ours.
 */
import * as Y from "yjs";

/** Where a stack item's sequence number is kept. */
const AT = "agUndoSeq";
let seq = 0;

const managers = new Set<Y.UndoManager>();
const perDoc = new WeakMap<Y.Doc, Y.UndoManager>();

/**
 * The one manager for this document, made on first ask.
 *
 * Shared rather than per editor so that a document's history outlives any
 * component showing it, and so two editors on the same document can't end up
 * with two stacks that disagree.
 */
export function undoManagerFor(doc: Y.Doc, types: Y.AbstractType<any>[], opts: ConstructorParameters<typeof Y.UndoManager>[1]): Y.UndoManager {
  const had = perDoc.get(doc);
  if (had) return had;
  const m = new Y.UndoManager(types, opts);
  // Number every change as it lands, so the stacks can be compared across
  // documents later. The number rides on the stack item itself, which means
  // it follows the item onto the redo stack and back again.
  //
  // Both events matter. Yjs folds changes made close together into one stack
  // item — typing a word is one undo, which is right — and a fold raises no
  // "added", only "updated". Numbering on "added" alone would leave that
  // item wearing the number of the first keystroke in it, so a document
  // someone is still typing in would sort behind one they had finished with,
  // and Ctrl+Z would walk off to the wrong document.
  const renumber = ({ stackItem }: any) => { stackItem.meta.set(AT, ++seq); };
  m.on("stack-item-added", renumber);
  m.on("stack-item-updated", renumber);
  perDoc.set(doc, m);
  doc.on("destroy", () => { perDoc.delete(doc); managers.delete(m); m.destroy(); });
  return m;
}

const at = (item: any): number => (item?.meta?.get(AT) as number | undefined) ?? -1;
const topUndo = (m: Y.UndoManager) => at(m.undoStack[m.undoStack.length - 1]);
const topRedo = (m: Y.UndoManager) => at(m.redoStack[m.redoStack.length - 1]);

/** The manager holding the most recent of whichever stack, or null if they're all empty. */
function newest(pick: (m: Y.UndoManager) => number): Y.UndoManager | null {
  let best: Y.UndoManager | null = null, bestAt = -1;
  managers.forEach((m) => {
    const n = pick(m);
    if (n > bestAt) { best = m; bestAt = n; }
  });
  return best;
}

/** Put back the last change made anywhere. True if there was one. */
export function undoLast(): boolean {
  const m = newest(topUndo);
  if (!m) return false;
  m.undo();
  return true;
}

/** Redo the most recently undone change, wherever it was. True if there was one. */
export function redoLast(): boolean {
  const m = newest(topRedo);
  if (!m) return false;
  m.redo();
  return true;
}

export const canUndo = () => !!newest(topUndo);
export const canRedo = () => !!newest(topRedo);

/** Ordinary text boxes keep the browser's own undo — ours would be a surprise there. */
function typingSomewhereElse(target: EventTarget | null): boolean {
  const el = target as HTMLElement | null;
  if (!el || !el.closest) return false;
  if (el.closest(".ProseMirror")) return false; // the editor's own, which we do handle
  return !!el.closest("input, textarea, select, [contenteditable='true'], [contenteditable='']");
}

function onKey(e: KeyboardEvent) {
  if (!(e.ctrlKey || e.metaKey) || e.altKey) return;
  const k = e.key.toLowerCase();
  const redo = k === "y" || (k === "z" && e.shiftKey);
  if (k !== "z" && !redo) return;
  // ProseMirror had focus and has already done it — anything more would undo twice.
  if (e.defaultPrevented) return;
  if (typingSomewhereElse(e.target)) return;
  if (redo ? redoLast() : undoLast()) e.preventDefault();
}

let listening = false;
function listen() {
  if (listening || typeof document === "undefined") return;
  // Bubble, not capture: ProseMirror gets first refusal on its own keystrokes.
  document.addEventListener("keydown", onKey);
  listening = true;
}

/** Keep this manager in the running for Ctrl+Z while its editor is on screen. */
export function registerUndo(m: Y.UndoManager): () => void {
  managers.add(m);
  listen();
  return () => { managers.delete(m); };
}

/** Testing only: forget every manager and start the numbering again. */
export function resetUndoRegistry() {
  managers.clear();
  seq = 0;
}
