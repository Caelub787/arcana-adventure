/**
 * What a token can and cannot see.
 *
 * Fog of war is the one system where a bug is worse than no feature: a
 * sliver of wrongly revealed floor tells a player there is a room there,
 * and no amount of "ignore that" puts it back. So the cases here are the
 * ones that actually go wrong in a dungeon, written as geometry rather than
 * as pixels:
 *
 *   - a wall stops sight
 *   - two walls meeting at a corner stop sight THROUGH the corner, which is
 *     the classic leak: a ray aimed exactly at the shared point slips
 *     between both walls because each one thinks the other will stop it
 *   - a wall's free end does not stop sight, or you get a black wedge
 *     hanging off the end of every wall
 *   - doors and windows block only when they are shut
 *
 * Distances are in map pixels, the same units the overlay works in.
 */
import { describe, it, expect } from "vitest";
import {
  type BlockingSegment,
  getBlockingSegments, calculateVisionPolygon, isPointVisible,
} from "../visionEngine";

const wall = (x1: number, y1: number, x2: number, y2: number): BlockingSegment =>
  ({ x1, y1, x2, y2, type: "wall" });

/** Even-odd point in polygon, so the tests don't borrow the engine's own. */
function inside(poly: { x: number; y: number }[], px: number, py: number): boolean {
  let hit = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const { x: xi, y: yi } = poly[i];
    const { x: xj, y: yj } = poly[j];
    if ((yi > py) !== (yj > py) && px < ((xj - xi) * (py - yi)) / (yj - yi) + xi) hit = !hit;
  }
  return hit;
}

/** Does the token's vision polygon cover this spot? */
const sees = (
  from: [number, number], at: [number, number], radius: number, segs: BlockingSegment[],
) => inside(calculateVisionPolygon(from[0], from[1], radius, segs).points, at[0], at[1]);

describe("a wall in the way", () => {
  // A wall across the middle, well past the ends so nothing slips round.
  const across = [wall(0, 100, 400, 100)];

  it("stops you seeing through it", () => {
    expect(isPointVisible(200, 50, 200, 150, across)).toBe(false);
    expect(sees([200, 50], [200, 150], 300, across)).toBe(false);
  });

  it("leaves everything on your own side alone", () => {
    expect(isPointVisible(200, 50, 260, 40, across)).toBe(true);
    expect(sees([200, 50], [260, 40], 300, across)).toBe(true);
  });

  it("doesn't stop you seeing round its free end", () => {
    // This line crosses y=100 at x=450, past where the wall stops.
    expect(isPointVisible(200, 50, 700, 150, across)).toBe(true);
  });
});

describe("two walls meeting at a corner", () => {
  /**
   * The top and right walls of a room, sharing the point (300, 100).
   * A token at (200, 200) is inside; (400, 0) is diagonally outside, and
   * the straight line between them passes exactly through the shared corner.
   */
  const room = [wall(100, 100, 300, 100), wall(300, 100, 300, 300)];

  it("does not let sight through the corner itself", () => {
    expect(isPointVisible(200, 200, 400, 0, room)).toBe(false);
  });

  it("does not leave a spike of vision poking through the corner", () => {
    // The polygon is built by casting a ray straight at each corner, so a
    // corner that fails to block shows up as a long thin wedge of revealed
    // floor rather than as a whole visible region.
    expect(sees([200, 200], [400, 0], 600, room)).toBe(false);
    expect(sees([200, 200], [350, 50], 600, room)).toBe(false);
  });

  it("still sees the inside of its own room", () => {
    expect(sees([200, 200], [250, 150], 600, room)).toBe(true);
    expect(sees([200, 200], [150, 250], 600, room)).toBe(true);
  });

  it("holds for a corner approached from the other side", () => {
    expect(isPointVisible(400, 0, 200, 200, room)).toBe(false);
  });

  it("holds for corners of any shape, not just right angles", () => {
    const vee = [wall(100, 100, 300, 200), wall(300, 200, 100, 300)];
    // Straight through the point of the V from the open side.
    expect(isPointVisible(500, 200, 100, 200, vee)).toBe(false);
  });

  it("holds when three walls meet", () => {
    const tee = [wall(100, 200, 300, 200), wall(300, 200, 500, 200), wall(300, 200, 300, 400)];
    expect(isPointVisible(300, 100, 300, 300, tee)).toBe(false);
  });
});

describe("a wall's free end", () => {
  const stub = [wall(200, 100, 200, 300)];

  it("lets sight past it, so no black wedge hangs off the end", () => {
    // Straight at the tip at (200, 100) and onward.
    expect(isPointVisible(100, 0, 300, 200, stub)).toBe(true);
  });

  it("still blocks the body of the wall right next to the end", () => {
    expect(isPointVisible(100, 110, 300, 110, stub)).toBe(false);
  });
});

describe("short walls behave like long ones", () => {
  /**
   * The nearness-to-an-end test used to be a fraction of the wall's length,
   * so a 20px wall and a 2000px wall disagreed about what counted as "the
   * end" by two orders of magnitude. Corners held on some walls and leaked
   * on others depending on how long somebody drew them.
   */
  const corner = (len: number) => [
    wall(300 - len, 100, 300, 100),
    wall(300, 100, 300, 100 + len),
  ];

  it("blocks through the corner at every size", () => {
    for (const len of [10, 25, 200, 2000]) {
      expect(isPointVisible(250, 150, 400, 0, corner(len)), `wall of ${len}`).toBe(false);
    }
  });
});

describe("doors and windows", () => {
  const spot = { x1: 0, y1: 100, x2: 400, y2: 100 };

  it("a shut door that blocks vision blocks it", () => {
    const segs = getBlockingSegments([], [{ ...spot, isOpen: false, blocksVisionWhenClosed: true }], []);
    expect(segs).toHaveLength(1);
    expect(isPointVisible(200, 50, 200, 150, segs)).toBe(false);
  });

  it("an open door does not", () => {
    const segs = getBlockingSegments([], [{ ...spot, isOpen: true, blocksVisionWhenClosed: true }], []);
    expect(segs).toHaveLength(0);
    expect(isPointVisible(200, 50, 200, 150, segs)).toBe(true);
  });

  it("a shut door you can see through does not", () => {
    // A portcullis, a grate, a beaded curtain.
    const segs = getBlockingSegments([], [{ ...spot, isOpen: false, blocksVisionWhenClosed: false }], []);
    expect(segs).toHaveLength(0);
  });

  it("a shuttered window blocks and an open one doesn't", () => {
    expect(getBlockingSegments([], [], [{ ...spot, shutterClosed: true }])).toHaveLength(1);
    expect(getBlockingSegments([], [], [{ ...spot, shutterClosed: false }])).toHaveLength(0);
  });

  it("leaves out walls that aren't meant to stop sight", () => {
    const made = (wallType: string) => getBlockingSegments([{ ...spot, wallType }], [], []);
    expect(made("normal")).toHaveLength(1);
    expect(made("transparent")).toHaveLength(0);
    expect(made("invisible")).toHaveLength(0);
  });

  it("a door in a wall still shuts its own corner", () => {
    // The usual build: wall, door, wall, all in a line, sharing endpoints.
    const segs = getBlockingSegments(
      [{ x1: 0, y1: 100, x2: 100, y2: 100, wallType: "normal" },
       { x1: 200, y1: 100, x2: 300, y2: 100, wallType: "normal" }],
      [{ x1: 100, y1: 100, x2: 200, y2: 100, isOpen: false, blocksVisionWhenClosed: true }],
      [],
    );
    expect(segs).toHaveLength(3);
    expect(isPointVisible(150, 50, 150, 150, segs)).toBe(false);
    // And straight through the join between wall and door.
    expect(isPointVisible(50, 50, 150, 150, segs)).toBe(false);
  });
});

describe("the shape that comes out", () => {
  it("is a closed ring with no wall at all", () => {
    const poly = calculateVisionPolygon(0, 0, 100, []);
    expect(poly.points.length).toBeGreaterThan(50);
    for (const p of poly.points) {
      expect(Math.hypot(p.x, p.y)).toBeCloseTo(100, 6);
    }
  });

  it("never reaches further than the token can see", () => {
    const segs = [wall(50, -200, 50, 200)];
    for (const p of calculateVisionPolygon(0, 0, 120, segs).points) {
      expect(Math.hypot(p.x, p.y)).toBeLessThanOrEqual(120 + 1e-6);
    }
  });

  it("is empty for a token that cannot see", () => {
    expect(calculateVisionPolygon(0, 0, 0, []).points).toEqual([]);
    expect(calculateVisionPolygon(0, 0, -5, []).points).toEqual([]);
  });

  it("comes out in order, so the filled shape doesn't self-cross", () => {
    const segs = [wall(100, -50, 100, 50), wall(-100, -50, -100, 50)];
    const poly = calculateVisionPolygon(0, 0, 200, segs);
    const angles = poly.points.map((p) => Math.atan2(p.y, p.x));
    for (let i = 1; i < angles.length; i++) {
      expect(angles[i], `point ${i}`).toBeGreaterThanOrEqual(angles[i - 1]);
    }
  });

  it("keeps a token inside a sealed room inside it", () => {
    const box = [
      wall(100, 100, 300, 100), wall(300, 100, 300, 300),
      wall(300, 300, 100, 300), wall(100, 300, 100, 100),
    ];
    expect(sees([200, 200], [290, 290], 900, box)).toBe(true);
    // And nothing outside it, on any side.
    for (const out of [[200, 50], [350, 200], [200, 350], [50, 200], [400, 0], [0, 400]] as const) {
      expect(sees([200, 200], out as [number, number], 900, box), `${out}`).toBe(false);
    }
  });
});
