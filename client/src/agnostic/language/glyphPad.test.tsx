// @vitest-environment jsdom
/**
 * Drawing a symbol, and taking the last stroke back.
 *
 * The undo is the whole reason strokes are stored rather than a picture.
 * A letter is four or five strokes and the last one is the one that goes
 * wrong, so redrawing the lot because of a wobbly tail is the difference
 * between inventing an alphabet and giving up halfway through.
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { GlyphPad, Glyph } from "./GlyphPad";
import { encodeStrokes, decodeStrokes, GUIDE } from "@shared/agnostic/glyphs";

afterEach(cleanup);

/** jsdom gives every element a zero box, so the pad cannot place a point. */
function pad(value = "", onChange = vi.fn(), onDone = vi.fn()) {
  render(<GlyphPad token="TH" value={value} onChange={onChange} onDone={onDone} size={100} />);
  const svg = screen.getByTestId("ag-glyph-canvas");
  (svg as any).setPointerCapture = vi.fn();
  (svg as any).releasePointerCapture = vi.fn();
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 115, right: 100, bottom: 115, x: 0, y: 0, toJSON: () => ({}) });
  return { svg, onChange, onDone };
}

const draw = (svg: Element, pts: [number, number][]) => {
  fireEvent.pointerDown(svg, { clientX: pts[0][0], clientY: pts[0][1], pointerId: 1, buttons: 1 });
  for (const [x, y] of pts.slice(1)) fireEvent.pointerMove(svg, { clientX: x, clientY: y, pointerId: 1, buttons: 1 });
  fireEvent.pointerUp(svg, { clientX: pts[pts.length - 1][0], clientY: pts[pts.length - 1][1], pointerId: 1 });
};

describe("the paper", () => {
  it("shows the letter being drawn", () => {
    pad();
    expect(screen.getByTestId("ag-glyph-pad-token").textContent).toBe("TH");
  });

  it("puts it behind the pen rather than beside it", () => {
    pad();
    const ghost = screen.getByTestId("ag-glyph-ghost");
    expect(ghost.textContent).toBe("TH");
    // Faint, or it is a letter to trace rather than something to judge against.
    expect(Number(ghost.getAttribute("opacity"))).toBeLessThan(0.3);
  });

  it("has dots to aim at", () => {
    pad();
    expect(screen.getByTestId("ag-glyph-canvas").querySelectorAll("circle").length).toBeGreaterThan(50);
  });

  it("and the four lines, with the middle one dashed", () => {
    pad();
    const lines = Array.from(screen.getByTestId("ag-glyph-canvas").querySelectorAll("line"));
    expect(lines).toHaveLength(4);
    expect(lines.filter((l) => l.getAttribute("stroke-dasharray")).length).toBe(2);
  });
});

describe("drawing", () => {
  it("records a stroke when the pen lifts", () => {
    const { svg, onDone } = pad();
    draw(svg, [[10, 20], [50, 60], [80, 90]]);
    expect(onDone).toHaveBeenCalled();
    expect(decodeStrokes(onDone.mock.calls[0][0])).toHaveLength(1);
  });

  it("ignores a tap, which is not a stroke", () => {
    const { svg, onDone } = pad();
    fireEvent.pointerDown(svg, { clientX: 10, clientY: 10, pointerId: 1, buttons: 1 });
    fireEvent.pointerUp(svg, { clientX: 10, clientY: 10, pointerId: 1 });
    expect(onDone).not.toHaveBeenCalled();
  });

  it("stops when the button is let go somewhere it cannot hear", () => {
    // The same trap as the resize handle: a release that never arrives
    // leaves the pen drawing for ever.
    const { svg, onDone } = pad();
    fireEvent.pointerDown(svg, { clientX: 10, clientY: 10, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(svg, { clientX: 40, clientY: 40, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(svg, { clientX: 60, clientY: 60, pointerId: 1, buttons: 0 });
    expect(onDone).toHaveBeenCalled();
  });

  it("keeps strokes already there", () => {
    const first = encodeStrokes([[{ x: 0, y: 0 }, { x: 1, y: 1 }]]);
    const { svg, onDone } = pad(first);
    draw(svg, [[10, 20], [50, 60]]);
    expect(decodeStrokes(onDone.mock.calls[0][0])).toHaveLength(2);
  });
});

describe("taking it back", () => {
  it("drops the last stroke and leaves the rest", () => {
    const two = encodeStrokes([
      [{ x: 0, y: 0 }, { x: 1, y: 1 }],
      [{ x: 1, y: 0 }, { x: 0, y: 1 }],
    ]);
    const onDone = vi.fn();
    render(<GlyphPad token="A" value={two} onChange={vi.fn()} onDone={onDone} />);
    fireEvent.click(screen.getByTestId("ag-glyph-undo"));
    expect(decodeStrokes(onDone.mock.calls[0][0])).toHaveLength(1);
  });

  it("is offered only when there is something to take back", () => {
    pad();
    expect((screen.getByTestId("ag-glyph-undo") as HTMLButtonElement).disabled).toBe(true);
  });

  it("and clearing starts the symbol again", () => {
    const one = encodeStrokes([[{ x: 0, y: 0 }, { x: 1, y: 1 }]]);
    const onDone = vi.fn();
    render(<GlyphPad token="A" value={one} onChange={vi.fn()} onDone={onDone} />);
    fireEvent.click(screen.getByTestId("ag-glyph-clear"));
    expect(onDone).toHaveBeenCalledWith("");
  });

  it("says how many strokes are down, since that is what undo removes", () => {
    const two = encodeStrokes([
      [{ x: 0, y: 0 }, { x: 1, y: 1 }],
      [{ x: 1, y: 0 }, { x: 0, y: 1 }],
    ]);
    render(<GlyphPad token="A" value={two} onChange={vi.fn()} />);
    expect(screen.getByTestId("ag-glyph-strokes").textContent).toBe("2 strokes");
  });
});

describe("the same symbol small, in the key and in a line of text", () => {
  it("draws at whatever size it is given", () => {
    render(<Glyph strokes={encodeStrokes([[{ x: 0, y: 0 }, { x: 1, y: 1 }]])} size={20} />);
    const svg = screen.getByTestId("ag-glyph");
    expect(svg.getAttribute("width")).toBe("20");
  });

  it("shows nothing for a letter nobody has drawn", () => {
    render(<Glyph strokes="" size={20} />);
    expect(screen.getByTestId("ag-glyph").querySelector("path")!.getAttribute("d")).toBe("");
  });
});
