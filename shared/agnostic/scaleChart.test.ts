/**
 * The energy chart, and the cost following the die when the die changes.
 *
 * The chart the game runs on is 20 for a d6, 25 for a d8, and five more for
 * every two faces after that. These pin that down, and pin down the one
 * thing that makes it safe to apply on its own: a number the GM typed is
 * never moved.
 */
import { describe, it, expect } from "vitest";
import { defaultScaleStep, scaleFollowsDie, dieChange, scaleCost } from "./types";

const roll = (die: string, step?: string) => ({ die, scale: step === undefined ? undefined : { step, pay: "energy" } });

describe("the energy chart", () => {
  it("is the one that was asked for", () => {
    expect(defaultScaleStep(4)).toBe(15);
    expect(defaultScaleStep(6)).toBe(20);
    expect(defaultScaleStep(8)).toBe(25);
    expect(defaultScaleStep(10)).toBe(30);
    expect(defaultScaleStep(12)).toBe(35);
    expect(defaultScaleStep(20)).toBe(55);
  });

  it("goes up five for every two faces, the whole way", () => {
    for (const d of [4, 6, 8, 10, 12, 20]) {
      expect(defaultScaleStep(d + 2) - defaultScaleStep(d)).toBe(5);
    }
  });
});

describe("is the cost the chart's or the GM's", () => {
  it("knows the chart's own number", () => {
    expect(scaleFollowsDie(roll("8", "25"))).toBe(true);
    expect(scaleFollowsDie(roll("12", "35"))).toBe(true);
  });

  it("knows a number somebody typed", () => {
    expect(scaleFollowsDie(roll("8", "40"))).toBe(false);
    expect(scaleFollowsDie(roll("8", "0"))).toBe(false);
  });

  it("says no when there is no Damage Die at all", () => {
    expect(scaleFollowsDie(roll("8"))).toBe(false);
  });

  it("says no for a die taken off the roller, which has no one size", () => {
    expect(scaleFollowsDie(roll("@owner.might_die", "25"))).toBe(false);
  });
});

describe("swapping the die", () => {
  it("brings a chart cost along with it", () => {
    expect(dieChange(roll("6", "20"), "12")).toEqual({ die: "12", scale: { step: "35", pay: "energy" } });
    expect(dieChange(roll("12", "35"), "6")).toEqual({ die: "6", scale: { step: "20", pay: "energy" } });
  });

  it("leaves the GM's own number exactly where they put it", () => {
    expect(dieChange(roll("8", "40"), "12")).toEqual({ die: "12" });
  });

  it("keeps what the cost is paid from", () => {
    const out = dieChange({ die: "6", scale: { step: "20", pay: "focus" } }, "10");
    expect(out.scale).toEqual({ step: "30", pay: "focus" });
  });

  it("changes nothing but the die when there is no Damage Die", () => {
    expect(dieChange(roll("6"), "10")).toEqual({ die: "10" });
  });

  it("leaves the cost alone when swapping to a die off the roller", () => {
    expect(dieChange(roll("6", "20"), "@owner.might_die")).toEqual({ die: "@owner.might_die" });
  });

  it("is steady: swapping away and back lands where it started", () => {
    const start = roll("8", "25");
    const there = dieChange(start, "12");
    const back = dieChange({ die: there.die, scale: there.scale }, "8");
    expect(back).toEqual({ die: "8", scale: { step: "25", pay: "energy" } });
  });

  it("puts a GM back on the chart once they type the chart's number", () => {
    // 40 on a d8 is theirs, so a swap leaves it; typing 25 puts it back on
    // the chart and the next swap follows again.
    expect(dieChange(roll("8", "40"), "10")).toEqual({ die: "10" });
    expect(dieChange(roll("8", "25"), "10")).toEqual({ die: "10", scale: { step: "30", pay: "energy" } });
  });
});

describe("what the extra dice actually cost", () => {
  it("charges more for each one after the first", () => {
    // A d8 weapon: one extra die 25, two 75, three 150.
    expect(scaleCost(defaultScaleStep(8), 1)).toBe(25);
    expect(scaleCost(defaultScaleStep(8), 2)).toBe(75);
    expect(scaleCost(defaultScaleStep(8), 3)).toBe(150);
  });

  it("costs more on a bigger die at every number of extras", () => {
    for (const extra of [1, 2, 3, 5]) {
      expect(scaleCost(defaultScaleStep(12), extra)).toBeGreaterThan(scaleCost(defaultScaleStep(6), extra));
    }
  });
});
