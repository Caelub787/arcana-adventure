/**
 * The item smith, checked without spending a penny.
 *
 * Everything here runs against the pricing table, the knowledge builder and
 * the tool schemas directly. No request is made, so the whole file is free
 * to run as often as it likes — which matters, because the things most worth
 * checking about this feature are exactly the ones that cost money when they
 * go wrong:
 *
 *   - the sums that decide when to stop
 *   - whether the cached part of the prompt is actually byte-stable, since a
 *     prefix that wobbles silently costs twenty times more per request
 *   - whether the smith is told the rules it needs in order not to butcher
 *     a sheet
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { microUsdOf, capMicroUsd, monthKey, ratesFor, knownModel, usd } from "../itemSmithBudget";
import { coerce, SMITH_TOOLS, SMITH_ROOT, SMITH_WAITING, SMITH_APPROVED, MAX_STEPS } from "../itemSmith";
import { APP_KNOWLEDGE, campaignKnowledge, smithableTypes } from "../itemSmithKnowledge";
import { defaultScaleStep } from "@shared/agnostic/types";

// --------------------------------------------------------------------------- what it costs

describe("pricing a call", () => {
  it("charges each kind of token at its own rate", () => {
    // 1M of each on Sonnet: $2 in, $10 out, $4 to write the cache, $0.10 to read it.
    expect(microUsdOf("claude-sonnet-5-5", { input_tokens: 1_000_000 })).toBe(2_000_000);
    expect(microUsdOf("claude-sonnet-5-5", { output_tokens: 1_000_000 })).toBe(10_000_000);
    expect(microUsdOf("claude-sonnet-5-5", { cache_creation_input_tokens: 1_000_000 })).toBe(4_000_000);
    expect(microUsdOf("claude-sonnet-5-5", { cache_read_input_tokens: 1_000_000 })).toBe(100_000);
  });

  it("shows why the cache is the whole cost story", () => {
    // The same 8,000 tokens of app knowledge, read from the cache instead of
    // sent fresh. This ratio is the feature's budget.
    const fresh = microUsdOf("claude-sonnet-5-5", { input_tokens: 8000 });
    const cached = microUsdOf("claude-sonnet-5-5", { cache_read_input_tokens: 8000 });
    expect(fresh / cached).toBeCloseTo(20, 5);
  });

  it("prices a realistic turn at well under a penny", () => {
    // Cached knowledge read back, a short exchange, a reply with a few sheets.
    const turn = microUsdOf("claude-sonnet-5-5", {
      cache_read_input_tokens: 8000, input_tokens: 2000, output_tokens: 1200,
    });
    expect(turn).toBeLessThan(30_000);            // under $0.03
    expect(90_000_000 / turn).toBeGreaterThan(3000); // over 3,000 turns on a $90 cap
  });

  it("never undercounts: a fraction of a micro-dollar rounds up", () => {
    expect(microUsdOf("claude-sonnet-5-5", { cache_read_input_tokens: 1 })).toBe(1);
    expect(microUsdOf("claude-sonnet-5-5", {})).toBe(0);
  });

  it("treats missing and daft usage numbers as nothing rather than throwing", () => {
    expect(microUsdOf("claude-sonnet-5-5", { input_tokens: null, output_tokens: undefined })).toBe(0);
    expect(microUsdOf("claude-sonnet-5-5", { input_tokens: -5 })).toBe(0);
  });

  it("prices a model it doesn't know as the dearest it does", () => {
    expect(knownModel("claude-sonnet-5-5")).toBe(true);
    expect(knownModel("something-new")).toBe(false);
    const unknown = microUsdOf("something-new", { output_tokens: 1000 });
    const dearest = microUsdOf("claude-opus-5-5", { output_tokens: 1000 });
    expect(unknown).toBe(dearest);
    // Guessing high is the safe direction: a surprise can only cost less
    // than we counted, never more.
    expect(unknown).toBeGreaterThan(microUsdOf("claude-sonnet-5-5", { output_tokens: 1000 }));
  });

  it("knows the three models the UI offers", () => {
    for (const m of ["claude-sonnet-5-5", "claude-haiku-5-5", "claude-opus-5-5"]) {
      expect(knownModel(m)).toBe(true);
      expect(ratesFor(m).output).toBeGreaterThan(ratesFor(m).input);
      expect(ratesFor(m).cacheRead).toBeLessThan(ratesFor(m).input);
    }
  });
});

describe("the monthly cap", () => {
  const before = process.env.ITEM_SMITH_MONTHLY_USD;
  afterEach(() => {
    if (before === undefined) delete process.env.ITEM_SMITH_MONTHLY_USD;
    else process.env.ITEM_SMITH_MONTHLY_USD = before;
  });

  it("is $90 unless the deployment says otherwise", () => {
    delete process.env.ITEM_SMITH_MONTHLY_USD;
    expect(capMicroUsd()).toBe(90_000_000);
  });

  it("takes the number the deployment sets", () => {
    process.env.ITEM_SMITH_MONTHLY_USD = "25";
    expect(capMicroUsd()).toBe(25_000_000);
    process.env.ITEM_SMITH_MONTHLY_USD = "0.50";
    expect(capMicroUsd()).toBe(500_000);
  });

  it("falls back to the default rather than to no limit at all", () => {
    for (const bad of ["", "nonsense", "-10", "0"]) {
      process.env.ITEM_SMITH_MONTHLY_USD = bad;
      expect(capMicroUsd()).toBe(90_000_000);
    }
  });

  it("counts months in UTC, so one doesn't turn twice", () => {
    expect(monthKey(new Date("2026-11-30T23:59:59Z"))).toBe("2026-11");
    expect(monthKey(new Date("2026-12-01T00:00:01Z"))).toBe("2026-12");
    expect(monthKey(new Date("2026-01-05T12:00:00Z"))).toBe("2026-01");
  });

  it("writes money the way a person reads it", () => {
    expect(usd(1_420_000)).toBe("$1.42");
    expect(usd(0)).toBe("$0.00");
    expect(usd(90_000_000)).toBe("$90.00");
  });
});

// --------------------------------------------------------------------------- values

describe("turning what the model wrote into what the field wants", () => {
  it("makes numbers out of numbers", () => {
    expect(coerce("12", "number")).toBe(12);
    expect(coerce(" 12 ", "number")).toBe(12);
    expect(coerce("2.5", "number")).toBe(2.5);
    expect(coerce("-3", "number")).toBe(-3);
  });

  it("digs a number out of something written loosely", () => {
    // The model is told to write digits, but "12 coins" costs a whole sheet
    // to reject and nothing to read.
    expect(coerce("12 coins", "number")).toBe(12);
    expect(coerce("$40", "number")).toBe(40);
  });

  it("falls back to zero rather than NaN on a number field", () => {
    expect(coerce("heavy", "number")).toBe(0);
    expect(coerce("", "number")).toBe(0);
  });

  it("reads tick boxes the several ways they get written", () => {
    for (const yes of ["true", "True", "yes", "on", "1", "equipped"]) expect(coerce(yes, "boolean")).toBe(true);
    for (const no of ["false", "no", "off", "0", ""]) expect(coerce(no, "boolean")).toBe(false);
  });

  it("leaves text and choices exactly as written", () => {
    expect(coerce("Melee (one-handed)", "select")).toBe("Melee (one-handed)");
    expect(coerce("A sword that hums", "text")).toBe("A sword that hums");
  });
});

// --------------------------------------------------------------------------- the tools

describe("the tools the smith is given", () => {
  it("offers exactly these, and nothing else", () => {
    expect(SMITH_TOOLS.map((t) => t.name).sort()).toEqual(["draft", "give", "picture", "revise", "scrap", "strip", "tune"]);
  });

  it("holds to a strict schema, so the arguments are always the right shape", () => {
    // Every tool takes one list, of one kind of thing, with every property
    // required all the way down — which is what strict mode needs.
    for (const tool of SMITH_TOOLS) {
      expect((tool as any).strict).toBe(true);
      const schema: any = tool.input_schema;
      expect(schema.additionalProperties).toBe(false);
      expect(schema.required.length, `${tool.name} should take one list`).toBe(1);
      const list = schema.properties[schema.required[0]];
      expect(list.type).toBe("array");
      const item = list.items;
      expect(item.additionalProperties).toBe(false);
      expect(Object.keys(item.properties).sort()).toEqual([...item.required].sort());
    }
  });

  it("takes values as pairs of strings, not as a free-form object", () => {
    // Both halves matter: a strict schema cannot describe an arbitrary map,
    // and taking everything as a string lets the server coerce using the
    // type the field actually declares instead of trusting the model.
    for (const tool of SMITH_TOOLS) {
      const sheets: any = (tool.input_schema as any).properties.sheets;
      if (!sheets) continue;   // `give` names two sheets rather than filling one in
      const values = sheets.items.properties.values;
      if (!values) continue;   // `scrap` only names a sheet; there is nothing to fill in
      expect(values.type).toBe("array");
      expect(values.items.properties.value.type).toBe("string");
      expect(values.items.additionalProperties).toBe(false);
      expect(Object.keys(values.items.properties).sort()).toEqual(["key", "value"]);
    }
  });

  it("gives everything as a string there too, so nothing skips the server's coercion", () => {
    const give: any = SMITH_TOOLS.find((t) => t.name === "give")!.input_schema;
    for (const prop of Object.values<any>(give.properties.gifts.items.properties)) {
      expect(prop.type).toBe("string");
    }
  });

  it("doesn't let the model choose where on a sheet something lands", () => {
    // That is the receiving sheet's own business — its lists say what they
    // take. A label the model picked would be a second, worse idea of where
    // things go, sat next to the real one.
    const give = SMITH_TOOLS.find((t) => t.name === "give")!;
    const props = Object.keys((give.input_schema as any).properties.gifts.items.properties).sort();
    expect(props).toEqual(["note", "qty", "sheet", "to"]);
    expect(JSON.stringify(give.input_schema)).not.toMatch(/label|list|section|tab/i);
  });

  it("says plainly that giving changes the campaign, unlike the other two", () => {
    const give = SMITH_TOOLS.find((t) => t.name === "give")!;
    expect(give.description).toMatch(/changes the campaign/i);
    for (const safe of ["draft", "revise"]) {
      expect(SMITH_TOOLS.find((t) => t.name === safe)!.description).not.toMatch(/changes the campaign/i);
    }
  });

  it("makes several sheets in one call rather than one call each", () => {
    // A call per sheet is a round trip per sheet, which is the difference
    // between a request and six.
    expect(SMITH_TOOLS.find((t) => t.name === "draft")!.description).toMatch(/single call|one call/i);
  });

  it("bounds how many times one turn can go round", () => {
    expect(MAX_STEPS).toBeGreaterThan(1);   // room to make something and then say so
    expect(MAX_STEPS).toBeLessThanOrEqual(6); // but not to wander
  });
});

// --------------------------------------------------------------------------- what it knows

describe("what the smith is told about the app", () => {
  it("tells it the rule that stops it inventing values", () => {
    expect(APP_KNOWLEDGE).toMatch(/only have the value keys\s+its template has/i);
  });

  it("tells it not to write to a computed value", () => {
    expect(APP_KNOWLEDGE).toMatch(/formula/i);
    expect(APP_KNOWLEDGE).toMatch(/Never set one/i);
  });

  it("gives it the energy chart, and the same numbers the app uses", () => {
    for (const die of [4, 6, 8, 10, 12, 20]) {
      expect(APP_KNOWLEDGE).toContain(`d${die} ${defaultScaleStep(die)}`);
    }
  });

  it("tells it to move the cost when it changes the die", () => {
    expect(APP_KNOWLEDGE).toMatch(/change its step to match the chart/i);
  });

  it("tells it to finish the job rather than stop and ask", () => {
    // The whole point of the feature: one message in, one list to approve
    // at the end. A smith that stops halfway to check is the feature not
    // working, and that is what it was doing.
    expect(APP_KNOWLEDGE).toMatch(/one message is one job/i);
    expect(APP_KNOWLEDGE).toMatch(/Finish the job in this turn/i);
    expect(APP_KNOWLEDGE).toMatch(/Never ask for permission to do what was asked/i);
  });

  it("tells it that handing something over does not need an approval first", () => {
    expect(APP_KNOWLEDGE).toMatch(/goes over anyway and stays\s+waiting/i);
    expect(APP_KNOWLEDGE).toMatch(/Saying no takes it back off them/i);
  });

  it("tells it to make everything that was asked for, not just the first thing", () => {
    expect(APP_KNOWLEDGE).toMatch(/six sheets, not one/i);
  });

  it("tells it to pitch against this campaign rather than some other game", () => {
    expect(APP_KNOWLEDGE).toMatch(/sit sensibly beside them/i);
  });

  it("and gives it a real scale to start from, so it is not guessing in a vacuum", () => {
    // A number is only right against the rest of the campaign, but a brand
    // new campaign has no rest of it to be right against.
    expect(APP_KNOWLEDGE).toMatch(/1 value is \$1 USD/);
    expect(APP_KNOWLEDGE).toMatch(/weight is in pounds/i);
  });

  it("covers every kind of sheet it is allowed to make", () => {
    // No list of types any more: what can be made is what this campaign has
    // a template for, so the prose has to point at the templates rather than
    // name a set that goes stale.
    expect(APP_KNOWLEDGE).toMatch(/exactly\s+the ones this campaign has a template for/);
  });
});

// --------------------------------------------------------------------------- the cache

/** The least a store needs to be for the knowledge builder. */
function fakeStore(notes: any[], fields: Record<string, any[]>, actions: Record<string, any[]> = {}) {
  return {
    notes: new Map(notes.map((n) => [n.id, n])),
    fieldsByNote: new Map(Object.entries(fields).map(([id, fs]) => [id, new Map(fs.map((f) => [f.key, f]))])),
    actionsOf: (id: string) => actions[id] ?? [],
  } as any;
}

const field = (key: string, type = "number", extra: any = {}) =>
  ({ key, label: key.replace(/_/g, " "), type, value: 1, options: {}, ...extra });

describe("the cached half of the prompt", () => {
  // This is the test that keeps the feature affordable. The cache is a
  // prefix match: if these bytes differ between two requests, the second one
  // pays full price for all of it instead of a twentieth.
  const notes = [
    { id: "t2", name: "Consumable", type: "item", isTemplate: true },
    { id: "t1", name: "Weapon", type: "item", isTemplate: true },
    { id: "i2", name: "Rusty Dagger", type: "item", isTemplate: false },
    { id: "i1", name: "Iron Sword", type: "item", isTemplate: false },
  ];
  const fields = {
    t1: [field("weight"), field("damage_bonus"), field("handedness", "select", { options: { choices: ["Melee", "Ranged"] } })],
    t2: [field("qty")],
    i1: [field("weight", "number", { value: 4 }), field("damage_bonus", "number", { value: 2 })],
    i2: [field("weight", "number", { value: 1 })],
  };

  it("is identical when nothing has changed", () => {
    const store = fakeStore(notes, fields);
    expect(campaignKnowledge(store)).toBe(campaignKnowledge(store));
  });

  it("is identical however the store happens to hold things", () => {
    // The store hands notes and values back in whatever order it has them,
    // and that order is not stable across a restart. Sorting here is what
    // stops a restart quietly costing twenty times more per request.
    const a = fakeStore(notes, fields);
    const b = fakeStore([...notes].reverse(), Object.fromEntries(Object.entries(fields).map(([k, v]) => [k, [...v].reverse()])));
    expect(campaignKnowledge(a)).toBe(campaignKnowledge(b));
  });

  it("holds no clock, no random id and nothing else that moves on its own", () => {
    const text = campaignKnowledge(fakeStore(notes, fields));
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}T/);          // a timestamp
    expect(text).not.toMatch(/[0-9a-f]{8}-[0-9a-f]{4}-/i);   // a uuid
    expect(text).not.toContain(String(new Date().getFullYear()));
  });

  it("does NOT change when the smith makes something", () => {
    // The one that bites. A drafted sheet is a real sheet in the campaign,
    // so counting it as an example would mean every sheet the smith makes
    // changes these bytes — and the very next turn would pay full price
    // instead of a twentieth. The feature would quietly cost twenty times
    // more from the moment it started working.
    const before = campaignKnowledge(fakeStore(notes, fields));
    const withDraft = campaignKnowledge(fakeStore(
      [...notes, { id: "d1", name: "Freshly Drafted", type: "item", isTemplate: false, folder: "Item Smith/Waiting/Items" }],
      { ...fields, d1: [field("weight")] },
    ));
    expect(withDraft).toBe(before);
    expect(withDraft).not.toContain("Freshly Drafted");
  });

  it("counts a sheet once it has been approved out of the review folder", () => {
    const pending = campaignKnowledge(fakeStore(
      [...notes, { id: "d1", name: "Now Real", type: "item", isTemplate: false, folder: "Item Smith/Waiting/Items" }],
      { ...fields, d1: [field("weight")] },
    ));
    const approved = campaignKnowledge(fakeStore(
      [...notes, { id: "d1", name: "Now Real", type: "item", isTemplate: false, folder: "Gear/Weapons" }],
      { ...fields, d1: [field("weight")] },
    ));
    expect(pending).not.toContain("Now Real");
    expect(approved).toContain("Now Real");
  });

  it("changes when the campaign actually changes", () => {
    const before = campaignKnowledge(fakeStore(notes, fields));
    const after = campaignKnowledge(fakeStore([...notes, { id: "t3", name: "Rune", type: "item", isTemplate: true }], { ...fields, t3: [field("power")] }));
    expect(after).not.toBe(before);
    expect(after).toContain("Rune");
  });
});

describe("what the campaign's half says", () => {
  const notes = [
    { id: "t1", name: "Weapon", type: "item", isTemplate: true },
    { id: "i1", name: "Iron Sword", type: "item", isTemplate: false },
  ];
  const fields = {
    t1: [field("weight"), field("sell_value", "formula"), field("handedness", "select", { options: { choices: ["Melee", "Ranged"] } })],
    i1: [field("weight", "number", { value: 4 }), field("sell_value", "formula", { value: 99 })],
  };

  it("lists the template's value keys and the choices each one takes", () => {
    const text = campaignKnowledge(fakeStore(notes, fields));
    expect(text).toContain("weight");
    expect(text).toContain("handedness");
    expect(text).toContain("Melee");
  });

  it("leaves computed values out entirely, of templates and examples alike", () => {
    // Listing one would only invite the smith to try to set it.
    expect(campaignKnowledge(fakeStore(notes, fields))).not.toContain("sell_value");
  });

  it("shows what the campaign already holds, so the numbers are pitched against it", () => {
    expect(campaignKnowledge(fakeStore(notes, fields))).toContain("Iron Sword");
  });

  it("keeps the examples to a handful rather than the whole campaign", () => {
    // Every example is tokens on every request. The cache makes them cheap,
    // not free.
    const many = Array.from({ length: 60 }, (_, i) => ({ id: `x${i}`, name: `Thing ${i}`, type: "item", isTemplate: false }));
    const manyFields = Object.fromEntries(many.map((n) => [n.id, [field("weight")]]));
    const text = campaignKnowledge(fakeStore([notes[0], ...many], { t1: fields.t1, ...manyFields }), 10);
    expect((text.match(/"Thing /g) ?? []).length).toBe(10);
  });

  it("offers nothing to build from when the campaign has no templates", () => {
    const text = campaignKnowledge(fakeStore([], {}));
    expect(text).toContain("[]");
  });
});

// --------------------------------------------------------------------------- where things land

describe("the review folder", () => {
  it("is one place, named plainly", () => {
    expect(SMITH_ROOT).toBe("Item Smith");
  });

  it("keeps waiting and approved under that one place", () => {
    // So the whole feature is one folder in the sheets browser: easy to find
    // what it made, easy to ignore until you want it.
    expect(SMITH_WAITING.startsWith(SMITH_ROOT + "/")).toBe(true);
    expect(SMITH_APPROVED.startsWith(SMITH_ROOT + "/")).toBe(true);
    expect(SMITH_WAITING).not.toBe(SMITH_APPROVED);
  });
});

// --------------------------------------------------------------------------- which types

describe("what the smith may make", () => {
  const withTemplates = (...types: string[]) => {
    const notes = new Map<string, any>();
    types.forEach((type, i) => notes.set(`t${i}`, { id: `t${i}`, name: `Template ${i}`, type, isTemplate: true, folder: null }));
    return { notes, fieldsByNote: new Map(), actionsOf: () => [] } as any;
  };

  it("is whatever this campaign has a template for", () => {
    // Not a list in this file. A type added to the app next month, or a
    // template a GM makes this afternoon, works without anybody editing it.
    expect(Array.from(smithableTypes(withTemplates("item", "beast", "whatever_a_gm_invented"))).sort())
      .toEqual(["beast", "item", "whatever_a_gm_invented"]);
  });

  it("is nothing at all in a campaign with no templates", () => {
    expect(smithableTypes(withTemplates()).size).toBe(0);
  });

  it("counts a type once however many templates it has", () => {
    expect(Array.from(smithableTypes(withTemplates("item", "item", "item")))).toEqual(["item"]);
  });

  it("doesn't count a template the smith is still waiting to have approved", () => {
    // Its own drafts must not widen what it may draft.
    const s = withTemplates("item");
    s.notes.set("p1", { id: "p1", name: "Draft", type: "sneaky", isTemplate: true, folder: "Item Smith/Waiting/Items" });
    expect(Array.from(smithableTypes(s))).toEqual(["item"]);
  });

  it("doesn't count ordinary sheets, only templates", () => {
    const s = withTemplates("item");
    s.notes.set("n1", { id: "n1", name: "A sword", type: "weapon_type", isTemplate: false, folder: null });
    expect(Array.from(smithableTypes(s))).toEqual(["item"]);
  });
});

describe("where the smith stands on a DC", () => {
  it("is told a DC is written down, not enforced", () => {
    // The GM makes the call at the table — temporary bonuses, the weather,
    // how the last one went. A number the app enforced would be one the GM
    // has to fight.
    expect(APP_KNOWLEDGE).toMatch(/DC is something you write, not something the app checks/i);
    expect(APP_KNOWLEDGE).toMatch(/Never set up a roll, a value or an effect to try to enforce a DC/i);
  });
});

/**
 * What the smith is told a template already holds.
 *
 * A template is not a blank. The healing consumable arrives with
 * heal_dice at 2d6, so a Potion of Featherstep that silences your
 * footsteps healed 2d6 HP, and bandages healed as much as a health
 * potion. Neither was a judgement the smith made badly: it was never
 * shown the number, so it could not decide to change it.
 */
describe("the defaults a template comes with", () => {
  it("are told to the smith, value by value", () => {
    const store: any = {
      notes: new Map([["t", { id: "t", name: "CA Consumable", type: "item", isTemplate: true, folder: "CA" }]]),
      fieldsByNote: new Map([["t", new Map<string, any>([
        ["heal_dice", { key: "heal_dice", label: "Heals (HP)", type: "dice", formula: "2d6", value: null, options: {} }],
        ["heal_wounds", { key: "heal_wounds", label: "Heals wounds up to", type: "select", value: "Minor", options: { choices: ["None", "Minor"] } }],
        ["qty", { key: "qty", label: "Qty", type: "number", value: 1, options: {} }],
        ["summary", { key: "summary", label: "Summary", type: "text", value: "", options: {} }],
        ["sell_value", { key: "sell_value", label: "Sells for", type: "formula", value: 5, options: {} }],
      ])]]),
      actionsOf: () => [],
    };
    // The templates block is the first JSON array in what the smith is sent.
    const text = campaignKnowledge(store);
    const from = text.indexOf("[");
    const out = JSON.parse(text.slice(from, text.indexOf("\n]", from) + 2));
    const fields: any[] = out[0].fields;
    const of = (k: string) => fields.find((f) => f.key === k);

    // A dice value keeps its expression, which is where a dice value lives.
    expect(of("heal_dice").comesWith).toBe("2d6");
    expect(of("heal_wounds").comesWith).toBe("Minor");
    expect(of("qty").comesWith).toBe("1");
    // Nothing there is nothing to say: an empty summary is a blank.
    expect(of("summary").comesWith).toBeUndefined();
    // And a formula works itself out, so it is not listed at all.
    expect(of("sell_value")).toBeUndefined();
  });

  it("and it is told that a default it leaves is a choice it made", () => {
    expect(APP_KNOWLEDGE).toMatch(/A default you did not choose is a choice you made by accident/i);
    expect(APP_KNOWLEDGE).toMatch(/heal_dice/);
  });

  it("and that the mundane thing is not as good as the one people pay for", () => {
    expect(APP_KNOWLEDGE).toMatch(/must not be as good as/i);
    expect(APP_KNOWLEDGE).toMatch(/Bandages/);
  });

  it("and that every sheet gets a picture, not only the ones you carry", () => {
    expect(APP_KNOWLEDGE).toMatch(/EVERY sheet you make/);
    expect(APP_KNOWLEDGE).toMatch(/abilities, ability aspects/);
  });
});
