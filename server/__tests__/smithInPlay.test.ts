/**
 * The smith changing things that are already in play, and the item each one
 * was copied from.
 *
 * "Make the bow Candace has 1d10" was refused: the bow was approved, so its
 * rolls were out of reach. A GM asks that about something at the table, so
 * now it is done, to Candace's bow and the bow it was handed out from, so the
 * next one is the same. "Every player's dagger" reaches every copy.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

vi.mock("../agnostic/snapshot", () => ({ createFromSnapshot: vi.fn(), copyNotes: vi.fn(), takeSnapshot: vi.fn() }));
vi.mock("../agnostic/ops", () => ({ runOp: vi.fn(async () => ({ ok: true })) }));

import { runTune, findSheet, reachOf, baseOf, holdersOf, carriedText, itemsText, sameThing, runPcTurn } from "../itemSmithChat";
import { readAnswer } from "../itemSmithPc";
import * as pc from "../itemSmithPc";
import { defaultWeaponDie } from "@shared/agnostic/weaponDice";
import { applyWeaponType } from "../agnostic/weaponTypes";
import { WEAPON_TYPE_FIELD } from "@shared/agnostic/caSkills";

const APPROVED = "Gear/Weapons";

function world() {
  const notes = new Map<string, any>();
  const fieldsByNote = new Map<string, Map<string, any>>();
  const links = new Map<string, any>();
  const actions = new Map<string, any>();
  const s: any = {
    notes, fieldsByNote, links, actions,
    linksOf: (id: string) => Array.from(links.values()).filter((l: any) => l.fromNoteId === id || l.toNoteId === id),
    putLink: async (l: any) => { links.set(l.id, l); },
    removeLink: async (id: string) => { links.delete(id); },
    actionsOf: (id: string) => Array.from(actions.values()).filter((a: any) => a.noteId === id),
    putAction: async (a: any) => { actions.set(a.id, a); },
    removeAction: async (id: string) => { actions.delete(id); },
    run: async (fn: any) => fn({}),
    putField: async (f: any) => { if (!fieldsByNote.has(f.noteId)) fieldsByNote.set(f.noteId, new Map()); fieldsByNote.get(f.noteId)!.set(f.key, f); },
    putNote: async (n: any) => { notes.set(n.id, n); },
    removeNote: async (id: string) => { notes.delete(id); },
  };
  const note = (id: string, name: string, type: string, extra: any = {}) => {
    notes.set(id, { id, name, type, isTemplate: false, folder: APPROVED, ...extra });
    fieldsByNote.set(id, new Map());
    return notes.get(id);
  };
  /** A weapon with a Damage roll and an Attack roll, like the CA weapon template gives. */
  const weapon = (id: string, name: string, die = "6", extra: any = {}) => {
    note(id, name, "item", extra);
    s.putField({ noteId: id, key: "weight", type: "number", value: 2 });
    actions.set(`${id}-dmg`, { id: `${id}-dmg`, noteId: id, name: "Damage", options: { roll: { via: "owner", count: "1", die, add: "", bonus: "damage_bonus", costs: [], scale: { step: "20", pay: "energy" } } } });
    actions.set(`${id}-atk`, { id: `${id}-atk`, noteId: id, name: "Attack", options: { roll: { via: "owner", count: "1", die: "20", add: "", bonus: "accuracy", costs: [] } } });
    return id;
  };
  /** A character carrying a copy. */
  const carry = (who: string, itemId: string) => {
    links.set(`${who}-${itemId}`, { id: `${who}-${itemId}`, fromNoteId: who, toNoteId: itemId, label: "items" });
  };
  const die = (id: string) => actions.get(`${id}-dmg`).options.roll.die;
  return { store: s, note, weapon, carry, die };
}

/** A campaign with a bow handed out to Candace, and daggers handed out to two players. */
function campaign() {
  const w = world();
  w.note("tpl", "CA Weapon", "item", { isTemplate: true, folder: "Templates" });
  w.note("candace", "Candace", "character");
  w.note("bram", "Bram", "character");
  w.note("ivy", "Ivy", "character");
  w.weapon("bow", "Bow", "6", { copyOf: "tpl" });
  w.weapon("bow-c", "Bow", "6", { copyOf: "bow" });
  w.carry("candace", "bow-c");
  w.weapon("dagger", "Dagger", "4", { copyOf: "tpl" });
  w.weapon("dagger-b", "Dagger", "4", { copyOf: "dagger" });
  w.weapon("dagger-i", "Dagger", "4", { copyOf: "dagger" });
  w.carry("bram", "dagger-b");
  w.carry("ivy", "dagger-i");
  return w;
}

describe("finding the one somebody meant", () => {
  it("finds the copy on a named character", () => {
    const w = campaign();
    expect(findSheet(w.store, "Bow", undefined, "Candace").note?.id).toBe("bow-c");
    expect(findSheet(w.store, "Dagger", undefined, "Ivy").note?.id).toBe("dagger-i");
  });

  it("says so when that character has nothing of that name", () => {
    const w = campaign();
    expect(findSheet(w.store, "Bow", undefined, "Bram").why).toMatch(/Bram has nothing called "Bow"/);
  });

  it("takes the item itself when the name only matches it and its copies", () => {
    // Before, every dagger anybody carried made "Dagger" ambiguous.
    const w = campaign();
    expect(findSheet(w.store, "Dagger").note?.id).toBe("dagger");
  });

  it("says who has which when two different items share a name", () => {
    const w = campaign();
    w.weapon("dagger2", "Dagger", "4");
    w.carry("bram", "dagger2");
    const out = findSheet(w.store, "Dagger");
    expect(out.note).toBeUndefined();
    expect(out.why).toMatch(/on Bram/);
  });

  it("never takes a template as the item a copy came from", () => {
    const w = campaign();
    expect(baseOf(w.store, w.store.notes.get("bow")).id).toBe("bow");
    expect(reachOf(w.store, w.store.notes.get("bow"), true).map((n) => n.id).sort()).toEqual(["bow", "bow-c"]);
  });

  it("knows who is carrying a copy", () => {
    const w = campaign();
    expect(holdersOf(w.store, w.store.notes.get("bow-c")).map((n) => n.name)).toEqual(["Candace"]);
  });
});

describe("changing a roll on something in play", () => {
  it("does it, on the copy and the item it was copied from", async () => {
    const w = campaign();
    const out = await runTune(w.store, [{ sheet: "Bow", on: "Candace", every_copy: false, roll: "Damage", die: "10", count: "", bonus: "", note: "" } as any]);
    expect(out.failed).toEqual([]);
    expect(w.die("bow-c")).toBe("10");
    expect(w.die("bow")).toBe("10");
    expect(out.made[0].note).toMatch(/in play/);
    expect(out.made[0].note).toMatch(/Candace/);
    expect(out.made[0].note).toMatch(/copied from/);
  });

  it("keeps the Damage Die cost in step with the die", async () => {
    const w = campaign();
    await runTune(w.store, [{ sheet: "Bow", on: "Candace", roll: "Damage", die: "10" } as any]);
    expect(w.store.actions.get("bow-c-dmg").options.roll.scale.step).toBe("30");
  });

  it("leaves other people's copies alone unless asked for every copy", async () => {
    const w = campaign();
    await runTune(w.store, [{ sheet: "Dagger", on: "Bram", roll: "Damage", die: "6" } as any]);
    expect(w.die("dagger-b")).toBe("6");
    expect(w.die("dagger")).toBe("6");
    expect(w.die("dagger-i")).toBe("4");
  });

  it("changes every copy when asked: every player's dagger", async () => {
    const w = campaign();
    const out = await runTune(w.store, [{ sheet: "Dagger", on: "", every_copy: true, roll: "Damage", die: "6" } as any]);
    expect(out.failed).toEqual([]);
    for (const id of ["dagger", "dagger-b", "dagger-i"]) expect(w.die(id), id).toBe("6");
    expect(out.made[0].note).toMatch(/2 copies/);
  });

  it("never touches the template", async () => {
    const w = campaign();
    w.store.actions.set("tpl-dmg", { id: "tpl-dmg", noteId: "tpl", name: "Damage", options: { roll: { count: "1", die: "8", costs: [] } } });
    await runTune(w.store, [{ sheet: "Bow", on: "Candace", every_copy: true, roll: "Damage", die: "10" } as any]);
    expect(w.store.actions.get("tpl-dmg").options.roll.die).toBe("8");
  });
});

describe("the computer's answers carry whose copy too", () => {
  it("reads on and every_copy from a change, a tune and a strip", () => {
    const a = readAnswer({
      reply: "ok",
      change: [{ id: "Bow", on: "Candace", every_copy: "false", name: "Bow", values: [], note: "" }],
      tune: [{ sheet: "Dagger", on: "", every_copy: "true", roll: "Damage", die: "6" }],
      strip: [{ sheet: "Bow", on: "Candace", every_copy: true, button: "Attack" }],
    })!;
    expect(a.change[0]).toMatchObject({ on: "Candace", every_copy: false });
    expect(a.tune[0]).toMatchObject({ on: "", every_copy: true });
    expect(a.strip[0]).toMatchObject({ on: "Candace", every_copy: true });
  });
});

describe("a whole turn on the owner's computer", () => {
  beforeEach(() => { pc.clearQueue(); pc.forgetPc(); });

  const answer = async (s: any, said: any) => {
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "go", act: { viewer: { isGM: true, userId: "gm" }, host: {} } as any });
    for (let i = 0; i < 200; i++) {
      const job = pc.claim();
      if (job) { pc.finish(job.id, readAnswer(said)!); break; }
      await new Promise((r) => setTimeout(r, 2));
    }
    return turn;
  };

  it("does the GM's ask: Candace's bow 1d10 and every dagger 1d6", async () => {
    const w = campaign();
    const out = await answer(w.store, {
      reply: "Done.",
      tune: [
        { sheet: "Bow", on: "Candace", every_copy: "false", roll: "Damage", die: "10", count: "", bonus: "", note: "" },
        { sheet: "Dagger", on: "", every_copy: "true", roll: "Damage", die: "6", count: "", bonus: "", note: "" },
      ],
    });
    expect(out.reply).not.toMatch(/can't be changed|isn't waiting/);
    expect(w.die("bow-c")).toBe("10");
    expect(w.die("bow")).toBe("10");
    for (const id of ["dagger", "dagger-b", "dagger-i"]) expect(w.die(id), id).toBe("6");
  });

  it("changes a value on the copy and the item it came from", async () => {
    const w = campaign();
    await answer(w.store, { reply: "ok", change: [{ id: "Bow", on: "Candace", every_copy: "false", name: "Bow", values: [{ key: "weight", value: "3" }], note: "" }] });
    expect(w.store.fieldsByNote.get("bow-c").get("weight").value).toBe(3);
    expect(w.store.fieldsByNote.get("bow").get("weight").value).toBe(3);
  });

  it("takes a button off something in play, and off the item it came from", async () => {
    const w = campaign();
    await answer(w.store, { reply: "ok", strip: [{ sheet: "Bow", on: "Candace", every_copy: "false", button: "Attack", note: "" }] });
    expect(w.store.actions.has("bow-c-atk")).toBe(false);
    expect(w.store.actions.has("bow-atk")).toBe(false);
  });

  it("makes one item for two people, not one each", async () => {
    const w = campaign();
    const snap = await import("../agnostic/snapshot");
    vi.mocked(snap.takeSnapshot).mockResolvedValue({} as any);
    vi.mocked(snap.createFromSnapshot).mockImplementation(async (store: any, _s: any, opts: any) => {
      const id = `made-${store.notes.size}`;
      store.notes.set(id, { id, name: opts.name, type: "item", folder: opts.folder, isTemplate: false, ownerIds: [] });
      store.fieldsByNote.set(id, new Map());
      return store.notes.get(id);
    });
    w.store.notes.get("tpl").type = "item";
    const out = await answer(w.store, {
      reply: "ok",
      make: [
        { template: "CA Weapon", type: "item", name: "Rations", values: [], note: "" },
        { template: "CA Weapon", type: "item", name: "rations", values: [], note: "" },
        { template: "CA Weapon", type: "item", name: "Bow", values: [], note: "" },
      ],
    });
    const named = (n: string) => Array.from(w.store.notes.values()).filter((x: any) => !x.isTemplate && x.name.toLowerCase() === n && !x.copyOf);
    expect(named("rations")).toHaveLength(1);
    // A bow already exists (and Candace has a copy): that one is used, not a third.
    expect(Array.from(w.store.notes.values()).filter((x: any) => !x.isTemplate && x.name === "Bow")).toHaveLength(2);
    expect(out.reply, out.reply).toMatch(/already an item called "Bow"/);
  });

  it("treats one and many as the same thing", () => {
    expect(sameThing("Ration", "Rations")).toBe(true);
    expect(sameThing("arrow", "Arrows")).toBe(true);
    expect(sameThing("Trail  Rations", "trail ration")).toBe(true);
    expect(sameThing("Glass", "Glass")).toBe(true);
    expect(sameThing("Bow", "Bowl")).toBe(false);
    expect(sameThing("", "")).toBe(false);
  });

  it("doesn't make a Ration when there are Rations, and gives those instead", async () => {
    const w = campaign();
    w.note("rations", "Rations", "item");
    const out = await answer(w.store, {
      reply: "ok",
      make: [{ template: "CA Weapon", type: "item", name: "Ration", values: [], note: "" }],
      give: [{ sheet: "Ration", to: "Ivy", qty: "2", note: "" }],
    });
    expect(Array.from(w.store.notes.values()).filter((x: any) => /^rations?$/i.test(x.name))).toHaveLength(1);
    expect(out.reply).toMatch(/already an item called "Rations"/);
    const ops = await import("../agnostic/ops");
    expect(vi.mocked(ops.runOp).mock.calls.at(-1)?.[1]).toMatchObject({ op: "note.attach", noteId: "rations", hostNoteId: "ivy" });
  });

  it("gives a copy of something only one person has, and they keep theirs", async () => {
    const w = campaign();
    const snap = await import("../agnostic/snapshot");
    vi.mocked(snap.takeSnapshot).mockResolvedValue({} as any);
    vi.mocked(snap.createFromSnapshot).mockImplementation(async (store: any, _s: any, opts: any) => {
      const id = `copy-${store.notes.size}`;
      store.notes.set(id, { id, name: opts.name, type: "item", folder: opts.folder, isTemplate: false, ownerIds: [], copyOf: opts.copyOf });
      store.fieldsByNote.set(id, new Map([["qty", { key: "qty", value: 1, noteId: id }]]));
      return store.notes.get(id);
    });
    // A torch the GM put straight onto Bram: there is no other Torch.
    w.note("torch", "Torch", "item", { copyOf: "tpl" });
    w.carry("bram", "torch");
    await answer(w.store, {
      reply: "ok",
      make: [{ template: "CA Weapon", type: "item", name: "Torch", values: [], note: "" }],
      give: [{ sheet: "Torch", to: "Ivy", qty: "3", note: "" }],
    });
    const torches = Array.from(w.store.notes.values()).filter((x: any) => x.name === "Torch");
    expect(torches).toHaveLength(2);
    const given = torches.find((x: any) => x.id !== "torch")!;
    expect(given.copyOf).toBe("torch");
    expect(w.store.fieldsByNote.get(given.id).get("qty").value).toBe(3);
    const ops = await import("../agnostic/ops");
    expect(vi.mocked(ops.runOp).mock.calls.at(-1)?.[1]).toMatchObject({ op: "note.attach", noteId: given.id, hostNoteId: "ivy" });
    // Bram keeps his.
    expect(holdersOf(w.store, w.store.notes.get("torch")).map((n: any) => n.id)).toEqual(["bram"]);
  });

  it("tells the computer every item the campaign has, once each", () => {
    const w = campaign();
    const said = itemsText(w.store);
    expect(said).toMatch(/Bow/);
    expect(said).toMatch(/Dagger/);
    expect(said.match(/Dagger/g)).toHaveLength(1);
  });

  it("tells the computer what each character is carrying", () => {
    const w = campaign();
    const said = carriedText(w.store);
    expect(said).toMatch(/Candace: Bow \(Damage d6, Attack d20\)/);
    expect(said).toMatch(/Bram: Dagger/);
  });
});

describe("the base damage of a weapon", () => {
  it("is the GM's table", () => {
    expect(defaultWeaponDie("Daggers")).toBe(6);
    expect(defaultWeaponDie("Sword")).toBe(8);
    expect(defaultWeaponDie("Longsword")).toBe(8);
    expect(defaultWeaponDie("Greatswords")).toBe(10);
    expect(defaultWeaponDie("Great Sword")).toBe(10);
    expect(defaultWeaponDie("Shortbows")).toBe(8);
    expect(defaultWeaponDie("Short Bow")).toBe(8);
    expect(defaultWeaponDie("Bow")).toBe(10);
    expect(defaultWeaponDie("Longbow")).toBe(10);
  });

  it("is nothing for a weapon not on it, and a crossbow is not a bow", () => {
    expect(defaultWeaponDie("Spear")).toBe(null);
    expect(defaultWeaponDie("Crossbow")).toBe(null);
  });

  it("reads the kind first, then the weapon's own name", () => {
    expect(defaultWeaponDie("Shortbows", "Elven Bow")).toBe(8);
    expect(defaultWeaponDie("Hunting Gear", "Rusty Dagger")).toBe(6);
  });

  const kindWorld = () => {
    const w = world();
    for (const k of ["Daggers", "Greatswords", "Spears"]) w.note(k, k, "weapon_type");
    const blade = w.weapon("blade", "Blade", "8");
    w.store.putField({ noteId: blade, key: WEAPON_TYPE_FIELD, type: "select", value: "None", options: {} });
    const pick = async (kind: string) => { w.store.fieldsByNote.get(blade).get(WEAPON_TYPE_FIELD).value = kind; await applyWeaponType(w.store, blade, {} as any); };
    return { w, pick };
  };

  it("follows the kind a weapon is given", async () => {
    const { w, pick } = kindWorld();
    await pick("Daggers");
    expect(w.die("blade")).toBe("6");
    expect(w.store.actions.get("blade-dmg").options.roll.scale.step).toBe("20");
    await pick("Greatswords");
    expect(w.die("blade")).toBe("10");
    await pick("Spears");
    expect(w.die("blade")).toBe("8");
  });

  it("never changes a die somebody chose", async () => {
    const { w, pick } = kindWorld();
    w.store.actions.get("blade-dmg").options.roll.die = "12";
    await pick("Daggers");
    expect(w.die("blade")).toBe("12");
  });
});
