/**
 * Bringing sheets in from somewhere else.
 *
 * The promise that matters is the one that would be worst to break: a copy
 * is a copy. Two campaigns must know nothing of each other afterwards, so
 * nothing may point out of the one it landed in — not a template link, not an
 * owner, and above all not a connection to a sheet that stayed behind.
 */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "fs";

// snapshot.ts reaches the database through the stores it writes to. Gathering
// what a sheet holds is pure walking, so the rest is stubbed out of its way.
vi.mock("../agnostic/repo", () => ({}));
vi.mock("../db", () => ({ pool: {}, db: {} }));
import { relatedTo } from "../agnostic/snapshot";

/** A store with just the bits gathering looks at. */
function store(notes: string[], links: Array<[from: string, to: string]>) {
  const all = new Map(notes.map((id) => [id, { id }]));
  const rows = links.map(([fromNoteId, toNoteId], i) => ({ id: `l${i}`, fromNoteId, toNoteId, label: "x", reverseLabel: "y" }));
  return {
    notes: all,
    links: new Map(rows.map((l) => [l.id, l])),
    linksOf: (id: string) => rows.filter((l) => l.fromNoteId === id || l.toNoteId === id),
  } as any;
}

describe("what comes along with a sheet", () => {
  it("brings what the sheet holds", () => {
    // An ability without its aspects is a title; a species without its
    // traits is a name.
    const s = store(["ability", "aspect1", "aspect2"], [["aspect1", "ability"], ["aspect2", "ability"]]);
    expect(relatedTo(s, ["ability"]).sort()).toEqual(["ability", "aspect1", "aspect2"]);
  });

  it("goes down as far as it needs to", () => {
    // An ability holding an ability holding an aspect.
    const s = store(["a", "b", "c"], [["b", "a"], ["c", "b"]]);
    expect(relatedTo(s, ["a"]).sort()).toEqual(["a", "b", "c"]);
  });

  it("does NOT climb to what holds it", () => {
    // The direction that matters. Climbing from a sword would reach the
    // character carrying it, then that character's whole inventory, then
    // most of the campaign.
    const s = store(["sword", "ragnar", "boots"], [["sword", "ragnar"], ["boots", "ragnar"]]);
    expect(relatedTo(s, ["sword"])).toEqual(["sword"]);
  });

  it("brings everything when you ask for the thing at the top", () => {
    const s = store(["ragnar", "sword", "boots"], [["sword", "ragnar"], ["boots", "ragnar"]]);
    expect(relatedTo(s, ["ragnar"]).sort()).toEqual(["boots", "ragnar", "sword"]);
  });

  it("takes several roots at once without doubling anything", () => {
    const s = store(["a", "b", "shared"], [["shared", "a"], ["shared", "b"]]);
    const out = relatedTo(s, ["a", "b"]);
    expect(out.sort()).toEqual(["a", "b", "shared"]);
    expect(new Set(out).size).toBe(out.length);
  });

  it("survives a loop somebody made by hand", () => {
    const s = store(["a", "b"], [["a", "b"], ["b", "a"]]);
    expect(relatedTo(s, ["a"]).sort()).toEqual(["a", "b"]);
  });

  it("stops at the depth it was given", () => {
    const chain = ["n0", "n1", "n2", "n3", "n4", "n5"];
    const s = store(chain, chain.slice(1).map((id, i) => [id, chain[i]] as [string, string]));
    expect(relatedTo(s, ["n0"], 2).sort()).toEqual(["n0", "n1", "n2"]);
  });

  it("stops at the count it was given, so one sheet can't drag a campaign", () => {
    const many = Array.from({ length: 50 }, (_, i) => `c${i}`);
    const s = store(["root", ...many], many.map((id) => [id, "root"] as [string, string]));
    expect(relatedTo(s, ["root"], 4, 10).length).toBeLessThanOrEqual(10);
  });

  it("ignores a connection to something that isn't there any more", () => {
    const s = store(["a"], [["ghost", "a"]]);
    expect(relatedTo(s, ["a"])).toEqual(["a"]);
  });

  it("ignores a root that isn't there", () => {
    expect(relatedTo(store(["a"], []), ["a", "nope"])).toEqual(["a"]);
    expect(relatedTo(store(["a"], []), [])).toEqual([]);
  });
});

describe("how the import op is written", () => {
  const source = readFileSync(new URL("../agnostic/ops.ts", import.meta.url), "utf8");
  const op = source.slice(source.indexOf('case "note.importFrom"'), source.indexOf('case "kit.apply"'));

  it("checks the asker runs the place they are taking from", () => {
    // Against their own access on the server, never against anything the
    // browser said about where it was allowed to look.
    expect(op).toContain("resolveScopeAccess(viewer.userId, src)");
    expect(op).toMatch(/srcViewer\?\.isGM/);
    expect(op).toContain("requireGM(viewer)");
  });

  it("only takes ids that are really there", () => {
    expect(op).toContain("srcStore.notes.has(id)");
  });

  it("rebuilds connections only among what came along", () => {
    // The one thing that could leave a sheet pointing into another campaign.
    expect(op).toContain("relinkCopies");
  });

  it("refuses to import a campaign into itself", () => {
    expect(op).toMatch(/srcStore === store/);
  });
});

describe("the copies themselves", () => {
  const source = readFileSync(new URL("../agnostic/snapshot.ts", import.meta.url), "utf8");

  it("connects a copy only to another copy, never to what it came from", () => {
    const fn = source.slice(source.indexOf("export async function relinkCopies"));
    const body = fn.slice(0, fn.indexOf("\n}"));
    // Both ends looked up in the map of what was copied; no match, no link.
    expect(body).toContain("idMap.get(l.fromNoteId)");
    expect(body).toContain("idMap.get(l.toNoteId)");
    expect(body).toMatch(/if \(!from \|\| !to/);
  });

  it("gives every copy a new id rather than reusing one", () => {
    const fn = source.slice(source.indexOf("export async function copyNotes"));
    expect(fn.slice(0, 2000)).toContain("randomUUID()");
  });

  it("drops the owners unless asked to keep them", () => {
    const fn = source.slice(source.indexOf("export async function copyNotes"));
    expect(fn.slice(0, 3000)).toContain("opts.keepOwners ? [...s.note.ownerIds] : []");
  });
});
