/**
 * Skills, as sheets.
 *
 * A skill used to be three values written onto every character and a list in
 * the code: nothing to open, nothing to change, and no way to add one that
 * the code had not been told about. As a sheet it is one thing in one place.
 * Rename it, say what it is for, move which attribute it hangs off, and every
 * character that has it follows.
 *
 * What stays the character's own is the pick — how good *they* are at it.
 * Nothing here ever touches that, which is the whole reason the two are
 * separate things.
 *
 * On a character a skill is still three values, because that is what the
 * Skills table reads and what a roll adds:
 *
 *   <key>          the pick, theirs, a plain number
 *   <key>_bonus    a formula: the attribute plus the pick
 *   an action      named after the skill, rolling d20 + the bonus
 *
 * The sheet is the definition; those three are its copies on each character.
 * The key is what ties them together, and it never changes — renaming the
 * sheet changes what everyone reads, while the key keeps every character's
 * number attached to the right skill.
 */
import { randomUUID } from "crypto";
import type { AgAction, AgField, AgNote } from "@shared/agnostic/types";
import type { ChangeSet, ScopeStore } from "./store";
import { skillRollName, CA_ATTRS, SKILL_ATTR_NONE } from "@shared/agnostic/caSkills";

const isPerson = (n?: AgNote) => !!n && (n.type === "character" || n.type === "npc" || n.type === "beast");

/** Every skill sheet in the campaign, by name. */
export function allSkills(store: ScopeStore): AgNote[] {
  return Array.from(store.notes.values())
    .filter((n) => n.type === "skill" && !n.isTemplate)
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface SkillDef {
  id: string;
  /** What it is called on a character; never changes once set. */
  key: string;
  name: string;
  /** The attribute's key, or "" for a skill that stands alone. */
  parent: string;
  about: string;
  onByDefault: boolean;
}

/** A skill sheet read as the definition it is. */
export function skillDef(store: ScopeStore, note: AgNote): SkillDef | null {
  const f = store.fieldsByNote.get(note.id);
  const val = (k: string) => String(f?.get(k)?.value ?? "").trim();
  const key = val("skill_key");
  if (!key) return null;                       // not set up yet; nothing to sync
  const attrName = val("attribute");
  const attr = CA_ATTRS.find((a) => a.name === attrName);
  return {
    id: note.id, key, name: note.name.trim(),
    parent: attrName && attrName !== SKILL_ATTR_NONE && attr ? attr.key : "",
    about: val("summary"),
    onByDefault: f?.get("on_by_default")?.value === true,
  };
}

/** Every skill the campaign has, as definitions, skipping any not filled in. */
export function skillDefs(store: ScopeStore): SkillDef[] {
  return allSkills(store).map((n) => skillDef(store, n)).filter((d): d is SkillDef => !!d);
}

/** Has this sheet got that skill? */
export const hasSkill = (store: ScopeStore, noteId: string, key: string) =>
  !!store.fieldsByNote.get(noteId)?.get(key);

/**
 * Put a skill on a sheet: the pick, the bonus, and the button that rolls it.
 *
 * The three are made together because the table needs all three to agree —
 * and the button is named by the shared rule, so the table finds the button
 * this makes rather than looking for a name nothing wrote.
 */
export async function putSkillOn(store: ScopeStore, noteId: string, d: SkillDef, cs: ChangeSet): Promise<void> {
  const fields = store.fieldsByNote.get(noteId);
  const order = Math.max(0, ...Array.from(fields?.values() ?? []).map((f) => f.sortOrder)) + 1;
  const base = { noteId, acl: { view: "inherit" as const, edit: "inherit" as const }, templateFieldId: null };
  const pick = fields?.get(d.key);
  const opts = { skillOf: d.parent, ...(d.about ? { about: d.about, tooltip: d.about } : {}) };

  if (pick) {
    await store.putField({ ...pick, label: `${d.name} pick`, options: { ...pick.options, ...opts } }, cs);
  } else {
    await store.putField({
      ...base, id: randomUUID(), key: d.key, label: `${d.name} pick`, type: "number",
      value: 0, formula: null, sortOrder: order, options: opts,
    }, cs);
  }

  const bonusK = `${d.key}_bonus`, had = fields?.get(bonusK);
  const formula = d.parent ? `${d.parent} + ${d.key}` : d.key;
  const bonusOpts = { skillOf: d.parent, ...(d.about ? { about: d.about } : {}), ...(d.parent ? { reads: [d.parent] } : {}), opens: [d.key] };
  if (had) await store.putField({ ...had, label: d.name, type: "formula", value: null, formula, options: { ...had.options, ...bonusOpts } }, cs);
  else await store.putField({ ...base, id: randomUUID(), key: bonusK, label: d.name, type: "formula", value: null, formula, sortOrder: order + 1, options: bonusOpts }, cs);

  // The button, under the name the table goes looking for.
  const want = skillRollName(`${d.name} pick`, d.name);
  const mine = store.actionsOf(noteId).filter((a) => (a.steps ?? []).some((st) => st.type === "roll" && String((st as any).expr ?? "").includes(bonusK)));
  if (mine.length) {
    for (const a of mine) {
      if (a.name === want) continue;
      await store.putAction({ ...a, name: want, steps: [{ type: "roll", name: "r", expr: `roll(1, 20) + ${bonusK}`, label: want }] }, cs);
    }
  } else if (!store.actionsOf(noteId).some((a) => a.name.trim().toLowerCase() === want.trim().toLowerCase())) {
    await store.putAction({
      id: randomUUID(), noteId, name: want, color: "#78350f", acl: { view: "inherit", edit: "owners" },
      steps: [{ type: "roll", name: "r", expr: `roll(1, 20) + ${bonusK}`, label: want }],
    }, cs);
  }
}

/** Take a skill off a sheet: its pick, its bonus and its button. */
export async function removeSkillFrom(store: ScopeStore, noteId: string, key: string, cs: ChangeSet): Promise<void> {
  const fields = store.fieldsByNote.get(noteId);
  const bonusK = `${key}_bonus`;
  const name = skillRollName(fields?.get(key)?.label ?? "", fields?.get(bonusK)?.label);
  for (const k of [key, bonusK]) { const f = fields?.get(k); if (f) await store.removeField(f.id, cs); }
  for (const a of store.actionsOf(noteId)) {
    const rollsIt = (a.steps ?? []).some((st) => st.type === "roll" && String((st as any).expr ?? "").includes(bonusK));
    if (rollsIt || (name && a.name.trim().toLowerCase() === name.trim().toLowerCase())) await store.removeAction(a.id, cs);
  }
}

/**
 * One skill sheet changed: every sheet that has it says the same.
 *
 * Only the parts that belong to the definition — its name, what it is for,
 * which attribute it hangs off. The pick is left exactly as it was found.
 */
export async function syncSkill(store: ScopeStore, skillId: string, cs: ChangeSet): Promise<void> {
  const note = store.notes.get(skillId);
  if (!note || note.type !== "skill" || note.isTemplate) return;
  const d = skillDef(store, note);
  if (!d) return;
  for (const n of Array.from(store.notes.values())) {
    if (!isPerson(n)) continue;
    if (!hasSkill(store, n.id, d.key)) continue;
    await putSkillOn(store, n.id, d, cs);
  }
}

/**
 * The character templates carry whichever skills are on by default.
 *
 * Templates, not characters: "on by default" is about what a NEW character
 * starts with, and reaching into played characters to add or take away a
 * skill because a setting moved would be somebody's work changed without
 * their asking.
 */
export async function syncSkillDefaults(store: ScopeStore, cs: ChangeSet): Promise<void> {
  const defs = skillDefs(store);
  const templates = Array.from(store.notes.values()).filter((n) => n.isTemplate && isPerson(n));
  for (const t of templates) {
    for (const d of defs) {
      const has = hasSkill(store, t.id, d.key);
      if (d.onByDefault && !has) await putSkillOn(store, t.id, d, cs);
      else if (!d.onByDefault && has) await removeSkillFrom(store, t.id, d.key, cs);
      else if (d.onByDefault && has) await putSkillOn(store, t.id, d, cs);   // keep its wording current
    }
  }
}

/** A skill sheet is going: it stops being offered, and leaves the templates. */
export async function clearSkillFromTemplates(store: ScopeStore, skillId: string, cs: ChangeSet): Promise<void> {
  const note = store.notes.get(skillId);
  const d = note ? skillDef(store, note) : null;
  if (!d) return;
  for (const t of Array.from(store.notes.values())) {
    if (!t.isTemplate || !isPerson(t)) continue;
    if (hasSkill(store, t.id, d.key)) await removeSkillFrom(store, t.id, d.key, cs);
  }
}

/** A skill's pick: the number that's the character's own (its bonus is a formula). */
export const isSkillPick = (f: Pick<AgField, "type" | "options">) => f.type !== "formula" && typeof f.options?.skillOf === "string";

/**
 * Put back the skills a sheet has lost, from an earlier state of it (a saved
 * version) or from its template: each pick with the number it had, its
 * bonus, and the button that rolls it. Only what's missing is added, so a
 * skill still on the sheet is left exactly as it is. Returns how many came
 * back.
 */
export async function bringBackSkills(
  store: ScopeStore, noteId: string,
  from: { fields: Array<Omit<AgField, "eff" | "err">>; actions: AgAction[] },
  cs: ChangeSet, opts: { fromTemplate?: boolean } = {},
): Promise<number> {
  const byKey = new Map(from.fields.map((f) => [f.key, f]));
  const has = (key: string) => !!store.fieldsByNote.get(noteId)?.get(key);
  // A saved version's ids are this sheet's own and free again; a template's belong to the template.
  const idFor = (id: string) => (!opts.fromTemplate && !store.fields.has(id) ? id : randomUUID());
  const actionIdFor = (id: string) => (!opts.fromTemplate && !store.actions.has(id) ? id : randomUUID());
  let back = 0;
  for (const pick of from.fields.filter(isSkillPick)) {
    if (has(pick.key)) continue;
    const bonusK = `${pick.key}_bonus`;
    const bonus = byKey.get(bonusK);
    for (const f of [pick, bonus]) {
      if (!f || has(f.key)) continue;
      await store.putField({ ...f, id: idFor(f.id), noteId, templateFieldId: opts.fromTemplate ? f.id : f.templateFieldId ?? null }, cs);
    }
    back++;
    const name = skillRollName(pick.label, bonus?.label);
    const rolls = (a: AgAction) => (a.steps ?? []).some((st) => st.type === "roll" && String((st as any).expr ?? "").includes(bonusK));
    const same = (a: AgAction) => rolls(a) || a.name.trim().toLowerCase() === name.trim().toLowerCase();
    if (store.actionsOf(noteId).some(same)) continue;
    const was = from.actions.find(same);
    await store.putAction(was ? { ...was, id: actionIdFor(was.id), noteId } : {
      id: randomUUID(), noteId, name, color: "#78350f", acl: { view: "inherit", edit: "owners" },
      steps: [{ type: "roll", name: "r", expr: `roll(1, 20) + ${bonusK}`, label: name }],
    } as AgAction, cs);
  }
  return back;
}
