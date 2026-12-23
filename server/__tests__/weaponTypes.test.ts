/**
 * Kinds of weapon, as sheets.
 *
 * The box on a weapon holds a name, so the names have to stay true: a kind
 * renamed must take its weapons with it, and a kind deleted must not leave
 * every weapon of it holding a name that answers to nothing. Both of those
 * fail silently if they fail — the weapon looks fine and the trait about
 * that kind just stops firing — so they are pinned here.
 */
import { describe, it, expect, beforeEach } from "vitest";
import {
  allWeaponTypes, weaponTypeByName, weaponsOfKind, kindOf,
  applyWeaponType, refreshWeaponTypeChoices, renameWeaponTypeOn, clearWeaponTypeOn,
} from "../agnostic/weaponTypes";
import { NO_WEAPON_TYPE, WEAPON_TYPE_FIELD } from "@shared/agnostic/caSkills";

let uid = 0;
function world() {
  const notes = new Map<string, any>();
  const links = new Map<string, any>();
  const fieldsByNote = new Map<string, Map<string, any>>();
  const s: any = {
    notes, links, fieldsByNote,
    linksOf: (id: string) => Array.from(links.values()).filter((l) => l.fromNoteId === id || l.toNoteId === id),
    putLink: async (l: any) => { links.set(l.id, l); },
    removeLink: async (id: string) => { links.delete(id); },
    putField: async (f: any) => {
      if (!fieldsByNote.has(f.noteId)) fieldsByNote.set(f.noteId, new Map());
      fieldsByNote.get(f.noteId)!.set(f.key, f);
    },
    removeNote: async (id: string) => {
      notes.delete(id);
      for (const l of Array.from(links.values())) if (l.fromNoteId === id || l.toNoteId === id) links.delete(l.id);
    },
    run: async (fn: any) => fn({}),
    actionsOf: () => [],
  };
  const note = (id: string, type: string, extra: any = {}) => {
    notes.set(id, { id, type, name: id, isTemplate: false, ...extra });
    if (!fieldsByNote.has(id)) fieldsByNote.set(id, new Map());
    return notes.get(id);
  };
  /** A kind of weapon the GM has made. */
  const kind = (id: string) => note(id, "weapon_type");
  /** A weapon, with the box naming a kind (or nothing). */
  const weapon = (id: string, says = NO_WEAPON_TYPE, extra: any = {}) => {
    note(id, "item", extra);
    fieldsByNote.get(id)!.set(WEAPON_TYPE_FIELD, {
      id: `f_${id}`, noteId: id, key: WEAPON_TYPE_FIELD, label: "Weapon Type", type: "select",
      value: says, formula: null, options: { choices: [NO_WEAPON_TYPE] }, acl: {}, sortOrder: 0, templateFieldId: null,
    });
    return id;
  };
  const box = (id: string) => fieldsByNote.get(id)?.get(WEAPON_TYPE_FIELD);
  /** What picking in the box does: set it, then apply — what the op does. */
  const picks = async (id: string, name: string) => { box(id)!.value = name; await applyWeaponType(s, id, {} as any); };
  return { store: s, note, kind, weapon, box, picks };
}

beforeEach(() => { uid = 0; });

describe("reading what is there", () => {
  it("lists the campaign's kinds without its template", () => {
    const w = world();
    w.kind("Shortbow"); w.kind("Longsword");
    w.note("CA Weapon Type", "weapon_type", { isTemplate: true });
    expect(allWeaponTypes(w.store).map((n) => n.id)).toEqual(["Longsword", "Shortbow"]);
  });

  it("finds a kind by the name in the box, and ignores the blank one", () => {
    const w = world();
    w.kind("Longsword");
    expect(weaponTypeByName(w.store, "Longsword")?.id).toBe("Longsword");
    expect(weaponTypeByName(w.store, "longsword")?.id).toBe("Longsword");
    expect(weaponTypeByName(w.store, NO_WEAPON_TYPE)).toBe(null);
    expect(weaponTypeByName(w.store, "")).toBe(null);
    expect(weaponTypeByName(w.store, "Halberd")).toBe(null);
  });
});

describe("naming a kind on a weapon", () => {
  it("connects the weapon to it, so the kind can list its weapons", async () => {
    const w = world();
    w.kind("Longsword");
    w.weapon("Sword");
    await w.picks("Sword", "Longsword");
    expect(kindOf(w.store, "Sword")?.id).toBe("Longsword");
    expect(weaponsOfKind(w.store, "Longsword").map((n) => n.id)).toEqual(["Sword"]);
  });

  it("moves the connection when the box changes, leaving one not two", async () => {
    const w = world();
    w.kind("Longsword"); w.kind("Shortbow");
    w.weapon("Thing");
    await w.picks("Thing", "Longsword");
    await w.picks("Thing", "Shortbow");
    expect(kindOf(w.store, "Thing")?.id).toBe("Shortbow");
    expect(weaponsOfKind(w.store, "Longsword")).toEqual([]);
    expect(weaponsOfKind(w.store, "Shortbow").map((n) => n.id)).toEqual(["Thing"]);
  });

  it("disconnects it when the box goes blank", async () => {
    const w = world();
    w.kind("Longsword");
    w.weapon("Sword");
    await w.picks("Sword", "Longsword");
    await w.picks("Sword", NO_WEAPON_TYPE);
    expect(kindOf(w.store, "Sword")).toBe(null);
    expect(weaponsOfKind(w.store, "Longsword")).toEqual([]);
  });

  it("connects nothing for a name no kind answers to", async () => {
    const w = world();
    w.weapon("Sword");
    await w.picks("Sword", "Halberd");
    expect(kindOf(w.store, "Sword")).toBe(null);
  });

  it("does nothing to a template", async () => {
    const w = world();
    w.kind("Longsword");
    w.weapon("CA Weapon", "Longsword", { isTemplate: true });
    await applyWeaponType(w.store, "CA Weapon", {} as any);
    expect(kindOf(w.store, "CA Weapon")).toBe(null);
  });

  it("does nothing to a sheet with no Weapon Type box", async () => {
    const w = world();
    w.kind("Longsword");
    w.note("Potion", "item");
    await applyWeaponType(w.store, "Potion", {} as any);
    expect(kindOf(w.store, "Potion")).toBe(null);
  });

  it("changes nothing when run again", async () => {
    const w = world();
    w.kind("Longsword");
    w.weapon("Sword");
    await w.picks("Sword", "Longsword");
    const before = Array.from(w.store.links.keys());
    for (let i = 0; i < 3; i++) await applyWeaponType(w.store, "Sword", {} as any);
    expect(Array.from(w.store.links.keys())).toEqual(before);
  });
});

describe("the list of options in the box", () => {
  it("is the blank one and then every kind, in order", async () => {
    const w = world();
    w.kind("Shortbow"); w.kind("Longsword");
    w.weapon("Sword");
    await refreshWeaponTypeChoices(w.store, {} as any);
    expect(w.box("Sword")!.options.choices).toEqual([NO_WEAPON_TYPE, "Longsword", "Shortbow"]);
  });

  it("is just the blank one when the campaign has no kinds yet", async () => {
    const w = world();
    w.weapon("Sword");
    await refreshWeaponTypeChoices(w.store, {} as any);
    expect(w.box("Sword")!.options.choices).toEqual([NO_WEAPON_TYPE]);
  });

  it("reaches the templates too, so a weapon made later starts with the list", async () => {
    const w = world();
    w.kind("Longsword");
    w.weapon("CA Weapon", NO_WEAPON_TYPE, { isTemplate: true });
    await refreshWeaponTypeChoices(w.store, {} as any);
    expect(w.box("CA Weapon")!.options.choices).toEqual([NO_WEAPON_TYPE, "Longsword"]);
  });

  it("leaves sheets with no Weapon Type box alone", async () => {
    const w = world();
    w.kind("Longsword");
    w.note("Potion", "item");
    await refreshWeaponTypeChoices(w.store, {} as any);
    expect(w.store.fieldsByNote.get("Potion")!.size).toBe(0);
  });
});

describe("renaming a kind", () => {
  it("changes the box of every weapon of it, and nobody else's", async () => {
    // Without this their boxes hold a name nothing answers to, and a trait
    // about that kind quietly stops firing — with the weapon looking fine.
    const w = world();
    w.kind("Longsword"); w.kind("Shortbow");
    w.weapon("Sword"); w.weapon("Bow");
    await w.picks("Sword", "Longsword");
    await w.picks("Bow", "Shortbow");

    w.store.notes.get("Longsword").name = "Arming Sword";
    await renameWeaponTypeOn(w.store, "Longsword", "Arming Sword", {} as any);

    expect(w.box("Sword")!.value).toBe("Arming Sword");
    expect(w.box("Bow")!.value).toBe("Shortbow");
    // And the weapon is still of that kind afterwards.
    expect(kindOf(w.store, "Sword")?.id).toBe("Longsword");
  });

  it("touches nothing when no weapon is of that kind", async () => {
    const w = world();
    w.kind("Longsword");
    w.weapon("Sword");
    await renameWeaponTypeOn(w.store, "Longsword", "Arming Sword", {} as any);
    expect(w.box("Sword")!.value).toBe(NO_WEAPON_TYPE);
  });
});

describe("deleting a kind", () => {
  it("empties the box of every weapon of it first, while it can still tell which", async () => {
    const w = world();
    w.kind("Longsword");
    w.weapon("Sword"); w.weapon("Other");
    await w.picks("Sword", "Longsword");

    await clearWeaponTypeOn(w.store, "Longsword", {} as any);
    await w.store.removeNote("Longsword");

    expect(w.box("Sword")!.value).toBe(NO_WEAPON_TYPE);
    expect(w.box("Other")!.value).toBe(NO_WEAPON_TYPE);
    expect(kindOf(w.store, "Sword")).toBe(null);
  });
});
