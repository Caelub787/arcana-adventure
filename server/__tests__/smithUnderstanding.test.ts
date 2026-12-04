/**
 * What the smith is told about a template before it builds from one.
 *
 * It had the shape and not the meaning: a list of value keys and their
 * types, no idea what any of them were for, what they arrived set to, or
 * what buttons came with them. So it filled the form in. A potion that
 * silences your footsteps healed 2d6 HP and kept two healing buttons,
 * because the template said so and nothing said otherwise.
 *
 * None of that was a judgement made badly. It was a judgement it had no
 * way to make, and this is the material it needs to make it: what each
 * value does, in the app's own words; what it comes set to; and every
 * button on the sheet, step by step.
 */
import { describe, it, expect, vi } from "vitest";
vi.mock("../agnostic/snapshot", () => ({ createFromSnapshot: vi.fn(), copyNotes: vi.fn(), takeSnapshot: vi.fn() }));
import { APP_KNOWLEDGE, campaignKnowledge } from "../itemSmithKnowledge";
import { SMITH_TOOLS } from "../itemSmith";

/** The healing consumable, as the kit really builds it. */
function consumable() {
  const notes = new Map<string, any>([["t", { id: "t", name: "CA Consumable", type: "item", isTemplate: true }]]);
  const fieldsByNote = new Map<string, Map<string, any>>([["t", new Map<string, any>([
    ["heal_dice", { key: "heal_dice", label: "Heals (HP)", type: "dice", formula: "2d6", value: null, options: {} }],
    ["potency", { key: "potency", label: "Potency", type: "number", value: 0, options: { tooltip: "How well it was brewed. Adds to the heal; a failed brew is inert." } }],
    ["qty", { key: "qty", label: "Qty", type: "number", value: 1, options: {} }],
  ])]]);
  const actions = [
    { id: "a1", noteId: "t", name: "Heal HP", options: {}, steps: [
      { type: "roll", expr: "heal_dice", label: "Heal" },
      { type: "modify", target: "@owner.hp", op: "add", value: "heal" },
      { type: "modify", target: "qty", op: "subtract", value: "1" },
    ] },
    { id: "a2", noteId: "t", name: "Attack", options: { roll: { die: "20", count: "1", bonus: "accuracy", costs: [{ key: "energy", amount: "10" }] } }, steps: [] },
  ];
  return { notes, fieldsByNote, actionsOf: () => actions } as any;
}

/** The templates block the smith is sent, parsed back. */
function templates(store: any) {
  const text = campaignKnowledge(store);
  const from = text.indexOf("[");
  return JSON.parse(text.slice(from, text.indexOf("\n]", from) + 2));
}

describe("what each value is for", () => {
  it("is sent in the app's own words", () => {
    const f = templates(consumable())[0].fields.find((x: any) => x.key === "potency");
    expect(f.does).toMatch(/Adds to the heal/);
  });

  it("is left out when nobody wrote one", () => {
    const f = templates(consumable())[0].fields.find((x: any) => x.key === "qty");
    expect(f.does).toBeUndefined();
  });
});

describe("the buttons a template brings with it", () => {
  const of = (name: string) => templates(consumable())[0].buttons.find((b: any) => b.name === name);

  it("includes the ones that are not rolls, which was the blind spot", () => {
    // Clearing heal_dice and leaving this button is a button that heals
    // nothing. The smith could not see it existed.
    expect(of("Heal HP")).toBeTruthy();
    expect(of("Heal HP").kind).toBe("does something");
  });

  it("says what a non-roll button actually does, step by step", () => {
    const steps = of("Heal HP").steps.join(" | ");
    expect(steps).toMatch(/roll heal_dice/);
    expect(steps).toMatch(/@owner\.hp add/);
  });

  it("says what a roll rolls, what it adds and what it spends", () => {
    const attack = of("Attack");
    expect(attack.kind).toBe("roll");
    expect(attack.die).toBe("20");
    expect(attack.bonus).toBe("accuracy");
    expect(attack.costs).toBe("10 energy");
  });
});

describe("and it can act on what it now knows", () => {
  it("has a way to take a button off", () => {
    // Knowing the Heal HP button is wrong is no use without this.
    expect(SMITH_TOOLS.map((t) => t.name)).toContain("strip");
  });

  it("is told to read the template before it builds, and what to ask", () => {
    expect(APP_KNOWLEDGE).toMatch(/Before you make anything: know what you are making/);
    expect(APP_KNOWLEDGE).toMatch(/What should this thing DO\?/);
    expect(APP_KNOWLEDGE).toMatch(/What does the template already do that is wrong for it\?/);
  });

  it("is walked through the potion that silences footsteps", () => {
    // The actual bug, written down as the worked example, because it is
    // the shape of every version of this mistake.
    expect(APP_KNOWLEDGE).toMatch(/silences your footsteps/);
    expect(APP_KNOWLEDGE).toMatch(/strip it/);
  });

  it("is told a d20 and a DC is a d20 and a DC", () => {
    expect(APP_KNOWLEDGE).toMatch(/Not a healing die, not a damage die/);
  });
});
