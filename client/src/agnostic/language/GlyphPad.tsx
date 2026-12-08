/**
 * Drawing one symbol.
 *
 * Handwriting paper, because that is what this is: a top line, a dashed
 * line through the middle, the baseline to sit on, and room underneath
 * for a tail. Without them every letter is drawn at a slightly different
 * height and the finished script looks like a ransom note.
 *
 * The letter it stands for sits beside the drawing, not behind it: to
 * the left on a wide screen, above on a narrow one. Behind means it is
 * in the way of the thing being drawn, and a shape that is nothing like
 * an A does not want an A sitting under it.
 *
 * A picture can go behind instead, at whatever opacity suits, for
 * tracing an alphabet drawn somewhere else.
 *
 * Every stroke can be taken back, one at a time. A letter is four or
 * five strokes and the last one is the one that goes wrong.
 */
import React, { useCallback, useEffect, useRef, useState } from "react";
import { Undo2, Redo2, Trash2, Image as ImageIcon, X, Brush, PenTool, PaintBucket, Check, Hand, CornerUpRight, ZoomIn, Move, SlidersHorizontal } from "lucide-react";
import { Pull } from "../Pull";
import {
  GUIDE, encodeStrokes, decodeStrokes, strokePath, glyphPaths, tracePlacement, NO_TRACE,
  brushStroke, looksClosed, WIDTHS, TRACE_LIMITS, zoomTrace, moveTrace,
  type AgStroke, type AgTrace, type AgPoint, type AgNode, type AgTool,
} from "@shared/agnostic/glyphs";

/** Dots across and down, like the paper. */
const DOTS = 12;

/** How near the first node a click has to be to close a pen path. */
const CLOSE = 0.05;

/**
 * How near a node or a handle counts as pressing it.
 *
 * Divided by the zoom wherever it is used, so it stays the same size
 * under the finger however far into the pad you are.
 */
const NEAR = 0.04;

/** How far back undo goes. */
const HISTORY = 60;

/** The three tools, in the order somebody reaches for them. */
const TOOLS: { id: AgTool | "fill" | "pan"; label: string; hint: string }[] = [
  { id: "brush", label: "Brush", hint: "Draw freehand. The line is smoothed as you go." },
  { id: "pen", label: "Pen", hint: "Click to place a point, drag to curve it. Click the first point again to close the shape." },
  { id: "fill", label: "Fill", hint: "Click inside a closed shape to fill it in, or again to empty it." },
  { id: "pan", label: "Move", hint: "Drag the pad about while zoomed in." },
];

/** How far into the pad you can get, for the fiddly bits of a letter. */
const PAD_ZOOM = { min: 1, max: 12 } as const;

/**
 * Keep a drag on a control from dragging the panel it is sitting in.
 *
 * Sheets live in windows you move by dragging, and a slider is a drag.
 * Without this, pulling the zoom slider picks the whole sheet up and
 * throws it across the screen, which is what it was doing.
 */
const onlyHere = {
  // The sheet's window moves when its contents are dragged, and the
  // block this sits in is a draggable node in the page, so a slider
  // being pulled started a native drag of the whole block. That is the
  // smearing: the browser was carrying a ghost of the page around.
  draggable: false,
  onDragStart: (e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); },
  onPointerDown: (e: React.PointerEvent) => e.stopPropagation(),
  onMouseDown: (e: React.MouseEvent) => e.stopPropagation(),
  onTouchStart: (e: React.TouchEvent) => e.stopPropagation(),
};

export interface GlyphPadProps {
  /** The letter or pair being drawn, shown faint behind the pen. */
  token: string;
  /** What is already drawn, encoded. */
  value: string;
  onChange: (encoded: string) => void;
  /** Called when the pen lifts, so a drawing is never lost by navigating away. */
  onDone?: (encoded: string) => void;
  /** A picture to trace, drawn behind the pen, with where it sits. */
  trace?: AgTrace | null;
  /** How strongly the tracing picture shows, 0 to 1. */
  traceOpacity?: number;
  onTrace?: (next: AgTrace | null) => void;
  onTraceOpacity?: (opacity: number) => void;
  size?: number;
  readOnly?: boolean;
}

/**
 * The zoom slider's position for a scale, and back.
 *
 * Doubling per step rather than counting up. Spread evenly, a slider
 * running from a tenth to twenty times gives the whole useful part of
 * the range about a fifth of its length and the rest to one jump,
 * which is why it was impossible to land on a number.
 */
const zoomSlider = (scale: number) => {
  const { min, max } = TRACE_LIMITS.scale;
  return ((Math.log(Math.max(min, Math.min(max, scale))) - Math.log(min)) / (Math.log(max) - Math.log(min))) * 1000;
};
const zoomFromSlider = (at: number) => {
  const { min, max } = TRACE_LIMITS.scale;
  return Math.exp(Math.log(min) + (at / 1000) * (Math.log(max) - Math.log(min)));
};

/**
 * A number to type, for when a slider cannot land on it.
 *
 * Kept as text while it is being typed, or a half-typed "-" or "1."
 * turns into something else under the cursor.
 */
function Exact({ value, onChange, suffix, width, testId }: {
  value: number; onChange: (n: number) => void; suffix?: string; width: string; testId: string;
}) {
  const [typing, setTyping] = useState<string | null>(null);
  // A tenth of a percent matters when a letter is being lined up, so a
  // number that is not whole is shown as it is rather than rounded away.
  const whole = Math.abs(value - Math.round(value)) < 0.05;
  const shown = typing ?? (whole ? String(Math.round(value)) : value.toFixed(1));
  return (
    <span className="inline-flex shrink-0 items-center rounded border border-stone-700 bg-stone-900 px-1">
      <input
        type="text" inputMode="numeric" value={shown} style={{ width }}
        onChange={(e) => {
          setTyping(e.target.value);
          const n = Number(e.target.value);
          if (e.target.value.trim() !== "" && Number.isFinite(n)) onChange(n);
        }}
        onBlur={() => setTyping(null)}
        className="bg-transparent text-right text-[11px] text-stone-200 outline-none md:text-[10px]"
        data-testid={testId}
      />
      {suffix && <span className="text-stone-500">{suffix}</span>}
    </span>
  );
}

export function GlyphPad({
  token, value, onChange, onDone,
  trace = null, traceOpacity = 0.35, onTrace, onTraceOpacity,
  size = 260, readOnly = false,
}: GlyphPadProps) {
  const pickTrace = useRef<HTMLInputElement | null>(null);
  const [strokes, setStrokes] = useState<AgStroke[]>(() => decodeStrokes(value));
  /** The brush stroke being dragged: raw points until the pen lifts. */
  const [drawing, setDrawing] = useState<AgPoint[] | null>(null);
  const [tool, setTool] = useState<AgTool | "fill" | "pan">("brush");
  const [width, setWidth] = useState(0.012);
  const [smoothing, setSmoothing] = useState(0.6);
  /** How far into the pad, and what is in the middle of the view. */
  const [zoom, setZoom] = useState(1);
  const [eye, setEye] = useState<AgPoint>({ x: 0.5, y: 0.5 });
  /**
   * Moving the view about, counted in screen pixels.
   *
   * It used to measure the drag in pad coordinates, which move with the
   * view: sliding the pad moved the thing the drag was being measured
   * against, so the second event cancelled the first and the view sat
   * there shaking. Zooming in was therefore useless, because there was
   * no way to reach anything but the middle.
   */
  const panFrom = useRef<{ sx: number; sy: number; eye: AgPoint } | null>(null);
  /** Fingers on the pad, for the two-finger move and pinch. */
  const fingers = useRef(new Map<number, { x: number; y: number }>());
  const pinch = useRef<
    { gap: number; mid: AgPoint; zoom: number; view: { x: number; y: number; w: number; h: number } } | null
  >(null);
  /** Held space means drag to move about, whatever tool is picked. */
  const spacing = useRef(false);
  /**
   * Break the curve leaving the next point.
   *
   * Photoshop does this with alt. There is no alt on a phone, so it is
   * a button as well, and either makes the same thing happen: the
   * handle out of the last point goes, so the line to the next one
   * leaves straight instead of carrying the curve on.
   */
  const [corner, setCorner] = useState(false);
  /**
   * Moving the tracing picture by hand instead of by slider.
   *
   * Sliders are hopeless for this: the range has to be enormous to
   * reach one letter of a photographed sheet, and an enormous range on
   * a short slider means every pixel is a jump. Grabbing it and pulling
   * is the obvious way, and the wheel zooms towards the pointer. It is
   * a mode rather than always on, so the wheel is not stealing the page
   * scroll the rest of the time.
   */
  const [grab, setGrab] = useState(false);
  const grabFrom = useRef<{ at: AgPoint; trace: AgTrace } | null>(null);
  /** How far one tap of a nudge arrow moves the picture, in pad fractions. */
  const [nudge, setNudge] = useState(0.001);
  /**
   * The pen's path so far.
   *
   * Nodes placed one at a time. Dragging after placing one pulls its
   * handles out, the way a pen tool does, so the curve into and out of
   * a node is set as it is put down rather than afterwards.
   */
  const [pen, setPen] = useState<AgNode[] | null>(null);
  /**
   * The node or handle under the hand.
   *
   * Placing a node leaves its outgoing handle held, which is how a pen
   * tool works: press, and drag to say how the line leaves. Pressing a
   * node already down does the same thing to that one, so a line that
   * came out straight can be curved afterwards instead of being stuck
   * that way. Shift moves the node itself.
   */
  const holding = useRef<{ kind: "out" | "in" | "node"; i: number; from?: AgPoint; node?: AgNode } | null>(null);
  const box = useRef<SVGSVGElement | null>(null);
  const was = useRef(value);
  /**
   * Undo, and the thing that was missing: redo.
   *
   * Closing a pen path turns the whole thing into one stroke, so undo
   * after that takes the whole shape. Without a way forward again that
   * is not an undo, it is a bin.
   */
  const [past, setPast] = useState<AgStroke[][]>([]);
  const [future, setFuture] = useState<AgStroke[][]>([]);
  /** Pen nodes taken back, so they can be put again. */
  const [penFuture, setPenFuture] = useState<AgNode[]>([]);

  // The sheet changed underneath us (another symbol picked, or somebody
  // else drawing): take what it says rather than keeping stale strokes.
  //
  // Compared against the last value handed IN, not against what was last
  // drawn out. Measuring it the other way meant that between the pen
  // lifting and the sheet echoing the new strokes back, the old value
  // looked like a change and wiped the stroke that had just been made.
  if (value !== was.current) {
    was.current = value;
    const next = decodeStrokes(value);
    if (encodeStrokes(next) !== encodeStrokes(strokes)) {
      setStrokes(next);
      // Somebody else's drawing, or a different symbol. Stepping back
      // into our own history from here would write their work away.
      setPast([]);
      setFuture([]);
    }
  }

  const put = useCallback((next: AgStroke[], done = false) => {
    setStrokes(next);
    const encoded = encodeStrokes(next);
    onChange(encoded);
    if (done) onDone?.(encoded);
  }, [onChange, onDone]);

  /** A change worth being able to step back out of. */
  const commit = (next: AgStroke[]) => {
    setPast((p) => [...p, strokes].slice(-HISTORY));
    setFuture([]);
    put(next, true);
  };

  /** The part of the pad on screen, as fractions: left, top, width, height. */
  const view = {
    w: 1 / zoom,
    h: 1 / zoom,
    x: Math.max(0, Math.min(1 - 1 / zoom, eye.x - 1 / (2 * zoom))),
    y: Math.max(0, Math.min(1 - 1 / zoom, eye.y - 1 / (2 * zoom))),
  };

  /** Where the box is on the screen right now. */
  const rect = () => box.current?.getBoundingClientRect() ?? null;

  /** Keep the middle of the view somewhere the view can actually be. */
  const holdIn = (p: AgPoint, z: number): AgPoint => {
    const half = 1 / (2 * z);
    const low = Math.min(0.5, half);
    const high = Math.max(0.5, 1 - half);
    return { x: Math.max(low, Math.min(high, p.x)), y: Math.max(low, Math.min(high, p.y)) };
  };

  /**
   * Zoom with one point of the pad pinned under the pointer.
   *
   * Zooming into the middle regardless of where you are looking is why
   * the zoom was no use: every step threw away the bit being worked on.
   */
  const zoomAt = (z: number, pad: AgPoint, where: AgPoint) => {
    const next = Math.max(PAD_ZOOM.min, Math.min(PAD_ZOOM.max, z));
    setZoom(next);
    setEye(holdIn({ x: pad.x - where.x / next + 1 / (2 * next), y: pad.y - where.y / next + 1 / (2 * next) }, next));
  };

  /**
   * What the wheel and the keyboard need, kept fresh.
   *
   * Both are listened for the old way rather than through React, so
   * that the page can actually be stopped from scrolling: React adds
   * its wheel listener in the mode where asking it to stop does
   * nothing, which is why the pad zoom did nothing and the sheet
   * scrolled away underneath instead.
   */
  const live = useRef({ view, zoom, grab, trace, onTrace, readOnly });
  useEffect(() => { live.current = { view, zoom, grab, trace, onTrace, readOnly }; });

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    const wheeled = (e: WheelEvent) => {
      const now = live.current;
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) return;
      e.preventDefault();
      e.stopPropagation();
      const where = { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
      const pad = { x: now.view.x + where.x * now.view.w, y: now.view.y + where.y * now.view.h };
      const step = e.deltaY < 0 ? 1.15 : 1 / 1.15;
      // While the picture is being lined up the wheel belongs to the
      // picture. The rest of the time it belongs to the pad.
      if (now.grab && now.trace && now.onTrace) {
        now.onTrace(zoomTrace(now.trace, now.trace.scale * step, pad));
        return;
      }
      zoomAt(now.zoom * step, pad, where);
    };
    el.addEventListener("wheel", wheeled, { passive: false });
    return () => el.removeEventListener("wheel", wheeled);
  }, []);

  // Space to move about without putting the pen down, the way every
  // drawing program does it.
  useEffect(() => {
    const down = (e: KeyboardEvent) => { if (e.code === "Space") spacing.current = true; };
    const up = (e: KeyboardEvent) => { if (e.code === "Space") spacing.current = false; };
    const gone = () => { spacing.current = false; };
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", gone);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", gone);
    };
  }, []);

  /**
   * Where on the pad a pointer is.
   *
   * Through the view, not straight off the element: zoomed in, the
   * middle of the screen is not the middle of the letter, and drawing
   * would land somewhere else entirely.
   */
  const at = (e: React.PointerEvent): { x: number; y: number } | null => {
    const el = box.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return {
      x: view.x + ((e.clientX - r.left) / r.width) * view.w,
      y: view.y + ((e.clientY - r.top) / r.height) * view.h,
    };
  };

  /**
   * Fill in a shape that was outlined.
   *
   * Asks the browser which path the point is inside rather than working
   * it out: it already does this for hit testing, it handles curves and
   * holes, and a hand rolled version of it would be wrong on exactly
   * the intricate letters this is for. Topmost first, so clicking
   * inside a counter fills the counter rather than the letter around it.
   */
  const fillAt = (p: AgPoint) => {
    const el = box.current;
    if (!el) return;
    for (let i = strokes.length - 1; i >= 0; i--) {
      const s = strokes[i];
      if (!looksClosed(s)) continue;
      const probe = document.createElementNS("http://www.w3.org/2000/svg", "path");
      probe.setAttribute("d", strokePath({ ...s, closed: true }, w, h));
      el.appendChild(probe);
      let inside = false;
      // A plain point rather than a DOMPoint: the specification takes
      // either, and the plain one works everywhere without reaching for
      // a constructor that is missing in some environments.
      try { inside = (probe as any).isPointInFill?.({ x: p.x * w, y: p.y * h }) ?? false; } catch { inside = false; }
      el.removeChild(probe);
      if (!inside) continue;
      const next = strokes.slice();
      next[i] = { ...s, fill: !s.fill, closed: true };
      commit(next);
      return;
    }
  };

  /** Everything in the middle of being done, dropped. */
  const letGo = () => {
    grabFrom.current = null;
    panFrom.current = null;
    holding.current = null;
    setDrawing(null);
  };

  /** Start a two-finger move and pinch from the fingers that are down. */
  const startPinch = () => {
    const two = Array.from(fingers.current.values());
    if (two.length < 2) return;
    const r = rect();
    if (!r) return;
    pinch.current = {
      gap: Math.max(1, Math.hypot(two[0].x - two[1].x, two[0].y - two[1].y)),
      mid: { x: (two[0].x + two[1].x) / 2, y: (two[0].y + two[1].y) / 2 },
      zoom,
      view: { ...view },
    };
  };

  const down = (e: React.PointerEvent) => {
    if (readOnly) return;
    const p = at(e);
    if (!p) return;
    e.preventDefault();
    e.stopPropagation();
    try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* not capturable */ }

    fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    // A second finger means moving about, never a second line. Whatever
    // the first finger had started is dropped rather than left as a
    // stray mark across the letter.
    if (fingers.current.size >= 2) { letGo(); startPinch(); return; }

    // Moving about beats every tool: the middle button, a held space,
    // or the Move tool itself. Without one of these, zooming in puts
    // the middle of the pad on screen and leaves you there.
    if (e.button === 1 || spacing.current || tool === "pan") {
      panFrom.current = { sx: e.clientX, sy: e.clientY, eye };
      return;
    }

    // Grabbing the picture comes before the drawing tools: it is a
    // different thing being moved, and it is only on while it is
    // being lined up.
    if (grab && trace && onTrace) { grabFrom.current = { at: p, trace }; return; }
    if (tool === "fill") { fillAt(p); return; }

    if (tool === "pen") {
      const near = NEAR / zoom;
      const nodes = pen ?? [];

      // A handle already pulled out: move that one alone.
      for (let i = nodes.length - 1; i >= 0; i--) {
        for (const kind of ["out", "in"] as const) {
          const h = nodes[i][kind];
          if (h && Math.hypot(p.x - h.x, p.y - h.y) <= near) { holding.current = { kind, i }; return; }
        }
      }

      // Back on the first node closes the shape, which is how anything
      // that gets filled in has to end.
      const first = nodes[0];
      if (nodes.length >= 2 && first && !e.shiftKey && Math.hypot(p.x - first.x, p.y - first.y) <= CLOSE) {
        commit([...strokes, { tool: "pen", width, fill: false, closed: true, nodes }]);
        setPen(null);
        setPenFuture([]);
        return;
      }

      // A node already down. Dragging it pulls its curve out, which is
      // the whole point: a line that came out straight can be bent
      // afterwards rather than being stuck that way for good. Shift
      // moves the node itself.
      for (let i = nodes.length - 1; i >= 0; i--) {
        if (Math.hypot(p.x - nodes[i].x, p.y - nodes[i].y) <= near) {
          holding.current = e.shiftKey
            ? { kind: "node", i, from: p, node: nodes[i] }
            : { kind: "out", i };
          return;
        }
      }

      const next = nodes.slice();
      // Alt, or the Corner button: the handle out of the point before
      // this one goes, so the line arrives here straight rather than
      // carrying the last curve on.
      if ((corner || e.altKey) && next.length) {
        const last = { ...next[next.length - 1] };
        delete last.out;
        next[next.length - 1] = last;
      }
      next.push({ x: p.x, y: p.y });
      holding.current = { kind: "out", i: next.length - 1 };
      setPen(next);
      setPenFuture([]);
      setCorner(false);
      return;
    }
    setDrawing([p]);
  };

  const move = (e: React.PointerEvent) => {
    if (readOnly) return;
    if (fingers.current.has(e.pointerId)) fingers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // Two fingers: slide the view about and pinch it bigger, together.
    if (pinch.current && fingers.current.size >= 2) {
      const two = Array.from(fingers.current.values());
      const r = rect();
      if (!r || !r.width || !r.height) return;
      const was = pinch.current;
      const gap = Math.max(1, Math.hypot(two[0].x - two[1].x, two[0].y - two[1].y));
      const mid = { x: (two[0].x + two[1].x) / 2, y: (two[0].y + two[1].y) / 2 };
      const started = { x: (was.mid.x - r.left) / r.width, y: (was.mid.y - r.top) / r.height };
      const pad = { x: was.view.x + started.x * was.view.w, y: was.view.y + started.y * was.view.h };
      zoomAt(was.zoom * (gap / was.gap), pad, { x: (mid.x - r.left) / r.width, y: (mid.y - r.top) / r.height });
      return;
    }

    if (panFrom.current) {
      if (e.buttons === 0) { panFrom.current = null; return; }
      const r = rect();
      if (!r || !r.width || !r.height) return;
      const from = panFrom.current;
      // Measured in pixels on the screen, which do not move when the
      // view does. Measuring it in pad coordinates meant each move
      // undid the one before and the pad simply shook.
      setEye(holdIn({
        x: from.eye.x - ((e.clientX - from.sx) / r.width) * view.w,
        y: from.eye.y - ((e.clientY - from.sy) / r.height) * view.h,
      }, zoom));
      return;
    }

    if (grabFrom.current) {
      if (e.buttons === 0) { grabFrom.current = null; return; }
      const now = at(e);
      if (!now) return;
      const from = grabFrom.current;
      // Shift is the fine setting: a fifth of the distance, for the last
      // bit of lining up where one pixel of mouse is too much. Each move
      // is counted from the one before rather than from where the press
      // began, so letting go of shift halfway through carries on from
      // here instead of throwing the picture back across the pad.
      const slow = e.shiftKey ? 5 : 1;
      const next = moveTrace(from.trace, (now.x - from.at.x) / slow, (now.y - from.at.y) / slow);
      from.at = now;
      from.trace = next;
      onTrace?.(next);
      return;
    }
    // Dragging a pen node, or one of its handles. Placing a node leaves
    // its outgoing handle held, so a new point behaves the same as one
    // that has been sitting there for a while.
    if (tool === "pen" && holding.current && pen?.length) {
      const p = at(e);
      if (!p) return;
      if (e.buttons === 0) { holding.current = null; return; }
      const held = holding.current;
      const nodes = pen.slice();
      const i = Math.min(held.i, nodes.length - 1);
      const node = { ...nodes[i] };

      if (held.kind === "node" && held.from && held.node) {
        // Shifting the point itself: its handles go with it, or the
        // curve either side snaps about as it moves.
        const dx = p.x - held.from.x;
        const dy = p.y - held.from.y;
        const was = held.node;
        node.x = was.x + dx;
        node.y = was.y + dy;
        if (was.out) node.out = { x: was.out.x + dx, y: was.out.y + dy };
        if (was.in) node.in = { x: was.in.x + dx, y: was.in.y + dy };
      } else {
        const side: "out" | "in" = held.kind === "out" ? "out" : "in";
        const other: "out" | "in" = side === "out" ? "in" : "out";
        node[side] = { x: p.x, y: p.y };
        // Alt breaks the pair, the way it does in a drawing program: the
        // handle behind stays where it was and only the one being pulled
        // moves, so the curve can change direction at this point.
        if (!e.altKey) node[other] = { x: node.x - (p.x - node.x), y: node.y - (p.y - node.y) };
      }
      nodes[i] = node;
      setPen(nodes);
      return;
    }
    if (!drawing) return;
    // The button is not held any more, so the stroke is over, whatever
    // swallowed the release.
    if (e.buttons === 0) { finish(e); return; }
    const p = at(e);
    if (!p) return;
    const last = drawing[drawing.length - 1];
    // Points closer than this add nothing but size to the stored glyph.
    if (Math.hypot(p.x - last.x, p.y - last.y) < 0.004 / zoom) return;
    setDrawing([...drawing, p]);
  };

  const finish = (e: React.PointerEvent) => {
    try { (e.currentTarget as Element).releasePointerCapture(e.pointerId); } catch { /* already gone */ }
    fingers.current.delete(e.pointerId);
    if (fingers.current.size < 2) pinch.current = null;
    if (panFrom.current) { panFrom.current = null; return; }
    if (grabFrom.current) { grabFrom.current = null; return; }
    if (tool === "pen") { holding.current = null; return; }
    if (!drawing) return;
    const done = drawing;
    setDrawing(null);
    // Thinned and curved on the way in, so what is stored is what is
    // shown and a wobble does not become a control point.
    const made = brushStroke(done, width, { smoothing });
    if (made) commit([...strokes, made]);
  };

  /** Finish an open pen path, leaving it as an outline. */
  const endPen = () => {
    if (!pen || pen.length < 2) { setPen(null); return; }
    commit([...strokes, { tool: "pen", width, fill: false, closed: false, nodes: pen }]);
    setPen(null);
    setPenFuture([]);
  };

  const canUndo = !!pen?.length || past.length > 0 || strokes.length > 0;
  const canRedo = penFuture.length > 0 || future.length > 0;

  const undo = () => {
    // The pen's unfinished path first: taking back a node is what undo
    // means while one is being drawn.
    if (pen?.length) {
      setPenFuture([pen[pen.length - 1], ...penFuture].slice(0, HISTORY));
      setPen(pen.length > 1 ? pen.slice(0, -1) : null);
      return;
    }
    // Nothing of ours to step back through, but there are strokes: a
    // symbol opened from the sheet. Taking the last one off is still
    // what undo means, and now it can be put back.
    if (!past.length) {
      if (!strokes.length) return;
      setFuture([strokes, ...future].slice(0, HISTORY));
      put(strokes.slice(0, -1), true);
      return;
    }
    setPast(past.slice(0, -1));
    setFuture([strokes, ...future].slice(0, HISTORY));
    put(past[past.length - 1], true);
  };

  /**
   * Forward again.
   *
   * The missing half. Closing a pen path makes the whole outline one
   * stroke, so one undo takes all of it, and with no way forward that
   * is four minutes of work gone with no way back.
   */
  const redo = () => {
    if (penFuture.length && tool === "pen") {
      setPen([...(pen ?? []), penFuture[0]]);
      setPenFuture(penFuture.slice(1));
      return;
    }
    if (!future.length) return;
    setFuture(future.slice(1));
    setPast([...past, strokes].slice(-HISTORY));
    put(future[0], true);
  };

  const clear = () => { setPen(null); setPenFuture([]); commit([]); };

  const w = size;
  const h = Math.round(size * 1.15);
  const line = (y: number, dashed = false) => (
    <line
      x1={0} x2={w} y1={y * h} y2={y * h}
      stroke={dashed ? "#44403c" : "#57534e"}
      strokeWidth={1}
      strokeDasharray={dashed ? "4 5" : undefined}
    />
  );

  return (
    <div className="flex w-full min-w-0 flex-col gap-2 md:flex-row md:items-start" data-testid="ag-glyph-pad">
      {/* The letter being drawn: above on a narrow screen, to the left on
          a wide one. Out of the way of the pen either way. */}
      <div
        className="flex shrink-0 flex-row items-baseline gap-2 md:w-20 md:flex-col md:items-center md:gap-0.5"
        data-testid="ag-glyph-pad-label"
      >
        <span className="text-[10px] uppercase tracking-wide text-stone-500">Drawing</span>
        <span
          className="font-semibold leading-none text-amber-300 text-xl md:text-4xl"
          data-testid="ag-glyph-pad-token"
        >
          {token}
        </span>
      </div>

    <div className="flex w-full min-w-0 flex-col gap-1.5 md:max-w-[320px]">
      {/* The tools, and how thick the line is. */}
      {!readOnly && (
        <div className="flex flex-wrap items-center gap-2" data-testid="ag-glyph-tools" {...onlyHere}>
          <div className="flex overflow-hidden rounded border border-stone-700">
            {TOOLS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => { if (t.id !== "pen") { setPen(null); setCorner(false); } setTool(t.id); }}
                title={t.hint}
                aria-pressed={tool === t.id}
                data-testid={`ag-glyph-tool-${t.id}`}
                className={`flex items-center gap-1 px-2 py-1 text-[11px] md:text-[10px] ${
                  tool === t.id ? "bg-amber-500/15 text-amber-300" : "bg-stone-900 text-stone-400 hover:text-stone-200"
                }`}
              >
                {t.id === "brush" ? <Brush className="h-3.5 w-3.5" />
                  : t.id === "pen" ? <PenTool className="h-3.5 w-3.5" />
                    : t.id === "fill" ? <PaintBucket className="h-3.5 w-3.5" />
                      : <Hand className="h-3.5 w-3.5" />}
                {t.label}
              </button>
            ))}
          </div>

          {(tool === "brush" || tool === "pen") && (
            <label className="flex flex-1 items-center gap-2 text-[11px] text-stone-500 md:flex-none md:text-[10px]" title="How thick the line is">
              Size
              <Pull
                label="Brush size"
                min={Math.round(WIDTHS.min * 1000)} max={Math.round(WIDTHS.max * 1000)} step={1}
                value={Math.round(width * 1000)}
                onChange={(n) => setWidth(n / 1000)}
                className="min-w-0 flex-1 md:w-24 md:flex-none"
                testId="ag-glyph-size"
              />
              <svg width={14} height={14} className="shrink-0"><circle cx={7} cy={7} r={Math.max(1, (width * size) / 2)} fill="#fbbf24" /></svg>
            </label>
          )}

          {tool === "brush" && (
            <label className="flex flex-1 items-center gap-2 text-[11px] text-stone-500 md:flex-none md:text-[10px]" title="How much of the shake is taken out of a freehand line. Turn it down to be believed exactly.">
              Smooth
              <Pull
                label="How much shake is taken out"
                min={0} max={100} step={5}
                value={Math.round(smoothing * 100)}
                onChange={(n) => setSmoothing(n / 100)}
                className="min-w-0 flex-1 md:w-24 md:flex-none"
                testId="ag-glyph-smooth"
              />
            </label>
          )}

          {tool === "pen" && pen?.length ? (
            <button
              type="button"
              onClick={() => setCorner((v) => !v)}
              aria-pressed={corner}
              title="Break the curve: the next line leaves this point straight instead of carrying the curve on. Holding alt does the same."
              className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] md:text-[10px] ${
                corner ? "border-amber-500 bg-amber-500/15 text-amber-300" : "border-stone-700 bg-stone-800 text-stone-300"
              }`}
              data-testid="ag-glyph-pen-corner"
            >
              <CornerUpRight className="h-3 w-3" /> Corner
            </button>
          ) : null}

          <label className="flex flex-1 items-center gap-2 text-[11px] text-stone-500 md:flex-none md:text-[10px]" title="Zoom into the pad to draw the fiddly parts. Use Move to slide it about.">
            <ZoomIn className="h-3 w-3" />
            <Pull
              label="Zoom into the pad"
              min={PAD_ZOOM.min * 10} max={PAD_ZOOM.max * 10} step={1}
              value={Math.round(zoom * 10)}
              onChange={(n) => {
                const z = n / 10;
                setZoom(z);
                if (z <= 1) setEye({ x: 0.5, y: 0.5 });
              }}
              className="min-w-0 flex-1 md:w-24 md:flex-none"
              testId="ag-glyph-pad-zoom"
            />
            {zoom > 1 ? `${zoom.toFixed(1)}x` : "fit"}
          </label>

          {pen && pen.length >= 2 && (
            <button
              type="button"
              onClick={endPen}
              className="inline-flex items-center gap-1 rounded border border-amber-700 bg-stone-800 px-2 py-1 text-[11px] text-amber-300 md:text-[10px]"
              title="Finish this path and leave it open"
              data-testid="ag-glyph-pen-finish"
            >
              <Check className="h-3 w-3" /> Finish
            </button>
          )}
        </div>
      )}

      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] text-stone-500" data-testid="ag-glyph-hint">
          {tool === "pen" && pen?.length
            ? "Drag a point to bend the line into it. Shift drags the point itself, alt breaks the curve. First point closes it, or Finish."
            : zoom > 1
              ? "Scroll to zoom. Two fingers, the middle button or a held space move you about."
              : trace ? "Tracing a picture" : "Scroll to zoom in."}
        </span>
        {!readOnly && (
          <span className="flex items-center gap-1">
            <button
              type="button" onClick={undo} disabled={!canUndo}
              className="rounded border border-stone-700 bg-stone-800 px-1.5 py-0.5 text-[10px] text-stone-300 hover:border-amber-600 disabled:opacity-40"
              title="Take back the last stroke"
              data-testid="ag-glyph-undo"
            >
              <Undo2 className="h-3 w-3" />
            </button>
            <button
              type="button" onClick={redo} disabled={!canRedo}
              className="rounded border border-stone-700 bg-stone-800 px-1.5 py-0.5 text-[10px] text-stone-300 hover:border-amber-600 disabled:opacity-40"
              title="Put back what undo took"
              data-testid="ag-glyph-redo"
            >
              <Redo2 className="h-3 w-3" />
            </button>
            <button
              type="button" onClick={clear} disabled={!strokes.length && !pen?.length}
              className="rounded border border-stone-700 bg-stone-800 px-1.5 py-0.5 text-[10px] text-stone-300 hover:border-red-600 disabled:opacity-40"
              title="Start this symbol again"
              data-testid="ag-glyph-clear"
            >
              <Trash2 className="h-3 w-3" />
            </button>
          </span>
        )}
      </div>

      <svg
        ref={box}
        viewBox={`${view.x * w} ${view.y * h} ${view.w * w} ${view.h * h}`}
        // Width from whatever it is sitting in, not a fixed number of
        // pixels: a 260 pixel pad on a phone pushes everything beside it
        // off the side of the screen, which is where the controls were.
        // The pointer maths reads the real box, so any size works.
        style={{ width: "100%", height: "auto", touchAction: "none" }}
        className={`block w-full rounded border border-stone-700 bg-stone-950 ${
          readOnly ? "" : tool === "pan" ? "cursor-grab" : "cursor-crosshair"
        }`}
        // No draggable attribute here: the SVG typings have no such
        // property, and refusing the drag outright does the same job.
        onDragStart={(e) => { e.preventDefault(); e.stopPropagation(); }}
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={finish}
        onPointerCancel={finish}
        data-testid="ag-glyph-canvas"
      >
        {/* The paper: dots to aim at, then the lines that matter. */}
        <g opacity={0.35}>
          {Array.from({ length: DOTS }, (_, r) =>
            Array.from({ length: DOTS }, (_, c) => (
              <circle key={`${r}-${c}`} cx={((c + 0.5) / DOTS) * w} cy={((r + 0.5) / DOTS) * h} r={0.8} fill="#57534e" />
            )),
          )}
        </g>
        {line(GUIDE.ascender)}
        {line(GUIDE.midline, true)}
        {line(GUIDE.baseline)}
        {line(GUIDE.descender, true)}

        {/* A picture to trace, for an alphabet drawn somewhere else.
            Behind the lines so the lines still read, and never in the
            way of the pointer. */}
        {trace && (
          <image
            href={trace.url}
            {...tracePlacement(trace, w, h)}
            preserveAspectRatio="xMidYMid meet"
            opacity={Math.max(0, Math.min(1, traceOpacity))}
            style={{ pointerEvents: "none" }}
            data-testid="ag-glyph-trace"
          />
        )}

        {glyphPaths(strokes, w, h).map((p, i) => (
          <path
            key={i}
            d={p.d}
            fill={p.fill ? "#fbbf24" : "none"}
            stroke="#fbbf24" strokeWidth={p.width}
            strokeLinecap="round" strokeLinejoin="round"
          />
        ))}

        {/* The brush stroke under the hand right now: raw points, since
            the smoothing happens when the pen lifts. */}
        {drawing && drawing.length > 1 && (
          <path
            d={`M${drawing.map((p) => `${p.x * w} ${p.y * h}`).join(" L")}`}
            fill="none" stroke="#fde68a" strokeWidth={Math.max(0.5, width * w)}
            strokeLinecap="round" strokeLinejoin="round"
          />
        )}

        {/* The pen's path so far, with its nodes and handles showing. */}
        {pen && pen.length > 0 && (
          <g data-testid="ag-glyph-pen-path">
            {pen.length > 1 && (
              <path
                d={strokePath({ tool: "pen", width, fill: false, closed: false, nodes: pen }, w, h)}
                fill="none" stroke="#fde68a" strokeWidth={Math.max(0.5, width * w)}
                strokeLinecap="round" strokeLinejoin="round"
              />
            )}
            {pen.map((n, i) => (
              <g key={i}>
                {n.out && <line x1={n.x * w} y1={n.y * h} x2={n.out.x * w} y2={n.out.y * h} stroke="#78716c" strokeWidth={1} />}
                {n.in && <line x1={n.x * w} y1={n.y * h} x2={n.in.x * w} y2={n.in.y * h} stroke="#78716c" strokeWidth={1} />}
                {/* Something to actually take hold of. A handle drawn as
                    a bare line has nothing at the end of it to press. */}
                {n.out && <circle cx={n.out.x * w} cy={n.out.y * h} r={3} fill="#a8a29e" data-testid={`ag-glyph-pen-out-${i}`} />}
                {n.in && <circle cx={n.in.x * w} cy={n.in.y * h} r={3} fill="#a8a29e" data-testid={`ag-glyph-pen-in-${i}`} />}
                <circle cx={n.x * w} cy={n.y * h} r={i === 0 ? 4 : 3} fill={i === 0 ? "#fbbf24" : "#fde68a"} data-testid={`ag-glyph-pen-node-${i}`} />
              </g>
            ))}
          </g>
        )}
      </svg>

      {/* Lining the picture up: how far in, and where. Fractions of the
          pad rather than pixels, so it behaves the same on a phone. */}
      {trace && onTrace && !readOnly && (
        <div className="flex w-full flex-col gap-1.5 text-[11px] text-stone-500 md:flex-row md:flex-wrap md:items-center md:gap-x-3 md:gap-y-1 md:text-[10px]" data-testid="ag-glyph-trace-place" {...onlyHere}>
          <button
            type="button"
            onClick={() => setGrab((v) => !v)}
            aria-pressed={grab}
            title={grab
              ? "Back to the sliders. The wheel stops zooming the picture."
              : "Grab the picture and pull it about, and zoom with the wheel towards wherever the pointer is."}
            className={`inline-flex items-center gap-1 rounded border px-2 py-1 text-[11px] md:text-[10px] ${
              grab ? "border-amber-500 bg-amber-500/15 text-amber-300" : "border-stone-700 bg-stone-800 text-stone-300"
            }`}
            data-testid="ag-glyph-trace-grab"
          >
            {grab ? <SlidersHorizontal className="h-3 w-3" /> : <Move className="h-3 w-3" />}
            {grab ? "Sliders" : "Grab it"}
          </button>

          {!grab && (
            <>
              <label className="flex w-full items-center gap-2 md:w-auto md:gap-1" title="Zoom the picture in or out, towards the middle of the pad">
                Zoom
                <Pull
                  label="Zoom the tracing picture"
                  // Doubling per step rather than counting up: a slider
                  // that runs from a tenth to twenty times is unusable
                  // spread evenly, because the first tenth of it covers
                  // everything useful and the rest is a single jump.
                  min={0} max={1000} step={1}
                  value={Math.round(zoomSlider(trace.scale))}
                  onChange={(n) => onTrace(zoomTrace(trace, zoomFromSlider(n)))}
                  className="min-w-0 flex-1 md:w-28 md:flex-none"
                  testId="ag-glyph-trace-zoom"
                />
                <Exact
                  value={trace.scale * 100} suffix="%" width="4rem"
                  onChange={(n) => onTrace(zoomTrace(trace, n / 100))}
                  testId="ag-glyph-trace-zoom-exact"
                />
              </label>
              <label className="flex w-full items-center gap-2 md:w-auto md:gap-1" title="Move it left or right">
                Across
                <Pull
                  label="Move the picture left or right"
                  min={-TRACE_LIMITS.move * 100} max={TRACE_LIMITS.move * 100} step={0.1}
                  value={trace.x * 100}
                  onChange={(n) => onTrace({ ...trace, x: n / 100 })}
                  className="min-w-0 flex-1 md:w-28 md:flex-none"
                  testId="ag-glyph-trace-x"
                />
                <Exact
                  value={trace.x * 100} suffix="%" width="4.5rem"
                  onChange={(n) => onTrace({ ...trace, x: n / 100 })}
                  testId="ag-glyph-trace-x-exact"
                />
              </label>
              <label className="flex w-full items-center gap-2 md:w-auto md:gap-1" title="Move it up or down">
                Down
                <Pull
                  label="Move the picture up or down"
                  min={-TRACE_LIMITS.move * 100} max={TRACE_LIMITS.move * 100} step={0.1}
                  value={trace.y * 100}
                  onChange={(n) => onTrace({ ...trace, y: n / 100 })}
                  className="min-w-0 flex-1 md:w-28 md:flex-none"
                  testId="ag-glyph-trace-y"
                />
                <Exact
                  value={trace.y * 100} suffix="%" width="4.5rem"
                  onChange={(n) => onTrace({ ...trace, y: n / 100 })}
                  testId="ag-glyph-trace-y-exact"
                />
              </label>
            </>
          )}
          {grab && (
            <span className="flex flex-wrap items-center gap-1.5" data-testid="ag-glyph-grab-hint">
              <span className="text-stone-400">
                Drag the pad to move it. Hold shift to crawl. Wheel zooms towards the pointer.
              </span>
              {/* Dragging gets you close; these get you exact, and they
                  are the only way to be exact on a phone. */}
              {([
                { to: "left", dx: -1, dy: 0, sign: "←" },
                { to: "right", dx: 1, dy: 0, sign: "→" },
                { to: "up", dx: 0, dy: -1, sign: "↑" },
                { to: "down", dx: 0, dy: 1, sign: "↓" },
              ] as const).map((n) => (
                <button
                  key={n.to}
                  type="button"
                  onClick={() => onTrace(moveTrace(trace, n.dx * nudge, n.dy * nudge))}
                  className="h-7 w-7 rounded border border-stone-700 bg-stone-800 text-stone-300 hover:border-amber-600"
                  title={`Nudge it ${n.to} by ${(nudge * 100).toFixed(1)}% of the pad`}
                  data-testid={`ag-glyph-nudge-${n.to}`}
                >
                  {n.sign}
                </button>
              ))}
              <button
                type="button"
                onClick={() => setNudge((v) => (v === 0.001 ? 0.01 : v === 0.01 ? 0.05 : 0.001))}
                className="h-7 rounded border border-stone-700 bg-stone-800 px-1.5 text-stone-300 hover:border-amber-600"
                title="How far one nudge goes. Tap to change it."
                data-testid="ag-glyph-nudge-step"
              >
                {(nudge * 100).toFixed(1)}%
              </button>
            </span>
          )}
          <button
            type="button"
            onClick={() => onTrace({ ...trace, ...NO_TRACE })}
            className="rounded border border-stone-700 bg-stone-800 px-1.5 py-0.5 text-stone-400 hover:border-amber-600"
            title="Put the picture back where it started"
            data-testid="ag-glyph-trace-reset"
          >
            Reset
          </button>
        </div>
      )}

      <div className="flex flex-col items-start gap-1.5 md:flex-row md:flex-wrap md:items-center md:gap-2" {...onlyHere}>
        <span className="text-[10px] text-stone-500" data-testid="ag-glyph-strokes">
          {strokes.length === 0
            ? "Draw it. Above the top line and below the bottom are both allowed."
            : `${strokes.length} stroke${strokes.length === 1 ? "" : "s"}`}
        </span>
        {!readOnly && onTrace && (
          <span className="flex w-full shrink-0 flex-wrap items-center gap-1.5 md:ml-auto md:w-auto">
            {trace && onTraceOpacity && (
              <label className="flex items-center gap-1.5 text-[11px] text-stone-500 md:text-[10px]" title="How strongly the picture shows through">
                <Pull
                  label="How strongly the picture shows through"
                  min={5} max={100} step={5}
                  value={Math.round(traceOpacity * 100)}
                  onChange={(n) => onTraceOpacity(n / 100)}
                  className="w-24 md:w-20"
                  testId="ag-glyph-trace-opacity"
                />
                {Math.round(traceOpacity * 100)}%
              </label>
            )}
            <button
              type="button"
              onClick={() => pickTrace.current?.click()}
              className="inline-flex items-center rounded border border-stone-700 bg-stone-800 px-2 py-1 text-[11px] text-stone-300 hover:border-amber-600 md:px-1.5 md:py-0.5 md:text-[10px]"
              title="Put a picture behind this letter to trace"
              data-testid="ag-glyph-trace-pick"
            >
              <ImageIcon className="h-4 w-4 md:h-3 md:w-3" />
              <span className="ml-1 md:hidden">{trace ? "Change" : "Trace a picture"}</span>
            </button>
            {trace && (
              <button
                type="button"
                onClick={() => onTrace(null)}
                className="rounded border border-stone-700 bg-stone-800 px-1.5 py-0.5 text-[10px] text-stone-300 hover:border-red-600"
                title="Take the tracing picture away"
                data-testid="ag-glyph-trace-clear"
              >
                <X className="h-3 w-3" />
              </button>
            )}
            <input
              ref={pickTrace} type="file" accept="image/*" className="hidden"
              onChange={async (e) => {
                const f = e.target.files?.[0];
                e.target.value = "";
                if (!f) return;
                try {
                  const { uploadImage } = await import("../widgets");
                  onTrace({ url: await uploadImage(f), ...NO_TRACE });
                } catch { /* the picker says so itself */ }
              }}
              data-testid="ag-glyph-trace-file"
            />
          </span>
        )}
      </div>
    </div>
    </div>
  );
}

/** One symbol at a readable size, for the key and for a line of writing. */
export function Glyph({ strokes, size = 24, color = "currentColor", title }: {
  strokes: string; size?: number; color?: string; title?: string;
}) {
  const h = Math.round(size * 1.15);
  // One path per stroke: each carries its own thickness and whether it
  // is filled, and neither can be said once for a whole letter.
  const paths = glyphPaths(decodeStrokes(strokes), size, h);
  return (
    <svg width={size} height={h} viewBox={`0 0 ${size} ${h}`} className="inline-block align-baseline" data-testid="ag-glyph">
      {title ? <title>{title}</title> : null}
      {paths.map((p, i) => (
        <path
          key={i} d={p.d}
          fill={p.fill ? color : "none"}
          stroke={color} strokeWidth={p.width}
          strokeLinecap="round" strokeLinejoin="round"
        />
      ))}
    </svg>
  );
}
