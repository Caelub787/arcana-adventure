/**
 * Skills as sheets.
 *
 * A skill sheet is the definition; the three values on each character are its
 * copies. What has to hold: changing the definition reaches every character
 * that has the skill, their own picks are never touched, and the roll button
 * is always named the thing the Skills table goes looking for — because a
 * mismatch there shows as a bonus with no Roll and no other symptom.
 */
import { describe, it, expect, beforeEach } from "vitest";
import {
  allSkills, skillDef, skillDefs, hasSkill, putSkillOn, removeSkillFrom,
  syncSkill, syncSkillDefaults, clearSkillFromTemplates,
} from "../agnostic/skills";
import { skillRollName } from "@shared/agnostic/caSkills";

let uid = 0;
function world() {
  const notes = new Map<string, any>();
  const fieldsByNote = new Map<string, Map<string, any>>();
  const actions = new Map<string, any>();
  const s: any = {
    notes, fieldsByNote, actions,
    actionsOf: (id: string) => Array.from(actions.values()).filter((a) => a.noteId === id),
    putField: async (f: any) => {
      if (!fieldsByNote.has(f.noteId)) fieldsByNote.set(f.noteId, new Map());
      fieldsByNote.get(f.noteId)!.set(f.key, f);
    },
    removeField: async (id: string) => {
      fieldsByNote.forEach((m) => { m.forEach((f, k) => { if (f.id === id) m.delete(k); }); });
    },
    putAction: async (a: any) => { actions.set(a.id, a); },
    removeAction: async (id: string) => { actions.delete(id); },
    putNote: async (n: any) => { notes.set(n.id, n); },
    run: async (fn: any) => fn({}),
  };
  const note = (id: string, type: string, extra: any = {}) => {
    notes.set(id, { id, type, name: id, isTemplate: false, ...extra });
    if (!fieldsByNote.has(id)) fieldsByNote.set(id, new Map());
    return notes.get(id);
  };
  const field = (noteId: string, key: string, value: any, options: any = {}, type = "text") =>
    fieldsByNote.get(noteId)!.set(key, { id: `${noteId}:${key}`, noteId, key, label: key, type, value, options, formula: null, sortOrder: 0 });
  /** A skill sheet, filled in. */
  const skill = (id: string, key: string, attribute: string, summary: string, onByDefault: boolean) => {
    note(id, "skill");
    field(id, "summary", summary);
    field(id, "attribute", attribute);
    field(id, "on_by_default", onByDefault, {}, "boolean");
    field(id, "skill_key", key);
    return id;
  };
  const person = (id: string, extra: any = {}) => note(id, "character", extra);
  /** What the Skills table would show for a skill on a sheet. */
  const row = (noteId: string, key: string) => {
    const f = fieldsByNote.get(noteId);
    const pick = f?.get(key), bonus = f?.get(`${key}_bonus`);
    if (!pick || !bonus) return null;
    const name = skillRollName(pick.label, bonus.label);
    const act = Array.from(actions.values()).find((a) => a.noteId === noteId && a.name.trim().toLowerCase() === name.trim().toLowerCase());
    return { name, pick: pick.value, parent: pick.options.skillOf, about: pick.options.about, formula: bonus.formula, rollable: !!act };
  };
  return { store: s, note, field, skill, person, row };
}

beforeEach(() => { uid = 0; });

describe("reading a skill sheet", () => {
  it("reads what it is, and leaves out the template", () => {
    const w = world();
    w.skill("Stealth", "stealth", "Finesse", "Moving unseen.", true);
    w.note("CA Skill", "skill", { isTemplate: true });
    expect(allSkills(w.store).map((n) => n.id)).toEqual(["Stealth"]);

    const d = skillDef(w.store, w.store.notes.get("Stealth"))!;
    expect(d).toMatchObject({ key: "stealth", name: "Stealth", parent: "finesse", about: "Moving unseen.", onByDefault: true });
  });

  it("reads a skill that stands alone as having no attribute", () => {
    const w = world();
    w.skill("Luck", "luck", "— on its own", "Fortune.", false);
    expect(skillDef(w.store, w.store.notes.get("Luck"))!.parent).toBe("");
  });

  it("ignores a sheet that has not been given a key yet", () => {
    // A blank made from the template and not filled in has nothing to sync.
    const w = world();
    w.skill("Unnamed", "", "Might", "", true);
    expect(skillDef(w.store, w.store.notes.get("Unnamed"))).toBe(null);
    expect(skillDefs(w.store)).toEqual([]);
  });
});

describe("putting a skill on a sheet", () => {
  it("makes the three things the table needs, agreeing with each other", () => {
    const w = world();
    w.skill("Stealth", "stealth", "Finesse", "Moving unseen.", true);
    const d = skillDef(w.store, w.store.notes.get("Stealth"))!;
    w.person("Dori");
    return putSkillOn(w.store, "Dori", d, {} as any).then(() => {
      const r = w.row("Dori", "stealth")!;
      expect(r.name).toBe("Stealth");
      expect(r.parent).toBe("finesse");
      expect(r.about).toBe("Moving unseen.");
      expect(r.formula).toBe("finesse + stealth");
      // The one that had no symptom when it was wrong.
      expect(r.rollable).toBe(true);
    });
  });

  it("gives a standalone skill a bonus that is just its own number", async () => {
    const w = world();
    w.skill("Luck", "luck", "— on its own", "Fortune.", true);
    w.person("Dori");
    await putSkillOn(w.store, "Dori", skillDef(w.store, w.store.notes.get("Luck"))!, {} as any);
    expect(w.row("Dori", "luck")!.formula).toBe("luck");
  });

  it("changes nothing when run again", async () => {
    const w = world();
    w.skill("Stealth", "stealth", "Finesse", "Moving unseen.", true);
    const d = skillDef(w.store, w.store.notes.get("Stealth"))!;
    w.person("Dori");
    await putSkillOn(w.store, "Dori", d, {} as any);
    const before = { actions: w.store.actions.size, row: w.row("Dori", "stealth") };
    for (let i = 0; i < 3; i++) await putSkillOn(w.store, "Dori", d, {} as any);
    expect(w.store.actions.size).toBe(before.actions);
    expect(w.row("Dori", "stealth")).toEqual(before.row);
  });
});

describe("changing the definition", () => {
  /** Two characters with the skill, one of whom has put points into it. */
  async function table() {
    const w = world();
    w.skill("Stealth", "stealth", "Finesse", "Moving unseen.", true);
    const d = skillDef(w.store, w.store.notes.get("Stealth"))!;
    w.person("Dori"); w.person("Nori");
    for (const who of ["Dori", "Nori"]) await putSkillOn(w.store, who, d, {} as any);
    w.store.fieldsByNote.get("Dori")!.get("stealth").value = 3;
    return w;
  }

  it("reaches every character that has it", async () => {
    const w = await table();
    w.store.fieldsByNote.get("Stealth")!.get("summary").value = "Going unnoticed.";
    await syncSkill(w.store, "Stealth", {} as any);
    for (const who of ["Dori", "Nori"]) expect(w.row(who, "stealth")!.about).toBe("Going unnoticed.");
  });

  it("never touches their own picks", async () => {
    // The whole reason the definition and the pick are separate things.
    const w = await table();
    w.store.notes.get("Stealth").name = "Sneaking";
    w.store.fieldsByNote.get("Stealth")!.get("attribute").value = "Might";
    await syncSkill(w.store, "Stealth", {} as any);
    expect(w.row("Dori", "stealth")!.pick).toBe(3);
    expect(w.row("Nori", "stealth")!.pick).toBe(0);
  });

  it("moves which attribute it hangs off, for everyone", async () => {
    const w = await table();
    w.store.fieldsByNote.get("Stealth")!.get("attribute").value = "Might";
    await syncSkill(w.store, "Stealth", {} as any);
    for (const who of ["Dori", "Nori"]) {
      expect(w.row(who, "stealth")!.formula).toBe("might + stealth");
      expect(w.row(who, "stealth")!.parent).toBe("might");
    }
  });

  it("renames the roll button too, so the table still finds it", async () => {
    // Rename the sheet and leave the button called the old thing, and every
    // character shows a bonus with no Roll beside it.
    const w = await table();
    w.store.notes.get("Stealth").name = "Sneaking";
    await syncSkill(w.store, "Stealth", {} as any);
    for (const who of ["Dori", "Nori"]) {
      const r = w.row(who, "stealth")!;
      expect(r.name).toBe("Sneaking");
      expect(r.rollable).toBe(true);
    }
  });

  it("leaves characters who never had it without it", async () => {
    const w = await table();
    w.person("Ori");
    await syncSkill(w.store, "Stealth", {} as any);
    expect(hasSkill(w.store, "Ori", "stealth")).toBe(false);
  });

  it("leaves other skills alone", async () => {
    const w = await table();
    w.skill("Athletics", "athletics", "Might", "Climbing.", true);
    await putSkillOn(w.store, "Dori", skillDef(w.store, w.store.notes.get("Athletics"))!, {} as any);
    w.store.fieldsByNote.get("Stealth")!.get("summary").value = "Changed.";
    await syncSkill(w.store, "Stealth", {} as any);
    expect(w.row("Dori", "athletics")!.about).toBe("Climbing.");
  });
});

describe("on by default", () => {
  it("puts the ones that are on onto the character templates", async () => {
    const w = world();
    w.skill("Stealth", "stealth", "Finesse", "Moving unseen.", true);
    w.skill("Blacksmithing", "blacksmithing", "Might", "At the forge.", false);
    w.person("CA Character", { isTemplate: true });

    await syncSkillDefaults(w.store, {} as any);
    expect(hasSkill(w.store, "CA Character", "stealth")).toBe(true);
    expect(hasSkill(w.store, "CA Character", "blacksmithing")).toBe(false);
    expect(w.row("CA Character", "stealth")!.rollable).toBe(true);
  });

  it("takes one off the template when it is switched off", async () => {
    const w = world();
    w.skill("Stealth", "stealth", "Finesse", "Moving unseen.", true);
    w.person("CA Character", { isTemplate: true });
    await syncSkillDefaults(w.store, {} as any);

    w.store.fieldsByNote.get("Stealth")!.get("on_by_default").value = false;
    await syncSkillDefaults(w.store, {} as any);
    expect(hasSkill(w.store, "CA Character", "stealth")).toBe(false);
    // And its button goes with it rather than being left pointing at nothing.
    expect(Array.from(w.store.actions.values()).some((a: any) => a.noteId === "CA Character")).toBe(false);
  });

  it("leaves characters who already exist exactly as they are", async () => {
    // "On by default" is about what a NEW character starts with. Reaching
    // into played characters because a switch moved would change somebody's
    // sheet without their asking.
    const w = world();
    w.skill("Stealth", "stealth", "Finesse", "Moving unseen.", true);
    w.person("CA Character", { isTemplate: true });
    w.person("Dori");
    await syncSkillDefaults(w.store, {} as any);
    expect(hasSkill(w.store, "Dori", "stealth")).toBe(false);

    const d = skillDef(w.store, w.store.notes.get("Stealth"))!;
    await putSkillOn(w.store, "Dori", d, {} as any);
    w.store.fieldsByNote.get("Stealth")!.get("on_by_default").value = false;
    await syncSkillDefaults(w.store, {} as any);
    expect(hasSkill(w.store, "Dori", "stealth")).toBe(true);
  });

  it("changes nothing when run again", async () => {
    const w = world();
    w.skill("Stealth", "stealth", "Finesse", "Moving unseen.", true);
    w.person("CA Character", { isTemplate: true });
    await syncSkillDefaults(w.store, {} as any);
    const before = w.row("CA Character", "stealth");
    for (let i = 0; i < 3; i++) await syncSkillDefaults(w.store, {} as any);
    expect(w.row("CA Character", "stealth")).toEqual(before);
  });
});

describe("taking a skill away", () => {
  it("takes its number, its bonus and its button off a sheet", async () => {
    const w = world();
    w.skill("Stealth", "stealth", "Finesse", "Moving unseen.", true);
    w.person("Dori");
    await putSkillOn(w.store, "Dori", skillDef(w.store, w.store.notes.get("Stealth"))!, {} as any);
    await removeSkillFrom(w.store, "Dori", "stealth", {} as any);
    expect(hasSkill(w.store, "Dori", "stealth")).toBe(false);
    expect(w.store.fieldsByNote.get("Dori")!.get("stealth_bonus")).toBeUndefined();
    expect(w.store.actions.size).toBe(0);
  });

  it("deleting the sheet stops new characters getting it, and leaves old ones alone", async () => {
    const w = world();
    w.skill("Stealth", "stealth", "Finesse", "Moving unseen.", true);
    w.person("CA Character", { isTemplate: true });
    w.person("Dori");
    await syncSkillDefaults(w.store, {} as any);
    await putSkillOn(w.store, "Dori", skillDef(w.store, w.store.notes.get("Stealth"))!, {} as any);

    await clearSkillFromTemplates(w.store, "Stealth", {} as any);
    expect(hasSkill(w.store, "CA Character", "stealth")).toBe(false);
    // Dori keeps it: it is their number, and a sheet being tidied away is no
    // reason to take it off them.
    expect(hasSkill(w.store, "Dori", "stealth")).toBe(true);
    expect(w.row("Dori", "stealth")!.rollable).toBe(true);
  });
});
