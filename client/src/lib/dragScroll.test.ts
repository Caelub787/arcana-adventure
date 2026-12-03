/**
 * Scrolling a list while dragging over it.
 *
 * The maths, which is the part that decides whether this feels like a tool or
 * like the list running away from you.
 */
import { describe, it, expect } from "vitest";
import { scrollNudge, canScroll, EDGE, FASTEST } from "./dragScroll";

/** A list box from y=100 to y=500. */
const TOP = 100, BOTTOM = 500;
const at = (y: number) => scrollNudge(y, TOP, BOTTOM);

describe("deciding how far to scroll", () => {
  it("does nothing across the middle", () => {
    // A list that crept while you were aiming would be worse than one that
    // never moved.
    for (const y of [200, 250, 300, 350, 400]) expect(at(y)).toBe(0);
  });

  it("goes up near the top and down near the bottom", () => {
    expect(at(TOP + 5)).toBeLessThan(0);
    expect(at(BOTTOM - 5)).toBeGreaterThan(0);
  });

  it("keeps going when the pointer leaves the box altogether", () => {
    // Dragging above the list is how somebody asks to keep going up.
    expect(at(TOP - 50)).toBe(-FASTEST);
    expect(at(BOTTOM + 50)).toBe(FASTEST);
  });

  it("is quicker the closer to the edge", () => {
    const near = Math.abs(at(TOP + 2));
    const far = Math.abs(at(TOP + EDGE - 2));
    expect(near).toBeGreaterThan(far);
    expect(far).toBeGreaterThan(0);
  });

  it("never goes faster than it was told to", () => {
    for (let y = TOP - 200; y <= BOTTOM + 200; y += 3) expect(Math.abs(at(y))).toBeLessThanOrEqual(FASTEST);
  });

  it("crawls rather than stopping dead just inside the band", () => {
    // A ramp that reached zero before the edge would have a dead strip in it
    // that feels like the feature failing.
    expect(Math.abs(at(TOP + EDGE - 1))).toBeGreaterThan(0);
    expect(Math.abs(at(BOTTOM - EDGE + 1))).toBeGreaterThan(0);
  });

  it("is symmetrical", () => {
    for (const into of [1, 10, 30, 60]) {
      expect(Math.abs(at(TOP + into))).toBe(Math.abs(at(BOTTOM - into)));
    }
  });

  it("does nothing in a box too short to have two edges", () => {
    // Otherwise the bands overlap and every point in a short list is both
    // "scroll up" and "scroll down".
    for (let y = 0; y < 100; y += 5) expect(scrollNudge(y, 0, EDGE)).toBe(0);
  });
});

describe("knowing when there is nowhere left to go", () => {
  const box = (scrollTop: number, clientHeight: number, scrollHeight: number) => ({ scrollTop, clientHeight, scrollHeight });

  it("won't scroll up from the top, or down from the bottom", () => {
    expect(canScroll(box(0, 400, 1000), -5)).toBe(false);
    expect(canScroll(box(600, 400, 1000), 5)).toBe(false);
  });

  it("will scroll either way from the middle", () => {
    expect(canScroll(box(300, 400, 1000), -5)).toBe(true);
    expect(canScroll(box(300, 400, 1000), 5)).toBe(true);
  });

  it("won't scroll a list that fits", () => {
    expect(canScroll(box(0, 400, 400), 5)).toBe(false);
    expect(canScroll(box(0, 400, 400), -5)).toBe(false);
  });

  it("isn't fooled by a fractional height", () => {
    // Zoom and device pixel ratios leave scrollHeight a hair above
    // clientHeight on a list that is not actually scrollable.
    expect(canScroll(box(0, 400, 400.5), 5)).toBe(false);
  });
});
