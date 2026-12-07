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
