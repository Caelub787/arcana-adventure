/**
 * Who gets handed the key.
 *
 * The key is the secret half of a language: whoever has it can read
 * every passage ever written in it. It must follow the fiction rather
 * than being a list the GM keeps by hand, or it is wrong within a week,
 * and it must change live, or "my character just learned Old Veridish"
 * means closing the page and opening it again.
 *
 * So it is worked out from the connections between characters and
 * languages, and written onto the language as its users. The server
 * already decides what to send each connection from that, so the reveal
 * is the existing live channel rather than a second mechanism.
 */
import { describe, it, expect, vi } from "vitest";
vi.mock("../db", () => ({ pool: { query: async () => ({ rows: [] }) } }));
import { syncLanguageReaders, afterLanguageLink, afterSpeakerOwnersChanged, SPEAKS_LABEL } from "../agnostic/languageReaders";

function world() {
  const notes = new Map<string, any>();
  const links = new Map<string, any>();
  const store: any = {
    notes, links,
    linksOf: (id: string) => Array.from(links.values()).filter((l) => l.fromNoteId === id || l.toNoteId === id),
    putNote: async (n: any) => { notes.set(n.id, n); },
    run: async (fn: any) => fn({}),
  };
  const note = (id: string, type: string, extra: any = {}) => {
    notes.set(id, { id, type, name: id, isTemplate: false, ownerIds: [], userIds: [], ...extra });
    return notes.get(id);
  };
  const speaks = (who: string, lang: string) => {
    const l = { id: `${who}:${lang}`, fromNoteId: who, toNoteId: lang, label: SPEAKS_LABEL };
    links.set(l.id, l);
    return l;
  };
  return { store, note, links, speaks };
}

describe("working out who can read a language", () => {
  it("is the players of the characters that know it", async () => {
    const w = world();
    w.note("veridish", "language");
    w.note("ragnar", "character", { ownerIds: ["player1"] });
    w.speaks("ragnar", "veridish");
    await syncLanguageReaders(w.store, "veridish", {} as any);
    expect(w.store.notes.get("veridish").userIds).toEqual(["player1"]);
  });

  it("gathers everybody, from every character that knows it", async () => {
    const w = world();
    w.note("veridish", "language");
    w.note("ragnar", "character", { ownerIds: ["player1"] });
    w.note("mira", "character", { ownerIds: ["player2"] });
    w.speaks("ragnar", "veridish");
    w.speaks("mira", "veridish");
    await syncLanguageReaders(w.store, "veridish", {} as any);
    expect(w.store.notes.get("veridish").userIds).toEqual(["player1", "player2"]);
  });

  it("counts somebody a character is shared with, not only its owner", async () => {
    const w = world();
    w.note("veridish", "language");
    w.note("ragnar", "character", { ownerIds: ["player1"], userIds: ["player2"] });
    w.speaks("ragnar", "veridish");
    await syncLanguageReaders(w.store, "veridish", {} as any);
    expect(w.store.notes.get("veridish").userIds).toEqual(["player1", "player2"]);
  });

  it("says nobody for a language nothing knows", async () => {
    const w = world();
    w.note("veridish", "language");
    await syncLanguageReaders(w.store, "veridish", {} as any);
    expect(w.store.notes.get("veridish").userIds).toEqual([]);
  });

  it("ignores a connection to something that cannot speak", async () => {
    // A sword connected to a language is a sword with a word on it.
    const w = world();
    w.note("veridish", "language");
    w.note("sword", "item", { ownerIds: ["player1"] });
    w.speaks("sword", "veridish");
    await syncLanguageReaders(w.store, "veridish", {} as any);
    expect(w.store.notes.get("veridish").userIds).toEqual([]);
  });

  it("writes nothing when nothing changed, so it does not churn the page", async () => {
    const w = world();
    w.note("veridish", "language", { userIds: ["player1"] });
    w.note("ragnar", "character", { ownerIds: ["player1"] });
    w.speaks("ragnar", "veridish");
    let wrote = 0;
    w.store.putNote = async () => { wrote++; };
    await syncLanguageReaders(w.store, "veridish", {} as any);
    expect(wrote).toBe(0);
  });
});

describe("when it is worked out again", () => {
  it("when a character is given the language", async () => {
    const w = world();
    w.note("veridish", "language");
    w.note("ragnar", "character", { ownerIds: ["player1"] });
    const l = w.speaks("ragnar", "veridish");
    await afterLanguageLink(w.store, l, {} as any);
    expect(w.store.notes.get("veridish").userIds).toEqual(["player1"]);
  });

  it("and when it is taken away again", async () => {
    const w = world();
    w.note("veridish", "language", { userIds: ["player1"] });
    w.note("ragnar", "character", { ownerIds: ["player1"] });
    const l = w.speaks("ragnar", "veridish");
    w.links.delete(l.id);
    await afterLanguageLink(w.store, l, {} as any);
    expect(w.store.notes.get("veridish").userIds).toEqual([]);
  });

  it("and when a character changes hands", async () => {
    // Otherwise the player who used to have Ragnar can still read
    // everything Ragnar could.
    const w = world();
    w.note("veridish", "language", { userIds: ["player1"] });
    const ragnar = w.note("ragnar", "character", { ownerIds: ["player2"] });
    w.speaks("ragnar", "veridish");
    await afterSpeakerOwnersChanged(w.store, ragnar, {} as any);
    expect(w.store.notes.get("veridish").userIds).toEqual(["player2"]);
  });

  it("but not for a connection that has nothing to do with a language", async () => {
    const w = world();
    w.note("ragnar", "character", { ownerIds: ["player1"] });
    w.note("sword", "item");
    let wrote = 0;
    w.store.putNote = async () => { wrote++; };
    await afterLanguageLink(w.store, { fromNoteId: "ragnar", toNoteId: "sword" }, {} as any);
    expect(wrote).toBe(0);
  });
});

describe("where it is hooked in", () => {
  const src = require("fs").readFileSync(
    require("path").join(process.cwd(), "server/agnostic/species.ts"), "utf8",
  );

  it("runs on every connection made or broken, not only on species ones", () => {
    const at = src.indexOf("await afterLanguageLink(store, link, cs)");
    expect(at).toBeGreaterThan(0);
    // Before the species check, which returns early for everything else.
    expect(at).toBeLessThan(src.indexOf('if (link.label !== OF_SPECIES_LABEL) return;'));
  });
});
