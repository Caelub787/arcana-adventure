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
import { tokenGridSpan, tokenGridArea, TOKEN_SPANS, footprintAt, nearestCellOf, respotForSize } from "../tokenSize";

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

describe("measuring from the nearest part of a big creature", () => {
  it("is the creature's own square when it is one square", () => {
    // Most tokens. Nothing about them changes.
    const one = footprintAt(3, 3, "Medium");
    expect(nearestCellOf(one, 9, 9)).toEqual({ col: 3, row: 3 });
    expect(nearestCellOf(one, 0, 0)).toEqual({ col: 3, row: 3 });
  });

  it("is the edge facing the way it is going", () => {
    // A 3x3 at columns 0-2. Going right, it is measured from column 2, not
    // from the far corner at column 0.
    const huge = footprintAt(0, 0, "Huge");
    expect(nearestCellOf(huge, 9, 1)).toEqual({ col: 2, row: 1 });
    expect(nearestCellOf(huge, -9, 1)).toEqual({ col: 0, row: 1 });
    expect(nearestCellOf(huge, 1, 9)).toEqual({ col: 1, row: 2 });
    expect(nearestCellOf(huge, 1, -9)).toEqual({ col: 1, row: 0 });
  });

  it("is the corner facing the way it is going, diagonally", () => {
    const huge = footprintAt(0, 0, "Huge");
    expect(nearestCellOf(huge, 9, 9)).toEqual({ col: 2, row: 2 });
    expect(nearestCellOf(huge, -9, -9)).toEqual({ col: 0, row: 0 });
  });

  it("is level on an axis the creature already spans", () => {
    // Going straight right from a creature three rows tall: the row it is
    // measured from is the row it is going to, because it is already there.
    const huge = footprintAt(0, 0, "Huge");
    for (const row of [0, 1, 2]) expect(nearestCellOf(huge, 9, row).row).toBe(row);
  });

  it("is the square itself when the target is inside the creature", () => {
    const huge = footprintAt(0, 0, "Huge");
    expect(nearestCellOf(huge, 1, 1)).toEqual({ col: 1, row: 1 });
  });

  it("shortens the count for a big creature, and not for a small one", () => {
    // The point of it: a 3x3 going five squares right is counted from its
    // right-hand edge, and a 1x1 making the same move is unchanged.
    const steps = (f: ReturnType<typeof footprintAt>, col: number, row: number) => {
      const from = nearestCellOf(f, col, row);
      return Math.max(Math.abs(col - from.col), Math.abs(row - from.row));
    };
    expect(steps(footprintAt(0, 0, "Medium"), 5, 0)).toBe(5);
    expect(steps(footprintAt(0, 0, "Large"), 5, 0)).toBe(4);
    expect(steps(footprintAt(0, 0, "Huge"), 5, 0)).toBe(3);
  });

  it("works below and left of the origin", () => {
    const huge = footprintAt(-4, -4, "Huge");
    expect(nearestCellOf(huge, 0, 0)).toEqual({ col: -2, row: -2 });
  });
});

describe("where a token stands after its creature changes size (a shapeshift)", () => {
  // A token's place is the pixel corner of its top left square. On a 50px
  // grid, square (5, 7) is at 250, 350.
  const G = 50;
  const at = (col: number, row: number) => ({ x: col * G, y: row * G });
  /** The middle of a token, in pixels. */
  const middle = (p: { x: number; y: number }, size: string) => { const n = tokenGridSpan(size) * G; return { x: p.x + n / 2, y: p.y + n / 2 }; };

  it("stays put when the size doesn't change", () => {
    expect(respotForSize(250, 350, "Medium", "Medium", G)).toEqual(at(5, 7));
    expect(respotForSize(250, 350, "Medium", "Small", G)).toEqual(at(5, 7));
  });

  it("keeps a Huge bear centred on the square the person stood on", () => {
    const p = respotForSize(250, 350, "Medium", "Huge", G);
    expect(p).toEqual(at(4, 6));
    expect(middle(p, "Huge")).toEqual(middle(at(5, 7), "Medium"));
  });

  it("moves by whole squares of the map's own size", () => {
    expect(respotForSize(5 * 70, 7 * 70, "Medium", "Huge", 70)).toEqual({ x: 4 * 70, y: 6 * 70 });
    // A grid nudged off zero stays lined up: still a whole square across.
    expect(respotForSize(260, 365, "Medium", "Huge", G)).toEqual({ x: 210, y: 315 });
  });

  it("keeps the person's square inside a Large shape (one square can't centre in two)", () => {
    const p = respotForSize(250, 350, "Medium", "Large", G);
    expect(p).toEqual(at(5, 7));
    const f = footprintAt(p.x / G, p.y / G, "Large");
    expect(5 >= f.minCol && 5 <= f.maxCol && 7 >= f.minRow && 7 <= f.maxRow).toBe(true);
  });

  it("shifting back lands on the very spot it started on", () => {
    for (const size of ["Small", "Large", "Huge", "Gargantuan"]) {
      const there = respotForSize(250, 350, "Medium", size, G);
      expect(respotForSize(there.x, there.y, size, "Medium", G)).toEqual(at(5, 7));
    }
  });

  it("never puts a token off the map's edge", () => {
    expect(respotForSize(0, 0, "Medium", "Huge", G)).toEqual({ x: 0, y: 0 });
  });

  it("treats a sheet with no Size as one square, and a map with no square size as 50px", () => {
    expect(respotForSize(250, 350, null, "Huge", G)).toEqual(at(4, 6));
    expect(respotForSize(200, 300, "Huge", undefined, 0)).toEqual(at(5, 7));
  });
});
