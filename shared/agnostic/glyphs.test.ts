/**
 * Storing a drawn letter, and drawing it again.
 *
 * Strokes rather than a picture, so the last one can be taken back and
 * so the same letter fits a key cell and a line of text. Fractions
 * rather than pixels for the same reason.
 */
import { describe, it, expect } from "vitest";
import {
  encodeStrokes, decodeStrokes, glyphPath, readMap, newGlyphId, glyphFor,
  tokensWithGlyphs, GUIDE, type AgStroke,
} from "./glyphs";

const stroke = (...pts: [number, number][]): AgStroke => pts.map(([x, y]) => ({ x, y }));

describe("the lines on the paper", () => {
  it("run down the page in the order a child is taught them", () => {
    expect(GUIDE.ascender).toBeLessThan(GUIDE.midline);
    expect(GUIDE.midline).toBeLessThan(GUIDE.baseline);
    expect(GUIDE.baseline).toBeLessThan(GUIDE.descender);
  });

  it("leave room under the baseline for the tail of a g", () => {
    expect(GUIDE.descender - GUIDE.baseline).toBeGreaterThan(0.1);
  });
});

// The two blocks that were here, on writing strokes down and on drawing
// one at a size, moved to ./strokes.test.ts when a stroke stopped being a
// bare list of points and started carrying its tool, its width and its
// fill. Testing the same rules in two places would mean one of them going
// stale, and it is always the one nobody is looking at.

describe("the name a symbol is filed under", () => {
  it("gives nothing away", () => {
    // Numbered in the order they were drawn, a player who can see the
    // shapes lines them up with A, B, C and reads the language without
    // ever being handed the key.
    let n = 0;
    const seq = () => { n += 0.1; return n % 1; };
    const ids = Array.from({ length: 5 }, () => newGlyphId(seq));
    expect(ids.every((id) => !/^g\d{1,2}$/.test(id))).toBe(true);
  });

  it("is long enough not to collide by accident", () => {
    const many = new Set(Array.from({ length: 500 }, () => newGlyphId()));
    expect(many.size).toBe(500);
  });
});

describe("the key", () => {
  it("finds the symbol for a piece of English", () => {
    const key = { gabc: "TH", gdef: "A" };
    expect(glyphFor(key, "th")).toBe("gabc");
    expect(glyphFor(key, "A")).toBe("gdef");
  });

  it("says so when the language has no symbol for it yet", () => {
    expect(glyphFor({ gabc: "TH" }, "Q")).toBeNull();
  });

  it("can list what has been drawn, so half a key still writes", () => {
    expect(tokensWithGlyphs({ a: "TH", b: "e" })).toEqual(new Set(["TH", "E"]));
  });

  it("reads a field holding junk without falling over", () => {
    expect(readMap("")).toEqual({});
    expect(readMap("{ not json")).toEqual({});
    expect(readMap("[1,2]")).toEqual({});
    expect(readMap('{"a":"TH","b":3}')).toEqual({ a: "TH" });
  });
});

describe("a picture to trace, and where it sits", () => {
  it("reads one saved before it could be moved about", async () => {
    const { readTrace } = await import("./glyphs");
    expect(readTrace("a.png")).toEqual({ url: "a.png", scale: 1, x: 0, y: 0 });
  });

  it("keeps where it was put", async () => {
    const { readTrace } = await import("./glyphs");
    expect(readTrace({ url: "a.png", scale: 2.5, x: -0.3, y: 0.2 }))
      .toEqual({ url: "a.png", scale: 2.5, x: -0.3, y: 0.2 });
  });

  it("will not be zoomed or shoved somewhere it cannot be found again", async () => {
    const { readTrace, TRACE_LIMITS } = await import("./glyphs");
    const t = readTrace({ url: "a.png", scale: 9999, x: -400, y: 400 })!;
    expect(t.scale).toBeLessThanOrEqual(TRACE_LIMITS.scale.max);
    expect(t.x).toBeGreaterThanOrEqual(-TRACE_LIMITS.move);
    expect(t.y).toBeLessThanOrEqual(TRACE_LIMITS.move);
  });

  it("but there is room for one letter off a whole photographed sheet", async () => {
    // A sheet of thirty letters needs about twenty times to bring one of
    // them up to size, and then the rest are a long way off the side.
    const { readTrace } = await import("./glyphs");
    const t = readTrace({ url: "a.png", scale: 16, x: -5, y: 3 })!;
    expect(t.scale).toBe(16);
    expect(t.x).toBe(-5);
    expect(t.y).toBe(3);
  });

  it("is nothing at all without a picture", async () => {
    const { readTrace } = await import("./glyphs");
    expect(readTrace("")).toBeNull();
    expect(readTrace({ scale: 2 })).toBeNull();
    expect(readTrace(null)).toBeNull();
  });

  it("reads a whole language's worth, old and new side by side", async () => {
    const { readTraces } = await import("./glyphs");
    const got = readTraces(JSON.stringify({ A: "a.png", TH: { url: "th.png", scale: 2, x: 0.1, y: 0 } }));
    expect(got.A.scale).toBe(1);
    expect(got.TH.scale).toBe(2);
  });

  it("survives a field holding junk", async () => {
    const { readTraces } = await import("./glyphs");
    expect(readTraces("")).toEqual({});
    expect(readTraces("{nope")).toEqual({});
    expect(readTraces("[1]")).toEqual({});
  });
});

describe("placing the tracing picture", () => {
  it("fills the pad when it is not zoomed or moved", async () => {
    const { tracePlacement } = await import("./glyphs");
    expect(tracePlacement({ url: "a", scale: 1, x: 0, y: 0 }, 100, 120))
      .toEqual({ x: 0, y: 0, width: 100, height: 120 });
  });

  it("zooms about the middle, so what is centred stays centred", async () => {
    const { tracePlacement } = await import("./glyphs");
    const p = tracePlacement({ url: "a", scale: 2, x: 0, y: 0 }, 100, 100);
    expect(p.width).toBe(200);
    // Half the extra hangs off each side.
    expect(p.x).toBe(-50);
    expect(p.y).toBe(-50);
  });

  it("moves by a fraction of the pad, so it behaves the same at any size", async () => {
    const { tracePlacement } = await import("./glyphs");
    const small = tracePlacement({ url: "a", scale: 1, x: 0.25, y: 0 }, 100, 100);
    const big = tracePlacement({ url: "a", scale: 1, x: 0.25, y: 0 }, 400, 400);
    expect(small.x / 100).toBeCloseTo(big.x / 400, 6);
  });
});

describe("zooming the tracing picture", () => {
  const at = (t: any, u: { x: number; y: number }) => ({
    x: (1 - t.scale) / 2 + t.x + u.x * t.scale,
    y: (1 - t.scale) / 2 + t.y + u.y * t.scale,
  });

  it("keeps the middle of the pad on the same part of the picture", async () => {
    // Scaling about the middle of the PICTURE is wrong once the picture
    // is mostly off the side, which it is as soon as one letter of a
    // photographed sheet has been lined up.
    const { zoomTrace } = await import("./glyphs");
    const before = { url: "a.png", scale: 3, x: -1.2, y: 0.4 };
    // Whatever is under the middle of the pad right now.
    const u = { x: (0.5 - (1 - 3) / 2 - -1.2) / 3, y: (0.5 - (1 - 3) / 2 - 0.4) / 3 };
    const after = zoomTrace(before, 7);
    expect(at(after, u).x).toBeCloseTo(0.5, 6);
    expect(at(after, u).y).toBeCloseTo(0.5, 6);
  });

  it("or any other point, for a wheel under a pointer", async () => {
    const { zoomTrace } = await import("./glyphs");
    const before = { url: "a.png", scale: 2, x: 0.3, y: -0.1 };
    const anchor = { x: 0.2, y: 0.8 };
    const u = { x: (anchor.x - (1 - 2) / 2 - 0.3) / 2, y: (anchor.y - (1 - 2) / 2 - -0.1) / 2 };
    const after = zoomTrace(before, 5, anchor);
    expect(at(after, u).x).toBeCloseTo(anchor.x, 6);
    expect(at(after, u).y).toBeCloseTo(anchor.y, 6);
  });

  it("will not zoom past what it is allowed", async () => {
    const { zoomTrace, TRACE_LIMITS } = await import("./glyphs");
    expect(zoomTrace({ url: "a", scale: 1, x: 0, y: 0 }, 9999).scale).toBe(TRACE_LIMITS.scale.max);
    expect(zoomTrace({ url: "a", scale: 1, x: 0, y: 0 }, 0).scale).toBe(TRACE_LIMITS.scale.min);
  });

  it("and sliding it is just sliding it", async () => {
    const { moveTrace } = await import("./glyphs");
    expect(moveTrace({ url: "a", scale: 2, x: 0.1, y: 0.2 }, 0.05, -0.1))
      .toMatchObject({ x: 0.15000000000000002, y: 0.1 });
  });

  it("which stops at the edge of where it may go", async () => {
    const { moveTrace, TRACE_LIMITS } = await import("./glyphs");
    expect(moveTrace({ url: "a", scale: 1, x: 0, y: 0 }, 99, -99))
      .toMatchObject({ x: TRACE_LIMITS.move, y: -TRACE_LIMITS.move });
  });
});
