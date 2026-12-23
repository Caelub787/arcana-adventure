// @vitest-environment jsdom
/**
 * An iPad that came back from the background as a phone.
 *
 * iOS relaunches a home-screen app it dropped while it was in the
 * background, and for a moment the window reads 0 wide. The check behind
 * "open sheets full-screen" was made right then, took 0 as a phone, and
 * nothing ever looked again, so every sheet opened full-screen on a tablet.
 */
import { describe, it, expect, afterEach, vi } from "vitest";
import { renderHook, act } from "@testing-library/react";

const size = (w: number, h: number) => {
  Object.defineProperty(window, "innerWidth", { configurable: true, value: w });
  Object.defineProperty(window, "innerHeight", { configurable: true, value: h });
};
const touch = (on: boolean) => {
  window.matchMedia = ((q: string) => ({
    matches: on && q.includes("coarse"), media: q, addEventListener() {}, removeEventListener() {},
  })) as any;
};
const load = async () => { vi.resetModules(); return import("./floating-panel"); };

afterEach(() => { vi.useRealTimers(); });

describe("the phone check on a tablet", () => {
  it("does not call a 0 wide window a phone", async () => {
    touch(true); size(0, 0);
    const m = await load();
    expect(m.isPhoneScreen()).toBe(false);
  });

  it("what the sheet windows read is not stuck on 'phone' from a bad first read", async () => {
    // Without even a resize: the size goes from 0 to real, and the
    // windows have to find out.
    vi.useFakeTimers();
    touch(true); size(0, 0);
    const m = await load();
    const h = renderHook(() => m.usePhoneScreen());
    size(1180, 820);
    act(() => { vi.advanceTimersByTime(1100); });
    expect(h.result.current).toBe(false);
  });

  it("and is looked at again when the app comes back from the background", async () => {
    touch(true); size(1180, 820);
    const m = await load();
    const h = renderHook(() => m.usePhoneScreen());
    expect(h.result.current).toBe(false);
    size(390, 844);
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(h.result.current).toBe(true);
  });

  it("still knows a real phone, either way up", async () => {
    touch(true); size(390, 844);
    expect((await load()).isPhoneScreen()).toBe(true);
    size(844, 390);
    expect((await load()).isPhoneScreen()).toBe(true);
  });

  it("and keeps floating panels on a tablet with a keyboard and trackpad", async () => {
    touch(false); size(1376, 1032);
    expect((await load()).isPhoneScreen()).toBe(false);
  });

  it("ignores a size read while the app is in the background", async () => {
    // Tab out: iPadOS shrinks the app for its snapshot. Tab back in: the
    // size is right again, with no resize event to say so.
    touch(true); size(1180, 820);
    const m = await load();
    const h = renderHook(() => m.usePhoneScreen());
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "hidden" });
    size(390, 500);
    act(() => { window.dispatchEvent(new Event("resize")); });
    expect(h.result.current).toBe(false);
    size(1180, 820);
    Object.defineProperty(document, "visibilityState", { configurable: true, value: "visible" });
    act(() => { document.dispatchEvent(new Event("visibilitychange")); });
    expect(h.result.current).toBe(false);
  });
});
