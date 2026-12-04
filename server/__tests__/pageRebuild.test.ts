/**
 * Reading a live page back so it can be rebuilt somewhere else.
 *
 * A Yjs element belongs to one parent, so moving a run of blocks into a new
 * fold means reading each one back into the plain shape the builder works
 * from and writing a fresh copy. That reader collected the elements into
 * one list and the words into another, and the builder only reads the first
 * one — so every line that went through it came out with its values and
 * none of its labels.
 *
 * The line that says
 *
 *   QTY 1    WEIGHT 1 lb    VALUE 10    SELLS FOR 10    EQUIPPED [ ]
 *
 * came back as "111010" and a tick box, on every item and every item
 * template in the game. It is the whole of one bug in one missing key, and
 * it is invisible in the code: the shape still typechecks, the fold still
 * appears, and nothing throws.
 */
import { describe, it, expect, vi } from "vitest";
import * as Y from "yjs";
vi.mock("../agnostic/snapshot", () => ({ createFromSnapshot: vi.fn(), copyNotes: vi.fn(), takeSnapshot: vi.fn() }));
import { readNodeBack } from "../agnostic/kits/doc";
import { appendNodes, p, muted, val, type DocNode, type DocText } from "../agnostic/kits/doc";
import { itemStatsLine, itemChipsLine } from "../agnostic/kits/ca";

/** Put nodes into a document, then read the first one back out. */
function roundTrip(node: DocNode): DocNode {
  const doc = new Y.Doc();
  const frag = doc.getXmlFragment("default");
  doc.transact(() => appendNodes(frag, [node]));
  const first = frag.toArray()[0] as Y.XmlElement;
  const back = readNodeBack(first);
  doc.destroy();
  return back;
}

/** Every piece of writing in a node, in order. */
function wordsIn(node: DocNode): string {
  return (node.content ?? [])
    .map((c) => ("text" in (c as DocText) ? (c as DocText).text : wordsIn(c as DocNode)))
    .join("");
}

/** Every node type in it, in order, so interleaving can be checked. */
function shapeOf(node: DocNode): string[] {
  return (node.content ?? []).map((c) => ("text" in (c as DocText) ? `"${(c as DocText).text}"` : (c as DocNode).type));
}

describe("reading a line back", () => {
  it("keeps the words as well as the values", () => {
    const back = roundTrip(itemStatsLine());
    expect(wordsIn(back)).toContain("QTY");
    expect(wordsIn(back)).toContain("WEIGHT");
    expect(wordsIn(back)).toContain("VALUE");
    expect(wordsIn(back)).toContain("SELLS FOR");
    expect(wordsIn(back)).toContain("EQUIPPED");
  });

  it("keeps them in the right places, not bunched at one end", () => {
    const back = roundTrip(p(muted("QTY "), val("qty"), muted("  WEIGHT "), val("weight")));
    expect(shapeOf(back)).toEqual(['"QTY "', "agField", '"  WEIGHT "', "agField"]);
  });

  it("keeps the space between the two chips", () => {
    expect(wordsIn(roundTrip(itemChipsLine()))).toBe(" ");
  });

  it("keeps how the words are written", () => {
    const back = roundTrip(p(muted("QTY "), val("qty")));
    const first = back.content![0] as DocText;
    expect(first.marks).toBeTruthy();
  });

  it("comes back as the same thing it went in as", () => {
    // The real test of a round trip: write it, read it, write it again, and
    // the second document is the first one.
    const once = itemStatsLine();
    const a = new Y.Doc(), b = new Y.Doc();
    a.transact(() => appendNodes(a.getXmlFragment("default"), [once]));
    const read = readNodeBack(a.getXmlFragment("default").toArray()[0] as Y.XmlElement);
    b.transact(() => appendNodes(b.getXmlFragment("default"), [read]));
    expect(b.getXmlFragment("default").toString()).toBe(a.getXmlFragment("default").toString());
    a.destroy(); b.destroy();
  });
});

describe("the repair", () => {
  it("is in the chain, with a level of its own", () => {
    const src = require("fs").readFileSync(new URL("../agnostic/kits/upgrade.ts", import.meta.url), "utf8");
    expect(src).toMatch(/async function upgrade71/);
    expect(src).toMatch(/if \(level < 71\) await upgrade71\(store\)/);
    const level = Number(/export const CA_KIT_LEVEL = (\d+)/.exec(src)?.[1]);
    expect(level).toBeGreaterThanOrEqual(71);
  });
});
