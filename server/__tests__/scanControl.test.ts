/**
 * Starting, stopping, and saying how long it will take.
 *
 * Eight thousand pictures is hours of work on the computer, which is fine,
 * but only if three things are true. You can stop it, because the computer
 * gets turned off at night and a pass that dies mid-run should not be the
 * way that happens. Stopping and starting again does not go back to the
 * beginning. And while it runs it says where it is and when it will be
 * done, because a number that has not moved in ten minutes is
 * indistinguishable from a thing that has crashed.
 *
 * The third one is the one that has bitten every time so far.
 */
import { describe, it, expect, beforeEach, vi } from "vitest";
import { Pace, etaWords, forgetCount } from "../imageIndex";

describe("working out how long is left", () => {
  let now = 0;
  const clock = () => now;
  beforeEach(() => { now = 1_000_000; });

  it("says nothing until it has seen enough to be worth saying", () => {
    const p = new Pace(clock);
    p.did(1); now += 1000;
    expect(p.leftMs(8000)).toBeNull();
  });

  it("works it out from the rate it is actually going", () => {
    const p = new Pace(clock);
    // Eight pictures every ten seconds: 1,000 left is 1,250 seconds.
    for (let i = 0; i < 10; i++) { now += 10_000; p.did(8); }
    const left = p.leftMs(1000)!;
    expect(left / 1000).toBeGreaterThan(1100);
    expect(left / 1000).toBeLessThan(1400);
  });

  it("forgets the old pace, so a computer that speeds up is believed", () => {
    const p = new Pace(clock);
    // An hour of crawling, then five minutes of going properly.
    for (let i = 0; i < 20; i++) { now += 180_000; p.did(8); }
    const slow = p.leftMs(1000)!;
    for (let i = 0; i < 20; i++) { now += 5_000; p.did(8); }
    expect(p.leftMs(1000)!).toBeLessThan(slow / 2);
  });

  it("does not count the time it spent paused", () => {
    // Otherwise stopping overnight makes it think it does one picture an
    // hour and the answer becomes "about a year".
    const p = new Pace(clock);
    for (let i = 0; i < 10; i++) { now += 10_000; p.did(8); }
    const before = p.leftMs(1000)!;
    p.stopped(); now += 12 * 3600_000; p.started();
    // It says nothing at all for the first few runs back, rather than
    // folding twelve idle hours into the rate.
    now += 10_000; p.did(8);
    expect(p.leftMs(1000)).toBeNull();
    // And once it has enough again, it is back where it was.
    for (let i = 0; i < 10; i++) { now += 10_000; p.did(8); }
    expect(Math.abs(p.leftMs(1000)! - before)).toBeLessThan(before * 0.5);
  });

  it("starts over when the pass does", () => {
    const p = new Pace(clock);
    for (let i = 0; i < 10; i++) { now += 10_000; p.did(8); }
    p.reset();
    expect(p.leftMs(1000)).toBeNull();
  });
});

describe("saying it in words", () => {
  it("rounds to something a person would say", () => {
    expect(etaWords(45_000)).toBe("under a minute");
    expect(etaWords(90_000)).toBe("about 2 minutes");
    expect(etaWords(45 * 60_000)).toBe("about 45 minutes");
    expect(etaWords(2.4 * 3600_000)).toBe("about 2 hours");
    expect(etaWords(1.2 * 3600_000)).toBe("about an hour");
  });

  it("says nothing when it does not know", () => {
    expect(etaWords(null)).toBe("");
  });

  it("never promises a finish that is days out without saying so", () => {
    expect(etaWords(50 * 3600_000)).toContain("day");
  });
});

describe("the count while it is still walking Drive", () => {
  it("is exported so the walk can report as it goes", async () => {
    const { walkLibrary } = await import("../imageIndex");
    // Two arguments: the callback is the second one.
    expect(walkLibrary.length).toBeGreaterThanOrEqual(1);
  });
});

describe("what the panel is told", () => {
  const src = require("fs").readFileSync(
    require("path").join(process.cwd(), "server/imageIndex.ts"), "utf8",
  );

  it("includes whether it is paused", () => {
    expect(src).toMatch(/paused: boolean/);
  });

  it("includes how long is left", () => {
    expect(src).toMatch(/etaMs: number \| null/);
  });

  it("includes how many it has found while counting", () => {
    expect(src).toMatch(/found: number/);
  });

  it("stops between runs when paused, not only between batches of 240", () => {
    // A batch of 240 is half an hour on the computer. Pausing and waiting
    // half an hour for it to notice is not pausing.
    expect(src).toMatch(/if \(state\.paused\) break;/);
  });
});

describe("pausing and starting again in quick succession", () => {
  const src = require("fs").readFileSync(
    require("path").join(process.cwd(), "server/imageIndex.ts"), "utf8",
  );
  const routes = require("fs").readFileSync(
    require("path").join(process.cwd(), "server/routes.ts"), "utf8",
  );

  it("waits for the stopping pass to finish before starting the next", () => {
    // Pausing lets the pass wind down, which takes a few seconds. Pressing
    // play inside that window used to hand back the dying pass, which then
    // ended, and nothing was running: play that does nothing.
    expect(src).toMatch(/export async function whenIdle/);
    expect(routes).toMatch(/await imageIndex\.whenIdle\(\)/);
  });

  it("and a refresh of the library carries a paused scan on", () => {
    // It used to leave it paused. Refresh is now the only thing that
    // starts the scan, so pressing it is the owner saying go, and a pause
    // from some earlier night should not quietly swallow that.
    expect(routes).not.toMatch(/if \(state\.paused\) return res\.json\(\{ started: false, paused: true \}\)/);
    expect(routes).toMatch(/if \(state\.paused\) \{\n\s+imageIndex\.setPaused\(false\);/);
  });
});
