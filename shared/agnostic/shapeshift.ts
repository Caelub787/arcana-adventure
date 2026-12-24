/**
 * Shapeshifting: one creature, several sheets.
 *
 * A druid who becomes a bear is not one sheet with a bear mode — the bear has
 * its own health, its own values, its own rolls. So each form is an ordinary
 * sheet, and what ties them together is an ability: tick **Shapeshifting** on
 * it, give it a number, and every character or beast holding an ability with
 * that same number is another form of the same creature.
 *
 * Nothing is connected by hand. Give the bear a copy of the ability with the
 * same number and it joins; change the number, or take the ability off, and it
 * leaves. Whoever plays one form plays all of them, and shifting carries the
 * state of the creature — not the numbers, the *share* of them: at 1 of 10
 * health you come out of the shift at 10 of 100, still as badly hurt as you
 * were.
 */

/** Tick this on an ability and it shapeshifts. */
export const SHIFT_KEY = "shapeshift";
/** Which creature: every form with the same number is the same one. 0 = not set. */
export const SHIFT_GROUP_KEY = "shift_group";
/**
 * Tick this on a shape's shapeshifting ability and the shape shares its rank
 * and resources with the creature's other shared shapes: three beasts on one
 * Energy Pool, one health, one energy and one focus between them. Off (the
 * default) the shape keeps its own, and a shift carries the share of each
 * pool across as usual.
 */
export const SHIFT_SHARE_KEY = "shift_shared";
export const SHIFT_SHARE_LABEL = "Shares values";
export const SHIFT_SHARE_HELP = "Off (the default): this shape keeps its own rank, health, energy and focus, and a shift carries the share of each pool across (1 of 10 health arrives as 10 of 100). On: this shape shares its Energy Pool (so its rank), health, energy, focus and their temporary amounts with every other shape of the creature that has this on. A change on one is a change on all of them, and shifting between two of them keeps the exact numbers.";
/** What shared shapes hold alike: the Energy Pool (rank comes from it), each pool and its temporary amount. */
export const SHIFT_SHARED_KEYS = ["energy_pool", "hp", "temp_hp", "energy", "temp_energy", "focus"];
/** The kinds of sheet a creature can wear. */
export const SHIFT_FORM_TYPES = ["character", "npc", "beast"];
/** How deep a chain of abilities-inside-abilities is followed. */
const DEPTH = 4;

/** One bar over a token, as the settings keep it (see AgTokenBar). */
interface TokenBarLike { id: string; value: string; max?: string; color?: string }

/**
 * The bars over a sheet's token. A shape of a shapeshifting creature shows
 * the bars a character does, whatever kind of sheet it is: turning into a
 * bear keeps the health and energy bars over the token, where going by the
 * sheet's kind alone would drop energy, because beasts only show health.
 * A sheet's own bars, set on it, always win.
 */
export function tokenBarsOf<B extends TokenBarLike>(
  note: { type: string; tokenBars?: B[] | null; shiftGroup?: number },
  byType: Record<string, B[]> | undefined,
): B[] {
  if (note.tokenBars) return note.tokenBars;
  if (note.shiftGroup && byType?.character?.length) return byType.character;
  return byType?.[note.type] ?? [];
}

/** What a shift carries over: the share of each pool, in order of importance. */
export const SHIFT_POOLS: Array<{ value: string; max: string; label: string }> = [
  { value: "hp", max: "hp_max", label: "Health" },
  { value: "energy", max: "usable_energy", label: "Energy" },
  { value: "focus", max: "focus_max", label: "Focus" },
];

/**
 * The same wound in a bigger body. A tenth of your health left is a tenth of
 * your health left, whichever shape you are in — so 1 of 10 becomes 10 of 100,
 * and dead stays dead.
 */
export function carryPool(current: number, fromMax: number, toMax: number): number {
  if (!Number.isFinite(toMax) || toMax <= 0) return Math.max(0, Math.round(current));
  if (!Number.isFinite(fromMax) || fromMax <= 0) return Math.max(0, Math.min(Math.round(current), Math.round(toMax)));
  if (current <= 0) return 0;
  const share = Math.min(1, current / fromMax);
  return Math.max(1, Math.min(Math.round(toMax), Math.round(toMax * share)));
}

/** As much of a field as a shift needs to read. */
export interface ShiftField {
  type: string;
  value: unknown;
  eff?: unknown;
  options?: { shield?: string } | null;
}

/**
 * Every value a shift writes on the new shape, by key.
 *
 * The pools go by share (see carryPool). A pool's shield, the temporary
 * health or energy spent before it, goes across as it is: ten temporary
 * health is ten wherever you are, and it would otherwise be left lying on
 * the old sheet.
 */
export function shiftCarries(
  from: Map<string, ShiftField> | undefined,
  to: Map<string, ShiftField> | undefined,
): Array<{ key: string; value: number }> {
  const out: Array<{ key: string; value: number }> = [];
  if (!from || !to) return out;
  const n = (f: ShiftField | undefined) => (f ? num(f.eff ?? f.value) : 0);
  for (const pool of SHIFT_POOLS) {
    const cur = from.get(pool.value), next = to.get(pool.value);
    if (!cur || !next || next.type !== "number") continue;
    const fromMax = n(from.get(pool.max)) || n(cur);
    const toMax = n(to.get(pool.max)) || n(next);
    out.push({ key: pool.value, value: carryPool(n(cur), fromMax, toMax) });
    const shieldFrom = cur.options?.shield, shieldTo = next.options?.shield;
    const had = shieldFrom ? from.get(shieldFrom) : undefined, gets = shieldTo ? to.get(shieldTo) : undefined;
    if (had && gets && gets.type === "number") out.push({ key: shieldTo!, value: Math.max(0, Math.round(n(had))) });
  }
  return out;
}

/** The parts of the campaign's settings a shift touches. */
export interface ShiftSettings {
  tracker: { pinned: string[] };
  assigned?: Record<string, string>;
}

/**
 * The campaign's settings once a creature has changed shape, or null if
 * nothing in them changes. Its card on the player tracker stays in the same
 * place with the new shape in it, and whoever was playing the old shape is
 * playing the new one: that is what the table seat, the speech over the token
 * and the tracker's roll popups all go by.
 */
export function shiftSettings<T extends ShiftSettings>(settings: T, fromId: string, toId: string): T | null {
  let changed = false;
  let tracker = settings.tracker;
  if (tracker.pinned.includes(fromId)) {
    const pinned = tracker.pinned.map((id) => (id === fromId ? toId : id)).filter((id, i, a) => a.indexOf(id) === i);
    tracker = { ...tracker, pinned };
    changed = true;
  }
  let assigned = settings.assigned;
  if (assigned && Object.values(assigned).includes(fromId)) {
    assigned = Object.fromEntries(Object.entries(assigned).map(([u, id]) => [u, id === fromId ? toId : id]));
    changed = true;
  }
  return changed ? { ...settings, tracker, ...(assigned ? { assigned } : {}) } : null;
}

/** Everything the rules need to know about a scope, from either side of the wire. */
export interface ShiftWorld {
  /** Every sheet, in no particular order. */
  ids(): string[];
  type(id: string): string | undefined;
  isTemplate(id: string): boolean;
  /** A plain value on a sheet by key (its effective value, if there is one). */
  value(id: string, key: string): unknown;
  /** Sheets reached from this one by a connection label, either way round. */
  linked(id: string, label: string): string[];
}

const num = (v: unknown): number => {
  const n = typeof v === "number" ? v : typeof v === "string" ? Number(v) : NaN;
  return Number.isFinite(n) ? n : 0;
};
const on = (v: unknown): boolean => v === true || v === 1 || v === "true";

/** The number an ability shapeshifts by, or 0 if it doesn't (or hasn't been given one). */
export function abilityGroup(w: ShiftWorld, abilityId: string): number {
  if (!on(w.value(abilityId, SHIFT_KEY))) return 0;
  return Math.round(num(w.value(abilityId, SHIFT_GROUP_KEY)));
}

/** Every ability a sheet holds, including the ones held inside other abilities. */
export function abilitiesOf(w: ShiftWorld, sheetId: string): string[] {
  const seen = new Set<string>();
  let level = [sheetId];
  for (let d = 0; d < DEPTH && level.length; d++) {
    const next: string[] = [];
    for (const id of level) for (const to of w.linked(id, "abilities")) {
      if (seen.has(to)) continue;
      seen.add(to);
      next.push(to);
    }
    level = next;
  }
  return [...Array.from(seen)];
}

/** The creature a sheet belongs to: its number, or 0 if it isn't a form of anything. */
export function groupOfSheet(w: ShiftWorld, sheetId: string): number {
  for (const a of abilitiesOf(w, sheetId)) {
    const g = abilityGroup(w, a);
    if (g) return g;
  }
  return 0;
}

/**
 * The creature a sheet is about, from wherever you ask: the ability itself, one
 * of its aspects, or the character holding it.
 */
export function groupOf(w: ShiftWorld, noteId: string): number {
  const type = w.type(noteId);
  if (!type) return 0;
  const direct = abilityGroup(w, noteId);
  if (direct) return direct;
  if (type === "aspect") {
    for (const ability of w.linked(noteId, "ability")) {
      const g = abilityGroup(w, ability);
      if (g) return g;
      // An aspect of an ability held inside another ability.
      for (const up of w.linked(ability, "holder")) { const h = groupOf(w, up); if (h) return h; }
    }
    return 0;
  }
  if (type === "ability") {
    // Not itself a shapeshifter, but held by one (an ability inside the ability).
    for (const up of w.linked(noteId, "holder")) { const g = groupOfSheet(w, up); if (g) return g; }
    return 0;
  }
  return groupOfSheet(w, noteId);
}

/** Every creature in a scope at once: which form belongs to which number. */
export interface ShiftIndex {
  /** Sheet → the creature it's a form of. */
  group: Map<string, number>;
  /** Creature → its forms. */
  forms: Map<number, string[]>;
  /** The forms that share their rank and resources (SHIFT_SHARE_KEY). */
  shared: Set<string>;
}

/**
 * Walk it from the abilities rather than the sheets: a scope has a handful of
 * shapeshifting abilities and hundreds of sheets, and only the abilities say
 * anything.
 */
export function shiftIndex(w: ShiftWorld): ShiftIndex {
  const group = new Map<string, number>();
  const forms = new Map<number, string[]>();
  const shared = new Set<string>();
  for (const id of w.ids()) {
    if (w.type(id) !== "ability") continue;
    const g = abilityGroup(w, id);
    if (!g) continue;
    const sharing = on(w.value(id, SHIFT_SHARE_KEY));
    // Up to whoever holds it — through any abilities it sits inside.
    const seen = new Set<string>([id]);
    let level = [id];
    for (let d = 0; d < DEPTH && level.length; d++) {
      const next: string[] = [];
      for (const cur of level) for (const up of w.linked(cur, "holder")) {
        if (seen.has(up)) continue;
        seen.add(up);
        if (w.isTemplate(up)) continue;
        if (SHIFT_FORM_TYPES.includes(w.type(up) ?? "")) {
          if (!group.has(up)) group.set(up, g);
          if (group.get(up) === g) {
            const list = forms.get(g) ?? [];
            if (!list.includes(up)) { list.push(up); forms.set(g, list); }
            if (sharing) shared.add(up);
          }
          continue;
        }
        next.push(up);
      }
      level = next;
    }
  }
  return { group, forms, shared };
}

/** The creature's other shapes this one shares its values with (none when it keeps its own). */
export function sharedShapes(ix: ShiftIndex, sheetId: string): string[] {
  if (!ix.shared.has(sheetId)) return [];
  const g = ix.group.get(sheetId);
  return g ? (ix.forms.get(g) ?? []).filter((id) => id !== sheetId && ix.shared.has(id)) : [];
}

/** The ability that makes a sheet a shape of this creature (where its Shares values box is). */
export function shiftAbilityOf(w: ShiftWorld, sheetId: string, group: number): string | null {
  return abilitiesOf(w, sheetId).find((a) => abilityGroup(w, a) === group) ?? null;
}

/**
 * Which shared shape the others take their values from when the set changes
 * (a shape is ticked on, or joins the creature): the one being played if any
 * is, otherwise one that was already sharing, so ticking a new shape on gives
 * it the creature's values rather than handing its own to the rest.
 */
export function shareLead(shapes: string[], played: (id: string) => boolean, joining: Set<string>): string | null {
  return shapes.find(played) ?? shapes.find((id) => !joining.has(id)) ?? shapes[0] ?? null;
}

/** Every form of one creature: the sheets it can be, in name order where the caller sorts them. */
export function formsOf(w: ShiftWorld, group: number): string[] {
  if (!group) return [];
  return shiftIndex(w).forms.get(group) ?? [];
}

/** Are these two sheets forms of the same creature? */
export function sameCreature(w: ShiftWorld, a: string, b: string): boolean {
  if (a === b) return false;
  const g = groupOfSheet(w, a);
  return !!g && g === groupOfSheet(w, b);
}
