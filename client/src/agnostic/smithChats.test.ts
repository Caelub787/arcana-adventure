/**
 * Several conversations with the smith at once.
 *
 * The rules worth pinning are the ones that would lose somebody's work: an
 * answer landing in the conversation it was asked in rather than whichever is
 * on screen, trimming never throwing away one that is waiting, and closing
 * the last one leaving something to type into rather than nothing.
 */
import { describe, it, expect } from "vitest";
import {
  titleOf, emptyChat, trimmed, forSaving, fromSaved, withTurn, withChat,
  started, closed, currentOf, busyCount, ordered, MAX_CHATS, MAX_TURNS,
  type Chats,
} from "./smithChats";

const one = (): Chats => { const c = emptyChat(); return { list: [c], currentId: c.id }; };
const said = (text: string) => ({ role: "user" as const, text });
const answered = (text: string) => ({ role: "assistant" as const, text });

describe("naming a conversation", () => {
  it("is what you asked for, so the list reads as what you were doing", () => {
    expect(titleOf("A cursed iron sword with d6 damage")).toBe("A cursed iron sword with d6 damage");
  });

  it("is one line, however it was typed", () => {
    expect(titleOf("a sword\n\nand  a   shield")).toBe("a sword and a shield");
  });

  it("is cut to something that fits, with an ellipsis", () => {
    const long = titleOf("x".repeat(200));
    expect(long.length).toBeLessThanOrEqual(44);
    expect(long.endsWith("…")).toBe(true);
  });

  it("keeps its placeholder until something is said", () => {
    for (const nothing of ["", "   ", "\n", null as any, undefined as any]) expect(titleOf(nothing)).toBe("New chat");
  });

  it("is taken from the first thing said and then left alone", () => {
    let chats = one();
    const id = chats.currentId;
    chats = withTurn(chats, id, said("make a sword"));
    chats = withTurn(chats, id, answered("here you go"));
    chats = withTurn(chats, id, said("now a shield"));
    expect(currentOf(chats).title).toBe("make a sword");
  });
});

describe("an answer going where it was asked", () => {
  it("lands in its own conversation, not the one being looked at", () => {
    // The whole point. Ask in one, switch to another, and the answer still
    // belongs to the first.
    let chats = one();
    const first = chats.currentId;
    chats = withTurn(chats, first, said("make a sword"));
    chats = started(chats);
    const second = chats.currentId;
    expect(second).not.toBe(first);

    chats = withTurn(chats, first, answered("one sword"));
    expect(chats.list.find((c) => c.id === first)!.turns.length).toBe(2);
    expect(currentOf(chats).turns.length).toBe(0);
    expect(currentOf(chats).id).toBe(second);
  });

  it("leaves the other conversations untouched", () => {
    let chats = one();
    const first = chats.currentId;
    chats = withTurn(chats, first, said("the first one"));
    chats = started(chats);
    const second = chats.currentId;
    chats = withTurn(chats, second, said("hello"));
    chats = withChat(chats, first, (c) => ({ ...c, busy: true }));
    expect(chats.list.find((c) => c.id === second)!.busy).toBe(false);
    expect(busyCount(chats)).toBe(1);
  });
});

describe("starting one", () => {
  it("makes a new one and goes to it", () => {
    let chats = one();
    chats = withTurn(chats, chats.currentId, said("something"));
    const before = chats.currentId;
    chats = started(chats);
    expect(chats.list.length).toBe(2);
    expect(chats.currentId).not.toBe(before);
    expect(currentOf(chats).turns).toEqual([]);
  });

  it("goes to the blank one rather than making a second blank one", () => {
    // Pressing it twice should not leave two empty conversations sat next to
    // each other for somebody to tidy up.
    let chats = one();
    const blank = chats.currentId;
    chats = started(chats);
    chats = started(chats);
    expect(chats.list.length).toBe(1);
    expect(chats.currentId).toBe(blank);
  });

  it("makes a new one anyway when the blank one is waiting on an answer", () => {
    let chats = one();
    chats = withChat(chats, chats.currentId, (c) => ({ ...c, busy: true }));
    chats = started(chats);
    expect(chats.list.length).toBe(2);
  });
});

describe("closing one", () => {
  it("goes to the most recent of what is left", () => {
    let chats = one();
    const first = chats.currentId;
    chats = withTurn(chats, first, said("older"));
    chats = started(chats);
    chats = withTurn(chats, chats.currentId, said("newer"));
    const second = chats.currentId;
    chats = closed(chats, second);
    expect(chats.list.length).toBe(1);
    expect(chats.currentId).toBe(first);
  });

  it("leaves the others where they are when it wasn't the one on screen", () => {
    let chats = one();
    const first = chats.currentId;
    chats = withTurn(chats, first, said("the first one"));
    chats = started(chats);
    const second = chats.currentId;
    chats = closed(chats, first);
    expect(chats.currentId).toBe(second);
  });

  it("leaves something to type into rather than nothing", () => {
    // Closing the only conversation has to leave an empty one: nothing has
    // no box to type in.
    const chats = closed(one(), one().currentId);
    expect(chats.list.length).toBe(1);
    expect(chats.list[0].turns).toEqual([]);
    expect(chats.currentId).toBe(chats.list[0].id);
  });
});

describe("keeping it to a sensible size", () => {
  const many = (n: number): Chats => {
    const list = Array.from({ length: n }, (_, i) => ({ ...emptyChat(), at: i, turns: [said(`c${i}`)] }));
    return { list, currentId: list[list.length - 1].id };
  };

  it("keeps the newest and drops the oldest", () => {
    const out = trimmed(many(MAX_CHATS + 10));
    expect(out.list.length).toBe(MAX_CHATS);
    expect(ordered(out.list)[0].turns[0].text).toBe(`c${MAX_CHATS + 9}`);
  });

  it("never drops one that is waiting on an answer", () => {
    // That answer is already on its way. Dropping the conversation throws it
    // away for good.
    const chats = many(MAX_CHATS + 5);
    chats.list[0].busy = true;
    const out = trimmed(chats);
    expect(out.list.some((c) => c.busy)).toBe(true);
  });

  it("never drops the one being looked at", () => {
    const chats = many(MAX_CHATS + 5);
    chats.currentId = chats.list[0].id;
    expect(trimmed(chats).list.some((c) => c.id === chats.currentId)).toBe(true);
  });

  it("keeps the recent part of a long conversation", () => {
    let chats = one();
    for (let i = 0; i < MAX_TURNS + 20; i++) chats = withTurn(chats, chats.currentId, said(`t${i}`));
    const out = trimmed(chats);
    expect(currentOf(out).turns.length).toBe(MAX_TURNS);
    expect(currentOf(out).turns.at(-1)!.text).toBe(`t${MAX_TURNS + 19}`);
  });

  it("always leaves something selected", () => {
    const out = trimmed({ list: [], currentId: "gone" });
    expect(out.currentId).toBe("");
  });
});

describe("remembering them between visits", () => {
  it("comes back the way it went in", () => {
    let chats = one();
    chats = withTurn(chats, chats.currentId, said("make a sword"));
    chats = withTurn(chats, chats.currentId, { role: "assistant", text: "done", source: "pc", cost: 0, drafted: [], cutShort: true });
    const back = fromSaved(JSON.stringify(forSaving(chats)))!;
    expect(back.currentId).toBe(chats.currentId);
    expect(currentOf(back).title).toBe("make a sword");
    expect(currentOf(back).turns[1].source).toBe("pc");
    expect(currentOf(back).turns[1].cutShort).toBe(true);
  });

  it("never saves that something was waiting, because nothing is after a reload", () => {
    let chats = one();
    chats = withChat(chats, chats.currentId, (c) => ({ ...c, busy: true }));
    expect(forSaving(chats).list.every((c) => !c.busy)).toBe(true);
    expect(fromSaved(JSON.stringify(forSaving(chats)))!.list.every((c) => !c.busy)).toBe(true);
  });

  it("would rather start fresh than show nonsense", () => {
    for (const junk of [null, "", "not json", "[]", "{}", '{"list":"nope"}', '{"list":[]}']) {
      expect(fromSaved(junk as any)).toBe(null);
    }
  });

  it("throws away the parts of a saved conversation it can't read", () => {
    // A blob written by an older version of this file, or a browser somebody
    // has been poking at.
    const back = fromSaved(JSON.stringify({
      currentId: "a",
      list: [
        { id: "a", title: "ok", at: 1, turns: [said("hi"), { role: "ghost", text: "x" }, { role: "user" }, null] },
        { id: null, turns: [] },
        { nope: true },
      ],
    }))!;
    expect(back.list.length).toBe(1);
    expect(back.list[0].turns.length).toBe(1);
  });

  it("picks something to show when the saved choice is gone", () => {
    const back = fromSaved(JSON.stringify({ currentId: "missing", list: [{ id: "a", title: "x", at: 1, turns: [said("hi")] }] }))!;
    expect(back.currentId).toBe("a");
  });
});
