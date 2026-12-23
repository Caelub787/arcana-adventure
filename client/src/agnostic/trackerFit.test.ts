/**
 * The same party should take the same amount of the screen whatever you are
 * looking at it on.
 *
 * A phone used to get a flat 80% and everything else full size, so on a fold
 * the cover screen showed the whole party and the big screen, the one with
 * more room, made you scroll for it. The cards are sized to the room there
 * actually is now, so five fit either way.
 */
import { describe, it, expect } from "vitest";
import { trackerFit, trackerScale } from "./AgTracker";

/** How many whole cards of this height fit in `room` once shrunk to `fit`. */
const fitted = (room: number, card: number) => {
  const h = card * trackerFit(room, card);
  // Counted rather than divided: a card sized to fit exactly lands on the
  // room to the pixel, and dividing that lands a hair under on a float.
  let n = 0;
  while ((n + 1) * h + n * 8 <= room + 0.001) n++;
  return n;
};

describe("trackerFit", () => {
  it("leaves cards alone when five already fit", () => {
    expect(trackerFit(1000, 100)).toBe(1);
  });

  it("shrinks them when they would overrun", () => {
    expect(trackerFit(500, 150)).toBeLessThan(1);
  });

  it("fits five on a cover screen and on the big one alike", () => {
    const CARD = 155;
    expect(fitted(945, CARD)).toBeGreaterThanOrEqual(5);  // fold, cover screen
    expect(fitted(670, CARD)).toBeGreaterThanOrEqual(5);  // fold, unfolded
    expect(fitted(1400, CARD)).toBeGreaterThanOrEqual(5); // a desktop
  });

  it("never shrinks a card to nothing, however little room there is", () => {
    expect(trackerFit(10, 400)).toBe(0.5);
  });

  it("gives a straight answer when there is nothing to measure", () => {
    expect(trackerFit(0, 100)).toBe(1);
    expect(trackerFit(800, 0)).toBe(1);
    expect(trackerFit(-50, 100)).toBe(1);
  });
});

/**
 * Five cards still fit with the GM's Size turned up, and on a screen that
 * read 0 for a moment as iOS brought the app back.
 */
describe("trackerScale", () => {
  const drawn = (gm: number, room: number, card: number) => card * trackerScale(gm, room, card, true);
  const fiveTall = (h: number) => 5 * h + 4 * 8;

  it("fits five with the Size above 100%", () => {
    // 92px cards (the CA card) at 125%, with 380px to work in, which is
    // about what an iPad leaves under the map's buttons.
    expect(fiveTall(drawn(1.25, 380, 92))).toBeLessThanOrEqual(380 + 0.001);
  });

  it("never makes them bigger than the Size the GM picked", () => {
    expect(trackerScale(0.8, 5000, 92, true)).toBe(0.8);
    expect(trackerScale(1.5, 5000, 92, true)).toBe(1.5);
  });

  it("leaves them alone until the screen has been measured", () => {
    expect(trackerScale(1, 0, 92, false)).toBe(1);
  });

  it("but a measured screen with no room left gets the smallest, not full size", () => {
    expect(trackerScale(1, -40, 92, true)).toBe(0.5);
  });
});

describe("where the tracker sits down the left", () => {
  const src = require("fs").readFileSync(require("path").join(process.cwd(), "client/src/agnostic/AgTracker.tsx"), "utf8");
  const page = require("fs").readFileSync(require("path").join(process.cwd(), "client/src/pages/Campaign.tsx"), "utf8");

  it("takes the status bar back off, since its box already starts below it", () => {
    expect(page).toMatch(/top-\[var\(--sa-t\)\][^\n]*p-4 pointer-events-none/);
    expect(src).toMatch(/left \? `calc\(\$\{top\}px - var\(--sa-t\)\)`/);
  });

  it("counts the GM's design button as part of the row", () => {
    expect(src).toMatch(/designButton = viewer\.isGM && !play \? 32 \+ CARD_GAP : 0/);
  });
});
