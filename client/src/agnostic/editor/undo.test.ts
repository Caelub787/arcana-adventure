/**
 * Undo across a whole page, not one editor at a time.
 *
 * A sheet is not one document: every section on it is a nested editor bound
 * to its own. The old undo asked whichever editor had the cursor, so a
 * change made in a section was unreachable from anywhere else — which is
 * what "sometimes it works, sometimes it doesn't" actually was.
 */
import { describe, it, expect, beforeEach } from "vitest";
import * as Y from "yjs";
import { undoManagerFor, registerUndo, undoLast, redoLast, canUndo, canRedo, resetUndoRegistry } from "./undo";

const ORIGIN = "test";

/** A document set up the way an editor sets one up, already registered. */
function openDoc() {
  const doc = new Y.Doc();
  const m = undoManagerFor(doc, [doc.getXmlFragment("default"), doc.getMap("canvases")], {
    trackedOrigins: new Set([ORIGIN]),
    captureTransaction: (tr: any) => tr.meta.get("addToHistory") !== false,
  });
  const off = registerUndo(m);
  return { doc, m, off, text: () => doc.getXmlFragment("default").toString() };
}

/** One change, the way a keystroke arrives: its own transaction, tracked origin. */
function write(doc: Y.Doc, s: string) {
  doc.transact(() => {
    const el = new Y.XmlText();
    el.insert(0, s);
    doc.getXmlFragment("default").push([el]);
  }, ORIGIN);
}

beforeEach(() => resetUndoRegistry());

describe("undo reaches across documents", () => {
  it("puts back the last change wherever it was made", () => {
    const page = openDoc(), section = openDoc();
    write(page.doc, "on the page");
    write(section.doc, "in the section");

    // The section's change was last, so that is the one that goes.
    expect(undoLast()).toBe(true);
    expect(section.text()).toBe("");
    expect(page.text()).toBe("on the page");

    // And then the page's, with nobody having to focus anything.
    expect(undoLast()).toBe(true);
    expect(page.text()).toBe("");
  });

  it("keeps going back in the order things were done, not per document", () => {
    const a = openDoc(), b = openDoc();
    write(a.doc, "1");
    a.m.stopCapturing();   // three separate actions, not one burst of typing
    write(b.doc, "2");
    b.m.stopCapturing();
    write(a.doc, "3");

    undoLast();
    expect(a.text()).toBe("1");   // "3" went, b untouched
    expect(b.text()).toBe("2");
    undoLast();
    expect(b.text()).toBe("");    // then "2"
    expect(a.text()).toBe("1");
    undoLast();
    expect(a.text()).toBe("");    // then "1"
  });

  it("follows a document someone is still typing in", () => {
    // Yjs folds quick successive changes into one undo step. The folded step
    // has to count as recent, or a document being typed in right now sorts
    // behind one that was finished with a moment ago.
    const a = openDoc(), b = openDoc();
    write(a.doc, "start");
    write(b.doc, "then this");
    write(a.doc, " and more");   // close enough to fold into a's existing step

    expect(a.m.undoStack.length).toBe(1);   // it really did fold
    undoLast();
    expect(a.text()).toBe("");              // a was touched last, so a goes first
    expect(b.text()).toBe("then this");
  });

  it("says there is nothing left, and does nothing, once it is all undone", () => {
    const a = openDoc();
    write(a.doc, "x");
    expect(canUndo()).toBe(true);
    undoLast();
    expect(canUndo()).toBe(false);
    expect(undoLast()).toBe(false);
  });
});

describe("redo follows undo back", () => {
  it("redoes in the reverse order, across documents", () => {
    const a = openDoc(), b = openDoc();
    write(a.doc, "first");
    write(b.doc, "second");
    undoLast(); undoLast();
    expect(a.text()).toBe("");
    expect(b.text()).toBe("");

    expect(canRedo()).toBe(true);
    redoLast();
    expect(a.text()).toBe("first");   // the one undone last comes back first
    expect(b.text()).toBe("");
    redoLast();
    expect(b.text()).toBe("second");
    expect(canRedo()).toBe(false);
  });
});

describe("the history outlives the editor showing it", () => {
  it("is the same history after the editor is rebuilt", () => {
    // Switching GM / Player view throws the component away and builds a new
    // one on the same document. The history has to still be there.
    const { doc, m } = openDoc();
    write(doc, "written before the switch");
    const again = undoManagerFor(doc, [doc.getXmlFragment("default"), doc.getMap("canvases")], { trackedOrigins: new Set([ORIGIN]) });
    expect(again).toBe(m);
    expect(again.undoStack.length).toBe(1);

    registerUndo(again);
    expect(undoLast()).toBe(true);
    expect(doc.getXmlFragment("default").toString()).toBe("");
  });

  it("stops offering a document once its editor has gone", () => {
    const a = openDoc();
    write(a.doc, "x");
    a.off();
    expect(canUndo()).toBe(false);
  });

  it("forgets a document that is destroyed", () => {
    const a = openDoc();
    write(a.doc, "x");
    a.doc.destroy();
    expect(canUndo()).toBe(false);
  });
});

describe("what it will not undo", () => {
  it("leaves other people's changes alone", () => {
    // Someone else's edit arrives on an origin we don't track, so it is not
    // ours to take back — the whole reason this is a Yjs UndoManager.
    const { doc, text } = openDoc();
    write(doc, "mine");
    doc.transact(() => {
      const el = new Y.XmlText();
      el.insert(0, "theirs");
      doc.getXmlFragment("default").push([el]);
    }, "somebody-else");

    undoLast();
    expect(text()).toBe("theirs");
    expect(undoLast()).toBe(false);
  });
});
