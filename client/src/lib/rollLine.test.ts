/**
 * Pulling a roll line apart for the log, where the total goes in the middle
 * and the working folds away under it.
 *
 * Rolls reach the chat as text, in more than one shape: the dice roller
 * writes one line, C.A.'s own rolls run to two with the attribute on the
 * second. Both have to come apart the same way.
 */
import { describe, it, expect } from "vitest";
import { splitRollLine } from "@/lib/rollLine";

describe("splitRollLine", () => {
  it("splits a plain dice roll", () => {
    expect(splitRollLine("D20: 14 = 14")).toEqual({ name: "D20", working: "14" });
  });

  it("keeps the purpose and the dice in the name and the working", () => {
    expect(splitRollLine("D20 Acrobatics: 14 (14, 9) + 6 = 20"))
      .toEqual({ name: "D20 Acrobatics", working: "14 (14, 9) + 6" });
  });

  it("handles advantage", () => {
    expect(splitRollLine("D20 [ADV] Save: 18 (18, 3) = 18"))
      .toEqual({ name: "D20 [ADV] Save", working: "18 (18, 3)" });
  });

  it("splits a C.A. roll that runs to two lines", () => {
    const { name, working } = splitRollLine("Acrobatics: 1d10[6] + 6\nAcrobatics (FIN) = 12");
    expect(name).toBe("Acrobatics");
    expect(working).toBe("1d10[6] + 6\nAcrobatics (FIN)");
  });

  it("does not take a colon from the second line as the name", () => {
    const { name } = splitRollLine("Attack\nWeapon: 1d8 + 2 = 9");
    expect(name).toBe("");
  });

  it("copes with a negative total", () => {
    expect(splitRollLine("Luck: 1d4 - 7 = -4")).toEqual({ name: "Luck", working: "1d4 - 7" });
  });

  it("never leaves the panel empty", () => {
    // Nothing but a name and a total: the working falls back to the line.
    expect(splitRollLine("Initiative: 12").working).toBeTruthy();
    expect(splitRollLine("").working).toBe("");
    expect(splitRollLine("just some words").working).toBe("just some words");
  });

  it("is not upset by text that is not a roll at all", () => {
    const { name, working } = splitRollLine("Reed spent 5 energy from Austin (Energy: 10 → 5)");
    expect(name).toBe("Reed spent 5 energy from Austin (Energy");
    expect(working).toBeTruthy();
  });
});
