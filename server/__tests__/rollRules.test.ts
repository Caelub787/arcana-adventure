/**
 * Reading a roll for what it is.
 *
 * This is the half that decides whether a trait's rule ever fires. The
 * matching can be perfect and still do nothing if a weapon's attack isn't
 * recognised as a weapon roll, and nothing would say so — the roll would
 * just come out normal. So each signal is pinned here: a weapon by the sheet
 * it sits on, a skill and a saving throw by what the roll adds.
 */
import { describe, it, expect } from "vitest";
import { tagsOfAction, rulesOn, withRollRules } from "../agnostic/rollRules";

let uid = 0;
function world() {
  const notes = new Map<string, any>();
  const fieldsByNote = new Map<string, Map<string, any>>();
  const links = new Map<string, any>();
  const modifiers = new Map<string, any>();
  const s: any = {
    notes, fieldsByNote, links, modifiers,
    linksOf: (id: string) => Array.from(links.values()).filter((l) => l.fromNoteId === id || l.toNoteId === id),
    // Conditions are evaluated against the sheet carrying the rule; a tiny
    // stand-in is enough, since the formulas here are a single value's name.
    computer: () => ({
      evalIn: (noteId: string, expr: string) => ({ value: fieldsByNote.get(noteId)?.get(String(expr).trim())?.value ?? 0 }),
    }),
  };
  const note = (id: string, type: string, extra: any = {}) => {
    notes.set(id, { id, type, name: id, isTemplate: false, ownerIds: [], ...extra });
    if (!fieldsByNote.has(id)) fieldsByNote.set(id, new Map());
    return notes.get(id);
  };
  const field = (noteId: string, key: string, value: any, options: any = {}) =>
    fieldsByNote.get(noteId)!.set(key, { noteId, key, label: key, type: "number", value, options });
  const link = (fromNoteId: string, toNoteId: string, label: string, reverseLabel: string) =>
    links.set(`l${++uid}`, { id: `l${uid}`, fromNoteId, toNoteId, label, reverseLabel });
  /** A kind of weapon: a sheet saying how it reaches and how many hands it takes. */
  const kind = (id: string, reach: string, hands: string) => {
    note(id, "weapon_type");
    field(id, "reach", reach);
    field(id, "hands", hands);
    return id;
  };
  const rule = (noteId: string, op: string, selector: string, via = "holder", condition: string | null = null, label = "A trait") =>
    modifiers.set(`m${++uid}`, { id: `m${uid}`, noteId, via, targetKey: selector, op, amount: "0", condition, label });
  const action = (noteId: string, name: string, expr: string) =>
    ({ id: `a${++uid}`, noteId, name, steps: [{ type: "roll", name: "r", expr, label: name }], acl: {}, color: null } as any);
  return { store: s, note, field, link, rule, action, kind };
}

/** A character with a couple of skills and a saving throw. */
function aCharacter(w: ReturnType<typeof world>, id = "Dori") {
  w.note(id, "character");
  w.field(id, "might", 2);
  w.field(id, "finesse", 1);
  w.field(id, "athletics", 2, { skillOf: "might" });
  w.field(id, "athletics_bonus", 4, { skillOf: "might" });
  w.field(id, "stealth", 1, { skillOf: "finesse" });
  w.field(id, "stealth_bonus", 2, { skillOf: "finesse" });
  w.field(id, "might_save", 12);
  return id;
}

describe("recognising a weapon roll", () => {
  it("reads the kind off the sheet the weapon names", () => {
    const w = world();
    const me = aCharacter(w);
    w.kind("Longsword", "Melee", "One-handed");
    w.note("Sword", "item");
    w.field("Sword", "weapon_type", "Longsword");
    w.link("Sword", me, "owner", "items");

    const tags = tagsOfAction(w.store, w.action("Sword", "Attack", "roll(1, 20) + accuracy"));
    expect(tags).toContain("weapon:#Longsword");
    expect(tags).toContain("weapon:melee");
    expect(tags).toContain("weapon:1h");
    expect(tags).toContain("weapon:*");
  });

  it("still calls it a weapon when its kind has been deleted", () => {
    // The box holds a name, and a name can stop answering to anything. It is
    // then a weapon of no particular kind, not a sheet that isn't a weapon.
    const w = world();
    const me = aCharacter(w);
    w.note("Bow", "item");
    w.field("Bow", "weapon_type", "A Kind That Went Away");
    w.link("Bow", me, "owner", "items");
    expect(tagsOfAction(w.store, w.action("Bow", "Attack", "roll(1, 20)"))).toEqual(["weapon:*"]);
  });

  it("calls a weapon whose box is blank a weapon all the same", () => {
    const w = world();
    const me = aCharacter(w);
    w.note("Club", "item");
    w.field("Club", "weapon_type", "\u2014");
    w.link("Club", me, "owner", "items");
    expect(tagsOfAction(w.store, w.action("Club", "Attack", "roll(1, 20)"))).toEqual(["weapon:*"]);
  });

  it("says nothing about a sheet that is not a weapon", () => {
    const w = world();
    const me = aCharacter(w);
    w.note("Potion", "item");
    w.field("Potion", "qty", 1);
    w.link("Potion", me, "owner", "items");
    expect(tagsOfAction(w.store, w.action("Potion", "Drink", "roll(1, 4)"))).toEqual([]);
  });
});

describe("recognising a skill roll", () => {
  it("reads it off what the roll adds, not off the button's name", () => {
    // "Athletics (sneaky)" is still an Athletics roll.
    const w = world();
    const me = aCharacter(w);
    const tags = tagsOfAction(w.store, w.action(me, "Athletics (sneaky)", "roll(1, 20) + athletics_bonus"));
    expect(tags).toContain("skill:athletics");
    expect(tags).toContain("skill:*");
    expect(tags).not.toContain("skill:stealth");
  });

  it("knows a skill because it says which attribute it hangs off", () => {
    // A plain number that happens to end in _bonus is not a skill.
    const w = world();
    const me = aCharacter(w);
    w.field(me, "damage_bonus", 2);
    expect(tagsOfAction(w.store, w.action(me, "Hit", "roll(1, 6) + damage_bonus"))).toEqual([]);
  });

  it("recognises a skill the character's weapon roll adds", () => {
    const w = world();
    const me = aCharacter(w);
    w.kind("Dagger Kind", "Melee", "One-handed");
    w.note("Dagger", "item");
    w.field("Dagger", "weapon_type", "Dagger Kind");
    w.link("Dagger", me, "owner", "items");
    // Thrown: a weapon roll that adds a skill, so it is both.
    const tags = tagsOfAction(w.store, w.action("Dagger", "Throw", "roll(1, 20) + athletics_bonus"));
    expect(tags).toContain("weapon:#Dagger Kind");
    expect(tags).toContain("skill:athletics");
  });
});

describe("recognising a saving throw", () => {
  it("reads it off what the roll adds", () => {
    const w = world();
    const me = aCharacter(w);
    const tags = tagsOfAction(w.store, w.action(me, "Might Save", "roll(1, 20) + might_save"));
    expect(tags).toContain("save:might");
    expect(tags).toContain("save:*");
  });

  it("wants the attribute to exist, so a stray name isn't mistaken for one", () => {
    const w = world();
    const me = aCharacter(w);
    w.field(me, "luck_save", 3);
    expect(tagsOfAction(w.store, w.action(me, "Luck", "roll(1, 20) + luck_save"))).toEqual([]);
  });
});

describe("which rules reach a character", () => {
  it("takes in a trait they hold", () => {
    const w = world();
    const me = aCharacter(w);
    w.note("Duellist", "trait");
    w.link("Duellist", me, "holder", "traits");
    w.rule("Duellist", "adv", "weapon:melee");
    expect(rulesOn(w.store, me).map((m) => m.targetKey)).toEqual(["weapon:melee"]);
  });

  it("leaves out a trait somebody else holds", () => {
    const w = world();
    const me = aCharacter(w), them = aCharacter(w, "Nori");
    w.note("Duellist", "trait");
    w.link("Duellist", them, "holder", "traits");
    w.rule("Duellist", "adv", "weapon:melee");
    expect(rulesOn(w.store, me)).toEqual([]);
  });

  it("leaves out an ordinary effect on a value", () => {
    const w = world();
    const me = aCharacter(w);
    w.note("Trait", "trait");
    w.link("Trait", me, "holder", "traits");
    w.rule("Trait", "add", "might");
    expect(rulesOn(w.store, me)).toEqual([]);
  });
});

describe("the roll, all in", () => {
  /** A character holding a trait with one rule on it. */
  function withTrait(op: string, selector: string, condition: string | null = null) {
    const w = world();
    const me = aCharacter(w);
    w.note("Duellist", "trait");
    w.link("Duellist", me, "holder", "traits");
    if (condition) w.field("Duellist", condition.trim(), 1);
    w.rule("Duellist", op, selector, "holder", condition, "Duellist");
    w.kind("Longsword", "Melee", "One-handed");
    w.note("Sword", "item");
    w.field("Sword", "weapon_type", "Longsword");
    w.link("Sword", me, "owner", "items");
    return { w, attack: w.action("Sword", "Attack", "roll(1, 20)") };
  }

  it("turns a matching rule into advantage on its own", () => {
    const { w, attack } = withTrait("adv", "weapon:melee");
    const out = withRollRules(w.store, attack, { mode: null, bonus: 0, extra: 0 });
    expect(out.mode).toBe("adv");
    expect(out.why?.join(" ")).toContain("Duellist");
  });

  it("leaves a roll the rule does not fit alone", () => {
    const { w } = withTrait("adv", "weapon:ranged");
    const attack = w.action("Sword", "Attack", "roll(1, 20)");
    expect(withRollRules(w.store, attack, { mode: null, bonus: 0, extra: 0 }).mode).toBe(null);
  });

  it("keeps what the roller asked for when nothing else applies", () => {
    const { w } = withTrait("adv", "save:*");
    const attack = w.action("Sword", "Attack", "roll(1, 20)");
    expect(withRollRules(w.store, attack, { mode: "dis", bonus: 0, extra: 0 }).mode).toBe("dis");
  });

  it("honours a condition, so a cursed sword only curses while it is held", () => {
    const w = world();
    const me = aCharacter(w);
    w.kind("Cursed Kind", "Melee", "One-handed");
    w.note("Cursed", "item");
    w.field("Cursed", "weapon_type", "Cursed Kind");
    w.field("Cursed", "equipped", 0);
    w.link("Cursed", me, "owner", "items");
    w.rule("Cursed", "dis", "weapon:*", "owner", "equipped", "Cursed Blade");
    const attack = w.action("Cursed", "Attack", "roll(1, 20)");

    expect(withRollRules(w.store, attack, { mode: null, bonus: 0, extra: 0 }).mode).toBe(null);
    w.store.fieldsByNote.get("Cursed")!.get("equipped").value = 1;
    expect(withRollRules(w.store, attack, { mode: null, bonus: 0, extra: 0 }).mode).toBe("dis");
  });

  it("leaves a roll that is nothing in particular completely alone", () => {
    const { w } = withTrait("adv", "weapon:*");
    const me = "Dori";
    w.field(me, "cultivation_n", 1);
    const odd = w.action(me, "Something", "roll(1, 6) + cultivation_n");
    const out = withRollRules(w.store, odd, { mode: "adv", bonus: 3, extra: 0 });
    expect(out.mode).toBe("adv");   // what was asked for, untouched
    expect(out.bonus).toBe(3);
  });
});
