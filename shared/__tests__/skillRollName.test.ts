/**
 * What a skill's roll button is called.
 *
 * One rule, in one place, because two things have to agree about it: the
 * Skills table looks for a skill's button BY THIS NAME, and whatever makes
 * the button has to use the same name. When they disagree the table finds
 * nothing and shows a bonus with no Roll beside it — a bug whose only
 * symptom is a missing button, which is how the four crafting skills sat
 * unrollable without anyone noticing.
 *
 * They were two copies of the same regex until this existed.
 */
import { describe, it, expect } from "vitest";
import { skillRollName, bonusKey, CA_EXTRA_SKILLS, CA_ATTRS } from "../agnostic/caSkills";

describe("naming a skill from its two values", () => {
  it("prefers the bonus's label, which is the skill's plain name", () => {
    // skill.add writes "Athletics pick" on the number and "Athletics" on the
    // bonus, so the bonus is the one that reads right.
    expect(skillRollName("Athletics pick", "Athletics")).toBe("Athletics");
  });

  it("falls back to the number's label when there is no bonus", () => {
    expect(skillRollName("Athletics pick")).toBe("Athletics");
    expect(skillRollName("Athletics pick", null)).toBe("Athletics");
    expect(skillRollName("Athletics pick", "")).toBe("Athletics");
  });

  it("strips a trailing pick or bonus, whatever its case", () => {
    expect(skillRollName("Blacksmithing pick")).toBe("Blacksmithing");
    expect(skillRollName("Blacksmithing Pick")).toBe("Blacksmithing");
    expect(skillRollName("x", "Blacksmithing bonus")).toBe("Blacksmithing");
    expect(skillRollName("x", "Blacksmithing BONUS")).toBe("Blacksmithing");
  });

  it("leaves a name that merely contains the word alone", () => {
    // "Lockpicking" ends in "picking", not " pick".
    expect(skillRollName("Lockpicking")).toBe("Lockpicking");
    expect(skillRollName("Pickpocketing")).toBe("Pickpocketing");
    // Only at the end, and only after a space.
    expect(skillRollName("Pick a lock")).toBe("Pick a lock");
  });

  it("is steady: naming an already-named skill changes nothing", () => {
    // The repair runs over sheets whose buttons are already right, so this
    // has to be a no-op for them or it would rename what it found.
    for (const name of ["Athletics", "Animal Handling", "Rune Making"]) {
      expect(skillRollName(name, name)).toBe(name);
      expect(skillRollName(skillRollName(name, name))).toBe(name);
    }
  });

  it("gives nothing for nothing, so a nameless value makes no button", () => {
    expect(skillRollName("", "")).toBe("");
    expect(skillRollName("")).toBe("");
  });

  it("names every crafting skill the way its sheet shows it", () => {
    // The four that had a bonus and no Roll. Their bonus carries the plain
    // name, so this is what the table looks for and what the repair makes.
    for (const k of CA_EXTRA_SKILLS) {
      expect(skillRollName(`${k.name} pick`, k.name)).toBe(k.name);
      expect(bonusKey(k.key)).toBe(`${k.key}_bonus`);
      expect(CA_ATTRS.some((a) => a.key === k.parent)).toBe(true);
    }
  });
});
