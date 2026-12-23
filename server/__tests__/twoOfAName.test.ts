/**
 * Two sheets, one name, and which one was meant.
 *
 * Making a sword makes two sheets: the Sword, and the Sword weapon kind it
 * belongs to. That is the rule, so the names collide on EVERY weapon the
 * smith makes, not occasionally. Then the next thing it does — change the
 * damage roll on "Sword" — found two sheets, refused, and told the GM to
 * say which by id. Which the GM cannot do and should not have to.
 *
 * Refusing was right when the two are genuinely both candidates. The point
 * here is that they usually are not: a weapon kind is a category, and only
 * one of the two has a damage roll on it anyway.
 *
 * So the caller says what it needs the sheet to have, a category loses a
 * tie against a real thing, and the refusal is kept for the case where it
 * is still a coin flip.
 */
import { describe, it, expect, vi } from "vitest";
vi.mock("../agnostic/snapshot", () => ({ createFromSnapshot: vi.fn(), copyNotes: vi.fn(), takeSnapshot: vi.fn() }));
import { findSheet, findRoll, runTune } from "../itemSmithChat";
import { pendingFolderFor } from "@shared/agnostic/smithFolders";

function world() {
  const notes = new Map<string, any>();
  const actions = new Map<string, any[]>();
  const store: any = {
    notes,
    actionsOf: (id: string) => actions.get(id) ?? [],
    linksOf: () => [],
  };
  const sheet = (id: string, name: string, type: string, rolls: string[] = []) => {
    notes.set(id, { id, name, type, isTemplate: false, folder: pendingFolderFor(type) });
    // options.roll and not just a name: that is what makes it a roll, and a
    // stand-in without it quietly makes the narrowing match nothing, which
    // is a test that passes for the wrong reason.
    actions.set(id, rolls.map((r) => ({
      id: `${id}_${r}`, name: r, noteId: id,
      options: { roll: { die: "6", count: "1", bonus: "", costs: [] } },
    })));
    return id;
  };
  return { store, sheet };
}

/** The exact shape that broke: a sword and its kind, made together. */
function sword() {
  const w = world();
  w.sheet("i1", "Sword", "item", ["Damage"]);
  w.sheet("k1", "Sword", "weapon_type", []);
  return w;
}

describe("a weapon and the kind named after it", () => {
  it("picks the one that has the roll being changed", () => {
    const w = sword();
    const got = findSheet(w.store, "Sword", (n) => !!findRoll(w.store, n.id, "Damage"));
    expect(got.note?.id).toBe("i1");
  });

  it("picks the thing over the category when nothing narrows it", () => {
    // "Put a picture on Sword" means the sword. Nobody illustrates a
    // category, and the smith asks for this on every weapon it makes.
    expect(findSheet(sword().store, "Sword").note?.id).toBe("i1");
  });

  it("still gives you the kind when you ask by id", () => {
    expect(findSheet(sword().store, "k1").note?.id).toBe("k1");
  });

  it("does not quietly pick when the narrowing matches both", () => {
    const w = world();
    w.sheet("a", "Sword", "item", ["Damage"]);
    w.sheet("b", "Sword", "item", ["Damage"]);
    const got = findSheet(w.store, "Sword", (n) => w.store.actionsOf(n.id).length > 0);
    expect(got.note).toBeUndefined();
    expect(got.why).toContain("say which by id");
  });

  it("does not quietly pick between two categories either", () => {
    const w = world();
    w.sheet("a", "Sword", "weapon_type");
    w.sheet("b", "Sword", "species");
    expect(findSheet(w.store, "Sword").note).toBeUndefined();
  });

  it("says what each one is, so the answer is readable", () => {
    const w = world();
    w.sheet("a", "Sword", "item", ["Damage"]);
    w.sheet("b", "Sword", "item", ["Damage"]);
    const why = findSheet(w.store, "Sword").why ?? "";
    expect(why).toContain("item");
    expect(why).toContain("a)");
  });

  it("falls back to the category when it is the only one left", () => {
    // Narrowing that rules out the real thing should not then refuse: the
    // kind is the only sheet that fits.
    const w = sword();
    const got = findSheet(w.store, "Sword", (n) => n.type === "weapon_type");
    expect(got.note?.id).toBe("k1");
  });

  it("is unbothered by a name that only one sheet has", () => {
    const w = sword();
    w.sheet("i2", "Dagger", "item");
    expect(findSheet(w.store, "Dagger").note?.id).toBe("i2");
  });

  it("still says so when the name is nobody's", () => {
    expect(findSheet(sword().store, "Halberd").why).toContain("no sheet called");
  });
});

describe("the ops that know what they need", () => {
  const src = require("fs").readFileSync(
    require("path").join(process.cwd(), "server/itemSmithChat.ts"), "utf8",
  );

  it("changing a roll asks for the sheet that has that roll", () => {
    expect(src).toMatch(/findSheet\(store, t\?\.sheet, \(n\) => !!findRoll\(store, n\.id, t\?\.roll\), t\?\.on\)/);
  });

  it("taking a button off asks for the sheet that has that button", () => {
    expect(src).toMatch(/findSheet\(store, x\?\.sheet, \(n\) =>/);
  });
});

/**
 * The failure as it actually happened, end to end.
 *
 * "Couldn't change a roll on 'Sword'" is the thing to fix. The two sheets
 * are not a bug, they are the rule: every weapon gets a kind. The bug is
 * that the next step could not then tell them apart and gave up.
 */
describe("changing the damage on a sword that has a kind of the same name", () => {
  function madeASword() {
    const w = world();
    w.sheet("i1", "Sword", "item", ["Damage"]);
    w.sheet("k1", "Sword", "weapon_type", []);
    const saved: any[] = [];
    w.store.fieldsByNote = new Map([["i1", new Map()], ["k1", new Map()]]);
    w.store.run = async (fn: any) => fn({});
    w.store.putAction = async (a: any) => { saved.push(a); };
    w.store.noteAt = () => null;
    return { ...w, saved };
  }

  it("goes through instead of asking which Sword", async () => {
    const w = madeASword();
    const out = await runTune(w.store, [{ sheet: "Sword", roll: "Damage", die: "8" }] as any);
    expect(out.failed).toEqual([]);
    expect(out.made).toHaveLength(1);
  });

  it("changes the roll on the sword, not on the kind", async () => {
    const w = madeASword();
    await runTune(w.store, [{ sheet: "Sword", roll: "Damage", die: "8" }] as any);
    expect(w.saved).toHaveLength(1);
    expect(w.saved[0].noteId).toBe("i1");
    expect(w.saved[0].options.roll.die).toBe("8");
  });

  it("still says so when the roll is on neither of them", async () => {
    const w = madeASword();
    const out = await runTune(w.store, [{ sheet: "Sword", roll: "Sneak", die: "8" }] as any);
    expect(out.failed[0]).toContain("no roll called");
  });
});
