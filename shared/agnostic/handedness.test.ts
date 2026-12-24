import { describe, it, expect } from "vitest";
import { guessHandedness, handednessOf, reachAndHandsOf, weaponAttackAttrFormula, WEAPON_HANDEDNESS } from "./caSkills";
import { parseFormula } from "./formula";

const melee = (name: string, kind?: { name?: string; reach?: string; hands?: string }) => guessHandedness({ names: [name, kind?.name], ranged: false, kind });
const ranged = (name: string, kind?: { name?: string; reach?: string; hands?: string }) => guessHandedness({ names: [name, kind?.name], ranged: true, kind });

describe("how a weapon is held", () => {
  it("reads the name", () => {
    expect(melee("Iron Sword")).toBe("One-handed");
    expect(melee("Rusty Dagger")).toBe("One-handed");
    expect(melee("Oak Shield")).toBe("One-handed");
    expect(melee("Greatsword")).toBe("Two-handed");
    expect(melee("Great Axe")).toBe("Two-handed");
    expect(melee("Ash Spear")).toBe("Two-handed");
    expect(melee("Quarterstaff")).toBe("Two-handed");
    expect(melee("Javelin")).toBe("One-handed ranged");
    expect(ranged("Longbow")).toBe("Two-handed ranged");
    expect(ranged("Shortbow")).toBe("Two-handed ranged");
    expect(ranged("Hand Crossbow")).toBe("One-handed ranged");
    expect(ranged("Heavy Crossbow")).toBe("Two-handed ranged");
    expect(ranged("Flintlock Pistol")).toBe("One-handed ranged");
  });
  it("falls back on whether it fires ammunition", () => {
    expect(ranged("Whisper")).toBe("Two-handed ranged");
    expect(melee("Whisper")).toBe("One-handed");
    // A ranged weapon is never taken for a melee one by its name.
    expect(ranged("Spear Launcher")).toBe("Two-handed ranged");
  });
  it("believes a kind that clearly says", () => {
    expect(melee("Sword", { name: "Bastard Sword", reach: "Melee", hands: "Two-handed" })).toBe("Two-handed");
    expect(melee("Thing", { name: "Melee (two-handed)", reach: "Melee", hands: "Two-handed" })).toBe("Two-handed");
    expect(ranged("Thing", { name: "Ranged (one-handed)", reach: "Ranged", hands: "One-handed" })).toBe("One-handed ranged");
    // One-handed is where every kind starts, so it doesn't outweigh the name.
    expect(melee("Greatsword", { name: "Melee (one-handed)", reach: "Melee", hands: "One-handed" })).toBe("Two-handed");
    expect(ranged("Longbow", { name: "Longbow", reach: "Ranged", hands: "One-handed" })).toBe("Two-handed ranged");
  });
  it("turns both ways between the box and a kind's reach and hands", () => {
    for (const h of WEAPON_HANDEDNESS) {
      const { reach, hands } = reachAndHandsOf(h);
      expect(handednessOf(reach, hands)).toBe(h);
    }
  });
  it("has a formula that parses", () => {
    expect(() => parseFormula(weaponAttackAttrFormula())).not.toThrow();
  });
});
