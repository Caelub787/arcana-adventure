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
import React, { useCallback, useRef, useState } from "react";
import { Undo2, Trash2, Image as ImageIcon, X, Brush, PenTool, PaintBucket, Check } from "lucide-react";
import {
  GUIDE, encodeStrokes, decodeStrokes, strokePath, glyphPaths, tracePlacement, NO_TRACE,
  brushStroke, looksClosed, WIDTHS,
  type AgStroke, type AgTrace, type AgPoint, type AgNode, type AgTool,
} from "@shared/agnostic/glyphs";

/** Dots across and down, like the paper. */
const DOTS = 12;

/** How near the first node a click has to be to close a pen path. */
const CLOSE = 0.05;

/** The three tools, in the order somebody reaches for them. */
const TOOLS: { id: AgTool | "fill"; label: string; hint: string }[] = [
  { id: "brush", label: "Brush", hint: "Draw freehand. The line is smoothed as you go." },
  { id: "pen", label: "Pen", hint: "Click to place a point, drag to curve it. Click the first point again to close the shape." },
  { id: "fill", label: "Fill", hint: "Click inside a closed shape to fill it in, or again to empty it." },
];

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

export function GlyphPad({
  token, value, onChange, onDone,
  trace = null, traceOpacity = 0.35, onTrace, onTraceOpacity,
  size = 260, readOnly = false,
}: GlyphPadProps) {
  const pickTrace = useRef<HTMLInputElement | null>(null);
  const [strokes, setStrokes] = useState<AgStroke[]>(() => decodeStrokes(value));
  /** The brush stroke being dragged: raw points until the pen lifts. */
  const [drawing, setDrawing] = useState<AgPoint[] | null>(null);
  const [tool, setTool] = useState<AgTool | "fill">("brush");
  const [width, setWidth] = useState(0.012);
  /**
   * The pen's path so far.
   *
   * Nodes placed one at a time. Dragging after placing one pulls its
   * handles out, the way a pen tool does, so the curve into and out of
   * a node is set as it is put down rather than afterwards.
   */
  const [pen, setPen] = useState<AgNode[] | null>(null);
  const pulling = useRef(false);
  const box = useRef<SVGSVGElement | null>(null);
  const was = useRef(value);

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
    if (encodeStrokes(next) !== encodeStrokes(strokes)) setStrokes(next);
  }

  const put = useCallback((next: AgStroke[], done = false) => {
    setStrokes(next);
    const encoded = encodeStrokes(next);
    onChange(encoded);
    if (done) onDone?.(encoded);
  }, [onChange, onDone]);

  const at = (e: React.PointerEvent): { x: number; y: number } | null => {
    const el = box.current;
    if (!el) return null;
    const r = el.getBoundingClientRect();
    if (!r.width || !r.height) return null;
    return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height };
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
      put(next, true);
      return;
    }
  };

  const down = (e: React.PointerEvent) => {
    if (readOnly) return;
    const p = at(e);
    if (!p) return;
    e.preventDefault();
    try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* not capturable */ }

    if (tool === "fill") { fillAt(p); return; }

    if (tool === "pen") {
      // Clicking back on the first node closes the shape, which is how
      // anything that gets filled in has to end.
      const first = pen?.[0];
      if (pen && pen.length >= 2 && first && Math.hypot(p.x - first.x, p.y - first.y) <= CLOSE) {
        put([...strokes, { tool: "pen", width, fill: false, closed: true, nodes: pen }], true);
        setPen(null);
        return;
      }
      pulling.current = true;
      setPen([...(pen ?? []), { x: p.x, y: p.y }]);
      return;
    }
    setDrawing([p]);
  };

  const move = (e: React.PointerEvent) => {
    // Dragging just after placing a pen node pulls its handles out, the
    // way a pen tool does: one side towards the drag, the other mirrored.
    if (tool === "pen" && pulling.current && pen?.length) {
      const p = at(e);
      if (!p) return;
      if (e.buttons === 0) { pulling.current = false; return; }
      const nodes = pen.slice();
      const last = { ...nodes[nodes.length - 1] };
      last.out = { x: p.x, y: p.y };
      last.in = { x: last.x - (p.x - last.x), y: last.y - (p.y - last.y) };
      nodes[nodes.length - 1] = last;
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
    if (Math.hypot(p.x - last.x, p.y - last.y) < 0.004) return;
    setDrawing([...drawing, p]);
  };

  const finish = (e: React.PointerEvent) => {
    try { (e.currentTarget as Element).releasePointerCapture(e.pointerId); } catch { /* already gone */ }
    if (tool === "pen") { pulling.current = false; return; }
    if (!drawing) return;
    const done = drawing;
    setDrawing(null);
    // Thinned and curved on the way in, so what is stored is what is
    // shown and a wobble does not become a control point.
    const made = brushStroke(done, width);
    if (made) put([...strokes, made], true);
  };

  /** Finish an open pen path, leaving it as an outline. */
  const endPen = () => {
    if (!pen || pen.length < 2) { setPen(null); return; }
    put([...strokes, { tool: "pen", width, fill: false, closed: false, nodes: pen }], true);
    setPen(null);
  };

  const undo = () => {
    // The pen's unfinished path first: taking back a node is what undo
    // means while one is being drawn.
    if (pen?.length) { setPen(pen.length > 1 ? pen.slice(0, -1) : null); return; }
    put(strokes.slice(0, -1), true);
  };
  const clear = () => { setPen(null); put([], true); };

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
        <div className="flex flex-wrap items-center gap-2" data-testid="ag-glyph-tools">
          <div className="flex overflow-hidden rounded border border-stone-700">
            {TOOLS.map((t) => (
              <button
                key={t.id}
                type="button"
                onClick={() => { if (t.id !== "pen") setPen(null); setTool(t.id); }}
                title={t.hint}
                aria-pressed={tool === t.id}
                data-testid={`ag-glyph-tool-${t.id}`}
                className={`flex items-center gap-1 px-2 py-1 text-[11px] md:text-[10px] ${
                  tool === t.id ? "bg-amber-500/15 text-amber-300" : "bg-stone-900 text-stone-400 hover:text-stone-200"
                }`}
              >
                {t.id === "brush" ? <Brush className="h-3.5 w-3.5" /> : t.id === "pen" ? <PenTool className="h-3.5 w-3.5" /> : <PaintBucket className="h-3.5 w-3.5" />}
                {t.label}
              </button>
            ))}
          </div>

          {tool !== "fill" && (
            <label className="flex flex-1 items-center gap-2 text-[11px] text-stone-500 md:flex-none md:text-[10px]" title="How thick the line is">
              Size
              <input
                type="range"
                min={Math.round(WIDTHS.min * 1000)} max={Math.round(WIDTHS.max * 1000)} step={1}
                value={Math.round(width * 1000)}
                onChange={(e) => setWidth(Number(e.target.value) / 1000)}
                className="h-4 min-w-0 flex-1 accent-amber-600 md:h-1 md:w-20 md:flex-none"
                data-testid="ag-glyph-size"
              />
              <svg width={14} height={14} className="shrink-0"><circle cx={7} cy={7} r={Math.max(1, (width * size) / 2)} fill="#fbbf24" /></svg>
            </label>
          )}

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
        <span className="text-[11px] text-stone-500">
          {tool === "pen" && pen?.length
            ? "Click the first point to close it, or Finish to leave it open."
            : trace ? "Tracing a picture" : ""}
        </span>
        {!readOnly && (
          <span className="flex items-center gap-1">
            <button
              type="button" onClick={undo} disabled={!strokes.length && !pen?.length}
              className="rounded border border-stone-700 bg-stone-800 px-1.5 py-0.5 text-[10px] text-stone-300 hover:border-amber-600 disabled:opacity-40"
              title="Take back the last stroke"
              data-testid="ag-glyph-undo"
            >
              <Undo2 className="h-3 w-3" />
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
        viewBox={`0 0 ${w} ${h}`}
        // Width from whatever it is sitting in, not a fixed number of
        // pixels: a 260 pixel pad on a phone pushes everything beside it
        // off the side of the screen, which is where the controls were.
        // The pointer maths reads the real box, so any size works.
        style={{ width: "100%", height: "auto", touchAction: "none" }}
        className={`block w-full rounded border border-stone-700 bg-stone-950 ${readOnly ? "" : "cursor-crosshair"}`}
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
                <circle cx={n.x * w} cy={n.y * h} r={i === 0 ? 4 : 3} fill={i === 0 ? "#fbbf24" : "#fde68a"} />
              </g>
            ))}
          </g>
        )}
      </svg>

      {/* Lining the picture up: how far in, and where. Fractions of the
          pad rather than pixels, so it behaves the same on a phone. */}
      {trace && onTrace && !readOnly && (
        <div className="flex w-full flex-col gap-1.5 text-[11px] text-stone-500 md:flex-row md:flex-wrap md:items-center md:gap-x-3 md:gap-y-1 md:text-[10px]" data-testid="ag-glyph-trace-place">
          <label className="flex w-full items-center gap-2 md:w-auto md:gap-1" title="Zoom the picture in or out">
            Zoom
            <input
              type="range" min={20} max={400} step={5}
              value={Math.round(trace.scale * 100)}
              onChange={(e) => onTrace({ ...trace, scale: Number(e.target.value) / 100 })}
              className="h-4 min-w-0 flex-1 accent-amber-600 md:h-1 md:w-24 md:flex-none"
              data-testid="ag-glyph-trace-zoom"
            />
            {Math.round(trace.scale * 100)}%
          </label>
          <label className="flex w-full items-center gap-2 md:w-auto md:gap-1" title="Move it left or right">
            Across
            <input
              type="range" min={-100} max={100} step={1}
              value={Math.round(trace.x * 100)}
              onChange={(e) => onTrace({ ...trace, x: Number(e.target.value) / 100 })}
              className="h-4 min-w-0 flex-1 accent-amber-600 md:h-1 md:w-24 md:flex-none"
              data-testid="ag-glyph-trace-x"
            />
          </label>
          <label className="flex w-full items-center gap-2 md:w-auto md:gap-1" title="Move it up or down">
            Down
            <input
              type="range" min={-100} max={100} step={1}
              value={Math.round(trace.y * 100)}
              onChange={(e) => onTrace({ ...trace, y: Number(e.target.value) / 100 })}
              className="h-4 min-w-0 flex-1 accent-amber-600 md:h-1 md:w-24 md:flex-none"
              data-testid="ag-glyph-trace-y"
            />
          </label>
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

      <div className="flex flex-col items-start gap-1.5 md:flex-row md:flex-wrap md:items-center md:gap-2">
        <span className="text-[10px] text-stone-500" data-testid="ag-glyph-strokes">
          {strokes.length === 0
            ? "Draw it. Above the top line and below the bottom are both allowed."
            : `${strokes.length} stroke${strokes.length === 1 ? "" : "s"}`}
        </span>
        {!readOnly && onTrace && (
          <span className="flex w-full shrink-0 flex-wrap items-center gap-1.5 md:ml-auto md:w-auto">
            {trace && onTraceOpacity && (
              <label className="flex items-center gap-1.5 text-[11px] text-stone-500 md:text-[10px]" title="How strongly the picture shows through">
                <input
                  type="range" min={5} max={100} step={5}
                  value={Math.round(traceOpacity * 100)}
                  onChange={(e) => onTraceOpacity(Number(e.target.value) / 100)}
                  className="h-4 w-24 accent-amber-600 md:h-1 md:w-20"
                  data-testid="ag-glyph-trace-opacity"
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
