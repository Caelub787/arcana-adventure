/**
 * A floating panel taller than its content is easy. One SHORTER than its
 * content is where this went wrong.
 *
 * The panel is a fixed-height flex column with overflow hidden. Its content
 * area is the flex child that's meant to scroll. A flex child defaults to
 * min-height:auto, which means it will not shrink below its own content, so
 * without min-h-0 it grows straight past the bottom of the panel: the panel
 * clips it, and the content area's overflow-y-auto never fires because the
 * box was never constrained in the first place. What you see is a panel with
 * the end of its content missing and no scrollbar anywhere, which fixes
 * itself for a moment if you resize the window.
 *
 * The Fog of War panel was the first one long enough to show it.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";

const source = readFileSync(new URL("./floating-panel.tsx", import.meta.url), "utf8");

/** The className of every scrolling content area, desktop and phone. */
const contentClasses = [...source.matchAll(/className="([^"]*)"\s*\n\s*data-panel-content/g)].map((m) => m[1]);

describe("the panel's scrolling area", () => {
  it("exists in both the desktop and the phone panel", () => {
    expect(contentClasses.length).toBe(2);
  });

  it("is allowed to shrink, so it actually scrolls", () => {
    for (const cls of contentClasses) {
      expect(cls).toContain("flex-1");
      expect(cls).toContain("min-h-0");
      expect(cls).toContain("overflow-y-auto");
    }
  });

  it("keeps the header out of the shrinking, or the title would squash first", () => {
    expect(source).toMatch(/cursor-grab select-none shrink-0/);
  });

  it("still clips at the panel's rounded edge", () => {
    // The scroll fix only works because the panel itself hides overflow; if
    // that went away the content would spill over the border instead.
    expect(source).toMatch(/rounded-lg shadow-2xl flex flex-col overflow-hidden/);
  });
});
