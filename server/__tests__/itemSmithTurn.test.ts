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

/**
 * The ops layer, which is where "put this sheet on that sheet" really
 * happens. Stubbed so these tests say which sheets were named and leave what
 * note.attach does with them — copies, stacks, which list — to that op's own
 * tests, where it belongs.
 */
vi.mock("../agnostic/ops", () => ({
  runOp: vi.fn(async (ctx: any, body: any) => {
    if (body.op !== "note.attach") throw new Error(`unexpected op ${body.op}`);
    if (ctx.store.__attachThrows) throw ctx.store.__attachThrows;
    ctx.store.__attached.push({ hostNoteId: body.hostNoteId, noteId: body.noteId, qty: body.qty });
    return { ok: true, label: "items", how: "copied", noteId: `copy-of-${body.noteId}` };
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
import { runPcTurn, findSheet } from "../itemSmithChat";
import * as pc from "../itemSmithPc";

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
    // What note.attach was asked to do, and what it should do about it.
    __attached: [] as any[],
    __attachThrows: null as Error | null,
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
      api: {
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

  it("offers all three tools and forces none", async () => {
    // Nothing may force a tool call: the smith has to be free to answer with
    // a question instead, which is what makes it a conversation.
    const { smith, sent } = smithThatSays(text("Which kind of damage?"));
    await runTurn({ smith, store: store(), history: [], message: "make a sword" });
    expect(sent[0].tools.map((t: any) => t.name).sort()).toEqual(["draft", "give", "revise"]);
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


// --------------------------------------------------------------------------- the owner's computer

/**
 * The computer, stood in for.
 *
 * The real one is a `claude` process on the owner's machine; here it is a
 * function that takes the question off the queue and answers it. What matters
 * is everything around that: that the sheets land in the review folder the
 * same way, and that every way the computer can let the server down ends in
 * the API picking the question up rather than a spinner that never stops.
 */
function pcThatSays(answer: any, { pickUp = true } = {}) {
  const asked: { system: string; ask: string }[] = [];
  const serve = async () => {
    for (let i = 0; i < 200; i++) {
      const job = pc.claim();
      if (job) {
        asked.push({ system: job.system, ask: job.ask });
        if (!pickUp) return;
        if (answer instanceof Error) pc.fail(job.id, answer.message);
        else pc.finish(job.id, answer);
        return;
      }
      await new Promise((r) => setTimeout(r, 2));
    }
  };
  return { asked, serve };
}

describe("thinking on the owner's computer", () => {
  beforeEach(() => { pc.clearQueue(); pc.forgetPc(); });

  it("makes the sheets the computer asked for, in the review folder", async () => {
    const s = store();
    const { asked, serve } = pcThatSays({
      reply: "one sword, coming up",
      make: [{ template: "Weapon", name: "Sword", values: [{ key: "damage_bonus", value: "3" }], note: "a sword" }],
      change: [],
    });
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "a sword please" });
    await serve();
    const out = await turn;

    expect(out.source).toBe("pc");
    expect(out.reply).toContain("one sword");
    expect(out.drafted.map((d) => d.name)).toEqual(["Sword"]);
    // The same folder the API path uses. One rule, not two.
    expect(pendingOf(s).map((n) => n.folder)).toEqual([pendingFolderFor("item")]);
    expect(asked[0].system).toMatch(/The app you are working in/);
    expect(asked[0].ask).toMatch(/a sword please/);
  });

  it("costs nothing, and doesn't write to the API ledger", async () => {
    // The whole point of the feature. A turn on the computer must not show up
    // in the month's API spend.
    const { serve } = pcThatSays({ reply: "done", make: [], change: [] });
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: store(), history: [], message: "hi" });
    await serve();
    const out = await turn;
    expect(out.costMicro).toBe(0);
    expect(ledger.record).not.toHaveBeenCalled();
  });

  it("tells the computer what is waiting, so it can change it rather than remake it", async () => {
    const s = store();
    s.notes.set("p1", { id: "p1", name: "Waiting Sword", type: "item", isTemplate: false, folder: pendingFolderFor("item") });
    const { asked, serve } = pcThatSays({ reply: "ok", make: [], change: [] });
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "make it heavier" });
    await serve();
    await turn;
    expect(asked[0].ask).toContain("Waiting Sword");
    expect(asked[0].ask).toContain("p1");
  });

  it("gives the computer the conversation so far", async () => {
    const { asked, serve } = pcThatSays({ reply: "ok", make: [], change: [] });
    const turn = runPcTurn({
      smith: { ownerEmail: "o@e.com", api: null } as any, store: store(),
      history: [{ role: "user", text: "make a bow" }, { role: "assistant", text: "which draw weight?" }],
      message: "heavy",
    });
    await serve();
    await turn;
    expect(asked[0].ask).toContain("make a bow");
    expect(asked[0].ask).toContain("which draw weight?");
  });

  it("only ever changes something already waiting for review", async () => {
    // The same guard as the API path: a conversation must not be able to
    // reach into the campaign proper and rewrite an approved sheet.
    const s = store();
    s.notes.set("live", { id: "live", name: "In Play", type: "item", isTemplate: false, folder: "Gear/Weapons" });
    const { serve } = pcThatSays({ reply: "changed it", make: [], change: [{ id: "live", name: "Hacked", values: [], note: "" }] });
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "rename it" });
    await serve();
    const out = await turn;
    expect(s.notes.get("live").name).toBe("In Play");
    expect(out.reply).toContain("Nothing waiting");
  });
});

describe("falling back when the computer can't", () => {
  beforeEach(() => { pc.clearQueue(); pc.forgetPc(); });

  it("uses the computer when it is on, even with a key available", async () => {
    const { smith, sent } = smithThatSays(text("from the api"));
    const { serve } = pcThatSays({ reply: "from the computer", make: [], change: [] });
    const turn = runTurn({ smith, store: store(), history: [], message: "hi", prefer: "pc", pcOn: true });
    await serve();
    const out = await turn;
    expect(out.source).toBe("pc");
    expect(sent.length).toBe(0);
  });

  it("uses the API when the computer is off", async () => {
    const { smith, sent } = smithThatSays(text("from the api"));
    const out = await runTurn({ smith, store: store(), history: [], message: "hi", prefer: "pc", pcOn: false });
    expect(out.source).toBe("api");
    expect(sent.length).toBe(1);
  });

  it("uses the API when the computer says it couldn't", async () => {
    // Claude Code logged out, or killed mid-answer. The question has to
    // still get answered.
    const { smith, sent } = smithThatSays(text("from the api"));
    const { serve } = pcThatSays(new Error("claude isn't logged in"));
    const turn = runTurn({ smith, store: store(), history: [], message: "hi", prefer: "pc", pcOn: true });
    await serve();
    const out = await turn;
    expect(out.source).toBe("api");
    expect(out.fellBack).toContain("logged in");
    expect(sent.length).toBe(1);
  });

  it("uses the API when the computer never picks the job up", async () => {
    // The heartbeat said it was there; between then and now the lid shut.
    // This is the case that would otherwise hang forever.
    const restore = pc.useDeadlines(20, 1000);
    try {
      const { smith } = smithThatSays(text("from the api"));
      const out = await runTurn({ smith, store: store(), history: [], message: "hi", prefer: "pc", pcOn: true });
      expect(out.source).toBe("api");
      expect(out.fellBack).toMatch(/didn't pick that up/);
    } finally { restore(); }
  });

  it("says so plainly when there is nowhere to think at all", async () => {
    const out = await runTurn({
      smith: { ownerEmail: "o@e.com", api: null } as any, store: store(),
      history: [], message: "hi", prefer: "pc", pcOn: false,
    });
    expect(out.drafted).toEqual([]);
    expect(out.reply).toMatch(/isn't connected/);
    expect(out.reply).toMatch(/no API key/);
  });

  it("doesn't pretend the API can help when the computer fails and there is no key", async () => {
    const { serve } = pcThatSays(new Error("claude isn't installed"));
    const turn = runTurn({
      smith: { ownerEmail: "o@e.com", api: null } as any, store: store(),
      history: [], message: "hi", prefer: "pc", pcOn: true,
    });
    await serve();
    const out = await turn;
    expect(out.reply).toContain("isn't installed");
    expect(out.reply).toContain("no API key");
  });

  it("tells the GM the API budget doesn't apply to their own computer", async () => {
    const spent = vi.mocked(ledger.budget);
    spent.mockResolvedValueOnce({ usedMicro: 90_000_000, capMicro: 90_000_000, month: "2026-11", room: false });
    const { smith } = smithThatSays(text("never reached"));
    const out = await runTurn({ smith, store: store(), history: [], message: "hi", prefer: "api", pcOn: false });
    expect(out.reply).toMatch(/your own computer doesn't touch this budget/);
  });
});

// --------------------------------------------------------------------------- putting things on sheets

/**
 * The one thing the smith does that changes the campaign rather than the
 * review folder, so the things worth pinning are the ones that would put a
 * wrong sheet in somebody's bag: naming the wrong sheet, naming an ambiguous
 * one, or being allowed to do it at all without somebody to act as.
 */
describe("naming the sheet somebody meant", () => {
  const withSheets = (...names: string[]) => {
    const s = store();
    names.forEach((name, i) => s.notes.set(`n${i}`, { id: `n${i}`, name, type: "item", isTemplate: false, folder: null }));
    return s;
  };

  it("finds a sheet by its exact name", () => {
    const s = withSheets("Iron Sword", "Oak Bow");
    expect(findSheet(s, "Iron Sword").note?.id).toBe("n0");
  });

  it("finds one by its id", () => {
    expect(findSheet(withSheets("Iron Sword"), "n0").note?.name).toBe("Iron Sword");
  });

  it("forgives case and spacing, which is how people type", () => {
    const s = withSheets("Iron Sword");
    for (const said of ["iron sword", "  Iron   Sword ", "IRON SWORD"]) {
      expect(findSheet(s, said).note?.id, said).toBe("n0");
    }
  });

  it("refuses to pick between two sheets with the same name", () => {
    // Two swords called the same thing and a guess is a wrong sheet in
    // somebody's bag. Say so and name the ids instead.
    const s = withSheets("Iron Sword", "Iron Sword");
    const out = findSheet(s, "Iron Sword");
    expect(out.note).toBeUndefined();
    expect(out.why).toMatch(/2 sheets/);
    expect(out.why).toContain("n0");
    expect(out.why).toContain("n1");
  });

  it("prefers an exact name over one that only differs by case", () => {
    const s = withSheets("Iron Sword", "IRON SWORD");
    expect(findSheet(s, "Iron Sword").note?.id).toBe("n0");
  });

  it("suggests what was probably meant when nothing matches", () => {
    const out = findSheet(withSheets("Iron Sword", "Iron Shield"), "Iron");
    expect(out.note).toBeUndefined();
    expect(out.why).toMatch(/Iron Sword/);
    expect(out.why).toMatch(/Iron Shield/);
  });

  it("never hands back a template", () => {
    // "Weapon" is a template. Giving somebody the template rather than a
    // sheet made from it would be a mess to undo.
    const s = withSheets("Iron Sword");
    expect(findSheet(s, "Weapon").note).toBeUndefined();
    expect(findSheet(s, "t1").note).toBeUndefined();
  });

  it("says so plainly when nothing was named at all", () => {
    for (const nothing of ["", "   ", undefined as any, null as any]) {
      expect(findSheet(withSheets("A"), nothing).why).toBeTruthy();
    }
  });
});

describe("giving a sheet to a character", () => {
  beforeEach(() => { pc.clearQueue(); pc.forgetPc(); });

  /** A store with a character to give things to, and an attach that records what it was asked. */
  function withCharacter() {
    const s = store();
    s.notes.set("c1", { id: "c1", name: "Ragnar", type: "character", isTemplate: false, folder: "Party" });
    s.notes.set("i1", { id: "i1", name: "Iron Sword", type: "item", isTemplate: false, folder: "Gear" });
    return s;
  }
  const acting = { viewer: { userId: "u1", isGM: true } as any, host: {} as any };

  /** Answer with one gift and nothing else. */
  const gift = (g: any) => ({ reply: "there you go", make: [], change: [], give: [g] });

  it("puts the named sheet onto the named character", async () => {
    const s = withCharacter();
    const { serve } = pcThatSays(gift({ sheet: "Iron Sword", to: "Ragnar", qty: "1", note: "his sword" }));
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "give ragnar the sword", act: acting });
    await serve();
    const out = await turn;
    expect(s.__attached).toEqual([{ hostNoteId: "c1", noteId: "i1", qty: 1 }]);
    expect(out.drafted[0].note).toContain("on Ragnar");
  });

  it("does nothing at all when there is nobody to act as", async () => {
    // The power to change the campaign arrives with somebody to exercise it
    // as. Without that the smith is back to the review folder and says so.
    const s = withCharacter();
    const { serve } = pcThatSays(gift({ sheet: "Iron Sword", to: "Ragnar", qty: "1", note: "" }));
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "give it", act: undefined });
    await serve();
    const out = await turn;
    expect(s.__attached).toEqual([]);
    expect(out.reply).toMatch(/isn't allowed to change the campaign/);
  });

  it("tells the GM which sheet it couldn't find, rather than guessing", async () => {
    const s = withCharacter();
    const { serve } = pcThatSays(gift({ sheet: "Steel Sword", to: "Ragnar", qty: "1", note: "" }));
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "give it", act: acting });
    await serve();
    const out = await turn;
    expect(s.__attached).toEqual([]);
    expect(out.reply).toMatch(/no sheet called "Steel Sword"/);
  });

  it("approves something still waiting on its way over", async () => {
    // Otherwise "waiting" stops meaning "not in play yet", which is the only
    // thing it means.
    const s = withCharacter();
    s.notes.set("p1", { id: "p1", name: "New Dagger", type: "item", isTemplate: false, folder: pendingFolderFor("item") });
    const { serve } = pcThatSays(gift({ sheet: "New Dagger", to: "Ragnar", qty: "1", note: "" }));
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "give it", act: acting });
    await serve();
    await turn;
    expect(s.notes.get("p1").folder).toBe(approvedFolderFor("item"));
    expect(pendingOf(s)).toEqual([]);
    expect(s.__attached[0].noteId).toBe("p1");
  });

  it("makes something and gives it in the same turn", async () => {
    // "Make a sword and give it to Ragnar" is one answer, not two turns —
    // which only works because making happens before giving.
    const s = withCharacter();
    const { serve } = pcThatSays({
      reply: "made and given",
      make: [{ template: "Weapon", name: "Flame Brand", values: [], note: "a sword" }],
      change: [],
      give: [{ sheet: "Flame Brand", to: "Ragnar", qty: "1", note: "handed over" }],
    });
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "make a sword for ragnar", act: acting });
    await serve();
    const out = await turn;
    expect(out.drafted.map((d) => d.name)).toEqual(["Flame Brand", "Flame Brand"]);
    expect(s.__attached.length).toBe(1);
    expect(s.__attached[0].hostNoteId).toBe("c1");
  });

  it("passes on how many, rounded to something sane", async () => {
    const s = withCharacter();
    for (const [said, want] of [["3", 3], ["0", 1], ["-2", 1], ["2.6", 3], ["lots", 1], ["99999", 1000]] as const) {
      s.__attached.length = 0;
      const { serve } = pcThatSays(gift({ sheet: "Iron Sword", to: "Ragnar", qty: said, note: "" }));
      const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "give", act: acting });
      await serve();
      await turn;
      expect(s.__attached[0]?.qty, said).toBe(want);
    }
  });

  it("carries on with the rest when one gift fails", async () => {
    const s = withCharacter();
    const { serve } = pcThatSays({
      reply: "did what I could", make: [], change: [],
      give: [{ sheet: "Nonsense", to: "Ragnar", qty: "1", note: "" }, { sheet: "Iron Sword", to: "Ragnar", qty: "1", note: "" }],
    });
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "give", act: acting });
    await serve();
    const out = await turn;
    expect(s.__attached.length).toBe(1);
    expect(out.reply).toMatch(/Nonsense/);
    expect(out.drafted.length).toBe(1);
  });

  it("passes on what the app says when a sheet has no list for that kind", async () => {
    // note.attach already knows that a character has no list for, say, a
    // species sheet. Its words are better than any this file could invent.
    const s = withCharacter();
    s.__attachThrows = new Error("Ragnar has no list for species sheets");
    const { serve } = pcThatSays(gift({ sheet: "Iron Sword", to: "Ragnar", qty: "1", note: "" }));
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "give", act: acting });
    await serve();
    const out = await turn;
    expect(out.reply).toMatch(/no list for species sheets/);
  });

  it("tells the brain who it can give things to, without spending the cache on it", async () => {
    // The names change whenever a character is added, so they go in the
    // message. In the cached blocks they would throw away the whole prefix.
    const s = withCharacter();
    const { asked, serve } = pcThatSays({ reply: "ok", make: [], change: [], give: [] });
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "hi", act: acting });
    await serve();
    await turn;
    expect(asked[0].ask).toContain("Ragnar");
    expect(asked[0].ask).toContain("c1");
    // The id especially: that is what lets it name a sheet unambiguously, and
    // a new character appearing in the cached prefix would throw the whole
    // prefix away and charge full price for the lot.
    expect(asked[0].system).not.toContain("c1");
  });

  it("doesn't offer a sheet that is still waiting as somewhere to put things", async () => {
    const s = withCharacter();
    s.notes.set("p9", { id: "p9", name: "Draft Person", type: "character", isTemplate: false, folder: pendingFolderFor("character") });
    const { asked, serve } = pcThatSays({ reply: "ok", make: [], change: [], give: [] });
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "hi", act: acting });
    await serve();
    await turn;
    const list = asked[0].ask.slice(0, asked[0].ask.indexOf("Waiting for"));
    expect(list).not.toContain("Draft Person");
  });
});
