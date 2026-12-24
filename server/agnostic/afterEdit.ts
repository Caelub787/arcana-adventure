/**
 * What has to happen after a sheet is made, and after a value is set on one.
 *
 * Making a sheet is not one write. A kind of weapon has to appear in the
 * Weapon Type box on every weapon in the campaign; a species has to appear
 * in the Species box; a skill has to reach the character templates. Setting
 * a value is not one write either: the Weapon Type box is what joins a
 * weapon to its kind, the Species box is what hands over that species' traits.
 *
 * All of that lived inline in ./ops, which was fine while ./ops was the only
 * way a sheet got made. It is not: the item smith builds from a template
 * directly, and so every sheet it made arrived with none of this done. The
 * weapons it made could not name their kind, because the kinds it had just
 * made were not in anybody's list of kinds yet — and the smith, reading the
 * box, quite reasonably told the GM the kinds must need approving first.
 * Nothing was broken; the second half of "make a sheet" simply never ran.
 *
 * So it lives here, once, and both callers run the same thing.
 */
import type { AgField, AgNote } from "@shared/agnostic/types";
import type { ChangeSet, ScopeStore } from "./store";
import { applyWeaponType, refreshWeaponTypeChoices, followKindHands } from "./weaponTypes";
import { syncSkill, syncSkillDefaults } from "./skills";
import { WEAPON_TYPE_FIELD, WEAPON_REACH_FIELD, WEAPON_HANDS_FIELD } from "@shared/agnostic/caSkills";

/**
 * Species and crafting are reached for when they are needed rather than at
 * the top of the file.
 *
 * Both pull in the document store and so a database. This module is on the
 * item smith's path, and the smith is deliberately testable without one —
 * importing them here would quietly undo that for every test of a
 * conversation. The same reason ./itemSmithChat reaches for the ops layer
 * the same way.
 */
const speciesLib = () => import("./species");
/** The Species box's key. Spelled out rather than imported: see above. */
const SPECIES_FIELD = "species";

/**
 * A sheet has just been made from a template.
 *
 * Only the kinds of sheet that other sheets pick from: making a sword
 * changes nothing for anybody else, while making a kind of sword changes
 * what every sword may be.
 */
export async function afterSheetMade(store: ScopeStore, note: AgNote, cs: ChangeSet): Promise<void> {
  if (note.isTemplate) return;
  if (note.type === "species") await (await speciesLib()).refreshSpeciesChoices(store, cs);
  if (note.type === "weapon_type") await refreshWeaponTypeChoices(store, cs);
  if (note.type === "skill") await syncSkillDefaults(store, cs);
}

/** A value has just been set. Some boxes are a choice that does something. */
export async function afterValueSet(store: ScopeStore, field: AgField, cs: ChangeSet): Promise<void> {
  // A recipe's setup: the scrolls that teach it follow, live. Reached for
  // here rather than at the top of the file: crafting pulls in the document
  // store and so a database, and this module is on the item smith's path,
  // which is tested without one.
  if (field.key === "craft") {
    const { syncScrolls } = await import("./crafting");
    await syncScrolls(store, field.noteId, cs);
  }
  // The Species box: its traits arrive, the old lot leave (see ./species).
  if (field.key === SPECIES_FIELD) await (await speciesLib()).applySpecies(store, field.noteId, cs);
  // The Weapon Type box: the weapon joins that kind's list (see ./weaponTypes).
  if (field.key === WEAPON_TYPE_FIELD) await applyWeaponType(store, field.noteId, cs);
  // A kind's Reach or Hands: its weapons are held the new way.
  if ((field.key === WEAPON_REACH_FIELD || field.key === WEAPON_HANDS_FIELD) && store.notes.get(field.noteId)?.type === "weapon_type") {
    await followKindHands(store, field.noteId, cs);
  }
  // A skill sheet is the definition of that skill: what it is for and which
  // attribute it hangs off reach every character that has it, and "on by
  // default" reaches the character templates (see ./skills).
  if (store.notes.get(field.noteId)?.type === "skill") {
    if (field.key === "summary" || field.key === "attribute" || field.key === "skill_key") await syncSkill(store, field.noteId, cs);
    if (field.key === "on_by_default" || field.key === "skill_key") await syncSkillDefaults(store, cs);
  }
}

/**
 * Which sheets to make first, when several are being made at once.
 *
 * A weapon can only name a kind that exists, so the kinds go first. Same for
 * a species and the traits it grants. Within a group the order asked for is
 * kept, because a GM listing three weapons expects three weapons in that
 * order.
 *
 * Stable and by one rule rather than a dependency graph: the sheets that
 * other sheets choose from are a short, known list, and nothing in it picks
 * from anything else.
 */
const CHOSEN_FROM = new Set(["weapon_type", "species", "trait", "skill"]);

export function kindsFirst<T>(sheets: T[], typeOf: (s: T) => string | undefined): T[] {
  const first: T[] = [], rest: T[] = [];
  for (const s of sheets) (CHOSEN_FROM.has(String(typeOf(s) ?? "")) ? first : rest).push(s);
  return [...first, ...rest];
}
