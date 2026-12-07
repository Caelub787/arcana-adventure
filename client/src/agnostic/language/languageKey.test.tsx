// @vitest-environment jsdom
/**
 * The key: picking a piece of English and drawing a symbol for it.
 *
 * The thing this has to get right is the id a symbol is filed under.
 * The shapes are public, so if the first symbol drawn is called "g1"
 * and the second "g2", a player who can see them lines them up with A,
 * B, C and reads the whole language without ever being handed the key.
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { LanguageKey } from "./LanguageKey";
import { encodeStrokes, PLAIN } from "@shared/agnostic/glyphs";
import { AG_TOKEN_GROUPS, DEFAULT_ON } from "@shared/agnostic/language";

afterEach(cleanup);

/** A stroke of the shape the pad stores: a tool, a width, and nodes. */
const aStroke = (...pts: [number, number][]) => ({
  ...PLAIN, nodes: pts.map(([x, y]) => ({ x, y })),
});


const someStrokes = encodeStrokes([aStroke([0, 0], [1, 1])]);

function key(shapes = {}, glyphKey = {}, on = new Set(DEFAULT_ON), onToggle = vi.fn()) {
  const onChange = vi.fn();
  render(
    <LanguageKey
      shapes={shapes} glyphKey={glyphKey} on={on}
      traces={{}} traceOpacity={0.35}
      onChange={onChange} onToggle={onToggle}
      onTraces={vi.fn()} onTraceOpacity={vi.fn()}
    />,
  );
  return onChange;
}

describe("what is on offer", () => {
  it("is the twenty six, and nothing else until this language says so", () => {
    // No language has all hundred and seven, and a wall of cells for
    // pairs it will never use is not a place to start.
    key();
    expect(screen.getByTestId("ag-language-group-letters")).toBeTruthy();
    expect(screen.queryByTestId("ag-language-group-digraphs")).toBeNull();
  });

  it("starts on A, so there is something to draw straight away", () => {
    key();
    expect(screen.getByTestId("ag-glyph-pad-token").textContent).toBe("A");
  });

  it("shows the rest when asked, so they can be added", () => {
    key();
    fireEvent.click(screen.getByTestId("ag-language-show-off"));
    expect(screen.getByTestId("ag-language-group-digraphs")).toBeTruthy();
  });

  it("and picking a pair this language has draws that pair", () => {
    key({}, {}, new Set([...DEFAULT_ON, "TH"]));
    fireEvent.click(screen.getByTestId("ag-language-token-TH"));
    expect(screen.getByTestId("ag-glyph-pad-token").textContent).toBe("TH");
  });
});

describe("turning a pair on", () => {
  it("is what clicking one it has not got does", () => {
    // Not "draw it": a symbol for a pair the language does not use
    // never gets written, which looks like the drawing not working.
    const onToggle = vi.fn();
    key({}, {}, new Set(DEFAULT_ON), onToggle);
    fireEvent.click(screen.getByTestId("ag-language-show-off"));
    fireEvent.click(screen.getByTestId("ag-language-token-TH"));
    expect(onToggle).toHaveBeenCalled();
    expect(onToggle.mock.calls[0][0]).toContain("TH");
  });

  it("does not open the pad on it, since there is nothing to draw yet", () => {
    key({}, {}, new Set(DEFAULT_ON), vi.fn());
    fireEvent.click(screen.getByTestId("ag-language-show-off"));
    fireEvent.click(screen.getByTestId("ag-language-token-SH"));
    expect(screen.getByTestId("ag-glyph-pad-token").textContent).toBe("A");
  });

  it("can be done a whole group at a time", () => {
    const onToggle = vi.fn();
    key({}, {}, new Set(DEFAULT_ON), onToggle);
    fireEvent.click(screen.getByTestId("ag-language-show-off"));
    fireEvent.click(screen.getByTestId("ag-language-group-all-digraphs"));
    expect(onToggle.mock.calls[0][0]).toEqual(expect.arrayContaining(["TH", "SH", "CH"]));
  });

  it("but the alphabet cannot be turned off wholesale", () => {
    // Everything falls back to single letters, so losing those is
    // losing the language.
    key();
    fireEvent.click(screen.getByTestId("ag-language-show-off"));
    expect(screen.queryByTestId("ag-language-group-all-letters")).toBeNull();
  });

  it("and taking one back out keeps its drawing for later", () => {
    const onChange = key({ gthth: someStrokes }, { gthth: "TH" }, new Set([...DEFAULT_ON, "TH"]), vi.fn());
    fireEvent.contextMenu(screen.getByTestId("ag-language-token-TH"));
    // Turning it off is not deleting it: the shape stays on the sheet.
    expect(onChange).not.toHaveBeenCalled();
  });

  it("marks which ones this language has", () => {
    key({}, {}, new Set([...DEFAULT_ON, "TH"]));
    fireEvent.click(screen.getByTestId("ag-language-show-off"));
    expect(screen.getByTestId("ag-language-token-TH").getAttribute("data-on")).toBe("yes");
    expect(screen.getByTestId("ag-language-token-SH").getAttribute("data-on")).toBe("no");
  });
});

describe("how far along it is", () => {
  it("counts what has actually been drawn, not what has an entry", () => {
    // An id with no strokes against it is a symbol somebody started and
    // cleared, not one that is done.
    key({ gaaa: someStrokes, gbbb: "" }, { gaaa: "A", gbbb: "B" });
    expect(screen.getByTestId("ag-language-key").textContent).toContain("1 of");
  });

  it("can hide everything not drawn yet, since most languages need forty", () => {
    key({ gaaa: someStrokes }, { gaaa: "A" });
    fireEvent.click(screen.getByTestId("ag-language-key-filter"));
    expect(screen.getByTestId("ag-language-token-A")).toBeTruthy();
    expect(screen.queryByTestId("ag-language-token-B")).toBeNull();
  });
});

describe("filing a symbol away", () => {
  it("gives it a name that gives nothing away", () => {
    // Not g1 in the order drawn: the shapes are public, and numbered ids
    // would let somebody line them up with A, B, C.
    const onChange = key();
    const pad = screen.getByTestId("ag-glyph-canvas");
    (pad as any).setPointerCapture = vi.fn();
    (pad as any).releasePointerCapture = vi.fn();
    pad.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 115, right: 100, bottom: 115, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerDown(pad, { clientX: 10, clientY: 10, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(pad, { clientX: 60, clientY: 80, pointerId: 1, buttons: 1 });
    fireEvent.pointerUp(pad, { clientX: 60, clientY: 80, pointerId: 1 });

    expect(onChange).toHaveBeenCalled();
    const { shapes, glyphKey } = onChange.mock.calls[0][0];
    const id = Object.keys(shapes)[0];
    expect(id).not.toMatch(/^g\d{1,2}$/);
    expect(glyphKey[id]).toBe("A");
  });

  it("writes both halves together, so they cannot drift apart", () => {
    const onChange = key();
    const pad = screen.getByTestId("ag-glyph-canvas");
    (pad as any).setPointerCapture = vi.fn();
    (pad as any).releasePointerCapture = vi.fn();
    pad.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 115, right: 100, bottom: 115, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerDown(pad, { clientX: 10, clientY: 10, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(pad, { clientX: 60, clientY: 80, pointerId: 1, buttons: 1 });
    fireEvent.pointerUp(pad, { clientX: 60, clientY: 80, pointerId: 1 });
    const arg = onChange.mock.calls[0][0];
    expect(Object.keys(arg.shapes)).toHaveLength(1);
    expect(Object.keys(arg.glyphKey)).toHaveLength(1);
    expect(Object.keys(arg.shapes)[0]).toBe(Object.keys(arg.glyphKey)[0]);
  });

  it("keeps the same id when a symbol is redrawn", () => {
    const onChange = key({ gkeepme: someStrokes }, { gkeepme: "A" });
    const pad = screen.getByTestId("ag-glyph-canvas");
    (pad as any).setPointerCapture = vi.fn();
    (pad as any).releasePointerCapture = vi.fn();
    pad.getBoundingClientRect = () => ({ left: 0, top: 0, width: 100, height: 115, right: 100, bottom: 115, x: 0, y: 0, toJSON: () => ({}) });
    fireEvent.pointerDown(pad, { clientX: 10, clientY: 10, pointerId: 1, buttons: 1 });
    fireEvent.pointerMove(pad, { clientX: 60, clientY: 80, pointerId: 1, buttons: 1 });
    fireEvent.pointerUp(pad, { clientX: 60, clientY: 80, pointerId: 1 });
    // Passages already written point at the id, so changing it would blank
    // every page written in this language.
    expect(Object.keys(onChange.mock.calls[0][0].shapes)).toEqual(["gkeepme"]);
  });

  it("and clearing one takes it out of both halves", () => {
    const onChange = key({ gaaa: someStrokes }, { gaaa: "A" });
    fireEvent.click(screen.getByTestId("ag-glyph-clear"));
    const arg = onChange.mock.calls[0][0];
    expect(arg.shapes).toEqual({});
    expect(arg.glyphKey).toEqual({});
  });
});

describe("nothing in the key drags the page about", () => {
  it("is caught at the top of the block, not slider by slider", () => {
    // A control added here next year has to be covered without anybody
    // having to know this was ever a problem.
    key();
    const block = screen.getByTestId("ag-language-key");
    expect((block as HTMLElement).draggable).toBe(false);
    expect(fireEvent.dragStart(block)).toBe(false);
  });

  it("including a drag that starts on a token button", () => {
    key();
    expect(fireEvent.dragStart(screen.getByTestId("ag-language-token-A"), { bubbles: true })).toBe(false);
  });
});
