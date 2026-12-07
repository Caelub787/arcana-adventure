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
import { encodeStrokes } from "@shared/agnostic/glyphs";
import { AG_TOKEN_GROUPS } from "@shared/agnostic/language";

afterEach(cleanup);

const someStrokes = encodeStrokes([[{ x: 0, y: 0 }, { x: 1, y: 1 }]]);

function key(shapes = {}, glyphKey = {}) {
  const onChange = vi.fn();
  render(<LanguageKey shapes={shapes} glyphKey={glyphKey} onChange={onChange} />);
  return onChange;
}

describe("what is on offer", () => {
  it("is every piece a language can have a symbol for", () => {
    key();
    for (const g of AG_TOKEN_GROUPS) {
      expect(screen.getByTestId(`ag-language-group-${g.id}`)).toBeTruthy();
    }
  });

  it("starts on A, so there is something to draw straight away", () => {
    key();
    expect(screen.getByTestId("ag-glyph-pad-token").textContent).toBe("A");
  });

  it("and picking a pair draws that pair", () => {
    key();
    fireEvent.click(screen.getByTestId("ag-language-token-TH"));
    expect(screen.getByTestId("ag-glyph-pad-token").textContent).toBe("TH");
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
