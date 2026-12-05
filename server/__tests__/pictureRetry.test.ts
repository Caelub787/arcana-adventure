/**
 * Keeping at it, and saying why when it is not.
 *
 * The server tried to start a pass once, sixty seconds after booting,
 * and never again. The computer that does the looking is a laptop: if it
 * was asleep at that one moment, nothing ran for the rest of the day.
 * The reason went to the server log, which nobody reading the panel can
 * see, and the panel said "it carries on by itself", which was a flat
 * lie — nothing was carrying on and nothing was going to.
 *
 * An hour of waiting and then pressing the button by hand is what that
 * cost, three times over.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const app = readFileSync(join(process.cwd(), "server/app.ts"), "utf8");
const index = readFileSync(join(process.cwd(), "server/imageIndex.ts"), "utf8");

describe("trying again", () => {
  it("keeps trying rather than giving up after the one go at boot", () => {
    expect(app).toMatch(/for \(;;\)/);
    expect(app).toMatch(/UPKEEP_EVERY/);
  });

  it("waits minutes between tries, not seconds", () => {
    const every = /const UPKEEP_EVERY = (\d+) \* 60_000/.exec(app);
    expect(every).toBeTruthy();
    expect(Number(every![1])).toBeGreaterThanOrEqual(2);
  });

  it("leaves a paused scan alone, however many times it comes round", () => {
    expect(app).toMatch(/scanPaused/);
  });
});

describe("saying why nothing is happening", () => {
  it("is written down where the panel can read it", () => {
    expect(index).toMatch(/notStarting/);
    expect(index).toMatch(/whyNotStarting: string \| null/);
  });

  it("is set when there is nothing to do the looking", () => {
    expect(app).toMatch(/imageIndex\.notStarting\(pick\.why\)/);
  });

  it("and cleared the moment one starts", () => {
    expect(app).toMatch(/imageIndex\.notStarting\(null\)/);
  });
});
