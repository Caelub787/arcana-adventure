/**
 * Kinds of weapon, as sheets.
 *
 * A weapon names its kind in a box — Longsword, Shortbow — and the kind is a
 * sheet of its own saying how it reaches and how many hands it takes. That is
 * what lets a trait favour one kind by name, or every melee kind, without
 * anybody listing which kinds are melee.
 *
 * Same shape as species (see ./species), and for the same reason: picking
 * what something is should be picking from a list, and the list has to be
 * kept true. A kind made, renamed or deleted changes what every weapon may
 * be, so each of those is answered here.
 *
 * Behind the box the server keeps a connection from the weapon to the kind,
 * which is what the kind's "Weapons of this kind" list runs on — and what
 * makes a rename cheap, since it says exactly which weapons to rewrite
 * rather than every item in the campaign being read.
 */
import { randomUUID } from "crypto";
import type { AgNote } from "@shared/agnostic/types";
import type { ChangeSet, ScopeStore } from "./store";
import { WEAPON_TYPE_FIELD, NO_WEAPON_TYPE, WEAPON_HANDEDNESS_FIELD, WEAPON_REACH_FIELD, WEAPON_HANDS_FIELD, handednessOf } from "@shared/agnostic/caSkills";
import { defaultWeaponDie, TEMPLATE_WEAPON_DIE } from "@shared/agnostic/weaponDice";
import { defaultScaleStep, scaleFollowsDie } from "@shared/agnostic/types";

/** What a weapon calls its kind, and what the kind calls its weapons. */
export const WEAPON_KIND_LABEL = "weapon_kind";
export const WEAPONS_OF_KIND_LABEL = "weapons_of_kind";

/** Every kind of weapon the campaign has, by name. */
export function allWeaponTypes(store: ScopeStore): AgNote[] {
  return Array.from(store.notes.values())
    .filter((n) => n.type === "weapon_type" && !n.isTemplate)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The kind of that name, if there is one. Names are what the box holds. */
export function weaponTypeByName(store: ScopeStore, name: string): AgNote | null {
  const want = String(name ?? "").trim().toLowerCase();
  if (!want || want === NO_WEAPON_TYPE.toLowerCase()) return null;
  return allWeaponTypes(store).find((n) => n.name.trim().toLowerCase() === want) ?? null;
}

/** Every weapon connected to this kind. */
export function weaponsOfKind(store: ScopeStore, kindId: string): AgNote[] {
  return store.linksOf(kindId)
    .filter((l) => l.toNoteId === kindId && l.label === WEAPON_KIND_LABEL)
    .map((l) => store.notes.get(l.fromNoteId))
    .filter((n): n is AgNote => !!n);
}

/** The kind a weapon is connected to — the plumbing behind the box. */
export function kindOf(store: ScopeStore, weaponId: string): AgNote | null {
  for (const l of store.linksOf(weaponId)) {
    if (l.fromNoteId === weaponId && l.label === WEAPON_KIND_LABEL) {
      const n = store.notes.get(l.toNoteId);
      if (n?.type === "weapon_type") return n;
    }
  }
  return null;
}

/**
 * Make a weapon's connection match the kind in its box.
 *
 * Nothing but the connection changes: a kind grants no traits and carries no
 * effects, so there is nothing to give or take away. The connection exists
 * so the kind can list its weapons and a rename knows where to reach.
 */
export async function applyWeaponType(store: ScopeStore, weaponId: string, cs: ChangeSet): Promise<void> {
  const weapon = store.notes.get(weaponId);
  if (!weapon || weapon.isTemplate) return;
  const box = store.fieldsByNote.get(weaponId)?.get(WEAPON_TYPE_FIELD);
  if (!box) return;

  const want = weaponTypeByName(store, String(box.value ?? ""));
  const had = kindOf(store, weaponId);
  if (had?.id === want?.id) return;
  await followKindDie(store, weapon, had, want, cs);

  for (const l of store.linksOf(weaponId)) {
    if (l.fromNoteId === weaponId && l.label === WEAPON_KIND_LABEL) await store.removeLink(l.id, cs);
  }
  if (want) {
    await store.putLink({
      id: randomUUID(), fromNoteId: weaponId, toNoteId: want.id,
      label: WEAPON_KIND_LABEL, reverseLabel: WEAPONS_OF_KIND_LABEL,
      acl: { view: "inherit", edit: "inherit" }, createdAt: Date.now(),
    }, cs);
    // Picking a kind says how the weapon is held.
    await holdLikeKind(store, weaponId, want, cs);
  }
}

/** What a kind of weapon says about how its weapons are held, in the Handedness box's words. */
export function kindHandedness(store: ScopeStore, kind: AgNote): string {
  const f = store.fieldsByNote.get(kind.id);
  return handednessOf(f?.get(WEAPON_REACH_FIELD)?.value, f?.get(WEAPON_HANDS_FIELD)?.value);
}

/** A weapon's Handedness says what its kind says. */
async function holdLikeKind(store: ScopeStore, weaponId: string, kind: AgNote, cs: ChangeSet): Promise<void> {
  const box = store.fieldsByNote.get(weaponId)?.get(WEAPON_HANDEDNESS_FIELD);
  const want = kindHandedness(store, kind);
  if (box && String(box.value ?? "") !== want) await store.putField({ ...box, value: want }, cs);
}

/**
 * A kind's Reach or Hands changed: every weapon of that kind is held the new
 * way. A GM fixing "Spear" to two-handed means every spear.
 */
export async function followKindHands(store: ScopeStore, kindId: string, cs: ChangeSet): Promise<void> {
  const kind = store.notes.get(kindId);
  if (!kind || kind.type !== "weapon_type" || kind.isTemplate) return;
  for (const w of weaponsOfKind(store, kindId)) await holdLikeKind(store, w.id, kind, cs);
}

/**
 * A weapon's Damage die follows its kind: a dagger d6, a greatsword d10.
 *
 * Only while it is still the die the old kind (or the template) gave it, so a
 * die somebody chose is never changed under them by picking a kind.
 */
async function followKindDie(store: ScopeStore, weapon: AgNote, had: AgNote | null, want: AgNote | null, cs: ChangeSet): Promise<void> {
  const damage = store.actionsOf(weapon.id).find((a) => a.options?.roll && /^damage$/i.test(a.name.trim()));
  const roll = damage?.options?.roll;
  if (!damage || !roll) return;
  const was = (had ? defaultWeaponDie(had.name) : null) ?? TEMPLATE_WEAPON_DIE;
  const now = defaultWeaponDie(want?.name, weapon.name) ?? TEMPLATE_WEAPON_DIE;
  if (roll.die.trim() !== String(was) || now === was) return;
  const scale = roll.scale && scaleFollowsDie(roll) ? { ...roll.scale, step: String(defaultScaleStep(now)) } : roll.scale;
  await store.putAction({ ...damage, options: { ...damage.options, roll: { ...roll, die: String(now), ...(scale ? { scale } : {}) } } }, cs);
}

/**
 * Put the campaign's kinds in every weapon's box as the choices.
 *
 * Reaches the templates too, so a weapon made after a kind exists starts
 * with the same list rather than an empty one.
 */
export async function refreshWeaponTypeChoices(store: ScopeStore, cs: ChangeSet): Promise<void> {
  const choices = [NO_WEAPON_TYPE, ...allWeaponTypes(store).map((n) => n.name)];
  const same = (a: string[] | undefined) => !!a && a.length === choices.length && a.every((x, i) => x === choices[i]);
  for (const note of Array.from(store.notes.values())) {
    const f = store.fieldsByNote.get(note.id)?.get(WEAPON_TYPE_FIELD);
    if (!f || f.type !== "select" || same(f.options?.choices)) continue;
    await store.putField({ ...f, options: { ...f.options, choices: [...choices] } }, cs);
  }
}

/**
 * A kind was renamed: every weapon of it says the new name.
 *
 * Without this their boxes would hold a name nothing answers to, and the kind
 * would stop being read when a roll was made — so a trait about Longswords
 * would quietly stop firing. The connection says which weapons to reach, so
 * this touches exactly those and no others.
 */
export async function renameWeaponTypeOn(store: ScopeStore, kindId: string, newName: string, cs: ChangeSet): Promise<void> {
  for (const w of weaponsOfKind(store, kindId)) {
    const f = store.fieldsByNote.get(w.id)?.get(WEAPON_TYPE_FIELD);
    if (f && String(f.value ?? "") !== newName) await store.putField({ ...f, value: newName }, cs);
  }
}

/**
 * A kind is being deleted: its weapons stop being it first.
 *
 * Done while the connection that says which weapons those are still exists.
 * Afterwards there would be nothing left to say, and every one of them would
 * hold a name answering to nothing.
 */
export async function clearWeaponTypeOn(store: ScopeStore, kindId: string, cs: ChangeSet): Promise<void> {
  for (const w of weaponsOfKind(store, kindId)) {
    const f = store.fieldsByNote.get(w.id)?.get(WEAPON_TYPE_FIELD);
    if (f) await store.putField({ ...f, value: NO_WEAPON_TYPE }, cs);
  }
}
