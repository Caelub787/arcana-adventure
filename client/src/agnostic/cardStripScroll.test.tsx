// @vitest-environment jsdom
/**
 * Scrolling the player tracker with an iPad's trackpad jerked the cards and
 * zoomed the map behind them: the gap between two cards let the scroll
 * through to the map, and Safari's snapping fought the trackpad. The strip
 * now takes every wheel over it, moves by what the trackpad says, and comes
 * to rest on a whole card.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook } from "@testing-library/react";
import { SETTLE_MS, useCardStripScroll, wheelAlong, wholeCardAt } from "./cardStripScroll";
import { readFileSync } from "fs";
import { join } from "path";

describe("how far a wheel moves the strip", () => {
  it("goes by the up and down part for a strip running up and down", () => {
    expect(wheelAlong({ deltaX: 0, deltaY: 12, deltaMode: 0 }, true, 300)).toBe(12);
    expect(wheelAlong({ deltaX: 2, deltaY: -9, deltaMode: 0 }, true, 300)).toBe(-9);
  });

  it("takes whichever way a crooked trackpad swipe mostly went", () => {
    expect(wheelAlong({ deltaX: 14, deltaY: 3, deltaMode: 0 }, true, 300)).toBe(14);
    expect(wheelAlong({ deltaX: 3, deltaY: 14, deltaMode: 0 }, false, 300)).toBe(14);
  });

  it("turns a wheel that counts in lines or pages into pixels", () => {
    expect(wheelAlong({ deltaX: 0, deltaY: 3, deltaMode: 1 }, true, 300)).toBe(48);
    expect(wheelAlong({ deltaX: 0, deltaY: 1, deltaMode: 2 }, true, 300)).toBe(300);
  });
});

describe("where it comes to rest", () => {
  it("is the nearest whole card", () => {
    expect(wholeCardAt(30, 77, 308)).toBe(0);
    expect(wholeCardAt(40, 77, 308)).toBe(77);
    expect(wholeCardAt(150, 77, 308)).toBe(154);
  });

  it("never past either end", () => {
    expect(wholeCardAt(-20, 77, 308)).toBe(0);
    expect(wholeCardAt(330, 77, 308)).toBe(308);
    expect(wholeCardAt(30, 77, 0)).toBe(0);
  });

  it("stays put when it doesn't know a card's size yet", () => {
    expect(wholeCardAt(33, 0, 308)).toBe(33);
  });
});

/** A strip 308px taller inside than out, as jsdom does no layout of its own. */
function strip() {
  const el = document.createElement("div");
  let top = 0;
  Object.defineProperty(el, "scrollTop", { configurable: true, get: () => top, set: (v: number) => { top = Math.max(0, Math.min(308, v)); } });
  Object.defineProperty(el, "scrollHeight", { configurable: true, get: () => 693 });
  Object.defineProperty(el, "clientHeight", { configurable: true, get: () => 385 });
  (el as any).scrollTo = vi.fn((o: ScrollToOptions) => { if (o.top !== undefined) el.scrollTop = o.top; });
  document.body.appendChild(el);
  return el;
}
const wheel = (el: HTMLElement, deltaY: number, extra: Partial<WheelEventInit> = {}) => {
  const e = new WheelEvent("wheel", { deltaY, cancelable: true, bubbles: true, ...extra });
  el.dispatchEvent(e);
  return e;
};
function hooked(el: HTMLDivElement, step = 77) {
  const ref = { current: null as HTMLDivElement | null };
  const h = renderHook(() => useCardStripScroll(ref, true, step));
  h.result.current(el);
  h.rerender();
  return { ref, h };
}

describe("the strip with a trackpad", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; });

  it("keeps every wheel over it from reaching the map or the page", () => {
    const el = strip();
    hooked(el);
    expect(wheel(el, 10).defaultPrevented).toBe(true);
  });

  it("moves by exactly what the trackpad says while it is moving", () => {
    const el = strip();
    hooked(el);
    for (let i = 0; i < 5; i++) wheel(el, 10);
    expect(el.scrollTop).toBe(50);
    expect((el as any).scrollTo).not.toHaveBeenCalled();
  });

  it("comes to rest on a whole card once the scrolling stops", () => {
    const el = strip();
    hooked(el);
    for (let i = 0; i < 5; i++) wheel(el, 10);
    vi.advanceTimersByTime(SETTLE_MS + 10);
    expect((el as any).scrollTo).toHaveBeenCalledWith({ top: 77, behavior: "smooth" });
    expect(el.scrollTop).toBe(77);
  });

  it("doesn't scroll for a pinch, and doesn't let it zoom the page either", () => {
    const el = strip();
    hooked(el);
    const e = wheel(el, 30, { ctrlKey: true });
    expect(e.defaultPrevented).toBe(true);
    expect(el.scrollTop).toBe(0);
  });

  it("keeps the ref pointing at the strip for whoever else needs it", () => {
    const el = strip();
    const { ref } = hooked(el);
    expect(ref.current).toBe(el);
  });

  it("reads the size of a card from a ref when it is only worked out later", () => {
    const el = strip();
    const ref = { current: null as HTMLDivElement | null };
    const step = { current: 0 };
    const h = renderHook(() => useCardStripScroll(ref, true, step));
    h.result.current(el);
    h.rerender();
    step.current = 100;
    wheel(el, 60);
    vi.advanceTimersByTime(SETTLE_MS + 10);
    expect(el.scrollTop).toBe(100);
  });
});

describe("the strip with a finger", () => {
  beforeEach(() => { vi.useFakeTimers(); });
  afterEach(() => { vi.useRealTimers(); document.body.innerHTML = ""; });

  it("waits for the finger to let go before settling", () => {
    const el = strip();
    hooked(el);
    el.dispatchEvent(new Event("touchstart"));
    el.scrollTop = 120;
    el.dispatchEvent(new Event("scroll"));
    vi.advanceTimersByTime(SETTLE_MS * 3);
    expect((el as any).scrollTo).not.toHaveBeenCalled();
    el.dispatchEvent(new Event("touchend"));
    vi.advanceTimersByTime(SETTLE_MS + 10);
    expect(el.scrollTop).toBe(154);
  });
});

describe("in the tracker", () => {
  const src = readFileSync(join(process.cwd(), "client/src/agnostic/AgTracker.tsx"), "utf8");
  const strip = src.slice(src.indexOf('data-testid="ag-tracker-strip"') - 200, src.indexOf('data-testid="ag-tracker-strip"') + 400);

  it("the strip catches the pointer itself, so a scroll over a gap doesn't reach the map", () => {
    expect(strip).toMatch(/pointer-events-auto/);
    expect(strip).toMatch(/ref=\{bindStrip\}/);
  });

  it("leaves snapping off, which Safari fights a trackpad over", () => {
    expect(src).not.toMatch(/snap-mandatory|snap-start/);
  });
});

describe("the map's left buttons and the tracker under them", () => {
  const src = readFileSync(join(process.cwd(), "client/src/components/game/GameComponents.tsx"), "utf8");
  const at = src.indexOf("const leftToolbarColumnRef");
  const block = src.slice(at, src.indexOf("}, [", at) + 80);

  it("says where the column ends again whenever it moves, not only when it changes size", () => {
    expect(block).toMatch(/\}, \[onLeftToolbarBottomChange, selectionToolsTop\]\)/);
    expect(block).toMatch(/addEventListener\('resize', report\)/);
  });
});
