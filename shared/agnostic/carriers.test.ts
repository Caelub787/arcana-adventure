/**
 * Whoever can change a sheet can change what it carries. Equipping a sword is
 * changing the sword, and it was refused to the very player who could change
 * the character holding it, because the sword is a copy whose owners the GM
 * picks and the player was only its user.
 */
import { describe, it, expect } from "vitest";
import { withCarriers, canEditField, canEditNoteHeader, canViewNote } from "./acl";
import type { AgField, AgNote, AgViewer } from "./types";

const note = (id: string, extra: Partial<AgNote> = {}): AgNote => ({
  id, scope: "campaign", scopeId: "c", type: "item", isTemplate: false, templateMeta: null, templateId: null, templateVersion: null,
  name: id, portrait: null, ownerIds: [], userIds: [], acl: { view: "owners", edit: "owners" }, bodyAcl: { view: "inherit", edit: "inherit" },
  tokenBars: null, folder: null, sortOrder: 0, docEpoch: 0, copyOf: null, ...extra,
} as AgNote);
const field = (noteId: string, key: string, extra: Partial<AgField> = {}): AgField => ({
  id: `${noteId}.${key}`, noteId, key, label: key, type: "boolean", value: false, formula: null, options: {},
  acl: { view: "inherit", edit: "inherit" }, sortOrder: 0, templateFieldId: null, ...extra,
} as AgField);

const player: AgViewer = { userId: "p1", isGM: false } as AgViewer;
const other: AgViewer = { userId: "p2", isGM: false } as AgViewer;
const lent: AgViewer = { userId: "p3", isGM: false } as AgViewer;

// Rowan (p1 can change it, lent to p3) carries a Backpack; in it a Pouch; in that a Gem; and a Sword on Rowan.
const rowan = note("rowan", { type: "character", ownerIds: ["p1"], userIds: ["p3"] });
const sword = note("sword", { copyOf: "sword0", userIds: ["p1", "p3"] });
const pack = note("pack", { copyOf: "pack0", userIds: ["p1", "p3"] });
const pouch = note("pouch", { copyOf: "pouch0", userIds: ["p1", "p3"] });
const gem = note("gem", { copyOf: "gem0", userIds: ["p1", "p3"] });
const original = note("bow", { copyOf: null });
const all = new Map([rowan, sword, pack, pouch, gem, original].map((n) => [n.id, n]));
const on: Record<string, string[]> = { sword: ["rowan"], pack: ["rowan"], pouch: ["pack"], gem: ["pouch"], bow: ["rowan"] };
const carriers = (id: string) => (on[id] ?? []).map((x) => all.get(x)!);
const held = (n: AgNote) => withCarriers(n, carriers);

describe("what a sheet carries", () => {
  it("can be equipped by whoever can change the sheet carrying it", () => {
    const equipped = field("sword", "equipped");
    expect(canEditField(equipped, sword, player)).toBe(false);
    expect(canEditField(equipped, held(sword), player)).toBe(true);
  });

  it("goes all the way down: a gem in a pouch in a backpack", () => {
    expect(held(gem).ownerIds).toEqual(["p1"]);
    expect(canEditField(field("gem", "qty", { type: "number", value: 1 }), held(gem), player)).toBe(true);
    expect(canEditNoteHeader(held(pouch), player)).toBe(true);
  });

  it("isn't changed by someone it's only lent to, or by anybody else", () => {
    expect(canEditField(field("sword", "equipped"), held(sword), lent)).toBe(false);
    expect(canViewNote(held(sword), lent)).toBe(true);
    expect(canEditField(field("sword", "equipped"), held(sword), other)).toBe(false);
  });

  it("keeps the owners the GM picked", () => {
    const picked = note("ring", { copyOf: "ring0", ownerIds: ["p2"] });
    on.ring = ["rowan"];
    all.set("ring", picked);
    expect(held(picked).ownerIds.sort()).toEqual(["p1", "p2"]);
  });

  it("counts an original item that went straight into the inventory too", () => {
    expect(canEditField(field("bow", "equipped"), held(original), player)).toBe(true);
  });

  it("stops being theirs once it's taken off", () => {
    const off = (id: string) => (id === "sword" ? [] : carriers(id));
    expect(canEditField(field("sword", "equipped"), withCarriers(sword, off), player)).toBe(false);
  });

  it("leaves templates, and other sheets that aren't anybody's copy, as they are", () => {
    const tpl = note("tpl", { copyOf: "x", isTemplate: true });
    expect(withCarriers(tpl, () => [rowan])).toBe(tpl);
    const shared = note("wild", { type: "ability" });
    expect(withCarriers(shared, () => [rowan])).toBe(shared);
  });

  it("doesn't loop on sheets carried in a circle", () => {
    const a = note("a", { copyOf: "a0" }), b = note("b", { copyOf: "b0", ownerIds: ["p1"] });
    const ring = (id: string) => (id === "a" ? [b] : id === "b" ? [a] : []);
    expect(withCarriers(a, ring).ownerIds).toEqual(["p1"]);
  });
});
