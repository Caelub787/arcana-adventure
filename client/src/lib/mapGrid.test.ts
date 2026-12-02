/**
 * Dropping a token on the square you dropped it on.
 *
 * The old rule rounded to the nearest grid LINE. A point past a square's own
 * midpoint then snapped to the next square over — wrong about half the time
 * on each axis, so right about a quarter of the time, which is what "rarely
 * goes where I drop it" is. These pin the floor, and pin that a point
 * anywhere inside a square lands in that square.
 */
import { describe, it, expect } from "vitest";
import { screenToWorld, snapToCell, screenToCell, cellOf, MAP_OFFSET } from "./mapGrid";

const GRID = 50;
const still = { pan: { x: 0, y: 0 }, zoom: 1 };

describe("putting a screen point back into the world", () => {
  it("is the point itself when nothing is panned or zoomed", () => {
    expect(screenToWorld(120, 80, still)).toEqual({ x: 120, y: 80 });
  });

  it("takes the pan off", () => {
    expect(screenToWorld(120, 80, { pan: { x: 20, y: 10 }, zoom: 1 })).toEqual({ x: 100, y: 70 });
  });

  it("undoes the zoom about the world's origin, not the screen's", () => {
    // The offset is why this is not a plain divide: get it wrong and
    // placement is right at 100% and wrong at every other zoom.
    const view = { pan: { x: 0, y: 0 }, zoom: 2 };
    const w = screenToWorld(100, 100, view);
    expect(w.x).toBeCloseTo((100 + MAP_OFFSET) / 2 - MAP_OFFSET, 6);
  });

  it("comes back to where it started, whatever the view", () => {
    for (const view of [still, { pan: { x: 137, y: -42 }, zoom: 0.6 }, { pan: { x: -900, y: 300 }, zoom: 2.5 }]) {
      const w = screenToWorld(321, 234, view);
      const back = (w.x + MAP_OFFSET) * view.zoom - MAP_OFFSET + view.pan.x;
      expect(back).toBeCloseTo(321, 6);
    }
  });
});

describe("snapping to a square", () => {
  it("puts the token's corner at the corner of the square the point is in", () => {
    expect(snapToCell({ x: 0, y: 0 }, GRID, true)).toEqual({ x: 0, y: 0 });
    expect(snapToCell({ x: 10, y: 10 }, GRID, true)).toEqual({ x: 0, y: 0 });
    expect(snapToCell({ x: 49, y: 49 }, GRID, true)).toEqual({ x: 0, y: 0 });
    expect(snapToCell({ x: 50, y: 50 }, GRID, true)).toEqual({ x: 50, y: 50 });
  });

  it("does not jump a square past the midpoint — the whole bug", () => {
    // Rounding sent every one of these to the next square along.
    expect(snapToCell({ x: 26, y: 26 }, GRID, true)).toEqual({ x: 0, y: 0 });
    expect(snapToCell({ x: 30, y: 45 }, GRID, true)).toEqual({ x: 0, y: 0 });
    expect(snapToCell({ x: 99, y: 76 }, GRID, true)).toEqual({ x: 50, y: 50 });
  });

  it("lands in the right square from anywhere inside it", () => {
    // Every point of a square, not just the easy ones.
    for (let col = 0; col < 4; col++) {
      for (let row = 0; row < 4; row++) {
        for (const dx of [0.01, 1, GRID / 2 - 1, GRID / 2, GRID / 2 + 1, GRID - 1, GRID - 0.01]) {
          for (const dy of [0.01, GRID / 2 + 1, GRID - 0.01]) {
            const at = snapToCell({ x: col * GRID + dx, y: row * GRID + dy }, GRID, true);
            expect(at).toEqual({ x: col * GRID, y: row * GRID });
          }
        }
      }
    }
  });

  it("works to the left of and above the origin", () => {
    // The map runs both ways from the origin, and a floor is the only form
    // that stays right on the negative side.
    expect(snapToCell({ x: -1, y: -1 }, GRID, true)).toEqual({ x: -50, y: -50 });
    expect(snapToCell({ x: -50, y: -50 }, GRID, true)).toEqual({ x: -50, y: -50 });
    expect(snapToCell({ x: -51, y: -76 }, GRID, true)).toEqual({ x: -100, y: -100 });
  });

  it("centres the token on the point when there is no grid", () => {
    // No square to land in, so "there" means under the pointer.
    expect(snapToCell({ x: 200, y: 100 }, GRID, false)).toEqual({ x: 175, y: 75 });
  });

  it("does not divide by a grid of nothing", () => {
    expect(snapToCell({ x: 10, y: 10 }, 0, true)).toEqual({ x: 10, y: 10 });
  });
});

describe("the whole journey, as a drop does it", () => {
  it("lands where the pointer was, panned and zoomed", () => {
    const view = { pan: { x: 123, y: -45 }, zoom: 1.7 };
    const screen = { x: 640, y: 360 };
    const at = screenToCell(screen.x, screen.y, view, GRID, true);
    // The square it chose really is the square the pointer was over.
    const world = screenToWorld(screen.x, screen.y, view);
    const cell = cellOf(world, GRID);
    expect(at).toEqual({ x: cell.col * GRID, y: cell.row * GRID });
    expect(world.x).toBeGreaterThanOrEqual(at.x);
    expect(world.x).toBeLessThan(at.x + GRID);
    expect(world.y).toBeGreaterThanOrEqual(at.y);
    expect(world.y).toBeLessThan(at.y + GRID);
  });

  it("holds for every zoom and pan worth trying", () => {
    for (const zoom of [0.25, 0.5, 1, 1.33, 2, 4]) {
      for (const pan of [{ x: 0, y: 0 }, { x: 321, y: 123 }, { x: -777, y: 456 }]) {
        for (const screen of [[0, 0], [37, 91], [640, 360], [1279, 719]] as const) {
          const view = { pan, zoom };
          const at = screenToCell(screen[0], screen[1], view, GRID, true);
          const world = screenToWorld(screen[0], screen[1], view);
          // The pointer is inside the square the token was put in. This is
          // the property; everything else is arithmetic.
          expect(world.x).toBeGreaterThanOrEqual(at.x);
          expect(world.x).toBeLessThan(at.x + GRID);
          expect(world.y).toBeGreaterThanOrEqual(at.y);
          expect(world.y).toBeLessThan(at.y + GRID);
        }
      }
    }
  });

  it("would have been wrong about three times in four the old way", () => {
    // What rounding did, so the size of it is on the record.
    const roundOld = (w: number) => Math.round(w / GRID) * GRID;
    let wrong = 0, total = 0;
    for (let x = 0; x < 200; x++) {
      for (let y = 0; y < 200; y++) {
        const right = snapToCell({ x, y }, GRID, true);
        if (roundOld(x) !== right.x || roundOld(y) !== right.y) wrong++;
        total++;
      }
    }
    expect(wrong / total).toBeGreaterThan(0.7);
  });
});
