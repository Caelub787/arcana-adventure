// The attributes and the addable skills of Cultivator's Adventure, in one place
// because both ends need them: the kit builds the sheets with them on the
// server, and the Skills block offers them on the Add button.
export const CA_ATTRS = [
  { key: "might", name: "Might", abbr: "MIG" },
  { key: "finesse", name: "Finesse", abbr: "FIN" },
  { key: "constitution", name: "Constitution", abbr: "CON" },
  { key: "will", name: "Will", abbr: "WIL" },
  { key: "anemos", name: "Anemos", abbr: "ANE" },
  { key: "intelligence", name: "Intelligence", abbr: "INT" },
] as const;
export const CA_ABBR: Record<string, string> = Object.fromEntries(CA_ATTRS.map((a) => [a.key, a.abbr]));

export interface CaExtraSkill { key: string; name: string; parent: string; icon: string; color: string; desc: string }
/**
 * Skills nobody starts with: they're added one at a time on the Skills tab, so
 * a character who never touches an anvil has no Blacksmithing row. The number
 * itself keeps its old name and its 1–4 range, so the forge, the cauldron and
 * the rune pen read it exactly as they always have — the attribute only comes
 * in on the skill's own roll.
 */
export const CA_EXTRA_SKILLS: CaExtraSkill[] = [
  { key: "blacksmithing", name: "Blacksmithing", parent: "might", icon: "Hammer", color: "#fb923c", desc: "Working metal at the forge: drawing a mold, hammering it down and finishing the piece." },
  { key: "alchemy", name: "Alchemy", parent: "intelligence", icon: "FlaskConical", color: "#34d399", desc: "Brewing at the cauldron: following a recipe step by step, or experimenting with what's to hand." },
  { key: "rune_making", name: "Rune Making", parent: "finesse", icon: "PenTool", color: "#a78bfa", desc: "Tracing a rune's sigil onto an item with a steady hand, or drawing one freehand." },
  { key: "orb_hunting", name: "Orb Hunting", parent: "anemos", icon: "Sparkles", color: "#38bdf8", desc: "Finding loose Anemos orbs, drawing them in and keeping hold of them." },
];
export const EXTRA_SKILL_MIN = 1, EXTRA_SKILL_MAX = 4;
export const EXTRA_SKILL_NOTE = `An added skill is worth ${EXTRA_SKILL_MIN} to ${EXTRA_SKILL_MAX} on its own, and its roll adds the attribute it hangs off. Crafting reads the plain number, the way it always has.`;
/** The bonus that goes with a skill's own number. */
export const bonusKey = (key: string) => `${key}_bonus`;

/**
 * What a skill is called, from the two values that make it up.
 *
 * One rule in one place because two things depend on agreeing about it: the
 * Skills table looks for a skill's roll button BY THIS NAME, and whatever
 * makes that button has to use the same name or the table finds nothing and
 * shows a bonus with no Roll beside it — which is a bug with no symptom
 * except a missing button.
 */
export const skillRollName = (pickLabel: string, bonusLabel?: string | null) =>
  String(bonusLabel || pickLabel || "").replace(/\s+(pick|bonus)$/i, "");

/**
 * The effect a trait carries when it decides how its holder defends. It is
 * ordinary plumbing — the trait's "DC saving throw" dropdown writes it — so the
 * Effects block leaves it out rather than inviting anyone to hand-edit it.
 */
export const DC_SAVE_EFFECT_LABEL = "Decides the DC";
export const INIT_ATTR_EFFECT_LABEL = "Decides initiative";
/**
 * Plumbing, not an effect anybody wrote.
 *
 * Two of a trait's dropdowns — which saving throw its holder defends on, and
 * which attribute they roll initiative with — are carried across to the
 * character as ordinary effects, because that is the one mechanism that
 * already reaches from a trait to whoever holds it. They are left out of the
 * Effects list so a GM is not shown two rows they did not write and must not
 * edit by hand.
 */
export const isDcSaveEffect = (m: { targetKey: string; label: string | null }) =>
  (m.targetKey === "dc_save_n" && m.label === DC_SAVE_EFFECT_LABEL) ||
  (m.targetKey === "init_attr_n" && m.label === INIT_ATTR_EFFECT_LABEL);

// --------------------------------------------------------------------------- initiative
/** What a trait picks when it moves initiative onto a different attribute. */
export const INIT_ATTR_NONE = "\u2014 leave it on Finesse";
export const INIT_ATTR_CHOICES = [INIT_ATTR_NONE, ...CA_ATTRS.map((a) => a.name)];
/** That choice as a number the character can read across the connection: 0 = no, 1 = Might, 2 = Finesse\u2026 */
export const INIT_ATTR_PICK = CA_ATTRS.reduce(
  (inner, a, n) => `if(init_attr == "${a.name}", ${n + 1}, ${inner})`,
  "0",
);
export const INIT_ATTR_LABEL = "Initiative attribute";
/**
 * What initiative adds. Finesse unless something says otherwise, which is
 * the rule as written; a trait moves it the same way one moves the DC.
 */
export const INIT_ATTR_FORMULA =
  `if(init_attr_n > 0, choose(clamp(init_attr_n, 1, ${CA_ATTRS.length}) - 1, ${CA_ATTRS.map((a) => a.key).join(", ")}), finesse)`;
export const INIT_ATTR_N_HELP = "Which attribute initiative adds: 0 for Finesse (the rule), 1 Might, 2 Finesse, 3 Constitution, 4 Will, 5 Anemos, 6 Intelligence. A trait that moves initiative sets this by itself \u2014 leave it at 0 otherwise.";
export const INIT_ATTR_PICK_HELP = "Leave this alone unless the trait is what decides how its holder rolls initiative. Pick an attribute and their initiative adds that one instead of Finesse, for as long as they have the trait. Only give this to one of a character's traits.";
export const INITIATIVE_ATTR_HELP = "The attribute initiative adds \u2014 Finesse, unless a trait moves it.";

// --------------------------------------------------------------------------- weapons
/**
 * What kind of weapon it is: how it reaches, and how many hands it takes.
 *
 * One list for every weapon rather than one per template, because this is
 * what a trait keys off when it helps or hinders rolls made with a weapon —
 * "advantage with a one-handed melee weapon" has to mean the same thing
 * whichever template the weapon was made from.
 */
export const WEAPON_TYPE_FIELD = "weapon_type";
export const WEAPON_TYPE_LABEL = "Weapon Type";
export const WEAPON_TYPE_HELP = "Which kind of weapon this is \u2014 Longsword, Shortbow, whatever kinds your game has. The list is the Weapon Type sheets this campaign has; make one on the Items tab. The kind says how it reaches and how many hands it takes, so a trait can favour that one kind, or every melee kind, without listing anything by hand.";
export const NO_WEAPON_TYPE = "\u2014";

/** What a kind of weapon says about itself. The two facts a trait reads. */
export const WEAPON_REACH_FIELD = "reach";
export const WEAPON_HANDS_FIELD = "hands";
export const WEAPON_REACHES = ["Melee", "Ranged"] as const;
export const WEAPON_HANDS = ["One-handed", "Two-handed"] as const;
export const WEAPON_REACH_HELP = "Whether this kind of weapon is used up close or at range. A trait can favour every melee kind or every ranged kind, and this is what says which this is.";
export const WEAPON_HANDS_HELP = "How many hands this kind of weapon takes. A trait can favour every one-handed kind, and this is what says whether this is one.";

/**
 * How a weapon is held, on the weapon itself: one or two hands, up close or
 * at range. The kind of weapon says it too (its Reach and Hands), and picking
 * a kind fills this in; this is what counts, so one spear can be held
 * differently from the rest.
 */
export const WEAPON_HANDEDNESS_FIELD = "handedness";
export const WEAPON_HANDEDNESS_LABEL = "Handedness";
export const WEAPON_HANDEDNESS = ["One-handed", "Two-handed", "One-handed ranged", "Two-handed ranged"] as const;
export type WeaponHandedness = typeof WEAPON_HANDEDNESS[number];
export const WEAPON_HANDEDNESS_HELP = "How this weapon is held. Its Attack adds the wielder's Finesse when it's One-handed or One-handed ranged, Might when it's Two-handed, and Will when it's Two-handed ranged. Picking a Weapon Type fills this in from that kind, and it can be changed on any one weapon.";

/** The box's words for a reach and a number of hands. */
export function handednessOf(reach: unknown, hands: unknown): WeaponHandedness {
  const ranged = String(reach ?? "").trim().toLowerCase() === "ranged";
  const two = String(hands ?? "").trim().toLowerCase() === "two-handed";
  return ranged ? (two ? "Two-handed ranged" : "One-handed ranged") : (two ? "Two-handed" : "One-handed");
}
/** And back: what a kind of weapon says for one. */
export function reachAndHandsOf(h: unknown): { reach: string; hands: string } {
  const t = String(h ?? "").toLowerCase();
  return { reach: t.includes("ranged") ? "Ranged" : "Melee", hands: t.startsWith("two") ? "Two-handed" : "One-handed" };
}

/**
 * What a weapon's name says about how it's held. Checked in this order, so a
 * hand crossbow isn't taken for a crossbow and a greatbow is still a bow.
 * A name that isn't here says nothing: a sword, an axe, a mace, a shield are
 * held in one hand, which is where everything starts.
 */
const HANDEDNESS_BY_NAME: Array<[RegExp, WeaponHandedness]> = [
  [/hand\s*-?\s*crossbows?/i, "One-handed ranged"],
  [/crossbows?|arbalests?|\bbows?\b|longbows?|shortbows?|greatbows?|warbows?|rifles?|muskets?|blunderbuss|shotguns?|carbines?|cannons?/i, "Two-handed ranged"],
  [/pistols?|revolvers?|flintlocks?|\bslings?\b|slingshots?|\bdarts?\b|throwing|javelins?|shuriken|boomerangs?|chakrams?/i, "One-handed ranged"],
  [/great\s*-?\s*(swords?|axes?|hammers?|clubs?|mauls?|blades?)|zweihanders?|claymores?|flamberge|\bmauls?\b|halberds?|glaives?|\bpikes?\b|polearms?|pole\s*-?\s*axes?|naginatas?|bardiches?|scythes?|quarterstaffs?|\bstaff\b|\bstaves\b|spears?/i, "Two-handed"],
];

/**
 * How a weapon is held, worked out from what's known about it. Used to fill
 * in the box on weapons made before it came back, and for a kind of weapon
 * the Item Smith had to make up.
 *
 *   1. its kind, where the kind clearly says: the old handedness words, or
 *      Two-handed (one-handed is where every kind starts, so it says little)
 *   2. its name, then its kind's name
 *   3. whether it fires ammunition: a bow until it says otherwise
 */
export function guessHandedness(o: { names: Array<string | null | undefined>; ranged: boolean; kind?: { name?: string; reach?: unknown; hands?: unknown } | null }): WeaponHandedness {
  const kind = o.kind;
  if (kind) {
    const old = LEGACY_WEAPON_TYPES[String(kind.name ?? "").trim()];
    if (old && String(kind.name).trim() !== "Melee (one-handed)") return handednessOf(old.reach, old.hands);
    if (String(kind.hands ?? "").trim().toLowerCase() === "two-handed") {
      return handednessOf(o.ranged || String(kind.reach ?? "").trim().toLowerCase() === "ranged" ? "Ranged" : "Melee", "Two-handed");
    }
  }
  for (const name of o.names) {
    const n = String(name ?? "").trim();
    if (!n) continue;
    for (const [re, h] of HANDEDNESS_BY_NAME) {
      // Something that fires ammunition is ranged whatever it's called.
      if (re.test(n) && (!o.ranged || h.endsWith("ranged"))) return h;
    }
  }
  return o.ranged ? "Two-handed ranged" : "One-handed";
}

/**
 * The attribute a weapon's Attack roll adds, by how it's held: one-handed
 * Finesse, two-handed Might, one-handed ranged Finesse, two-handed ranged
 * Will.
 */
export const WEAPON_ATTACK_ATTRS: Record<WeaponHandedness, string> = {
  "One-handed": "Finesse", "Two-handed": "Might", "One-handed ranged": "Finesse", "Two-handed ranged": "Will",
};
export const WEAPON_ATTACK_ATTR_FIELD = "attack_attr";
export const WEAPON_ATTACK_ATTR_LABEL = "Attack adds";
export const WEAPON_ATTACK_ATTR_HELP = "The wielder's attribute this weapon's Attack roll adds, from its Handedness: One-handed Finesse, Two-handed Might, One-handed ranged Finesse, Two-handed ranged Will.";
/** The formula behind it: read straight off the Handedness box. */
export function weaponAttackAttrFormula(): string {
  const A = WEAPON_ATTACK_ATTRS;
  return `if(${WEAPON_HANDEDNESS_FIELD} == "Two-handed ranged", "${A["Two-handed ranged"]}", if(${WEAPON_HANDEDNESS_FIELD} == "Two-handed", "${A["Two-handed"]}", "${A["One-handed"]}"))`;
}

/**
 * The four kinds a weapon used to be, before kinds were sheets.
 *
 * Kept because the Handedness box said these words and the upgrade turns
 * each one still in use into a sheet of its own, with its reach and hands
 * already filled in \u2014 so nothing has to be guessed at and nothing is lost.
 */
export const LEGACY_WEAPON_TYPES: Record<string, { reach: string; hands: string }> = {
  "Melee (one-handed)": { reach: "Melee", hands: "One-handed" },
  "Melee (two-handed)": { reach: "Melee", hands: "Two-handed" },
  "Ranged (one-handed)": { reach: "Ranged", hands: "One-handed" },
  "Ranged (two-handed)": { reach: "Ranged", hands: "Two-handed" },
  // The oldest box just said "Ranged", and those are two-handed bows: the
  // one-handed option only ever existed on the other template.
  "Ranged": { reach: "Ranged", hands: "Two-handed" },
};

// --------------------------------------------------------------------------- skills as sheets
/** What a skill sheet's Attribute box says when the skill stands alone. */
export const SKILL_ATTR_NONE = "\u2014 on its own";
export const SKILL_ATTR_CHOICES = [SKILL_ATTR_NONE, ...CA_ATTRS.map((a) => a.name)];
