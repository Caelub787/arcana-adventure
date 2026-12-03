/**
 * Turning the pages of a book.
 *
 * Which pages are on show, and where turning takes you. All of it is
 * arithmetic, and all of it is the difference between a book that reads like
 * a book and one that skips a page every time you widen the window.
 */
import { describe, it, expect } from "vitest";
import { pagesAcross, pagesShown, turnTo } from "./pageTurn";

describe("how many pages fit", () => {
  it("opens two side by side when there is room", () => {
    expect(pagesAcross(900, "book")).toBe(2);
    expect(pagesAcross(760, "book")).toBe(2);
  });

  it("shows one at a time when there isn't", () => {
    expect(pagesAcross(759, "book")).toBe(1);
    expect(pagesAcross(320, "book")).toBe(1);
  });

  it("shows the lot as one long sheet when it is a scroll", () => {
    // Which is the whole of what "scroll" means: no pages.
    for (const w of [200, 760, 2000]) expect(pagesAcross(w, "scroll")).toBe(0);
  });

  it("hasn't measured anything yet, and still picks something sensible", () => {
    // Width is 0 for the first frame, before the box has been measured.
    expect(pagesAcross(0, "book")).toBe(1);
  });
});

describe("which pages are on show", () => {
  it("is the one you are on, when one fits", () => {
    expect(pagesShown(3, 1, 10)).toEqual([3]);
  });

  it("is a proper spread when two fit, not a sliding window", () => {
    // A book opens at 1-2, 3-4, 5-6. A window that slid would put page 2
    // on the left after turning once, which no book does.
    expect(pagesShown(0, 2, 10)).toEqual([0, 1]);
    expect(pagesShown(1, 2, 10)).toEqual([0, 1]);
    expect(pagesShown(2, 2, 10)).toEqual([2, 3]);
    expect(pagesShown(3, 2, 10)).toEqual([2, 3]);
  });

  it("is every page when it is a scroll", () => {
    expect(pagesShown(4, 0, 3)).toEqual([0, 1, 2]);
  });

  it("doesn't show half a spread off the end", () => {
    // An odd number of pages: the last spread is one page, not one page and
    // a hole.
    expect(pagesShown(4, 2, 5)).toEqual([4]);
  });

  it("copes with being asked for a page that isn't there", () => {
    // A page torn out from under you.
    expect(pagesShown(9, 1, 3)).toEqual([2]);
    expect(pagesShown(9, 2, 3)).toEqual([2]);
    expect(pagesShown(-2, 1, 3)).toEqual([0]);
  });

  it("shows nothing for a book with no pages rather than falling over", () => {
    expect(pagesShown(0, 1, 0)).toEqual([]);
    expect(pagesShown(0, 2, 0)).toEqual([]);
  });
});

describe("turning", () => {
  it("goes a page at a time when one is open", () => {
    expect(turnTo(3, 1, 1, 10)).toBe(4);
    expect(turnTo(3, -1, 1, 10)).toBe(2);
  });

  it("goes a spread at a time when two are open", () => {
    // Turning with two open and moving by one would show 2-3 then 3-4, with
    // page 3 on both sides of the turn.
    expect(turnTo(0, 1, 2, 10)).toBe(2);
    expect(turnTo(2, 1, 2, 10)).toBe(4);
    expect(turnTo(3, 1, 2, 10)).toBe(4);
    expect(turnTo(3, -1, 2, 10)).toBe(0);
  });

  it("stops at the covers", () => {
    expect(turnTo(0, -1, 1, 10)).toBe(0);
    expect(turnTo(9, 1, 1, 10)).toBe(9);
    expect(turnTo(0, -1, 2, 10)).toBe(0);
    expect(turnTo(8, 1, 2, 10)).toBe(9);
  });

  it("lands somewhere real in an empty book", () => {
    expect(turnTo(0, 1, 1, 0)).toBe(0);
    expect(turnTo(0, -1, 2, 0)).toBe(0);
  });

  it("keeps you on the same spread when the window widens", () => {
    // Reading page 5 of 10 one-up, then widening: you should be looking at
    // the spread page 5 belongs to, not somewhere else.
    expect(pagesShown(4, 2, 10)).toContain(4);
    expect(pagesShown(5, 2, 10)).toContain(5);
  });
});
