/**
 * Reading a roll for what it is, so a trait can help or hinder it.
 *
 * A trait saying "advantage with a melee weapon" has to recognise such a roll
 * when one happens. Nothing is tagged for it: a roll is read for what it
 * already says, so a weapon written long before any of this still answers,
 * and so does a skill a GM adds tomorrow. See shared/agnostic/rollTags for
 * the tags themselves and how a rule is matched against them.
 *
 * Where the signals come from:
 *
 *   a weapon's roll   the sheet the roll sits on has a Weapon Type
 *   a skill roll      what it adds is some skill's bonus, and a skill is a
 *                     value that says which attribute it hangs off
 *   a saving throw    what it adds is an attribute's saving throw
 *
 * The last two are read off the expression rather than the button's name,
 * because a name is whatever the GM typed and "Athletics (sneaky)" should
 * still be an Athletics roll.
 */
import type { AgAction, AgModifier, AgNote, AgRollMods } from "@shared/agnostic/types";
import { WEAPON_TYPE_FIELD, WEAPON_REACH_FIELD, WEAPON_HANDS_FIELD, NO_WEAPON_TYPE, WEAPON_HANDEDNESS_FIELD, reachAndHandsOf } from "@shared/agnostic/caSkills";
import { collectRefs, parseCached } from "@shared/agnostic/formula";
import { weaponTags, skillTags, saveTags, netMode, isRollRule } from "@shared/agnostic/rollTags";
import type { ScopeStore } from "./store";

const isPerson = (n?: AgNote) => !!n && (n.type === "character" || n.type === "npc" || n.type === "beast");

/** The character a roll belongs to: the sheet itself, or whoever holds it. */
function rollerOf(store: ScopeStore, note: AgNote): AgNote | null {
  if (isPerson(note)) return note;
  // A sword's owner, a trait's or an ability's holder, an aspect's ability's holder.
  for (const label of ["owner", "holder", "bearer"]) {
    for (const l of store.linksOf(note.id)) {
      if (l.fromNoteId !== note.id || l.label !== label) continue;
      const to = store.notes.get(l.toNoteId);
      if (isPerson(to)) return to!;
      // One more step: an aspect hangs off an ability, which hangs off someone.
      if (to) { const up = rollerOf(store, to); if (up) return up; }
    }
  }
  return null;
}

/**
 * The Weapon Type sheet a weapon names, read for the two facts a rule needs.
 *
 * Found by name, because the name is what the weapon's box holds. A weapon
 * naming a kind that no longer exists is simply a weapon of no particular
 * kind, which still answers to "any weapon".
 */
function weaponKind(store: ScopeStore, name: string): { id: string; reach?: string; hands?: string } | null {
  const want = String(name ?? "").trim().toLowerCase();
  if (!want || want === NO_WEAPON_TYPE) return null;
  const sheet = Array.from(store.notes.values())
    .find((n) => n.type === "weapon_type" && !n.isTemplate && n.name.trim().toLowerCase() === want);
  if (!sheet) return null;
  const f = store.fieldsByNote.get(sheet.id);
  return {
    id: sheet.id,
    reach: f?.get(WEAPON_REACH_FIELD) ? String(f.get(WEAPON_REACH_FIELD)!.value ?? "") : undefined,
    hands: f?.get(WEAPON_HANDS_FIELD) ? String(f.get(WEAPON_HANDS_FIELD)!.value ?? "") : undefined,
  };
}

/** Every value name an expression mentions, flattened to plain keys. */
function keysIn(expr: string): string[] {
  try {
    return collectRefs(parseCached(expr)).map((r) => r.path[r.path.length - 1]).filter(Boolean);
  } catch {
    return [];
  }
}

/** What a button's rolls are made of: every expression it could roll. */
function expressionsOf(action: AgAction): string[] {
  const out: string[] = [];
  for (const st of action.steps ?? []) {
    if (st.type === "roll" || st.type === "initiative") out.push(String((st as any).expr ?? ""));
  }
  const r = action.options?.roll;
  if (r) out.push([r.die, r.add, r.bonus].filter(Boolean).join(" + "));
  return out.filter(Boolean);
}

/**
 * What kind of roll this is.
 *
 * A roll can be several things at once — a thrown dagger's attack is a weapon
 * roll and may add a skill — so this is a list, and a rule fits if any of it
 * fits.
 */
export function tagsOfAction(store: ScopeStore, action: AgAction): string[] {
  const tags = new Set<string>();
  const note = store.notes.get(action.noteId);
  if (!note) return [];

  // A weapon: the sheet the roll is on names a kind of weapon, and that kind
  // is a sheet of its own saying how it reaches and how many hands it takes.
  const own = store.fieldsByNote.get(note.id);
  const wt = own?.get(WEAPON_TYPE_FIELD);
  if (wt) {
    // How it reaches and how many hands it takes are this weapon's own
    // Handedness, which can differ from the rest of its kind.
    const kind = weaponKind(store, String(wt.value ?? ""));
    const held = own?.get(WEAPON_HANDEDNESS_FIELD);
    const mine = held && String(held.value ?? "").trim() ? reachAndHandsOf(held.value) : null;
    const read = mine ? { id: kind?.id ?? "", ...mine } : kind;
    for (const t of weaponTags(read)) if (t !== "weapon:#") tags.add(t);
  }

  // A skill or a saving throw: what the roll adds says which. Read off the
  // roller, since that is whose values a roll adds.
  const roller = rollerOf(store, note);
  const theirs = roller ? store.fieldsByNote.get(roller.id) : undefined;
  const mine = own;
  const keys = new Set(expressionsOf(action).flatMap(keysIn));
  for (const key of Array.from(keys)) {
    const base = key.replace(/_bonus$/, "");
    // A skill says which attribute it hangs off; that is what makes it one.
    const skill = theirs?.get(base) ?? mine?.get(base);
    if (key.endsWith("_bonus") && typeof skill?.options?.skillOf === "string") {
      for (const t of skillTags(base)) tags.add(t);
      continue;
    }
    if (key.endsWith("_save")) {
      const attr = key.replace(/_save$/, "");
      if (theirs?.get(attr) ?? mine?.get(attr)) for (const t of saveTags(attr)) tags.add(t);
    }
  }
  return Array.from(tags);
}

/** Every rule reaching this character — from its traits, its items, anything connected. */
export function rulesOn(store: ScopeStore, characterId: string): AgModifier[] {
  const out: AgModifier[] = [];
  for (const m of Array.from(store.modifiers.values())) {
    if (!isRollRule(m.op)) continue;
    // A rule reaches whoever the sheet carrying it points at, the same way an
    // effect on a value does.
    const from = store.notes.get(m.noteId);
    if (!from) continue;
    const reaches = m.via && m.via !== "self"
      ? store.linksOf(from.id).some((l) => l.fromNoteId === from.id && l.label === m.via && l.toNoteId === characterId)
      : from.id === characterId;
    if (reaches) out.push(m);
  }
  return out;
}

/**
 * The roll's advantage, all in: what the person asked for, and what their
 * traits say about a roll of this kind.
 *
 * Conditions on a rule are honoured the same way they are on an effect, so
 * "while equipped" works on a cursed sword as well as it does on a trait.
 */
export function withRollRules(store: ScopeStore, action: AgAction, mods: AgRollMods): AgRollMods {
  const note = store.notes.get(action.noteId);
  const roller = note ? rollerOf(store, note) : null;
  if (!roller) return mods;

  const tags = tagsOfAction(store, action);
  if (!tags.length) return mods;

  const comp = store.computer();
  const active = rulesOn(store, roller.id).filter((m) => {
    if (!m.condition?.trim()) return true;
    try { return !!comp.evalIn(m.noteId, m.condition, {}).value; } catch { return false; }
  });

  const { mode, why } = netMode(
    active.map((m) => ({ op: m.op, selector: m.targetKey, label: m.label })),
    tags,
    mods.mode,
  );
  return { ...mods, mode, why };
}
