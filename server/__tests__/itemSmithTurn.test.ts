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
  // The snapshot remembers which template it was taken of, so the copy can
  // be of the right kind with the right values on it — which is what a real
  // snapshot does, and what these tests are about once a weapon has to find
  // its own Weapon Type box.
  takeSnapshot: vi.fn(async (_store: any, templateId: string) => ({ templateId })),
  createFromSnapshot: vi.fn(async (store: any, snap: any, opts: any) => {
    const id = `made-${++store.__n}`;
    const from = store.notes.get(snap?.templateId);
    const note = {
      id, name: opts.name, type: from?.type ?? "item", folder: opts.folder,
      isTemplate: false, templateId: from?.id ?? "t1", ownerIds: [],
    };
    store.notes.set(id, note);
    // A new sheet gets its template's values, which is what a real copy does.
    const fields = new Map<string, any>();
    for (const [k, f] of store.fieldsByNote.get(snap?.templateId) ?? []) fields.set(k, { ...f, noteId: id });
    if (!fields.size) {
      fields.set("weight", { key: "weight", type: "number", value: 1, noteId: id });
      fields.set("damage_bonus", { key: "damage_bonus", type: "number", value: 0, noteId: id });
      fields.set("sell_value", { key: "sell_value", type: "formula", value: null, noteId: id });
    }
    store.fieldsByNote.set(id, fields);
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
    // Deleting goes through the ops layer too, so a kind of weapon takes its
    // tidying up with it rather than leaving weapons naming something gone.
    if (body.op === "note.delete") {
      ctx.store.notes.delete(body.id);
      ctx.store.fieldsByNote.delete(body.id);
      return { ok: true };
    }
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
import { MAX_STEPS } from "../itemSmith";
import { runPcTurn, findSheet } from "../itemSmithChat";
import * as smithChat from "../itemSmithChat";
import * as pc from "../itemSmithPc";

function store() {
  const notes = new Map<string, any>([
    ["t1", { id: "t1", name: "Weapon", type: "item", isTemplate: true, folder: "Gear/Weapons" }],
  ]);
  const fieldsByNote = new Map<string, Map<string, any>>([
    ["t1", new Map([["weight", { key: "weight", type: "number", value: 1 }], ["damage_bonus", { key: "damage_bonus", type: "number", value: 0 }]])],
  ]);
  const links = new Map<string, any>();
  const s: any = {
    __n: 0,
    notes, fieldsByNote, links,
    // A weapon joins its kind by a link, so the store has to hold links.
    linksOf: (id: string) => Array.from(links.values()).filter((l: any) => l.fromNoteId === id || l.toNoteId === id),
    putLink: async (l: any) => { links.set(l.id, l); },
    removeLink: async (id: string) => { links.delete(id); },
    actionsOf: () => [],
    run: async (fn: any) => fn({}),
    putField: vi.fn(async (f: any) => { fieldsByNote.get(f.noteId ?? "")?.set(f.key, f); s.__written.push(f); }),
    putNote: vi.fn(async (n: any) => { notes.set(n.id, n); }),
    removeNote: vi.fn(async (id: string) => { notes.delete(id); fieldsByNote.delete(id); }),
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
    await runTurn({ smith, prefer: "api", pcOn: false, store: store(), history: [], message: "hello" });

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
    await runTurn({ smith, prefer: "api", pcOn: false, store: store(), history: [], message: "hello" });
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
    await runTurn({ smith, prefer: "api", pcOn: false, store: s, history: [], message: "hello" });

    expect(sent[0].system.map((b: any) => b.text).join("")).not.toContain("Waiting Sword");
    expect(JSON.stringify(sent[0].messages)).toContain("Waiting Sword");
  });

  it("sends the same cached bytes on the next turn", async () => {
    const s = store();
    const { smith, sent } = smithThatSays(text("one"), text("two"));
    await runTurn({ smith, prefer: "api", pcOn: false, store: s, history: [], message: "first" });
    await runTurn({ smith, prefer: "api", pcOn: false, store: s, history: [{ role: "user", text: "first" }, { role: "assistant", text: "one" }], message: "second" });
    expect(sent[1].system[0].text).toBe(sent[0].system[0].text);
    expect(sent[1].system[1].text).toBe(sent[0].system[1].text);
  });

  it("offers every tool and forces none", async () => {
    // Nothing may force a tool call: the smith has to be free to answer with
    // a question instead, which is what makes it a conversation.
    const { smith, sent } = smithThatSays(text("Which kind of damage?"));
    await runTurn({ smith, prefer: "api", pcOn: false, store: store(), history: [], message: "make a sword" });
    expect(sent[0].tools.map((t: any) => t.name).sort()).toEqual(["draft", "give", "picture", "revise", "scrap", "strip", "tune"]);
    expect(sent[0].tool_choice).toBeUndefined();
  });

  it("carries the conversation so far", async () => {
    const { smith, sent } = smithThatSays(text("ok"));
    await runTurn({
      smith, prefer: "api", pcOn: false, store: store(),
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
    await runTurn({ smith, prefer: "api", pcOn: false, store: store(), history: [], message: "hi" });
    expect(sent[0].max_tokens).toBeGreaterThan(0);
    expect(sent[0].max_tokens).toBeLessThanOrEqual(8000);
    expect(sent[0].output_config.effort).toBeTruthy();
  });
});

describe("when it just talks", () => {
  it("passes a question straight back and makes nothing", async () => {
    const { smith } = smithThatSays(text("What sort of damage should it do?"));
    const s = store();
    const out = await runTurn({ smith, prefer: "api", pcOn: false, store: s, history: [], message: "make me a sword" });
    expect(out.reply).toBe("What sort of damage should it do?");
    expect(out.drafted).toEqual([]);
    expect(pendingOf(s)).toEqual([]);
  });

  it("only calls the API once when there is nothing to make", async () => {
    const { smith, sent } = smithThatSays(text("Which template?"));
    await runTurn({ smith, prefer: "api", pcOn: false, store: store(), history: [], message: "something" });
    expect(sent.length).toBe(1);
  });
});

describe("when it makes something", () => {
  const sword = [{ template: "Weapon", name: "Iron Sword", values: [{ key: "damage_bonus", value: "2" }], note: "A plain sword." }];

  it("puts it in the review folder, not loose in the campaign", async () => {
    const { smith } = smithThatSays(draftCall(sword), text("Made it."));
    const s = store();
    const out = await runTurn({ smith, prefer: "api", pcOn: false, store: s, history: [], message: "an iron sword" });

    expect(out.drafted.map((d) => d.name)).toEqual(["Iron Sword"]);
    const made = s.notes.get(out.drafted[0].id);
    expect(made.folder).toBe("Item Smith/Waiting/Items");
    expect(isPending(made)).toBe(true);
    expect(pendingOf(s).map((n) => n.name)).toEqual(["Iron Sword"]);
  });

  it("writes the values it was given, turned into what each field takes", async () => {
    const { smith } = smithThatSays(draftCall(sword), text("done"));
    const s = store();
    await runTurn({ smith, prefer: "api", pcOn: false, store: s, history: [], message: "a sword" });
    // "2" as written, 2 as stored.
    expect(s.__written.some((f: any) => f.key === "damage_bonus" && f.value === 2)).toBe(true);
  });

  it("drops a key the template hasn't got and says which, rather than failing the sheet", async () => {
    const { smith } = smithThatSays(
      draftCall([{ template: "Weapon", name: "Odd Sword", values: [{ key: "damage_bonus", value: "1" }, { key: "invented_key", value: "x" }], note: "" }]),
      text("done"),
    );
    const s = store();
    const out = await runTurn({ smith, prefer: "api", pcOn: false, store: s, history: [], message: "a sword" });
    expect(out.drafted[0].ignored).toEqual(["invented_key"]);
    expect(pendingOf(s).length).toBe(1);   // the rest of the sheet still exists
  });

  it("refuses to write a value the app works out for itself", async () => {
    const { smith } = smithThatSays(
      draftCall([{ template: "Weapon", name: "Rich Sword", values: [{ key: "sell_value", value: "9999" }], note: "" }]),
      text("done"),
    );
    const s = store();
    const out = await runTurn({ smith, prefer: "api", pcOn: false, store: s, history: [], message: "a sword" });
    expect(out.drafted[0].ignored).toContain("sell_value");
    expect(s.__written.some((f: any) => f.key === "sell_value")).toBe(false);
  });

  it("makes everything in one call, not one sheet at a time", async () => {
    const three = ["Weak", "Middling", "Strong"].map((n) => ({ template: "Weapon", name: `${n} Sword`, values: [], note: "" }));
    const { smith, sent } = smithThatSays(draftCall(three), text("All three made."));
    const s = store();
    const out = await runTurn({ smith, prefer: "api", pcOn: false, store: s, history: [], message: "three swords" });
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
    const out = await runTurn({ smith, prefer: "api", pcOn: false, store: s, history: [], message: "two things" });
    expect(out.drafted.map((d) => d.name)).toEqual(["Good One"]);
    // The model is told what failed, so it can tell the GM or try again.
    const result = sent[1].messages.at(-1).content[0];
    expect(result.content).toContain("Spaceship");
  });

  it("forgives a template named with a stray plural", async () => {
    // Throwing away a turn the GM has already paid for, over an "s".
    const { smith } = smithThatSays(draftCall([{ template: "Weapons", name: "Sword", values: [], note: "" }]), text("done"));
    const s = store();
    const out = await runTurn({ smith, prefer: "api", pcOn: false, store: s, history: [], message: "a sword" });
    expect(out.drafted.length).toBe(1);
  });

  it("hands the tool results back in one message, so parallel calls keep working", async () => {
    const { smith, sent } = smithThatSays(draftCall(sword), text("done"));
    await runTurn({ smith, prefer: "api", pcOn: false, store: store(), history: [], message: "a sword" });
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
    const out = await runTurn({ smith, prefer: "api", pcOn: false, store: s, history: [], message: "make it stronger" });
    expect(out.drafted[0].name).toBe("Renamed");
    expect(s.__written.some((f: any) => f.key === "damage_bonus" && f.value === 7)).toBe(true);
  });

  it("can change a sheet that was already approved, and says that it did", async () => {
    // This used to be refused outright, so that "put a better picture on
    // the Featherstep Tonic" worked and "and make it worth 150" did not,
    // which is a strange pair of answers to one sentence. It is allowed
    // now, and the GM is told, because a change to a sheet in play is
    // true at the table the moment it is written.
    const s = store();
    s.notes.set("live", { id: "live", name: "In Play", type: "item", isTemplate: false, folder: "Gear/Weapons" });
    s.fieldsByNote.set("live", new Map([["damage_bonus", { key: "damage_bonus", type: "number", value: 1 }]]));

    const { smith } = smithThatSays(revise("live"), text("Done."));
    const out = await runTurn({ smith, prefer: "api", pcOn: false, store: s, history: [], message: "buff it" });
    expect(out.drafted).toHaveLength(1);
    expect(out.drafted[0].note).toMatch(/already approved/i);
  });

  it("but never a template, whatever it is asked", async () => {
    // The guard that still matters. A template is what every future sheet
    // is built from, so rewriting one by accident is a campaign-wide
    // change nobody asked for.
    const s = store();
    s.notes.set("tpl", { id: "tpl", name: "CA Weapon", type: "item", isTemplate: true, folder: "Templates" });
    s.fieldsByNote.set("tpl", new Map([["damage_bonus", { key: "damage_bonus", type: "number", value: 1 }]]));

    const { smith } = smithThatSays(revise("tpl"), text("Couldn't."));
    const out = await runTurn({ smith, prefer: "api", pcOn: false, store: s, history: [], message: "buff it" });
    expect(out.drafted).toEqual([]);
    expect(s.__written).toEqual([]);
  });
});

describe("the budget", () => {
  it("says no and spends nothing once the month is used up", async () => {
    vi.mocked(ledger.budget).mockResolvedValueOnce({ usedMicro: 90_000_000, capMicro: 90_000_000, month: "2026-11", room: false });
    const { smith, sent } = smithThatSays(text("should never be asked"));
    const out = await runTurn({ smith, prefer: "api", pcOn: false, store: store(), history: [], message: "make a sword" });

    expect(sent.length).toBe(0);                 // nothing was sent
    expect(out.costMicro).toBe(0);
    expect(out.reply).toMatch(/budget/i);
    expect(out.reply).toMatch(/\$90\.00/);
  });

  it("writes down what every call cost", async () => {
    const { smith } = smithThatSays(draftCall([{ template: "Weapon", name: "S", values: [], note: "" }]), text("done"));
    const out = await runTurn({ smith, prefer: "api", pcOn: false, store: store(), history: [], message: "a sword" });
    expect(vi.mocked(ledger.record)).toHaveBeenCalledTimes(2);   // both calls, not just the last
    expect(out.costMicro).toBe(2468);
  });

  it("stops mid-turn when the cap is reached partway", async () => {
    vi.mocked(ledger.budget)
      .mockResolvedValueOnce({ usedMicro: 0, capMicro: 90_000_000, month: "2026-11", room: true })
      .mockResolvedValueOnce({ usedMicro: 90_000_000, capMicro: 90_000_000, month: "2026-11", room: false });
    const { smith, sent } = smithThatSays(draftCall([{ template: "Weapon", name: "S", values: [], note: "" }]), text("never reached"));
    const out = await runTurn({ smith, prefer: "api", pcOn: false, store: store(), history: [], message: "a sword" });

    expect(sent.length).toBe(1);                 // the second call never happened
    expect(out.reply).toMatch(/Stopped partway/);
  });

  it("will not go round the loop for ever", async () => {
    // A model that only ever calls tools would otherwise run until the
    // budget noticed, and the budget is the last line of defence, not the
    // first.
    const { smith, sent } = smithThatSays(draftCall([{ template: "Weapon", name: "S", values: [], note: "" }]));
    const out = await runTurn({ smith, prefer: "api", pcOn: false, store: store(), history: [], message: "a sword" });
    expect(sent.length).toBeLessThanOrEqual(MAX_STEPS);
    expect(out.cutShort).toBe(true);
  });
});

describe("approving", () => {
  it("files it with its own kind instead of leaving it in a pile", async () => {
    // It used to stop at "Item Smith/Approved/Items" and stay there for
    // good, so a campaign that had been using the smith for a month had
    // every sword, potion and length of rope it ever approved in one
    // folder. A sword joins Weapons.
    const s = store();
    s.notes.set("p1", { id: "p1", name: "Sword", type: "item", isTemplate: false, folder: "Item Smith/Waiting/Items", templateId: "t1" });
    const out = await approve(s, ["p1"]);
    expect(out.approved).toEqual(["p1"]);
    expect(s.notes.get("p1").folder).toBe("Weapons");
    expect(pendingOf(s)).toEqual([]);
  });

  it("by what the thing is, not where its template happens to live", async () => {
    // The template sits in Gear/Weapons, which is where the GM keeps
    // their templates. A sword made from it is not a template.
    const s = store();
    s.notes.set("p1", { id: "p1", name: "Sword", type: "item", isTemplate: false, folder: "Item Smith/Waiting/Items", templateId: "t1" });
    await approve(s, ["p1"]);
    expect(s.notes.get("p1").folder).not.toBe("Gear/Weapons");
    expect(isSmithMade(s.notes.get("p1"))).toBe(false);
  });

  it("and an item whose template has gone still lands somewhere", async () => {
    const s = store();
    s.notes.set("p2", { id: "p2", name: "Thing", type: "item", isTemplate: false, folder: "Item Smith/Waiting/Items", templateId: null });
    await approve(s, ["p2"]);
    expect(s.notes.get("p2").folder).toBe("Items");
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

  it("can change an approved sheet, the same as the API path", async () => {
    const s = store();
    s.notes.set("live", { id: "live", name: "In Play", type: "item", isTemplate: false, folder: "Gear/Weapons" });
    const { serve } = pcThatSays({ reply: "changed it", make: [], change: [{ id: "live", name: "Renamed", values: [], note: "" }] });
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "rename it" });
    await serve();
    const out = await turn;
    expect(s.notes.get("live").name).toBe("Renamed");
    expect(out.drafted[0].note).toMatch(/already approved/i);
  });

  it("and still cannot touch a template from there either", async () => {
    const s = store();
    s.notes.set("tpl", { id: "tpl", name: "CA Weapon", type: "item", isTemplate: true, folder: "Templates" });
    const { serve } = pcThatSays({ reply: "changed it", make: [], change: [{ id: "tpl", name: "Hacked", values: [], note: "" }] });
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "rename it" });
    await serve();
    const out = await turn;
    expect(s.notes.get("tpl").name).toBe("CA Weapon");
    expect(out.reply).toContain("no sheet called");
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

  it("does NOT use the API when the computer is off and that is the setting", async () => {
    // The promise: "my own computer" means nothing goes to the API, not
    // "nothing goes to the API unless something goes wrong".
    const { smith, sent } = smithThatSays(text("from the api"));
    const out = await runTurn({ smith, store: store(), history: [], message: "hi", prefer: "pc", pcOn: false });
    expect(sent.length).toBe(0);
    expect(out.reply).toMatch(/computer only/);
    expect(out.costMicro).toBe(0);
  });

  it("uses the API when the computer is off and the owner has asked for the API", async () => {
    const { smith, sent } = smithThatSays(text("from the api"));
    const out = await runTurn({ smith, store: store(), history: [], message: "hi", prefer: "api", pcOn: false });
    expect(out.source).toBe("api");
    expect(sent.length).toBe(1);
  });

  it("does NOT use the API when the computer says it couldn't", async () => {
    // Claude Code logged out, or killed mid-answer. A promise about where
    // the money goes that stops holding the moment something goes wrong
    // is not a promise.
    const { smith, sent } = smithThatSays(text("from the api"));
    const { serve } = pcThatSays(new Error("claude isn't logged in"));
    const turn = runTurn({ smith, store: store(), history: [], message: "hi", prefer: "pc", pcOn: true });
    await serve();
    const out = await turn;
    expect(sent.length).toBe(0);
    expect(out.reply).toMatch(/logged in/);
    expect(out.reply).toMatch(/computer only/);
  });

  it("uses the API when the computer fails and the owner has asked for the API", async () => {
    const { smith, sent } = smithThatSays(text("from the api"));
    const { serve } = pcThatSays(new Error("claude isn't logged in"));
    const turn = runTurn({ smith, store: store(), history: [], message: "hi", prefer: "api", pcOn: true });
    await serve();
    const out = await turn;
    expect(out.source).toBe("api");
    expect(out.fellBack).toContain("logged in");
    expect(sent.length).toBe(1);
  });

  it("gives up rather than paying when the computer never picks the job up", async () => {
    // The heartbeat said it was there; between then and now the lid shut.
    // It must not hang, and it must not quietly bill instead.
    const restore = pc.useDeadlines(20, 1000);
    try {
      const { smith, sent } = smithThatSays(text("from the api"));
      const out = await runTurn({ smith, store: store(), history: [], message: "hi", prefer: "pc", pcOn: true });
      expect(sent.length).toBe(0);
      expect(out.reply).toMatch(/didn't pick that up/);
      expect(out.reply).toMatch(/computer only/);
    } finally { restore(); }
  });

  it("uses the API when the job is never picked up and the API was asked for", async () => {
    const restore = pc.useDeadlines(20, 1000);
    try {
      const { smith } = smithThatSays(text("from the api"));
      const out = await runTurn({ smith, store: store(), history: [], message: "hi", prefer: "api", pcOn: true });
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
    expect(out.reply).toMatch(/computer only/);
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
    expect(out.reply).toMatch(/computer only|no API key/);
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

  it("hands over something still waiting, and leaves it waiting", async () => {
    // It used to approve it on the way, which made the review pointless for
    // the thing people actually ask for: twenty items onto a character
    // either went through unread, or had to be approved first and asked for
    // again. Now it is on the character AND still in the list to say no to.
    const s = withCharacter();
    s.notes.set("p1", { id: "p1", name: "New Dagger", type: "item", isTemplate: false, folder: pendingFolderFor("item") });
    const { serve } = pcThatSays(gift({ sheet: "New Dagger", to: "Ragnar", qty: "1", note: "" }));
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "give it", act: acting });
    await serve();
    await turn;
    expect(s.__attached[0].noteId).toBe("p1");
    expect(s.notes.get("p1").folder).toBe(pendingFolderFor("item"));
    expect(pendingOf(s).map((n: any) => n.id)).toEqual(["p1"]);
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

// --------------------------------------------------------------------------- rolls

/**
 * Setting a roll up.
 *
 * The gap this closes made half of what people ask for impossible: a weapon's
 * damage die and an aspect's energy cost are part of the roll the template
 * came with, not values on the sheet, so "a spear, 1d8, and a dagger, 1d6"
 * made two sheets that rolled identically and nothing could change it.
 */
describe("changing a roll", () => {
  beforeEach(() => { pc.clearQueue(); pc.forgetPc(); });

  /** A waiting weapon with the template's d8 Damage roll on it. */
  function waitingWeapon(roll: any = { via: "owner", die: "8", count: "1", bonus: "damage_bonus", costs: [], scale: { step: "25", pay: "energy" } }) {
    const s = store();
    s.notes.set("w1", { id: "w1", name: "Dagger", type: "item", isTemplate: false, folder: pendingFolderFor("item") });
    s.fieldsByNote.set("w1", new Map([["damage_bonus", { key: "damage_bonus", type: "number", value: 0 }]]));
    const actions = [{ id: "a_damage", noteId: "w1", name: "Damage", steps: [], options: { roll } }];
    s.actionsOf = (id: string) => (id === "w1" ? actions : []);
    s.putAction = vi.fn(async (a: any) => { actions[0] = a; });
    s.__actions = actions;
    return s;
  }
  const tuned = (t: any) => ({ reply: "sharpened", make: [], change: [], give: [], tune: [t] });
  const run = (s: any) => runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "make it a d6" });

  it("changes the die, which is the whole point", async () => {
    const s = waitingWeapon();
    const { serve } = pcThatSays(tuned({ sheet: "Dagger", roll: "Damage", die: "6", count: "", bonus: "", costs: [], note: "" }));
    const turn = run(s); await serve(); await turn;
    expect(s.__actions[0].options.roll.die).toBe("6");
  });

  it("leaves everything it wasn't told to change", async () => {
    // A roll is a small program. Changing the die must not quietly reset who
    // it rolls through or what it adds.
    const s = waitingWeapon();
    const { serve } = pcThatSays(tuned({ sheet: "Dagger", roll: "Damage", die: "6", count: "", bonus: "", costs: [], note: "" }));
    const turn = run(s); await serve(); await turn;
    const r = s.__actions[0].options.roll;
    expect(r.via).toBe("owner");
    expect(r.bonus).toBe("damage_bonus");
    expect(r.count).toBe("1");
    expect(s.__actions[0].name).toBe("Damage");
  });

  it("moves the Damage Die cost down with the die", async () => {
    // The chart: a d8's extra die costs 25, a d6's costs 20. A d6 that still
    // charged 25 would be the old number left behind.
    const s = waitingWeapon();
    const { serve } = pcThatSays(tuned({ sheet: "Dagger", roll: "Damage", die: "6", count: "", bonus: "", costs: [], note: "" }));
    const turn = run(s); await serve(); await turn;
    expect(s.__actions[0].options.roll.scale.step).toBe("20");
  });

  it("leaves a cost somebody typed themselves alone", async () => {
    // A d8 costing 40 is a decision, not the chart. Changing the die must not
    // overwrite it.
    const s = waitingWeapon({ via: "owner", die: "8", count: "1", bonus: "", costs: [], scale: { step: "40", pay: "energy" } });
    const { serve } = pcThatSays(tuned({ sheet: "Dagger", roll: "Damage", die: "6", count: "", bonus: "", costs: [], note: "" }));
    const turn = run(s); await serve(); await turn;
    expect(s.__actions[0].options.roll.scale.step).toBe("40");
  });

  it("sets what a roll costs, which is where an aspect's energy lives", async () => {
    const s = waitingWeapon({ via: "", die: "20", count: "1", bonus: "", costs: [{ key: "energy", amount: "10" }] });
    const { serve } = pcThatSays(tuned({ sheet: "Dagger", roll: "Damage", die: "", count: "", bonus: "", costs: [{ key: "energy", amount: "20" }], note: "" }));
    const turn = run(s); await serve(); await turn;
    expect(s.__actions[0].options.roll.costs).toEqual([{ key: "energy", amount: "20" }]);
  });

  it("can make a roll free", async () => {
    const s = waitingWeapon({ via: "", die: "20", count: "1", bonus: "", costs: [{ key: "energy", amount: "10" }] });
    const { serve } = pcThatSays(tuned({ sheet: "Dagger", roll: "Damage", die: "", count: "", bonus: "", costs: [], note: "" }));
    const turn = run(s); await serve(); await turn;
    expect(s.__actions[0].options.roll.costs).toEqual([]);
  });

  it("finds the roll by the name on the button, however it was typed", async () => {
    for (const said of ["Damage", "damage", "DAMAGE", " damage "]) {
      const s = waitingWeapon();
      const { serve } = pcThatSays(tuned({ sheet: "Dagger", roll: said, die: "6", count: "", bonus: "", costs: [], note: "" }));
      const turn = run(s); await serve(); await turn;
      expect(s.__actions[0].options.roll.die, said).toBe("6");
    }
  });

  it("says which rolls there are when the one named isn't one of them", async () => {
    const s = waitingWeapon();
    const { serve } = pcThatSays(tuned({ sheet: "Dagger", roll: "Smite", die: "6", count: "", bonus: "", costs: [], note: "" }));
    const turn = run(s); const out = (await serve(), await turn);
    expect(out.reply).toMatch(/no roll called "Smite"/);
    expect(out.reply).toMatch(/it has: Damage/);
  });

  it("changes a sheet that is already in play, and says it was in play", async () => {
    // "Make the bow Candace has 1d10" is a thing a GM says about something at
    // the table, and it was refused. Now it is done, the same as revise.
    const s = waitingWeapon();
    s.notes.set("w1", { ...s.notes.get("w1"), folder: "Gear/Weapons" });
    const { serve } = pcThatSays(tuned({ sheet: "Dagger", roll: "Damage", die: "6", count: "", bonus: "", costs: [], note: "" }));
    const turn = run(s); const out = (await serve(), await turn);
    expect(s.putAction).toHaveBeenCalled();
    expect(out.reply).not.toMatch(/isn't waiting for review/);
    expect(out.drafted.map((d: any) => d.note).join(" ")).toMatch(/in play/);
  });

  it("refuses nonsense rather than writing it onto the roll", async () => {
    for (const bad of [{ die: "d6" }, { die: "0" }, { die: "-4" }, { die: "1e9" }, { count: "lots" }, { count: "0" }, { bonus: "strength * 2" }, { bonus: "@owner.might" }]) {
      const s = waitingWeapon();
      const { serve } = pcThatSays(tuned({ sheet: "Dagger", roll: "Damage", die: "", count: "", bonus: "", costs: [], note: "", ...bad }));
      const turn = run(s); await serve(); await turn;
      expect(s.putAction, JSON.stringify(bad)).not.toHaveBeenCalled();
    }
  });

  it("takes a bonus that is a value on that sheet", async () => {
    const s = waitingWeapon();
    const { serve } = pcThatSays(tuned({ sheet: "Dagger", roll: "Damage", die: "", count: "", bonus: "damage_bonus", costs: [], note: "" }));
    const turn = run(s); await serve(); await turn;
    expect(s.__actions[0].options.roll.bonus).toBe("damage_bonus");
  });

  it("refuses a bonus naming a value that sheet hasn't got", async () => {
    const s = waitingWeapon();
    const { serve } = pcThatSays(tuned({ sheet: "Dagger", roll: "Damage", die: "", count: "", bonus: "nonexistent", costs: [], note: "" }));
    const turn = run(s); const out = (await serve(), await turn);
    expect(s.putAction).not.toHaveBeenCalled();
    expect(out.reply).toMatch(/isn't a number, or a value/);
  });

  it("says so rather than silently doing nothing when nothing was named", async () => {
    const s = waitingWeapon();
    const { serve } = pcThatSays(tuned({ sheet: "Dagger", roll: "Damage", die: "", count: "", bonus: "", note: "" }));
    const turn = run(s); const out = (await serve(), await turn);
    expect(out.reply).toMatch(/Nothing was said to change/);
  });

  it("tunes before it gives, so the sheet is right when it is handed over", async () => {
    // Giving approves it, and an approved sheet's rolls are out of reach. The
    // order inside one answer is what makes "make it, make it a d6, give it"
    // work as one turn.
    const s = waitingWeapon();
    s.notes.set("c1", { id: "c1", name: "Andrew", type: "character", isTemplate: false, folder: null });
    const { serve } = pcThatSays({
      reply: "done", make: [], change: [],
      tune: [{ sheet: "Dagger", roll: "Damage", die: "6", count: "", bonus: "", costs: [], note: "" }],
      give: [{ sheet: "Dagger", to: "Andrew", qty: "1", note: "" }],
    });
    const turn = runPcTurn({
      smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "a d6 dagger for andrew",
      act: { viewer: { userId: "u1", isGM: true } as any, host: {} as any },
    });
    await serve(); await turn;
    expect(s.__actions[0].options.roll.die).toBe("6");
    expect(s.__attached).toEqual([{ hostNoteId: "c1", noteId: "w1", qty: 1 }]);
    // Still waiting: handing it over no longer approves it.
    expect(s.notes.get("w1").folder).toBe(pendingFolderFor("item"));
  });
});

/**
 * Throwing a draft away because the GM said it was wrong.
 *
 * The other half of being able to argue with the smith. It only reaches
 * what is waiting, which is the line that matters: a conversation that can
 * delete a campaign is a conversation nobody should have.
 */
describe("scrapping a draft", () => {
  // pcOn: false throughout: these are about what the server does with the
  // answer, and the owner's computer gets eight seconds to pick a job up
  // before the API is tried, which is eight seconds per test of nothing.
  const scrapCall = (sheets: any[]) => ({ content: [{ type: "tool_use", id: "tu_s", name: "scrap", input: { sheets } }] });
  const gm = { viewer: { userId: "u1", isGM: true } as any, host: {} as any };
  const waiting = (s: any, id: string, name: string) => {
    s.notes.set(id, { id, name, type: "item", isTemplate: false, folder: "Item Smith/Waiting/Items" });
    s.fieldsByNote.set(id, new Map());
  };

  it("throws away a sheet that is waiting", async () => {
    const s = store();
    waiting(s, "p1", "Boomerang");
    const { smith } = smithThatSays(scrapCall([{ sheet: "Boomerang", note: "wrong kind" }]), text("Gone."));
    await runTurn({ smith, prefer: "api", store: s, history: [], pcOn: false, act: gm, message: "bin the boomerang" });
    expect(s.notes.has("p1")).toBe(false);
  });

  it("will not touch something already approved", async () => {
    const s = store();
    s.notes.set("ok1", { id: "ok1", name: "Real Sword", type: "item", isTemplate: false, folder: "Gear/Weapons" });
    s.fieldsByNote.set("ok1", new Map());
    const { smith } = smithThatSays(scrapCall([{ sheet: "Real Sword", note: "" }]), text("Couldn't."));
    const out = await runTurn({ smith, prefer: "api", store: s, history: [], pcOn: false, act: gm, message: "delete the real sword" });
    expect(s.notes.has("ok1")).toBe(true);
    expect(out.reply).toBeTruthy();
  });

  it("will not touch a template", async () => {
    const s = store();
    const { smith } = smithThatSays(scrapCall([{ sheet: "Weapon", note: "" }]), text("No."));
    await runTurn({ smith, prefer: "api", store: s, history: [], pcOn: false, act: gm, message: "delete the weapon template" });
    expect(s.notes.has("t1")).toBe(true);
  });

  it("says so when there is nothing by that name", async () => {
    const s = store();
    const { smith, sent } = smithThatSays(scrapCall([{ sheet: "Nonesuch", note: "" }]), text("Nothing there."));
    await runTurn({ smith, prefer: "api", store: s, history: [], pcOn: false, act: gm, message: "bin the nonesuch" });
    const back = sent[1].messages.at(-1).content[0].content as string;
    expect(back).toMatch(/Nonesuch/);
  });

  it("scraps before it makes, so a replacement in the same answer survives", async () => {
    // "That boomerang is wrong, do it again" is one answer with both in it.
    // Scrapping afterwards would find two and delete whichever it matched.
    const s = store();
    waiting(s, "p1", "Boomerang");
    const answer = {
      reply: "Replaced it.",
      make: [{ template: "Weapon", name: "Boomerang", values: [], note: "" }],
      change: [], give: [], tune: [], picture: [],
      scrap: [{ sheet: "Boomerang", note: "wrong damage" }],
    };
    vi.spyOn(pc, "ask").mockResolvedValueOnce(answer as any);
    await runPcTurn({ smith: {} as any, store: s, history: [], act: gm, message: "redo the boomerang" });
    const left = Array.from(s.notes.values()).filter((n: any) => n.name === "Boomerang");
    expect(left).toHaveLength(1);
    expect(left[0].id).not.toBe("p1");
  });

  it("does nothing at all when the conversation may not change anything", async () => {
    // Same rule as giving: no one to act as, nothing happens. A read-only
    // conversation that could delete sheets would not be read-only.
    const s = store();
    waiting(s, "p1", "Boomerang");
    const answer = { reply: "ok", make: [], change: [], give: [], tune: [], picture: [], scrap: [{ sheet: "Boomerang", note: "" }] };
    vi.spyOn(pc, "ask").mockResolvedValueOnce(answer as any);
    const out = await runPcTurn({ smith: {} as any, store: s, history: [], message: "bin it" });
    expect(s.notes.has("p1")).toBe(true);
    expect(out.reply).toMatch(/isn't allowed/);
  });
});

/**
 * Saying no to a draft that is already on somebody.
 *
 * The smith hands things over before the GM has approved them, so one
 * message does the whole job and the GM reads the finished thing in place.
 * The price of that is that "deny" has to undo it: a draft sitting in
 * Andrew's inventory that the GM says no to must leave Andrew's inventory.
 *
 * Giving an item makes the character their own copy, so the thing to
 * remove is not the draft but the copy of it, found by what it is a copy of.
 */
describe("saying no to a draft", () => {
  const gm = { viewer: { userId: "u1", isGM: true } as any, host: {} as any };
  const world = () => {
    const s = store();
    s.notes.set("c1", { id: "c1", name: "Andrew", type: "character", isTemplate: false, folder: "Party" });
    s.notes.set("p1", { id: "p1", name: "Boomerang", type: "item", isTemplate: false, folder: "Item Smith/Waiting/Items" });
    s.fieldsByNote.set("p1", new Map());
    return s;
  };

  it("takes the copy it put on the character off again", async () => {
    const s = world();
    // What giving an item leaves behind: the draft, and the character's copy of it.
    s.notes.set("cp1", { id: "cp1", name: "Boomerang", type: "item", isTemplate: false, folder: "Copies", copyOf: "p1" });
    const out = await smithChat.discard(s, ["p1"], gm);
    expect(out.gone).toEqual(["p1"]);
    expect(s.notes.has("cp1")).toBe(false);
    expect(s.notes.has("p1")).toBe(false);
  });

  it("leaves a copy of something else alone", async () => {
    const s = world();
    s.notes.set("cp2", { id: "cp2", name: "Real Sword", type: "item", isTemplate: false, folder: "Copies", copyOf: "other" });
    await smithChat.discard(s, ["p1"], gm);
    expect(s.notes.has("cp2")).toBe(true);
  });

  it("will not touch anything that isn't waiting", async () => {
    const s = world();
    s.notes.set("ok", { id: "ok", name: "Approved Thing", type: "item", isTemplate: false, folder: "Gear" });
    const out = await smithChat.discard(s, ["ok"], gm);
    expect(out.gone).toEqual([]);
    expect(out.missed).toEqual(["ok"]);
    expect(s.notes.has("ok")).toBe(true);
  });

  it("finds the copies by what they are copies of, not by name", () => {
    const s = world();
    s.notes.set("cp1", { id: "cp1", name: "Boomerang", type: "item", isTemplate: false, copyOf: "p1" });
    s.notes.set("same", { id: "same", name: "Boomerang", type: "item", isTemplate: false, copyOf: null });
    expect(smithChat.copiesOfDraft(s, "p1").map((n: any) => n.id)).toEqual(["cp1"]);
  });
});

/**
 * Every weapon leaves with a kind of weapon.
 *
 * A weapon names its kind in a box; the kind is a sheet saying how it
 * reaches and how many hands it takes. A weapon with an empty box is half a
 * weapon: no trait about Spears fires on it and the kind's own list of
 * weapons is wrong.
 *
 * The smith is told to make both, in order. It is not trusted to: a weapon
 * that arrives without a kind gets one made for it here. The prompt is the
 * plan; this is the guarantee.
 */
describe("a weapon and its kind", () => {
  const weaponWorld = () => {
    const s = store();
    // The weapon item template, with the box a weapon names its kind in.
    s.notes.set("tw", { id: "tw", name: "CA Weapon", type: "item", isTemplate: true, folder: "CA" });
    s.fieldsByNote.set("tw", new Map([
      ["weapon_type", { key: "weapon_type", type: "select", value: "\u2014", options: { choices: ["\u2014"] } }],
      ["damage_bonus", { key: "damage_bonus", type: "number", value: 0 }],
    ]));
    // And the kind template.
    s.notes.set("tk", { id: "tk", name: "CA Weapon Type", type: "weapon_type", isTemplate: true, folder: "CA" });
    s.fieldsByNote.set("tk", new Map([
      ["reach", { key: "reach", type: "select", value: "Melee", options: { choices: ["Melee", "Ranged"] } }],
      ["hands", { key: "hands", type: "select", value: "One-handed", options: { choices: ["One-handed", "Two-handed"] } }],
    ]));
    return s;
  };
  const kinds = (s: any) => Array.from(s.notes.values()).filter((n: any) => n.type === "weapon_type" && !n.isTemplate);
  const boxOn = (s: any, name: string) => {
    const n = Array.from(s.notes.values()).find((x: any) => x.name === name && x.type === "item" && !x.isTemplate) as any;
    return s.fieldsByNote.get(n.id)?.get("weapon_type")?.value;
  };

  it("makes the kind when the smith forgot it entirely", async () => {
    const s = weaponWorld();
    const { serve } = pcThatSays({
      reply: "made it", change: [], give: [], tune: [], picture: [],
      make: [{ template: "CA Weapon", type: "item", name: "Spear", values: [], note: "" }],
    });
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "a spear" });
    await serve(); await turn;
    expect(kinds(s).map((n: any) => n.name)).toEqual(["Spear"]);
    expect(boxOn(s, "Spear")).toBe("Spear");
  });

  it("uses the kind the smith made rather than making a second one", async () => {
    const s = weaponWorld();
    const { serve } = pcThatSays({
      reply: "both", change: [], give: [], tune: [], picture: [],
      make: [
        { template: "CA Weapon", type: "item", name: "Ash Spear", values: [{ key: "weapon_type", value: "Spear" }], note: "" },
        { template: "CA Weapon Type", type: "weapon_type", name: "Spear", values: [{ key: "hands", value: "Two-handed" }], note: "" },
      ],
    });
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "a spear" });
    await serve(); await turn;
    expect(kinds(s).map((n: any) => n.name)).toEqual(["Spear"]);
    expect(boxOn(s, "Ash Spear")).toBe("Spear");
  });

  it("makes the kind the weapon named when there isn't one", async () => {
    const s = weaponWorld();
    const { serve } = pcThatSays({
      reply: "made it", change: [], give: [], tune: [], picture: [],
      make: [{ template: "CA Weapon", type: "item", name: "Ash Spear", values: [{ key: "weapon_type", value: "Spear" }], note: "" }],
    });
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "a spear" });
    await serve(); await turn;
    expect(kinds(s).map((n: any) => n.name)).toEqual(["Spear"]);
    expect(boxOn(s, "Ash Spear")).toBe("Spear");
  });

  it("shares one kind between weapons of it", async () => {
    const s = weaponWorld();
    const { serve } = pcThatSays({
      reply: "three", change: [], give: [], tune: [], picture: [],
      make: [
        { template: "CA Weapon", type: "item", name: "Spear", values: [], note: "" },
        { template: "CA Weapon", type: "item", name: "Ash Spear", values: [{ key: "weapon_type", value: "Spear" }], note: "" },
      ],
    });
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "two spears" });
    await serve(); await turn;
    expect(kinds(s).map((n: any) => n.name)).toEqual(["Spear"]);
  });

  it("leaves a kind alone that was already in the campaign", async () => {
    const s = weaponWorld();
    s.notes.set("k0", { id: "k0", name: "Spear", type: "weapon_type", isTemplate: false, folder: "Kinds" });
    s.fieldsByNote.set("k0", new Map());
    const { serve } = pcThatSays({
      reply: "made it", change: [], give: [], tune: [], picture: [],
      make: [{ template: "CA Weapon", type: "item", name: "Spear", values: [], note: "" }],
    });
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "a spear" });
    await serve(); await turn;
    expect(kinds(s).map((n: any) => n.id)).toEqual(["k0"]);
    expect(boxOn(s, "Spear")).toBe("Spear");
  });

  it("makes no kind for something that isn't a weapon", async () => {
    const s = weaponWorld();
    const { serve } = pcThatSays({
      reply: "rope", change: [], give: [], tune: [], picture: [],
      make: [{ template: "Weapon", type: "item", name: "Rope", values: [], note: "" }],
    });
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "rope" });
    await serve(); await turn;
    expect(kinds(s)).toEqual([]);
  });

  it("tells the GM which kinds it had to invent", async () => {
    const s = weaponWorld();
    const { serve } = pcThatSays({
      reply: "done", change: [], give: [], tune: [], picture: [],
      make: [{ template: "CA Weapon", type: "item", name: "Spear", values: [], note: "" }],
    });
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "a spear" });
    await serve();
    const out = await turn;
    expect(out.reply).toMatch(/Spear/);
    expect(out.reply).toMatch(/reach and hands/i);
  });
});

/**
 * A picture for everything, not only the things you carry.
 *
 * The smith was told to ask for one for every sheet, and asked for them
 * for the items and not for the abilities. The sentence telling it so said
 * "a thing somebody can look at" and gave an item as the example, and an
 * ability is not a thing you can look at in any literal reading. So it is
 * a rule now rather than a sentence: anything made in a turn that was not
 * named in the picture list is added to it.
 *
 * An ability with no picture is a grey square in a row of abilities, which
 * is the thing a player looks at on their turn.
 */
describe("a picture for everything it makes", () => {
  const looked: string[] = [];
  const withTemplates = () => {
    const s = store();
    s.notes.set("ta", { id: "ta", name: "CA Ability", type: "ability", isTemplate: true, folder: "CA" });
    s.fieldsByNote.set("ta", new Map([["summary", { key: "summary", type: "text", value: "" }]]));
    return s;
  };

  beforeEach(() => { looked.length = 0; });

  /** What the turn ended up asking the picture search for. */
  async function wantsFrom(answer: any, s: any) {
    const index = await import("../imageIndex");
    vi.spyOn(index, "indexState").mockReturnValue({ ready: true, complete: true, total: 2, indexed: 2, working: false, lastError: null });
    vi.spyOn(index, "libraryUsable").mockResolvedValue(true);
    vi.spyOn(index, "notLookedAt").mockResolvedValue(0);
    vi.spyOn(index, "savedCaptions").mockResolvedValue(new Map([
      ["f1", { fileId: "f1", name: "a.png", folder: "", caption: "a hand wreathed in green light" }],
    ]) as any);
    vi.spyOn(index, "bestEffort").mockImplementation(((wants: string[]) => { looked.push(wants.join(" ")); return null; }) as any);
    const { serve } = pcThatSays(answer);
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: {} as any } as any, store: s, history: [], message: "go" });
    await serve();
    await turn;
  }

  it("asks for one for an item, an ability AND an ability aspect, in one turn", async () => {
    // Spelled out as the three kinds rather than left to "every sheet",
    // because "every sheet" is what the rules said while abilities and
    // aspects were coming out blank. One turn, one list, three types.
    const s = withTemplates();
    s.notes.set("tp", { id: "tp", name: "CA Aspect", type: "ability_aspect", isTemplate: true, folder: "CA" });
    s.fieldsByNote.set("tp", new Map([["summary", { key: "summary", type: "text", value: "" }]]));
    s.notes.set("ti", { id: "ti", name: "CA Consumable", type: "item", isTemplate: true, folder: "CA" });
    s.fieldsByNote.set("ti", new Map([["summary", { key: "summary", type: "text", value: "" }]]));
    await wantsFrom({
      reply: "made them", change: [], give: [], tune: [], picture: [], scrap: [],
      make: [
        { template: "CA Consumable", type: "item", name: "Health Potion", values: [], note: "" },
        { template: "CA Ability", type: "ability", name: "Soulsteeped Alchemy", values: [], note: "" },
        { template: "CA Aspect", type: "ability_aspect", name: "Spark Infusion", values: [], note: "" },
      ],
    }, s);
    const all = looked.join(" | ");
    expect(all, "the item").toMatch(/Health Potion/);
    expect(all, "the ability").toMatch(/Soulsteeped Alchemy/);
    expect(all, "the ability aspect").toMatch(/Spark Infusion/);
    expect(looked).toHaveLength(3);
  });

  it("asks for one for an ability the smith didn't mention", async () => {
    const s = withTemplates();
    await wantsFrom({
      reply: "made it", change: [], give: [], tune: [], picture: [], scrap: [],
      make: [{ template: "CA Ability", type: "ability", name: "Soulsteeped Alchemy", values: [], note: "fusing energy into a brew" }],
    }, s);
    expect(looked.join(" ")).toMatch(/Soulsteeped Alchemy/);
  });

  it("uses what the sheet says about itself to search with", async () => {
    const s = withTemplates();
    s.fieldsByNote.get("ta")!.set("summary", { key: "summary", type: "text", value: "" });
    await wantsFrom({
      reply: "made it", change: [], give: [], tune: [], picture: [], scrap: [],
      make: [{
        template: "CA Ability", type: "ability", name: "Spark Infusion",
        values: [{ key: "summary", value: "a vial boiling over with green light" }], note: "",
      }],
    }, s);
    expect(looked.join(" ")).toMatch(/vial boiling over/);
  });

  it("searches once for one the smith asked for itself, with its words", async () => {
    const s = withTemplates();
    await wantsFrom({
      reply: "made it", change: [], give: [], tune: [], scrap: [],
      make: [{ template: "CA Ability", type: "ability", name: "Spark Infusion", values: [], note: "" }],
      picture: [{ sheet: "Spark Infusion", looking_for: "a rune cut into bark", note: "" }],
    }, s);
    // Once, not twice: the sheet is not added to the list a second time
    // because the smith already named it.
    expect(looked).toHaveLength(1);
    // Its words lead; the sheet's name is only there as the fallback for
    // when nothing in the library shares a word with them.
    expect(looked[0].indexOf("bark")).toBeLessThan(looked[0].indexOf("Spark Infusion"));
  });
});

/**
 * Setting a value, in the place that value is kept.
 *
 * A dice value keeps its expression in `formula` and leaves `value` null.
 * The smith wrote `value` for everything, so setting heal_dice did
 * nothing whatsoever and said it had worked: the Potion of Featherstep
 * that healed 2d6 HP could not have been fixed by the smith even if it
 * had seen the problem, which it also could not.
 */
describe("writing a value where that kind of value lives", () => {
  const withDice = () => {
    const s = store();
    s.notes.set("tc", { id: "tc", name: "CA Consumable", type: "item", isTemplate: true, folder: "CA" });
    s.fieldsByNote.set("tc", new Map<string, any>([
      ["heal_dice", { key: "heal_dice", type: "dice", formula: "2d6", value: null }],
      ["qty", { key: "qty", type: "number", value: 1 }],
      ["summary", { key: "summary", type: "text", value: "" }],
    ]));
    return s;
  };
  const made = (s: any) => Array.from(s.notes.values()).find((n: any) => !n.isTemplate && n.name === "Potion of Featherstep") as any;
  const field = (s: any, k: string) => s.fieldsByNote.get(made(s).id)?.get(k);

  const build = async (s: any, values: any[]) => {
    const { serve } = pcThatSays({
      reply: "made it", change: [], give: [], tune: [], picture: [], scrap: [], strip: [],
      make: [{ template: "CA Consumable", type: "item", name: "Potion of Featherstep", values, note: "" }],
    });
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "a featherstep potion" });
    await serve(); await turn;
  };

  it("changes a dice value where a dice value is kept", async () => {
    const s = withDice();
    await build(s, [{ key: "heal_dice", value: "1d4" }]);
    expect(field(s, "heal_dice").formula).toBe("1d4");
    expect(field(s, "heal_dice").value).toBeNull();
  });

  it("clears one, so a potion that doesn't heal doesn't heal", async () => {
    const s = withDice();
    await build(s, [{ key: "heal_dice", value: "" }]);
    expect(field(s, "heal_dice").formula).toBe("");
  });

  it("clears a number to nothing rather than to zero", async () => {
    // "" meaning 0 would quietly make an empty price free.
    const s = withDice();
    await build(s, [{ key: "qty", value: "" }]);
    expect(field(s, "qty").value).toBeNull();
  });

  it("still writes an ordinary value the ordinary way", async () => {
    const s = withDice();
    await build(s, [{ key: "summary", value: "Footsteps are silent for ten minutes." }, { key: "qty", value: "3" }]);
    expect(field(s, "summary").value).toBe("Footsteps are silent for ten minutes.");
    expect(field(s, "qty").value).toBe(3);
  });
});

/**
 * Taking a button off a draft the template brought it to.
 *
 * The other half: clearing heal_dice leaves a Heal HP button that heals
 * nothing, which is worse than one that heals 2d6 because at least that
 * one was honest.
 */
describe("taking a button off", () => {
  const withButtons = () => {
    const s = store();
    s.notes.set("p1", { id: "p1", name: "Potion of Featherstep", type: "item", isTemplate: false, folder: "Item Smith/Waiting/Items" });
    s.fieldsByNote.set("p1", new Map());
    s.__actions = [
      { id: "a1", noteId: "p1", name: "Heal HP", options: {}, steps: [] },
      { id: "a2", noteId: "p1", name: "Heal a wound", options: {}, steps: [] },
    ];
    s.actionsOf = (id: string) => s.__actions.filter((a: any) => a.noteId === id);
    s.removeAction = async (id: string) => { s.__actions = s.__actions.filter((a: any) => a.id !== id); };
    return s;
  };
  const run = async (s: any, strip: any[]) => {
    const { serve } = pcThatSays({ reply: "ok", make: [], change: [], give: [], tune: [], picture: [], scrap: [], strip });
    const turn = runPcTurn({ smith: { ownerEmail: "o@e.com", api: null } as any, store: s, history: [], message: "no healing" });
    await serve();
    return turn;
  };

  it("takes off the one it names", async () => {
    const s = withButtons();
    await run(s, [{ sheet: "Potion of Featherstep", button: "Heal HP", note: "it doesn't heal" }]);
    expect(s.__actions.map((a: any) => a.name)).toEqual(["Heal a wound"]);
  });

  it("takes off both when both are wrong", async () => {
    const s = withButtons();
    await run(s, [
      { sheet: "Potion of Featherstep", button: "Heal HP", note: "" },
      { sheet: "Potion of Featherstep", button: "Heal a wound", note: "" },
    ]);
    expect(s.__actions).toEqual([]);
  });

  it("says so rather than guessing at a button that isn't there", async () => {
    const s = withButtons();
    const out = await run(s, [{ sheet: "Potion of Featherstep", button: "Throw", note: "" }]);
    expect(s.__actions).toHaveLength(2);
    expect(out.reply).toMatch(/no button called "Throw"/);
    expect(out.reply).toMatch(/Heal HP/);
  });

  it("takes one off a sheet already in play too, when the GM asks", async () => {
    const s = withButtons();
    s.notes.get("p1").folder = "Gear";
    await run(s, [{ sheet: "Potion of Featherstep", button: "Heal HP", note: "" }]);
    expect(s.__actions).toHaveLength(1);
  });
});
