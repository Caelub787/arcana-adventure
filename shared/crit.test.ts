import { describe, it, expect } from "vitest";
import { critOf, critOfDice, critSuffix } from "./crit";

describe("natural 1s and natural highs", () => {
  it("a lone die: 1 is a Crit Fail, its highest face a Crit Success", () => {
    expect(critOf(20, 1)).toBe("fail");
    expect(critOf(20, 20)).toBe("success");
    expect(critOf(20, 19)).toBeUndefined();
    expect(critOf(8, 8)).toBe("success");
    expect(critOf(1, 1)).toBeUndefined();
  });

  it("the only biggest die decides: 1d20 + 1d4 is the d20's", () => {
    expect(critOfDice([{ sides: 20, value: 20 }, { sides: 4, value: 1 }])).toBe("success");
    expect(critOfDice([{ sides: 4, value: 4 }, { sides: 20, value: 1 }])).toBe("fail");
    expect(critOfDice([{ sides: 6, value: 6 }, { sides: 6, value: 6 }])).toBeUndefined();
    expect(critOfDice([])).toBeUndefined();
  });

  it("reads as part of the roll's name", () => {
    expect(`Attack${critSuffix("success")}`).toBe("Attack · Crit Success");
    expect(`Attack${critSuffix("fail")}`).toBe("Attack · Crit Fail");
    expect(`Attack${critSuffix(undefined)}`).toBe("Attack");
  });
});
