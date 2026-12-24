import { describe, it, expect } from "vitest";
import { AgComputer } from "./compute";
import type { AgField, AgNote } from "./types";

// The picks line counts how many skills sit at +2, +4 and -2. Skills added
// to a sheet later (Alchemy, Orb Hunting, one of the GM's own) count too.
const note: AgNote = {
  id: "c", scope: "campaign", scopeId: "x", type: "character", isTemplate: false, templateMeta: null, templateId: null, templateVersion: null,
  name: "Rowan", portrait: null, ownerIds: [], acl: { view: "everyone", edit: "gm" }, bodyAcl: { view: "inherit", edit: "inherit" },
  tokenBars: null, folder: null, sortOrder: 0, docEpoch: 0, createdAt: 0, updatedAt: 0,
};
let id = 0;
const f = (key: string, extra: Partial<AgField>): AgField => ({
  id: `f${++id}`, noteId: "c", key, label: key, type: "number", value: 0, formula: null, options: {},
  acl: { view: "inherit", edit: "inherit" }, sortOrder: 0, templateFieldId: null, ...extra,
});
const sheet = (fields: AgField[]) => {
  const comp = new AgComputer({ notes: new Map([["c", note]]), fieldsByNote: new Map([["c", new Map(fields.map((x) => [x.key, x]))]]), links: [], modifiers: [] });
  return (key: string) => comp.effOf(fields.find((x) => x.key === key)!).eff;
};

describe("skill picks count every skill on the sheet", () => {
  const fields = () => [
    f("intelligence", { value: 1 }),
    f("acrobatics", { value: 2, options: { skillOf: "finesse" } }),
    f("athletics", { value: -2, options: { skillOf: "might" } }),
    // Added later, the way skill.add makes one.
    f("alchemy", { value: 2, options: { skillOf: "intelligence" } }),
    f("orb_hunting", { value: 4, options: { skillOf: "anemos" } }),
    f("my_skill", { value: 2, options: { skillOf: "" } }),
    // A skill's bonus is a formula and isn't a pick.
    f("alchemy_bonus", { type: "formula", value: null, formula: "intelligence + alchemy", options: { skillOf: "intelligence" } }),
    f("skill_plus", { type: "formula", value: null, formula: "countof(all_skill_picks, 2)" }),
    f("skill_best", { type: "formula", value: null, formula: "countof(all_skill_picks, 4)" }),
    f("skill_worst", { type: "formula", value: null, formula: "countof(all_skill_picks, -2)" }),
  ];
  it("counts ready-made and added skills alike", () => {
    const eff = sheet(fields());
    expect(eff("skill_plus")).toBe(3);
    expect(eff("skill_best")).toBe(1);
    expect(eff("skill_worst")).toBe(1);
  });
  it("only counts a skill sitting exactly on a pick", () => {
    // An added skill starts at 1, which isn't one of the picks.
    const eff = sheet(fields().map((x) => (x.key === "alchemy" ? { ...x, value: 1 } : x)));
    expect(eff("skill_plus")).toBe(2);
  });
});
