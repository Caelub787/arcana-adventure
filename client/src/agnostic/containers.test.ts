import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { isContainer, carrierOf, moveTargets } from "./links";

// A small campaign: Rowan carries a Backpack with a Pouch in it and a Rope;
// the Pouch holds a Gem. Andrew carries nothing. A Wolf (a beast) carries
// nothing either, so it is nowhere to move things to.
function world(owned: Record<string, string[]> = {}) {
  const notes = new Map<string, any>();
  const note = (id: string, name: string, type: string) => notes.set(id, { id, name, type, isTemplate: false, ownerIds: owned[id] ?? [], userIds: [] });
  note("rowan", "Rowan", "character"); note("andrew", "Andrew", "character"); note("wolf", "Wolf", "beast");
  note("bag", "Backpack", "item"); note("pouch", "Pouch", "item"); note("rope", "Rope", "item"); note("gem", "Gem", "item"); note("ring", "Storage Ring", "item");
  const links = new Map<string, any>();
  const link = (from: string, to: string, label: string, reverseLabel: string) => links.set(`${from}>${to}`, { id: `${from}>${to}`, fromNoteId: from, toNoteId: to, label, reverseLabel });
  link("bag", "rowan", "owner", "items"); link("pouch", "bag", "container", "contents"); link("rope", "bag", "container", "contents"); link("gem", "pouch", "container", "contents");
  link("ring", "andrew", "owner", "items");
  const fields = new Map<string, any>();
  // The ring holds nothing yet: it is still a container, by its kind.
  fields.set("ring-kind", { id: "ring-kind", noteId: "ring", key: "container_kind", label: "Kind", value: "Storage Ring", sortOrder: 0, options: {} });
  return { notes, links, fields } as any;
}

describe("containers in an inventory", () => {
  it("knows a container by what it holds, or by its kind when it's empty", () => {
    const s = world();
    expect(isContainer(s, "bag")).toBe(true);
    expect(isContainer(s, "pouch")).toBe(true);
    expect(isContainer(s, "ring")).toBe(true);
    expect(isContainer(s, "rope")).toBe(false);
  });

  it("finds who has something, however deep in bags it is", () => {
    const s = world();
    expect(carrierOf(s, "gem")).toBe("rowan");
    expect(carrierOf(s, "pouch")).toBe("rowan");
    expect(carrierOf(s, "rowan")).toBe("rowan");
    expect(carrierOf(s, "ring")).toBe("andrew");
  });

  it("offers every character and every container they carry, bags in bags too", () => {
    const s = world();
    const to = moveTargets(s, "rope", "bag", () => true);
    expect(to.map((t) => `${t.group}: ${t.name}`)).toEqual([
      "Rowan: Rowan", "Rowan: Pouch", "Andrew: Andrew", "Andrew: Storage Ring",
    ]);
    expect(to.find((t) => t.id === "pouch")?.sub).toBe("In Rowan's Backpack");
    expect(to.find((t) => t.id === "ring")?.sub).toBe("Carried by Andrew");
  });

  it("never offers where it is now, the thing itself, or anything inside it", () => {
    const s = world();
    const ids = moveTargets(s, "bag", "rowan", () => true).map((t) => t.id);
    expect(ids).not.toContain("rowan");
    expect(ids).not.toContain("bag");
    expect(ids).not.toContain("pouch");
    expect(ids).toEqual(["andrew", "ring"]);
  });

  it("a player only sees their own", () => {
    const s = world({ rowan: ["p1"] });
    s.notes.get("bag").userIds = ["p1"]; s.notes.get("pouch").userIds = ["p1"];
    const mine = (n: any) => n.ownerIds.includes("p1") || (n.userIds ?? []).includes("p1");
    expect(moveTargets(s, "gem", "pouch", mine).map((t) => t.name)).toEqual(["Rowan", "Backpack"]);
  });

  it("opens containers in place and gives each item a Move button", () => {
    const src = readFileSync(resolve(__dirname, "links.tsx"), "utf8");
    expect(src).toMatch(/data-ag-drop-host=\{id\}/);
    expect(src).toMatch(/ag-links-open-\$\{n\.name\}/);
    expect(src).toMatch(/ag-links-move-\$\{state\.notes\.get\(id\)\?\.name\}/);
    const sheet = readFileSync(resolve(__dirname, "AgSheet.tsx"), "utf8");
    expect(sheet).toMatch(/closest\?\.\("\[data-ag-drop-host\]"\)/);
  });
});
