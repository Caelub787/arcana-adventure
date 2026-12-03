// @vitest-environment jsdom
/**
 * The part that keeps an answer coming back to the chat it was asked in.
 *
 * All of this exists because a reply that only lands if you are looking at
 * the right thing is a reply that gets lost. So: the request outlives the
 * panel, the answer goes to the conversation that asked it, and two
 * conversations can be waiting at the same time.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as store from "./smithChatStore";
import { currentOf, busyCount } from "./smithChats";

const KEY = store.keyFor("u1", "camp1");

/** A fetch that answers when told to, so two can be in flight at once. */
function heldFetch() {
  const waiting: { body: any; done: (reply: any) => void }[] = [];
  const fake = vi.fn((_url: string, init: any) => {
    const body = JSON.parse(init.body);
    return new Promise((resolve) => {
      waiting.push({
        body,
        done: (reply) => resolve({ ok: true, json: async () => reply } as any),
      });
    });
  });
  (globalThis as any).fetch = fake;
  return waiting;
}

beforeEach(() => {
  localStorage.clear();
  store.forget(KEY);
});
afterEach(() => { delete (globalThis as any).fetch; });

describe("saying something", () => {
  it("shows what you said at once, and marks the chat as waiting", async () => {
    const held = heldFetch();
    const id = store.snapshot(KEY).currentId;
    void store.say(KEY, id, "camp1", "make a sword");
    await Promise.resolve();

    const chat = currentOf(store.snapshot(KEY));
    expect(chat.turns.map((t) => t.text)).toEqual(["make a sword"]);
    expect(chat.busy).toBe(true);
    expect(chat.title).toBe("make a sword");
    held[0].done({ reply: "one sword", drafted: [], source: "pc" });
  });

  it("puts the answer in the chat that asked, not the one on screen", async () => {
    // The whole point of the rewrite.
    const held = heldFetch();
    const first = store.snapshot(KEY).currentId;
    void store.say(KEY, first, "camp1", "make a sword");
    await Promise.resolve();

    store.startChat(KEY);
    const second = store.snapshot(KEY).currentId;
    expect(second).not.toBe(first);

    held[0].done({ reply: "one sword", drafted: [], source: "pc" });
    await new Promise((r) => setTimeout(r, 0));

    const now = store.snapshot(KEY);
    expect(now.list.find((c) => c.id === first)!.turns.map((t) => t.text)).toEqual(["make a sword", "one sword"]);
    expect(currentOf(now).id).toBe(second);
    expect(currentOf(now).turns).toEqual([]);
  });

  it("lets two chats wait at the same time", async () => {
    const held = heldFetch();
    const first = store.snapshot(KEY).currentId;
    void store.say(KEY, first, "camp1", "a sword");
    await Promise.resolve();
    store.startChat(KEY);
    const second = store.snapshot(KEY).currentId;
    void store.say(KEY, second, "camp1", "a shield");
    await Promise.resolve();

    expect(busyCount(store.snapshot(KEY))).toBe(2);
    held[1].done({ reply: "one shield", drafted: [] });
    await new Promise((r) => setTimeout(r, 0));
    // The second answered; the first is still thinking.
    expect(store.snapshot(KEY).list.find((c) => c.id === second)!.busy).toBe(false);
    expect(store.snapshot(KEY).list.find((c) => c.id === first)!.busy).toBe(true);
    held[0].done({ reply: "one sword", drafted: [] });
  });

  it("sends only that chat's own history", async () => {
    // One conversation must never be told what was said in another.
    const held = heldFetch();
    const first = store.snapshot(KEY).currentId;
    void store.say(KEY, first, "camp1", "a sword");
    await Promise.resolve();
    held[0].done({ reply: "done", drafted: [] });
    await new Promise((r) => setTimeout(r, 0));

    store.startChat(KEY);
    const second = store.snapshot(KEY).currentId;
    void store.say(KEY, second, "camp1", "a shield");
    await Promise.resolve();
    expect(held[1].body.history).toEqual([]);
    expect(held[1].body.message).toBe("a shield");
    held[1].done({ reply: "ok", drafted: [] });
  });

  it("builds up the history within one chat", async () => {
    const held = heldFetch();
    const id = store.snapshot(KEY).currentId;
    void store.say(KEY, id, "camp1", "a sword");
    await Promise.resolve();
    held[0].done({ reply: "which metal?", drafted: [] });
    await new Promise((r) => setTimeout(r, 0));
    void store.say(KEY, id, "camp1", "iron");
    await Promise.resolve();
    expect(held[1].body.history).toEqual([
      { role: "user", text: "a sword" },
      { role: "assistant", text: "which metal?" },
    ]);
    held[1].done({ reply: "ok", drafted: [] });
  });

  it("won't ask twice at once in one chat", async () => {
    const held = heldFetch();
    const id = store.snapshot(KEY).currentId;
    void store.say(KEY, id, "camp1", "a sword");
    await Promise.resolve();
    void store.say(KEY, id, "camp1", "and a shield");
    await Promise.resolve();
    expect(held.length).toBe(1);
    held[0].done({ reply: "ok", drafted: [] });
  });

  it("ignores an empty message", async () => {
    const held = heldFetch();
    const id = store.snapshot(KEY).currentId;
    await store.say(KEY, id, "camp1", "   ");
    expect(held.length).toBe(0);
    expect(currentOf(store.snapshot(KEY)).turns).toEqual([]);
  });

  it("says what went wrong in the chat, and stops waiting", async () => {
    (globalThis as any).fetch = vi.fn(async () => ({ ok: false, json: async () => ({ error: "Couldn't reach the smith" }) }));
    const id = store.snapshot(KEY).currentId;
    await store.say(KEY, id, "camp1", "a sword");
    const chat = currentOf(store.snapshot(KEY));
    expect(chat.busy).toBe(false);
    expect(chat.turns[1].text).toContain("Couldn't reach the smith");
  });

  it("survives the network simply dying", async () => {
    (globalThis as any).fetch = vi.fn(async () => { throw new Error("offline"); });
    const id = store.snapshot(KEY).currentId;
    await store.say(KEY, id, "camp1", "a sword");
    expect(currentOf(store.snapshot(KEY)).busy).toBe(false);
    expect(currentOf(store.snapshot(KEY)).turns[1].text).toContain("offline");
  });

  it("keeps where the answer came from, and what it cost", async () => {
    (globalThis as any).fetch = vi.fn(async () => ({
      ok: true, json: async () => ({ reply: "done", drafted: [{ id: "n1" }], source: "api", cost: 0.012, cutShort: true, fellBack: "your computer was off" }),
    }));
    const id = store.snapshot(KEY).currentId;
    await store.say(KEY, id, "camp1", "a sword");
    const t = currentOf(store.snapshot(KEY)).turns[1];
    expect(t.source).toBe("api");
    expect(t.cost).toBe(0.012);
    expect(t.cutShort).toBe(true);
    expect(t.fellBack).toBe("your computer was off");
    expect(t.drafted!.length).toBe(1);
  });
});

describe("remembering between visits", () => {
  it("comes back after the panel, and the page, have gone", async () => {
    (globalThis as any).fetch = vi.fn(async () => ({ ok: true, json: async () => ({ reply: "one sword", drafted: [] }) }));
    const id = store.snapshot(KEY).currentId;
    await store.say(KEY, id, "camp1", "make a sword");

    store.forget(KEY);   // as if the page had been reloaded
    const back = currentOf(store.snapshot(KEY));
    expect(back.title).toBe("make a sword");
    expect(back.turns.map((t) => t.text)).toEqual(["make a sword", "one sword"]);
    expect(back.busy).toBe(false);
  });

  it("never comes back still waiting, because nothing is in flight after a reload", async () => {
    const held = heldFetch();
    const id = store.snapshot(KEY).currentId;
    void store.say(KEY, id, "camp1", "a sword");
    await Promise.resolve();
    expect(currentOf(store.snapshot(KEY)).busy).toBe(true);

    store.forget(KEY);
    expect(currentOf(store.snapshot(KEY)).busy).toBe(false);
    held[0].done({ reply: "ok", drafted: [] });
  });

  it("keeps one person's chats apart from another's, and one campaign from another", async () => {
    (globalThis as any).fetch = vi.fn(async () => ({ ok: true, json: async () => ({ reply: "ok", drafted: [] }) }));
    await store.say(KEY, store.snapshot(KEY).currentId, "camp1", "mine");
    const other = store.keyFor("u2", "camp1");
    const elsewhere = store.keyFor("u1", "camp2");
    expect(currentOf(store.snapshot(other)).turns).toEqual([]);
    expect(currentOf(store.snapshot(elsewhere)).turns).toEqual([]);
    store.forget(other); store.forget(elsewhere);
  });

  it("carries on when the browser won't store anything", async () => {
    // Private mode, or storage turned off. The conversation should still work
    // for as long as the page is open.
    const was = Storage.prototype.setItem;
    Storage.prototype.setItem = () => { throw new Error("nope"); };
    try {
      (globalThis as any).fetch = vi.fn(async () => ({ ok: true, json: async () => ({ reply: "ok", drafted: [] }) }));
      await store.say(KEY, store.snapshot(KEY).currentId, "camp1", "a sword");
      expect(currentOf(store.snapshot(KEY)).turns.length).toBe(2);
    } finally { Storage.prototype.setItem = was; }
  });
});

describe("telling the panel something changed", () => {
  it("wakes every watcher on a change, and stops when they go", () => {
    let woken = 0;
    const off = store.subscribe(KEY, () => { woken++; });
    store.startChat(KEY);
    expect(woken).toBeGreaterThan(0);
    const after = woken;
    off();
    store.startChat(KEY);
    expect(woken).toBe(after);
  });

  it("hands back the same object until something actually changes", () => {
    // useSyncExternalStore compares these, and a new object every time is an
    // infinite render loop.
    expect(store.snapshot(KEY)).toBe(store.snapshot(KEY));
  });
});
