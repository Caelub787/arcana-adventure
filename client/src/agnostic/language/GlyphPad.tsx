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
import { Undo2, Trash2, Image as ImageIcon, X } from "lucide-react";
import {
  GUIDE, encodeStrokes, decodeStrokes, glyphPath, tracePlacement, NO_TRACE,
  type AgStroke, type AgTrace,
} from "@shared/agnostic/glyphs";

/** Dots across and down, like the paper. */
const DOTS = 12;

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
  const [drawing, setDrawing] = useState<AgStroke | null>(null);
  const box = useRef<SVGSVGElement | null>(null);
  const was = useRef(value);

  // The sheet changed underneath us (another symbol picked, or somebody
  // else drawing): take what it says rather than keeping stale strokes.
  if (value !== was.current) {
    was.current = value;
    const next = decodeStrokes(value);
    if (encodeStrokes(next) !== encodeStrokes(strokes)) setStrokes(next);
  }

  const put = useCallback((next: AgStroke[], done = false) => {
    setStrokes(next);
    const encoded = encodeStrokes(next);
    was.current = encoded;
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

  const down = (e: React.PointerEvent) => {
    if (readOnly) return;
    const p = at(e);
    if (!p) return;
    e.preventDefault();
    try { (e.currentTarget as Element).setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    setDrawing([p]);
  };

  const move = (e: React.PointerEvent) => {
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
    if (!drawing) return;
    try { (e.currentTarget as Element).releasePointerCapture(e.pointerId); } catch { /* already gone */ }
    const done = drawing;
    setDrawing(null);
    if (done.length < 2) return; // a tap, not a stroke
    put([...strokes, done], true);
  };

  const undo = () => put(strokes.slice(0, -1), true);
  const clear = () => put([], true);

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
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] text-stone-500">
          {trace ? "Tracing a picture" : ""}
        </span>
        {!readOnly && (
          <span className="flex items-center gap-1">
            <button
              type="button" onClick={undo} disabled={!strokes.length}
              className="rounded border border-stone-700 bg-stone-800 px-1.5 py-0.5 text-[10px] text-stone-300 hover:border-amber-600 disabled:opacity-40"
              title="Take back the last stroke"
              data-testid="ag-glyph-undo"
            >
              <Undo2 className="h-3 w-3" />
            </button>
            <button
              type="button" onClick={clear} disabled={!strokes.length}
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

        <path
          d={glyphPath(strokes, w, h)}
          fill="none" stroke="#fbbf24" strokeWidth={2.5}
          strokeLinecap="round" strokeLinejoin="round"
        />
        {drawing && (
          <path
            d={glyphPath([drawing], w, h)}
            fill="none" stroke="#fde68a" strokeWidth={2.5}
            strokeLinecap="round" strokeLinejoin="round"
          />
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
  const d = glyphPath(decodeStrokes(strokes), size, h);
  return (
    <svg width={size} height={h} viewBox={`0 0 ${size} ${h}`} className="inline-block align-baseline" data-testid="ag-glyph">
      {title ? <title>{title}</title> : null}
      <path d={d} fill="none" stroke={color} strokeWidth={Math.max(1.2, size / 14)} strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}
