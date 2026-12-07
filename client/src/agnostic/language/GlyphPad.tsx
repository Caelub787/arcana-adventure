/**
 * Drawing one symbol.
 *
 * Handwriting paper, because that is what this is: a top line, a dashed
 * line through the middle, the baseline to sit on, and room underneath
 * for a tail. Without them every letter is drawn at a slightly different
 * height and the finished script looks like a ransom note.
 *
 * The letter it stands for sits behind the drawing, faint. Beside it
 * would mean looking away from the pen; behind it means the size can be
 * judged against something while inventing a shape that is nothing like
 * it.
 *
 * Every stroke can be taken back, one at a time. A letter is four or
 * five strokes and the last one is the one that goes wrong.
 */
import React, { useCallback, useRef, useState } from "react";
import { Undo2, Trash2 } from "lucide-react";
import { GUIDE, encodeStrokes, decodeStrokes, glyphPath, type AgStroke } from "@shared/agnostic/glyphs";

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
  size?: number;
  readOnly?: boolean;
}

export function GlyphPad({ token, value, onChange, onDone, size = 260, readOnly = false }: GlyphPadProps) {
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
    <div className="inline-flex flex-col gap-1.5" data-testid="ag-glyph-pad">
      <div className="flex items-baseline justify-between gap-2">
        <span className="text-[11px] uppercase tracking-wide text-stone-400">
          Drawing <span className="font-semibold text-amber-300" data-testid="ag-glyph-pad-token">{token}</span>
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
        width={w} height={h}
        viewBox={`0 0 ${w} ${h}`}
        className={`rounded border border-stone-700 bg-stone-950 ${readOnly ? "" : "cursor-crosshair touch-none"}`}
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

        {/* The letter it stands for, behind the pen rather than beside it,
            so the size can be judged without looking away. */}
        <text
          x={w / 2} y={GUIDE.baseline * h}
          textAnchor="middle"
          fontSize={(GUIDE.baseline - GUIDE.ascender) * h}
          fill="#78716c" opacity={0.18}
          style={{ pointerEvents: "none", userSelect: "none" }}
          data-testid="ag-glyph-ghost"
        >
          {token}
        </text>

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

      <span className="text-[10px] text-stone-500" data-testid="ag-glyph-strokes">
        {strokes.length === 0
          ? "Draw it. Above the top line and below the bottom are both allowed."
          : `${strokes.length} stroke${strokes.length === 1 ? "" : "s"}`}
      </span>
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
