import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { viewportShortfall, isIosHomeScreenApp } from "./viewportShortfall";

// An 11-inch iPad as iOS describes it: the screen upright, 820 x 1180.
const ipad = (o: { w: number; h: number; standalone?: boolean; ua?: string; touch?: number; displayMode?: boolean }) => ({
  innerWidth: o.w,
  innerHeight: o.h,
  screen: { width: 820, height: 1180 },
  navigator: {
    standalone: o.standalone,
    userAgent: o.ua ?? "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/26.0 Safari/605.1.15",
    maxTouchPoints: o.touch ?? 5,
  },
  matchMedia: () => ({ matches: !!o.displayMode }),
});

describe("viewportShortfall", () => {
  it("is the missing status bar when a home screen app opens short", () => {
    expect(viewportShortfall(ipad({ w: 1180, h: 796, standalone: true }), 24)).toBe(24);
  });

  it("is nothing once iOS has the size right, after a trip out and back", () => {
    expect(viewportShortfall(ipad({ w: 1180, h: 820, standalone: true }), 24)).toBe(0);
  });

  it("works held upright too", () => {
    expect(viewportShortfall(ipad({ w: 820, h: 1156, standalone: true }), 24)).toBe(24);
    expect(viewportShortfall(ipad({ w: 820, h: 1180, standalone: true }), 24)).toBe(0);
  });

  it("leaves Safari alone: there the bars really do take the room", () => {
    expect(viewportShortfall(ipad({ w: 1180, h: 760 }), 24)).toBe(0);
  });

  it("leaves Split View, Slide Over and Stage Manager windows alone", () => {
    expect(viewportShortfall(ipad({ w: 678, h: 796, standalone: true }), 24)).toBe(0);
  });

  it("leaves an app that isn't drawn under the status bar alone: it starts below it", () => {
    expect(viewportShortfall(ipad({ w: 1180, h: 796, standalone: true }), 0)).toBe(0);
  });

  it("never mistakes more than a status bar for it (a keyboard's bar, say)", () => {
    expect(viewportShortfall(ipad({ w: 1180, h: 760, standalone: true }), 24)).toBe(0);
  });

  it("is nothing while iOS is mid-relaunch and says 0", () => {
    expect(viewportShortfall(ipad({ w: 0, h: 0, standalone: true }), 24)).toBe(0);
  });
});

describe("isIosHomeScreenApp", () => {
  it("knows an iPad web app, even calling itself a Mac", () => {
    expect(isIosHomeScreenApp(ipad({ w: 1180, h: 820, displayMode: true }))).toBe(true);
  });

  it("but not a Mac's own installed web app", () => {
    expect(isIosHomeScreenApp(ipad({ w: 1180, h: 820, displayMode: true, touch: 0 }))).toBe(false);
  });
});

const read = (p: string) => readFileSync(resolve(__dirname, p), "utf8");

describe("wired in", () => {
  it("runs from the start of the app", () => {
    expect(read("../main.tsx")).toMatch(/installViewportShortfallFix\(\);/);
  });

  it("keeps the insets as iOS reports them beside the corrected one", () => {
    const css = read("../index.css");
    expect(css).toMatch(/--sa-t-env: env\(safe-area-inset-top/);
    expect(css).toMatch(/--sa-b-env: env\(safe-area-inset-bottom/);
  });

  it("the tracker counts the missing strip back in and sizes itself in px from the same sums", () => {
    const src = read("../agnostic/AgTracker.tsx");
    expect(src).toMatch(/h: h \? h \+ short : 0/);
    expect(src).toMatch(/const tall = measuredTall > 0 \? `\$\{measuredTall\}px`/);
  });

  it("the tracker shows \"N more\" only when the sums say the cards don't all fit", () => {
    const src = read("../agnostic/AgTracker.tsx");
    expect(src).toMatch(/const after = overflow \? hidden\.after : 0;/);
    expect(src).toMatch(/\{\(gmButton \|\| after > 0 \|\| before > 0\) && \(/);
    expect(src).not.toMatch(/hidden\.after > 0/);
  });
});
