/**
 * One time tidying of a campaign's items, run by the CA kit's level 79 step.
 *
 * Arrows and bows: every arrow is Arrow ammunition with a 10% break chance,
 * and every bow fires Arrows, so a bow and its arrows always find each other.
 *
 * Duplicates: the smith, asked to give rations to Andrew and Candace, made two
 * separate Rations items, one each, rather than one item given to both. On
 * the sheets they look the same, but they are two different things, and every
 * change after that ("make the rations weigh less") only reaches one of them.
 * Where the items people carry were copied from two or more different items
 * with the same name and kind, the first one made is kept: each copy of the
 * others is swapped for a copy of it (same quantity, same equipped), and the
 * duplicate goes once nothing is a copy of it any more.
 */
import { randomUUID } from "crypto";
import type { AgField, AgLink, AgNote } from "@shared/agnostic/types";
import type { ChangeSet, ScopeStore } from "./store";
import { copySheet, syncCopyOwners } from "./copies";

/** The sheets that carry items. */
const HOLDERS = new Set(["character", "npc", "beast"]);

export const ARROW_NAME = /\barrows?\b/i;
/** A bow, longbow or shortbow. Not a crossbow: it fires bolts. */
export const BOW_NAME = /\bbows?\b|longbows?|shortbows?/i;
export const ARROW_BREAK_CHANCE = 10;

const loose = (s: string) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim();
const fieldOf = (store: ScopeStore, id: string, key: string): AgField | undefined => store.fieldsByNote.get(id)?.get(key);
const valueOf = (store: ScopeStore, id: string, key: string) => fieldOf(store, id, key)?.value;

/** Fires ammunition: one of its rolls needs ammunition of its Ammo category. */
function isRanged(store: ScopeStore, n: AgNote): boolean {
  return store.actionsOf(n.id).some((a) => a.options?.roll?.uses?.match === "ammo_type")
    || loose(String(valueOf(store, n.id, "item_type") ?? "")) === "ranged weapon";
}

/** Every arrow is Arrow ammunition that breaks 10% of the time; every bow fires Arrows. */
export async function fixArrowsAndBows(store: ScopeStore, cs: ChangeSet, breakHelp?: string): Promise<{ arrows: number; bows: number }> {
  let arrows = 0, bows = 0;
  for (const n of Array.from(store.notes.values())) {
    if (n.isTemplate || n.type !== "item") continue;
    const ammo = fieldOf(store, n.id, "ammo_type");
    if (!ammo) continue;
    if (isRanged(store, n)) {
      const kind = String(valueOf(store, n.id, "weapon_type") ?? "");
      if (!BOW_NAME.test(n.name) && !BOW_NAME.test(kind)) continue;
      if (ammo.value !== "Arrow") { await store.putField({ ...ammo, value: "Arrow" }, cs); bows++; }
      continue;
    }
    if (!ARROW_NAME.test(n.name)) continue;
    let changed = false;
    if (ammo.value !== "Arrow") { await store.putField({ ...ammo, value: "Arrow" }, cs); changed = true; }
    const chance = fieldOf(store, n.id, "break_chance");
    if (!chance) {
      const order = Math.max(0, ...Array.from(store.fieldsByNote.get(n.id)?.values() ?? []).map((f) => f.sortOrder)) + 1;
      await store.putField({
        id: randomUUID(), noteId: n.id, key: "break_chance", label: "Break chance", type: "number", value: ARROW_BREAK_CHANCE, formula: null,
        options: { min: 0, max: 100, ...(breakHelp ? { tooltip: breakHelp } : {}) }, acl: { view: "inherit", edit: "inherit" }, sortOrder: order, templateFieldId: null,
      } as AgField, cs);
      changed = true;
    } else if (Number(chance.value) !== ARROW_BREAK_CHANCE) {
      await store.putField({ ...chance, value: ARROW_BREAK_CHANCE }, cs);
      changed = true;
    }
    if (changed) arrows++;
  }
  return { arrows, bows };
}

/** The item a copy was made from, or the item itself. Never a template. */
function baseOf(store: ScopeStore, n: AgNote): AgNote {
  const b = n.copyOf ? store.notes.get(n.copyOf) : undefined;
  return b && !b.isTemplate ? b : n;
}

interface Carried { item: AgNote; holder: AgNote; link: AgLink }

/** Every item a character, NPC or beast is carrying, and the link that puts it there. */
function carriedItems(store: ScopeStore): Carried[] {
  const out: Carried[] = [];
  for (const holder of Array.from(store.notes.values())) {
    if (holder.isTemplate || !HOLDERS.has(holder.type)) continue;
    for (const link of store.linksOf(holder.id)) {
      const item = store.notes.get(link.fromNoteId === holder.id ? link.toNoteId : link.fromNoteId);
      if (item && !item.isTemplate && item.type === "item") out.push({ item, holder, link });
    }
  }
  return out;
}

/**
 * Where people carry copies of two or more different items with the same name and kind, keep the first one made.
 * Returns a line per swap, for the log.
 */
export async function mergeDuplicateItems(store: ScopeStore, cs: ChangeSet): Promise<string[]> {
  const said: string[] = [];
  const carried = carriedItems(store);
  const groups = new Map<string, Map<string, AgNote>>();
  for (const c of carried) {
    const root = baseOf(store, c.item);
    if (!loose(root.name)) continue;
    const key = `${loose(root.name)}|${loose(String(valueOf(store, root.id, "item_type") ?? ""))}`;
    (groups.get(key) ?? groups.set(key, new Map()).get(key)!).set(root.id, root);
  }

  for (const roots of Array.from(groups.values())) {
    if (roots.size < 2) continue;
    const [keep, ...dupes] = Array.from(roots.values())
      .sort((a, b) => (a.createdAt ?? 0) - (b.createdAt ?? 0) || a.id.localeCompare(b.id));
    for (const dupe of dupes) {
      for (const c of carried.filter((x) => store.notes.has(x.item.id) && baseOf(store, x.item).id === dupe.id)) {
        const qf = fieldOf(store, c.item.id, "qty");
        const qty = qf && typeof qf.value === "number" ? qf.value : 1;
        const equipped = valueOf(store, c.item.id, "equipped");
        // Already carrying the one being kept: the two stacks become one.
        const theirs = carried.find((x) => x.holder.id === c.holder.id && x.item.id !== c.item.id && store.notes.has(x.item.id) && baseOf(store, x.item).id === keep.id);
        const theirQty = theirs ? fieldOf(store, theirs.item.id, "qty") : undefined;
        if (theirs && theirQty) {
          await store.putField({ ...theirQty, value: (typeof theirQty.value === "number" ? theirQty.value : 1) + qty }, cs);
        } else if (!theirs) {
          const made = await copySheet(store, keep.id, cs, { folder: c.item.folder ?? keep.folder, ownerIds: [] });
          // A copy of the item being kept, whatever that item was itself made from.
          if (made.copyOf !== keep.id) await store.putNote({ ...made, copyOf: keep.id }, cs);
          const q = fieldOf(store, made.id, "qty");
          if (q) await store.putField({ ...q, value: qty }, cs);
          const eq = fieldOf(store, made.id, "equipped");
          if (eq && equipped !== undefined) await store.putField({ ...eq, value: equipped }, cs);
          const fromItem = c.link.fromNoteId === c.item.id;
          const link: AgLink = {
            id: randomUUID(), fromNoteId: fromItem ? made.id : c.holder.id, toNoteId: fromItem ? c.holder.id : made.id,
            label: c.link.label, reverseLabel: c.link.reverseLabel, acl: { ...c.link.acl }, createdAt: Date.now(),
          };
          await store.putLink(link, cs);
          await syncCopyOwners(store, made.id, cs);
          carried.push({ item: store.notes.get(made.id)!, holder: c.holder, link });
        }
        await store.removeNote(c.item.id, cs);
        said.push(`${c.holder.name}'s ${c.item.name} is now a copy of the first ${keep.name} made`);
      }
      // The duplicate itself, and any copies of it nobody is carrying.
      if (store.notes.has(dupe.id)) {
        for (const n of Array.from(store.notes.values())) if (!n.isTemplate && n.copyOf === dupe.id) await store.removeNote(n.id, cs);
        await store.removeNote(dupe.id, cs);
      }
    }
  }
  return said;
}
