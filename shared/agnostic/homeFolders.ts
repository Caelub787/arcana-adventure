/**
 * Where a finished sheet belongs.
 *
 * The item smith used to leave everything it made sitting in its own
 * folders for ever: approving a sword said "this is good" and left it
 * in "Item Smith/Approved/Items" with the next forty. A hundred sheets
 * later that is not a library, it is a pile.
 *
 * So a sheet gets filed when it is approved, into a folder named after
 * what it is. A folder here is only a path written on the sheet, so
 * "Weapons" is the Weapons folder somebody already made, with nothing
 * to match up and nothing to create first.
 *
 * Items are the awkward kind: one type covers a sword, a potion, a
 * handful of herbs and a length of rope, so they are filed by the
 * template they were made from instead. Everything else goes by its
 * kind, which already has a plural written down for it.
 */
import { AG_BUILTIN_TYPES, agTypeLabel } from "./types";

/** Templates come named for the kit that brought them: "CA Weapon". */
const KIT_PREFIX = /^(?:c\.?a\.?)\s+/i;
/** And sometimes a version on the end: "CA Character v1". */
const VERSION_SUFFIX = /\s+v\d+$/i;

/**
 * Words a plain "s" ruins, or that are already their own plural.
 *
 * Short and hand written rather than clever. English plurals are not
 * worth a library, and "Armors" in somebody's sheet list is the kind of
 * small wrongness that makes an app feel machine made.
 */
const ALREADY_PLURAL = new Set([
  "armor", "armour", "ammunition", "clothing", "currency", "equipment", "food",
  "gear", "gold", "miscellaneous", "money", "species", "stuff",
]);

/** One of something, written as many. */
export function pluralOf(word: string): string {
  const w = String(word ?? "").trim();
  if (!w) return "";
  const last = w.split(/\s+/).pop() ?? w;
  if (ALREADY_PLURAL.has(last.toLowerCase())) return w;
  if (/(?:s|x|z|ch|sh)$/i.test(w)) return `${w}es`;
  if (/[^aeiou]y$/i.test(w)) return `${w.slice(0, -1)}ies`;
  return `${w}s`;
}

/** The kind's own plural, as the app writes it elsewhere. */
export const agTypePlural = (type: string): string =>
  AG_BUILTIN_TYPES.find((t) => t.id === type)?.plural ?? pluralOf(agTypeLabel(type));

/** "CA Ranged Weapon" → "Ranged Weapon". */
export const templateKind = (name: string | null | undefined): string =>
  String(name ?? "").replace(KIT_PREFIX, "").replace(VERSION_SUFFIX, "").trim();

/**
 * The folder a finished sheet belongs in, at the top of its tab.
 *
 * `templateName` is the sheet's template, where it has one. Items are
 * filed by it; everything else by its kind, because one ability is
 * much like another and splitting them by template would make a folder
 * per template for no gain.
 */
export function homeFolderFor(type: string, templateName?: string | null): string {
  if (type === "item") {
    const kind = templateKind(templateName);
    if (kind) return pluralOf(kind);
  }
  return agTypePlural(type);
}
