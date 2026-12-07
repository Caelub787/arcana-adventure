/**
 * What a drawn symbol is made of.
 *
 * It started as a list of points joined by straight lines, which is
 * fine for a letter you sketch and hopeless for a letter you design:
 * every freehand line comes out faceted, there is no way to thicken a
 * downstroke, and nothing can be filled in. A script wants all three.
 *
 * So a stroke is a run of nodes, and a node can carry handles, the way
 * a pen tool works: the handle out of one node and the handle into the
 * next describe the curve between them. A brush stroke gets its handles
 * worked out from the points the hand made, which is what takes the
 * jaggedness off. A pen stroke has them placed on purpose.
 *
 * One shape for both tools, so a letter can be started with the brush
 * and tidied with the pen, and so the drawing code has one thing to
 * draw rather than two.
 */

export interface AgPoint { x: number; y: number }

/**
 * A point on a stroke, with where the curve leaves and arrives.
 *
 * `in` is the handle on the side facing the previous node, `out` the
 * one facing the next. Absent means a straight line on that side.
 */
export interface AgNode extends AgPoint {
  in?: AgPoint;
  out?: AgPoint;
}

export type AgTool = "brush" | "pen";

export interface AgStroke {
  tool: AgTool;
  /** How thick, as a fraction of the pad's width. */
  width: number;
  /** Filled in rather than left as an outline. */
  fill: boolean;
  /** Joined back to the start, so it encloses something. */
  closed: boolean;
  nodes: AgNode[];
}

/** A stroke with nothing said about it: what the old format meant. */
export const PLAIN: Omit<AgStroke, "nodes"> = { tool: "brush", width: 0.012, fill: false, closed: false };

/** Thinnest and thickest a brush may be, as a fraction of the pad. */
export const WIDTHS = { min: 0.004, max: 0.09 } as const;

const PLACES = 3;
const round = (n: number) => Math.round(n * 10 ** PLACES) / 10 ** PLACES;
const held = (n: number) => Math.max(-0.5, Math.min(1.5, n));
const num = (n: unknown, fallback: number) => (Number.isFinite(Number(n)) ? Number(n) : fallback);

const pt = (p: AgPoint) => `${round(held(p.x))},${round(held(p.y))}`;

function readPoint(raw: string): AgPoint | null {
  const [x, y] = raw.split(",").map(Number);
  return Number.isFinite(x) && Number.isFinite(y) ? { x, y } : null;
}

/**
 * One stroke as a short string.
 *
 * `b12f|` is a brush, twelve thousandths wide, filled. Then the nodes,
 * each `x,y`, with `:ix,iy:ox,oy` after it when it has handles. A node
 * with no handles is a corner.
 *
 * Kept this tight because a language is over a hundred symbols in one
 * field and the same thing as JSON is four times the size.
 */
export function encodeStroke(s: AgStroke): string {
  const head = `${s.tool === "pen" ? "p" : "b"}${Math.round(held(s.width) * 1000)}${s.fill ? "f" : ""}${s.closed ? "z" : ""}`;
  const nodes = s.nodes.map((n) => {
    if (!n.in && !n.out) return pt(n);
    return `${pt(n)}:${n.in ? pt(n.in) : ""}:${n.out ? pt(n.out) : ""}`;
  });
  return `${head}|${nodes.join(" ")}`;
}

export function decodeStroke(raw: string): AgStroke | null {
  const text = String(raw ?? "").trim();
  if (!text) return null;
  const bar = text.indexOf("|");
  // No header is the old format: a run of points, joined straight.
  const head = bar < 0 ? "" : text.slice(0, bar);
  const body = bar < 0 ? text : text.slice(bar + 1);

  const m = /^([bp])(\d+)(f?)(z?)$/.exec(head);
  const made: AgStroke = {
    tool: m ? (m[1] === "p" ? "pen" : "brush") : PLAIN.tool,
    width: m ? Math.max(WIDTHS.min, Math.min(WIDTHS.max, num(m[2], 12) / 1000)) : PLAIN.width,
    fill: m ? m[3] === "f" : PLAIN.fill,
    closed: m ? m[4] === "z" : PLAIN.closed,
    nodes: [],
  };

  for (const part of body.trim().split(/\s+/)) {
    if (!part) continue;
    const [here, handleIn, handleOut] = part.split(":");
    const at = readPoint(here);
    if (!at) continue;
    const node: AgNode = { x: at.x, y: at.y };
    const i = handleIn ? readPoint(handleIn) : null;
    const o = handleOut ? readPoint(handleOut) : null;
    if (i) node.in = i;
    if (o) node.out = o;
    made.nodes.push(node);
  }
  // One node is a dot nobody can see and two of nothing is a tap.
  return made.nodes.length >= 2 ? made : null;
}

export const encodeStrokes = (strokes: AgStroke[]): string =>
  strokes.filter((s) => s.nodes.length >= 2).map(encodeStroke).join(";");

export const decodeStrokes = (raw: string): AgStroke[] =>
  String(raw ?? "").split(";").map(decodeStroke).filter((s): s is AgStroke => !!s);

/**
 * The SVG path for one stroke, at a size.
 *
 * A node's handles are absolute points rather than offsets, so a curve
 * is just the two handles between the nodes it runs between.
 */
export function strokePath(s: AgStroke, w: number, h: number): string {
  if (s.nodes.length < 2) return "";
  const X = (n: AgPoint) => round(n.x * w);
  const Y = (n: AgPoint) => round(n.y * h);
  const parts = [`M${X(s.nodes[0])} ${Y(s.nodes[0])}`];
  const leg = (from: AgNode, to: AgNode) => {
    const a = from.out, b = to.in;
    if (!a && !b) return `L${X(to)} ${Y(to)}`;
    // One handle missing: sit it on its own node, which is the straight
    // half of a curve rather than a kink.
    return `C${X(a ?? from)} ${Y(a ?? from)} ${X(b ?? to)} ${Y(b ?? to)} ${X(to)} ${Y(to)}`;
  };
  for (let i = 1; i < s.nodes.length; i++) parts.push(leg(s.nodes[i - 1], s.nodes[i]));
  if (s.closed) {
    parts.push(leg(s.nodes[s.nodes.length - 1], s.nodes[0]));
    parts.push("Z");
  }
  return parts.join(" ");
}

// --------------------------------------------------------------- smoothing

/**
 * Drop the points that were not telling us anything.
 *
 * A hand moving across a screen leaves points every few milliseconds,
 * most of them on a line the ones either side already describe. Keeping
 * them makes the stored symbol four times the size and the curve
 * through them lumpier, because every tiny wobble becomes a control
 * point. This is the usual shortest-distance test, done over and over.
 */
export function simplify(points: AgPoint[], tolerance = 0.006): AgPoint[] {
  if (points.length <= 2) return points.slice();
  const keep = (from: number, to: number, out: Set<number>) => {
    const a = points[from], b = points[to];
    let worst = -1, at = -1;
    const dx = b.x - a.x, dy = b.y - a.y;
    const len = Math.hypot(dx, dy);
    for (let i = from + 1; i < to; i++) {
      const p = points[i];
      const d = len < 1e-9
        ? Math.hypot(p.x - a.x, p.y - a.y)
        : Math.abs(dy * p.x - dx * p.y + b.x * a.y - b.y * a.x) / len;
      if (d > worst) { worst = d; at = i; }
    }
    if (worst > tolerance && at > 0) {
      keep(from, at, out);
      out.add(at);
      keep(at, to, out);
    }
  };
  const out = new Set<number>([0, points.length - 1]);
  keep(0, points.length - 1, out);
  return Array.from(out).sort((a, b) => a - b).map((i) => points[i]);
}

/**
 * Work out handles so the line through these points is a curve.
 *
 * Catmull-Rom, which is the one that passes through every point it is
 * given rather than near them: the line still goes where the hand went,
 * it just arrives smoothly. `tension` below 1 pulls the curve tighter;
 * a sixth is the usual conversion to bezier handles.
 */
export function smooth(points: AgPoint[], tension = 1): AgNode[] {
  if (points.length < 3) return points.map((p) => ({ x: p.x, y: p.y }));
  const out: AgNode[] = [];
  for (let i = 0; i < points.length; i++) {
    const before = points[i - 1] ?? points[i];
    const here = points[i];
    const after = points[i + 1] ?? points[i];
    const node: AgNode = { x: here.x, y: here.y };
    const dx = (after.x - before.x) / 6 * tension;
    const dy = (after.y - before.y) / 6 * tension;
    if (i > 0) node.in = { x: here.x - dx, y: here.y - dy };
    if (i < points.length - 1) node.out = { x: here.x + dx, y: here.y + dy };
    out.push(node);
  }
  return out;
}

/**
 * Average each point with its neighbours, a few times over.
 *
 * Simplifying and then curving was not enough on its own. A finger or a
 * mouse leaves points that jitter by a pixel or two, and simplifying
 * keeps whichever of them stuck out furthest, so the curve is drawn
 * through the noise rather than through the line. Averaging first moves
 * the noise back onto the line before anything decides what matters.
 *
 * The ends are held still, or every stroke would pull away from where
 * it was started and finished.
 */
export function damp(points: AgPoint[], passes = 2, strength = 0.5): AgPoint[] {
  if (points.length < 3 || passes <= 0) return points.slice();
  let out = points.slice();
  for (let pass = 0; pass < passes; pass++) {
    const next = out.slice();
    for (let i = 1; i < out.length - 1; i++) {
      const a = out[i - 1], b = out[i], c = out[i + 1];
      next[i] = {
        x: b.x + ((a.x + c.x) / 2 - b.x) * strength,
        y: b.y + ((a.y + c.y) / 2 - b.y) * strength,
      };
    }
    out = next;
  }
  return out;
}

export interface BrushOptions {
  /** 0 leaves the hand exactly as it was; 1 is as smooth as this goes. */
  smoothing?: number;
}

/**
 * What the brush makes from the points a hand left.
 *
 * Averaged, then thinned, then curved. In that order: averaging after
 * thinning would move the points that were kept because they mattered,
 * and thinning before averaging would keep the noise and throw away the
 * line.
 */
export function brushStroke(points: AgPoint[], width: number, opts: BrushOptions = {}): AgStroke | null {
  const strength = Math.max(0, Math.min(1, opts.smoothing ?? 0.6));
  const passes = Math.round(strength * 6);
  const evened = damp(points, passes, 0.5);
  // More smoothing means more of the wobble is noise, so more of it can
  // go. Less means the hand is to be believed.
  const thinned = simplify(evened, 0.002 + strength * 0.008);
  if (thinned.length < 2) return null;
  return { tool: "brush", width, fill: false, closed: false, nodes: smooth(thinned) };
}

/** How far apart the ends of a stroke may be and still count as joined up. */
export const CLOSE_ENOUGH = 0.06;

/** Does this stroke come back to where it started? */
export function looksClosed(s: AgStroke): boolean {
  if (s.closed) return true;
  const a = s.nodes[0], b = s.nodes[s.nodes.length - 1];
  return !!a && !!b && Math.hypot(a.x - b.x, a.y - b.y) <= CLOSE_ENOUGH;
}
