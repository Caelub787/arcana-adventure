/**
 * The second half of "make a sheet".
 *
 * Making a kind of weapon is two things: a sheet appears, and every weapon
 * in the campaign gains a new option in its Weapon Type box. Setting that
 * box is two things as well: the value changes, and the weapon joins that
 * kind's list.
 *
 * All of it lived inline in the op that creates a sheet, so the item smith —
 * which builds from a template directly — did the first half of each and
 * none of the second. Its weapons could not name the kinds it had just made,
 * and it told the GM the kinds must need approving first, which was a
 * reasonable thing to conclude from an empty list and completely wrong.
 *
 * Nothing here needs a database, which is the point: it is on the smith's
 * path, and the smith is tested without one.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { afterSheetMade, afterValueSet, kindsFirst } from "../agnostic/afterEdit";
import { NO_WEAPON_TYPE, WEAPON_TYPE_FIELD } from "@shared/agnostic/caSkills";

/** Enough of a store to answer the questions these two functions ask. */
function world() {
  const notes = new Map<string, any>();
  const links = new Map<string, any>();
  const fieldsByNote = new Map<string, Map<string, any>>();
  const store: any = {
    notes, links, fieldsByNote,
    linksOf: (id: string) => Array.from(links.values()).filter((l) => l.fromNoteId === id || l.toNoteId === id),
    putLink: async (l: any) => { links.set(l.id, l); },
    removeLink: async (id: string) => { links.delete(id); },
    putField: async (f: any) => {
      if (!fieldsByNote.has(f.noteId)) fieldsByNote.set(f.noteId, new Map());
      fieldsByNote.get(f.noteId)!.set(f.key, f);
    },
    run: async (fn: any) => fn({}),
    actionsOf: () => [],
  };
  const note = (id: string, type: string, extra: any = {}) => {
    const n = { id, type, name: id, isTemplate: false, ...extra };
    notes.set(id, n);
    if (!fieldsByNote.has(id)) fieldsByNote.set(id, new Map());
    return n;
  };
  const weapon = (id: string, says = NO_WEAPON_TYPE) => {
    note(id, "item");
    fieldsByNote.get(id)!.set(WEAPON_TYPE_FIELD, {
      id: `f_${id}`, noteId: id, key: WEAPON_TYPE_FIELD, label: "Weapon Type", type: "select",
      value: says, formula: null, options: { choices: [NO_WEAPON_TYPE] }, acl: {}, sortOrder: 0, templateFieldId: null,
    });
    return id;
  };
  const box = (id: string) => fieldsByNote.get(id)?.get(WEAPON_TYPE_FIELD);
  return { store, note, weapon, box };
}

describe("after a sheet is made", () => {
  it("puts a new kind of weapon in every weapon's box", () => {
    const w = world();
    w.weapon("Spear");
    const kind = w.note("Spear kind", "weapon_type", { name: "Spear" });
    return afterSheetMade(w.store, kind as any, {} as any).then(() => {
      expect(w.box("Spear")!.options.choices).toEqual([NO_WEAPON_TYPE, "Spear"]);
    });
  });

  it("reaches the weapon template too, so the next weapon starts with it", async () => {
    const w = world();
    w.weapon("CA Weapon");
    w.store.notes.get("CA Weapon").isTemplate = true;
    await afterSheetMade(w.store, w.note("k", "weapon_type", { name: "Dagger" }) as any, {} as any);
    expect(w.box("CA Weapon")!.options.choices).toContain("Dagger");
  });

  it("does nothing for a sheet nothing else picks from", async () => {
    const w = world();
    w.weapon("Spear");
    await afterSheetMade(w.store, w.note("rope", "item") as any, {} as any);
    expect(w.box("Spear")!.options.choices).toEqual([NO_WEAPON_TYPE]);
  });

  it("does nothing for a template of a kind", async () => {
    // Making the CA Weapon Type template is not making a kind of weapon.
    const w = world();
    w.weapon("Spear");
    const t = w.note("t", "weapon_type", { name: "CA Weapon Type", isTemplate: true });
    await afterSheetMade(w.store, t as any, {} as any);
    expect(w.box("Spear")!.options.choices).toEqual([NO_WEAPON_TYPE]);
  });
});

describe("after a value is set", () => {
  it("joins a weapon to the kind it just named", async () => {
    const w = world();
    const kind = w.note("k1", "weapon_type", { name: "Spear" });
    w.weapon("Ash Spear", "Spear");
    await afterValueSet(w.store, w.box("Ash Spear"), {} as any);
    const joined = Array.from(w.store.links.values()) as any[];
    expect(joined).toHaveLength(1);
    expect(joined[0].fromNoteId).toBe("Ash Spear");
    expect(joined[0].toNoteId).toBe(kind.id);
  });

  it("leaves a weapon naming a kind that doesn't exist unjoined", async () => {
    const w = world();
    w.weapon("Ash Spear", "Halberd");
    await afterValueSet(w.store, w.box("Ash Spear"), {} as any);
    expect(Array.from(w.store.links.values())).toHaveLength(0);
  });

  it("ignores a value that isn't one of the boxes that does something", async () => {
    const w = world();
    w.note("rope", "item");
    const f = { id: "f", noteId: "rope", key: "weight", type: "number", value: 3, options: {} };
    await afterValueSet(w.store, f as any, {} as any);
    expect(Array.from(w.store.links.values())).toHaveLength(0);
  });
});

describe("which sheets get made first", () => {
  const typeOf = (s: any) => s.type;

  it("puts the kinds before the things that name them", () => {
    const asked = [
      { name: "Ash Spear", type: "item" },
      { name: "Spear", type: "weapon_type" },
      { name: "Dagger", type: "weapon_type" },
    ];
    expect(kindsFirst(asked, typeOf).map((s) => s.name)).toEqual(["Spear", "Dagger", "Ash Spear"]);
  });

  it("keeps the order asked for within each group", () => {
    const asked = [{ name: "c", type: "item" }, { name: "a", type: "item" }, { name: "b", type: "item" }];
    expect(kindsFirst(asked, typeOf).map((s) => s.name)).toEqual(["c", "a", "b"]);
  });

  it("treats a sheet with no template found as an ordinary one", () => {
    const asked = [{ name: "x", type: undefined }, { name: "k", type: "species" }];
    expect(kindsFirst(asked, typeOf).map((s) => s.name)).toEqual(["k", "x"]);
  });

  it("changes nothing when there are no kinds", () => {
    const asked = [{ name: "a", type: "item" }, { name: "b", type: "ability" }];
    expect(kindsFirst(asked, typeOf)).toEqual(asked);
  });
});

describe("both ways of making a sheet run the same code", () => {
  const ops = readFileSync(new URL("../agnostic/ops.ts", import.meta.url), "utf8");
  const smith = readFileSync(new URL("../itemSmithChat.ts", import.meta.url), "utf8");

  it("the op does", () => {
    expect(ops).toContain("afterSheetMade(store, n, cs)");
    expect(ops).toContain("afterValueSet(store, f, cs)");
  });

  it("the item smith does", () => {
    expect(smith).toContain("afterSheetMade(store, node, cs)");
    expect(smith).toMatch(/afterValueSet\(store, put, cs\)/);
  });

  it("and neither keeps its own copy of the rules", () => {
    // An inline copy in either file is the old bug coming back: the two
    // drift, and the one that drifts is whichever nobody is looking at.
    // (ops.ts still refreshes the choices on a rename and on a delete, which
    // are their own events and not this one.)
    expect(ops, "ops.ts refreshes the choices on create itself")
      .not.toMatch(/n\.type === "weapon_type"\) await refreshWeaponTypeChoices/);
    expect(ops, "ops.ts applies a weapon type on a value itself")
      .not.toMatch(/f\.key === WEAPON_TYPE_FIELD\) await applyWeaponType/);
    for (const call of ["refreshWeaponTypeChoices(", "applyWeaponType(", "refreshSpeciesChoices(", "syncSkillDefaults("]) {
      expect(smith, `itemSmithChat.ts calls ${call} itself`).not.toContain(call);
    }
  });
});
