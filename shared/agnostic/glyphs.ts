/**
 * The symbols themselves: how a drawn letter is stored and drawn again.
 *
 * Strokes rather than a picture. Three reasons, and the first is the one
 * that matters: you can take the last stroke back. A picture is a
 * picture, and a wobbly tail on a letter you have nearly finished would
 * mean starting it again. Strokes also draw crisply at any size, from a
 * thumbnail in the key to a whole page of text, and they stay editable
 * next year.
 *
 * Coordinates are fractions of the writing band rather than pixels, so
 * the same glyph fits a 48 pixel cell on the key and a 20 pixel line of
 * text without being redrawn. The band is the one from handwriting
 * paper: a top line, a dashed line through the middle, the baseline most
 * letters sit on, and room underneath for the tails of g and y. A letter
 * that climbs above the top line or drops below the bottom is allowed —
 * that is half of what makes a script look like a script.
 */

/**
 * What a stroke is, and how it is stored, lives in ./strokes. Re-exported
 * here because everything that draws a symbol reaches for this file, and
 * which of the two it came from is nobody's business.
 */
export {
  encodeStroke, decodeStroke, encodeStrokes, decodeStrokes, strokePath,
  simplify, smooth, brushStroke, looksClosed, WIDTHS, PLAIN, CLOSE_ENOUGH,
} from "./strokes";
export type { AgPoint, AgNode, AgStroke, AgTool } from "./strokes";

import { decodeStrokes as readStrokes, strokePath, type AgStroke, type AgPoint } from "./strokes";

/**
 * The lines on the paper, as fractions down the band.
 *
 * Chosen so the x-height, midline to baseline, is a little under half
 * the band, which is what ordinary handwriting looks like.
 */
export const GUIDE = {
  /** The top line: where a capital or a tall letter like h reaches. */
  ascender: 0.1,
  /** The dashed line: the top of an a or an e. */
  midline: 0.42,
  /** What everything sits on. */
  baseline: 0.78,
  /** How far the tail of a g or a y may drop. */
  descender: 0.96,
} as const;

/**
 * Every stroke of a symbol, ready to draw.
 *
 * One path each rather than one path for the lot, because a stroke now
 * carries its own thickness and whether it is filled, and those cannot
 * be said once for a whole letter.
 */
export function glyphPaths(strokes: AgStroke[], w: number, h: number): Array<{ d: string; width: number; fill: boolean }> {
  return strokes
    .map((s) => ({ d: strokePath(s, w, h), width: Math.max(0.5, s.width * w), fill: s.fill }))
    .filter((p) => !!p.d);
}

/** The same, straight from what the sheet stores. */
export const glyphPathsOf = (raw: string, w: number, h: number) => glyphPaths(readStrokes(raw), w, h);

/** The symbols a language has, as the sheet stores them: id to strokes. */
export type AgShapes = Record<string, string>;
/** Which letter or pair each symbol stands for. The secret half. */
export type AgGlyphKey = Record<string, string>;

/** Read a field that should hold one of the above, forgiving anything else. */
export function readMap(raw: unknown): Record<string, string> {
  if (!raw) return {};
  try {
    const o = typeof raw === "string" ? JSON.parse(raw) : raw;
    if (!o || typeof o !== "object" || Array.isArray(o)) return {};
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
      if (typeof v === "string") out[k] = v;
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * A name for a new symbol that gives nothing away.
 *
 * Not "g1", "g2" in the order they were drawn: a player who can see the
 * shapes could line those up with A, B, C and read the language without
 * ever being given the key. The id has to be noise.
 */
export function newGlyphId(rand: () => number = Math.random): string {
  let s = "";
  while (s.length < 10) s += Math.floor(rand() * 36 ** 6).toString(36).padStart(6, "0");
  return `g${s.slice(0, 10)}`;
}

/**
 * A picture to trace, and where it sits behind the pen.
 *
 * Placed per symbol rather than per language, because a sheet of
 * letters photographed off paper has each one somewhere different in
 * the frame: one setting for the lot would mean cropping the picture
 * before every single letter.
 */
export interface AgTrace {
  url: string;
  /** 1 is the whole pad. Bigger zooms in. */
  scale: number;
  /** How far across and down, as a fraction of the pad. 0 is centred. */
  x: number;
  y: number;
}

export const NO_TRACE: Omit<AgTrace, "url"> = { scale: 1, x: 0, y: 0 };

/** How far the tracing picture may be zoomed and shoved. */
export const TRACE_LIMITS = { scale: { min: 0.1, max: 20 }, move: 8 } as const;

const clamped = (n: unknown, low: number, high: number, fallback: number): number => {
  const v = Number(n);
  return Number.isFinite(v) ? Math.max(low, Math.min(high, v)) : fallback;
};

/** Tidy one up, whatever shape it arrived in. */
export function readTrace(raw: unknown): AgTrace | null {
  // A bare string is one saved before it could be moved about.
  if (typeof raw === "string") return raw ? { url: raw, ...NO_TRACE } : null;
  if (!raw || typeof raw !== "object") return null;
  const o = raw as Record<string, unknown>;
  const url = String(o.url ?? "");
  if (!url) return null;
  return {
    url,
    // Room to put one letter of a photographed alphabet across the whole
    // pad. Four times was nowhere near enough: a sheet of thirty letters
    // needs about twenty to bring one of them up to size, and then the
    // other twenty-nine are a long way off the side.
    scale: clamped(o.scale, 0.1, 20, 1),
    x: clamped(o.x, -8, 8, 0),
    y: clamped(o.y, -8, 8, 0),
  };
}

/** Every symbol's tracing picture, read off the field that holds them. */
export function readTraces(raw: unknown): Record<string, AgTrace> {
  let o: unknown = raw;
  if (typeof raw === "string") {
    if (!raw.trim()) return {};
    try { o = JSON.parse(raw); } catch { return {}; }
  }
  if (!o || typeof o !== "object" || Array.isArray(o)) return {};
  const out: Record<string, AgTrace> = {};
  for (const [token, v] of Object.entries(o as Record<string, unknown>)) {
    const t = readTrace(v);
    if (t) out[token] = t;
  }
  return out;
}

/**
 * Where to draw a tracing picture in a pad of this size.
 *
 * Scaled about the middle, so zooming in keeps whatever is in the
 * centre in the centre rather than walking it off the corner.
 */
export function tracePlacement(t: AgTrace, w: number, h: number): { x: number; y: number; width: number; height: number } {
  const width = w * t.scale;
  const height = h * t.scale;
  return {
    x: (w - width) / 2 + t.x * w,
    y: (h - height) / 2 + t.y * h,
    width,
    height,
  };
}

/**
 * Zoom a tracing picture while keeping one point of it still.
 *
 * Scaling about the middle of the picture is the wrong thing when the
 * middle of the picture is off the side of the pad, which it is as soon
 * as one letter of a photographed sheet has been lined up. Every nudge
 * of the zoom then throws the alignment away and it has to be found
 * again.
 *
 * `anchor` is where on the pad to hold still, in fractions: the middle
 * for a slider, the pointer for a wheel. Whatever part of the picture
 * is under that point stays under it.
 */
export function zoomTrace(t: AgTrace, scale: number, anchor: AgPoint = { x: 0.5, y: 0.5 }): AgTrace {
  const was = t.scale;
  const now = Math.max(TRACE_LIMITS.scale.min, Math.min(TRACE_LIMITS.scale.max, scale));
  if (!(was > 0) || !(now > 0)) return t;
  // Where the picture sits, in pad fractions: a point u of the picture
  // is drawn at (1 - s) / 2 + offset + u * s.
  const held = (offset: number, a: number) => {
    const u = (a - (1 - was) / 2 - offset) / was;
    return a - (1 - now) / 2 - u * now;
  };
  const clamp = (n: number) => Math.max(-TRACE_LIMITS.move, Math.min(TRACE_LIMITS.move, n));
  return { ...t, scale: now, x: clamp(held(t.x, anchor.x)), y: clamp(held(t.y, anchor.y)) };
}

/** Slide a tracing picture by a distance in pad fractions. */
export function moveTrace(t: AgTrace, dx: number, dy: number): AgTrace {
  const clamp = (n: number) => Math.max(-TRACE_LIMITS.move, Math.min(TRACE_LIMITS.move, n));
  return { ...t, x: clamp(t.x + dx), y: clamp(t.y + dy) };
}

/** The symbol this language uses for a token, or nothing if it has none. */
export function glyphFor(key: AgGlyphKey, token: string): string | null {
  const want = token.toUpperCase();
  for (const [id, stands] of Object.entries(key)) if (stands.toUpperCase() === want) return id;
  return null;
}

/** Which tokens this language has symbols for. */
export const tokensWithGlyphs = (key: AgGlyphKey): Set<string> =>
  new Set(Object.values(key).map((t) => t.toUpperCase()));
