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

describe("writing strokes down and reading them back", () => {
  it("comes back the same", () => {
    const drawn = [stroke([0.1, 0.2], [0.5, 0.9]), stroke([0.2, 0.3], [0.4, 0.4], [0.6, 0.3])];
    expect(decodeStrokes(encodeStrokes(drawn))).toEqual(drawn);
  });

  it("throws away a tap, which is not a stroke", () => {
    expect(encodeStrokes([stroke([0.5, 0.5])])).toBe("");
  });

  it("keeps it short, since a language is a hundred of these in one field", () => {
    const long = stroke(...Array.from({ length: 40 }, (_, i) => [i / 40, 0.5] as [number, number]));
    expect(encodeStrokes([long]).length).toBeLessThan(JSON.stringify([long]).length / 2);
  });

  it("lets a letter climb above the band and drop below it", () => {
    // A tail that drops past the bottom line is half of what makes a
    // script look like a script.
    const tail = stroke([0.5, 0.3], [0.5, 1.2]);
    expect(decodeStrokes(encodeStrokes([tail]))[0][1].y).toBeCloseTo(1.2, 3);
  });

  it("but not somewhere off the page entirely", () => {
    const wild = stroke([0.5, 0.5], [0.5, 900]);
    expect(decodeStrokes(encodeStrokes([wild]))[0][1].y).toBeLessThanOrEqual(1.5);
  });

  it("survives nonsense without taking the sheet down", () => {
    expect(decodeStrokes("")).toEqual([]);
    expect(decodeStrokes("not strokes")).toEqual([]);
    expect(decodeStrokes(";;;")).toEqual([]);
    expect(decodeStrokes(null as any)).toEqual([]);
  });
});

describe("drawing one at a size", () => {
  it("scales to whatever box it is given", () => {
    const d = glyphPath([stroke([0, 0], [1, 1])], 40, 60);
    expect(d).toBe("M0 0 L40 60");
  });

  it("starts each stroke with a pen down", () => {
    const d = glyphPath([stroke([0, 0], [1, 0]), stroke([0, 1], [1, 1])], 10, 10);
    expect(d.match(/M/g)).toHaveLength(2);
  });

  it("is empty for a letter nobody has drawn", () => {
    expect(glyphPath([], 40, 60)).toBe("");
  });
});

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
    const { readTrace } = await import("./glyphs");
    const t = readTrace({ url: "a.png", scale: 9999, x: -40, y: 40 })!;
    expect(t.scale).toBeLessThanOrEqual(4);
    expect(t.x).toBeGreaterThanOrEqual(-1.5);
    expect(t.y).toBeLessThanOrEqual(1.5);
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
