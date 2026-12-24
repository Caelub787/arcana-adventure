/**
 * The level 79 tidy up: arrows and bows agree on Arrow, and an item the smith
 * made once per person becomes one item everybody has a copy of.
 */
import { describe, it, expect, vi } from "vitest";

// A copy is the source's values under a new id, remembering what it was copied from: what a real snapshot does.
vi.mock("../agnostic/snapshot", () => ({
  takeSnapshot: vi.fn(async (_store: any, id: string) => ({ id })),
  createFromSnapshot: vi.fn(async (store: any, snap: any, opts: any) => {
    const id = `copy${++store.__n}`;
    const from = store.notes.get(snap.id);
    store.notes.set(id, { ...from, id, name: opts.name, folder: opts.folder, copyOf: opts.copyOf, ownerIds: opts.ownerIds, createdAt: 9e12 });
    const fields = new Map<string, any>();
    for (const [k, f] of store.fieldsByNote.get(snap.id) ?? []) fields.set(k, { ...f, noteId: id });
    store.fieldsByNote.set(id, fields);
    return store.notes.get(id);
  }),
}));

import { fixArrowsAndBows, mergeDuplicateItems, ARROW_NAME, BOW_NAME } from "../agnostic/itemCleanup";
import { RANGED_ATTACK_USES, RANGED_DAMAGE_USES } from "../agnostic/kits/ca";

function world() {
  const notes = new Map<string, any>();
  const fieldsByNote = new Map<string, Map<string, any>>();
  const links = new Map<string, any>();
  const actions = new Map<string, any>();
  const s: any = {
    __n: 0, notes, fieldsByNote, links, actions,
    linksOf: (id: string) => Array.from(links.values()).filter((l: any) => l.fromNoteId === id || l.toNoteId === id),
    putLink: async (l: any) => { links.set(l.id, l); },
    actionsOf: (id: string) => Array.from(actions.values()).filter((a: any) => a.noteId === id),
    putField: async (f: any) => { if (!fieldsByNote.has(f.noteId)) fieldsByNote.set(f.noteId, new Map()); fieldsByNote.get(f.noteId)!.set(f.key, f); },
    putNote: async (n: any) => { notes.set(n.id, n); },
    removeNote: async (id: string) => {
      notes.delete(id); fieldsByNote.delete(id);
      for (const l of Array.from(links.values())) if (l.fromNoteId === id || l.toNoteId === id) links.delete(l.id);
    },
  };
  let t = 1000;
  const note = (id: string, name: string, type: string, values: Record<string, any> = {}, extra: any = {}) => {
    notes.set(id, { id, name, type, isTemplate: false, folder: "Gear", ownerIds: [], userIds: [], createdAt: t++, copyOf: null, ...extra });
    fieldsByNote.set(id, new Map());
    let order = 0;
    for (const [key, value] of Object.entries(values)) s.putField({ id: `${id}.${key}`, noteId: id, key, value, options: {}, sortOrder: order++ });
    return id;
  };
  const carry = (who: string, item: string) => links.set(`${item}>${who}`, { id: `${item}>${who}`, fromNoteId: item, toNoteId: who, label: "owner", reverseLabel: "items", acl: {} });
  const val = (id: string, key: string) => fieldsByNote.get(id)?.get(key)?.value;
  const carrying = (who: string) => s.linksOf(who).map((l: any) => notes.get(l.fromNoteId === who ? l.toNoteId : l.fromNoteId)).filter(Boolean);
  return { store: s, note, carry, val, carrying };
}

describe("arrows and bows", () => {
  it("knows an arrow and a bow when it sees one", () => {
    for (const n of ["Arrow", "Arrows", "Fire Arrows", "Quiver of Arrows"]) expect(ARROW_NAME.test(n), n).toBe(true);
    for (const n of ["Arrowroot", "Bolt"]) expect(ARROW_NAME.test(n), n).toBe(false);
    for (const n of ["Bow", "Short Bow", "Shortbow", "Longbow", "Shortbows", "Elven Bow"]) expect(BOW_NAME.test(n), n).toBe(true);
    for (const n of ["Crossbow", "Bowie Knife", "Elbow Guard"]) expect(BOW_NAME.test(n), n).toBe(false);
  });

  it("sets every arrow to Arrow at 10%, and every bow to fire Arrows", async () => {
    const w = world();
    w.note("a1", "Arrows", "item", { ammo_type: "Bolt", break_chance: 25, item_type: "Ammunition" });
    w.note("a2", "Fire Arrow", "item", { ammo_type: "Arrow", item_type: "Ammunition" });
    w.note("bolt", "Bolts", "item", { ammo_type: "Bolt", break_chance: 25, item_type: "Ammunition" });
    w.note("bow", "Candace's Bow", "item", { ammo_type: "Dart", item_type: "Ranged Weapon", weapon_type: "Shortbows" });
    w.note("elf", "Silverwood", "item", { ammo_type: "Bolt", item_type: "Ranged Weapon", weapon_type: "Longbows" });
    w.note("xbow", "Crossbow", "item", { ammo_type: "Bolt", item_type: "Ranged Weapon", weapon_type: "Crossbows" });
    const out = await fixArrowsAndBows(w.store, {} as any);
    expect(w.val("a1", "ammo_type")).toBe("Arrow");
    expect(w.val("a1", "break_chance")).toBe(10);
    expect(w.val("a2", "break_chance")).toBe(10);
    expect(w.val("bow", "ammo_type")).toBe("Arrow");
    expect(w.val("elf", "ammo_type")).toBe("Arrow");
    // Not arrows and not bows: left alone.
    expect(w.val("bolt", "break_chance")).toBe(25);
    expect(w.val("xbow", "ammo_type")).toBe("Bolt");
    expect(out).toEqual({ arrows: 2, bows: 2 });
  });
});

describe("one item, not one per person", () => {
  /** The smith's rations: two items called Rations, one given to each. */
  const rations = () => {
    const w = world();
    w.note("andrew", "Andrew", "character");
    w.note("candace", "Candace", "character");
    w.note("r1", "Rations", "item", { qty: 1, item_type: "Consumable", equipped: false });
    w.note("r2", "Rations", "item", { qty: 1, item_type: "Consumable", equipped: false });
    w.note("r1-a", "Rations", "item", { qty: 3, item_type: "Consumable", equipped: false }, { copyOf: "r1" });
    w.note("r2-c", "Rations", "item", { qty: 5, item_type: "Consumable", equipped: true }, { copyOf: "r2" });
    w.carry("andrew", "r1-a");
    w.carry("candace", "r2-c");
    return w;
  };

  it("swaps Candace's for a copy of the first one made, keeping her quantity", async () => {
    const w = rations();
    const said = await mergeDuplicateItems(w.store, {} as any);
    const hers = w.carrying("candace");
    expect(hers).toHaveLength(1);
    expect(hers[0].copyOf).toBe("r1");
    expect(w.val(hers[0].id, "qty")).toBe(5);
    expect(w.val(hers[0].id, "equipped")).toBe(true);
    expect(w.store.notes.has("r2-c")).toBe(false);
    expect(said).toHaveLength(1);
  });

  it("leaves Andrew's alone, and gets rid of the duplicate item", async () => {
    const w = rations();
    await mergeDuplicateItems(w.store, {} as any);
    expect(w.carrying("andrew").map((n: any) => n.id)).toEqual(["r1-a"]);
    expect(w.store.notes.has("r1")).toBe(true);
    expect(w.store.notes.has("r2")).toBe(false);
  });

  it("joins the stacks when somebody already had the one being kept", async () => {
    const w = rations();
    w.note("r1-c", "Rations", "item", { qty: 2, item_type: "Consumable" }, { copyOf: "r1" });
    w.carry("candace", "r1-c");
    await mergeDuplicateItems(w.store, {} as any);
    const hers = w.carrying("candace");
    expect(hers.map((n: any) => n.id)).toEqual(["r1-c"]);
    expect(w.val("r1-c", "qty")).toBe(7);
  });

  it("does nothing when everyone's is already a copy of one item", async () => {
    const w = world();
    w.note("andrew", "Andrew", "character");
    w.note("candace", "Candace", "character");
    w.note("r1", "Rations", "item", { qty: 1 });
    w.note("r1-a", "Rations", "item", { qty: 1 }, { copyOf: "r1" });
    w.note("r1-c", "Rations", "item", { qty: 1 }, { copyOf: "r1" });
    w.carry("andrew", "r1-a");
    w.carry("candace", "r1-c");
    expect(await mergeDuplicateItems(w.store, {} as any)).toEqual([]);
    expect(w.store.notes.size).toBe(5);
  });

  it("doesn't merge things that only share a name across kinds", async () => {
    const w = world();
    w.note("andrew", "Andrew", "character");
    w.note("candace", "Candace", "character");
    w.note("x1", "Star", "item", { item_type: "Miscellaneous" });
    w.note("x2", "Star", "item", { item_type: "Rune" });
    w.carry("andrew", "x1");
    w.carry("candace", "x2");
    expect(await mergeDuplicateItems(w.store, {} as any)).toEqual([]);
  });
});

describe("a bow's two rolls", () => {
  it("Attack needs the right arrow equipped and takes none", () => {
    expect(RANGED_ATTACK_USES).toMatchObject({ match: "ammo_type", only: "equipped", qty: "0", ready: true });
    expect((RANGED_ATTACK_USES as any).breaks).toBeUndefined();
  });

  it("Damage fires one, adds its bonus and rolls whether it breaks", () => {
    expect(RANGED_DAMAGE_USES).toMatchObject({ match: "ammo_type", only: "equipped", qty: "1", breaks: "break_chance", add: "damage_bonus" });
    expect((RANGED_DAMAGE_USES as any).ready).toBeUndefined();
  });
});
