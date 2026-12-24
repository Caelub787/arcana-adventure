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
 * The attribute a weapon's Attack roll adds, by how it reaches and how many
 * hands it takes: one-handed Finesse, two-handed Might, one-handed ranged
 * Finesse, two-handed ranged Will.
 */
export const WEAPON_ATTACK_ATTRS: Record<string, Record<string, string>> = {
  Melee: { "One-handed": "Finesse", "Two-handed": "Might" },
  Ranged: { "One-handed": "Finesse", "Two-handed": "Will" },
};
export const WEAPON_ATTACK_ATTR_FIELD = "attack_attr";
export const WEAPON_ATTACK_ATTR_LABEL = "Attack adds";
export const WEAPON_ATTACK_ATTR_HELP = "The wielder's attribute this weapon's Attack roll adds, from its Weapon Type: one-handed Finesse, two-handed Might, one-handed ranged Finesse, two-handed ranged Will. A weapon with no Weapon Type counts as one-handed melee, or two-handed if it's a ranged weapon.";
/**
 * The formula behind it: the kind's reach and hands, or for a weapon of no
 * kind, what its own type suggests (a ranged weapon is a bow until it says
 * otherwise).
 */
export function weaponAttackAttrFormula(): string {
  const reach = `if(concat(@weapon_kind.${WEAPON_REACH_FIELD}) != "", concat(@weapon_kind.${WEAPON_REACH_FIELD}), if(item_type == "Ranged Weapon", "Ranged", "Melee"))`;
  const hands = `if(concat(@weapon_kind.${WEAPON_HANDS_FIELD}) != "", concat(@weapon_kind.${WEAPON_HANDS_FIELD}), if(item_type == "Ranged Weapon", "Two-handed", "One-handed"))`;
  const { Melee, Ranged } = WEAPON_ATTACK_ATTRS;
  return `if(${reach} == "Ranged", if(${hands} == "One-handed", "${Ranged["One-handed"]}", "${Ranged["Two-handed"]}"), if(${hands} == "Two-handed", "${Melee["Two-handed"]}", "${Melee["One-handed"]}"))`;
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
