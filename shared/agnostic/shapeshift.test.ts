/**
 * Shapeshifting: one creature wearing several sheets. What ties them together
 * is an ability with a number on it, and what crosses a shift is the share of
 * each pool rather than the number in it.
 */
import { describe, it, expect } from "vitest";
import {
  abilitiesOf, abilityGroup, carryPool, formsOf, groupOf, groupOfSheet, sameCreature, shiftCarries, shiftSettings,
  shiftIndex, sharedShapes, shiftAbilityOf, shareLead, tokenBarsOf,
  type ShiftField, type ShiftWorld,
} from "./shapeshift";

/** A little table: sheets, their values, and what's connected to what. */
function world(
  sheets: Record<string, { type: string; isTemplate?: boolean; values?: Record<string, unknown> }>,
  links: Array<[from: string, to: string, label: string, reverse: string]>,
): ShiftWorld {
  return {
    ids: () => Object.keys(sheets),
    type: (id) => sheets[id]?.type,
    isTemplate: (id) => !!sheets[id]?.isTemplate,
    value: (id, key) => sheets[id]?.values?.[key],
    linked: (id, label) => links.flatMap(([f, t, l, r]) => (f === id && l === label ? [t] : t === id && r === label ? [f] : [])),
  };
}

const shifter = (group: number, on = true) => ({ type: "ability", values: { shapeshift: on, shift_group: group } });
/** A character holding an ability: the character's list is "abilities", the ability's way back is "holder". */
const holds = (sheet: string, ability: string): [string, string, string, string] => [sheet, ability, "abilities", "holder"];

describe("what makes a form", () => {
  it("ties two sheets together by the number on their abilities", () => {
    const w = world(
      { druid: { type: "character" }, bear: { type: "beast" }, a1: shifter(7), a2: shifter(7) },
      [holds("druid", "a1"), holds("bear", "a2")],
    );
    expect(groupOfSheet(w, "druid")).toBe(7);
    expect(sameCreature(w, "druid", "bear")).toBe(true);
    expect(formsOf(w, 7).sort()).toEqual(["bear", "druid"]);
  });

  it("leaves out a sheet whose number doesn't match", () => {
    const w = world(
      { druid: { type: "character" }, bear: { type: "beast" }, wolf: { type: "beast" }, a1: shifter(7), a2: shifter(7), a3: shifter(9) },
      [holds("druid", "a1"), holds("bear", "a2"), holds("wolf", "a3")],
    );
    expect(formsOf(w, 7).sort()).toEqual(["bear", "druid"]);
    expect(sameCreature(w, "druid", "wolf")).toBe(false);
  });

  it("leaves out a sheet whose ability isn't a shapeshifting one", () => {
    const w = world(
      { druid: { type: "character" }, bear: { type: "beast" }, a1: shifter(7), a2: shifter(7, false) },
      [holds("druid", "a1"), holds("bear", "a2")],
    );
    expect(formsOf(w, 7)).toEqual(["druid"]);
  });

  it("counts no number at all as no creature, nobody is linked by leaving it blank", () => {
    const w = world(
      { druid: { type: "character" }, bear: { type: "beast" }, a1: shifter(0), a2: shifter(0) },
      [holds("druid", "a1"), holds("bear", "a2")],
    );
    expect(groupOfSheet(w, "druid")).toBe(0);
    expect(sameCreature(w, "druid", "bear")).toBe(false);
    expect(formsOf(w, 0)).toEqual([]);
  });

  it("never counts a template as a form", () => {
    const w = world(
      { tpl: { type: "character", isTemplate: true }, bear: { type: "beast" }, a1: shifter(3), a2: shifter(3) },
      [holds("tpl", "a1"), holds("bear", "a2")],
    );
    expect(formsOf(w, 3)).toEqual(["bear"]);
  });

  it("doesn't make a sword or a wound into a form", () => {
    const w = world(
      { druid: { type: "character" }, sword: { type: "item" }, a1: shifter(2), a2: shifter(2) },
      [holds("druid", "a1"), holds("sword", "a2")],
    );
    expect(formsOf(w, 2)).toEqual(["druid"]);
  });

  it("finds an ability held inside another ability", () => {
    const w = world(
      { druid: { type: "character" }, outer: { type: "ability" }, inner: shifter(5), bear: { type: "beast" }, a2: shifter(5) },
      [holds("druid", "outer"), holds("outer", "inner"), holds("bear", "a2")],
    );
    expect(abilitiesOf(w, "druid").sort()).toEqual(["inner", "outer"]);
    expect(groupOfSheet(w, "druid")).toBe(5);
    expect(formsOf(w, 5).sort()).toEqual(["bear", "druid"]);
  });
});

describe("asking from wherever you happen to be", () => {
  const w = world(
    { druid: { type: "character" }, bear: { type: "beast" }, a1: shifter(7), a2: shifter(7), asp: { type: "aspect" }, plain: { type: "ability" } },
    [holds("druid", "a1"), holds("bear", "a2"), ["asp", "a1", "ability", "aspects"], holds("druid", "plain")],
  );

  it("answers from the ability itself", () => expect(groupOf(w, "a1")).toBe(7));
  it("answers from one of its aspects", () => expect(groupOf(w, "asp")).toBe(7));
  it("answers from the character holding it", () => expect(groupOf(w, "druid")).toBe(7));
  it("answers from another ability that character holds", () => expect(groupOf(w, "plain")).toBe(7));
  it("says nothing for a sheet with no shapeshifting anywhere near it", () => {
    const lone = world({ guard: { type: "npc" } }, []);
    expect(groupOf(lone, "guard")).toBe(0);
  });
  it("only counts an ability that is switched on", () => {
    expect(abilityGroup(w, "plain")).toBe(0);
    expect(abilityGroup(w, "a1")).toBe(7);
  });
});

describe("what a shift carries over", () => {
  it("keeps the share of the pool, not the number (1 of 10 → 10 of 100)", () => {
    expect(carryPool(1, 10, 100)).toBe(10);
  });

  it("keeps it the other way too (10 of 100 → 1 of 10)", () => {
    expect(carryPool(10, 100, 10)).toBe(1);
  });

  it("comes out of a shift untouched when nothing was spent", () => {
    expect(carryPool(10, 10, 100)).toBe(100);
    expect(carryPool(100, 100, 10)).toBe(10);
  });

  it("leaves the dead dead", () => {
    expect(carryPool(0, 10, 100)).toBe(0);
    expect(carryPool(-5, 10, 100)).toBe(0);
  });

  it("never rounds a living creature down to nothing", () => {
    expect(carryPool(1, 100, 10)).toBe(1);
  });

  it("never comes out over the new maximum", () => {
    expect(carryPool(999, 10, 50)).toBe(50);
  });

  it("copes with a form that has no maximum to speak of", () => {
    expect(carryPool(7, 0, 0)).toBe(7);
    expect(carryPool(7, 0, 5)).toBe(5);
  });
});

/** A sheet's fields as the server holds them: a C.A. character's pools and their shields. */
function sheet(v: { hp: number; hp_max: number; temp_hp?: number; energy?: number; usable_energy?: number; temp_energy?: number; focus?: number; focus_max?: number }) {
  const m = new Map<string, ShiftField>();
  m.set("hp", { type: "number", value: v.hp, options: { shield: "temp_hp" } });
  m.set("hp_max", { type: "formula", value: null, eff: v.hp_max });
  if (v.temp_hp !== undefined) m.set("temp_hp", { type: "number", value: v.temp_hp });
  if (v.energy !== undefined) m.set("energy", { type: "number", value: v.energy, options: { shield: "temp_energy" } });
  if (v.usable_energy !== undefined) m.set("usable_energy", { type: "formula", value: null, eff: v.usable_energy });
  if (v.temp_energy !== undefined) m.set("temp_energy", { type: "number", value: v.temp_energy });
  if (v.focus !== undefined) m.set("focus", { type: "number", value: v.focus });
  if (v.focus_max !== undefined) m.set("focus_max", { type: "formula", value: null, eff: v.focus_max });
  return m;
}
const asObject = (list: Array<{ key: string; value: number }>) => Object.fromEntries(list.map((c) => [c.key, c.value]));

describe("everything a shift writes on the new shape", () => {
  it("keeps the share of each pool (a quarter of 50 health is a quarter of 500)", () => {
    const rowan = sheet({ hp: 13, hp_max: 50, energy: 40, usable_energy: 80, focus: 3, focus_max: 6 });
    const bear = sheet({ hp: 470, hp_max: 500, energy: 5000, usable_energy: 5000, focus: 36, focus_max: 36 });
    const got = asObject(shiftCarries(rowan, bear));
    expect(got.hp).toBe(130);
    expect(got.energy).toBe(2500);
    expect(got.focus).toBe(18);
  });

  it("brings temporary health and energy across as they are, not as a share", () => {
    const rowan = sheet({ hp: 50, hp_max: 50, temp_hp: 10, energy: 80, usable_energy: 80, temp_energy: 7 });
    const bear = sheet({ hp: 500, hp_max: 500, temp_hp: 0, energy: 5000, usable_energy: 5000, temp_energy: 0 });
    const got = asObject(shiftCarries(rowan, bear));
    expect(got.temp_hp).toBe(10);
    expect(got.temp_energy).toBe(7);
  });

  it("clears the new shape's temporary health when the old one had none left", () => {
    // Otherwise a bear's old shield would still be sitting there from last time.
    const rowan = sheet({ hp: 50, hp_max: 50, temp_hp: 0 });
    const bear = sheet({ hp: 500, hp_max: 500, temp_hp: 25 });
    expect(asObject(shiftCarries(rowan, bear)).temp_hp).toBe(0);
  });

  it("writes nothing to a shape that hasn't got the field", () => {
    const rowan = sheet({ hp: 50, hp_max: 50, temp_hp: 10 });
    const bear = sheet({ hp: 500, hp_max: 500 });
    expect(shiftCarries(rowan, bear).map((c) => c.key)).toEqual(["hp"]);
  });
});

describe("the campaign's settings after a shift", () => {
  const settings = () => ({
    tracker: { placement: "left", pinned: ["austin", "rowan", "candace"] },
    assigned: { alice: "austin", bob: "rowan" } as Record<string, string>,
  });

  it("puts the new shape in the same tracker spot", () => {
    expect(shiftSettings(settings(), "rowan", "bear")!.tracker.pinned).toEqual(["austin", "bear", "candace"]);
  });

  it("makes whoever played the old shape the one playing the new", () => {
    const next = shiftSettings(settings(), "rowan", "bear")!;
    expect(next.assigned).toEqual({ alice: "austin", bob: "bear" });
    expect(next.tracker.placement).toBe("left");
  });

  it("shifting back puts both back as they were", () => {
    const there = shiftSettings(settings(), "rowan", "bear")!;
    expect(shiftSettings(there, "bear", "rowan")).toEqual(settings());
  });

  it("moves the player even when the shape isn't on the tracker", () => {
    const s = { ...settings(), tracker: { placement: "left", pinned: ["austin"] } };
    const next = shiftSettings(s, "rowan", "bear")!;
    expect(next.assigned!.bob).toBe("bear");
    expect(next.tracker.pinned).toEqual(["austin"]);
  });

  it("says nothing changed when neither the tracker nor any player had the old shape", () => {
    expect(shiftSettings({ tracker: { pinned: ["austin"] }, assigned: { alice: "austin" } }, "rowan", "bear")).toBeNull();
  });

  it("doesn't leave the creature on the tracker twice if the new shape was already pinned", () => {
    const s = { ...settings(), tracker: { placement: "left", pinned: ["austin", "rowan", "bear"] } };
    expect(shiftSettings(s, "rowan", "bear")!.tracker.pinned).toEqual(["austin", "bear"]);
  });
});

describe("shapes that share their values", () => {
  const sharing = (group: number) => ({ type: "ability", values: { shapeshift: true, shift_group: group, shift_shared: true } });
  // A druid who keeps her own values, three beasts that share, one more that keeps its own.
  const w = world(
    { druid: { type: "character" }, bear: { type: "beast" }, wolf: { type: "beast" }, hawk: { type: "beast" }, drake: { type: "beast" },
      a1: shifter(7), a2: sharing(7), a3: sharing(7), a4: sharing(7), a5: shifter(7) },
    [holds("druid", "a1"), holds("bear", "a2"), holds("wolf", "a3"), holds("hawk", "a4"), holds("drake", "a5")],
  );
  const ix = shiftIndex(w);

  it("keeps its own values unless the box is ticked", () => {
    expect([...ix.shared].sort()).toEqual(["bear", "hawk", "wolf"]);
    expect(sharedShapes(ix, "druid")).toEqual([]);
    expect(sharedShapes(ix, "drake")).toEqual([]);
  });
  it("shares with every other shared shape of the same creature", () => {
    expect(sharedShapes(ix, "bear").sort()).toEqual(["hawk", "wolf"]);
  });
  it("never shares with another creature's shapes", () => {
    const w2 = world(
      { bear: { type: "beast" }, wolf: { type: "beast" }, a2: sharing(7), a3: sharing(8) },
      [holds("bear", "a2"), holds("wolf", "a3")],
    );
    expect(sharedShapes(shiftIndex(w2), "bear")).toEqual([]);
  });
  it("finds the ability that holds a shape's box", () => {
    expect(shiftAbilityOf(w, "wolf", 7)).toBe("a3");
    expect(shiftAbilityOf(w, "wolf", 9)).toBe(null);
  });
  it("takes the values from the shape being played", () => {
    expect(shareLead(["bear", "wolf", "hawk"], (id) => id === "hawk", new Set(["bear"]))).toBe("hawk");
  });
  it("gives a newly ticked shape the creature's values, not the other way round", () => {
    expect(shareLead(["bear", "wolf"], () => false, new Set(["bear"]))).toBe("wolf");
  });
});

describe("the bars over a token", () => {
  const byType = {
    character: [{ id: "hp", value: "hp" }, { id: "en", value: "energy" }],
    beast: [{ id: "hp", value: "hp" }],
  };
  it("go by the kind of sheet", () => expect(tokenBarsOf({ type: "beast" }, byType).map((b) => b.id)).toEqual(["hp"]));
  it("stay a character's on a shape it has shifted into, energy and all", () => {
    expect(tokenBarsOf({ type: "beast", shiftGroup: 7 }, byType).map((b) => b.id)).toEqual(["hp", "en"]);
  });
  it("are the sheet's own when it has some", () => {
    expect(tokenBarsOf({ type: "beast", shiftGroup: 7, tokenBars: [{ id: "x", value: "focus" }] }, byType).map((b) => b.id)).toEqual(["x"]);
  });
});
