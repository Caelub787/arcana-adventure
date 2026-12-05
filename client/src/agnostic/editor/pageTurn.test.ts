// @vitest-environment jsdom
/**
 * Turning the page actually turning the page.
 *
 * The sums were right from the start and were never applied to anything.
 * A book handed "which pages are open" down a React context and the pages
 * read it, except that a node view is rendered into its own root through
 * the editor's portals rather than inside its parent's tree, so the
 * context never arrived. Every page saw no book, every page showed
 * itself, and Back and Forward changed the line of text at the top of the
 * book and nothing else at all.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { pagesAcross, pagesShown, turnTo, showLeaves } from "./pageTurn";

describe("how many leaves fit", () => {
  it("is a spread on something wide and one on something narrow", () => {
    expect(pagesAcross(900, "book")).toBe(2);
    expect(pagesAcross(500, "book")).toBe(1);
  });

  it("is all of them on a scroll, which has no pages", () => {
    expect(pagesAcross(900, "scroll")).toBe(0);
  });
});

describe("which leaves are open", () => {
  it("is a proper spread, not a sliding window", () => {
    expect(pagesShown(0, 2, 6)).toEqual([0, 1]);
    expect(pagesShown(1, 2, 6)).toEqual([0, 1]);
    expect(pagesShown(2, 2, 6)).toEqual([2, 3]);
  });

  it("is one at a time when only one fits", () => {
    expect(pagesShown(3, 1, 6)).toEqual([3]);
  });

  it("does not run off the end of an odd book", () => {
    expect(pagesShown(4, 2, 5)).toEqual([4]);
  });

  it("is the whole thing on a scroll", () => {
    expect(pagesShown(0, 0, 3)).toEqual([0, 1, 2]);
  });
});

describe("where a turn lands", () => {
  it("moves a spread at a time with two open", () => {
    expect(turnTo(0, 1, 2, 6)).toBe(2);
    expect(turnTo(2, -1, 2, 6)).toBe(0);
  });

  it("moves a page at a time with one open", () => {
    expect(turnTo(3, 1, 1, 6)).toBe(4);
  });

  it("stops at either end rather than falling off", () => {
    expect(turnTo(0, -1, 2, 6)).toBe(0);
    expect(turnTo(5, 1, 1, 6)).toBe(5);
  });
});

describe("putting the open leaves on show", () => {
  const book = (n: number) => Array.from({ length: n }, () => document.createElement("div"));
  const visible = (leaves: HTMLElement[]) =>
    leaves.map((el, i) => (el.style.display === "none" ? null : i)).filter((i) => i !== null);

  it("shows the spread that is open and hides the rest", () => {
    const leaves = book(6);
    showLeaves(leaves, [2, 3], "book");
    expect(visible(leaves)).toEqual([2, 3]);
  });

  it("shows one when only one is open", () => {
    const leaves = book(4);
    showLeaves(leaves, [1], "book");
    expect(visible(leaves)).toEqual([1]);
  });

  it("brings a hidden one back when the page is turned to it", () => {
    // The thing that was broken is the second call, not the first.
    const leaves = book(4);
    showLeaves(leaves, [0, 1], "book");
    showLeaves(leaves, [2, 3], "book");
    expect(visible(leaves)).toEqual([2, 3]);
  });

  it("shows every one of them on a scroll", () => {
    const leaves = book(5);
    showLeaves(leaves, [0], "scroll");
    expect(visible(leaves)).toEqual([0, 1, 2, 3, 4]);
  });

  it("numbers them, so a page says which it is", () => {
    const leaves = book(3);
    showLeaves(leaves, [0], "book");
    expect(leaves.map((el) => `${el.dataset.pageIndex}/${el.dataset.pageOf}`)).toEqual(["1/3", "2/3", "3/3"]);
  });

  it("copes with a book of one and with none open", () => {
    const one = book(1);
    showLeaves(one, [0], "book");
    expect(visible(one)).toEqual([0]);
    const some = book(3);
    showLeaves(some, [], "book");
    expect(visible(some)).toEqual([]);
  });

  it("turns a whole book, end to end", () => {
    // What a reader does: open it, go forward twice, come back once.
    const leaves = book(6);
    let at = 0;
    const open = () => { showLeaves(leaves, pagesShown(at, 2, 6), "book"); return visible(leaves); };
    expect(open()).toEqual([0, 1]);
    at = turnTo(at, 1, 2, 6);
    expect(open()).toEqual([2, 3]);
    at = turnTo(at, 1, 2, 6);
    expect(open()).toEqual([4, 5]);
    at = turnTo(at, -1, 2, 6);
    expect(open()).toEqual([2, 3]);
  });
});

describe("the way it reaches the pages", () => {
  // jsdom gives this file a http: URL, so the path is built from the
  // project root rather than from import.meta.url.
  const src = () => readFileSync(join(process.cwd(), "client/src/agnostic/editor/nodes.tsx"), "utf8");

  it("is not a React context, which is what never arrived", () => {
    expect(src()).not.toMatch(/AgPagesContext/);
    expect(src()).toMatch(/showLeaves\(leaves, shown, mode\)/);
  });

  it("and a page works out its own book from the document", () => {
    expect(src()).toMatch(/parent\?\.type\.name === "agPages"/);
  });

  it("and says when you are writing on it, rather than leaving you to guess", () => {
    expect(src()).toMatch(/writing on this page/);
  });
});
