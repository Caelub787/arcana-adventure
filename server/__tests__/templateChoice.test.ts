/**
 * Which template a sheet gets built from.
 *
 * "CA Weapon" and "CA Weapon Type" are one word apart and make completely
 * different things: a spear somebody swings, and the idea of a spear. The
 * smith kept reaching for the second when it meant the first, and the
 * result looks finished and does nothing — no attack roll, no damage, no
 * weight, and it cannot go in a bag.
 *
 * Telling it more firmly is not a fix, it is a hope. So it says what kind
 * of sheet it is making as well as which template, and where the two
 * disagree the kind wins: the kind comes from "what am I building", which
 * is the half it is reliable about.
 */
import { describe, it, expect, vi } from "vitest";
vi.mock("../agnostic/snapshot", () => ({ createFromSnapshot: vi.fn(), copyNotes: vi.fn(), takeSnapshot: vi.fn() }));
import { pickTemplate } from "../itemSmithChat";

/** A campaign with the pair that causes the trouble, and some others. */
function store() {
  const notes = new Map<string, any>();
  const add = (name: string, type: string) => notes.set(name, { id: name, name, type, isTemplate: true });
  add("CA Weapon", "item");
  add("CA Weapon Type", "weapon_type");
  add("CA Armor", "item");
  add("CA Consumable", "item");
  add("CA Ability", "ability");
  // A sheet, not a template: never a thing to build from.
  notes.set("Ash Spear", { id: "Ash Spear", name: "Ash Spear", type: "item", isTemplate: false });
  return { notes } as any;
}

const pick = (name: string, type?: string) => pickTemplate(store(), name, type)?.name;

describe("the pair that looks alike", () => {
  it("gives the weapon the item template", () => {
    expect(pick("CA Weapon", "item")).toBe("CA Weapon");
  });

  it("gives the kind the weapon_type template", () => {
    expect(pick("CA Weapon Type", "weapon_type")).toBe("CA Weapon Type");
  });

  it("corrects the wrong one of the pair when the kind says item", () => {
    // The actual bug: it asked for a spear on the weapon_type template.
    expect(pick("CA Weapon Type", "item")).toBe("CA Weapon");
  });

  it("corrects it the other way too", () => {
    expect(pick("CA Weapon", "weapon_type")).toBe("CA Weapon Type");
  });
});

describe("without a kind to go on", () => {
  it("still matches the name exactly, as it always did", () => {
    expect(pick("CA Weapon")).toBe("CA Weapon");
    expect(pick("CA Weapon Type")).toBe("CA Weapon Type");
  });

  it("forgives a plural", () => {
    expect(pick("CA Weapons")).toBe("CA Weapon");
  });
});

describe("the kind on its own", () => {
  it("still honours an exact name when the kind is a slip", () => {
    // The kind only overrules the name for the look-alike pair, where the
    // name is genuinely ambiguous. Where it named one template exactly and
    // no other template is anything like it, that is what it meant: a wrong
    // kind there should not throw away a sheet the GM is waiting for.
    expect(pick("CA Ability", "item")).toBe("CA Ability");
  });

  it("never picks a sheet that isn't a template", () => {
    expect(pick("Ash Spear", "item")).toBeUndefined();
  });

  it("falls back to the name when the kind matches nothing", () => {
    // A kind this campaign has no template for: the name is all there is.
    expect(pick("CA Armor", "beast")).toBe("CA Armor");
  });
});
