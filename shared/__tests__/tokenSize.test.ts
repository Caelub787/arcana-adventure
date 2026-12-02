/**
 * How many squares a creature takes up.
 *
 * There were three copies of this — the battlemap's, the area-of-effect
 * maths, and the server's collision check — and all three agreed on the
 * wrong thing: Large took one square and Huge took two. Agreeing is why it
 * looked fine: tokens drew at one square and collided at one square, so
 * nothing contradicted anything. It was only wrong against the rules.
 */
import { describe, it, expect } from "vitest";
import { tokenGridSpan, tokenGridArea, TOKEN_SPANS } from "../tokenSize";

describe("the sizes", () => {
  it("is one square up to Medium", () => {
    for (const size of ["Tiny", "Small", "Medium"]) expect(tokenGridSpan(size)).toBe(1);
  });

  it("is 2x2 for Large and 3x3 for Huge", () => {
    expect(tokenGridSpan("Large")).toBe(2);
    expect(tokenGridArea("Large")).toBe(4);
    expect(tokenGridSpan("Huge")).toBe(3);
    expect(tokenGridArea("Huge")).toBe(9);
  });

  it("keeps Gargantuan bigger than Huge", () => {
    // Not a size a C.A. sheet offers, but the older system has it, and a
    // size above Huge taking fewer squares would be a trap for whoever
    // wires it up next.
    expect(tokenGridSpan("Gargantuan")).toBe(4);
    expect(tokenGridSpan("Gargantuan")).toBeGreaterThan(tokenGridSpan("Huge"));
  });

  it("never shrinks as the size goes up", () => {
    const order = ["Tiny", "Small", "Medium", "Large", "Huge", "Gargantuan"];
    for (let i = 1; i < order.length; i++) {
      expect(tokenGridSpan(order[i])).toBeGreaterThanOrEqual(tokenGridSpan(order[i - 1]));
    }
  });
});

describe("reading what a sheet actually holds", () => {
  it("doesn't care about case or stray spaces", () => {
    // It comes from a box a person typed in, or an older species row.
    for (const v of ["large", "LARGE", " Large ", "lArGe"]) expect(tokenGridSpan(v)).toBe(2);
  });

  it("treats anything it doesn't know as one square", () => {
    // A sheet with nothing in the box, or a size from some other game.
    for (const v of ["", "   ", "Colossal", "?", null, undefined]) expect(tokenGridSpan(v)).toBe(1);
  });
});

describe("what it means on the map", () => {
  const GRID = 50;
  /** The squares a token covers, from its corner and its size. */
  const covers = (x: number, y: number, size: string) => {
    const span = tokenGridSpan(size);
    const out: string[] = [];
    for (let c = 0; c < span; c++) for (let r = 0; r < span; r++) out.push(`${x / GRID + c},${y / GRID + r}`);
    return out;
  };

  it("covers the squares the rules say", () => {
    expect(covers(0, 0, "Medium")).toEqual(["0,0"]);
    expect(covers(0, 0, "Large").sort()).toEqual(["0,0", "0,1", "1,0", "1,1"]);
    expect(covers(0, 0, "Huge").length).toBe(9);
  });

  it("two Large creatures a square apart overlap, which is the point", () => {
    // Under the old rule each was one square, so they stood a square apart
    // happily — two creatures of four squares each, inside each other.
    const a = covers(0, 0, "Large"), b = covers(GRID, 0, "Large");
    expect(a.some((sq) => b.includes(sq))).toBe(true);
  });

  it("two Large creatures two squares apart do not", () => {
    const a = covers(0, 0, "Large"), b = covers(GRID * 2, 0, "Large");
    expect(a.some((sq) => b.includes(sq))).toBe(false);
  });

  it("has an entry for every size the sheets offer", () => {
    // The C.A. character and species sheets offer exactly these.
    for (const size of ["Tiny", "Small", "Medium", "Large", "Huge"]) {
      expect(TOKEN_SPANS[size.toLowerCase()]).toBeGreaterThan(0);
    }
  });
});
