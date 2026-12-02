/**
 * A whole turn of the conversation, with the API stubbed out.
 *
 * Nothing here reaches the network, so this runs free and as often as it
 * likes. What it checks is the part that cannot be checked by reading: the
 * exact shape of the request that goes up (one wrong field and every request
 * costs twenty times more, or 400s), and that the tool loop really does end
 * with sheets in the review folder rather than loose in the campaign.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// The snapshot machinery talks to the real store; here it only has to hand
// back a note with some values on it.
vi.mock("../agnostic/snapshot", () => ({
  takeSnapshot: vi.fn(async () => ({ fake: true })),
  createFromSnapshot: vi.fn(async (store: any, _snap: any, opts: any) => {
    const id = `made-${++store.__n}`;
    const note = { id, name: opts.name, type: "item", folder: opts.folder, isTemplate: false, templateId: "t1", ownerIds: [] };
    store.notes.set(id, note);
    // A new sheet gets its template's values, which is what a real copy does.
    store.fieldsByNote.set(id, new Map([
      ["weight", { key: "weight", type: "number", value: 1 }],
      ["damage_bonus", { key: "damage_bonus", type: "number", value: 0 }],
      ["sell_value", { key: "sell_value", type: "formula", value: null }],
    ]));
    return note;
  }),
}));

vi.mock("../itemSmithBudget", async (orig) => {
  const real = await orig<typeof import("../itemSmithBudget")>();
  return {
    ...real,
    budget: vi.fn(async () => ({ usedMicro: 0, capMicro: 90_000_000, month: "2026-11", room: true })),
    record: vi.fn(async () => 1234),
  };
});

import { runTurn, pendingOf, pendingFolderFor, approvedFolderFor, isPending, isSmithMade, approve } from "../itemSmithChat";
import * as ledger from "../itemSmithBudget";

function store() {
  const notes = new Map<string, any>([
    ["t1", { id: "t1", name: "Weapon", type: "item", isTemplate: true, folder: "Gear/Weapons" }],
  ]);
  const fieldsByNote = new Map<string, Map<string, any>>([
    ["t1", new Map([["weight", { key: "weight", type: "number", value: 1 }], ["damage_bonus", { key: "damage_bonus", type: "number", value: 0 }]])],
  ]);
  const s: any = {
    __n: 0,
    notes, fieldsByNote,
    actionsOf: () => [],
    run: async (fn: any) => fn({}),
    putField: vi.fn(async (f: any) => { fieldsByNote.get(f.noteId ?? "")?.set(f.key, f); s.__written.push(f); }),
    putNote: vi.fn(async (n: any) => { notes.set(n.id, n); }),
    __written: [] as any[],
  };
  return s;
}

/** A stub that plays back the replies given, in order, and records every request. */
function smithThatSays(...replies: any[]) {
  const sent: any[] = [];
  let i = 0;
  return {
    sent,
    smith: {
      ownerEmail: "owner@example.com",
      client: {
        messages: {
          create: vi.fn(async (req: any) => {
            sent.push(req);
            return { ...replies[Math.min(i++, replies.length - 1)], usage: { input_tokens: 10, output_tokens: 20 } };
          }),
        },
      },
    } as any,
  };
}

const text = (t: string) => ({ content: [{ type: "text", text: t }] });
const draftCall = (sheets: any[]) => ({ content: [{ type: "tool_use", id: "tu_1", name: "draft", input: { sheets } }] });

beforeEach(() => vi.clearAllMocks());

describe("the request that goes up", () => {
  it("sends the knowledge as cached blocks, which is the whole cost story", async () => {
    const { smith, sent } = smithThatSays(text("Right you are."));
    await runTurn({ smith, store: store(), history: [], message: "hello" });

    const req = sent[0];
    expect(Array.isArray(req.system)).toBe(true);
    expect(req.system.length).toBe(2);
    for (const block of req.system) {
      expect(block.type).toBe("text");
      expect(block.cache_control).toEqual({ type: "ephemeral", ttl: "1h" });
    }
  });

  it("puts the app's rules first and the campaign's own templates second", async () => {
    // Order is the cache: the half that never changes has to come first, or
    // a campaign edit throws away the rules as well.
    const { smith, sent } = smithThatSays(text("ok"));
    await runTurn({ smith, store: store(), history: [], message: "hello" });
    expect(sent[0].system[0].text).toMatch(/The app you are working in/);
    expect(sent[0].system[1].text).toMatch(/This campaign's templates/);
  });

  it("keeps everything that changes out of the cached blocks", async () => {
    // What is waiting for review changes every turn, so it belongs in the
    // messages, after the last cached block — never in the system prompt.
    const s = store();
    s.notes.set("p1", { id: "p1", name: "Waiting Sword", type: "item", isTemplate: false, folder: "Item Smith/Waiting/Items" });
    s.fieldsByNote.set("p1", new Map());
    const { smith, sent } = smithThatSays(text("ok"));
    await runTurn({ smith, store: s, history: [], message: "hello" });

    expect(sent[0].system.map((b: any) => b.text).join("")).not.toContain("Waiting Sword");
    expect(JSON.stringify(sent[0].messages)).toContain("Waiting Sword");
  });

  it("sends the same cached bytes on the next turn", async () => {
    const s = store();
    const { smith, sent } = smithThatSays(text("one"), text("two"));
    await runTurn({ smith, store: s, history: [], message: "first" });
    await runTurn({ smith, store: s, history: [{ role: "user", text: "first" }, { role: "assistant", text: "one" }], message: "second" });
    expect(sent[1].system[0].text).toBe(sent[0].system[0].text);
    expect(sent[1].system[1].text).toBe(sent[0].system[1].text);
  });

  it("offers both tools and forces neither", async () => {
    // Nothing may force a tool call: the smith has to be free to answer with
    // a question instead, which is what makes it a conversation.
    const { smith, sent } = smithThatSays(text("Which kind of damage?"));
    await runTurn({ smith, store: store(), history: [], message: "make a sword" });
    expect(sent[0].tools.map((t: any) => t.name).sort()).toEqual(["draft", "revise"]);
    expect(sent[0].tool_choice).toBeUndefined();
  });

  it("carries the conversation so far", async () => {
    const { smith, sent } = smithThatSays(text("ok"));
    await runTurn({
      smith, store: store(),
      history: [{ role: "user", text: "a sword" }, { role: "assistant", text: "what damage?" }],
      message: "d8",
    });
    const roles = sent[0].messages.map((m: any) => m.role);
    expect(roles).toEqual(["user", "assistant", "user"]);
    expect(sent[0].messages[0].content).toBe("a sword");
    expect(String(sent[0].messages[2].content)).toContain("d8");
  });

  it("asks for a bounded reply and a set effort", async () => {
    const { smith, sent } = smithThatSays(text("ok"));
    await runTurn({ smith, store: store(), history: [], message: "hi" });
    expect(sent[0].max_tokens).toBeGreaterThan(0);
    expect(sent[0].max_tokens).toBeLessThanOrEqual(8000);
    expect(sent[0].output_config.effort).toBeTruthy();
  });
});

describe("when it just talks", () => {
  it("passes a question straight back and makes nothing", async () => {
    const { smith } = smithThatSays(text("What sort of damage should it do?"));
    const s = store();
    const out = await runTurn({ smith, store: s, history: [], message: "make me a sword" });
    expect(out.reply).toBe("What sort of damage should it do?");
    expect(out.drafted).toEqual([]);
    expect(pendingOf(s)).toEqual([]);
  });

  it("only calls the API once when there is nothing to make", async () => {
    const { smith, sent } = smithThatSays(text("Which template?"));
    await runTurn({ smith, store: store(), history: [], message: "something" });
    expect(sent.length).toBe(1);
  });
});

describe("when it makes something", () => {
  const sword = [{ template: "Weapon", name: "Iron Sword", values: [{ key: "damage_bonus", value: "2" }], note: "A plain sword." }];

  it("puts it in the review folder, not loose in the campaign", async () => {
    const { smith } = smithThatSays(draftCall(sword), text("Made it."));
    const s = store();
    const out = await runTurn({ smith, store: s, history: [], message: "an iron sword" });

    expect(out.drafted.map((d) => d.name)).toEqual(["Iron Sword"]);
    const made = s.notes.get(out.drafted[0].id);
    expect(made.folder).toBe("Item Smith/Waiting/Items");
    expect(isPending(made)).toBe(true);
    expect(pendingOf(s).map((n) => n.name)).toEqual(["Iron Sword"]);
  });

  it("writes the values it was given, turned into what each field takes", async () => {
    const { smith } = smithThatSays(draftCall(sword), text("done"));
    const s = store();
    await runTurn({ smith, store: s, history: [], message: "a sword" });
    // "2" as written, 2 as stored.
    expect(s.__written.some((f: any) => f.key === "damage_bonus" && f.value === 2)).toBe(true);
  });

  it("drops a key the template hasn't got and says which, rather than failing the sheet", async () => {
    const { smith } = smithThatSays(
      draftCall([{ template: "Weapon", name: "Odd Sword", values: [{ key: "damage_bonus", value: "1" }, { key: "invented_key", value: "x" }], note: "" }]),
      text("done"),
    );
    const s = store();
    const out = await runTurn({ smith, store: s, history: [], message: "a sword" });
    expect(out.drafted[0].ignored).toEqual(["invented_key"]);
    expect(pendingOf(s).length).toBe(1);   // the rest of the sheet still exists
  });

  it("refuses to write a value the app works out for itself", async () => {
    const { smith } = smithThatSays(
      draftCall([{ template: "Weapon", name: "Rich Sword", values: [{ key: "sell_value", value: "9999" }], note: "" }]),
      text("done"),
    );
    const s = store();
    const out = await runTurn({ smith, store: s, history: [], message: "a sword" });
    expect(out.drafted[0].ignored).toContain("sell_value");
    expect(s.__written.some((f: any) => f.key === "sell_value")).toBe(false);
  });

  it("makes everything in one call, not one sheet at a time", async () => {
    const three = ["Weak", "Middling", "Strong"].map((n) => ({ template: "Weapon", name: `${n} Sword`, values: [], note: "" }));
    const { smith, sent } = smithThatSays(draftCall(three), text("All three made."));
    const s = store();
    const out = await runTurn({ smith, store: s, history: [], message: "three swords" });
    expect(out.drafted.length).toBe(3);
    expect(pendingOf(s).length).toBe(3);
    expect(sent.length).toBe(2);   // the call, and the model saying what it did
  });

  it("says so and carries on when one sheet of several names a template that isn't there", async () => {
    const { smith, sent } = smithThatSays(
      draftCall([
        { template: "Weapon", name: "Good One", values: [], note: "" },
        { template: "Spaceship", name: "Bad One", values: [], note: "" },
      ]),
      text("One of those didn't work."),
    );
    const s = store();
    const out = await runTurn({ smith, store: s, history: [], message: "two things" });
    expect(out.drafted.map((d) => d.name)).toEqual(["Good One"]);
    // The model is told what failed, so it can tell the GM or try again.
    const result = sent[1].messages.at(-1).content[0];
    expect(result.content).toContain("Spaceship");
  });

  it("forgives a template named with a stray plural", async () => {
    // Throwing away a turn the GM has already paid for, over an "s".
    const { smith } = smithThatSays(draftCall([{ template: "Weapons", name: "Sword", values: [], note: "" }]), text("done"));
    const s = store();
    const out = await runTurn({ smith, store: s, history: [], message: "a sword" });
    expect(out.drafted.length).toBe(1);
  });

  it("hands the tool results back in one message, so parallel calls keep working", async () => {
    const { smith, sent } = smithThatSays(draftCall(sword), text("done"));
    await runTurn({ smith, store: store(), history: [], message: "a sword" });
    const last = sent[1].messages.at(-1);
    expect(last.role).toBe("user");
    expect(Array.isArray(last.content)).toBe(true);
    expect(last.content.every((c: any) => c.type === "tool_result")).toBe(true);
  });
});

describe("changing something already waiting", () => {
  const revise = (id: string) => ({ content: [{ type: "tool_use", id: "tu_2", name: "revise", input: { sheets: [{ id, name: "Renamed", values: [{ key: "damage_bonus", value: "7" }], note: "stronger" }] } }] });

  it("changes a sheet that is waiting", async () => {
    const s = store();
    s.notes.set("p1", { id: "p1", name: "Old", type: "item", isTemplate: false, folder: "Item Smith/Waiting/Items" });
    s.fieldsByNote.set("p1", new Map([["damage_bonus", { key: "damage_bonus", type: "number", value: 1 }]]));

    const { smith } = smithThatSays(revise("p1"), text("Changed it."));
    const out = await runTurn({ smith, store: s, history: [], message: "make it stronger" });
    expect(out.drafted[0].name).toBe("Renamed");
    expect(s.__written.some((f: any) => f.key === "damage_bonus" && f.value === 7)).toBe(true);
  });

  it("will not reach into the campaign and change a sheet that was already approved", async () => {
    // The guard that matters: a conversation can only touch what is waiting.
    // Without it, "make the sword stronger" could silently rewrite a weapon
    // the players have been carrying for a month.
    const s = store();
    s.notes.set("live", { id: "live", name: "In Play", type: "item", isTemplate: false, folder: "Gear/Weapons" });
    s.fieldsByNote.set("live", new Map([["damage_bonus", { key: "damage_bonus", type: "number", value: 1 }]]));

    const { smith } = smithThatSays(revise("live"), text("Couldn't."));
    const out = await runTurn({ smith, store: s, history: [], message: "buff it" });
    expect(out.drafted).toEqual([]);
    expect(s.__written).toEqual([]);
    expect(s.notes.get("live").name).toBe("In Play");
  });
});

describe("the budget", () => {
  it("says no and spends nothing once the month is used up", async () => {
    vi.mocked(ledger.budget).mockResolvedValueOnce({ usedMicro: 90_000_000, capMicro: 90_000_000, month: "2026-11", room: false });
    const { smith, sent } = smithThatSays(text("should never be asked"));
    const out = await runTurn({ smith, store: store(), history: [], message: "make a sword" });

    expect(sent.length).toBe(0);                 // nothing was sent
    expect(out.costMicro).toBe(0);
    expect(out.reply).toMatch(/budget/i);
    expect(out.reply).toMatch(/\$90\.00/);
  });

  it("writes down what every call cost", async () => {
    const { smith } = smithThatSays(draftCall([{ template: "Weapon", name: "S", values: [], note: "" }]), text("done"));
    const out = await runTurn({ smith, store: store(), history: [], message: "a sword" });
    expect(vi.mocked(ledger.record)).toHaveBeenCalledTimes(2);   // both calls, not just the last
    expect(out.costMicro).toBe(2468);
  });

  it("stops mid-turn when the cap is reached partway", async () => {
    vi.mocked(ledger.budget)
      .mockResolvedValueOnce({ usedMicro: 0, capMicro: 90_000_000, month: "2026-11", room: true })
      .mockResolvedValueOnce({ usedMicro: 90_000_000, capMicro: 90_000_000, month: "2026-11", room: false });
    const { smith, sent } = smithThatSays(draftCall([{ template: "Weapon", name: "S", values: [], note: "" }]), text("never reached"));
    const out = await runTurn({ smith, store: store(), history: [], message: "a sword" });

    expect(sent.length).toBe(1);                 // the second call never happened
    expect(out.reply).toMatch(/Stopped partway/);
  });

  it("will not go round the loop for ever", async () => {
    // A model that only ever calls tools would otherwise run until the
    // budget noticed, and the budget is the last line of defence, not the
    // first.
    const { smith, sent } = smithThatSays(draftCall([{ template: "Weapon", name: "S", values: [], note: "" }]));
    const out = await runTurn({ smith, store: store(), history: [], message: "a sword" });
    expect(sent.length).toBeLessThanOrEqual(4);
    expect(out.cutShort).toBe(true);
  });
});

describe("approving", () => {
  it("moves it out of Waiting and into Approved, and no further", async () => {
    // It deliberately does NOT get filed into the campaign proper. Where a
    // thing belongs is a decision, and making it quietly on somebody's
    // behalf is how a sheet ends up somewhere nobody meant to put it.
    const s = store();
    s.notes.set("p1", { id: "p1", name: "Sword", type: "item", isTemplate: false, folder: "Item Smith/Waiting/Items", templateId: "t1" });
    const out = await approve(s, ["p1"]);
    expect(out.approved).toEqual(["p1"]);
    expect(s.notes.get("p1").folder).toBe("Item Smith/Approved/Items");
    expect(pendingOf(s)).toEqual([]);
  });

  it("leaves it in the smith's folder, not the template's", async () => {
    // The template lives in Gear/Weapons. Approving must not put the sheet
    // there: the GM moves it when they decide that is where it goes.
    const s = store();
    s.notes.set("p1", { id: "p1", name: "Sword", type: "item", isTemplate: false, folder: "Item Smith/Waiting/Items", templateId: "t1" });
    await approve(s, ["p1"]);
    expect(s.notes.get("p1").folder).not.toBe("Gear/Weapons");
    expect(isSmithMade(s.notes.get("p1"))).toBe(true);
  });

  it("stops it showing up as waiting a second time", async () => {
    const s = store();
    s.notes.set("p1", { id: "p1", name: "Sword", type: "item", isTemplate: false, folder: "Item Smith/Waiting/Items", templateId: "t1" });
    await approve(s, ["p1"]);
    // Approved, so a later approve finds nothing to do rather than moving it
    // again.
    const again = await approve(s, ["p1"]);
    expect(again.approved).toEqual([]);
    expect(again.missed).toEqual(["p1"]);
  });

  it("refuses anything that is not waiting, so it cannot be used to move sheets about", async () => {
    const s = store();
    s.notes.set("live", { id: "live", name: "In Play", type: "item", isTemplate: false, folder: "Gear/Weapons", templateId: "t1" });
    const out = await approve(s, ["live", "nonexistent"]);
    expect(out.approved).toEqual([]);
    expect(out.missed.sort()).toEqual(["live", "nonexistent"]);
  });
});

describe("where drafts are filed", () => {
  it("gives each kind its own folder under Waiting", () => {
    expect(pendingFolderFor("item")).toBe("Item Smith/Waiting/Items");
    expect(pendingFolderFor("recipe")).toBe("Item Smith/Waiting/Recipes");
    expect(pendingFolderFor("rune_recipe")).toBe("Item Smith/Waiting/Rune Recipes");
    expect(pendingFolderFor("blueprint")).toBe("Item Smith/Waiting/Blueprints");
  });

  it("gives each kind its own folder under Approved too", () => {
    expect(approvedFolderFor("item")).toBe("Item Smith/Approved/Items");
    expect(approvedFolderFor("recipe")).toBe("Item Smith/Approved/Recipes");
  });

  it("keeps waiting and approved apart, both under the one root", () => {
    // One folder in the browser holds the whole feature, so it is easy to
    // find and easy to ignore.
    for (const type of ["item", "recipe", "blueprint"]) {
      expect(pendingFolderFor(type)).not.toBe(approvedFolderFor(type));
      expect(isSmithMade({ folder: pendingFolderFor(type) } as any)).toBe(true);
      expect(isSmithMade({ folder: approvedFolderFor(type) } as any)).toBe(true);
    }
  });

  it("counts anything under Waiting as waiting, and nothing else", () => {
    expect(isPending({ folder: "Item Smith/Waiting/Items" } as any)).toBe(true);
    expect(isPending({ folder: "Item Smith/Waiting" } as any)).toBe(true);
    expect(isPending({ folder: "Item Smith/Approved/Items" } as any)).toBe(false);
    expect(isPending({ folder: "Item Smith" } as any)).toBe(false);
    expect(isPending({ folder: "Gear/Weapons" } as any)).toBe(false);
    expect(isPending({ folder: null } as any)).toBe(false);
  });

  it("stops counting a sheet as the smith's once it is filed away", () => {
    // The GM drags it into the campaign proper; from then on it is just a
    // sheet, and the smith's revise tool can no longer touch it.
    expect(isSmithMade({ folder: "Gear/Weapons" } as any)).toBe(false);
    expect(isSmithMade({ folder: null } as any)).toBe(false);
  });
});
