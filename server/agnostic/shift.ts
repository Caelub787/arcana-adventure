// Shapeshifting, server side: who is a form of whom, who may play them, and
// what crosses when somebody shifts. The rules themselves are shared with the
// screen (shared/agnostic/shapeshift.ts); this is the store's view of them.
import type { AgNote } from "@shared/agnostic/types";
import {
  shiftIndex, abilityGroup, abilitiesOf, sharedShapes, shareLead,
  SHIFT_KEY, SHIFT_GROUP_KEY, SHIFT_SHARE_KEY, SHIFT_SHARED_KEYS, type ShiftIndex, type ShiftWorld,
} from "@shared/agnostic/shapeshift";
import type { ChangeSet, ScopeStore } from "./store";
import { withCarriers } from "@shared/agnostic/acl";

/** The scope as the shapeshifting rules want to see it. */
export function shiftWorld(store: ScopeStore): ShiftWorld {
  return {
    ids: () => Array.from(store.notes.keys()),
    type: (id) => store.notes.get(id)?.type,
    isTemplate: (id) => !!store.notes.get(id)?.isTemplate,
    value: (id, key) => {
      const f = store.fieldsByNote.get(id)?.get(key);
      return f ? (f.eff ?? f.value) : undefined;
    },
    linked: (id, label) => store.linksOf(id).flatMap((l) => (
      l.fromNoteId === id && l.label === label ? [l.toNoteId]
      : l.toNoteId === id && l.reverseLabel === label ? [l.fromNoteId]
      : []
    )),
  };
}

// Rebuilt whenever anything in the scope changes, and then left alone: every
// permission check in a batch asks this, and walking the whole scope each time
// would be silly.
const cache = new WeakMap<ScopeStore, { at: number; index: ShiftIndex }>();
export function shiftIndexOf(store: ScopeStore): ShiftIndex {
  const had = cache.get(store);
  if (had && had.at === store.revision) return had.index;
  const index = shiftIndex(shiftWorld(store));
  cache.set(store, { at: store.revision, index });
  return index;
}

/** The other sheets this creature can be. */
export function formsOfNote(store: ScopeStore, noteId: string): string[] {
  const ix = shiftIndexOf(store);
  const g = ix.group.get(noteId);
  return g ? (ix.forms.get(g) ?? []).filter((id) => id !== noteId) : [];
}

/**
 * A sheet as the permission checks should see it: its own owners, plus whoever
 * plays any other form of the same creature. Shift into a bear and the bear is
 * yours to play; let the number lapse, or take the ability off, and it isn't.
 *
 * Never stored — the borrowed owners would silt up the sheet. It's a view, and
 * only the checks use it.
 */
export function asPlayable(store: ScopeStore, note: AgNote | undefined): AgNote | undefined {
  if (!note) return note;
  const ix = shiftIndexOf(store);
  const g = ix.group.get(note.id);
  if (!g) return note;
  const forms = ix.forms.get(g) ?? [];
  if (forms.length < 2) return note;
  const owners = new Set(note.ownerIds);
  for (const id of forms) for (const o of store.notes.get(id)?.ownerIds ?? []) owners.add(o);
  return owners.size === note.ownerIds.length ? note : { ...note, ownerIds: [...Array.from(owners)] };
}

/**
 * A sheet as the person playing it sees it, for deciding what they may do:
 * every form of a shapeshifted creature (asPlayable), and what a sheet
 * carries counts its carriers' owners as its own (withCarriers).
 */
export function asHolder(store: ScopeStore, note: AgNote | undefined): AgNote | undefined {
  const n = asPlayable(store, note);
  if (!n) return n;
  return withCarriers(n, (id) => store.linksOf(id)
    .filter((l) => l.fromNoteId === id)
    .map((l) => asPlayable(store, store.notes.get(l.toNoteId)))
    .filter((x): x is AgNote => !!x));
}

/** Give `to` the shared values `from` holds, where they differ. */
async function copyShared(store: ScopeStore, fromId: string, toId: string, cs: ChangeSet) {
  const from = store.fieldsByNote.get(fromId), to = store.fieldsByNote.get(toId);
  if (!from || !to) return;
  for (const key of SHIFT_SHARED_KEYS) {
    const a = from.get(key), b = to.get(key);
    if (a && b && a.type === "number" && b.type === "number" && a.value !== b.value) await store.putField({ ...b, value: a.value }, cs);
  }
}

/**
 * Shapes that share their values hold the same ones (see SHIFT_SHARE_KEY).
 * Run at the end of every change, before anything is worked out from it:
 *
 *  - a shape newly sharing (its box ticked on, its creature's number changed,
 *    or the ability put on it) takes the creature's shared values, from the
 *    shape being played if there is one;
 *  - a shared value set on one shape (damage taken, energy spent, the Energy
 *    Pool raised) is set on the others.
 *
 * `fields` is what this change set itself, before this ran.
 */
export async function shareAcrossShapes(store: ScopeStore, fields: Set<string>, cs: ChangeSet): Promise<void> {
  const values: string[] = [];
  const abilities = new Set<string>();
  for (const id of Array.from(fields)) {
    const f = store.fields.get(id);
    if (!f) continue;
    if (SHIFT_SHARED_KEYS.includes(f.key)) values.push(id);
    else if (f.key === SHIFT_SHARE_KEY || f.key === SHIFT_GROUP_KEY || f.key === SHIFT_KEY) abilities.add(f.noteId);
  }
  for (const id of Array.from(cs.links)) {
    const l = store.links.get(id);
    if (!l) continue;
    for (const end of [l.fromNoteId, l.toNoteId]) if (store.notes.get(end)?.type === "ability") abilities.add(end);
  }
  if (!values.length && !abilities.size) return;
  const ix = shiftIndexOf(store);
  if (!ix.shared.size) return;

  // Shapes joining the shared set: they take the creature's values.
  if (abilities.size) {
    const w = shiftWorld(store);
    const groups = new Set<number>();
    for (const a of Array.from(abilities)) { const g = abilityGroup(w, a); if (g) groups.add(g); }
    for (const g of Array.from(groups)) {
      const shapes = (ix.forms.get(g) ?? []).filter((id) => ix.shared.has(id));
      if (shapes.length < 2) continue;
      const joining = new Set(shapes.filter((id) => abilitiesOf(w, id).some((a) => abilities.has(a))));
      const lead = shareLead(shapes, (id) => (store.notes.get(id)?.ownerIds.length ?? 0) > 0, joining);
      if (lead) for (const id of shapes) if (id !== lead) await copyShared(store, lead, id, cs);
    }
  }

  // A shared value changed on one shape: the same on the rest.
  for (const id of values) {
    const f = store.fields.get(id);
    if (!f || f.type !== "number") continue;
    for (const other of sharedShapes(ix, f.noteId)) {
      const g = store.fieldsByNote.get(other)?.get(f.key);
      if (g && g.type === "number" && g.value !== f.value) await store.putField({ ...g, value: f.value }, cs);
    }
  }
}
