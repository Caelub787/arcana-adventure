/**
 * The damage die a weapon starts with, by what it is.
 *
 * The GM's table: daggers d6, swords d8, greatswords d10, shortbows d8, bows
 * (and longbows) d10. Read off the kind first ("Shortbows") and then the
 * weapon's own name ("Rusty Dagger"), so a weapon is right whichever of the
 * two says what it is. The longer names are checked before the shorter ones
 * they contain: a greatsword is not a sword, a shortbow is not a bow.
 */
const TABLE: Array<[RegExp, number]> = [
  [/great\s*-?\s*swords?/i, 10],
  [/short\s*-?\s*bows?/i, 8],
  [/long\s*-?\s*bows?/i, 10],
  [/\bbows?\b/i, 10],
  [/daggers?/i, 6],
  [/swords?/i, 8],
];

/** What every weapon template rolls for Damage before anything says otherwise. */
export const TEMPLATE_WEAPON_DIE = 8;

/** The die for the first of these names that is one of the GM's kinds of weapon, or null. */
export function defaultWeaponDie(...names: Array<string | null | undefined>): number | null {
  for (const name of names) {
    const n = String(name ?? "").trim();
    if (!n) continue;
    for (const [re, die] of TABLE) if (re.test(n)) return die;
  }
  return null;
}
