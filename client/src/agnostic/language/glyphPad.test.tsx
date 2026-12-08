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
import { encodeStrokes, PLAIN, decodeStrokes, GUIDE } from "@shared/agnostic/glyphs";

afterEach(cleanup);

/** A stroke of the shape the pad stores: a tool, a width, and nodes. */
const aStroke = (...pts: [number, number][]) => ({
  ...PLAIN, nodes: pts.map(([x, y]) => ({ x, y })),
});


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
    const first = encodeStrokes([aStroke([0, 0], [1, 1])]);
    const { svg, onDone } = pad(first);
    draw(svg, [[10, 20], [50, 60]]);
    expect(decodeStrokes(onDone.mock.calls[0][0])).toHaveLength(2);
  });
});

describe("taking it back", () => {
  it("drops the last stroke and leaves the rest", () => {
    const two = encodeStrokes([aStroke([0, 0], [1, 1]), aStroke([1, 0], [0, 1])]);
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
    const one = encodeStrokes([aStroke([0, 0], [1, 1])]);
    const onDone = vi.fn();
    render(<GlyphPad token="A" value={one} onChange={vi.fn()} onDone={onDone} />);
    fireEvent.click(screen.getByTestId("ag-glyph-clear"));
    expect(onDone).toHaveBeenCalledWith("");
  });

  it("says how many strokes are down, since that is what undo removes", () => {
    const two = encodeStrokes([aStroke([0, 0], [1, 1]), aStroke([1, 0], [0, 1])]);
    render(<GlyphPad token="A" value={two} onChange={vi.fn()} />);
    expect(screen.getByTestId("ag-glyph-strokes").textContent).toBe("2 strokes");
  });
});

describe("the same symbol small, in the key and in a line of text", () => {
  it("draws at whatever size it is given", () => {
    render(<Glyph strokes={encodeStrokes([aStroke([0, 0], [1, 1])])} size={20} />);
    const svg = screen.getByTestId("ag-glyph");
    expect(svg.getAttribute("width")).toBe("20");
  });

  it("shows nothing for a letter nobody has drawn", () => {
    // One path per stroke now, so nothing drawn is no paths at all
    // rather than one empty one.
    render(<Glyph strokes="" size={20} />);
    expect(screen.getByTestId("ag-glyph").querySelectorAll("path")).toHaveLength(0);
  });

  it("gives each stroke its own thickness", () => {
    const thin = { ...PLAIN, width: 0.006, nodes: [{ x: 0, y: 0 }, { x: 1, y: 1 }] };
    const fat = { ...PLAIN, width: 0.05, nodes: [{ x: 1, y: 0 }, { x: 0, y: 1 }] };
    render(<Glyph strokes={encodeStrokes([thin, fat])} size={100} />);
    const widths = Array.from(screen.getByTestId("ag-glyph").querySelectorAll("path"))
      .map((p) => Number(p.getAttribute("stroke-width")));
    expect(widths[1]).toBeGreaterThan(widths[0] * 4);
  });

  it("and fills the ones that are filled", () => {
    const solid = { ...PLAIN, fill: true, closed: true, nodes: [{ x: 0.2, y: 0.2 }, { x: 0.8, y: 0.2 }, { x: 0.5, y: 0.8 }] };
    render(<Glyph strokes={encodeStrokes([solid])} size={40} color="#abcdef" />);
    expect(screen.getByTestId("ag-glyph").querySelector("path")!.getAttribute("fill")).toBe("#abcdef");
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

  it("can be zoomed in, and the exact number typed when the slider cannot land on it", () => {
    const onTrace = placed({});
    fireEvent.change(screen.getByTestId("ag-glyph-trace-zoom-exact"), { target: { value: "250" } });
    expect(onTrace.mock.calls[0][0].scale).toBeCloseTo(2.5, 2);
  });

  it("and back out past its own size", () => {
    const onTrace = placed({});
    fireEvent.change(screen.getByTestId("ag-glyph-trace-zoom-exact"), { target: { value: "40" } });
    expect(onTrace.mock.calls[0][0].scale).toBeCloseTo(0.4, 2);
  });

  it("with the slider doubling per step rather than counting up", () => {
    // Spread evenly, a slider from a tenth to twenty times gives the
    // useful part of the range a fifth of its length and the rest to a
    // single jump, which is why it could not be landed on.
    const onTrace = placed({ scale: 1 });
    const slider = screen.getByTestId("ag-glyph-trace-zoom");
    fireEvent.change(slider, { target: { value: "500" } });
    const half = onTrace.mock.calls[0][0].scale;
    fireEvent.change(slider, { target: { value: "1000" } });
    const full = onTrace.mock.calls[1][0].scale;
    // Half way along is nowhere near half the range, which is the point.
    expect(half).toBeLessThan(full / 4);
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
      // The whole row takes the press, on a phone and on a desktop
      // alike. A four pixel line is the reason a press that was a
      // whisker off picked the panel up instead.
      const row = screen.getByTestId(`${id}-row`);
      expect(row.className).toMatch(/h-7/);
      expect(row.className).toMatch(/touch-none/);
      // And the control itself fills that row rather than sitting in a
      // band through the middle of it.
      expect(screen.getByTestId(id).className).toMatch(/h-full/);
    }
  });

  it("and the picture button says what it does rather than being a bare icon", () => {
    render(<GlyphPad token="A" value="" onChange={vi.fn()} onTrace={vi.fn()} />);
    expect(screen.getByTestId("ag-glyph-trace-pick").textContent).toContain("Trace a picture");
  });
});

/**
 * Three tools, because designing a letter is not sketching one.
 *
 * The brush is freehand and smoothed on the way in, so a hand that
 * shakes does not produce a faceted curve. The pen places points and
 * pulls curves out of them, which is how an intricate shape gets made
 * at all. The fill bucket colours in what has been outlined.
 */
describe("picking a tool", () => {
  const tools = () => {
    const onDone = vi.fn();
    render(<GlyphPad token="A" value="" onChange={vi.fn()} onDone={onDone} size={100} />);
    const svg = screen.getByTestId("ag-glyph-canvas");
    (svg as any).setPointerCapture = vi.fn();
    (svg as any).releasePointerCapture = vi.fn();
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 115, right: 100, bottom: 115, x: 0, y: 0, toJSON: () => ({}) });
    return { svg, onDone };
  };

  it("offers all three", () => {
    tools();
    for (const id of ["brush", "pen", "fill"]) expect(screen.getByTestId(`ag-glyph-tool-${id}`)).toBeTruthy();
  });

  it("starts on the brush, which is what most letters are drawn with", () => {
    tools();
    expect(screen.getByTestId("ag-glyph-tool-brush").getAttribute("aria-pressed")).toBe("true");
  });

  it("and says which one is in hand", () => {
    tools();
    fireEvent.click(screen.getByTestId("ag-glyph-tool-pen"));
    expect(screen.getByTestId("ag-glyph-tool-pen").getAttribute("aria-pressed")).toBe("true");
    expect(screen.getByTestId("ag-glyph-tool-brush").getAttribute("aria-pressed")).toBe("false");
  });
});

describe("the brush", () => {
  const brush = () => {
    const onDone = vi.fn();
    render(<GlyphPad token="A" value="" onChange={vi.fn()} onDone={onDone} size={100} />);
    const svg = screen.getByTestId("ag-glyph-canvas");
    (svg as any).setPointerCapture = vi.fn();
    (svg as any).releasePointerCapture = vi.fn();
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 115, right: 100, bottom: 115, x: 0, y: 0, toJSON: () => ({}) });
    return { svg, onDone };
  };

  const scribble = (svg: Element, n = 30) => {
    fireEvent.pointerDown(svg, { clientX: 5, clientY: 50, pointerId: 1, buttons: 1 });
    for (let i = 1; i <= n; i++) {
      fireEvent.pointerMove(svg, { clientX: 5 + i * 3, clientY: 50 + Math.sin(i / 3) * 12, pointerId: 1, buttons: 1 });
    }
    fireEvent.pointerUp(svg, { clientX: 5 + n * 3, clientY: 50, pointerId: 1 });
  };

  it("smooths what the hand did instead of storing every twitch", () => {
    const { svg, onDone } = brush();
    scribble(svg);
    const [stroke] = decodeStrokes(onDone.mock.calls[0][0]);
    // Fewer nodes than points, and curves rather than a facet per point.
    expect(stroke.nodes.length).toBeLessThan(30);
    expect(stroke.nodes.some((n) => n.out)).toBe(true);
  });

  it("remembers how thick it was", () => {
    const { svg, onDone } = brush();
    fireEvent.change(screen.getByTestId("ag-glyph-size"), { target: { value: "40" } });
    scribble(svg);
    expect(decodeStrokes(onDone.mock.calls[0][0])[0].width).toBeCloseTo(0.04, 3);
  });

  it("so two strokes can be different thicknesses in one letter", () => {
    const { svg, onDone } = brush();
    fireEvent.change(screen.getByTestId("ag-glyph-size"), { target: { value: "8" } });
    scribble(svg);
    fireEvent.change(screen.getByTestId("ag-glyph-size"), { target: { value: "50" } });
    scribble(svg);
    const made = decodeStrokes(onDone.mock.calls[onDone.mock.calls.length - 1][0]);
    expect(made).toHaveLength(2);
    expect(made[1].width).toBeGreaterThan(made[0].width * 3);
  });
});

describe("the pen", () => {
  const pen = () => {
    const onDone = vi.fn();
    render(<GlyphPad token="A" value="" onChange={vi.fn()} onDone={onDone} size={100} />);
    const svg = screen.getByTestId("ag-glyph-canvas");
    (svg as any).setPointerCapture = vi.fn();
    (svg as any).releasePointerCapture = vi.fn();
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 115, right: 100, bottom: 115, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.click(screen.getByTestId("ag-glyph-tool-pen"));
    return { svg, onDone };
  };

  const place = (svg: Element, x: number, y: number) => {
    fireEvent.pointerDown(svg, { clientX: x, clientY: y, pointerId: 1, buttons: 1 });
    fireEvent.pointerUp(svg, { clientX: x, clientY: y, pointerId: 1 });
  };

  it("shows the points as they are placed, before anything is saved", () => {
    const { svg, onDone } = pen();
    place(svg, 20, 20);
    place(svg, 80, 40);
    expect(screen.getByTestId("ag-glyph-pen-path")).toBeTruthy();
    expect(onDone).not.toHaveBeenCalled();
  });

  it("pulls a curve out of a point when you drag after placing it", () => {
    const { svg, onDone } = pen();
    place(svg, 20, 20);
    fireEvent.pointerDown(svg, { clientX: 80, clientY: 40, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(svg, { clientX: 95, clientY: 10, pointerId: 1, buttons: 1 });
    fireEvent.pointerUp(svg, { clientX: 95, clientY: 10, pointerId: 1 });
    fireEvent.click(screen.getByTestId("ag-glyph-pen-finish"));
    const [stroke] = decodeStrokes(onDone.mock.calls[0][0]);
    expect(stroke.tool).toBe("pen");
    expect(stroke.nodes[1].out).toBeTruthy();
    // Mirrored, which is what keeps a curve smooth through a point.
    expect(stroke.nodes[1].in).toBeTruthy();
  });

  it("closes the shape when the first point is clicked again", () => {
    const { svg, onDone } = pen();
    place(svg, 20, 20);
    place(svg, 80, 20);
    place(svg, 50, 80);
    place(svg, 20, 20);
    const [stroke] = decodeStrokes(onDone.mock.calls[0][0]);
    expect(stroke.closed).toBe(true);
    expect(stroke.nodes).toHaveLength(3);
  });

  it("or can be left open", () => {
    const { svg, onDone } = pen();
    place(svg, 20, 20);
    place(svg, 80, 60);
    fireEvent.click(screen.getByTestId("ag-glyph-pen-finish"));
    expect(decodeStrokes(onDone.mock.calls[0][0])[0].closed).toBe(false);
  });

  it("and undo takes back the last point rather than the whole path", () => {
    const { svg } = pen();
    place(svg, 20, 20);
    place(svg, 80, 20);
    place(svg, 50, 80);
    fireEvent.click(screen.getByTestId("ag-glyph-undo"));
    expect(screen.getByTestId("ag-glyph-pen-path").querySelectorAll("circle")).toHaveLength(2);
  });
});

describe("the fill bucket", () => {
  it("fills a closed shape that is clicked inside", () => {
    const box = { ...PLAIN, closed: true, nodes: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.9, y: 0.9 }, { x: 0.1, y: 0.9 }] };
    const onDone = vi.fn();
    render(<GlyphPad token="A" value={encodeStrokes([box])} onChange={vi.fn()} onDone={onDone} size={100} />);
    const svg = screen.getByTestId("ag-glyph-canvas");
    (svg as any).setPointerCapture = vi.fn();
    (svg as any).releasePointerCapture = vi.fn();
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 115, right: 100, bottom: 115, x: 0, y: 0, toJSON: () => ({}) });
    // jsdom has no hit testing, so stand in for the browser's own.
    (Element.prototype as any).isPointInFill = function () { return true; };
    fireEvent.click(screen.getByTestId("ag-glyph-tool-fill"));
    fireEvent.pointerDown(svg, { clientX: 50, clientY: 50, pointerId: 1, buttons: 1 });
    expect(decodeStrokes(onDone.mock.calls[0][0])[0].fill).toBe(true);
  });

  it("and empties it again when clicked twice", () => {
    const box = { ...PLAIN, closed: true, fill: true, nodes: [{ x: 0.1, y: 0.1 }, { x: 0.9, y: 0.1 }, { x: 0.5, y: 0.9 }] };
    const onDone = vi.fn();
    render(<GlyphPad token="A" value={encodeStrokes([box])} onChange={vi.fn()} onDone={onDone} size={100} />);
    const svg = screen.getByTestId("ag-glyph-canvas");
    (svg as any).setPointerCapture = vi.fn();
    (svg as any).releasePointerCapture = vi.fn();
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 115, right: 100, bottom: 115, x: 0, y: 0, toJSON: () => ({}) });
    (Element.prototype as any).isPointInFill = function () { return true; };
    fireEvent.click(screen.getByTestId("ag-glyph-tool-fill"));
    fireEvent.pointerDown(svg, { clientX: 50, clientY: 40, pointerId: 1, buttons: 1 });
    expect(decodeStrokes(onDone.mock.calls[0][0])[0].fill).toBe(false);
  });

  it("has no size slider, since there is no line to be thick", () => {
    render(<GlyphPad token="A" value="" onChange={vi.fn()} />);
    fireEvent.click(screen.getByTestId("ag-glyph-tool-fill"));
    expect(screen.queryByTestId("ag-glyph-size")).toBeNull();
  });
});

/**
 * Getting close enough to draw properly, and the sliders behaving.
 *
 * Four things were in the way. Dragging a slider picked the whole sheet
 * up and threw it across the screen, because a sheet is a window you
 * move by dragging and a slider is a drag. The tracing picture could
 * not be zoomed or shoved far enough to line one letter of a
 * photographed alphabet up. There was no way to get close to the pad
 * itself. And the pen carried its curve into every following line, with
 * no way to break it the way alt does in a drawing program.
 */
const padAt = (props: any = {}) => {
  const onDone = vi.fn();
  render(<GlyphPad token="A" value="" onChange={vi.fn()} onDone={onDone} size={100} {...props} />);
  const svg = screen.getByTestId("ag-glyph-canvas");
  (svg as any).setPointerCapture = vi.fn();
  (svg as any).releasePointerCapture = vi.fn();
  svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 115, right: 100, bottom: 115, x: 0, y: 0, toJSON: () => ({}) });
  return { svg, onDone };
};

describe("sliders that do not run off with the sheet", () => {
  it("keep a drag to themselves, so the window above does not move", () => {
    const moved = vi.fn();
    render(
      <div onPointerDown={moved}>
        <GlyphPad token="A" value="" onChange={vi.fn()} size={100} />
      </div>,
    );
    fireEvent.pointerDown(screen.getByTestId("ag-glyph-size"), { bubbles: true });
    expect(moved).not.toHaveBeenCalled();
  });

  it("and so does the row the tracing controls are in", () => {
    const moved = vi.fn();
    render(
      <div onPointerDown={moved}>
        <GlyphPad
          token="A" value="" onChange={vi.fn()} size={100}
          trace={{ url: "a.png", scale: 1, x: 0, y: 0 }} onTrace={vi.fn()} onTraceOpacity={vi.fn()}
        />
      </div>,
    );
    fireEvent.pointerDown(screen.getByTestId("ag-glyph-trace-zoom"), { bubbles: true });
    expect(moved).not.toHaveBeenCalled();
  });

  it("and never start the browser dragging a ghost of the page", () => {
    // The block this sits in is draggable, so pulling a slider was
    // picking the whole thing up. That is the smearing.
    padAt();
    const row = screen.getByTestId("ag-glyph-tools");
    expect((row as HTMLElement).draggable).toBe(false);
    const drag = fireEvent.dragStart(screen.getByTestId("ag-glyph-size"), { bubbles: true });
    expect(drag).toBe(false); // prevented
  });

  it("including a drag that starts on the pad itself", () => {
    padAt();
    expect(fireEvent.dragStart(screen.getByTestId("ag-glyph-canvas"))).toBe(false);
  });
});

describe("how far the tracing picture goes", () => {
  it("zooms far enough for one letter off a whole photographed sheet", () => {
    padAt({ trace: { url: "a.png", scale: 1, x: 0, y: 0 }, onTrace: vi.fn(), onTraceOpacity: vi.fn() });
    expect(Number(screen.getByTestId("ag-glyph-trace-zoom").getAttribute("max"))).toBeGreaterThanOrEqual(1000);
  });

  it("and moves far enough to reach the letter in the corner of it", () => {
    padAt({ trace: { url: "a.png", scale: 1, x: 0, y: 0 }, onTrace: vi.fn(), onTraceOpacity: vi.fn() });
    for (const id of ["ag-glyph-trace-x", "ag-glyph-trace-y"]) {
      expect(Number(screen.getByTestId(id).getAttribute("max"))).toBeGreaterThanOrEqual(400);
      expect(Number(screen.getByTestId(id).getAttribute("min"))).toBeLessThanOrEqual(-400);
    }
  });
});

describe("zooming into the pad itself", () => {
  it("is offered", () => {
    padAt();
    expect(screen.getByTestId("ag-glyph-pad-zoom")).toBeTruthy();
  });

  it("shows only the part being worked on", () => {
    padAt();
    fireEvent.change(screen.getByTestId("ag-glyph-pad-zoom"), { target: { value: "40" } });
    const vb = screen.getByTestId("ag-glyph-canvas").getAttribute("viewBox")!.split(" ").map(Number);
    // A quarter of the pad across, centred.
    expect(vb[2]).toBeCloseTo(100 / 4, 1);
  });

  it("puts the pen where the hand is, not where it would have been unzoomed", () => {
    // The whole point: zoomed in, the middle of the screen is not the
    // middle of the letter, and a stroke would land somewhere else.
    const { svg, onDone } = padAt();
    fireEvent.change(screen.getByTestId("ag-glyph-pad-zoom"), { target: { value: "40" } });
    fireEvent.pointerDown(svg, { clientX: 0, clientY: 0, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(svg, { clientX: 50, clientY: 50, pointerId: 1, buttons: 1 });
    fireEvent.pointerUp(svg, { clientX: 50, clientY: 50, pointerId: 1 });
    const [stroke] = decodeStrokes(onDone.mock.calls[0][0]);
    // Top left of a view that starts at 0.375 of the pad, not at 0.
    expect(stroke.nodes[0].x).toBeCloseTo(0.375, 2);
  });

  it("and the Move tool slides it about", () => {
    const { svg } = padAt();
    fireEvent.change(screen.getByTestId("ag-glyph-pad-zoom"), { target: { value: "40" } });
    const before = screen.getByTestId("ag-glyph-canvas").getAttribute("viewBox");
    fireEvent.click(screen.getByTestId("ag-glyph-tool-pan"));
    fireEvent.pointerDown(svg, { clientX: 80, clientY: 80, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(svg, { clientX: 20, clientY: 20, pointerId: 1, buttons: 1 });
    fireEvent.pointerUp(svg, { clientX: 20, clientY: 20, pointerId: 1 });
    expect(screen.getByTestId("ag-glyph-canvas").getAttribute("viewBox")).not.toBe(before);
  });
});

describe("breaking the pen's curve", () => {
  const place = (svg: Element, x: number, y: number, opts: any = {}) => {
    fireEvent.pointerDown(svg, { clientX: x, clientY: y, pointerId: 1, buttons: 1, ...opts });
    fireEvent.pointerUp(svg, { clientX: x, clientY: y, pointerId: 1 });
  };

  it("is offered once a path is going", () => {
    const { svg } = padAt();
    fireEvent.click(screen.getByTestId("ag-glyph-tool-pen"));
    place(svg, 20, 20);
    expect(screen.getByTestId("ag-glyph-pen-corner")).toBeTruthy();
  });

  it("drops the handle leaving the last point, so the next line goes straight", () => {
    const { svg, onDone } = padAt();
    fireEvent.click(screen.getByTestId("ag-glyph-tool-pen"));
    place(svg, 10, 50);
    // A point with a curve pulled out of it.
    fireEvent.pointerDown(svg, { clientX: 50, clientY: 20, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(svg, { clientX: 70, clientY: 10, pointerId: 1, buttons: 1 });
    fireEvent.pointerUp(svg, { clientX: 70, clientY: 10, pointerId: 1 });
    fireEvent.click(screen.getByTestId("ag-glyph-pen-corner"));
    place(svg, 90, 60);
    fireEvent.click(screen.getByTestId("ag-glyph-pen-finish"));
    const [stroke] = decodeStrokes(onDone.mock.calls[0][0]);
    expect(stroke.nodes[1].out).toBeUndefined();
    expect(stroke.nodes[1].in).toBeTruthy();
  });

  it("alt does the same, for anybody who came from a drawing program", () => {
    const { svg, onDone } = padAt();
    fireEvent.click(screen.getByTestId("ag-glyph-tool-pen"));
    place(svg, 10, 50);
    fireEvent.pointerDown(svg, { clientX: 50, clientY: 20, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(svg, { clientX: 70, clientY: 10, pointerId: 1, buttons: 1 });
    fireEvent.pointerUp(svg, { clientX: 70, clientY: 10, pointerId: 1 });
    place(svg, 90, 60, { altKey: true });
    fireEvent.click(screen.getByTestId("ag-glyph-pen-finish"));
    expect(decodeStrokes(onDone.mock.calls[0][0])[0].nodes[1].out).toBeUndefined();
  });

  it("and it only applies once, not to everything after it", () => {
    const { svg, onDone } = padAt();
    fireEvent.click(screen.getByTestId("ag-glyph-tool-pen"));
    place(svg, 10, 50);
    fireEvent.click(screen.getByTestId("ag-glyph-pen-corner"));
    place(svg, 50, 20);
    expect(screen.getByTestId("ag-glyph-pen-corner").getAttribute("aria-pressed")).toBe("false");
  });
});

describe("how smooth the brush is", () => {
  it("can be turned down for a hand that wants believing", () => {
    padAt();
    expect(screen.getByTestId("ag-glyph-smooth")).toBeTruthy();
  });

  it("and is not offered where there is no line to smooth", () => {
    padAt();
    fireEvent.click(screen.getByTestId("ag-glyph-tool-fill"));
    expect(screen.queryByTestId("ag-glyph-smooth")).toBeNull();
  });
});

/**
 * Lining a photographed alphabet up without fighting the controls.
 *
 * Sliders were hopeless for this. The range has to be enormous to
 * reach one letter of a sheet of thirty, and an enormous range on a
 * short slider means every pixel is a jump. And zooming scaled about
 * the middle of the picture, which by then is off the side of the pad,
 * so every nudge threw the alignment away.
 */
describe("grabbing the tracing picture", () => {
  const grabbable = (place: any = {}, onTrace = vi.fn()) => {
    render(
      <GlyphPad
        token="A" value="" onChange={vi.fn()} size={100}
        trace={{ url: "a.png", scale: 3, x: 0, y: 0, ...place }}
        onTrace={onTrace} onTraceOpacity={vi.fn()}
      />,
    );
    const svg = screen.getByTestId("ag-glyph-canvas");
    (svg as any).setPointerCapture = vi.fn();
    (svg as any).releasePointerCapture = vi.fn();
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 115, right: 100, bottom: 115, x: 0, y: 0, toJSON: () => ({}) });
    return { svg, onTrace };
  };

  it("is a mode you turn on, so the wheel is not stealing the page scroll", () => {
    const { svg } = grabbable();
    fireEvent.wheel(svg, { deltaY: -100 });
    expect(screen.getByTestId("ag-glyph-trace-grab")).toBeTruthy();
    expect(screen.getByTestId("ag-glyph-trace-grab").getAttribute("aria-pressed")).toBe("false");
  });

  it("hides the sliders while it is on, since they are the other way of doing it", () => {
    grabbable();
    fireEvent.click(screen.getByTestId("ag-glyph-trace-grab"));
    expect(screen.queryByTestId("ag-glyph-trace-zoom")).toBeNull();
    expect(screen.getByTestId("ag-glyph-grab-hint")).toBeTruthy();
  });

  it("pulls the picture about with the pointer", () => {
    const { svg, onTrace } = grabbable();
    fireEvent.click(screen.getByTestId("ag-glyph-trace-grab"));
    fireEvent.pointerDown(svg, { clientX: 50, clientY: 50, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(svg, { clientX: 70, clientY: 30, pointerId: 1, buttons: 1 });
    const moved = onTrace.mock.calls[onTrace.mock.calls.length - 1][0];
    expect(moved.x).toBeGreaterThan(0);
    expect(moved.y).toBeLessThan(0);
  });

  it("and draws nothing while it is being moved", () => {
    const onDone = vi.fn();
    render(
      <GlyphPad
        token="A" value="" onChange={vi.fn()} onDone={onDone} size={100}
        trace={{ url: "a.png", scale: 3, x: 0, y: 0 }} onTrace={vi.fn()} onTraceOpacity={vi.fn()}
      />,
    );
    const svg = screen.getByTestId("ag-glyph-canvas");
    (svg as any).setPointerCapture = vi.fn();
    (svg as any).releasePointerCapture = vi.fn();
    svg.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 115, right: 100, bottom: 115, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.click(screen.getByTestId("ag-glyph-trace-grab"));
    fireEvent.pointerDown(svg, { clientX: 20, clientY: 20, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(svg, { clientX: 60, clientY: 60, pointerId: 1, buttons: 1 });
    fireEvent.pointerUp(svg, { clientX: 60, clientY: 60, pointerId: 1 });
    expect(onDone).not.toHaveBeenCalled();
  });

  it("zooms with the wheel, towards wherever the pointer is", () => {
    const { svg, onTrace } = grabbable();
    fireEvent.click(screen.getByTestId("ag-glyph-trace-grab"));
    fireEvent.wheel(svg, { deltaY: -100, clientX: 20, clientY: 20 });
    const zoomed = onTrace.mock.calls[0][0];
    expect(zoomed.scale).toBeGreaterThan(3);
    // Scaling about the picture's own middle would leave this at 0.
    expect(zoomed.x).not.toBe(0);
  });

  it("and out again the other way", () => {
    const { svg, onTrace } = grabbable();
    fireEvent.click(screen.getByTestId("ag-glyph-trace-grab"));
    fireEvent.wheel(svg, { deltaY: 100, clientX: 50, clientY: 50 });
    expect(onTrace.mock.calls[0][0].scale).toBeLessThan(3);
  });
});

describe("zooming from the slider", () => {
  it("holds the middle of the pad still rather than the middle of the picture", () => {
    // Once one letter of a sheet is lined up, the picture's own middle
    // is off the side, and scaling about it throws the alignment away.
    const onTrace = vi.fn();
    render(
      <GlyphPad
        token="A" value="" onChange={vi.fn()} size={100}
        trace={{ url: "a.png", scale: 4, x: -1.5, y: 0.6 }}
        onTrace={onTrace} onTraceOpacity={vi.fn()}
      />,
    );
    const was = { scale: 4, x: -1.5, y: 0.6 };
    const under = (t: any) => ({
      x: (0.5 - (1 - t.scale) / 2 - t.x) / t.scale,
      y: (0.5 - (1 - t.scale) / 2 - t.y) / t.scale,
    });
    fireEvent.change(screen.getByTestId("ag-glyph-trace-zoom-exact"), { target: { value: "900" } });
    const after = onTrace.mock.calls[0][0];
    expect(under(after).x).toBeCloseTo(under(was).x, 5);
    expect(under(after).y).toBeCloseTo(under(was).y, 5);
  });
});

describe("the pen tool, once a point is already down", () => {
  /** Put the pen tool on and place two points. */
  function penned() {
    const bits = pad();
    fireEvent.click(screen.getByText("Pen"));
    // Place, then release without dragging: a plain click, which is
    // what everybody does.
    fireEvent.pointerDown(bits.svg, { clientX: 20, clientY: 20, pointerId: 1, buttons: 1 });
    fireEvent.pointerUp(bits.svg, { clientX: 20, clientY: 20, pointerId: 1 });
    fireEvent.pointerDown(bits.svg, { clientX: 80, clientY: 80, pointerId: 1, buttons: 1 });
    fireEvent.pointerUp(bits.svg, { clientX: 80, clientY: 80, pointerId: 1 });
    return bits;
  }

  it("lets you go back and bend a line that came out straight", () => {
    // The complaint, exactly: click a point down and the edge into it
    // is straight for ever, because the only moment you could pull a
    // handle out was the press that placed it.
    const { svg } = penned();
    expect(screen.queryByTestId("ag-glyph-pen-out-1")).toBeNull();
    fireEvent.pointerDown(svg, { clientX: 80, clientY: 80, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(svg, { clientX: 95, clientY: 60, pointerId: 1, buttons: 1 });
    fireEvent.pointerUp(svg, { clientX: 95, clientY: 60, pointerId: 1 });
    expect(screen.getByTestId("ag-glyph-pen-out-1")).toBeTruthy();
    // And the other side with it, so the line arrives curved too.
    expect(screen.getByTestId("ag-glyph-pen-in-1")).toBeTruthy();
  });

  it("and the first point as well, without that counting as closing it", () => {
    const { svg } = penned();
    fireEvent.pointerDown(svg, { clientX: 20, clientY: 20, pointerId: 1, buttons: 1, shiftKey: true });
    fireEvent.pointerMove(svg, { clientX: 30, clientY: 30, pointerId: 1, buttons: 1, shiftKey: true });
    fireEvent.pointerUp(svg, { clientX: 30, clientY: 30, pointerId: 1 });
    // Still an unfinished path rather than a committed shape.
    expect(screen.getByTestId("ag-glyph-pen-path")).toBeTruthy();
  });

  it("gives the handles something to take hold of", () => {
    // A handle drawn as a bare line has nothing at the end to press.
    const { svg } = penned();
    fireEvent.pointerDown(svg, { clientX: 80, clientY: 80, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(svg, { clientX: 95, clientY: 60, pointerId: 1, buttons: 1 });
    fireEvent.pointerUp(svg, { clientX: 95, clientY: 60, pointerId: 1 });
    const handle = screen.getByTestId("ag-glyph-pen-out-1");
    expect(handle.tagName.toLowerCase()).toBe("circle");
    expect(Number(handle.getAttribute("r"))).toBeGreaterThanOrEqual(3);
  });
});

describe("putting back what undo took", () => {
  it("is offered at all, which it was not", () => {
    // Closing a pen path makes the whole outline one stroke, so one
    // undo takes the lot. With no way forward that is a bin.
    pad();
    expect(screen.getByTestId("ag-glyph-redo")).toBeTruthy();
  });

  it("is dead until there is something to put back", () => {
    pad();
    expect((screen.getByTestId("ag-glyph-redo") as HTMLButtonElement).disabled).toBe(true);
  });

  it("brings a whole shape back after undo took it", () => {
    const two = encodeStrokes([aStroke([0, 0], [1, 1]), aStroke([1, 0], [0, 1])]);
    const onDone = vi.fn();
    render(<GlyphPad token="A" value={two} onChange={vi.fn()} onDone={onDone} />);
    fireEvent.click(screen.getByTestId("ag-glyph-undo"));
    expect(decodeStrokes(onDone.mock.calls[0][0])).toHaveLength(1);
    expect((screen.getByTestId("ag-glyph-redo") as HTMLButtonElement).disabled).toBe(false);
    fireEvent.click(screen.getByTestId("ag-glyph-redo"));
    expect(decodeStrokes(onDone.mock.calls[1][0])).toHaveLength(2);
  });

  it("and a pen node too", () => {
    const { svg } = pad();
    fireEvent.click(screen.getByText("Pen"));
    for (const [x, y] of [[20, 20], [50, 50], [80, 30]] as [number, number][]) {
      fireEvent.pointerDown(svg, { clientX: x, clientY: y, pointerId: 1, buttons: 1 });
      fireEvent.pointerUp(svg, { clientX: x, clientY: y, pointerId: 1 });
    }
    const nodes = () => screen.getByTestId("ag-glyph-pen-path").querySelectorAll("[data-testid^='ag-glyph-pen-node-']").length;
    expect(nodes()).toBe(3);
    fireEvent.click(screen.getByTestId("ag-glyph-undo"));
    expect(nodes()).toBe(2);
    fireEvent.click(screen.getByTestId("ag-glyph-redo"));
    expect(nodes()).toBe(3);
  });
});

describe("getting about while zoomed in", () => {
  it("the wheel zooms the pad instead of scrolling the sheet away", () => {
    const { svg } = pad();
    const before = svg.getAttribute("viewBox");
    const wheel = new WheelEvent("wheel", { deltaY: -120, clientX: 20, clientY: 20, bubbles: true, cancelable: true });
    fireEvent(svg, wheel);
    // Stopped, so the page stays where it is.
    expect(wheel.defaultPrevented).toBe(true);
    expect(svg.getAttribute("viewBox")).not.toBe(before);
  });

  it("and zooms towards the pointer, not the middle", () => {
    // Zooming into the middle regardless of where you are working
    // throws away the bit being worked on at every step.
    const { svg } = pad();
    fireEvent(svg, new WheelEvent("wheel", { deltaY: -120, clientX: 10, clientY: 10, bubbles: true, cancelable: true }));
    const [x, y] = (svg.getAttribute("viewBox") ?? "").split(" ").map(Number);
    expect(x).toBeLessThan(25);
    expect(y).toBeLessThan(29);
  });

  it("a held middle button slides the view about", () => {
    const { svg } = pad();
    fireEvent(svg, new WheelEvent("wheel", { deltaY: -120, clientX: 50, clientY: 57, bubbles: true, cancelable: true }));
    fireEvent(svg, new WheelEvent("wheel", { deltaY: -120, clientX: 50, clientY: 57, bubbles: true, cancelable: true }));
    const before = svg.getAttribute("viewBox");
    fireEvent.pointerDown(svg, { clientX: 50, clientY: 57, pointerId: 1, buttons: 4, button: 1 });
    fireEvent.pointerMove(svg, { clientX: 20, clientY: 57, pointerId: 1, buttons: 4 });
    fireEvent.pointerUp(svg, { clientX: 20, clientY: 57, pointerId: 1 });
    expect(svg.getAttribute("viewBox")).not.toBe(before);
  });

  it("and the slide keeps going the same way instead of shaking on the spot", () => {
    // It used to measure the drag in pad coordinates, which move with
    // the view, so every move cancelled the one before and the pad sat
    // there juddering. That is why the zoom was no use at all.
    const { svg } = pad();
    for (let i = 0; i < 3; i++) {
      fireEvent(svg, new WheelEvent("wheel", { deltaY: -120, clientX: 50, clientY: 57, bubbles: true, cancelable: true }));
    }
    const leftOf = () => Number((svg.getAttribute("viewBox") ?? "").split(" ")[0]);
    fireEvent.pointerDown(svg, { clientX: 70, clientY: 57, pointerId: 1, buttons: 4, button: 1 });
    fireEvent.pointerMove(svg, { clientX: 60, clientY: 57, pointerId: 1, buttons: 4 });
    const one = leftOf();
    fireEvent.pointerMove(svg, { clientX: 50, clientY: 57, pointerId: 1, buttons: 4 });
    const two = leftOf();
    fireEvent.pointerMove(svg, { clientX: 40, clientY: 57, pointerId: 1, buttons: 4 });
    const three = leftOf();
    expect(two).toBeGreaterThan(one);
    expect(three).toBeGreaterThan(two);
  });

  it("two fingers move about and pinch, and leave no stray mark", () => {
    const { svg, onDone } = pad();
    fireEvent.pointerDown(svg, { clientX: 30, clientY: 30, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(svg, { clientX: 35, clientY: 35, pointerId: 1, buttons: 1 });
    const before = svg.getAttribute("viewBox");
    fireEvent.pointerDown(svg, { clientX: 70, clientY: 70, pointerId: 2, buttons: 1 });
    fireEvent.pointerMove(svg, { clientX: 85, clientY: 85, pointerId: 2, buttons: 1 });
    fireEvent.pointerMove(svg, { clientX: 15, clientY: 15, pointerId: 1, buttons: 1 });
    fireEvent.pointerUp(svg, { clientX: 15, clientY: 15, pointerId: 1 });
    fireEvent.pointerUp(svg, { clientX: 85, clientY: 85, pointerId: 2 });
    expect(svg.getAttribute("viewBox")).not.toBe(before);
    // The line the first finger had started is dropped, not left
    // smeared across the letter.
    expect(onDone).not.toHaveBeenCalled();
  });
});
