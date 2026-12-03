/**
 * How much of a floating panel's edge grabs you.
 *
 * A scrollbar lives just inside the right edge and is about a dozen pixels
 * wide, so a six-pixel resize strip over it meant reaching for the scrollbar
 * and starting a resize instead — every time, because the scrollbar is where
 * your hand goes.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";

const source = readFileSync(new URL("./floating-panel.tsx", import.meta.url), "utf8");
const sizes = source.slice(source.indexOf("const cornerSize"), source.indexOf("const cornerSize") + 1400);
const num = (name: string) => Number(new RegExp(`const ${name} = (\\d+)`).exec(sizes)?.[1]);

describe("the resize edges", () => {
  it("leaves the sides thinner than a scrollbar", () => {
    // Narrower than the narrowest scrollbar anybody ships, so the bar wins
    // by default and the edge has to be aimed for.
    expect(num("sideThickness")).toBeGreaterThan(0);
    expect(num("sideThickness")).toBeLessThanOrEqual(4);
  });

  it("keeps the top and bottom as they were, where nothing competes", () => {
    expect(num("edgeThickness")).toBeGreaterThanOrEqual(6);
  });

  it("makes the corner the one you aim for", () => {
    // The sides got harder to hit, so something has to get easier.
    expect(num("grabCorner")).toBeGreaterThan(num("cornerSize"));
    expect(num("grabCorner")).toBeGreaterThanOrEqual(16);
  });

  it("uses the thin strip on both sides and nowhere else", () => {
    const handles = source.slice(source.indexOf("{!isMinimized && resizable &&"));
    const sides = handles.match(/width: sideThickness/g) ?? [];
    expect(sides.length).toBe(2);
    expect(handles).toContain("height: edgeThickness");
  });

  it("marks the corner, since a thin edge is no longer discoverable", () => {
    const handles = source.slice(source.indexOf("cursor-se-resize"));
    expect(handles.slice(0, 900)).toContain("<svg");
  });

  it("doesn't let the side strips run into the big corner", () => {
    // Overlapping handles means the one declared last wins, which would be
    // the side — and the corner would be unreachable along its own height.
    const handles = source.slice(source.indexOf("{!isMinimized && resizable &&"));
    expect((handles.match(/bottom: grabCorner/g) ?? []).length).toBe(2);
    expect(handles).toContain("right: grabCorner");
  });
});
