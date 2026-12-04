/**
 * The strip along the top, and the corner it has to stay out of.
 *
 * It is centred on the window; the panel tabs are pinned to the right. On a
 * tablet the two met in the middle and the end of the strip disappeared
 * under the tabs, which is the kind of thing that only shows up on somebody
 * else's screen. So the strip measures the gap, and these are the sums it
 * does, plus a check that the thing it measures is still there to measure.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { slideLeftBy } from "./CalendarTracker";

/** Where the strip ends up, as a left and right edge. */
const edges = (vw: number, width: number, tabsLeft: number) => {
  const x = (vw - width) / 2 - slideLeftBy(vw, width, tabsLeft);
  return { left: x, right: x + width };
};

describe("sliding clear of the panel tabs", () => {
  it("leaves the strip centred when there is room", () => {
    expect(slideLeftBy(1920, 291, 1560)).toBe(0);
  });

  it("pushes it off the tabs when there isn't", () => {
    // The report: about 1200 across, seven tabs, the strip running under them.
    const { right } = edges(1197, 291, 825);
    expect(right).toBeLessThanOrEqual(825 - 8);
  });

  it("clears them at every width a tablet might be", () => {
    for (const vw of [780, 820, 900, 1024, 1180, 1366, 1600]) {
      // The tabs are 356 wide, pinned 16 from the right.
      const tabsLeft = vw - 16 - 356;
      const { left, right } = edges(vw, 291, tabsLeft);
      expect(right, `${vw} wide`).toBeLessThanOrEqual(tabsLeft - 8 + 1e-9);
      expect(left, `${vw} wide`).toBeGreaterThanOrEqual(72 - 1e-9);
    }
  });

  it("stops at the left column rather than sliding under it", () => {
    // Tabs so wide there is no gap left: it goes as far as it can and no
    // further, because disappearing under the other corner is no better.
    const { left } = edges(900, 291, 100);
    expect(left).toBeCloseTo(72, 6);
  });

  it("never pushes it right", () => {
    expect(slideLeftBy(1920, 291, 1900)).toBe(0);
    expect(slideLeftBy(1920, 291, 99999)).toBe(0);
  });

  it("does nothing on a screen too small to slide on", () => {
    // Narrower than the strip plus the column: no amount of sliding helps,
    // and jamming it against the left edge would only hide the clock.
    expect(slideLeftBy(300, 291, 200)).toBe(0);
  });
});

describe("the thing it measures", () => {
  const campaign = readFileSync(new URL("../../pages/Campaign.tsx", import.meta.url), "utf8");
  const tracker = readFileSync(new URL("./CalendarTracker.tsx", import.meta.url), "utf8");

  it("is still on the tab row", () => {
    // Renaming it in one file and not the other costs nothing at build time
    // and silently puts the strip back under the tabs.
    const looked = /querySelector\('\[data-testid="([a-z-]+)"\]'\)/.exec(tracker)?.[1];
    expect(looked, "the tracker stopped measuring anything").toBeTruthy();
    expect(campaign, `Campaign.tsx has no ${looked}`).toContain(`data-testid="${looked}"`);
  });

  it("is on the row itself, not on one of the buttons", () => {
    // The left edge of a single button is no use: the strip would slide to
    // clear one tab and still sit under the other six.
    const at = campaign.indexOf('data-testid="panel-tabs"');
    expect(at).toBeGreaterThan(0);
    expect(campaign.slice(Math.max(0, at - 400), at)).toMatch(/flex gap-2/);
  });
});
