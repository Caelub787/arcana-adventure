/**
 * What a drawn symbol is made of.
 *
 * Points joined by straight lines were fine for sketching a letter and
 * hopeless for designing one: faceted curves, one thickness, nothing
 * fillable. A stroke carries its tool, its width, whether it is filled,
 * and handles on its nodes, so the brush and the pen produce the same
 * kind of thing and a letter can be started with one and tidied with
 * the other.
 */
import { describe, it, expect } from "vitest";
import {
  encodeStroke, decodeStroke, encodeStrokes, decodeStrokes, strokePath,
  simplify, smooth, brushStroke, looksClosed, WIDTHS, PLAIN,
  type AgStroke, type AgPoint,
} from "./strokes";

const pts = (...xs: [number, number][]): AgPoint[] => xs.map(([x, y]) => ({ x, y }));
const plain = (nodes: AgPoint[]): AgStroke => ({ ...PLAIN, nodes });

describe("writing a stroke down and reading it back", () => {
  it("keeps the tool, the width and the fill", () => {
    const s: AgStroke = { tool: "pen", width: 0.03, fill: true, closed: true, nodes: pts([0.1, 0.2], [0.4, 0.5]) };
    const back = decodeStroke(encodeStroke(s))!;
    expect(back.tool).toBe("pen");
    expect(back.width).toBeCloseTo(0.03, 3);
    expect(back.fill).toBe(true);
    expect(back.closed).toBe(true);
  });

  it("keeps the handles that make a curve a curve", () => {
    const s: AgStroke = {
      ...PLAIN,
      nodes: [{ x: 0, y: 0, out: { x: 0.2, y: 0.1 } }, { x: 0.5, y: 0.5, in: { x: 0.3, y: 0.4 } }],
    };
    const back = decodeStroke(encodeStroke(s))!;
    expect(back.nodes[0].out).toEqual({ x: 0.2, y: 0.1 });
    expect(back.nodes[1].in).toEqual({ x: 0.3, y: 0.4 });
    expect(back.nodes[1].out).toBeUndefined();
  });

  it("still reads a symbol drawn before any of this existed", () => {
    // Every letter already drawn is a bare list of points. Losing them
    // would mean redrawing an alphabet somebody spent an evening on.
    const old = "0.1,0.2 0.3,0.4;0.5,0.6 0.7,0.8";
    const back = decodeStrokes(old);
    expect(back).toHaveLength(2);
    expect(back[0].tool).toBe("brush");
    expect(back[0].nodes).toEqual(pts([0.1, 0.2], [0.3, 0.4]));
    expect(back[0].width).toBeCloseTo(PLAIN.width, 4);
  });

  it("throws away a tap, which is not a stroke", () => {
    expect(decodeStroke("b12|0.5,0.5")).toBeNull();
    expect(encodeStrokes([plain(pts([0.5, 0.5]))])).toBe("");
  });

  it("will not take a width nobody can see or nobody can miss", () => {
    const thin = decodeStroke(encodeStroke({ ...PLAIN, width: 0.00001, nodes: pts([0, 0], [1, 1]) }))!;
    const fat = decodeStroke(encodeStroke({ ...PLAIN, width: 9, nodes: pts([0, 0], [1, 1]) }))!;
    expect(thin.width).toBeGreaterThanOrEqual(WIDTHS.min);
    expect(fat.width).toBeLessThanOrEqual(WIDTHS.max);
  });

  it("survives junk", () => {
    expect(decodeStrokes("")).toEqual([]);
    expect(decodeStrokes("nonsense")).toEqual([]);
    expect(decodeStroke(null as any)).toBeNull();
  });
});

describe("drawing one", () => {
  it("joins nodes with no handles by a straight line", () => {
    expect(strokePath(plain(pts([0, 0], [1, 1])), 10, 10)).toBe("M0 0 L10 10");
  });

  it("and nodes with handles by a curve", () => {
    const s: AgStroke = {
      ...PLAIN,
      nodes: [{ x: 0, y: 0, out: { x: 0.5, y: 0 } }, { x: 1, y: 1, in: { x: 1, y: 0.5 } }],
    };
    expect(strokePath(s, 10, 10)).toBe("M0 0 C5 0 10 5 10 10");
  });

  it("closes a shape that is meant to enclose something", () => {
    const s: AgStroke = { ...PLAIN, closed: true, nodes: pts([0, 0], [1, 0], [1, 1]) };
    expect(strokePath(s, 10, 10)).toContain("Z");
  });

  it("is nothing at all for a stroke with one node", () => {
    expect(strokePath(plain(pts([0, 0])), 10, 10)).toBe("");
  });
});

describe("taking the jaggedness off a hand drawn line", () => {
  it("drops the points that were on the line anyway", () => {
    const line = pts([0, 0], [0.1, 0], [0.2, 0], [0.3, 0], [1, 0]);
    expect(simplify(line)).toEqual(pts([0, 0], [1, 0]));
  });

  it("keeps the ones that are the shape", () => {
    const corner = pts([0, 0], [0.5, 0.5], [1, 0]);
    expect(simplify(corner)).toHaveLength(3);
  });

  it("keeps both ends, whatever else goes", () => {
    const wiggle = Array.from({ length: 40 }, (_, i) => ({ x: i / 40, y: Math.sin(i) * 0.001 }));
    const thinned = simplify(wiggle);
    expect(thinned[0]).toEqual(wiggle[0]);
    expect(thinned[thinned.length - 1]).toEqual(wiggle[wiggle.length - 1]);
  });

  it("never leaves fewer than two, or there is no stroke left", () => {
    expect(simplify(pts([0, 0], [1, 1])).length).toBe(2);
  });
});

describe("curving it", () => {
  it("still passes through every point the hand made", () => {
    const p = pts([0, 0], [0.5, 0.4], [1, 0]);
    const nodes = smooth(p);
    expect(nodes.map((n) => ({ x: n.x, y: n.y }))).toEqual(p);
  });

  it("gives the middle ones handles, so the line arrives smoothly", () => {
    const nodes = smooth(pts([0, 0], [0.5, 0.4], [1, 0]));
    expect(nodes[1].in).toBeTruthy();
    expect(nodes[1].out).toBeTruthy();
  });

  it("leaves the ends open on the side with nothing beyond them", () => {
    const nodes = smooth(pts([0, 0], [0.5, 0.4], [1, 0]));
    expect(nodes[0].in).toBeUndefined();
    expect(nodes[2].out).toBeUndefined();
  });

  it("does nothing clever to two points, which are a straight line", () => {
    expect(smooth(pts([0, 0], [1, 1]))).toEqual(pts([0, 0], [1, 1]));
  });
});

describe("what the brush makes", () => {
  it("is smooth and much smaller than what went in", () => {
    const hand = Array.from({ length: 80 }, (_, i) => ({ x: i / 80, y: Math.sin(i / 10) * 0.2 + 0.5 }));
    const s = brushStroke(hand, 0.02)!;
    expect(s.nodes.length).toBeLessThan(hand.length / 2);
    expect(s.nodes.some((n) => n.out)).toBe(true);
    expect(s.width).toBeCloseTo(0.02, 4);
  });

  it("is nothing for a tap", () => {
    expect(brushStroke(pts([0.5, 0.5]), 0.02)).toBeNull();
  });
});

describe("a shape that comes back to where it started", () => {
  it("counts as closed when the ends nearly meet", () => {
    expect(looksClosed(plain(pts([0.5, 0.2], [0.8, 0.5], [0.5, 0.21])))).toBe(true);
  });

  it("and not when they are nowhere near", () => {
    expect(looksClosed(plain(pts([0, 0], [1, 1])))).toBe(false);
  });

  it("or when it already says it is", () => {
    expect(looksClosed({ ...PLAIN, closed: true, nodes: pts([0, 0], [1, 1]) })).toBe(true);
  });
});

describe("how smooth the brush is", () => {
  /** A line with a pixel or two of jitter on it, which is what a hand does. */
  const shaky = Array.from({ length: 60 }, (_, i) => ({
    x: i / 60,
    y: 0.5 + (i % 2 ? 0.004 : -0.004) + Math.sin(i / 9) * 0.05,
  }));

  it("averages the jitter out before deciding what matters", async () => {
    const { damp } = await import("./strokes");
    const evened = damp(shaky, 2, 0.5);
    const wobble = (ps: typeof shaky) =>
      ps.slice(1, -1).reduce((t, p, i) => t + Math.abs(p.y - (ps[i].y + ps[i + 2].y) / 2), 0);
    expect(wobble(evened)).toBeLessThan(wobble(shaky) / 2);
  });

  it("holds both ends still, so a stroke starts and finishes where it was drawn", async () => {
    const { damp } = await import("./strokes");
    const evened = damp(shaky, 4, 0.5);
    expect(evened[0]).toEqual(shaky[0]);
    expect(evened[evened.length - 1]).toEqual(shaky[shaky.length - 1]);
  });

  it("turns a shaky line into far fewer nodes than a raw one", async () => {
    const raw = brushStroke(shaky, 0.02, { smoothing: 0 })!;
    const smoothed = brushStroke(shaky, 0.02, { smoothing: 1 })!;
    expect(smoothed.nodes.length).toBeLessThan(raw.nodes.length);
  });

  it("and still goes where the hand went", async () => {
    const s = brushStroke(shaky, 0.02, { smoothing: 0.6 })!;
    expect(s.nodes[0].x).toBeCloseTo(shaky[0].x, 2);
    expect(s.nodes[s.nodes.length - 1].x).toBeCloseTo(shaky[shaky.length - 1].x, 2);
    // Nowhere near the line is a different stroke, not a smoother one.
    for (const n of s.nodes) expect(Math.abs(n.y - 0.5)).toBeLessThan(0.12);
  });

  it("leaves the hand alone when asked to", async () => {
    const s = brushStroke(shaky, 0.02, { smoothing: 0 })!;
    expect(s.nodes.length).toBeGreaterThan(brushStroke(shaky, 0.02, { smoothing: 1 })!.nodes.length);
  });
});
