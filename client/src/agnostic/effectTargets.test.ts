/**
 * Sorting the values an effect can land on.
 *
 * The old chooser was one alphabetical heap — well over a hundred numbers on
 * a C.A. character — so finding "Might Saving Throw" meant scrolling past
 * forty skills. These pin down the sorting that replaced it, and the one
 * property that makes it worth having: it reads the sheet rather than a list
 * of C.A. key names, so another system's sheet sorts as well as this one.
 */
import { describe, it, expect } from "vitest";
import { groupOf, targetItems, GROUP_ORDER } from "./effects";
import type { AgField } from "@shared/agnostic/types";

const f = (key: string, label = key, extra: Partial<AgField> = {}): AgField =>
  ({ id: key, noteId: "n", key, label, type: "number", value: 0, formula: null, options: {}, acl: {} as any, sortOrder: 0, templateFieldId: null, ...extra } as AgField);

const skill = (key: string, label: string, parent: string) => f(key, label, { options: { skillOf: parent } } as any);

/** Roughly a C.A. character: six attributes, their saves, some skills, the rest. */
function aCharacter(): AgField[] {
  const attrs = ["might", "finesse", "constitution", "will", "anemos", "intelligence"];
  return [
    ...attrs.map((a) => f(a, a[0].toUpperCase() + a.slice(1))),
    ...attrs.map((a) => f(`${a}_save`, `${a[0].toUpperCase() + a.slice(1)} Saving Throw`)),
    skill("athletics", "Athletics", "might"),
    skill("stealth", "Stealth", "finesse"),
    f("hp", "HP"), f("hp_max", "Max HP"), f("energy", "Energy"), f("focus", "Focus"),
    f("dc", "DC"), f("dc_save_n", "DC saving throw"), f("init_attr_n", "Initiative attribute"),
    f("speed", "Speed"), f("fly_speed", "Fly Speed"),
    f("energy_pool", "Energy Pool"),
    f("qty", "Qty"),
  ];
}

const attrsOf = (fields: AgField[]) => new Set(fields.map((x) => String(x.options?.skillOf ?? "")).filter(Boolean));

describe("which kind a value is", () => {
  const fields = aCharacter();
  const attrs = attrsOf(fields);

  it("works the attributes out from what the skills point at, not from a list of names", () => {
    // The property that makes this worth having: nothing here knows the word
    // "might". A skill says which attribute it hangs off, so the attributes
    // are whatever the skills point at.
    expect(attrs).toEqual(new Set(["might", "finesse"]));
    expect(groupOf(f("might"), attrs)).toBe("Attributes");
    expect(groupOf(f("finesse"), attrs)).toBe("Attributes");
  });

  it("knows a saving throw by the attribute it is named after", () => {
    expect(groupOf(f("might_save"), attrs)).toBe("Saving throws");
    // Not everything ending in _save: it has to be an attribute's.
    expect(groupOf(f("nonsense_save"), attrs)).toBe("Other");
  });

  it("knows a skill because it says which attribute it hangs off", () => {
    expect(groupOf(skill("athletics", "Athletics", "might"), attrs)).toBe("Skills");
  });

  it("sorts health, defence, movement and rank apart", () => {
    expect(groupOf(f("hp"), attrs)).toBe("Health & resources");
    expect(groupOf(f("temp_energy"), attrs)).toBe("Health & resources");
    expect(groupOf(f("dc"), attrs)).toBe("Defence");
    expect(groupOf(f("armor_dc"), attrs)).toBe("Defence");
    expect(groupOf(f("init_attr_n"), attrs)).toBe("Defence");
    expect(groupOf(f("speed"), attrs)).toBe("Movement");
    expect(groupOf(f("swim_speed"), attrs)).toBe("Movement");
    expect(groupOf(f("energy_pool"), attrs)).toBe("Rank");
  });

  it("puts what it doesn't recognise in Other rather than guessing", () => {
    expect(groupOf(f("qty"), attrs)).toBe("Other");
    expect(groupOf(f("whatever_a_gm_invented"), attrs)).toBe("Other");
  });

  it("sorts a sheet from a system it has never heard of without falling over", () => {
    const other = [skill("lockpicking", "Lockpicking", "dexterity"), f("dexterity", "Dexterity"), f("dexterity_save", "Dexterity Save"), f("luck", "Luck")];
    const a = attrsOf(other);
    expect(groupOf(f("dexterity"), a)).toBe("Attributes");
    expect(groupOf(f("dexterity_save"), a)).toBe("Saving throws");
    expect(groupOf(f("luck"), a)).toBe("Other");
  });
});

describe("the list the chooser shows", () => {
  const items = targetItems(aCharacter(), "character-1");

  it("comes out in the order a person thinks in, not alphabetically", () => {
    // The chips along the top follow the order of the rows, so this order IS
    // the order of the chips.
    const seen: string[] = [];
    for (const i of items) if (i.group && seen[seen.length - 1] !== i.group) seen.push(i.group);
    expect(seen).toEqual(seen.slice().sort((a, b) => GROUP_ORDER.indexOf(a as any) - GROUP_ORDER.indexOf(b as any)));
    expect(seen[0]).toBe("Attributes");
    expect(seen).toContain("Saving throws");
  });

  it("is alphabetical inside a kind", () => {
    const saves = items.filter((i) => i.group === "Saving throws").map((i) => i.name);
    expect(saves).toEqual(saves.slice().sort());
  });

  it("can be searched by key as well as by name", () => {
    // "might_save" is what a GM who knows the sheet types; "Saving" is what
    // everyone else types. Both have to find it.
    const save = items.find((i) => i.id === "might_save")!;
    expect(save.words).toContain("might_save");
    expect(save.words).toContain("Saving throws");
    expect(save.name).toBe("Might Saving Throw");
  });

  it("shows what each value is now, so a GM isn't guessing", () => {
    expect(items.find((i) => i.id === "hp")!.sub).toMatch(/^now /);
  });

  it("falls back to the key when nothing is connected to read a value off", () => {
    const loose = targetItems(aCharacter(), null);
    expect(loose.find((i) => i.id === "hp")!.sub).toBe("hp");
  });

  it("leaves out what an effect could never land on", () => {
    const fields = [
      f("name_text", "Name", { type: "text" } as any),
      f("flag", "Flag", { type: "boolean" } as any),
      f("rank", "Rank", { type: "formula", options: { resultType: "text" } } as any),
      f("damage_dice", "Damage dice"),
      f("hp", "HP"),
    ];
    expect(targetItems(fields, null).map((i) => i.id)).toEqual(["hp"]);
  });

  it("keeps worked-out numbers, which an effect can still move", () => {
    const fields = [f("dc", "DC", { type: "formula", options: { resultType: "number" } } as any)];
    expect(targetItems(fields, null).map((i) => i.id)).toEqual(["dc"]);
  });

  it("offers every value exactly once", () => {
    const ids = items.map((i) => i.id);
    expect(new Set(ids).size).toBe(ids.length);
  });
});
