/**
 * Which rolls a trait helps or hinders.
 *
 * A trait that says "advantage with a one-handed melee weapon" has to be able
 * to recognise such a roll when one happens. Rather than make every roll
 * declare what it is — which would mean tagging everything already written,
 * and getting it wrong on anything a GM makes later — a roll is read for what
 * it already says:
 *
 *   a weapon's roll   the sheet it sits on has a Weapon Type
 *   a skill roll      what it adds is a skill's bonus, and a skill says which
 *                     attribute it hangs off, which is how we know it is one
 *   a saving throw    what it adds is an attribute's saving throw
 *
 * So a weapon made before any of this existed is recognised, and so is a
 * skill a GM adds tomorrow.
 *
 * A roll can be several things at once — a thrown dagger's attack is a weapon
 * roll and could add a skill — so a roll carries a list of tags and a rule
 * matches if any of them fit.
 */

/** Any one of a kind: "weapon:*" is any weapon at all. */
export const ANY = "*";

export type RollKind = "weapon" | "skill" | "save";
export const ROLL_KINDS: RollKind[] = ["weapon", "skill", "save"];

/** A weapon type's tag. Slugs rather than the words, so renaming a choice doesn't break traits. */
export const WEAPON_TAGS: Record<string, string> = {
  "Melee (one-handed)": "melee-1h",
  "Melee (two-handed)": "melee-2h",
  "Ranged (one-handed)": "ranged-1h",
  "Ranged (two-handed)": "ranged-2h",
  // What the old Handedness box said, so a weapon written before this still answers.
  "Ranged": "ranged-2h",
};

/** The tags a weapon of this type answers to: its own, and the broader ones it belongs to. */
export function weaponTags(weaponType: string): string[] {
  const slug = WEAPON_TAGS[String(weaponType ?? "").trim()];
  if (!slug) return ["weapon:*"];
  const reach = slug.startsWith("melee") ? "melee" : "ranged";
  const hands = slug.endsWith("1h") ? "1h" : "2h";
  // "advantage with any melee weapon" and "with any one-handed weapon" are
  // both things a GM will want to write, so a weapon answers to both.
  return [`weapon:${slug}`, `weapon:${reach}`, `weapon:${hands}`, "weapon:*"];
}

export const skillTags = (key: string) => [`skill:${key}`, "skill:*"];
export const saveTags = (attr: string) => [`save:${attr}`, "save:*"];

/** Does a trait's rule fit this roll? */
export function ruleMatches(selector: string, tags: string[]): boolean {
  const sel = String(selector ?? "").trim();
  if (!sel) return false;
  return tags.includes(sel);
}

/** Is this a rule about rolls rather than a change to a value? */
export const isRollRule = (op: string) => op === "adv" || op === "dis";

/**
 * Add up every rule that fits, and the roller's own choice, into one answer.
 *
 * Advantage and disadvantage cancel, which is the usual rule and the only one
 * that behaves sensibly when a character has several traits and a GM calls
 * for something on top. Nothing is silent: what went into the answer comes
 * back with it, so the working can say so.
 */
export function netMode(
  rules: { op: string; selector: string; label: string | null }[],
  tags: string[],
  chosen: "adv" | "dis" | null | undefined,
): { mode: "adv" | "dis" | null; why: string[] } {
  const why: string[] = [];
  let net = 0;
  for (const r of rules) {
    if (!isRollRule(r.op) || !ruleMatches(r.selector, tags)) continue;
    net += r.op === "adv" ? 1 : -1;
    why.push(`${r.op === "adv" ? "advantage" : "disadvantage"}: ${r.label || "a trait"}`);
  }
  if (chosen) {
    net += chosen === "adv" ? 1 : -1;
    why.push(chosen === "adv" ? "advantage: asked for" : "disadvantage: asked for");
  }
  if (net === 0) return { mode: null, why: why.length ? [...why, "they cancel"] : [] };
  return { mode: net > 0 ? "adv" : "dis", why };
}

// --------------------------------------------------------------------------- what to offer
export interface RuleChoice { id: string; name: string; group: string }

/** Everything a GM can pick from when writing a rule, given what this campaign has. */
export function ruleChoices(opts: {
  weaponTypes: string[];
  skills: { key: string; name: string }[];
  saves: { key: string; name: string }[];
}): RuleChoice[] {
  const out: RuleChoice[] = [
    { id: "weapon:*", name: "Any weapon", group: "Weapons" },
    { id: "weapon:melee", name: "Any melee weapon", group: "Weapons" },
    { id: "weapon:ranged", name: "Any ranged weapon", group: "Weapons" },
    { id: "weapon:1h", name: "Any one-handed weapon", group: "Weapons" },
    { id: "weapon:2h", name: "Any two-handed weapon", group: "Weapons" },
  ];
  for (const t of opts.weaponTypes) {
    const slug = WEAPON_TAGS[t];
    if (slug && !out.some((x) => x.id === `weapon:${slug}`)) out.push({ id: `weapon:${slug}`, name: t, group: "Weapons" });
  }
  out.push({ id: "skill:*", name: "Any skill roll", group: "Skills" });
  for (const s of opts.skills) out.push({ id: `skill:${s.key}`, name: s.name, group: "Skills" });
  out.push({ id: "save:*", name: "Any saving throw", group: "Saving throws" });
  for (const s of opts.saves) out.push({ id: `save:${s.key}`, name: s.name, group: "Saving throws" });
  return out;
}

/** How a rule reads when it is shown back: "Any melee weapon". */
export function ruleName(selector: string, choices: RuleChoice[]): string {
  return choices.find((c) => c.id === selector)?.name ?? selector;
}
