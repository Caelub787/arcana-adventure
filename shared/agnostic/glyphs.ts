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

/** A point in the writing band. 0,0 is top left; 1,1 is bottom right. */
export interface AgPoint { x: number; y: number }
/** One continuous line, from pen down to pen up. */
export type AgStroke = AgPoint[];

/**
 * The lines on the paper, as fractions down the band.
 *
 * Chosen so the x-height — midline to baseline — is a little under half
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

/** Fewer than this and it was a tap, not a stroke. */
const MIN_POINTS = 2;
/** Places kept per coordinate. Three is finer than any hand drawing it. */
const PLACES = 3;

const round = (n: number) => Math.round(n * 10 ** PLACES) / 10 ** PLACES;
const inBand = (n: number) => Math.max(-0.5, Math.min(1.5, n));

/**
 * Strokes as one short string.
 *
 * A language has over a hundred symbols and they all live in one field,
 * so this is kept tight: points separated by spaces, strokes by
 * semicolons. JSON of the same thing is about four times the size for
 * nothing anybody reads.
 */
export function encodeStrokes(strokes: AgStroke[]): string {
  return strokes
    .filter((s) => s.length >= MIN_POINTS)
    .map((s) => s.map((p) => `${round(inBand(p.x))},${round(inBand(p.y))}`).join(" "))
    .join(";");
}

export function decodeStrokes(raw: string): AgStroke[] {
  const text = String(raw ?? "").trim();
  if (!text) return [];
  const out: AgStroke[] = [];
  for (const part of text.split(";")) {
    const points: AgStroke = [];
    for (const pair of part.trim().split(/\s+/)) {
      if (!pair) continue;
      const [x, y] = pair.split(",").map(Number);
      if (!Number.isFinite(x) || !Number.isFinite(y)) continue;
      points.push({ x, y });
    }
    if (points.length >= MIN_POINTS) out.push(points);
  }
  return out;
}

/**
 * An SVG path for a glyph, at whatever size it is being drawn.
 *
 * Straight segments between the points rather than curves. A hand moving
 * across a screen leaves points close enough together that straight
 * lines between them look like a hand, and a curve fitted through them
 * would smooth out exactly the wobble that makes it look drawn.
 */
export function glyphPath(strokes: AgStroke[], width: number, height: number): string {
  return strokes
    .map((s) => s.map((p, i) => `${i ? "L" : "M"}${round(p.x * width)} ${round(p.y * height)}`).join(" "))
    .join(" ");
}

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
    scale: clamped(o.scale, 0.2, 4, 1),
    x: clamped(o.x, -1.5, 1.5, 0),
    y: clamped(o.y, -1.5, 1.5, 0),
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

/** The symbol this language uses for a token, or nothing if it has none. */
export function glyphFor(key: AgGlyphKey, token: string): string | null {
  const want = token.toUpperCase();
  for (const [id, stands] of Object.entries(key)) if (stands.toUpperCase() === want) return id;
  return null;
}

/** Which tokens this language has symbols for. */
export const tokensWithGlyphs = (key: AgGlyphKey): Set<string> =>
  new Set(Object.values(key).map((t) => t.toUpperCase()));
