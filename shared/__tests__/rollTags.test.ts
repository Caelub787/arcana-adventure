/**
 * Which rolls a trait helps or hinders, and how several of them add up.
 *
 * The matching has to be exact in both directions: a rule that fires on the
 * wrong roll hands out advantage nobody earned, and one that doesn't fire
 * makes a trait look broken. The stacking has to cancel, because a character
 * with two helpful traits and one hindering one is ordinary.
 */
import { describe, it, expect } from "vitest";
import {
  weaponTags, skillTags, saveTags, ruleMatches, netMode, isRollRule, ruleChoices, ruleName, weaponTypeTag,
} from "../agnostic/rollTags";

/** A kind of weapon, as its sheet would report it. */
const kind = (id: string, reach: string, hands: string) => ({ id, reach, hands });

describe("what a weapon answers to", () => {
  it("answers to its own kind, and to the broader kinds it belongs to", () => {
    // "advantage with any melee weapon" and "with any one-handed weapon" are
    // both things a GM will write, so a weapon has to answer to both.
    expect(weaponTags(kind("k1", "Melee", "One-handed")).sort())
      .toEqual(["weapon:#k1", "weapon:*", "weapon:1h", "weapon:melee"].sort());
    expect(weaponTags(kind("k2", "Ranged", "Two-handed")).sort())
      .toEqual(["weapon:#k2", "weapon:*", "weapon:2h", "weapon:ranged"].sort());
  });

  it("names the kind by its sheet rather than its name", () => {
    // A GM renaming Longsword to Arming Sword must not quietly stop every
    // rule about it from firing, and a name is the thing they change.
    expect(weaponTypeTag("k1")).toBe("weapon:#k1");
    expect(weaponTags(kind("k1", "Melee", "One-handed"))).toContain("weapon:#k1");
  });

  it("still answers to any-weapon when the kind says nothing about itself", () => {
    expect(weaponTags({ id: "k3" })).toEqual(["weapon:#k3", "weapon:*"]);
  });

  it("falls back to any-weapon for a weapon of no kind at all", () => {
    // A weapon whose box is blank, or names a kind that has been deleted.
    expect(weaponTags(null)).toEqual(["weapon:*"]);
  });

  it("reads the hands however the sheet words it", () => {
    expect(weaponTags(kind("k", "Melee", "Two-handed"))).toContain("weapon:2h");
    expect(weaponTags(kind("k", "Melee", "One-handed"))).toContain("weapon:1h");
  });
});

describe("matching a rule to a roll", () => {
  const melee1h = weaponTags(kind("longsword", "Melee", "One-handed"));

  it("fires on the kind it names", () => {
    expect(ruleMatches("weapon:#longsword", melee1h)).toBe(true);
    expect(ruleMatches("weapon:melee", melee1h)).toBe(true);
    expect(ruleMatches("weapon:1h", melee1h)).toBe(true);
    expect(ruleMatches("weapon:*", melee1h)).toBe(true);
  });

  it("does not fire on a kind it doesn't", () => {
    expect(ruleMatches("weapon:ranged", melee1h)).toBe(false);
    expect(ruleMatches("weapon:2h", melee1h)).toBe(false);
    expect(ruleMatches("weapon:#shortbow", melee1h)).toBe(false);
  });

  it("keeps the kinds apart", () => {
    // A rule about skills must never fire on a weapon, however it is written.
    expect(ruleMatches("skill:*", melee1h)).toBe(false);
    expect(ruleMatches("save:*", melee1h)).toBe(false);
    expect(ruleMatches("weapon:*", skillTags("athletics"))).toBe(false);
    expect(ruleMatches("skill:*", saveTags("might"))).toBe(false);
  });

  it("tells one skill from another, and one save from another", () => {
    expect(ruleMatches("skill:athletics", skillTags("athletics"))).toBe(true);
    expect(ruleMatches("skill:stealth", skillTags("athletics"))).toBe(false);
    expect(ruleMatches("save:might", saveTags("might"))).toBe(true);
    expect(ruleMatches("save:will", saveTags("might"))).toBe(false);
  });

  it("fires on nothing when the rule is empty", () => {
    expect(ruleMatches("", melee1h)).toBe(false);
    expect(ruleMatches("   ", melee1h)).toBe(false);
  });

  it("matches a roll that is two things at once", () => {
    // A thrown dagger's attack is a weapon roll that adds a skill.
    const both = [...weaponTags(kind("dagger", "Melee", "One-handed")), ...skillTags("athletics")];
    expect(ruleMatches("weapon:melee", both)).toBe(true);
    expect(ruleMatches("skill:athletics", both)).toBe(true);
  });
});

describe("adding the rules up", () => {
  const rule = (op: string, selector: string, label: string | null = "A trait") => ({ op, selector, label });
  const tags = weaponTags(kind("longsword", "Melee", "One-handed"));

  it("gives advantage for one helpful rule", () => {
    const out = netMode([rule("adv", "weapon:melee")], tags, null);
    expect(out.mode).toBe("adv");
    expect(out.why.join(" ")).toContain("A trait");
  });

  it("gives disadvantage for one hindering rule", () => {
    expect(netMode([rule("dis", "weapon:*")], tags, null).mode).toBe("dis");
  });

  it("cancels one against the other", () => {
    const out = netMode([rule("adv", "weapon:melee", "Duellist"), rule("dis", "weapon:*", "Cursed")], tags, null);
    expect(out.mode).toBe(null);
    // And says so, rather than quietly ignoring both.
    expect(out.why).toContain("they cancel");
    expect(out.why.join(" ")).toContain("Duellist");
    expect(out.why.join(" ")).toContain("Cursed");
  });

  it("does not stack past advantage, which is how advantage works", () => {
    expect(netMode([rule("adv", "weapon:melee"), rule("adv", "weapon:*")], tags, null).mode).toBe("adv");
  });

  it("outweighs: two helps and one hindrance is still advantage", () => {
    const out = netMode([rule("adv", "weapon:melee"), rule("adv", "weapon:1h"), rule("dis", "weapon:*")], tags, null);
    expect(out.mode).toBe("adv");
  });

  it("counts what the roller asked for as one more of the same", () => {
    expect(netMode([], tags, "adv").mode).toBe("adv");
    expect(netMode([], tags, "dis").mode).toBe("dis");
    // Asked for advantage, but a trait hinders this roll: they cancel.
    expect(netMode([rule("dis", "weapon:*")], tags, "adv").mode).toBe(null);
    // And the working will say why, rather than the press seeming ignored.
    expect(netMode([rule("dis", "weapon:*")], tags, "adv").why.join(" ")).toContain("asked for");
  });

  it("leaves a roll alone when nothing fits it", () => {
    const out = netMode([rule("adv", "skill:athletics"), rule("dis", "save:might")], tags, null);
    expect(out.mode).toBe(null);
    expect(out.why).toEqual([]);   // nothing to say, so nothing is said
  });

  it("ignores an ordinary effect on a value", () => {
    // Modifiers that add to a number share the same store; they are not rules.
    expect(netMode([rule("add", "weapon:*")], tags, null).mode).toBe(null);
    expect(isRollRule("add")).toBe(false);
    expect(isRollRule("multiply")).toBe(false);
    expect(isRollRule("adv")).toBe(true);
    expect(isRollRule("dis")).toBe(true);
  });
});

describe("what a GM is offered", () => {
  const choices = ruleChoices({
    weaponTypes: [{ id: "longsword", name: "Longsword" }, { id: "shortbow", name: "Shortbow" }],
    skills: [{ key: "athletics", name: "Athletics" }, { key: "stealth", name: "Stealth" }],
    saves: [{ key: "might", name: "Might Saving Throw" }],
  });

  it("offers the broad kinds as well as each one", () => {
    const ids = choices.map((c) => c.id);
    expect(ids).toContain("weapon:*");
    expect(ids).toContain("weapon:melee");
    expect(ids).toContain("weapon:#longsword");
    expect(ids).toContain("skill:*");
    expect(ids).toContain("skill:athletics");
    expect(ids).toContain("save:*");
    expect(ids).toContain("save:might");
  });

  it("sorts them into the three kinds, so the chooser can chip them", () => {
    expect(new Set(choices.map((c) => c.group))).toEqual(new Set(["Weapons", "Skills", "Saving throws"]));
  });

  it("offers every one exactly once", () => {
    const ids = choices.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("reads a rule back in words rather than as its selector", () => {
    expect(ruleName("weapon:melee", choices)).toBe("Any melee weapon");
    expect(ruleName("weapon:#longsword", choices)).toBe("Longsword");
    expect(ruleName("skill:athletics", choices)).toBe("Athletics");
    // One nothing answers to shows as itself rather than disappearing.
    expect(ruleName("skill:gone", choices)).toBe("skill:gone");
  });

  it("offers only what the campaign has", () => {
    const bare = ruleChoices({ weaponTypes: [], skills: [], saves: [] });
    expect(bare.some((c) => c.id === "skill:athletics")).toBe(false);
    // The broad kinds are always worth offering, even on an empty campaign.
    expect(bare.some((c) => c.id === "weapon:*")).toBe(true);
  });
});
