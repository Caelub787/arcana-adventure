// @vitest-environment jsdom
/**
 * Centring in the space that is free rather than on the window.
 *
 * On a desktop the middle of the window is the middle of the map, so this
 * does nothing. On a folding phone the left edge is a tool column and a
 * stack of player cards and the right edge is the tab row and often an
 * open side panel, so the middle of the window is underneath one of them.
 *
 * The band matters as much as the sides: the player cards run down the
 * left but start below the calendar, so they are in the hotbar's way and
 * not in the calendar's. Getting that wrong shoves the calendar sideways
 * to clear something that was never near it.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { openSpace, centringShift, centringOn, setCentring } from "./screenFurniture";

const W = 1366;

beforeEach(() => {
  (window as any).innerWidth = W;
  document.body.innerHTML = "";
  localStorage.clear();
});
afterEach(() => { document.body.innerHTML = ""; });

/** A piece of furniture at a known place. jsdom measures nothing itself. */
function furniture(side: "left" | "right", box: { x: number; w: number; top: number; bottom: number }) {
  const el = document.createElement("div");
  el.dataset.edge = side;
  el.getBoundingClientRect = () => ({
    left: box.x, right: box.x + box.w, width: box.w,
    top: box.top, bottom: box.bottom, height: box.bottom - box.top,
    x: box.x, y: box.top, toJSON: () => ({}),
  }) as DOMRect;
  document.body.appendChild(el);
  return el;
}

/** Something centred on the window, of this width, at this height. */
function widget(w: number, top: number, bottom: number) {
  const el = document.createElement("div");
  const x = (W - w) / 2;
  el.getBoundingClientRect = () => ({
    left: x, right: x + w, width: w, top, bottom, height: bottom - top,
    x, y: top, toJSON: () => ({}),
  }) as DOMRect;
  return el;
}

describe("what is free", () => {
  it("is the whole window with nothing in the way", () => {
    expect(openSpace(0, 60)).toEqual({ left: 0, right: W });
  });

  it("stops short of what is pinned to each edge", () => {
    furniture("left", { x: 16, w: 40, top: 0, bottom: 400 });
    furniture("right", { x: 1022, w: 328, top: 0, bottom: 60 });
    expect(openSpace(12, 68)).toEqual({ left: 64, right: 1014 });
  });

  it("ignores furniture that isn't at this height", () => {
    // The player cards: down the left edge, but they start below the
    // calendar. Treating them as in the way shoves it sideways for nothing.
    furniture("left", { x: 16, w: 200, top: 240, bottom: 800 });
    expect(openSpace(12, 68)).toEqual({ left: 0, right: W });
  });

  it("takes the worst of several on the same side", () => {
    furniture("left", { x: 16, w: 40, top: 0, bottom: 400 });
    furniture("left", { x: 16, w: 200, top: 0, bottom: 400 });
    expect(openSpace(0, 100).left).toBe(224);
  });

  it("ignores something with no size, which is something not shown", () => {
    furniture("right", { x: 0, w: 0, top: 0, bottom: 0 });
    expect(openSpace(0, 60)).toEqual({ left: 0, right: W });
  });

  it("gives up rather than returning a sliver", () => {
    // Everything in the way at once, which is a narrow phone. Better
    // centred on the window than squeezed into forty pixels.
    furniture("left", { x: 0, w: 600, top: 0, bottom: 100 });
    furniture("right", { x: 640, w: 700, top: 0, bottom: 100 });
    expect(openSpace(0, 60)).toEqual({ left: 0, right: W });
  });
});

describe("how far to slide", () => {
  it("leaves it on the window's centre when that is clear", () => {
    expect(centringShift(widget(370, 12, 68), false)).toBe(0);
  });

  it("pushes it off the furniture even with the setting off", () => {
    // Always, not optionally: a strip centred on the window on a tablet is
    // what sat under the panel tabs in the first place. The setting is
    // about centring in what is free, not about staying out of the way.
    (window as any).innerWidth = 1024;
    furniture("right", { x: 652, w: 356, top: 0, bottom: 60 });
    const shift = centringShift(widget(370, 12, 68), false);
    const left = (1024 - 370) / 2 + shift;
    expect(left + 370).toBeLessThanOrEqual(652 - 8);
  });

  it("clears the tabs at every width a tablet might be", () => {
    for (const vw of [820, 900, 1024, 1197, 1366, 1600]) {
      (window as any).innerWidth = vw;
      document.body.innerHTML = "";
      const tabsLeft = vw - 16 - 356;
      furniture("right", { x: tabsLeft, w: 356, top: 0, bottom: 60 });
      furniture("left", { x: 16, w: 40, top: 0, bottom: 400 });
      const el = widget(370, 12, 68);
      const shift = centringShift(el, false);
      const left = (vw - 370) / 2 + shift;
      expect(left + 370, `${vw} wide`).toBeLessThanOrEqual(tabsLeft - 8 + 0.01);
      expect(left, `${vw} wide`).toBeGreaterThanOrEqual(0);
    }
  });

  it("does not move when nothing is in the way, on or off", () => {
    expect(centringShift(widget(370, 12, 68), true)).toBe(0);
    expect(centringShift(widget(370, 12, 68), false)).toBe(0);
  });

  it("slides left of a wide right-hand panel", () => {
    furniture("right", { x: 1022, w: 328, top: 0, bottom: 60 });
    // Free space 0..1014, middle 507; the window's middle is 683.
    expect(centringShift(widget(370, 12, 68), true)).toBe(-176);
  });

  it("slides right of a wide left-hand column", () => {
    furniture("left", { x: 0, w: 300, top: 0, bottom: 100 });
    expect(centringShift(widget(370, 12, 68), true)).toBeGreaterThan(0);
  });

  it("never slides so far that it hangs off the edge", () => {
    furniture("right", { x: 200, w: 1166, top: 0, bottom: 100 });
    const shift = centringShift(widget(370, 12, 68), true);
    const left = (W - 370) / 2 + shift;
    expect(left).toBeGreaterThanOrEqual(0);
    expect(left + 370).toBeLessThanOrEqual(W);
  });

  it("does nothing without an element to measure", () => {
    expect(centringShift(null, true)).toBe(0);
  });
});

describe("the switch", () => {
  it("is off until it is turned on", () => {
    expect(centringOn()).toBe(false);
    setCentring(true);
    expect(centringOn()).toBe(true);
    setCentring(false);
    expect(centringOn()).toBe(false);
  });

  it("tells the other one, so both move at once", () => {
    let heard = 0;
    const on = () => { heard++; };
    window.addEventListener("arcana-centring-changed", on);
    setCentring(true);
    window.removeEventListener("arcana-centring-changed", on);
    expect(heard).toBe(1);
  });
});

describe("the furniture is marked up", () => {
  const read = (path: string) => require("fs").readFileSync(new URL(path, import.meta.url), "utf8");

  it("the things down the edges say so", () => {
    // Nothing here holds a list of components. A thing in the way says so
    // with data-edge, and if every one of them loses the attribute this
    // quietly stops doing anything at all, on every screen, forever.
    const files = [
      ["Campaign.tsx", read("../pages/Campaign.tsx")],
      ["GameComponents.tsx", read("../components/game/GameComponents.tsx")],
      ["AgTracker.tsx", read("../agnostic/AgTracker.tsx")],
    ] as const;
    const marked = files.filter(([, src]) => /data-edge/.test(src)).map(([name]) => name);
    expect(marked, "nothing is marked as furniture any more").not.toEqual([]);
    // Both edges, or it can only ever shuffle one way.
    const all = files.map(([, src]) => src).join("");
    expect(all).toMatch(/data-edge="left"/);
    expect(all).toMatch(/data-edge="right"/);
  });

  it("the calendar and the hotbar both read the same switch", () => {
    const cal = read("../components/game/CalendarTracker.tsx");
    const bar = read("../components/game/V3FreeHotbar.tsx");
    expect(cal).toMatch(/useFloatingSpot/);
    expect(bar).toMatch(/centringShift/);
    // One store between them, so turning it on in either moves both.
    expect(bar).toMatch(/from "@\/lib\/screenFurniture"/);
  });
});
