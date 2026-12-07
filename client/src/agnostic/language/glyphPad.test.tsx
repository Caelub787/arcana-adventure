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

  it("puts it beside the pen rather than behind it", () => {
    // Behind means it is in the way of the thing being drawn, and a
    // shape that is nothing like an A does not want an A under it.
    pad();
    expect(screen.queryByTestId("ag-glyph-ghost")).toBeNull();
    const label = screen.getByTestId("ag-glyph-pad-label");
    expect(label.textContent).toContain("TH");
  });

  it("above on a narrow screen and to the left on a wide one", () => {
    pad();
    expect(screen.getByTestId("ag-glyph-pad").className).toMatch(/flex-col.*md:flex-row/);
    expect(screen.getByTestId("ag-glyph-pad-label").className).toMatch(/md:flex-col/);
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

/**
 * Tracing an alphabet drawn somewhere else.
 *
 * Somebody who has already made their letters on paper or in another
 * program wants to copy them in rather than invent them twice.
 */
describe("a picture to trace", () => {
  const withTrace = (url: string, opacity = 0.35, onTrace = vi.fn(), onTraceOpacity = vi.fn(), place = {}) => {
    const trace = url ? { url, scale: 1, x: 0, y: 0, ...place } : null;
    render(
      <GlyphPad
        token="TH" value="" onChange={vi.fn()}
        trace={trace} traceOpacity={opacity}
        onTrace={onTrace} onTraceOpacity={onTraceOpacity}
      />,
    );
    return { onTrace, onTraceOpacity };
  };

  it("shows behind the pen when there is one", () => {
    withTrace("https://example.test/a.png");
    const img = screen.getByTestId("ag-glyph-trace");
    expect(img.getAttribute("href")).toBe("https://example.test/a.png");
  });

  it("is nowhere to be seen when there is not", () => {
    withTrace("");
    expect(screen.queryByTestId("ag-glyph-trace")).toBeNull();
  });

  it("shows as strongly as asked", () => {
    withTrace("a.png", 0.6);
    expect(Number(screen.getByTestId("ag-glyph-trace").getAttribute("opacity"))).toBeCloseTo(0.6, 2);
  });

  it("and can be turned down to almost nothing without disappearing", () => {
    withTrace("a.png", 0.05);
    expect(Number(screen.getByTestId("ag-glyph-trace").getAttribute("opacity"))).toBeCloseTo(0.05, 2);
  });

  it("never swallows the pointer, or there is nothing to draw on", () => {
    withTrace("a.png");
    expect((screen.getByTestId("ag-glyph-trace") as any).style.pointerEvents).toBe("none");
  });

  it("can be adjusted while drawing", () => {
    const { onTraceOpacity } = withTrace("a.png");
    fireEvent.change(screen.getByTestId("ag-glyph-trace-opacity"), { target: { value: "70" } });
    expect(onTraceOpacity).toHaveBeenCalledWith(0.7);
  });

  it("and taken away again", () => {
    const { onTrace } = withTrace("a.png");
    fireEvent.click(screen.getByTestId("ag-glyph-trace-clear"));
    expect(onTrace).toHaveBeenCalledWith(null);
  });

  it("with nothing to take away when there is none", () => {
    withTrace("");
    expect(screen.queryByTestId("ag-glyph-trace-clear")).toBeNull();
    expect(screen.getByTestId("ag-glyph-trace-pick")).toBeTruthy();
  });

  it("and no way to change any of it on a sheet you cannot edit", () => {
    render(<GlyphPad token="A" value="" onChange={vi.fn()} trace={{ url: "a.png", scale: 1, x: 0, y: 0 }} onTrace={vi.fn()} readOnly />);
    expect(screen.queryByTestId("ag-glyph-trace-pick")).toBeNull();
    expect(screen.getByTestId("ag-glyph-trace")).toBeTruthy();
  });
});

/**
 * Lining the tracing picture up.
 *
 * A sheet of letters photographed off paper has each one somewhere
 * different in the frame, so the zoom and the position are per symbol:
 * one setting for the lot would mean cropping the picture before every
 * single letter.
 */
describe("moving the tracing picture about", () => {
  const placed = (place: any, onTrace = vi.fn()) => {
    render(
      <GlyphPad
        token="TH" value="" onChange={vi.fn()}
        trace={{ url: "a.png", scale: 1, x: 0, y: 0, ...place }}
        onTrace={onTrace} onTraceOpacity={vi.fn()}
      />,
    );
    return onTrace;
  };

  it("can be zoomed in", () => {
    const onTrace = placed({});
    fireEvent.change(screen.getByTestId("ag-glyph-trace-zoom"), { target: { value: "250" } });
    expect(onTrace.mock.calls[0][0].scale).toBeCloseTo(2.5, 2);
  });

  it("and back out past its own size", () => {
    const onTrace = placed({});
    fireEvent.change(screen.getByTestId("ag-glyph-trace-zoom"), { target: { value: "40" } });
    expect(onTrace.mock.calls[0][0].scale).toBeCloseTo(0.4, 2);
  });

  it("can be moved across and down", () => {
    const onTrace = placed({});
    fireEvent.change(screen.getByTestId("ag-glyph-trace-x"), { target: { value: "-35" } });
    expect(onTrace.mock.calls[0][0].x).toBeCloseTo(-0.35, 2);
    fireEvent.change(screen.getByTestId("ag-glyph-trace-y"), { target: { value: "20" } });
    expect(onTrace.mock.calls[1][0].y).toBeCloseTo(0.2, 2);
  });

  it("keeps the picture while being moved", () => {
    const onTrace = placed({});
    fireEvent.change(screen.getByTestId("ag-glyph-trace-zoom"), { target: { value: "150" } });
    expect(onTrace.mock.calls[0][0].url).toBe("a.png");
  });

  it("shows where it was put", () => {
    placed({ scale: 2, x: 0.25, y: -0.1 });
    const img = screen.getByTestId("ag-glyph-trace");
    // Twice the pad, half the extra hanging off each side, then shifted.
    expect(Number(img.getAttribute("width"))).toBeCloseTo(260 * 2, 0);
    expect(Number(img.getAttribute("x"))).toBeCloseTo(-260 / 2 + 0.25 * 260, 0);
  });

  it("can be put back where it started", () => {
    const onTrace = placed({ scale: 3, x: 0.4, y: -0.4 });
    fireEvent.click(screen.getByTestId("ag-glyph-trace-reset"));
    expect(onTrace.mock.calls[0][0]).toMatchObject({ url: "a.png", scale: 1, x: 0, y: 0 });
  });

  it("and there is nothing to move when there is no picture", () => {
    render(<GlyphPad token="A" value="" onChange={vi.fn()} onTrace={vi.fn()} />);
    expect(screen.queryByTestId("ag-glyph-trace-place")).toBeNull();
  });

  it("nor on a sheet you cannot edit", () => {
    render(<GlyphPad token="A" value="" onChange={vi.fn()} trace={{ url: "a.png", scale: 2, x: 0, y: 0 }} onTrace={vi.fn()} readOnly />);
    expect(screen.queryByTestId("ag-glyph-trace-place")).toBeNull();
    expect(screen.getByTestId("ag-glyph-trace")).toBeTruthy();
  });
});

/**
 * Drawing on a phone.
 *
 * Everything in this app has to work on a phone, and this did not.
 * Three separate reasons, each enough on its own: the pad was a fixed
 * 260 pixels wide so it shoved the controls beside it off the edge of
 * the screen, the sliders were a four pixel rail nobody can hit with a
 * thumb, and the picture button was an icon with no label squeezed
 * against the right edge.
 */
describe("on a phone", () => {
  it("the pad is as wide as whatever it is in, not a fixed number of pixels", () => {
    pad();
    const svg = screen.getByTestId("ag-glyph-canvas");
    expect(svg.getAttribute("width")).toBeNull();
    expect((svg as any).style.width).toBe("100%");
    expect(svg.getAttribute("viewBox")).toBeTruthy();
  });

  it("so nothing beside it gets pushed off the screen", () => {
    pad();
    expect(screen.getByTestId("ag-glyph-pad").className).toContain("w-full");
  });

  it("and the touch goes to the pen rather than to scrolling the page", () => {
    // Without this a finger drags the sheet about and never draws.
    pad();
    expect((screen.getByTestId("ag-glyph-canvas") as any).style.touchAction).toBe("none");
  });

  it("which still holds on a sheet you cannot edit, so the page does not jump", () => {
    render(<GlyphPad token="A" value="" onChange={vi.fn()} readOnly />);
    expect((screen.getByTestId("ag-glyph-canvas") as any).style.touchAction).toBe("none");
  });

  it("the sliders are thick enough to hit with a thumb", () => {
    render(
      <GlyphPad
        token="A" value="" onChange={vi.fn()}
        trace={{ url: "a.png", scale: 1, x: 0, y: 0 }}
        onTrace={vi.fn()} onTraceOpacity={vi.fn()}
      />,
    );
    for (const id of ["ag-glyph-trace-zoom", "ag-glyph-trace-x", "ag-glyph-trace-y", "ag-glyph-trace-opacity"]) {
      // Thick on a phone, thin again where there is a mouse.
      expect(screen.getByTestId(id).className).toMatch(/h-4/);
      expect(screen.getByTestId(id).className).toMatch(/md:h-1/);
    }
  });

  it("and the picture button says what it does rather than being a bare icon", () => {
    render(<GlyphPad token="A" value="" onChange={vi.fn()} onTrace={vi.fn()} />);
    expect(screen.getByTestId("ag-glyph-trace-pick").textContent).toContain("Trace a picture");
  });
});
