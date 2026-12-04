// @vitest-environment jsdom
/**
 * Where a floating thing sits, per device.
 *
 * Per device and not on the account, because dragging the hotbar on a
 * phone should not move it on the desktop. The clamping is the part worth
 * pinning: a thing dragged to the right edge of a wide screen and then
 * opened on a narrow one is a thing nobody can reach and nobody can drag
 * back.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { placementOf, savePlacement, clearPlacement, onScreen } from "./devicePlacement";

beforeEach(() => {
  localStorage.clear();
  (window as any).innerWidth = 1000;
  (window as any).innerHeight = 800;
});

describe("remembering where it was put", () => {
  it("gives nothing back until it has been moved", () => {
    expect(placementOf("calendar")).toBeNull();
  });

  it("keeps each thing's place apart from the others", () => {
    savePlacement("calendar", { x: 10, y: 20 });
    savePlacement("hotbar", { x: 30, y: 40 });
    expect(placementOf("calendar")).toEqual({ x: 10, y: 20 });
    expect(placementOf("hotbar")).toEqual({ x: 30, y: 40 });
  });

  it("forgets one on reset without touching the other", () => {
    savePlacement("calendar", { x: 10, y: 20 });
    savePlacement("hotbar", { x: 30, y: 40 });
    clearPlacement("calendar");
    expect(placementOf("calendar")).toBeNull();
    expect(placementOf("hotbar")).toEqual({ x: 30, y: 40 });
  });

  it("gives nothing back rather than throwing on rubbish", () => {
    localStorage.setItem("arcana_placed_calendar", "not json");
    expect(placementOf("calendar")).toBeNull();
    localStorage.setItem("arcana_placed_calendar", '{"x":"left"}');
    expect(placementOf("calendar")).toBeNull();
  });
});

describe("keeping it reachable", () => {
  it("leaves a sensible place alone", () => {
    expect(onScreen({ x: 100, y: 100 }, 300, 60)).toEqual({ x: 100, y: 100 });
  });

  it("pulls one back that is off the right or the bottom", () => {
    expect(onScreen({ x: 950, y: 790 }, 300, 60)).toEqual({ x: 700, y: 740 });
  });

  it("pulls one back that is off the left or the top", () => {
    expect(onScreen({ x: -40, y: -10 }, 300, 60)).toEqual({ x: 0, y: 0 });
  });

  it("copes with something wider than the screen", () => {
    // A phone turned on its side with a wide bar: nought, not a negative.
    expect(onScreen({ x: 50, y: 10 }, 2000, 60)).toEqual({ x: 0, y: 10 });
  });
});
