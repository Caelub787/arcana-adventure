// @vitest-environment jsdom
/**
 * A passage on the page, seen by somebody who can read it and by
 * somebody who cannot.
 *
 * The one that matters is the second. A player without the key must get
 * the shapes and nothing else: no English anywhere in the page, and no
 * hover telling them which letter each symbol is. And the moment the
 * key arrives (their character is handed the language mid-session)
 * the same passage becomes readable where it stands.
 */
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { PassageView, directionOf, directionLabel } from "./PassageView";
import { writeIn } from "./passage";
import { encodeStrokes, PLAIN } from "@shared/agnostic/glyphs";

afterEach(cleanup);

/** A stroke of the shape the pad stores: a tool, a width, and nodes. */
const aStroke = (...pts: [number, number][]) => ({
  ...PLAIN, nodes: pts.map(([x, y]) => ({ x, y })),
});


const line = encodeStrokes([aStroke([0, 0], [1, 1])]);
const key = { gtttt: "T", ghhhh: "H", geeee: "E", gthth: "TH" };
const shapes = { gtttt: line, ghhhh: line, geeee: line, gthth: line };
const written = writeIn("the", key);

const show = (glyphKey: Record<string, string> | null, direction: any = "ltr") =>
  render(
    <PassageView written={written} shapes={shapes} glyphKey={glyphKey} direction={direction} languageName="Old Veridish" />,
  );

describe("somebody who cannot read it", () => {
  it("sees the symbols", () => {
    show(null);
    expect(screen.getByTestId("ag-passage-glyphs")).toBeTruthy();
  });

  it("is given no English anywhere in the page", () => {
    const { container } = show(null);
    expect(container.innerHTML).not.toMatch(/\bthe\b/i);
  });

  it("is not told what one symbol stands for either", () => {
    // Hovering must not leak it a letter at a time.
    const { container } = show(null);
    expect(container.querySelectorAll("title")).toHaveLength(0);
  });

  it("and is not offered a translate button", () => {
    show(null);
    expect(screen.queryByTestId("ag-passage-translate")).toBeNull();
    expect(screen.getByTestId("ag-passage-locked")).toBeTruthy();
  });
});

describe("somebody who can", () => {
  it("is offered the translation", () => {
    show(key);
    expect(screen.getByTestId("ag-passage-translate")).toBeTruthy();
  });

  it("gets the words when they ask", () => {
    show(key);
    fireEvent.click(screen.getByTestId("ag-passage-translate"));
    expect(screen.getByTestId("ag-passage-english").textContent).toBe("the");
  });

  it("can go back to the symbols", () => {
    show(key);
    fireEvent.click(screen.getByTestId("ag-passage-translate"));
    fireEvent.click(screen.getByTestId("ag-passage-translate"));
    expect(screen.getByTestId("ag-passage-glyphs")).toBeTruthy();
  });

  it("and can read it a symbol at a time with the key in front of them", () => {
    const { container } = show(key);
    const titles = Array.from(container.querySelectorAll("title")).map((t) => t.textContent);
    expect(titles).toContain("TH");
    expect(titles).toContain("E");
  });
});

describe("which way it runs", () => {
  it("reads the sheet's own wording", () => {
    expect(directionOf("Left to right")).toBe("ltr");
    expect(directionOf("Right to left")).toBe("rtl");
    expect(directionOf("Top to bottom")).toBe("ttb");
    expect(directionOf(undefined)).toBe("ltr");
    expect(directionLabel("rtl")).toBe("Right to left");
  });

  it("lays a right to left language out backwards", () => {
    show(key, "rtl");
    expect(screen.getByTestId("ag-passage-glyphs").className).toContain("flex-row-reverse");
  });

  it("and a top to bottom one in a column", () => {
    show(key, "ttb");
    expect(screen.getByTestId("ag-passage-glyphs").className).toContain("flex-col");
  });

  it("which is on the passage itself, so changing the language re-lays every page", () => {
    // The symbols are stored in the order they were written, never in
    // the order they are shown, so flipping the setting is enough.
    show(key, "rtl");
    expect(screen.getByTestId("ag-passage").getAttribute("data-direction")).toBe("rtl");
  });
});
