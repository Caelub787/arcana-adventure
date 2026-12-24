// "Cultivator's Adventure" for Agnostic: the C.A. character sheet rebuilt out
// of ordinary Agnostic parts — values, formulas, buttons, connections, tabs,
// item cards — so a GM can open any piece and change it. Nothing here touches
// the real C.A. system; it is a starter kit applied to one Agnostic scope.
//
// Wounds keep their function (effects on skills and speed, severity, where
// they land, treating them, potions healing them) without the body diagram:
// each wound is its own small sheet connected to the character, and its
// effects are modifiers on the character.
import { SELL_VALUE_FORMULA } from "@shared/agnostic/crafting";
import { SHIFT_KEY, SHIFT_GROUP_KEY, SHIFT_SHARE_KEY, SHIFT_SHARE_LABEL, SHIFT_SHARE_HELP } from "@shared/agnostic/shapeshift";
import { CA_ATTRS, CA_ABBR, EXTRA_SKILL_MIN, EXTRA_SKILL_MAX, DC_SAVE_EFFECT_LABEL, INIT_ATTR_EFFECT_LABEL, SKILL_ATTR_NONE, SKILL_ATTR_CHOICES } from "@shared/agnostic/caSkills";
// What a skill's Attribute box offers is a rule, so it lives with the rules.
export { SKILL_ATTR_NONE, SKILL_ATTR_CHOICES } from "@shared/agnostic/caSkills";
// Which attribute initiative adds is a rule, so it lives with the rules.
export {
  WEAPON_TYPE_FIELD, WEAPON_TYPE_LABEL, WEAPON_TYPE_HELP, NO_WEAPON_TYPE,
  WEAPON_REACH_FIELD, WEAPON_HANDS_FIELD, WEAPON_REACHES, WEAPON_HANDS, WEAPON_REACH_HELP, WEAPON_HANDS_HELP,
  INIT_ATTR_NONE, INIT_ATTR_CHOICES, INIT_ATTR_PICK, INIT_ATTR_LABEL, INIT_ATTR_FORMULA,
  INIT_ATTR_N_HELP, INIT_ATTR_PICK_HELP, INITIATIVE_ATTR_HELP,
} from "@shared/agnostic/caSkills";
import {
  WEAPON_TYPE_FIELD, WEAPON_TYPE_LABEL, WEAPON_TYPE_HELP, NO_WEAPON_TYPE,
  WEAPON_REACH_FIELD, WEAPON_HANDS_FIELD, WEAPON_REACHES, WEAPON_HANDS, WEAPON_REACH_HELP, WEAPON_HANDS_HELP,
  WEAPON_ATTACK_ATTR_FIELD, WEAPON_ATTACK_ATTR_LABEL, WEAPON_ATTACK_ATTR_HELP, weaponAttackAttrFormula,
  WEAPON_HANDEDNESS_FIELD, WEAPON_HANDEDNESS_LABEL, WEAPON_HANDEDNESS, WEAPON_HANDEDNESS_HELP,
  INIT_ATTR_NONE, INIT_ATTR_CHOICES, INIT_ATTR_PICK, INIT_ATTR_LABEL, INIT_ATTR_FORMULA,
  INIT_ATTR_N_HELP, INIT_ATTR_PICK_HELP, INITIATIVE_ATTR_HELP,
} from "@shared/agnostic/caSkills";
import { randomUUID } from "crypto";
import { DEFAULT_ON } from "@shared/agnostic/language";
import type { AgAction, AgActionOptions, AgActionStep, AgField, AgFieldOptions, AgFieldType, AgModifier, AgNote, AgRegion, AgSnapshot, AgTrackerCard, AgValue, AgRollScale, AgRollUses } from "@shared/agnostic/types";
import { defaultScaleStep } from "@shared/agnostic/types";
import type { ChangeSet, ScopeStore } from "../store";
import * as snap from "../snapshot";
import { copySheet, markAsCopy, syncCopyOwners } from "../copies";
import { applyCACrafting } from "./caCrafting";
import { CA_KIT_FOLDER, CA_WOUNDS_FOLDER } from "./caFolders";
import { folderForTemplate } from "./caCrafting";
import {
  fold, pages,
  buildDocState, type DocNode, p, pAlign, h, hr, b, i, muted, t, icon, tip, val, block, button, columns, section, tabs, links, canvas, table, rolls, effects,
} from "./doc";

// Where the kit's templates live. Defined with the rest of the filing in
// ./caFolders, and re-exported here because everything already imports it
// from this file.
export { CA_KIT_FOLDER, CA_CRAFTING_FOLDER } from "./caFolders";
/** Where characters' own copies of items, abilities and traits are kept (and stay when taken off). */
export const CA_COPIES_FOLDER = "Player Owned Copies";
const COPY = { copy: true, copyFolder: CA_COPIES_FOLDER };
/** A character's lists only take what already exists (made in the sidebar), never make new ones — each gets its own copy. */
const ADD_ONLY = { ...COPY, createNew: false };

// How the species connections are labelled. Up here because both the
// character's page and the species' own page are built from them.
/** What a species calls its list of traits, and what a trait calls the species it belongs to. */
export const SPECIES_TRAITS_LABEL = "granted_traits";
export const OF_SPECIES_LABEL = "of_species";
/** What a character calls the species it picked, and what the species calls its members. */
export const SPECIES_LABEL = "species";
export const MEMBERS_LABEL = "members";
/** The value on a character that says which species it is. */
export const SPECIES_FIELD = "species";
/** No species yet: grants nothing, and is what every character starts as. */
export const NO_SPECIES = "\u2014";
export const SPECIES_FIELD_HELP = "Which species this character is. Pick one and every trait it grants arrives in Traits below, as this character's own copies; change it and they are swapped for the new one's. The list is the Species sheets this campaign has \u2014 make one on the Species tab. Leave it on \u2014 for a character that is nothing in particular.";

// --------------------------------------------------------------------------- C.A. rules, as data
export { CA_ATTRS as ATTRS, CA_ABBR as ABBR, CA_EXTRA_SKILLS as EXTRA_SKILLS, EXTRA_SKILL_MIN, EXTRA_SKILL_MAX, EXTRA_SKILL_NOTE } from "@shared/agnostic/caSkills";
const ATTRS = CA_ATTRS, ABBR = CA_ABBR;

export const SKILLS: Array<{ key: string; name: string; parent: string; desc: string }> = [
  { key: "athletics", name: "Athletics", parent: "might", desc: "Climbing, jumping, swimming, lifting, and physical exertion." },
  { key: "intimidation", name: "Intimidation", parent: "might", desc: "Threatening, dominating, and forcing compliance." },
  { key: "acrobatics", name: "Acrobatics", parent: "finesse", desc: "Balance, tumbling, climbing, and agile movement." },
  { key: "stealth", name: "Stealth", parent: "finesse", desc: "Moving unseen, unheard, and unnoticed." },
  { key: "sleight_of_hand", name: "Sleight of Hand", parent: "finesse", desc: "Picking pockets, palming items, and delicate manipulation." },
  { key: "endurance", name: "Endurance", parent: "constitution", desc: "Resisting fatigue, harsh conditions, and exhaustion." },
  { key: "fortitude", name: "Fortitude", parent: "constitution", desc: "Resisting poison, disease, and bodily afflictions." },
  { key: "perception", name: "Perception", parent: "constitution", desc: "Noticing sights, sounds, and other physical details." },
  { key: "focus_skill", name: "Focus", parent: "will", desc: "Maintaining concentration under pressure." },
  { key: "influence", name: "Influence", parent: "will", desc: "Persuading, deceiving, negotiating, and inspiring others." },
  { key: "insight", name: "Insight", parent: "will", desc: "Reading intentions, lies, and emotional cues." },
  { key: "arcana", name: "Arcana", parent: "anemos", desc: "Understanding spells, enchantments, and magical theory." },
  { key: "sense", name: "Sense", parent: "anemos", desc: "Detecting magic, spirits, and Anemos currents." },
  { key: "animal_handling", name: "Animal Handling", parent: "intelligence", desc: "Taming, calming, and handling animals and beasts." },
  { key: "investigation", name: "Investigation", parent: "intelligence", desc: "Finding clues, solving problems, and recognizing patterns." },
  { key: "knowledge", name: "Knowledge", parent: "intelligence", desc: "Recalling history, cultures, religions, and academic lore." },
  { key: "medicine", name: "Medicine", parent: "intelligence", desc: "Treating injuries, diagnosing illnesses, and providing care." },
  { key: "nature", name: "Nature", parent: "intelligence", desc: "Understanding plants, wildlife, weather, and terrain." },
  { key: "survival", name: "Survival", parent: "intelligence", desc: "Tracking, foraging, navigating, and living off the land." },
].sort((a, b) => a.name.localeCompare(b.name));

// The rank ladder: nine ranks of nine Pillars, read off the Energy Pool. A Pillar is a tenth of its rank (Pillar 9
// holds the last two tenths); Awakened's 900 splits evenly into nine 100s. Health and Lifespan are the rank's own;
// Usable Energy is the floor of the Pillar you're on; Focus rises on each rank up and on Pillars 3, 5, 7 and 9
// (+5 a rank). Attributes and skills don't: they're set once from the array and the picks, and only items move
// them after that. Absorption is half a Pillar (Mortal: 20).
export interface RankRung { name: string; start: number; step: number; hp: number; lifespan: number }
export const RANKS: RankRung[] = [
  { name: "Mortal", start: 0, step: 10, hp: 50, lifespan: 100 },
  { name: "Awakened", start: 100, step: 100, hp: 100, lifespan: 200 },
  { name: "Tempered", start: 1000, step: 100, hp: 150, lifespan: 300 },
  { name: "Refined", start: 2000, step: 100, hp: 200, lifespan: 400 },
  { name: "Enlightened", start: 3000, step: 100, hp: 250, lifespan: 500 },
  { name: "Exalted", start: 4000, step: 100, hp: 300, lifespan: 600 },
  { name: "Ascendant", start: 5000, step: 500, hp: 500, lifespan: 1000 },
  { name: "Transcendent", start: 10000, step: 500, hp: 700, lifespan: 1400 },
  { name: "Paragon", start: 15000, step: 500, hp: 1000, lifespan: 2000 },
];
export const PILLARS = 9;
export const RANK_NAMES = RANKS.map((r) => r.name);

/** Every figure on the ladder, and the formulas that read it. */
export function rankLadder(ranks: RankRung[] = RANKS) {
  const thresholds = ranks.flatMap((r) => Array.from({ length: PILLARS }, (_, k) => r.start + r.step * k));
  const labels = ranks.flatMap((r) => Array.from({ length: PILLARS }, (_, k) => `${r.name} Pillar ${k + 1}`));
  const hp = ranks.map((r) => r.hp);
  const lifespan = ranks.map((r) => r.lifespan);
  const absorb = ranks.map((r, i) => (i === 0 ? 20 : r.step / 2));
  const usable = thresholds;
  // Focus: +1 on each rank up and on Pillars 3, 5, 7, 9 (five a rank). Skill points: rank ups and Pillars 2, 4, 6, 8.
  const growth = (idx: number) => 5 * Math.floor(idx / PILLARS) + Math.floor((idx % PILLARS) / 2);
  return {
    thresholds, hp, labels, lifespan, absorb, usable, growth,
    formulas: {
      rank_index: `tier(energy_pool, ${thresholds.join(", ")})`,
      rank: `concat(choose(floor(rank_index / ${PILLARS}), ${ranks.map((r) => `"${r.name}"`).join(", ")}), " Pillar ", rank_index % ${PILLARS} + 1)`,
      to_next_rank: `max(0, choose(rank_index + 1, ${thresholds.join(", ")}) - energy_pool)`,
      lifespan: `choose(floor(rank_index / ${PILLARS}), ${lifespan.join(", ")})`,
      absorption_limit: `choose(floor(rank_index / ${PILLARS}), ${absorb.join(", ")})`,
      hp_max: `choose(floor(rank_index / ${PILLARS}), ${hp.join(", ")})`,
      usable_energy: `choose(rank_index, ${usable.join(", ")})`,
    } as Record<string, string>,
  };
}
const LADDER = rankLadder();
const THRESHOLDS = LADDER.thresholds;
export const LADDER_LABELS = LADDER.labels;
/** An item's rank is its rarity: Unranked, or one of the ranks (never a Pillar). It colours the item's card. */
export const ITEM_RANKS = ["Unranked", ...RANK_NAMES];
export const ITEM_RANK_COLORS: Record<string, string> = {
  Unranked: "#78716c", Mortal: "#c2783e", Awakened: "#cbd5e1", Tempered: "#facc15", Refined: "#34d399", Enlightened: "#38bdf8",
  Exalted: "#a78bfa", Ascendant: "#f472b6", Transcendent: "#f87171", Paragon: "#fde68a",
};
export const DURABILITY_HELP = "How sound the item is, 0 to 100%. It sells for that share of its value (100% = full value, 50% = half), and for nothing below 30%. Lower it as the item takes wear or damage.";
export const SELL_HELP = "Its value at its durability: 100% durability sells for its full value, 50% for half; under 30% it's worth nothing.";
/** What the room help said before runes were called permanent, to put right on sheets that carry it. */
export const LEGACY_RUNE_SPACE_HELP = "Runes are marks cut into the item, so what limits them is room, not rank: any item takes runes until there is nowhere left to put one. Two runes can't be cut across one another, and a rune can be no finer than the tool cutting it. Place each one on the item's picture: a big rune leaves less room for the next.";
export const RUNE_SPACE_HELP = "Runes are marks cut into the item, so what limits them is room, not rank: any item takes runes until there is nowhere left to put one. Two runes can't be cut across one another, and a rune can be no finer than the tool cutting it. Place each one on the item's picture: a big rune leaves less room for the next.\n\nEvery rune cut here stays here, good or bad: a spoiled one does nothing but still takes its room. Only the GM takes one off again.";
/** What the sockets help used to say, to find and replace on sheets that still carry it. */
export const RUNE_SOCKETS_HELP = "Rune sockets come with the item's rank: none Unranked, one at Mortal, one more each rank up (Paragon 9). A rune takes one; when they're full, no more can be inscribed.";
/** An item rank from anything (an old rank or a character rank): one of ITEM_RANKS, Unranked if it isn't one. */
export const itemRankOf = (v: unknown) => { const r = String(v ?? "").split(" ")[0]; return RANK_NAMES.includes(r) ? r : "Unranked"; };
/** Item kinds that can carry runes (gear, not supplies). */
/**
 * The ids the kit's own blocks are known by.
 *
 * Fixed rather than generated, because an upgrade has to find the block it
 * made last time: a fresh id each run would leave a trail of folds nobody
 * can match up.
 */
export const ITEM_FOLD_ID = "item_keeping";
export const BOOK_PAGES_ID = "book_pages";
export const BOOK_HELP = "Turn with the arrows; two pages open side by side when the window is wide enough. Add or tear out pages below, and tick Scroll to take the pages away and leave one long sheet. Everything on a page is written like any other sheet.";

export const RUNEABLE_KINDS = ["Weapon", "Ranged Weapon", "Armor", "Container", "Miscellaneous"];
/** What a ranged weapon fires: one of the matching equipped ammunition each Damage roll, which may break. */
export const AMMO_TYPES = ["Arrow", "Bolt", "Dart", "Pistol Round", "Rifle Round"];
export const RANGED_HELP = "A bow, crossbow, blowgun or gun. It fires **equipped** ammunition of its **Ammo** category (Arrow, Bolt, Dart, Pistol Round, Rifle Round) from its owner's inventory: with none of that category equipped it can't **Attack** or roll **Damage**. Rolling Damage fires one: it adds the ammunition's **Damage bonus** (0 unless the ammunition says otherwise), then the ammunition's **Break chance** (10% unless it says otherwise) is rolled. One that breaks comes off the stack and one that doesn't is kept; chat says which.";
/** The help as it read at kit level 78, so a later step can recognise it and replace it. */
export const RANGED_HELP_78 = "A bow, crossbow, blowgun or gun. It fires **equipped** ammunition of its **Ammo** category (Arrow, Bolt, Dart, Pistol Round, Rifle Round) from its owner's inventory: with none of that category equipped it can't **Attack** or roll **Damage**. Each Attack has the ammunition's **Break chance** of breaking the piece fired (10% unless the ammunition says otherwise), which comes off the stack; one that doesn't break is kept. Damage adds the ammunition's **Damage bonus** (0 unless it says otherwise).";
/** The help as it read from kit level 28 to 77, so a later step can recognise it and replace it. */
export const RANGED_HELP_28 = "A bow, crossbow, blowgun or gun. Each **Attack** uses up one piece of **equipped** ammunition of its **Ammo** category (Arrow, Bolt, Dart, Pistol Round, Rifle Round) from its owner's inventory: the stack goes when the last one is used. With none of that category equipped, it can't attack.";
export const AMMO_HELP = "Ammunition for ranged weapons. **Equip** it to have it ready: a weapon of the same **category** needs it to Attack and to roll Damage (unequipped ammunition isn't used). Each time the weapon's Damage is rolled, the piece fired has its **Break chance** (%) of breaking: one that breaks comes off the stack (Qty), one that doesn't is kept, and chat says which. Its **Damage bonus** is added to that Damage, 0 for plain ones.";
export const AMMO_HELP_78 = "Ammunition for ranged weapons. **Equip** it to have it ready: a weapon of the same **category** needs it to Attack and to roll Damage (unequipped ammunition isn't used). Each Attack has its **Break chance** (%) of breaking the piece fired, which comes off the stack (Qty); one that doesn't break is kept. Its **Damage bonus** is added to the weapon's Damage, 0 for plain ones.";
export const AMMO_HELP_28 = "Ammunition for ranged weapons. **Equip** it to have it ready: a weapon of the same **category** uses one up each Attack (unequipped ammunition isn't used). Keep them in a stack (Qty); the last one used is gone from the inventory.";
/** Ammunition breaks this often (%) unless the GM says otherwise. */
export const AMMO_BREAK_CHANCE = 10;
export const AMMO_BREAK_HELP = "The % chance a piece of this ammunition breaks each time it is fired, which is when the weapon's Damage is rolled. One that breaks comes off the stack; one that doesn't is kept.";
export const AMMO_BREAK_HELP_78 = "The % chance a piece of this ammunition breaks each time it is fired in an Attack. One that breaks comes off the stack; one that doesn't is kept.";
export const AMMO_DAMAGE_HELP = "Added to the Damage roll of the weapon that fires it. 0 for plain ammunition.";
/** The ammo box on a ranged weapon. */
export const RANGED_AMMO_TIP = "It fires equipped ammunition of this category from its owner's inventory: it needs some for its Attack and its Damage.";
/** A ranged weapon's two rolls and the ammunition each one needs. */
/** Attack: needs the right ammunition equipped, and takes none. */
export const RANGED_ATTACK_USES = { list: "items", match: "ammo_type", qty: "0", only: "equipped", ready: true };
/** Damage: fires one, adds its bonus, and rolls whether it breaks. */
export const RANGED_DAMAGE_USES = { list: "items", match: "ammo_type", qty: "1", only: "equipped", breaks: "break_chance", add: "damage_bonus" };
/** Ammo categories before Pistol and Rifle Rounds, to bring old values across. */
export const LEGACY_AMMO: Record<string, string> = { Bullet: "Pistol Round", Stone: "Arrow" };
const RANK_LIFESPAN = LADDER.lifespan;
const RANK_ABSORB = LADDER.absorb;
export const RANK_FORMULAS = LADDER.formulas;
/** Max Focus: 6 to start, +1 on each rank up and on Pillars 3, 5, 7 and 9 (+5 a rank). */
export const FOCUS_FORMULA = `6 + 5 * floor(rank_index / ${PILLARS}) + floor((rank_index % ${PILLARS}) / 2)`;
const focusAt = (idx: number) => 6 + LADDER.growth(idx);

/** Usable Energy is the floor of the Pillar you're on (Awakened Pillar 2, 257 in the pool → 200), not the pool's every point. */
export const USABLE_LADDER = LADDER.usable;
// Attribute points: +1 per rank. Skill points: +1 on each rank up and on Pillars 2, 4, 6 and 8 (Focus: 3, 5, 7, 9).
// Training items add bonus points (and pay for the values they raise directly).
// C.A. has no levels — characters grow by rank.
/**
 * Attributes and skills, as of the array.
 *
 * Six attributes get one each of +3, +2, +1, 0, −1 and −2, in any order, and
 * that is that: they don't grow with rank or with anything else a character
 * does. Only items (and wounds) move them afterwards.
 *
 * The array is checked by two sums rather than by counting: six whole numbers
 * from −2 to +3 that add up to 3 and whose squares add up to 19 can only be
 * −2, −1, 0, +1, +2, +3, one of each. Two short formulas, no bookkeeping.
 */
export const ATTR_ARRAY = [3, 2, 1, 0, -1, -2];
export const ATTR_ARRAY_SUM = ATTR_ARRAY.reduce((t, v) => t + v, 0);
export const ATTR_ARRAY_SQUARES = ATTR_ARRAY.reduce((t, v) => t + v * v, 0);
export const ATTR_ARRAY_TEXT = "+3, +2, +1, 0, −1, −2";
export const ATTR_MIN = Math.min(...ATTR_ARRAY), ATTR_MAX = Math.max(...ATTR_ARRAY);
/** The skills a character picks out, and what each pick is worth. */
/** A number the way it's written on a sheet: +3, 0, −2. */
export const signed = (v: number) => (v > 0 ? `+${v}` : v < 0 ? `−${Math.abs(v)}` : "0");
export const SKILL_PICKS = { plus: { value: 2, count: 5 }, best: { value: 4, count: 1 }, worst: { value: -2, count: 2 } };
export const ATTR_ARRAY_NOTE = `Six attributes, one of each: ${ATTR_ARRAY_TEXT}, in any order. They never rise with rank, only items and wounds move them afterwards.`;
export const SKILL_PICK_NOTE = `Pick ${SKILL_PICKS.plus.count} skills at +${SKILL_PICKS.plus.value}, ${SKILL_PICKS.best.count} at +${SKILL_PICKS.best.value} and ${SKILL_PICKS.worst.count} at ${signed(SKILL_PICKS.worst.value)}. Everything else stays at 0, and nothing rises with rank.`;
/** The rule in one line, under the heading, so nobody has to open a tooltip. */
export const ATTR_RULE_LINE = `One each of ${ATTR_ARRAY_TEXT}.`;
export const SKILL_RULE_LINE = `${SKILL_PICKS.plus.count} at +${SKILL_PICKS.plus.value}, ${SKILL_PICKS.best.count} at +${SKILL_PICKS.best.value}, ${SKILL_PICKS.worst.count} at ${signed(SKILL_PICKS.worst.value)}.`;

/** How many attributes are sitting on `v` right now (the number as written). */
const attrsAt = (v: number) => `(${ATTRS.map((a) => `if(base(${a.key}) == ${v}, 1, 0)`).join(" + ")})`;
/** "Still to give out: +3, −1" — the numbers of the array nobody has yet. */
const ATTR_LEFT = (() => {
  // Each one is listed only if nobody has it, and takes a comma only if
  // something before it was listed.
  const missing = ATTR_ARRAY.map((v) => `${attrsAt(v)} == 0`);
  const chunks = ATTR_ARRAY.map((v, n) => {
    const after = n ? missing.slice(0, n).join(" || ") : "";
    const text = after ? `if(${after}, ", ${signed(v)}", " ${signed(v)}")` : `" ${signed(v)}"`;
    return `if(${missing[n]}, ${text}, "")`;
  });
  return chunks.join(", ");
})();
export const ATTR_DONE_TEXT = "Every number given out ✓";
/** One piece of the skill line: the picks of this kind still to make. */
/**
 * One entry in the list: always "5 at +2", never "the +4".
 *
 * The singular used to read differently from the plural, so a line came out
 * "6 at +2, the +4, the −2" — which looks like the rule rather than what is
 * left of it, and says nothing about how many of each. One shape for all
 * three, and a count even when the count is one.
 */
const pickShort = (have: string, want: number, value: number, after: string) => {
  const sep = after ? `if(${after}, ", ", "")` : '""';
  return `if(${have} < ${want}, concat(${sep}, ${want} - ${have}, " at ${signed(value)}"), "")`;
};
/** And the other way: picks of this kind past what's allowed. */
const pickOver = (have: string, want: number, value: number, after: string) => {
  const sep = after ? `if(${after}, ", ", "")` : '""';
  return `if(${have} > ${want}, concat(${sep}, ${have} - ${want}, " at ${signed(value)}"), "")`;
};
export const SKILL_DONE_TEXT = "Every pick made ✓";

/**
 * The two lines above the attributes. They say the same thing a person would:
 * which numbers are still sitting in the pile, and which picks are still to
 * make — not "+2 0/6". base() throughout, so a sword's +1 Might doesn't read
 * as a misassigned array.
 */
export const ATTR_DONE = `attr_sum == ${ATTR_ARRAY_SUM} && attr_squares == ${ATTR_ARRAY_SQUARES}`;
export const ATTR_ARRAY_FORMULA = `if(${ATTR_DONE}, "${ATTR_DONE_TEXT}", concat("Still to give out:", ${ATTR_LEFT}))`;
const SKILL_PARTS = (() => {
  const { plus, best, worst } = SKILL_PICKS;
  const each = [["skill_plus", plus], ["skill_best", best], ["skill_worst", worst]] as const;
  const done = each.map(([key, pick]) => `${key} == ${pick.count}`).join(" && ");
  const spare = each.map(([key, pick]) => `${key} > ${pick.count}`).join(" || ");
  const under = each.map(([key, pick]) => `${key} < ${pick.count}`);
  const spareOf = each.map(([key, pick]) => `${key} > ${pick.count}`);
  const wrong = each.map(([key, pick]) => `${key} != ${pick.count}`);
  const left = each.map(([key, pick], n) => pickShort(key, pick.count, pick.value, under.slice(0, n).join(" || "))).join(", ");
  const over = each.map(([key, pick], n) => pickOver(key, pick.count, pick.value, spareOf.slice(0, n).join(" || "))).join(", ");
  // Both ways at once, each side said in its own words. One skill short of
  // its six +2s and two too many +4s is two different problems, and running
  // them into one unlabelled list left you to work out which was which.
  const anyUnder = under.join(" || ");
  const anyOver = spareOf.join(" || ");
  const both =
    `if(${anyUnder}, concat(" still to pick ", ${left}), ""), ` +
    `if(${anyOver}, concat(if(${anyUnder}, "   \u00b7   ", " "), "too many ", ${over}), "")`;
  return { done, spare, left, over, both };
})();
export const SKILL_DONE = SKILL_PARTS.done;
/**
 * How many of a sheet's skills sit on this pick: every skill, added ones too.
 * It used to name the ready-made skills one by one, so Alchemy, Orb Hunting
 * and the rest never counted toward the picks line.
 */
export const picked = (v: number) => `countof(all_skill_picks, ${v})`;
/** The old way, by name (kit levels up to 80): an upgrade swaps it out. */
export const pickedByName = (v: number) => SKILLS.map((k) => `if(base(${k.key}) == ${v}, 1, 0)`).join(" + ");
export const SKILL_PICKS_FORMULA =
  `if(${SKILL_PARTS.done}, "${SKILL_DONE_TEXT}", if(${SKILL_PARTS.spare}, concat("Too many picked: ", ${SKILL_PARTS.over}), concat("Still to pick: ", ${SKILL_PARTS.left})))`;
/**
 * Every attribute has a saving throw, given out from an array of its own the
 * same way the attributes are. A character's DC is one of them — Might's unless
 * a trait says otherwise (see DC_SAVE_PICK). Items, armor, traits and wounds
 * move a saving throw the way they move anything else.
 *
 * These are checked by counting rather than by the attributes' two sums, so an
 * array with the same number twice in it would still work.
 */
export const SAVE_ARRAY = [8, 10, 11, 13, 14, 16];
export const SAVE_MIN = 0, SAVE_MAX = Math.max(...SAVE_ARRAY);
export const SAVE_ARRAY_TEXT = SAVE_ARRAY.join(", ");
/** Each number in the array once, with how many attributes it wants. */
export const SAVE_WANTED: Array<{ value: number; count: number }> =
  Array.from(new Set(SAVE_ARRAY)).map((value) => ({ value, count: SAVE_ARRAY.filter((v) => v === value).length }));
export const saveKey = (attr: string) => `${attr}_save`;
export const SAVE_ARRAY_NOTE = `Six saving throws, given out from this array in any order: ${SAVE_ARRAY_TEXT}. Like the attributes they never rise with rank, items, armor, traits and wounds are what move them.`;
export const SAVE_RULE_LINE = `One each of ${SAVE_ARRAY_TEXT}.`;
export const SAVE_NOTE = "A saving throw is a number of its own, given out from the saves array.";

/** How many saving throws sit on `v` right now (the number as written). */
const savesAt = (v: number) => `(${ATTRS.map((a) => `if(base(${saveKey(a.key)}) == ${v}, 1, 0)`).join(" + ")})`;
export const SAVE_DONE_TEXT = "Every number given out \u2713";
/** "Still to give out: 8 ×2, 14" — what the array is still short of. */
const SAVE_PARTS = (() => {
  const short = SAVE_WANTED.map((w) => `${savesAt(w.value)} < ${w.count}`);
  // A number the array wants twice and nobody has is listed twice: "8, 8".
  const chunks = SAVE_WANTED.flatMap((w, n) =>
    Array.from({ length: w.count }, (_, k) => {
      const earlier = [...short.slice(0, n), ...(k ? [`${savesAt(w.value)} < ${k}`] : [])].join(" || ");
      const sep = earlier ? `if(${earlier}, ", ", " ")` : '" "';
      return `if(${savesAt(w.value)} < ${w.count - k}, concat(${sep}, "${w.value}"), "")`;
    }));
  return { done: short.map((c) => `!(${c})`).join(" && "), left: chunks.join(", ") };
})();
export const SAVE_DONE = SAVE_PARTS.done;
export const SAVE_ARRAY_FORMULA = `if(${SAVE_DONE}, "${SAVE_DONE_TEXT}", concat("Still to give out:", ${SAVE_PARTS.left}))`;
/** What a trait picks when it moves the DC onto a different saving throw. */
export const DC_SAVE_NONE = "\u2014 leave it on Might";
export const DC_SAVE_CHOICES = [DC_SAVE_NONE, ...ATTRS.map((a) => a.name)];
/** That choice as a number the character can read across the connection: 0 = no, 1 = Might, 2 = Finesse\u2026 */
export const DC_SAVE_PICK = ATTRS.reduce(
  (inner, a, n) => `if(dc_save == "${a.name}", ${n + 1}, ${inner})`,
  "0",
);
/**
 * The character's side is a plain number a trait adds to (an ordinary effect,
 * see traitTemplate), so a trait that doesn't know about any of this simply
 * contributes nothing. 0 means nobody has moved it and the DC stays on Might.
 */
export const DC_SAVE_LABEL = "DC saving throw";
export const DC_FORMULA = `choose(clamp(dc_save_n, 0, ${ATTRS.length}) - 1, ${ATTRS.map((a) => saveKey(a.key)).join(", ")})`;

/**
 * One line for the three arrays, carrying only what is still outstanding, and
 * empty once a character is finished — so the page is clear the moment there
 * is nothing left to say. The rules themselves live in the Character Creation
 * tooltip, out of the way until someone wants them.
 */
const creationLine = (parts: Array<{ done: string; label: string; left: string }>) => {
  const chunks = parts.map((part, n) => {
    const earlier = parts.slice(0, n).map((x) => `!(${x.done})`).join(" || ");
    const sep = earlier ? `if(${earlier}, "   \u00b7   ", "")` : '""';
    return `if(${part.done}, "", concat(${sep}, "${part.label}:", ${part.left}))`;
  });
  return `concat(${chunks.join(", ")})`;
};
/** Above the attribute boxes: the two arrays that are given out there. */
export const CREATION_FORMULA = creationLine([
  { done: ATTR_DONE, label: "Attributes", left: ATTR_LEFT },
  { done: SAVE_DONE, label: "Saving throws", left: SAVE_PARTS.left },
]);
/** And above the skills table: the picks that are made there. */
export const CREATION_SKILLS_FORMULA = creationLine([
  { done: SKILL_DONE, label: "Skills", left: SKILL_PARTS.both },
]);
export const CREATION_HELP = [
  "What a new character gives out, once. None of it moves with rank \u2014 items, wounds and traits are what change these afterwards.",
  "",
  `## Attributes\nOne each of ${ATTR_ARRAY_TEXT}, in any order.`,
  "",
  `## Saving throws\nOne each of ${SAVE_ARRAY_TEXT}, in any order. Your DC is your Might Saving Throw, unless a trait hands it to another one.`,
  "",
  `## Skills\n${SKILL_PICKS.plus.count} skills at +${SKILL_PICKS.plus.value}, ${SKILL_PICKS.best.count} at +${SKILL_PICKS.best.value}, ${SKILL_PICKS.worst.count} at ${signed(SKILL_PICKS.worst.value)} \u2014 ${SKILL_PICKS.plus.count + SKILL_PICKS.best.count + SKILL_PICKS.worst.count} picks in all. Every other skill stays at 0. A skill's bonus is its attribute plus its pick, and every roll is 1d20 + that bonus.`,
  "",
  "Double-click a number to change it. The gold line above each section says whatever is still wrong with it, and empties itself when nothing is.",
].join("\n");

export const SKILL_BONUS_NOTE = "A skill's bonus is its attribute plus its pick. Wounds and equipped items move it from there, that's the green / red number beside it.";

export const ATTR_BUDGET_FORMULA = `4 + floor(rank_index / ${PILLARS}) + bonus_attr_points`;
export const SKILL_BUDGET_FORMULA = `8 + skill_reclaimed + 5 * floor(rank_index / ${PILLARS}) + floor((rank_index % ${PILLARS} + 1) / 2) + bonus_skill_points`;
/** The budgets before levels went (kit levels up to 15), to recognise ones the GM hasn't changed. */
export const LEVEL_ATTR_BUDGET_FORMULA = "4 + floor(level / 3) + floor(rank_index / 5) + bonus_attr_points";
export const LEVEL_SKILL_BUDGET_FORMULA = "8 + (level - 1) + skill_reclaimed + rank_index + bonus_skill_points";
export const ATTR_BUDGET_NOTE = "Attributes can't go below 0. 4 + one per rank (Awakened, Tempered…) + bonus points from training items.";
export const SKILL_BUDGET_NOTE = "8 + one on each rank up and on Pillars 2, 4, 6 and 8 (five a rank) + bonus points from training items; up to 6 back from skills below 0.";
export const ATTR_DIE_NOTE = "Each attribute sets the die its skills roll: 0 → d6, 1 → d8, 2 → d10, 3 → d12, 4+ → d20. Double-click a number to change it.";
export const LEGACY_SKILL_ROLL_NOTE = "Roll = the attribute's die + the skill. Wounds and equipped items change skills automatically (the green / red number beside a skill).";
export const SKILL_ROLL_NOTE = `Every roll is 1d20 + the skill's bonus. ${SKILL_BONUS_NOTE}`;
export const TEMP_HP_COLOR = "#22c55e";
export const TEMP_ENERGY_COLOR = "#ec4899";
export const TEMP_ENERGY_LINE = p(muted("Temp Energy "), val("temp_energy", { display: "input" }), muted(": spent before Energy; shows in pink on the bar."));
export const USABLE_FORMULA = RANK_FORMULAS.usable_energy;
export const USABLE_NOTE = ": the floor of your Pillar; it goes up when you break through to the next Pillar, not with every point of the pool";

/** The rank ladder as a tooltip: every rung and what it's worth (shown behind the ? by Rank). */
export function rankTooltip(): string {
  const n = (x: number) => x.toLocaleString("en-US");
  const out = [
    "Your rank comes from your **Energy Pool**, it isn't set by hand: nine ranks, each of nine **Pillars**. Reaching the next Pillar or rank:",
    "- **Usable Energy** becomes the Energy Pool that Pillar starts at, and your Energy goes up by the same amount.",
    "- **Max Focus** goes up by 1 on Pillars 3, 5, 7 and 9, and by 1 on each rank up. Your Focus goes up with it.",
    "- **Max Health**, **Lifespan** and **Absorption limit** come with the rank, so they only change on a rank up. A rank up adds its extra Max Health to your Health.",
    "- Attributes, saving throws and skills never change with rank. Only items, wounds and traits move them.",
    "",
  ];
  RANKS.forEach((r, ri) => {
    out.push(`## ${r.name} · Max Health ${n(r.hp)} · Lifespan ${n(RANK_LIFESPAN[ri])} yrs · Absorption limit ${n(RANK_ABSORB[ri])}`);
    if (ri > 0) {
      // What this rank up itself brings, next to the Pillar's own gains.
      const was = RANKS[ri - 1];
      const gains = [
        `Max Health +${n(r.hp - was.hp)}`,
        `Max Focus +${focusAt(ri * PILLARS) - focusAt(ri * PILLARS - 1)}`,
        `Lifespan +${n(RANK_LIFESPAN[ri] - RANK_LIFESPAN[ri - 1])} yrs`,
        ...(RANK_ABSORB[ri] !== RANK_ABSORB[ri - 1] ? [`Absorption limit +${n(RANK_ABSORB[ri] - RANK_ABSORB[ri - 1])}`] : []),
      ];
      out.push(`Rank up at ${n(THRESHOLDS[ri * PILLARS])} Energy Pool: ${gains.join(", ")}.`);
    }
    out.push("Pillar | Energy Pool | Usable Energy | Max Focus");
    for (let k = 0; k < PILLARS; k++) {
      const idx = ri * PILLARS + k;
      const top = idx + 1 < THRESHOLDS.length ? n(THRESHOLDS[idx + 1] - 1) : "+";
      out.push(`Pillar ${k + 1} | ${n(THRESHOLDS[idx])}${top === "+" ? "+" : ` to ${top}`} | ${n(USABLE_LADDER[idx])} | ${focusAt(idx)}`);
    }
    out.push("");
  });
  return out.join("\n").trim();
}
/** The ladder's opening words, in every version the kit has written, to tell its own ladder from a GM's. */
export const RANK_TOOLTIP_STARTS = ["Your rank is read from your", "Your rank comes from your"];

// ---- The ladder before Pillars (six ranks of five stars), for bringing old campaigns up to date step by step.
export const LEGACY_RANK_NAMES = ["Bronze", "Silver", "Gold", "Obsidian", "Terran", "Livelihood"];
export function legacyRankLadder(names: string[]) {
  const thresholds = [0, 20, 30, 40, 50, ...names.slice(1).flatMap((_, r) => [1, 2, 3, 4, 5].map((st) => 10 ** (r + 2) * st))];
  const hp = thresholds.map((_, idx) => { let v = 20; for (let k = 1; k <= idx; k++) v += k % 5 === 0 ? 10 : 5; return v; });
  const labels = thresholds.map((_, idx) => `${names[Math.floor(idx / 5)]} ${idx % 5 + 1}`);
  const lifespan = names.map((_, r) => 100 + 50 * r);
  const absorb = names.map((_, r) => (r === 0 ? 20 : 50 * 10 ** (r - 1)));
  const usable = thresholds.map((x) => Math.floor(x / 2));
  return {
    thresholds, hp, labels, lifespan, absorb, usable,
    formulas: {
      rank_index: `tier(energy_pool, ${thresholds.join(", ")})`,
      rank: `concat(choose(floor(rank_index / 5), ${names.map((n) => `"${n}"`).join(", ")}), " ", rank_index % 5 + 1)`,
      to_next_rank: `max(0, choose(rank_index + 1, ${thresholds.join(", ")}) - energy_pool)`,
      lifespan: `choose(floor(rank_index / 5), ${lifespan.join(", ")})`,
      absorption_limit: `choose(floor(rank_index / 5), ${absorb.join(", ")})`,
      hp_max: `choose(rank_index, ${hp.join(", ")})`,
      usable_energy: `choose(rank_index, ${usable.join(", ")})`,
    } as Record<string, string>,
  };
}
export const LEGACY_LADDER_LABELS = legacyRankLadder(LEGACY_RANK_NAMES).labels;
/** Old item ranks, with stars ("Gold 3"). */
export const LEGACY_ITEM_RANK_CHOICES = ["Unranked", ...LEGACY_RANK_NAMES.flatMap((r) => [r, ...LEGACY_LADDER_LABELS.filter((l) => l.startsWith(`${r} `))])];

// Abilities: each one its own small sheet held by a character (like items).
const ABILITY_CATEGORIES = ["Attack", "Defense", "Support", "Movement", "Utility", "Passive"];
const ABILITY_COLORS: Record<string, string> = { Attack: "#f87171", Defense: "#60a5fa", Support: "#34d399", Movement: "#fbbf24", Utility: "#c084fc", Passive: "#a8a29e" };

export const ITEM_TYPES = ["Ammunition", "Armor", "Beast Orb", "Book", "Consumable", "Container", "Crafter", "Currency", "Ingredient", "Ink", "Material", "Miscellaneous", "Part", "Ranged Weapon", "Rune", "Scroll", "Station", "Tool", "Weapon"];
export const ITEM_TYPE_COLORS: Record<string, string> = { Weapon: "#f87171", "Ranged Weapon": "#fb7185", Armor: "#60a5fa", Consumable: "#34d399", Rune: "#c084fc", Container: "#fbbf24", Currency: "#facc15", Ammunition: "#fb923c", "Beast Orb": "#2dd4bf", Crafter: "#a3e635", Miscellaneous: "#a8a29e", Material: "#d6d3d1", Ingredient: "#86efac", Ink: "#f0abfc", Tool: "#fdba74", Part: "#cbd5e1", Station: "#fb923c", Scroll: "#fcd34d" };
const SEVERITIES = ["Minor", "Moderate", "Severe"];
const SEVERITY_COLORS: Record<string, string> = { Minor: "#a8a29e", Moderate: "#ea580c", Severe: "#dc2626" };
const LOCATIONS = ["Body", "Arm", "Leg", "Head"];
const LOCATION_COLORS: Record<string, string> = { Body: "#d6d3d1", Arm: "#fcd34d", Leg: "#fcd34d", Head: "#f87171" };

const GILT = "#d4a24c";
const SECTION_LOOK = { bg: "#1c1917", outline: "#d4a24c55", radius: 10, padding: 12 };
/** Sheets start hidden from players: only the GM and the players it's given to (its owners) see it. */
export const CA_SHEET_ACL = { view: "owners", edit: "owners" } as const;

// --------------------------------------------------------------------------- sheet builder
export class Sheet {
  fields: Array<Omit<AgField, "eff" | "err">> = [];
  actions: AgAction[] = [];
  regions: AgRegion[] = [];
  modifiers: AgModifier[] = [];
  docs: Record<string, string> = {};
  private order = 0;

  private add(key: string, label: string, type: AgFieldType, value: AgValue, formula: string | null = null, options: AgFieldOptions = {}) {
    this.fields.push({ id: `f_${key}`, noteId: "SELF", key, label, type, value, formula, options, acl: { view: "inherit", edit: "inherit" }, sortOrder: this.order++, templateFieldId: null });
    return this;
  }
  num(key: string, label: string, value: number, options: AgFieldOptions = {}) { return this.add(key, label, "number", value, null, options); }
  text(key: string, label: string, value = "", options: AgFieldOptions = {}) { return this.add(key, label, "text", value, null, options); }
  bool(key: string, label: string, value = false) { return this.add(key, label, "boolean", value); }
  choice(key: string, label: string, choices: string[], value: string, colors?: Record<string, string>) { return this.add(key, label, "select", value, null, { choices, choiceColors: colors }); }
  calc(key: string, label: string, formula: string, resultType: "number" | "text" = "number", options: AgFieldOptions = {}) { return this.add(key, label, "formula", null, formula, { ...options, resultType }); }
  /** A colour per value, for a badge that says which state something is in. */
  choiceColors(key: string, colors: Record<string, string>) { const f = this.fields.find((x) => x.key === key); if (f) f.options = { ...f.options, choiceColors: colors }; return this; }
  /** One of the fields added so far, to adjust something the helpers do not cover. */
  fieldNamed(key: string) { return this.fields.find((x) => x.key === key); }
  /** A tooltip (the ? beside the value wherever it's shown). */
  tip(key: string, text: string) { const f = this.fields.find((x) => x.key === key); if (f) f.options = { ...f.options, tooltip: text }; return this; }
  dice(key: string, label: string, expr: string) { return this.add(key, label, "dice", null, expr); }

  action(id: string, name: string, steps: AgActionStep[], color: string | null = null, edit: "owners" | "gm" | "everyone" = "owners", options?: AgActionOptions) {
    this.actions.push({ id, noteId: "SELF", name, steps, acl: { view: "inherit", edit }, color, ...(options ? { options } : {}) });
    return id;
  }
  /** A roll set up with boxes (dice, what's added, costs) — see the Rolls block. */
  roll(id: string, name: string, roll: { via: string; count?: string; die: string; add?: string; bonus?: string; addFrom?: string; costs?: Array<{ key: string; amount: string }>; scale?: AgRollScale; uses?: AgRollUses }, icon: string, color: string, sortOrder: number) {
    return this.action(id, name, [], color, "owners", {
      roll: { via: roll.via, count: roll.count ?? "1", die: roll.die, add: roll.add ?? "", bonus: roll.bonus ?? "0", ...(roll.addFrom ? { addFrom: roll.addFrom } : {}), costs: roll.costs ?? [], ...(roll.scale ? { scale: roll.scale } : {}), ...(roll.uses ? { uses: roll.uses } : {}) },
      icon, showName: true, showIcon: true, listed: true, sortOrder,
    });
  }
  region(id: string, label: string | null, nodes: DocNode[], acl: AgRegion["acl"] = { view: "inherit", edit: "inherit" }) {
    this.regions.push({ id, noteId: "SELF", acl, inline: false, label, templateRegionId: null });
    this.docs[`region:${id}`] = buildDocState(nodes);
    return id;
  }
  modifier(via: string, targetKey: string, amount: string, condition: string | null, label: string) {
    this.modifiers.push({ id: `m_${this.modifiers.length}`, noteId: "SELF", via, targetKey, op: "add", amount, condition, label });
  }
  snapshot(note: { type: string; name: string; description: string; playersCanCreate?: boolean }, page: DocNode[], canvases: Record<string, Record<string, unknown>[]> = {}): AgSnapshot {
    return {
      note: {
        type: note.type, isTemplate: true, templateMeta: { version: 1, description: note.description, playersCanCreate: !!note.playersCanCreate },
        templateId: null, templateVersion: null, name: note.name, portrait: null, ownerIds: [],
        acl: { ...CA_SHEET_ACL }, bodyAcl: { view: "inherit", edit: "inherit" }, tokenBars: null, folder: CA_KIT_FOLDER, sortOrder: 0,
      },
      fields: this.fields, regions: this.regions, actions: this.actions, modifiers: this.modifiers,
      docs: { ...this.docs, note: buildDocState(page, canvases) },
    };
  }
}

/** A titled, framed section: icon + title (and its ? when it has one) on the left, a value on the right, then a body. */
function framed(sheet: Sheet, id: string, iconName: string, title: string, right: Array<DocNode | ReturnType<typeof t> | string>, body: DocNode[], help?: string): DocNode {
  sheet.region(`r_${id}`, title, [
    columns([[p(icon(iconName, GILT, 18), " ", b(title), ...(help ? [" ", tip(help)] : []))], [pAlign("right", ...right)]], { ratio: "3:2", gap: 8 }),
    ...body,
  ]);
  return section(`r_${id}`, SECTION_LOOK);
}

// --------------------------------------------------------------------------- the character
export const BEAST_TEMPLATE_DESCRIPTION = "A kind of creature rather than one creature, a wolf, a bandit, a swarm. The same sheet a character has. Drop it on the map as many times as you like: each one put out there gets a copy of this sheet, so they can be hurt, healed and killed one at a time without touching this one or each other. A copy goes when its token does.";

/** The character sheet, and the beast sheet, which is the same thing by another name. */
function characterTemplate(beast = false): AgSnapshot {
  const s = new Sheet();
  // Identity
  s.choice(SPECIES_FIELD, "Species", [NO_SPECIES], NO_SPECIES).tip(SPECIES_FIELD, SPECIES_FIELD_HELP)
    .choice("size", "Size", ["Tiny", "Small", "Medium", "Large", "Huge"], "Medium")
    .num("speed", "Speed", 30).num("fly_speed", "Fly Speed", 0).num("swim_speed", "Swim Speed", 15)
    .num("age", "Age", 20).text("birthday", "Birthday", "", { isDate: true });
  // Rank — read straight off the Energy Pool, never set by hand.
  s.num("energy_pool", "Energy Pool", 0, { min: 0 })
    .calc("rank_index", "Rank step", RANK_FORMULAS.rank_index)
    .calc("rank", "Rank", RANK_FORMULAS.rank, "text")
    .calc("to_next_rank", "To next rank", RANK_FORMULAS.to_next_rank)
    .calc("rank_next", "Next rank", `if(to_next_rank > 0, concat(to_next_rank, " to next"), "top of the ladder")`, "text")
    .tip("rank", rankTooltip())
    .calc("lifespan", "Lifespan", RANK_FORMULAS.lifespan)
    .calc("absorption_limit", "Absorption limit", RANK_FORMULAS.absorption_limit);
  // Health, Energy, Focus
  // Each current value goes up with its maximum (a rank up adds its extra, without refilling);
  // Temp HP is taken before HP and shows in green on the bar.
  s.calc("hp_max", "Max HP", RANK_FORMULAS.hp_max).num("hp", "HP", 20, { min: 0, follows: "hp_max", shield: "temp_hp" })
    .num("temp_hp", "Temp HP", 0, { min: 0, color: TEMP_HP_COLOR })
    .calc("usable_energy", "Usable Energy", USABLE_FORMULA).num("energy", "Energy", 0, { min: 0, follows: "usable_energy", shield: "temp_energy" })
    .num("temp_energy", "Temp Energy", 0, { min: 0, color: TEMP_ENERGY_COLOR })
    .calc("focus_max", "Max Focus", FOCUS_FORMULA).num("focus", "Focus", 6, { min: 0, follows: "focus_max" })
    .calc("wounds_count", "Wounds", "sum(@wounds.open)"); // a healed one is a scar, not a wound
  // Attributes: one each of +3, +2, +1, 0, −1, −2, and no dice — every roll is
  // 1d20. The rule is written on the page above them, so they carry no tooltip.
  // No floor or ceiling on either of these. A value's limits are applied after
  // items and wounds have had their say, so a ceiling of +3 would quietly eat
  // a sword's +1 Might. The two lines above the boxes are what check the
  // arrays, and they read what was given out rather than what is in play.
  for (const a of ATTRS) {
    s.num(a.key, a.name, 0);
    s.num(saveKey(a.key), `${a.name} Saving Throw`, 0); // the rule is on the heading above, not on six numbers
  }
  // The array, checked by its two sums (see ATTR_ARRAY). base() so that a
  // sword's +1 Might doesn't look like a misassigned array.
  const attrSum = ATTRS.map((a) => `base(${a.key})`).join(" + ");
  const attrSquares = ATTRS.map((a) => `base(${a.key}) * base(${a.key})`).join(" + ");
  s.calc("attr_sum", "Attributes total", attrSum).calc("attr_squares", "Attributes spread", attrSquares)
    .calc("attr_array", "Array", ATTR_ARRAY_FORMULA, "text")
    .calc("save_array", "Saves array", SAVE_ARRAY_FORMULA, "text")
    .calc("creation", "Still to give out", CREATION_FORMULA, "text")
    .calc("creation_skills", "Still to pick", CREATION_SKILLS_FORMULA, "text");
  // DC is a saving throw: Might's, or whichever one a trait moves it to.
  // Armor and other effects still add on top of it.
  s.num("dc_save_n", DC_SAVE_LABEL, 0, { min: 0, max: ATTRS.length, tooltip: DC_SAVE_N_HELP })
    .calc("dc", "DC", DC_FORMULA); // the help sits on the heading above it, not on the number
  // Initiative adds Finesse unless a trait moves it, the same way the DC moves.
  s.num("init_attr_n", INIT_ATTR_LABEL, 0, { min: 0, max: ATTRS.length, tooltip: INIT_ATTR_N_HELP })
    .calc("initiative_attr", "Initiative", INIT_ATTR_FORMULA).tip("initiative_attr", INITIATIVE_ATTR_HELP);
  // A skill holds the pick its owner spent on it; its bonus is that plus the
  // attribute it hangs off, and that is what the d20 is added to.
  for (const k of SKILLS) {
    s.num(k.key, `${k.name} pick`, 0, { ...skillOptions(k), tooltip: `${k.desc}\n\n${SKILL_PICK_NOTE}` });
    s.calc(`${k.key}_bonus`, k.name, `${k.parent} + ${k.key}`, "number", bonusOptions(k));
  }
  const { plus, best, worst } = SKILL_PICKS;
  s.calc("skill_plus", `+${plus.value} skills`, picked(plus.value))
    .calc("skill_best", `+${best.value} skills`, picked(best.value))
    .calc("skill_worst", `${signed(worst.value)} skills`, picked(worst.value))
    .calc("skill_picks", "Skill picks", SKILL_PICKS_FORMULA, "text");
  // Crafting and the like are skills too, added on the Skills tab when they're
  // wanted (see EXTRA_SKILLS) — a fresh character carries none of them.
  // Cultivation (abilities are their own sheets — see the Ability tab)
  s.text("cultivation", "Cultivation", "");
  // Inventory totals
  s.num("weight_capacity", "Carry weight", 50, { min: 0 }).calc("carried", "Weight carried", "sum(@items.total_weight)")
    .calc("currency", "Currency", "sum(@items.coin_total)");

  // Skill roll buttons
  const roll = (k: typeof SKILLS[number]) => s.action(`a_${k.key}`, k.name, [{ type: "roll", name: "r", expr: `roll(1, 20) + ${k.key}_bonus`, label: k.name }], "#78350f");
  const skillRolls = Object.fromEntries(SKILLS.map((k) => [k.key, roll(k)]));
  // Joins the campaign's initiative order with 1d20 + Finesse (the C.A. rule) —
  // or whatever attribute a trait has moved it to, which is what the value
  // works out rather than the roll naming one.
  const initiative = s.action("a_initiative", "Initiative", [{ type: "initiative", expr: "1d20 + initiative_attr", label: "Initiative" }], "#b45309", "owners", { icon: "fa-solid fa-bolt", showName: true, showIcon: true, listed: false });

  const overview: DocNode[] = [
    ...vitalsNodes(initiative),
    canvas("cv_identity", 648, 162),
    ...traitsNodes(),
    hr(),
    framed(s, "wounds", "HeartPulse", "Wounds", [val("wounds_count", { look: { bold: true } })], [
      links("wounds", [{ ref: "severity", display: "badge" }, { ref: "location", display: "badge" }, { ref: "", display: "effects" }], {
        layout: "cards", accentBy: "severity", add: { types: ["wound"], reverse: "bearer", existing: false, folder: CA_WOUNDS_FOLDER }, remove: "delete", emptyText: "No wounds.",
      }),
    ], WOUNDS_HELP),
  ];

  // ---- Skills
  const attrBoxes = attrCanvasItems();
  const skillsTab: DocNode[] = skillsTabContent((key) => skillRolls[key]);

  // ---- Ability
  const abilityTab: DocNode[] = abilityTabContent();

  // ---- Inventory
  const inventoryTab: DocNode[] = [
    columns([
      [p(muted("Weight Carried")), p(val("carried", { look: { fontSize: 18, bold: true, textColor: "#4ade80" } }), t(" / ", { bold: {} }), val("weight_capacity", { look: { fontSize: 18, bold: true } }), muted(" lbs"))],
      [p(muted("Currency")), p(val("currency", { look: { fontSize: 18, bold: true, textColor: "#facc15" } }), muted(" coins"))],
    ], { ...SECTION_LOOK, gap: 12 }),
    itemsHeading(),
    links("items", [
      { ref: "item_type", display: "badge" }, { ref: "rank_tag", display: "badge" },
      { ref: "qty", display: "input", label: "Qty" }, { ref: "weight", display: "value", label: "Wt", suffix: "lbs" },
      { ref: "durability", display: "bar", label: "Dur", maxRef: "durability_max", color: "#22c55e" }, { ref: "value", display: "value", label: "Value" }, { ref: "sell_value", display: "value", label: "Sells" },
      { ref: "equipped", display: "toggle", label: "Equip" }, { ref: "", display: "rolls" },
    ], { layout: "cards", search: true, sortBy: "name", filterBy: "item_type", accentBy: "rank_tag", add: { types: ["item"], reverse: "owner", existing: true, ...ADD_ONLY }, remove: "disconnect", emptyText: "No items yet: press Add, or drag one here from the sidebar." }),
  ];

  const page: DocNode[] = [
    tabs("ca_tabs", [
      { title: "Overview", icon: "User", content: overview },
      { title: "Skills", icon: "Zap", content: skillsTab },
      { title: "Ability", icon: "Flame", content: abilityTab },
      { title: "Inventory", icon: "Backpack", content: inventoryTab },
    ], { color: GILT }),
  ];
  return s.snapshot({ type: beast ? "beast" : "character", name: beast ? "CA Beast" : "CA Character", description: beast ? BEAST_TEMPLATE_DESCRIPTION : "The Cultivator's Adventure character sheet: rank, health, energy, focus, wounds, attributes, skills, abilities, inventory and traits." }, page, { cv_identity: identityChips(), cv_attributes: attrBoxes });
}

// ---- Crafting on the character (also used to bring existing characters up to date)
export const CRAFT_SKILL_HELP = {
  blacksmithing: "Your Blacksmithing bonus, 1 to 4. A Quick Craft rolls d20 + this, plus whatever the tool in hand is worth, and it steadies your hammer at the anvil. Its roll on the Skills tab adds Might on top.",
  alchemy: "Your Alchemy bonus, 1 to 4. A Quick Craft rolls d20 + this. Its roll on the Skills tab adds Intelligence on top.",
  rune_making: "Your Rune Making bonus, 1 to 4. A Quick Craft rolls d20 + this. Its roll on the Skills tab adds Finesse on top.",
  orb_hunting: "Your Orb Hunting bonus, 1 to 4: finding, drawing in and keeping hold of loose Anemos orbs.",
};
export const LEGACY_CRAFTING_HELP = "Three crafts, each a tool you play: **Blacksmithing** (forge weapon parts at the anvil, then assemble them), **Alchemy** (brew a recipe step by step, or experiment) and **Rune Making** (trace a rune's sigil, or draw one freehand, onto an item with a free rune socket). Everything they use and make is ordinary items in your inventory. The GM (and anyone it's shared with) can watch you craft, live.\n\n## Quick Craft · d20 + the craft's skill\nRoll | Result\nNatural 1 | Failed (no effect)\n2 to 11 | Weak\n12 to 19 | Standard\n20 to 24 | Fine\n25+ | Masterwork\n\nA natural 20 is at least Fine. A failed craft still makes the item, it just does nothing.";
export const LEGACY_CRAFTING_HELP_2 = "Three crafts, each a tool you play: **Blacksmithing** (forge weapon parts at the anvil, then assemble them)', **Alchemy** (brew a recipe step by step, or experiment) and **Rune Making** (trace a rune's sigil, or draw one freehand, onto any item with room left for it). Everything they use and make is ordinary items in your inventory. The GM (and anyone it's shared with) can watch you craft, live.\n\n## Quick Craft · d20 + the craft's skill\nRoll | Result\nNatural 1 | Failed (no effect)\n2 to 11 | Weak\n12 to 19 | Standard\n20 to 24 | Fine\n25+ | Masterwork\n\nA natural 20 is at least Fine. A failed craft still makes the item, it just does nothing.";
export const CRAFTING_HELP = "Three crafts, each a tool you play: **Blacksmithing** (draw your own mold at the forge and work the metal down to it, the shape you draw is the weapon), **Alchemy** (brew a recipe step by step, or experiment) and **Rune Making** (trace a rune's sigil, or draw one freehand, onto any item with room left for it). Everything they use and make is ordinary items in your inventory. The GM (and anyone it's shared with) can watch you craft, live.\n\n## Quick Craft · d20 + the craft's skill\nRoll | Result\nNatural 1 | Failed (no effect)\n2 to 11 | Weak\n12 to 19 | Standard\n20 to 24 | Fine\n25+ | Masterwork\n\nA natural 20 is at least Fine. A failed craft still makes the item, it just does nothing.";
/** What a skill's own number carries: what it is, and what it's for. */
export const skillOptions = (k: { key: string; parent: string; desc: string }): AgFieldOptions =>
  ({ skillOf: k.parent, about: k.desc });
/** And its worked-out bonus: double-click opens the attribute and the pick. */
export const bonusOptions = (k: { key: string; parent: string; desc: string }): AgFieldOptions =>
  ({ skillOf: k.parent, about: k.desc, reads: [k.parent], opens: [k.key], tooltip: SKILL_BONUS_NOTE });

export const CRAFT_SKILLS_TIP = "Ordinary skills: each is worth 1 to 4 on its own and its roll adds the attribute it hangs off, the same as any other skill. A Quick Craft reads the plain number instead, without the attribute.";
/** The crafting skills box the Skills tab used to end with (kit levels up to 38). */
export function craftingSkillNodes(): DocNode[] {
  const cell = (iconName: string, color: string, key: string, label: string) => [p(icon(iconName, color, 16), " ", b(label)), p(val(key, { display: "input" }))];
  return [
    hr(),
    h(3, icon("Hammer", GILT, 18), " Crafting ", tip(CRAFT_SKILLS_TIP)),
    columns([cell("Hammer", "#fb923c", "blacksmithing", "Blacksmithing"), cell("FlaskConical", "#34d399", "alchemy", "Alchemy"), cell("PenTool", "#a78bfa", "rune_making", "Rune Making")], { ...SECTION_LOOK, padding: 10, gap: 10, boxed: true }),
  ];
}
/** The old Crafting tab (characters made before stations opened their crafts on their own sheets). */
export function craftingTabContent(): DocNode[] {
  return [h(3, icon("Anvil", GILT, 18), " Crafting ", tip(CRAFTING_HELP)), { type: "agCraftStation", attrs: { kinds: [] } }];
}

/** On a station item's page: its craft, open right there for whoever holds it. */
export const craftBenchNode = (): DocNode => ({ type: "agCraftBench" });
export const SCROLL_HELP = "Whoever carries this scroll knows what it teaches. **Blacksmithing** needs a blueprint's scroll to forge it. **Alchemy** works without one (experiment), but a recipe's scroll guides the brew. **Rune Making** works freehand without one; a rune's scroll lets you trace it over a guide. A recipe also has to be one the station allows. The GM makes scrolls from a recipe sheet (Make a scroll).";
/** A scroll's page: what it teaches (read from the recipe it was made from). */
export function scrollNodes(): DocNode[] {
  return [h(3, icon("ScrollText", "#fcd34d", 16), " Scroll ", tip(SCROLL_HELP)), p(muted("TEACHES "), val("teaches_name", { look: { bold: true } })), { type: "agCraftDef" }];
}

/** The runes cut into an item. How many it takes is how much room is left on it, so there is no count to show. */
export function runeSlotNodes(): DocNode[] {
  return [
    h(3, icon("Gem", "#c084fc", 16), " Runes ", tip(RUNE_SPACE_HELP)),
    links("runes", [{ ref: "boosts", display: "value", label: "" }, { ref: "rune_tier", display: "badge" }], { layout: "cards", add: { types: ["item"], reverse: "socket", existing: true }, remove: "disconnect", removeGm: true, emptyText: "No runes yet: a rune maker inscribes them." }),
  ];
}

// ---- The Overview's parts (also used to bring existing characters up to date)
export const LEGACY_RANK_HELP_2 = "Read off the Energy Pool: nine ranks, Mortal to Paragon, of nine Pillars each. Health and Lifespan come with the rank. Each rank up adds 1 Focus, 1 skill point and 1 attribute point; within a rank, Focus rises on Pillars 3, 5, 7 and 9 and skill points on Pillars 2, 4, 6 and 8. The ? beside your rank shows the whole ladder.";
export const RANK_HELP = "Read off the Energy Pool: nine ranks, Mortal to Paragon, of nine Pillars each. Every Pillar raises Usable Energy; Max Focus goes up on Pillars 3, 5, 7 and 9 and on each rank up; Max Health, Lifespan and the Absorption limit change only on a rank up. Attributes, saving throws and skills never change with rank. The ? beside your rank shows the whole ladder, with what each step gives.";
/** How every version of the Rank help began, to find it on a page and put the current one in. */
export const RANK_HELP_START = "Read off the Energy Pool";
/** The texts before Pillars, to find and replace on existing sheets. */
export const LEGACY_RANK_HELP = "Read off the Energy Pool. Bronze 1 starts at 0; each star and rank above raises Health and Focus. The ? beside your rank shows the whole ladder.";
export const DC_HELP = "Your defence: an attack has to beat it. It is your Might Saving Throw, unless a trait hands it to another one. Equipped armor and other effects move that saving throw as usual. Beating it by 5 or more wounds you (see Wounds).";
export const INITIATIVE_HELP = "Rolls **1d20 + Finesse** and puts you in the turn order.";
export const LEGACY_HEALTH_HELP = "20 base, +5 per star, +10 per rank, a rank up adds its extra HP to your current HP. **Temp HP** is taken before HP and shows in green on the bar (the +number). Click the bar to heal or hurt, or to set Temp HP.";
export const HEALTH_HELP = "Set by your rank: Mortal 50, Awakened 100, Tempered 150, Refined 200, Enlightened 250, Exalted 300, Ascendant 500, Transcendent 700, Paragon 1,000, a rank up adds its extra HP to your current HP. **Temp HP** is taken before HP and shows in green on the bar (the +number). Click the bar to heal or hurt, or to set Temp HP.";
export const POOL_HELP = "All the energy you've cultivated. It sets your Rank; it doesn't run down when you use abilities, that's Energy, below.";
export const LEGACY_ENERGY_HELP = "What you have to spend on abilities, up to your **Usable Energy** (after the /). Usable Energy is set by your star: it goes up when you break through, not with every point of the pool. **Temp Energy** is spent first and shows in pink on the bar (the +number). Click the bar to spend or restore, or to set Temp Energy.";
export const ENERGY_HELP = "What you have to spend on abilities, up to your **Usable Energy** (after the /). Usable Energy is the floor of the Pillar you're on (257 in an Awakened pool → 200): it goes up when you break through to the next Pillar, not with every point of the pool. **Temp Energy** is spent first and shows in pink on the bar (the +number). Click the bar to spend or restore, or to set Temp Energy.";
export const WOUNDS_HELP = "Minor = 5+ over the DC · Moderate = 10+ · Severe = 15+. A wound's effects change skills and speed while it lasts, open it to Treat it.";
export const TRAITS_HELP = "Hover a trait (tap it on a phone) to see what it does and use its rolls. Click it (double-tap or hold on a phone) to open it. **Show all** lays every trait out in full, just for you, and it stays that way until you press it again.";
/** The vitals' boxes: each stat in its own frame, boxes in a row the same height. */
export const VITALS_LOOK = { bg: "#1c1917", outline: "#d4a24c55", radius: 10, padding: 10, gap: 10, boxed: true };
/**
 * Rank, Energy Pool, DC and Initiative, then Health, Energy and Focus — two rows
 * of matching boxes at the top of the Overview. Each resource is a bar with its
 * numbers on it; clicking it sets the value (and its Temp points).
 */
export function vitalsNodes(initiativeActionId: string | null): DocNode[] {
  const title = (iconName: string, color: string, text: string, help: string) => p(icon(iconName, color, 16), " ", b(text), " ", tip(help));
  const big = (ref: string, color?: string) => val(ref, { look: { bold: true, fontSize: 16, ...(color ? { color } : {}) } });
  const bar = (ref: string, maxRef: string, color: string) => block(ref, { maxRef, display: "bar", showLabel: false, look: { color, track: "#3f3a2a", height: 16, radius: 4, numbers: "fraction", fontSize: 11 } });
  return [
    columns([
      [title("Landmark", GILT, "Rank", RANK_HELP), p(big("rank", GILT), "  ", val("rank_next", { look: { textColor: "#78716c", fontSize: 11 } }))],
      [title("Zap", GILT, "Energy Pool", POOL_HELP), p(big("energy_pool"))],
      [title("Shield", GILT, "DC", DC_HELP), p(big("dc", GILT))],
      [title("Swords", GILT, "Initiative", INITIATIVE_HELP), ...(initiativeActionId ? [p(button(initiativeActionId, "Roll", { height: 26, fontSize: 12 }))] : [])],
    ], VITALS_LOOK),
    columns([
      [title("Heart", "#f43f5e", "Health", HEALTH_HELP), bar("hp", "hp_max", "#f43f5e")],
      [title("Zap", "#22d3ee", "Energy", ENERGY_HELP), bar("energy", "usable_energy", "#06b6d4")],
      [title("Sparkles", "#a78bfa", "Focus", FOCUS_NOTE), bar("focus", "focus_max", "#8b5cf6")],
    ], VITALS_LOOK),
  ];
}
/** The width of the chip row: four chips and the gaps between them. */
const CHIP_W = 152;
const CHIP_ROW_W = CHIP_W * 4 + 8 * 3;

/**
 * Species, size, age… as chips (no Level — C.A. goes by rank — and DC is
 * up in the vitals); Languages runs the whole last row.
 *
 * Languages is the odd one. It was a box you typed into, so "Old
 * Veridish" was a word and nothing else; it is the campaign's own
 * language sheets now, so that a passage written in one opens for
 * whoever can read it. It stays here, the size and shape it was, as
 * name tags with an Add beside them rather than a section of its own
 * with a heading further down the page.
 */
export function identityChips(): Record<string, unknown>[] {
  const chip = (key: string, label: string, iconName: string, suffix?: string, w = CHIP_W) => ({ key, label, iconName, suffix, w });
  const grid = [
    [chip(SPECIES_FIELD, "Species", "Dna"), chip("size", "Size", "Ruler"), chip("age", "Age", "Clock"), chip("birthday", "Birthday", "CalendarDays")],
    [chip("speed", "Speed", "Footprints", "ft"), chip("fly_speed", "Fly speed", "Feather", "ft"), chip("swim_speed", "Swim speed", "Waves", "ft"), chip("lifespan", "Lifespan", "Hourglass", "yrs")],
  ];
  const chips: Record<string, unknown>[] = [];
  grid.forEach((row, r) => {
    let x = 4;
    row.forEach((c) => {
      const y = 4 + r * 52;
      chips.push({ id: `bg_${c.key}`, x, y, w: c.w, h: 46, z: 0, widget: { kind: "shape", shape: "rect", color: "rgba(41,37,36,0.6)", border: "#d4a24c55", radius: 8 } });
      chips.push({ id: `v_${c.key}`, x: x + 8, y: y + 4, w: c.w - 12, h: 38, z: 1, widget: { kind: "field", ref: c.key, display: "value", showLabel: true, label: c.label, look: { labelPos: "below", labelUpper: true, labelSize: 9, fontSize: 14, bold: true, iconName: c.iconName, iconColor: GILT, suffix: c.suffix } } });
      x += c.w + 8;
    });
  });
  // The same box, the same label underneath, with the picker where the
  // typed words used to be.
  const y = 4 + grid.length * 52;
  chips.push({ id: "bg_languages", x: 4, y, w: CHIP_ROW_W, h: 46, z: 0, widget: { kind: "shape", shape: "rect", color: "rgba(41,37,36,0.6)", border: "#d4a24c55", radius: 8 } });
  chips.push({ id: "v_languages", x: 12, y: y + 3, w: CHIP_ROW_W - 16, h: 26, z: 1, widget: { kind: "links", label: "languages_known", columns: [], config: CHARACTER_LANGUAGES_CONFIG, look: { tooltip: CHARACTER_LANGUAGES_HELP } } });
  chips.push({ id: "l_languages", x: 12, y: y + 29, w: CHIP_ROW_W - 16, h: 12, z: 1, widget: { kind: "text", text: "LANGUAGES", fontSize: 9, color: "#8a8178", align: "left" } });
  return chips;
}
export const TRAIT_ICON_COLUMNS = [{ ref: "summary", display: "text" }, { ref: "", display: "effects" }, { ref: "", display: "rolls" }];
export const TRAIT_ICON_CONFIG = {
  layout: "icons", expand: "page", add: { types: ["trait"], reverse: "holder", existing: true, ...ADD_ONLY }, remove: "disconnect", emptyText: "No traits yet.",
};
/** The character's traits as small icons on the Overview. */
export function traitsNodes(): DocNode[] {
  return [h(3, icon("Star", GILT, 18), " Traits ", tip(TRAITS_HELP)), links("traits", TRAIT_ICON_COLUMNS, TRAIT_ICON_CONFIG)];
}

/** The six attribute boxes on the Skills tab's canvas: a name and a number each. */
/**
 * The attributes box: three across, two down. The name on the left, then the
 * two numbers as a matched pair — same size, same colour, same place in every
 * box, each under its own heading — because they are two readings of the same
 * attribute and should look like it.
 */
export const ATTR_BOX = { w: 208, h: 46, gapX: 8, gapY: 8, pad: 4, col: 48, gutter: 6 };
export const ATTR_CANVAS_W = ATTR_BOX.pad * 2 + ATTR_BOX.w * 3 + ATTR_BOX.gapX * 2;
export const ATTR_CANVAS_H = ATTR_BOX.pad * 2 + ATTR_BOX.h * 2 + ATTR_BOX.gapY;
/** What each of the two columns is, said once per box in small letters. */
export const ATTR_COLUMNS = [
  { cap: "MOD", of: (a: { key: string }) => a.key },
  { cap: "SAVE", of: (a: { key: string }) => saveKey(a.key) },
];
export function attrCanvasItems(): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const { w, h, gapX, gapY, pad, col, gutter } = ATTR_BOX;
  // The pair sits against the right edge; the name has everything left of it.
  const firstCol = w - 10 - col * ATTR_COLUMNS.length - gutter * (ATTR_COLUMNS.length - 1);
  ATTRS.forEach((a, n) => {
    const x = pad + (n % 3) * (w + gapX), y = pad + Math.floor(n / 3) * (h + gapY);
    out.push({ id: `bg_${a.key}`, x, y, w, h, z: 0, widget: { kind: "shape", shape: "rect", color: "rgba(41,37,36,0.6)", border: "#d4a24c55", radius: 8 } });
    out.push({ id: `n_${a.key}`, x: x + 10, y: y + 15, w: firstCol - 16, h: 18, z: 1, widget: { kind: "text", text: a.name, fontSize: 13, color: "#e7e5e4", align: "left" } });
    ATTR_COLUMNS.forEach((c, i) => {
      const cx = x + firstCol + i * (col + gutter);
      out.push({ id: `c${i}_${a.key}`, x: cx, y: y + 5, w: col, h: 11, z: 1, widget: { kind: "text", text: c.cap, fontSize: 9, color: "#8a8178", align: "center" } });
      out.push({ id: `f${i}_${a.key}`, x: cx, y: y + 16, w: col, h: 26, z: 1, widget: { kind: "field", ref: c.of(a), display: "value", showLabel: false, align: "center", look: { fontSize: 19, bold: true, color: GILT } } });
    });
  });
  return out;
}

/**
 * The Skills tab: the array and the picks, the six attributes, then every
 * skill with its pick, its bonus and its roll. What a skill is *for* lives
 * behind its ? rather than under its name, so the whole list fits on a screen.
 */
/**
 * Name, what it's for, its bonus and a button — one row a skill.
 *
 * Careful with a block the browser has to know by name: a page is a shared
 * document, and a browser running an older build can't build a block it has
 * never heard of — so it deletes it, for everyone. Ship the browser's side of
 * a new block in one release and only start writing it in the next, or leave a
 * repair behind like healSkillsBlock in upgrade.ts.
 */
export const skillsBlock = (): DocNode => ({ type: "agSkills", attrs: {} });
export function skillsTabContent(_rollIdOf?: (skillKey: string) => string | undefined | null): DocNode[] {
  return [
    budgetNodes(),
    canvas("cv_attributes", ATTR_CANVAS_W, ATTR_CANVAS_H),
    hr(),
    h(3, icon("Zap", GILT, 18), " Skills ", tip(SKILL_ROLL_NOTE)),
    skillPicksNode(),
    skillsBlock(),
  ];
}

/** The array and the picks, at the top of the Skills tab. */
/**
 * Above the attributes: whatever is still wrong with the three arrays on the
 * left, and the rules behind a "Character Creation" tooltip in the corner.
 * A finished character is left with nothing but the tooltip.
 */
export function budgetNodes(): DocNode {
  // Most of the row to the text, so a whole array fits on one line before the
  // next one wraps under it; the tooltip only needs its corner.
  return columns([
    [p(val("creation", { look: { color: GILT, bold: true } }))],
    [pAlign("right", muted("Character Creation "), tip(CREATION_HELP, 15))],
  ], { gap: 12, ratio: "3:1" });
}
/** The picks line, where the picks are made. */
export const skillPicksNode = (): DocNode => p(val("creation_skills", { look: { color: GILT, bold: true } }));
/** The Inventory tab's heading over the items. */
export function itemsHeading(): DocNode { return h(3, icon("Backpack", GILT, 18), " Items ", tip(INVENTORY_HELP)); }

// --------------------------------------------------------------------------- abilities & aspects
// An Ability is a set (gravity control, ember arts…); each single use of it is a
// Aspect: its own small sheet with rolls, costs and effects, connected to the
// ability (aspect —ability→ ability —holder→ character). The character's
// Ability tab lists the abilities, then every aspect of every ability,
// each tagged with the ability it belongs to.
export const INVENTORY_HELP = "Each item's rolls are on its card (hold a roll for advantage, disadvantage or a modifier). Click an item to open it and set its rolls up. Equipped items' bonuses (and a backpack's extra carry weight) apply on their own. Items given here are this character's own copies (their own notes); the original stays to give again. Drag a copy onto someone else to move it; the remove button puts it away in “Player Owned Copies”.";
export const ABILITY_HELP = "Each ability is a set of aspects. Open one to see its aspects and make new ones. GM: Add (or drag an ability here from the sidebar) gives this character their own copy of it, aspects and all; the remove button puts it away in “Player Owned Copies”.";
export const ASPECT_HELP = "Every aspect from this character's abilities (and the abilities inside them); the tag shows which ability it's from (click it to open the ability). Each roll shows what it rolls and costs; pressing it spends the cost first. Hold a roll for advantage, disadvantage or a modifier.";
export const ABILITY_LIST_COLUMNS = [
  { ref: "aspects", display: "connection", label: "Aspects" }, { ref: "abilities", display: "connection", label: "Abilities within" }, { ref: "description", display: "text" },
];
export const ABILITY_LIST_CONFIG = {
  layout: "cards", search: true, sortBy: "name", accentBy: "tag_color",
  add: { types: ["ability"], reverse: "holder", existing: true, ...ADD_ONLY }, remove: "disconnect", emptyText: "No abilities yet: the GM adds them with Add, or drags one here from the sidebar.",
};
export const ASPECT_COLUMNS = [
  { ref: "category", display: "badge" }, { ref: "range", display: "value", label: "Range" }, { ref: "duration", display: "value", label: "Duration" },
  { ref: "description", display: "text" }, { ref: "", display: "rolls" },
];
/** Every aspect of every ability the character has, tagged (and coloured) by its ability. */
export const ASPECT_LIST_COLUMNS = [{ ref: "ability", display: "connection" }, ...ASPECT_COLUMNS];
export const ASPECT_LIST_CONFIG = {
  layout: "cards", search: true, sortBy: "name", filterBy: "ability", accentBy: "ability",
  add: { types: ["aspect"], reverse: "ability", existing: true, ...COPY }, remove: "none", emptyText: "No aspects yet: open an ability to make one.",
};
/** Abilities inside an ability (a trapped creature's powers inside "Soul Prison"): their aspects are its holder's too. */
export const SUB_ABILITY_CONFIG = {
  layout: "cards", search: true, sortBy: "name", accentBy: "tag_color",
  add: { types: ["ability"], reverse: "holder", existing: true, ...ADD_ONLY }, remove: "disconnect", emptyText: "None: press Add, or drag an ability here (from the sidebar, or off another sheet).",
};
export const SUB_ABILITY_HELP = "Abilities inside this one: their aspects are the character's too, rolled and paid by them. Unlink one (the remove button) and all its aspects go with it; it stays in “Player Owned Copies” to put back later.";
/** An ability's own list of its aspects. */
export const ABILITY_ASPECTS_CONFIG = {
  layout: "cards", search: true, sortBy: "name", filterBy: "category", accentBy: "category",
  add: { types: ["aspect"], reverse: "ability", existing: true, ...COPY }, remove: "disconnect", emptyText: "No aspects yet: press Add to make one.",
};
/** Who rolls and pays for an aspect: its ability's holder — and if that's another ability, its holder, up to the character. */
export const ASPECT_VIA = "ability.holder*";
/** Every ability a character has, and the abilities inside those. */
export const ALL_ABILITIES = "abilities+";
export const DEFAULT_ABILITY_COLOR = "#a78bfa";
const ABILITY_TAG_COLORS = ["#a78bfa", "#f87171", "#34d399", "#60a5fa", "#fbbf24", "#f472b6", "#2dd4bf", "#fb923c"];
/** A colour for the n-th ability (so a character's abilities don't all look alike). */
export const abilityColor = (n: number) => ABILITY_TAG_COLORS[n % ABILITY_TAG_COLORS.length];

export const CULTIVATION_HELP = "Energy type. Double-click to set it.";
/** The character's Ability tab: cultivation, its abilities, then all their aspects. */
export function abilityTabContent(): DocNode[] {
  return [
    columns([[p(icon("Flame", GILT, 18), " ", b("Cultivation"), " ", tip(CULTIVATION_HELP))], [pAlign("right", val("cultivation", { look: { bold: true } }))]], { ...SECTION_LOOK, ratio: "3:2", gap: 8 }),
    h(3, icon("Sparkles", GILT, 18), " Abilities ", tip(ABILITY_HELP)),
    links("abilities", ABILITY_LIST_COLUMNS, ABILITY_LIST_CONFIG),
    h(3, icon("Swords", GILT, 18), " Ability Aspects ", tip(ASPECT_HELP)),
    links(`${ALL_ABILITIES}.aspects`, ASPECT_LIST_COLUMNS, ASPECT_LIST_CONFIG),
  ];
}

export function abilityTemplateSnapshot(): AgSnapshot { return abilityTemplate(); }
export function aspectTemplateSnapshot(): AgSnapshot { return aspectTemplate(); }
export function attackAspectTemplateSnapshot(): AgSnapshot { return attackAspectTemplate(); }

export const ABILITY_ASPECTS_HELP = "Each aspect is one use of this ability, with its own rolls and Energy / Focus costs. Press Add to make one (or drag one here from the sidebar); open it to set its rolls up. The character who has this ability rolls and pays.";
/** An ability's tag colour (its ? explains it). */
export const tagColourLine = (): DocNode => p(muted("Tag colour "), val("tag_color", { display: "input" }));
export const SHIFT_HELP = "One creature, several sheets. Tick this on, give the creature a number, and every character or beast holding an ability with the same number is a shape it can take. Press **Shift** on one to become it: the share of each pool carries across (1 of 10 health arrives as 10 of 100), temporary health and energy come along as they are, the token on the map turns into the new shape where you stood, your place in the turn order and on the player tracker go with you, and the new sheet is yours to play.";
/** Shapeshifting: the shapes of this creature, and the button that becomes one. */
export const shiftNodes = (): DocNode[] => [
  h(3, icon("Shuffle", "#a78bfa", 16), " Shapeshifting ", tip(SHIFT_HELP)),
  { type: "agShift", attrs: {} },
];

/** An ability's page: what it is, its tag colour, its aspects, passive effects, GM notes. */
export function abilityPage(gmRegionId: string | null): DocNode[] {
  return [
    block("description", { display: "value", showLabel: false, look: { fontSize: 13, textColor: "#d6d3d1" } }),
    tagColourLine(),
    h(3, icon("Swords", GILT, 16), " Ability Aspects ", tip(ABILITY_ASPECTS_HELP)),
    links("aspects", ASPECT_COLUMNS, ABILITY_ASPECTS_CONFIG),
    ...shiftNodes(),
    ...subAbilityNodes(),
    ...effectsNodes("holder*", "", "Passive changes this ability makes to the character who has it (leave empty if none)."),
    ...(gmRegionId ? [section(gmRegionId, { bg: "#451a0322", outline: "#f59e0b66", radius: 8, padding: 8 })] : []),
  ];
}

/** An ability's "Abilities within" heading, list and help. */
export function subAbilityNodes(): DocNode[] {
  return [h(3, icon("Orbit", GILT, 16), " Abilities within ", tip(SUB_ABILITY_HELP)), links("abilities", ABILITY_LIST_COLUMNS, SUB_ABILITY_CONFIG)];
}

/** The ability an aspect belongs to, as a card at the top of its page. */
export function aspectAbilityNode(): DocNode {
  return links("ability", [{ ref: "description", display: "text" }], { layout: "cards", accentBy: "tag_color", emptyText: "Not part of an ability yet, make it from an ability's Aspects, or connect it to one." });
}
export const ASPECT_ROLLS_HELP = "Each roll has its own dice, bonus and Energy / Focus cost, rolled and paid by whoever has this aspect's ability. Hold a roll for advantage, disadvantage or a modifier. Double-click any value to change it.";
export const ASPECT_TEMPLATE_DESCRIPTION = "An aspect: one use of an ability, a Use roll (1d20, costs Energy) to start, and as many more rolls as it needs, each with its own dice and Energy / Focus cost. For one that deals damage, start from CA Attack Aspect.";

/** An aspect's page: its ability, category, description, range / duration, its rolls, effects, GM notes. */
export function aspectPage(gmRegionId: string | null): DocNode[] {
  return [
    aspectAbilityNode(),
    p(val("category", { display: "badge" })),
    block("description", { display: "value", showLabel: false, look: { fontSize: 13, textColor: "#d6d3d1" } }),
    p(muted("Range "), val("range", { look: { bold: true } }), "    ", muted("Duration "), val("duration", { look: { bold: true } })),
    h(3, icon("Dices", GILT, 16), " Rolls ", tip(ASPECT_ROLLS_HELP)),
    rolls(ASPECT_VIA, ["energy", "focus"], "#9f1239", SECTION_LOOK),
    ...shiftNodes(),
    ...effectsNodes(ASPECT_VIA, "", "Passive changes this aspect makes to whoever has its ability (leave empty if none)."),
    ...(gmRegionId ? [section(gmRegionId, { bg: "#451a0322", outline: "#f59e0b66", radius: 8, padding: 8 })] : []),
  ];
}

function abilityTemplate(): AgSnapshot {
  const s = new Sheet();
  s.text("description", "Description", "").text("tag_color", "Tag colour", DEFAULT_ABILITY_COLOR, { isColor: true, tooltip: "The colour of this ability's tag on its aspects, and of their cards on the character sheet." });
  s.bool(SHIFT_KEY, "Shapeshifting").tip(SHIFT_KEY, SHIFT_HELP)
    .num(SHIFT_GROUP_KEY, "Creature", 0, { min: 0, max: 9999, tooltip: "Which creature this is. Every character or beast holding a shapeshifting ability with the same number is a shape of it. 0: not linked to anything." })
    .bool(SHIFT_SHARE_KEY, SHIFT_SHARE_LABEL).tip(SHIFT_SHARE_KEY, SHIFT_SHARE_HELP);
  s.region("r_gm", "GM notes", [p(t("GM only: ", { bold: {}, textStyle: { color: "#fbbf24" } }), i("notes about this ability only the GM sees."))], { view: "gm", edit: "gm" });
  return s.snapshot({ type: "ability", name: "CA Ability", description: "An ability: a set of aspects (its single uses), each with its own rolls and costs." }, abilityPage("r_gm"));
}

/** The two kinds of ability aspect: a normal one (a Use roll) and an attack (Attack and Damage). */
export const ATTACK_ASPECT_DESCRIPTION = "An attack aspect: one use of an ability that deals damage, an Attack roll (1d20, costs Energy) to see if it hits, and a Damage roll the user can spend Energy on to roll more dice (Damage Die).";
function aspectTemplate(): AgSnapshot {
  const s = new Sheet();
  s.choice("category", "Category", ABILITY_CATEGORIES, "Utility", ABILITY_COLORS)
    .text("range", "Range", "").text("duration", "Duration", "").text("description", "Description", "");
  // One roll to start (Use: 1d20, paid in Energy); the GM adds more in the Rolls block.
  s.roll("a_roll", "Use", { via: ASPECT_VIA, die: "20", costs: [{ key: "energy", amount: "10" }, { key: "focus", amount: "0" }] }, "die:d20", "#9f1239", 1);
  s.region("r_gm", "GM notes", [p(t("GM only: ", { bold: {}, textStyle: { color: "#fbbf24" } }), i("notes about this aspect only the GM sees."))], { view: "gm", edit: "gm" });
  return s.snapshot({ type: "aspect", name: "CA Ability Aspect", description: ASPECT_TEMPLATE_DESCRIPTION }, aspectPage("r_gm"));
}
function attackAspectTemplate(): AgSnapshot {
  const s = new Sheet();
  s.choice("category", "Category", ABILITY_CATEGORIES, "Attack", ABILITY_COLORS)
    .text("range", "Range", "").text("duration", "Duration", "").text("description", "Description", "");
  // Attack (1d20, paid in Energy) to hit, then Damage — the user can spend Energy to roll more of its die.
  s.roll("a_attack", "Attack", { via: ASPECT_VIA, die: "20", costs: [{ key: "energy", amount: "10" }, { key: "focus", amount: "0" }] }, "die:d20", "#b45309", 1);
  s.roll("a_damage", "Damage", { via: ASPECT_VIA, die: "6", scale: { step: String(defaultScaleStep(6)), pay: "energy" } }, "die:d6", "#b91c1c", 2);
  s.region("r_gm", "GM notes", [p(t("GM only: ", { bold: {}, textStyle: { color: "#fbbf24" } }), i("notes about this aspect only the GM sees."))], { view: "gm", edit: "gm" });
  return s.snapshot({ type: "aspect", name: "CA Attack Aspect", description: ATTACK_ASPECT_DESCRIPTION }, aspectPage("r_gm"));
}

// ---- Before aspects (kit levels 1–7): an ability was one single use, held by the character.
// Kept for the upgrade steps that bring old campaigns forward one level at a time.
export const LEGACY_ABILITY_HELP = "Each roll shows what it rolls and costs; pressing it spends the cost first (it won't if there isn't enough). Hold a roll for advantage, disadvantage or a modifier. GM: Add gives this character a new ability or one that already exists; open an ability to add rolls and choose which show here.";
export const LEGACY_INVENTORY_HELP = "Each item's rolls are on its card (hold a roll for advantage, disadvantage or a modifier). Click an item to open it and set its rolls up. Equipped items' bonuses (and a backpack's extra carry weight) apply on their own.";
export const LEGACY_ABILITY_LIST_COLUMNS = [
  { ref: "category", display: "badge" }, { ref: "range", display: "value", label: "Range" }, { ref: "duration", display: "value", label: "Duration" },
  { ref: "description", display: "text" }, { ref: "", display: "rolls" },
];
const LEGACY_ABILITY_LIST_CONFIG = {
  layout: "cards", search: true, sortBy: "name", filterBy: "category", accentBy: "category",
  add: { types: ["ability"], reverse: "holder", existing: true }, remove: "delete", emptyText: "No abilities yet: the GM adds them with Add.",
};

/** The character's Ability tab: cultivation, then every ability as a card with its roll, cost and Use button. */
export function legacyAbilityTabContent(): DocNode[] {
  return [
    columns([[p(icon("Flame", GILT, 18), " ", b("Cultivation"))], [pAlign("right", val("cultivation", { look: { bold: true } }))]], { ...SECTION_LOOK, ratio: "3:2", gap: 8 }),
    p(muted("Energy type. Double-click to set it.")),
    h(3, icon("Sparkles", GILT, 18), " Abilities"),
    links("abilities", LEGACY_ABILITY_LIST_COLUMNS, LEGACY_ABILITY_LIST_CONFIG),
    p(muted(LEGACY_ABILITY_HELP)),
  ];
}

export function legacyAbilityTemplateSnapshot(): AgSnapshot { return legacyAbilityTemplate(); }

/** An ability's page: category, description, range / duration, its rolls, GM notes (that region's id). */
export function legacyAbilityPage(gmRegionId: string | null): DocNode[] {
  return [
    p(val("category", { display: "badge" })),
    block("description", { display: "value", showLabel: false, look: { fontSize: 13, textColor: "#d6d3d1" } }),
    p(muted("Range "), val("range", { look: { bold: true } }), "    ", muted("Duration "), val("duration", { look: { bold: true } })),
    h(3, icon("Dices", GILT, 16), " Rolls"),
    rolls("holder", ["energy", "focus"], "#9f1239", SECTION_LOOK),
    p(muted("Each roll has its own dice, bonus and Energy / Focus cost. Hold a roll for advantage, disadvantage or a modifier. Double-click any value to change it.")),
    ...effectsNodes("holder", "", "Passive changes this ability makes to its holder (leave empty if none)."),
    ...(gmRegionId ? [section(gmRegionId, { bg: "#451a0322", outline: "#f59e0b66", radius: 8, padding: 8 })] : []),
  ];
}

export const WOUND_EFFECTS_HELP = "What this wound does to its bearer while it is open, each one really changes that value (the red number beside it on the character). Healing the wound stops them all at once; they come back if it is opened again.";
/**
 * A healed wound stays on the sheet as what it left behind. Its effects hang
 * on `!healed`, so healing stops every one of them at once without anybody
 * deleting and retyping them, and the sheet is there to be written up as the
 * scar, the limp, the missing finger. Taking the wound off the character
 * altogether is still the remove button on their list of wounds.
 */
export const WOUND_HEALED_CONDITION = "!healed";
export const WOUND_OPEN_TEXT = "Open wound", WOUND_SCAR_TEXT = "Healed";
export const WOUND_STATE_FORMULA = `if(healed, "${WOUND_SCAR_TEXT}", "${WOUND_OPEN_TEXT}")`;
export const WOUND_STATE_COLORS: Record<string, string> = { [WOUND_OPEN_TEXT]: "#f43f5e", [WOUND_SCAR_TEXT]: "#a8a29e" };
export const WOUND_HEAL_HELP = "Healing keeps the wound and stops everything it was doing. Write it up as whatever it left behind, a scar, a limp, or take it off the character with the remove button on their wounds. Press it again to open the wound back up.";
export const WOUND_HEALED_HELP = "A healed wound does nothing to its bearer and isn't counted among their wounds. Everything it did comes back if it's opened again.";
export const ITEM_EFFECTS_HELP = "What this item changes on its owner. New effects only count while it's equipped (change “equipped” to always for ones that apply anyway).";
/** An "Effects" heading and block: changes this sheet makes to `via`'s values. */
export function effectsNodes(via: string, condition: string, help: string): DocNode[] {
  return [h(3, icon("Activity", GILT, 16), " Effects ", tip(help)), effects(via, condition, SECTION_LOOK)];
}

/** An item's rolls heading and block. */
export function itemRollsNodes(): DocNode[] {
  return [h(3, icon("Dices", GILT, 16), " Rolls"), rolls("owner", [], "#b45309", SECTION_LOOK)];
}
export const CA_BEAST_TEMPLATE_NAME = "CA Beast";
/** The beast sheet on its own, for bringing an older campaign up to date. */
export const beastTemplateSnapshot = (): AgSnapshot => characterTemplate(true);
export const CA_ITEM_TEMPLATE_NAMES = ["CA Weapon", "CA Ranged Weapon", "CA Armor", "CA Consumable", "CA Rune", "CA Container", "CA Currency", "CA Ammunition", "CA Miscellaneous", "CA Training Item", "CA Book"];
export function trainingTemplateSnapshot(): AgSnapshot { return itemTemplate("Training"); }

function legacyAbilityTemplate(): AgSnapshot {
  const s = new Sheet();
  s.choice("category", "Category", ABILITY_CATEGORIES, "Attack", ABILITY_COLORS)
    .text("range", "Range", "").text("duration", "Duration", "").text("description", "Description", "");
  // One roll to start; the GM adds more (an attack and its damage, two costs…) in the Rolls block.
  s.roll("a_roll", "Roll", { via: "holder", die: "@holder.anemos_die", add: "arcana", costs: [{ key: "energy", amount: "10" }, { key: "focus", amount: "0" }] }, "die:d20", "#9f1239", 1);
  s.region("r_gm", "GM notes", [p(t("GM only: ", { bold: {}, textStyle: { color: "#fbbf24" } }), i("notes about this ability only the GM sees."))], { view: "gm", edit: "gm" });
  return s.snapshot({ type: "ability", name: "CA Ability", description: "An ability: category, range, duration and as many rolls as it needs, each with its own dice and Energy / Focus cost." }, legacyAbilityPage("r_gm"));
}

// --------------------------------------------------------------------------- items
export const POTENCY_HELP = "Brewed potions: how well it was brewed adds to (or takes from) its heal. A failed brew is inert, it heals nothing.";
/** The Heal HP step's value: the roll plus potency; nothing if the brew failed. */
export const HEAL_VALUE = "if(inert, 0, max(0, $heal + potency))";
export const MATERIAL_HELP = "For Blacksmithing. **Heat**: the range the metal must be kept in while hammering (set “to” 0 for materials that aren't heated: wood, leather). **Hardness**: harder metal moves less per blow but lasts longer. **Colour**: how it looks forged.";
export const INGREDIENT_HELP = "For Alchemy and Rune Making: recipes ask for it by name (or by this sheet, copies of it count).";
export const INK_HELP = "A liquid or ink for Rune Making. A rune drawn or carved with it takes its **colour**, and **glows** as brightly as its glow (0 = none, 100 = blazing), on the item and its picture.";
export const TOOL_HELP = "A tool for a craft, a carving needle, a pen, a smith's hammer, an alchemist's knife. For Rune Making, **Carved** means the rune is cut into the item and **Drawn** that it's drawn on; the tool used sets the look. Its **Skill** points are lent to whoever works with it, and its **Finest rune** is the smallest mark it can manage.";
export const TOOL_SKILL_HELP = "Temporary points on the craft's skill while this tool is the one in hand, a masterwork set lends a point or two, something improvised costs them. They count on Quick Craft rolls and on how steady the hand is in the minigame.";
export const TOOL_MIN_RUNE_HELP = "Rune Making: the smallest rune this tool can cut, as a share of the item it's cut into. A broad chisel can't do fine work (set it high); a jeweller's needle can (leave it at 4%). A finer tool fits more runes on one item.";
export const STATION_HELP = "A crafting station: a **Forge** for Blacksmithing, an **Alchemist Pot** for Alchemy, a **Runemaking Pen** for Rune Making. Open its sheet to craft, the craft opens right below, for whoever carries it; the first step you take puts you at the controls (only the GM can take over). Its Quick Craft bonus adds to Quick Craft rolls. The GM's **Station setup** picks which recipes can be made at it, so a better forge can make more. Any item can be made a station (Insert → Crafting station).";
export const PART_HELP = "A part forged at the anvil. Its quality comes from the hammering; its durability from keeping the heat right. Assemble parts into a weapon from Blacksmithing.";
export const LEGACY_TRAINING_HELP = "Using it raises that attribute or skill for good (and gives the matching point, so it doesn't use up the points they've earned), and adds any granted points to spend. One is used up each time.";
export const TRAINING_HELP = "Using it raises that attribute or skill for good, items are the only thing that move either of them. A negative number lowers it. One is used up each time.";
export const CONSUMABLE_HELP = "**Heal HP** rolls its dice and heals the owner. **Heal a wound** heals one of their open wounds up to the severity it treats, everything that wound was doing stops, and it stays on them as whatever it left behind. Using one takes it from the stack; the last one is gone.";
export const consumableLine = (): DocNode => p(muted("Heals "), val("heal_dice", { look: { bold: true } }), muted(" HP, or one wound up to "), val("heal_wounds", { look: { bold: true } }));
export const RUNE_HELP = "Attach it to a weapon or armor from that item's Runes list. The GM can also make it change values (Links → Changes values).";
export const CONTAINER_HELP_79 = "A Backpack raises its owner's carry weight by its capacity while equipped. A Storage Ring holds its own items (below).";
export const CONTAINER_HELP = "It weighs its own weight plus everything in it, and that all counts toward its owner's weight carried. In an inventory, the arrow on its row opens it to show what's inside. To put something in, use Move on that item, or drag it onto this. A Backpack also raises its owner's carry weight by its capacity while equipped.";
/**
 * A container's whole weight: itself, and everything in it (which may be
 * containers with things in them too). Its owner's Weight carried adds up
 * total weights, so what is in the bag is carried too.
 */
export const CONTAINER_TOTAL_WEIGHT = "weight * qty + stored";
export type ItemKind = "Weapon" | "Ranged Weapon" | "Armor" | "Consumable" | "Rune" | "Container" | "Currency" | "Ammunition" | "Miscellaneous" | "Training" | "Material" | "Ingredient" | "Ink" | "Tool" | "Part" | "Station" | "Scroll" | "Book";
/** Crafting supplies and parts (see kits/caCrafting.ts). */
export const CA_CRAFT_ITEM_KINDS: ItemKind[] = ["Material", "Ingredient", "Ink", "Tool", "Part", "Station", "Scroll"];

/** What a training item can raise: every attribute and skill, by name → value key. */
const RAISABLE = [...ATTRS.map((a) => ({ name: a.name, key: a.key, kind: "attribute" })), ...SKILLS.map((k) => ({ name: k.name, key: k.key, kind: "skill" }))];

/**
 * How an item's page is laid out.
 *
 * Its own function so the shape can be looked at without building a document
 * — the snapshot keeps the page as Yjs state, which is the right thing to
 * store and the wrong thing to make assertions about.
 */
export function itemPage(kind: ItemKind, keeping: DocNode[], body: DocNode[]): DocNode[] {
  return [
    block("summary", { display: "value", showLabel: false, look: { bold: true } }),
    // The bookkeeping folds away. Open everywhere except a book, where it is
    // between you and the page you opened it to read.
    fold(ITEM_FOLD_ID, "Item", keeping, kind !== "Book"),
    ...(body.length ? [hr(), ...body] : []),
  ];
}

/**
 * The bookkeeping line on an item: how many, how heavy, what it is worth.
 *
 * Its own function so a kit step can put a correct one back. An upgrade
 * rebuilt this line through a reader that dropped the words, leaving
 * "111010" and a tick box on every item in the game, and a repair needs the
 * real thing to put back rather than a second copy of it written out again.
 */
export function itemStatsLine(): DocNode {
  return p(
    muted("QTY "), val("qty", { look: { bold: true } }), "    ",
    muted("WEIGHT "), val("weight", { look: { bold: true } }), muted(" lb"), "    ",
    muted("VALUE "), val("value", { look: { bold: true, textColor: "#f97316" } }), "    ",
    muted("SELLS FOR "), val("sell_value", { look: { bold: true, textColor: "#facc15" } }), "    ",
    muted("EQUIPPED "), val("equipped", { display: "input" }),
  );
}

/** An ammunition's break chance and damage bonus, under its type. */
export function ammoStatsLine(): DocNode {
  return p(muted("BREAK CHANCE (%) "), val("break_chance", { look: { bold: true } }), "    ", muted("DAMAGE BONUS "), val("damage_bonus", { look: { bold: true } }));
}

/** Under a weapon's stats: how it's held, and which of the wielder's attributes its Attack adds. */
export function attackAttrLine(): DocNode {
  // Each value brings its own ? (its tooltip), so no second one is added here.
  return p(muted("HANDEDNESS "), val(WEAPON_HANDEDNESS_FIELD, { look: { bold: true } }),
    "    ", muted("ATTACK ADDS "), val(WEAPON_ATTACK_ATTR_FIELD, { look: { bold: true, color: GILT } }));
}

/** The chips at the top of an item's bookkeeping: what kind it is, what rank. */
export function itemChipsLine(): DocNode {
  return p(val("item_type", { display: "badge" }), " ", val("rank_tag", { display: "badge" }));
}

export function itemTemplate(kind: ItemKind): AgSnapshot {
  const s = new Sheet();
  s.text("summary", "Summary", "").tip("summary", SHEET_SUMMARY_HELP);
  s.choice("item_type", "Type", ITEM_TYPES, kind === "Training" ? "Consumable" : kind, ITEM_TYPE_COLORS)
    .choice("rank_tag", "Rank", ITEM_RANKS, ITEM_RANKS[0], ITEM_RANK_COLORS)
    .num("qty", "Qty", 1, { min: 0 }).num("weight", "Weight", kind === "Rune" || kind === "Currency" || kind === "Ink" || kind === "Ingredient" || kind === "Scroll" ? 0 : kind === "Material" ? 2 : 1, { min: 0, step: 0.1 })
    .calc("total_weight", "Total weight", kind === "Container" ? CONTAINER_TOTAL_WEIGHT : "weight * qty").num("value", "Value", kind === "Currency" ? 1 : 10, { min: 0 })
    .calc("coin_total", "Coins", `if(item_type == "Currency", qty * value, 0)`)
    .num("durability", "Durability", 100, { min: 0, max: 100, tooltip: DURABILITY_HELP }).calc("durability_max", "Max durability", "100")
    .calc("sell_value", "Sells for", SELL_VALUE_FORMULA).tip("sell_value", SELL_HELP).bool("equipped", "Equipped", false);

  const body: DocNode[] = [];
  const stats = itemStatsLine();

  if (kind === "Weapon") {
    s.choice(WEAPON_TYPE_FIELD, WEAPON_TYPE_LABEL, [NO_WEAPON_TYPE], NO_WEAPON_TYPE).tip(WEAPON_TYPE_FIELD, WEAPON_TYPE_HELP)
      .choice(WEAPON_HANDEDNESS_FIELD, WEAPON_HANDEDNESS_LABEL, [...WEAPON_HANDEDNESS], "One-handed").tip(WEAPON_HANDEDNESS_FIELD, WEAPON_HANDEDNESS_HELP);
    // Crafted weapons (and runes) raise these; the rolls add them.
    s.num("damage_bonus", "Damage bonus", 0, { tooltip: "Added to the Damage roll. Forging and runes raise it." }).num("accuracy", "Accuracy", 0, { tooltip: "Added to the Attack roll. A well-forged handle raises it." });
    s.calc(WEAPON_ATTACK_ATTR_FIELD, WEAPON_ATTACK_ATTR_LABEL, weaponAttackAttrFormula(), "text").tip(WEAPON_ATTACK_ATTR_FIELD, WEAPON_ATTACK_ATTR_HELP);
    s.roll("a_attack", "Attack", { via: "owner", die: "20", bonus: "accuracy", addFrom: WEAPON_ATTACK_ATTR_FIELD }, "die:d20", "#b45309", 1);
    // Damage Die: the wielder can spend Energy to roll more of the weapon's die.
    s.roll("a_damage", "Damage", { via: "owner", die: "8", bonus: "damage_bonus", scale: { step: String(defaultScaleStep(8)), pay: "energy" } }, "die:d8", "#b91c1c", 2);
    body.push(p(muted("WEAPON TYPE "), val(WEAPON_TYPE_FIELD, { look: { bold: true } }), "    ", muted("DAMAGE "), val("damage_bonus", { look: { bold: true } }), "    ", muted("ACCURACY "), val("accuracy", { look: { bold: true } })),
      attackAttrLine());
  }
  if (kind === "Ranged Weapon") {
    s.choice(WEAPON_TYPE_FIELD, WEAPON_TYPE_LABEL, [NO_WEAPON_TYPE], NO_WEAPON_TYPE).tip(WEAPON_TYPE_FIELD, WEAPON_TYPE_HELP)
      .choice(WEAPON_HANDEDNESS_FIELD, WEAPON_HANDEDNESS_LABEL, [...WEAPON_HANDEDNESS], "Two-handed ranged").tip(WEAPON_HANDEDNESS_FIELD, WEAPON_HANDEDNESS_HELP)
      .choice("ammo_type", "Ammo", AMMO_TYPES, "Arrow").tip("ammo_type", RANGED_AMMO_TIP)
      .text("range", "Range", "150 ft");
    s.num("damage_bonus", "Damage bonus", 0, { tooltip: "Added to the Damage roll. Crafting and runes raise it." }).num("accuracy", "Accuracy", 0, { tooltip: "Added to the Attack roll." });
    // Attack: d20 + accuracy, with matching ammunition equipped (none: no attack).
    s.calc(WEAPON_ATTACK_ATTR_FIELD, WEAPON_ATTACK_ATTR_LABEL, weaponAttackAttrFormula(), "text").tip(WEAPON_ATTACK_ATTR_FIELD, WEAPON_ATTACK_ATTR_HELP);
    s.roll("a_attack", "Attack", { via: "owner", die: "20", bonus: "accuracy", addFrom: WEAPON_ATTACK_ATTR_FIELD, uses: { ...RANGED_ATTACK_USES } }, "die:d20", "#b45309", 1);
    // Damage fires one: adds what it adds, then rolls whether it breaks.
    s.roll("a_damage", "Damage", { via: "owner", die: "8", bonus: "damage_bonus", scale: { step: String(defaultScaleStep(8)), pay: "energy" }, uses: { ...RANGED_DAMAGE_USES } }, "die:d8", "#b91c1c", 2);
    body.push(h(3, icon("Target", "#fb7185", 16), " Ranged ", tip(RANGED_HELP)),
      p(muted("WEAPON TYPE "), val(WEAPON_TYPE_FIELD, { look: { bold: true } }), "    ", muted("AMMO "), val("ammo_type", { display: "badge" }), "    ", muted("RANGE "), val("range", { look: { bold: true } })),
      p(muted("DAMAGE "), val("damage_bonus", { look: { bold: true } }), "    ", muted("ACCURACY "), val("accuracy", { look: { bold: true } })),
      attackAttrLine());
  }
  if (kind === "Ammunition") {
    s.choice("ammo_type", "Ammo category", AMMO_TYPES, "Arrow");
    s.num("break_chance", "Break chance", AMMO_BREAK_CHANCE, { min: 0, max: 100, tooltip: AMMO_BREAK_HELP })
      .num("damage_bonus", "Damage bonus", 0, { tooltip: AMMO_DAMAGE_HELP });
    body.push(h(3, icon("Target", "#fb923c", 16), " Ammunition ", tip(AMMO_HELP)), p(muted("TYPE "), val("ammo_type", { display: "badge" })), ammoStatsLine());
  }
  if (kind === "Training") {
    // Manuals, pills, elixirs: using one raises an attribute or a skill for good.
    // There are no points to spend any more — an item is the only thing that
    // moves either of them, so it moves the value itself.
    s.choice("raises", "Raises", ["Nothing", ...RAISABLE.map((r) => r.name)], "Nothing")
      .num("raise_by", "Raises by", 1, { min: -10, max: 10 })
      .calc("raise_key", "Value it raises", RAISABLE.reduceRight((acc, r) => `if(raises == "${r.name}", "${r.key}", ${acc})`, `""`), "text")
      .calc("raise_kind", "Kind it raises", RAISABLE.reduceRight((acc, r) => `if(raises == "${r.name}", "${r.kind}", ${acc})`, `""`), "text");
    const use = s.action("a_train", "Use", [
      { type: "message", text: "{name} has to be in someone's inventory to be used.", when: "count(@owner.name) == 0" },
      { type: "stop", when: "count(@owner.name) == 0" },
      { type: "modify", target: "@owner.{raise_key}", op: "add", value: "raise_by", when: 'raise_key != ""' },
      { type: "message", text: "{@owner.name} used {name}." },
      { type: "modify", target: "qty", op: "subtract", value: "1" },
      { type: "remove", target: "self", when: "qty <= 0" },
    ], "#7c3aed", "owners", { icon: "fa-solid fa-scroll", showName: true, showIcon: true, listed: true, sortOrder: 0 });
    body.push(
      h(3, icon("BookOpen", "#c084fc", 16), " Training ", tip(TRAINING_HELP)),
      p(muted("RAISES "), val("raises", { display: "input" }), muted("  BY "), val("raise_by", { display: "input" })),
      p(button(use, "Use")),
    );
  }
  if (kind === "Armor") {
    s.num("armor_dc", "DC bonus", 1);
    s.modifier("owner", "dc", "armor_dc", "equipped", "Armor while equipped");
    // An input, not bold text: this is the number the GM sets on the armor,
    // and written as a plain value there was nothing to type in.
    body.push(h(3, icon("Shield", GILT, 16), " Defense"), p(muted("Adds "), val("armor_dc", { display: "input" }), muted(" to the owner's DC while equipped.")));
  }
  if (kind === "Consumable") {
    s.dice("heal_dice", "Heals (HP)", "2d6").choice("heal_wounds", "Heals wounds up to", ["None", "Minor", "Moderate", "Severe"], "Minor", SEVERITY_COLORS)
      // Brewed potions: their potency (by how well they were brewed) adds to the heal; a failed brew is inert.
      .num("potency", "Potency", 0, { tooltip: POTENCY_HELP }).bool("inert", "Inert", false)
      .calc("heal_rank", "Heal level", `if(heal_wounds == "Severe", 3, if(heal_wounds == "Moderate", 2, if(heal_wounds == "Minor", 1, 0)))`);
    const used = (): AgActionStep[] => [
      { type: "modify", target: "qty", op: "subtract", value: "1" },
      { type: "remove", target: "self", when: "qty <= 0" },
    ];
    const healHp = s.action("a_heal_hp", "Heal HP", [
      { type: "roll", name: "heal", expr: "heal_dice", label: "Heal" },
      { type: "modify", target: "@owner.hp", op: "add", value: HEAL_VALUE },
      { type: "modify", target: "@owner.hp", op: "set", value: "min(@owner.hp, @owner.hp_max)" },
      ...used(),
    ], "#15803d");
    const healWound = s.action("a_heal_wound", "Heal a wound", [
      { type: "choose", name: "wound", from: "@owner.wounds", filter: "severity_rank <= @source.heal_rank && !healed", prompt: "Which wound does it heal?" },
      // Healed, not deleted: what it did stops, and the sheet stays to be
      // written up as whatever it left behind.
      { type: "modify", target: "@wound.healed", op: "set", value: "1" },
      ...used(),
    ], "#0f766e");
    body.push(
      h(3, icon("FlaskConical", "#34d399", 16), " Use ", tip(CONSUMABLE_HELP)),
      p(button(healHp, "Heal HP"), " ", button(healWound, "Heal a wound")),
      consumableLine(),
    );
  }
  if (kind === "Rune") {
    s.text("boosts", "Boosts", "Damage +2");
    body.push(h(3, icon("Gem", "#c084fc", 16), " Boosts ", tip(RUNE_HELP)), block("boosts", { display: "value", showLabel: false, look: { bold: true } }));
  }
  if (kind === "Container") {
    s.choice("container_kind", "Kind", ["Backpack", "Storage Ring"], "Backpack").num("capacity", "Capacity", 20, { min: 0 })
      .calc("stored", "Stored weight", "sum(@contents.total_weight)");
    s.modifier("owner", "weight_capacity", "capacity", `equipped && container_kind == "Backpack"`, "Backpack capacity while equipped");
    body.push(
      h(3, icon("Backpack", GILT, 16), " Container ", tip(CONTAINER_HELP)),
      p(muted("KIND "), val("container_kind", { look: { bold: true } }), "    ", muted("CAPACITY "), val("capacity", { look: { bold: true } }), muted(" lb    STORED "), val("stored", { look: { bold: true } })),
      links("contents", [{ ref: "item_type", display: "badge" }, { ref: "qty", display: "input", label: "Qty" }, { ref: "weight", display: "value", label: "Wt", suffix: "lbs" }], {
        layout: "cards", add: { types: ["item"], reverse: "container", existing: true }, remove: "disconnect", emptyText: "Empty.",
      }),
    );
  }
  if (kind === "Material") {
    s.num("heat_min", "Heat from", 55, { min: 0, max: 100 }).num("heat_max", "Heat to", 78, { min: 0, max: 100 })
      .num("hardness", "Hardness", 4, { min: 0, max: 10 }).text("metal_color", "Colour", "#9ca3af", { isColor: true });
    body.push(h(3, icon("Hammer", "#fb923c", 16), " Smithing ", tip(MATERIAL_HELP)),
      p(muted("HEAT "), val("heat_min", { display: "input" }), muted(" to "), val("heat_max", { display: "input" }), muted("°    HARDNESS "), val("hardness", { display: "input" }), muted("    COLOUR "), val("metal_color", { display: "input" })));
  }
  if (kind === "Ingredient") body.push(h(3, icon("FlaskConical", "#86efac", 16), " Ingredient ", tip(INGREDIENT_HELP)));
  if (kind === "Ink") {
    s.text("ink_color", "Ink colour", "#a78bfa", { isColor: true }).num("ink_glow", "Glow", 60, { min: 0, max: 100 });
    body.push(h(3, icon("Droplet", "#f0abfc", 16), " Ink ", tip(INK_HELP)), p(muted("COLOUR "), val("ink_color", { display: "input" }), muted("    GLOW "), val("ink_glow", { display: "input" })));
  }
  if (kind === "Tool") {
    s.choice("mark_style", "Mark style", ["Carved", "Drawn"], "Carved", { Carved: "#d6d3d1", Drawn: "#c4b5fd" })
      .num("tool_skill", "Skill points", 0, { min: -5, max: 5, tooltip: TOOL_SKILL_HELP })
      .num("tool_min_rune", "Finest rune", 4, { min: 4, max: 80, tooltip: TOOL_MIN_RUNE_HELP });
    body.push(h(3, icon("PenTool", "#fdba74", 16), " Tool ", tip(TOOL_HELP)),
      p(muted("MARKS "), val("mark_style", { display: "input" }), muted("    SKILL "), val("tool_skill", { display: "input" }), muted("    FINEST RUNE "), val("tool_min_rune", { display: "input" }), muted("%")));
  }
  if (kind === "Station") {
    s.choice("station_for", "Station for", ["Blacksmithing", "Alchemy", "Rune Making"], "Blacksmithing", { Blacksmithing: "#f97316", Alchemy: "#34d399", "Rune Making": "#a78bfa" })
      .num("station_bonus", "Quick Craft bonus", 0, { min: -5, max: 10, tooltip: "Added to Quick Craft rolls made with it (a master's forge, a cracked pot…)." });
    body.push(h(3, icon("Anvil", "#fb923c", 16), " Crafting station ", tip(STATION_HELP)), p(muted("FOR "), val("station_for", { display: "badge" }), muted("    QUICK CRAFT "), val("station_bonus", { display: "input" })), craftBenchNode());
  }
  if (kind === "Scroll") {
    s.text("teaches", "Teaches (sheet)", "").text("teaches_name", "Teaches", "").text("craft", "Crafting setup", "");
    body.push(...scrollNodes());
  }
  if (kind === "Part") {
    s.text("part_of", "Part of", "").text("part_role", "Role", "").text("material", "Material", "").num("quality", "Quality", 0)
      .num("damage_bonus", "Damage bonus", 0).num("accuracy", "Accuracy", 0).text("craft_tier", "Tier", "").text("metal_color", "Colour", "#9ca3af", { isColor: true });
    body.push(h(3, icon("Hammer", "#cbd5e1", 16), " Forged part ", tip(PART_HELP)),
      p(muted("PART OF "), val("part_of", { look: { bold: true } }), "    ", muted("MATERIAL "), val("material", { look: { bold: true } })),
      p(muted("QUALITY "), val("quality", { look: { bold: true } }), muted("%    DAMAGE "), val("damage_bonus", { look: { bold: true } }), muted("    ACCURACY "), val("accuracy", { look: { bold: true } })));
  }
  if (kind === "Book") {
    body.push(
      h(3, icon("BookOpen", GILT, 16), " Pages ", tip(BOOK_HELP)),
      pages(BOOK_PAGES_ID, [
        { content: [p(t("Write here.", { bold: {} })), p(muted("Add a page with the button below. Turn with the arrows, two pages open side by side when the window is wide enough."))] },
        { content: [p()] },
      ]),
    );
  }
  // Every item can have rolls (a weapon starts with Attack and Damage) and effects on its owner.
  body.push(...itemRollsNodes(), ...effectsNodes("owner", "equipped", ITEM_EFFECTS_HELP));
  if (RUNEABLE_KINDS.includes(kind)) body.push(...runeSlotNodes());

  s.region("r_gm", "GM notes", [p(t("GM only: ", { bold: {}, textStyle: { color: "#fbbf24" } }), i("notes about this item only the GM sees."))], { view: "gm", edit: "gm" });
  // The bookkeeping — what it is, what it weighs, what it sells for — folded
  // into one block. It matters when you are pricing something and is in the
  // way every other time; on a book it is in the way always, because you
  // opened it to read the page.
  const keeping: DocNode[] = [
    itemChipsLine(),
    section("r_gm", { bg: "#451a0322", outline: "#f59e0b66", radius: 8, padding: 8 }),
    stats,
    block("durability", { maxRef: "durability_max", display: "bar", label: "Durability", showLabel: true, look: { color: "#22c55e", height: 8, radius: 4, labelPos: "left", numbers: "fraction", width: 60 } }),
  ];
  const page: DocNode[] = itemPage(kind, keeping, body);
  const out = s.snapshot({
    type: "item", name: kind === "Miscellaneous" ? "CA Miscellaneous" : kind === "Training" ? "CA Training Item" : `CA ${kind}`, playersCanCreate: true,
    description: { Weapon: "Weapon Type, Attack and Damage rolls (add more), runes.", "Ranged Weapon": "A bow, crossbow, blowgun or gun: it needs equipped ammunition of its Ammo category to Attack and roll Damage; each Damage roll may break the piece fired; runes.", Armor: "Adds to the owner's DC while equipped; runes.", Consumable: "Use it to heal HP or a wound; the stack goes down.", Rune: "Boosts; attach it to a weapon or armor.", Container: "Backpack (more carry weight) or Storage Ring. Holds other items, and weighs what it holds.", Currency: "Coins: quantity × value counts toward Currency.", Ammunition: "Arrows, bolts, shot: a break chance (10%) and a damage bonus (0).", Miscellaneous: "Anything else: crafters, beast orbs, trinkets.", Training: "Manuals, pills, elixirs: using one permanently raises an attribute or skill, or grants points to spend.", Material: "A smithing material: heat range, hardness, colour.", Ingredient: "An alchemy or rune ingredient.", Ink: "A liquid or ink: its colour and glow show on runes drawn with it.", Tool: "A carving tool or pen: runes made with it look carved or drawn.", Part: "A forged weapon part, ready to assemble.", Station: "A crafting station: a forge, an alchemist's pot, a rune pen. Its sheet is where its holder crafts.", Scroll: "Teaches a blueprint, alchemy recipe or rune to whoever carries it.", Book: "A book with pages you turn between, two side by side when there is room. Tick Scroll on the pages block to take the pages away and leave one long sheet. An ordinary sheet otherwise, GM notes and all." }[kind],
  }, page);
  // The page it was built from, kept alongside the document it became: the
  // document is the right thing to store and the wrong thing to read back.
  return Object.assign(out, { __page: page });
}

// --------------------------------------------------------------------------- wounds & traits
/** Focus: current / max and its bar, kept by hand (it's spent targeting an enemy — nothing to do with wounds). */
export const FOCUS_NOTE = "Spent to choose where a wound lands on an opponent. The choice is yours when your attack beats their DC by 5 or more, the same roll that wounds them:\nWhere | Focus\nBody | 2\nArm or leg | 4\nHead | 6\n\n6 to start, +1 on each rank up and on Pillars 3, 5, 7 and 9. Resets on a long rest. Click the bar to spend or restore it.";
/** What it said before the aiming costs went up and the 5-over rule was spelled out. */
export const LEGACY_FOCUS_COSTS_NOTE = "Spent to choose where a wound lands on an opponent, when you get to choose:\nWhere | Focus\nBody | 0\nArm or leg | 2\nHead | 4\n\n6 to start, +1 on each rank up and on Pillars 3, 5, 7 and 9. Resets on a long rest. Click the bar to spend or restore it.";
export const LEGACY_FOCUS_NOTE = "Spent to choose where a wound lands on an opponent, when you get to choose:\nWhere | Focus\nBody | 0\nArm or leg | 2\nHead | 4\n\n6 to start, +1 per star. Resets on a long rest. Click the bar to spend or restore it.";
/** A wound's severity and location, at the top of its page. */
export const woundBadges = (): DocNode => p(val("severity", { display: "badge" }), " ", val("location", { display: "badge" }), " ", val("state", { display: "badge" }));

export const TABLE_TOKEN_DESCRIPTION = "A favour a character holds at the Table, the GM hands it out, the player spends it. Write what it does in What it does; that is the text shown when anyone hovers it in the Table. The sheet stays in the library once it is spent, so the same token can be given again.";
export const TABLE_TOKEN_WHAT_HELP = "What spending this token does, in a sentence. This is what the Table shows when you hover it, so write it for the player holding it, \"Before any d20 roll, count it as an automatic critical success.\"";

/** A token handed out at the Table. The Table only ever offers these. */
export const TABLE_SHEET_NAME = "The Table";
export const TABLE_SHEET_DESCRIPTION = "What belongs to the whole group rather than to any one character: the fate slots, the tokens each player is holding, and whatever else the table needs written down. An ordinary sheet: write on it like any other.";
export const fateBlock = (): DocNode => ({ type: "agFate", attrs: {} });
export const tokensBlock = (): DocNode => ({ type: "agTokens", attrs: {} });

/** The Table's page: two live blocks, and room to write between them. */
export function tableSheetPage(): DocNode[] {
  return [
    p(i("Everything here is the whole table's. Write on this page like any other sheet, the two blocks below stay live.")),
    hr(),
    h(3, icon("Flame", "#f43f5e", 16), " Fate"),
    fateBlock(),
    h(3, icon("Coins", GILT, 16), " Tokens"),
    tokensBlock(),
    hr(),
    h(3, icon("ScrollText", GILT, 16), " Notes"),
    p(muted("Where you left off, what everyone knows, house rules for tonight \u2014 anything the table should have in front of them.")),
    p(),
  ];
}
export function tableTemplate(): AgSnapshot {
  const s = new Sheet();
  return s.snapshot({ type: "table", name: "CA Table", playersCanCreate: false, description: TABLE_SHEET_DESCRIPTION }, tableSheetPage());
}
export function tableTemplateSnapshot(): AgSnapshot { return tableTemplate(); }

export function tableTokenTemplateSnapshot(): AgSnapshot { return tableTokenTemplate(); }

export const HERO_TOKEN_NAME = "Hero's Token";
export const HERO_TOKEN_WHAT = "Can be used before any d20 roll to count it as an automatic critical success!";

/**
 * One ready-made token, so the Table has something in it the first time it is
 * opened and the shape of the thing is obvious.
 *
 * Does nothing once the campaign has any token of its own — a GM who has
 * started writing their own doesn't want ours appearing beside them.
 */
/**
 * The campaign's one Table sheet. Does nothing if it already has one.
 *
 * Everyone can see it — it is the group's page, and a player who cannot open
 * it cannot spend a token off it — but only the GM writes on it.
 */
export async function addTableSheet(store: ScopeStore, cs: ChangeSet): Promise<AgNote | null> {
  if (store.scope.kind !== "campaign") return null;
  const notes = Array.from(store.notes.values());
  if (notes.some((n) => !n.isTemplate && n.type === "table")) return null;
  const tmpl = notes.find((n) => n.isTemplate && n.type === "table");
  if (!tmpl) return null;
  const made = await createFrom(store, tmpl, TABLE_SHEET_NAME, {}, cs);
  await store.putNote({ ...made, acl: { view: "everyone", edit: "gm" } }, cs);
  return made;
}

export async function addExampleTableToken(store: ScopeStore, cs: ChangeSet): Promise<AgNote | null> {
  const notes = Array.from(store.notes.values());
  if (notes.some((n) => !n.isTemplate && n.type === "table_token")) return null;
  const tmpl = notes.find((n) => n.isTemplate && n.type === "table_token");
  if (!tmpl) return null;
  return createFrom(store, tmpl, HERO_TOKEN_NAME, { what: HERO_TOKEN_WHAT }, cs);
}

export const BLANK_TOKEN_NAME = "New Token";

/**
 * An empty token beside the worked example, to start the next one from.
 *
 * The template it is made from is in the library, but a blank sheet sitting
 * next to Hero's Token is the thing you reach for: rename it, write what it
 * does, and it is a token. Make another from the Table's own "Make a new
 * one…", which leaves this one where it is.
 */
export async function addBlankTableToken(store: ScopeStore, cs: ChangeSet): Promise<AgNote | null> {
  const notes = Array.from(store.notes.values());
  if (notes.some((n) => !n.isTemplate && n.type === "table_token" && n.name === BLANK_TOKEN_NAME)) return null;
  const tmpl = notes.find((n) => n.isTemplate && n.type === "table_token");
  if (!tmpl) return null;
  return createFrom(store, tmpl, BLANK_TOKEN_NAME, {}, cs);
}
function tableTokenTemplate(): AgSnapshot {
  const s = new Sheet();
  s.text("what", "What it does", "").tip("what", TABLE_TOKEN_WHAT_HELP);
  const page: DocNode[] = [
    hr(),
    h(3, icon("Coins", GILT, 16), " What it does"),
    p(val("what")),
  ];
  return s.snapshot({ type: "table_token", name: "CA Table Token", playersCanCreate: false, description: TABLE_TOKEN_DESCRIPTION }, page);
}

function woundTemplate(): AgSnapshot {
  const s = new Sheet();
  s.text("summary", "Summary", "").tip("summary", SHEET_SUMMARY_HELP);
  s.choice("severity", "Severity", SEVERITIES, "Minor", SEVERITY_COLORS).choice("location", "Location", LOCATIONS, "Body", LOCATION_COLORS)
    .calc("severity_rank", "Severity level", `if(severity == "Severe", 3, if(severity == "Moderate", 2, 1))`);
  s.bool("healed", "Healed").tip("healed", WOUND_HEALED_HELP)
    .calc("open", "Still open", "if(healed, 0, 1)")
    .calc("state", "State", WOUND_STATE_FORMULA, "text").choiceColors("state", WOUND_STATE_COLORS);
  // Healing is a switch, not a delete: it leaves the sheet to be written up.
  const heal = s.action("a_treat", "Heal", [{ type: "modify", target: "healed", op: "set", value: "if(healed, 0, 1)" }], "#15803d");
  const page: DocNode[] = [
    block("summary", { display: "value", showLabel: false, look: { bold: true } }),
    woundBadges(),
    ...effectsNodes("bearer", WOUND_HEALED_CONDITION, WOUND_EFFECTS_HELP),
    hr(),
    p(button(heal, "Heal", { color: "#15803d" }), " ", tip(WOUND_HEAL_HELP)),
  ];
  return s.snapshot({ type: "wound", name: "Wound", playersCanCreate: true, description: "A wound with severity, location and effects that really change its bearer's values (skills, speed…). Healing keeps it and stops the effects, so it can be written up as the scar it left." }, page);
}

export const DC_SAVE_HELP = "Leave this alone unless the trait is what decides how its holder defends. Pick a saving throw and their DC becomes that one instead of Might's, for as long as they have the trait. Only give this to one of a character's traits.";
export const DC_SAVE_N_HELP = "Which saving throw the DC comes from: 0 or 1 for Might, 2 Finesse, 3 Constitution, 4 Will, 5 Anemos, 6 Intelligence. A trait that decides how you defend sets this by itself \u2014 leave it at 0 otherwise.";
export const TRAIT_EFFECTS_HELP = "What this trait changes on its holder, for as long as they have it.";
export const TRAIT_ROLLS_HELP = "Rolls this trait gives the character who has it, they roll and pay. Hold a roll for advantage, disadvantage or a modifier. They show when you hover the trait on the character's Overview.";
/** A trait's rolls heading and block (rolled and paid by its holder). */
export function traitRollsNodes(): DocNode[] {
  return [h(3, icon("Dices", GILT, 16), " Rolls ", tip(TRAIT_ROLLS_HELP)), rolls("holder", ["energy", "focus"], "#b45309", SECTION_LOOK)];
}
// --------------------------------------------------------------------------- species
export const SPECIES_TRAITS_HELP = "Every character of this species gets these traits, and keeps them in step: add one here and it appears on all of them, take it away and it goes. Each character gets its own copy, so a GM can tweak one character's version without touching the others.";
export const SPECIES_EFFECTS_HELP = "What being this species changes on its members, for as long as they are one. For a whole packaged ability, make it a trait above instead.";
export const SPECIES_BODY_HELP = "What every one of them is like in the body, only things that are true of the species itself. Lifespan comes off rank and languages off the character, so neither belongs here. These are to be read off while making a character: filling them in doesn't move a character's own numbers on its own; a trait or an effect does that.";
export const SPECIES_MEMBERS_HELP = "Every character of this species. They arrive here by picking the species on their own sheet, not by being added here.";
export const SPECIES_SUMMARY_HELP = "One line, shown wherever the species is listed.";

/** The traits block on a species: what everyone of this kind gets. */
export const SPECIES_TRAIT_COLUMNS = [{ ref: "summary", display: "value", label: "" }];
export const SPECIES_TRAIT_CONFIG = {
  layout: "icons", expand: "page", iconSize: 44,
  // No copy here: these are the originals the species hands out. Each member
  // gets its own copy when it picks the species (see server/agnostic/species.ts).
  add: { types: ["trait"], reverse: "of_species", existing: true },
  remove: "disconnect", emptyText: "No traits yet: press Add to give this species one.",
};

/**
 * A species: a blank for the GM to fill in.
 *
 * Deliberately empty of content. Every table's races are its own, so the
 * template ships with the shape and none of the substance: somewhere to say
 * what the species is like, somewhere to list the traits it grants, and
 * somewhere for effects that need no trait of their own.
 */
export function speciesTemplate(): AgSnapshot {
  const s = new Sheet();
  s.text("summary", "Summary", "").tip("summary", SPECIES_SUMMARY_HELP);
  // The body of the thing, mirroring the chips at the top of a character so a
  // player can read one off the other while making a character.
  // What a species fixes and nothing else. Lifespan comes off rank and
  // languages off the character, so neither is a fact about the species and
  // putting them here would only be a second place to contradict the sheet.
  s.choice("size", "Size", ["Tiny", "Small", "Medium", "Large", "Huge"], "Medium")
    .num("speed", "Speed", 30, { min: 0 })
    .num("fly_speed", "Fly speed", 0, { min: 0 })
    .num("swim_speed", "Swim speed", 0, { min: 0 });
  s.tip("speed", SPECIES_BODY_HELP);

  const page: DocNode[] = [
    block("summary", { display: "value", showLabel: false, look: { bold: true } }),
    hr(),
    h(3, icon("Ruler", GILT, 16), " The body of it ", tip(SPECIES_BODY_HELP)),
    p(
      muted("SIZE "), val("size", { display: "input" }), "    ",
      muted("SPEED "), val("speed", { display: "input" }), muted(" ft"), "    ",
      muted("FLY "), val("fly_speed", { display: "input" }), muted(" ft"), "    ",
      muted("SWIM "), val("swim_speed", { display: "input" }), muted(" ft"),
    ),
    hr(),
    h(3, icon("Star", GILT, 18), " Traits every one of them has ", tip(SPECIES_TRAITS_HELP)),
    links(SPECIES_TRAITS_LABEL, SPECIES_TRAIT_COLUMNS, SPECIES_TRAIT_CONFIG),
    hr(),
    ...effectsNodes("members", "", SPECIES_EFFECTS_HELP),
    hr(),
    h(3, icon("Users", GILT, 16), " Who is one ", tip(SPECIES_MEMBERS_HELP)),
    links("members", [], { layout: "icons", iconSize: 36, add: null, remove: "none", emptyText: "Nobody yet: a character picks its species on its own sheet." }),
  ];
  return s.snapshot(
    { type: "species", name: "CA Species", description: "A species (a race): what they are like, and the traits every one of them has. Blank on purpose: fill it in with your own." },
    page,
  );
}

function traitTemplate(): AgSnapshot {
  const s = new Sheet();
  s.text("summary", "Summary", "");
  // A trait can move its holder's DC onto another saving throw (a stance that
  // defends on Finesse, say). "Leave it on Might" on every trait but the one.
  s.choice("dc_save", DC_SAVE_LABEL, DC_SAVE_CHOICES, DC_SAVE_NONE)
    .tip("dc_save", DC_SAVE_HELP)
    .calc("dc_save_n", `${DC_SAVE_LABEL} (number)`, DC_SAVE_PICK);
  s.modifier("holder", "dc_save_n", "dc_save_n", "dc_save_n > 0", DC_SAVE_EFFECT_LABEL);
  // And which attribute its holder rolls initiative with, the same way.
  s.choice("init_attr", INIT_ATTR_LABEL, INIT_ATTR_CHOICES, INIT_ATTR_NONE)
    .tip("init_attr", INIT_ATTR_PICK_HELP)
    .calc("init_attr_n", `${INIT_ATTR_LABEL} (number)`, INIT_ATTR_PICK);
  s.modifier("holder", "init_attr_n", "init_attr_n", "init_attr_n > 0", INIT_ATTR_EFFECT_LABEL);
  const page: DocNode[] = [
    block("summary", { display: "value", showLabel: false, look: { bold: true } }),
    p(muted("Defends on "), val("dc_save", { display: "input" }), "    ", muted("Initiative on "), val("init_attr", { display: "input" })),
    hr(),
    ...traitRollsNodes(),
    ...effectsNodes("holder", "", TRAIT_EFFECTS_HELP),
  ];
  return s.snapshot({ type: "trait", name: "Trait", description: "A trait: a summary line, a description, optional effects and rolls." }, page);
}

export function speciesTemplateSnapshot(): AgSnapshot { return speciesTemplate(); }

export const SHEET_SUMMARY_HELP = "One line saying what this is. It shows at the top of the sheet and wherever the sheet is listed \u2014 the description goes here rather than in the page below it.";

// --------------------------------------------------------------------------- languages as sheets
/** Where languages live: the blank to build from, and the languages themselves. */
export const LANGUAGES_FOLDER = "Languages";
export const LANGUAGE_SHEETS_FOLDER = "Languages";

/** The one every campaign starts with: plain English, no symbols to draw. */
export const COMMON_LANGUAGE = "Common";

export const LANGUAGE_SUMMARY_HELP = "One line on who speaks it and where it comes from. Shown wherever the language is listed, including in the box where a character picks the ones it knows.";
export const LANGUAGE_PLAIN_HELP = "On for a language that is simply written in English, like Common. Nothing is converted and there is nothing to draw: it is here so a character can say it knows it. Off for anything with its own writing.";
export const LANGUAGE_DIRECTION_HELP = "Which way the writing runs when a passage is converted. Left to right like English, right to left like Arabic, or in columns from the top like traditional Japanese. Change it and every passage already written in this language re-lays itself out, because the symbols are stored in the order they were written rather than in the order they are shown.";
export const LANGUAGE_SHAPES_HELP = "The symbols themselves, as the strokes they were drawn with. Everyone can see these: they are on the page in front of them either way. What they cannot see is which letter each one stands for, which is the key below.";
export const LANGUAGE_KEY_HELP = "Which letter or pair each symbol stands for. This is the secret half: anybody who has it can read every passage written in this language, one symbol at a time. It is kept from players whose characters do not know the language, by the server rather than by the page, so opening the developer tools does not get around it.";
/**
 * The languages a character can read, as connections rather than words.
 *
 * It used to be a text box, so "Old Veridish" was a string and nothing
 * else: nothing could tell whether two characters meant the same
 * language, and nothing could act on it. Picking from the campaign's
 * own languages means a passage written in one is readable by exactly
 * the people whose characters have it, worked out rather than kept by
 * hand, and changing live the moment a character is given one.
 */
export const CHARACTER_LANGUAGES_CONFIG = {
  // A row of name tags, the size the typed-in box was. "chips" was not
  // one of the layouts the browser knew, so this quietly came out as a
  // one column table; a heading and a section of its own is a lot of
  // furniture for three words, and the tags read the way the typed box
  // did.
  layout: "tags",
  add: { types: ["language"], reverse: "speakers", existing: true },
  remove: "disconnect",
  emptyText: "None yet: press Add.",
};
export const CHARACTER_LANGUAGES_HELP = "The languages this character can read. Picked from the campaign's languages rather than typed, so a passage written in one of them opens for this character's player the moment you add it here, with nothing to reload.";

export const LANGUAGE_ON_HELP = "Which pairs and compounds this language actually uses. The twenty six letters are on from the start; everything else is off until you say this language has it, because no language has all of them and a hundred and seven to scroll past is not a place to begin. Turning one on adds it to the key to be drawn, and the writing starts using it. Turning it off puts the words back to single letters without throwing the drawing away, so you can change your mind.";

export const LANGUAGE_TRACE_HELP = "A picture behind each symbol to trace, for an alphabet drawn on paper or in another program. Put one on the symbol you are drawing, set how strongly it shows, and draw over it. The picture is only ever a guide: what gets written is the strokes you draw, so taking it away afterwards changes nothing.";

export const LANGUAGE_SPEAKERS_HELP = "Who can read it. Filled in from the characters that have this language on their own sheet, so it keeps itself right: give a character the language and its player can read every passage in it from that moment, with nothing to reload.";

// --------------------------------------------------------------------------- skills as sheets
/** Where skills live: the blank to build from, and the skills themselves. */
export const SKILLS_FOLDER = "Skills";
export const SKILL_TEMPLATES_FOLDER = "Skills/Skill Templates";
export const SKILL_SHEETS_FOLDER = "Skills/Skills";

export const SKILL_SUMMARY_HELP = "What this skill is for. It is what the Skills table shows in its “What it's for” column on every character that has the skill.";
export const SKILL_ATTR_HELP = "Which attribute this skill hangs off. A character's bonus is that attribute plus their own pick, and that is what the d20 is added to. Leave it on its own for a skill that stands alone.";
export const SKILL_DEFAULT_HELP = "Whether a brand new character starts with this skill. Turn it off and nobody starts with it, it stays in “Add a skill” for whoever wants it. Changing this does not add or remove it from characters that already exist.";
export const SKILL_KEY_HELP = "The name this skill goes by inside the app, on every character that has it. Set when the skill is made and left alone afterwards: renaming the sheet changes what everyone sees, while this keeps every character's number attached to it.";
export const SKILL_SHEET_NOTE = "Rename it, change what it's for or which attribute it hangs off, and every character that has this skill follows. Their own picks are their own and are never touched.";

/**
 * A skill: a blank for the GM to fill in.
 *
 * A skill used to be three values written onto every character and a list in
 * the code. As a sheet it is one thing in one place: change what it is for
 * here and every character that has it says the same, which is what you want
 * the moment there is more than one character.
 *
 * What stays the character's own is the pick — how good *they* are at it.
 * Nothing here touches that.
 */
export function skillTemplate(): AgSnapshot {
  const s = new Sheet();
  s.text("summary", "Summary", "").tip("summary", SKILL_SUMMARY_HELP);
  s.choice("attribute", "Attribute", SKILL_ATTR_CHOICES, SKILL_ATTR_NONE).tip("attribute", SKILL_ATTR_HELP);
  s.bool("on_by_default", "On by default", false);
  s.tip("on_by_default", SKILL_DEFAULT_HELP);
  s.text("skill_key", "Goes by", "").tip("skill_key", SKILL_KEY_HELP);

  const page: DocNode[] = [
    block("summary", { display: "value", showLabel: false, look: { bold: true } }),
    hr(),
    p(muted("HANGS OFF "), val("attribute", { display: "input" }), "    ", muted("ON BY DEFAULT "), val("on_by_default", { display: "input" })),
    p(muted(SKILL_SHEET_NOTE)),
  ];
  return s.snapshot(
    { type: "skill", name: "CA Skill", description: "A skill: what it's for, which attribute it hangs off, and whether a new character starts with it. Blank on purpose: fill it in with your own." },
    page,
  );
}
export function skillTemplateSnapshot(): AgSnapshot { return skillTemplate(); }

/** The sheet for one skill the kit already knows, filled in and filed. */
export function skillSheetValues(k: { key: string; name: string; parent: string; desc: string }, onByDefault: boolean): Record<string, AgValue> {
  const attr = ATTRS.find((a) => a.key === k.parent);
  return {
    summary: k.desc,
    attribute: attr ? attr.name : SKILL_ATTR_NONE,
    on_by_default: onByDefault,
    skill_key: k.key,
  };
}


// --------------------------------------------------------------------------- weapon types
export const WEAPON_TYPE_SUMMARY_HELP = "One line, shown wherever this kind of weapon is listed.";
export const WEAPON_TYPE_WEAPONS_HELP = "Every weapon of this kind. They arrive here by naming this kind in their own Weapon Type box, not by being added here.";

/**
 * A kind of weapon: a blank for the GM to fill in.
 *
 * Blank because every table's weapons are its own. All it must say is the
 * two things a trait reads — how the kind reaches, and how many hands it
 * takes — so that "advantage with any melee weapon" needs no list of which
 * kinds are melee.
 */
export function weaponTypeTemplate(): AgSnapshot {
  const s = new Sheet();
  s.text("summary", "Summary", "").tip("summary", WEAPON_TYPE_SUMMARY_HELP);
  s.choice(WEAPON_REACH_FIELD, "Reach", [...WEAPON_REACHES], "Melee").tip(WEAPON_REACH_FIELD, WEAPON_REACH_HELP)
    .choice(WEAPON_HANDS_FIELD, "Hands", [...WEAPON_HANDS], "One-handed").tip(WEAPON_HANDS_FIELD, WEAPON_HANDS_HELP);

  const page: DocNode[] = [
    block("summary", { display: "value", showLabel: false, look: { bold: true } }),
    hr(),
    h(3, icon("Swords", GILT, 16), " What kind it is ", tip(WEAPON_REACH_HELP)),
    p(muted("REACH "), val(WEAPON_REACH_FIELD, { display: "input" }), "    ", muted("HANDS "), val(WEAPON_HANDS_FIELD, { display: "input" })),
    p(muted("A weapon of this kind starts with this reach and hands as its Handedness, and changing them here changes every weapon of this kind. A trait can favour this kind by name, or every weapon held the same way.")),
    hr(),
    h(3, icon("Package", GILT, 16), " Weapons of this kind ", tip(WEAPON_TYPE_WEAPONS_HELP)),
    links("weapons_of_kind", [], { layout: "icons", iconSize: 36, add: null, remove: "none", emptyText: "None yet: a weapon names its kind in its own Weapon Type box." }),
  ];
  return s.snapshot(
    { type: "weapon_type", name: "CA Weapon Type", description: "A kind of weapon (Longsword, Shortbow): how it reaches, how many hands it takes, and whatever else you want to say about it. Blank on purpose: fill it in with your own." },
    page,
  );
}
export function weaponTypeTemplateSnapshot(): AgSnapshot { return weaponTypeTemplate(); }

/**
 * A written language: the key, and how it is laid out.
 *
 * Two halves on purpose. The shapes are public, because they are drawn on
 * the page where everyone can see them anyway. The key — which letter
 * each shape stands for — is kept to the people whose characters know the
 * language, and kept by the server rather than by the page, so a player
 * with the developer tools open learns nothing.
 *
 * Both are one field of text holding JSON rather than a field per symbol.
 * There are over a hundred symbols and each is a handful of strokes; a
 * field each would be a hundred rows of nothing on every sheet, and the
 * drawing pad reads and writes the lot in one go regardless.
 */
function languageTemplate(): AgSnapshot {
  const s = new Sheet();
  s.text("summary", "Summary", "");
  s.tip("summary", LANGUAGE_SUMMARY_HELP);
  s.bool("plain_english", "Written in English", false);
  s.tip("plain_english", LANGUAGE_PLAIN_HELP);
  s.choice("direction", "Writing runs", ["Left to right", "Right to left", "Top to bottom"], "Left to right");
  s.tip("direction", LANGUAGE_DIRECTION_HELP);
  // Everyone sees the shapes; they are on the page in front of them.
  s.text("glyph_shapes", "Symbols", "");
  s.tip("glyph_shapes", LANGUAGE_SHAPES_HELP);
  // And nobody sees the key but the GM and whoever knows the language.
  // "owners" here means the sheet's owners and its users, and the users
  // are kept in step with the characters that have this language.
  s.text("glyph_key", "Key", "");
  s.tip("glyph_key", LANGUAGE_KEY_HELP);
  // Which pairs this language has at all. The twenty six to start with:
  // no language has every pair in the list, and a hundred and seven
  // cells of nothing is not a place to begin.
  s.text("glyph_on", "Pairs it uses", JSON.stringify(DEFAULT_ON));
  s.tip("glyph_on", LANGUAGE_ON_HELP);
  const on = s.fieldNamed("glyph_on");
  if (on) on.acl = { view: "owners", edit: "gm" };
  // Pictures to trace, for an alphabet drawn somewhere else. Kept with
  // the key: a picture filed under a letter is that letter's shape.
  s.text("glyph_trace", "Tracing pictures", "");
  s.tip("glyph_trace", LANGUAGE_TRACE_HELP);
  s.num("trace_opacity", "Tracing strength", 35, { min: 5, max: 100 });
  s.tip("trace_opacity", "How strongly a tracing picture shows through while you draw over it. Nothing to do with how the finished symbol looks.");
  const tr = s.fieldNamed("glyph_trace");
  if (tr) tr.acl = { view: "owners", edit: "gm" };
  const key = s.fieldNamed("glyph_key");
  if (key) key.acl = { view: "owners", edit: "gm" };
  const shapes = s.fieldNamed("glyph_shapes");
  if (shapes) shapes.acl = { view: "everyone", edit: "gm" };

  const page = [
    block("summary", { display: "value", showLabel: false, look: { bold: true } }),
    hr(),
    h(3, icon("Languages", GILT, 16), " How it is written ", tip(LANGUAGE_DIRECTION_HELP)),
    p(muted("RUNS "), val("direction", { display: "input" }), "    ", muted("PLAIN ENGLISH "), val("plain_english", { display: "input" })),
    p(muted("Open the key below to draw the symbols. Anything you have not drawn yet is written in plain letters, so a half-finished language still writes.")),
    hr(),
    h(3, icon("PenTool", GILT, 16), " The key ", tip(LANGUAGE_KEY_HELP)),
    { type: "agLanguageKey", attrs: { ref: "glyph_shapes" } } as any,
    hr(),
    h(3, icon("Users", GILT, 16), " Who can read it ", tip(LANGUAGE_SPEAKERS_HELP)),
    links("speakers", [], { layout: "icons", iconSize: 36, add: null, remove: "none", emptyText: "Nobody yet: a character picks the languages it knows on its own sheet." }),
  ];
  return s.snapshot(
    { type: "language", name: "CA Language", description: "A written language: the symbols it is written in, and which letters and pairs they stand for. Blank on purpose: draw your own." },
    page,
  );
}
export function languageTemplateSnapshot(): AgSnapshot { return languageTemplate(); }


// --------------------------------------------------------------------------- applying the kit
async function createFrom(store: ScopeStore, template: AgNote, name: string, values: Record<string, AgValue>, cs: ChangeSet): Promise<AgNote> {
  const s = await snap.takeSnapshot(store, template.id);
  const n = await snap.createFromSnapshot(store, s, { name, folder: CA_KIT_FOLDER, ownerIds: [] }, cs, { fromTemplateId: template.id });
  for (const [key, value] of Object.entries(values)) {
    const f = store.fieldsByNote.get(n.id)?.get(key);
    if (f) await store.putField({ ...f, formula: f.type === "dice" ? String(value) : f.formula, value: f.type === "dice" ? null : value }, cs);
  }
  return n;
}
/** Change a roll on a sheet made from a template (e.g. the example sword's damage). */
async function setRoll(store: ScopeStore, note: AgNote, name: string, roll: Partial<NonNullable<AgActionOptions["roll"]>>, cs: ChangeSet) {
  const a = store.actionsOf(note.id).find((x) => x.name === name && x.options?.roll);
  if (a) await store.putAction({ ...a, options: { ...a.options, roll: { ...a.options!.roll!, ...roll } } }, cs);
}
async function connect(store: ScopeStore, from: AgNote, to: AgNote, label: string, reverseLabel: string, cs: ChangeSet) {
  await store.putLink({ id: randomUUID(), fromNoteId: from.id, toNoteId: to.id, label, reverseLabel, acl: { view: "inherit", edit: "inherit" }, createdAt: Date.now() }, cs);
}

/** The tracker card's DC (bottom right). */
export const CA_CARD_DC = { kind: "field", ref: "dc", display: "value", label: "DC", showLabel: true, align: "right", look: { fontSize: 11, color: "#d4a24c", bold: true } } as const;

export const CA_TRACKER_CARD: AgTrackerCard = {
  id: "ca-card", name: "CA card",
  layout: {
    width: 200, height: 92, background: "rgba(28,25,23,0.94)", border: "#d4a24c", radius: 10, items: [
      { id: "p", x: 6, y: 6, w: 56, h: 56, widget: { kind: "portrait", radius: 8 } },
      { id: "n", x: 68, y: 6, w: 126, h: 18, widget: { kind: "name", fontSize: 13, color: "#fde68a" } },
      { id: "hp", x: 68, y: 28, w: 126, h: 14, widget: { kind: "field", ref: "hp", maxRef: "hp_max", display: "bar", label: "HP", showLabel: true, look: { color: "#f43f5e", labelPos: "inside", numbers: "fraction", radius: 3 } } },
      { id: "en", x: 68, y: 46, w: 126, h: 12, widget: { kind: "field", ref: "energy", maxRef: "usable_energy", display: "bar", label: "Energy", showLabel: true, look: { color: "#06b6d4", labelPos: "inside", numbers: "fraction", radius: 3 } } },
      // Rank and Pillar on one line ("Transcendent Pillar 9" is the longest).
      { id: "rk", x: 6, y: 66, w: 144, h: 20, widget: { kind: "field", ref: "rank", display: "value", look: { fontSize: 11, color: "#d4a24c", bold: true } } },
      // The character's DC (with armor and other effects); rolls are in the dice tray and roll history.
      { id: "r", x: 150, y: 66, w: 44, h: 18, widget: CA_CARD_DC },
    ],
  },
};

/**
 * Every template the kit makes, in order.
 *
 * One list rather than a run of calls, because two things need it and used to
 * have only one of them: putting the kit into a new campaign, and noticing
 * that a campaign set up two years ago never got the templates added since.
 * A kit that can only be applied whole can only ever be applied once, so
 * anything added later reached exactly nobody.
 */
export function kitTemplates(): Array<[key: string, snapshot: AgSnapshot]> {
  const items = ["Weapon", "Ranged Weapon", "Armor", "Consumable", "Rune", "Container", "Currency", "Ammunition", "Miscellaneous", "Training", "Book"] as ItemKind[];
  return [
    ["character", characterTemplate()],
    ["beast", characterTemplate(true)],
    ...items.map((k) => [k, itemTemplate(k)] as [string, AgSnapshot]),
    ["wound", woundTemplate()],
    ["tableToken", tableTokenTemplate()],
    ["table", tableTemplate()],
    ["trait", traitTemplate()],
    ["species", speciesTemplate()],
    ["weaponType", weaponTypeTemplate()],
    ["language", languageTemplate()],
    ["ability", abilityTemplate()],
    ["aspect", aspectTemplate()],
    ["attackAspect", attackAspectTemplate()],
  ];
}

/**
 * Add any of the kit's templates this scope hasn't got, and nothing else.
 *
 * The gap it closes: a campaign made before weapon types existed had no
 * weapon type template and no way to get one, because the kit refuses to be
 * applied twice and nothing else offered it. Run on every scope that has the
 * kit, so a template added to the kit tomorrow reaches a campaign made the
 * year before last.
 *
 * By name, and only when missing. A template somebody has renamed is theirs;
 * this adds the kit's, it does not take anything back.
 */
export async function ensureKitTemplates(store: ScopeStore, cs: ChangeSet): Promise<string[]> {
  const have = new Set(Array.from(store.notes.values()).filter((n) => n.isTemplate).map((n) => n.name));
  const added: string[] = [];
  for (const [, s] of kitTemplates()) {
    if (have.has(s.note.name)) continue;
    await snap.createFromSnapshot(store, s, { folder: folderForTemplate(s.note.name) }, cs);
    added.push(s.note.name);
  }
  // The crafting kit already adds only what is missing, by name.
  const before = store.notes.size;
  await applyCACrafting(store, cs);
  if (store.notes.size > before) added.push(`${store.notes.size - before} crafting`);
  return added;
}

/**
 * Add the C.A. templates (and, optionally, an example character with items,
 * wounds and a trait) to a scope. Refuses to add them twice.
 */
export async function applyCAKit(store: ScopeStore, cs: ChangeSet, opts: { examples: boolean }): Promise<{ templates: number; sheets: number }> {
  if (Array.from(store.notes.values()).some((n) => n.isTemplate && n.name === "CA Character" && n.folder === CA_KIT_FOLDER)) {
    throw new Error("Cultivator's Adventure is already in here");
  }
  const made: Record<string, AgNote> = {};
  for (const [key, s] of kitTemplates()) {
    made[key] = await snap.createFromSnapshot(store, s, { folder: folderForTemplate(s.note.name) }, cs);
  }
  await addExampleTableToken(store, cs);
  await addBlankTableToken(store, cs);
  await addTableSheet(store, cs);
  // Crafting: its item kinds (and a Forge, Alchemist Pot and Runemaking Pen ready to use) and the Blueprint / Recipe /
  // Rune Recipe templates. No items, blueprints or recipes: the GM makes their own from the templates.
  await applyCACrafting(store, cs);

  await applyCATrackerSettings(store, cs);

  let sheets = 0;
  if (opts.examples) {
    const hero = await createFrom(store, made.character, "Example Cultivator", {
      race: "Human", dc: 5, size: "Medium", speed: 30, fly_speed: 0, swim_speed: 15, age: 34, birthday: "3rd of Frostfall", languages: "Common, Old Veridish",
      energy_pool: 1200, hp: 40, energy: 480, focus: 9,
      might: 2, finesse: 1, constitution: 1, will: 1, anemos: 0, intelligence: 0,
      athletics: 2, intimidation: 1, focus_skill: 2, perception: 1, influence: 1, arcana: 1,
      cultivation: "Ember", weight_capacity: 50,
    }, cs);
    const arrow = await createFrom(store, made.wound, "Goblin arrow", { severity: "Moderate", location: "Body" }, cs);
    const cut = await createFrom(store, made.wound, "Shallow cut", { severity: "Minor", location: "Leg" }, cs);
    await connect(store, arrow, hero, "bearer", "wounds", cs);
    await connect(store, cut, hero, "bearer", "wounds", cs);
    await store.putModifier({ id: randomUUID(), noteId: arrow.id, via: "bearer", targetKey: "athletics", op: "add", amount: "-2", condition: null, label: "Goblin arrow" }, cs);
    await store.putModifier({ id: randomUUID(), noteId: cut.id, via: "bearer", targetKey: "speed", op: "add", amount: "-5", condition: null, label: "Shallow cut" }, cs);
    const trait = await createFrom(store, made.trait, "Iron Will", { summary: "Never breaks under fear, the GM may grant advantage on Focus rolls against it." }, cs);
    await connect(store, trait, hero, "holder", "traits", cs);
    // Abilities (sets of aspects) and their aspects (single uses).
    const embers = await createFrom(store, made.ability, "Ember Arts", { description: "Shaping burning Anemos into weapons of flame.", tag_color: "#f97316" }, cs);
    const oath = await createFrom(store, made.ability, "Iron Oath", { description: "A sworn guardian's arts: drawing harm onto yourself and holding the line.", tag_color: "#60a5fa" }, cs);
    for (const a of [embers, oath]) await connect(store, a, hero, "holder", "abilities", cs);
    const bulwark = await createFrom(store, made.aspect, "Oathbound Bulwark", { category: "Defense", range: "Self", duration: "1 round", description: "Plant your shield and draw every eye in the room: enemies within 10 ft must target you." }, cs);
    await setRoll(store, bulwark, "Use", { die: "20", add: "focus_skill_bonus", costs: [{ key: "energy", amount: "20" }, { key: "focus", amount: "2" }] }, cs);
    // Attack aspects: an Attack roll that pays, and a Damage roll (more dice for Energy).
    const lance = await createFrom(store, made.attackAspect, "Ember Lance", { category: "Attack", range: "30 ft", description: "A spear of burning Anemos: roll to hit, then its fire damage." }, cs);
    await setRoll(store, lance, "Attack", { costs: [{ key: "energy", amount: "30" }, { key: "focus", amount: "0" }] }, cs);
    await setRoll(store, lance, "Damage", { count: "2" }, cs);
    const veil = await createFrom(store, made.aspect, "Cinder Veil", { category: "Defense", range: "Self", duration: "1 minute", description: "Wreathe yourself in embers: attackers within reach take fire damage." }, cs);
    await setRoll(store, veil, "Use", { count: "1", die: "4", add: "", costs: [{ key: "energy", amount: "15" }, { key: "focus", amount: "0" }] }, cs);
    await connect(store, lance, embers, "ability", "aspects", cs);
    await connect(store, veil, embers, "ability", "aspects", cs);
    await connect(store, bulwark, oath, "ability", "aspects", cs);
    // An ability inside an ability: whatever creature is trapped, its powers are the hero's.
    const prison = await createFrom(store, made.ability, "Soul Prison", { description: "Trap a defeated creature's soul and wield its powers while it's held. Unlink the trapped ability to free it, its aspects go with it.", tag_color: "#2dd4bf" }, cs);
    await connect(store, prison, hero, "holder", "abilities", cs);
    const hexer = await createFrom(store, made.ability, "Goblin Shaman (trapped)", { description: "The hexes of the goblin shaman held in the Soul Prison.", tag_color: "#a3e635" }, cs);
    await connect(store, hexer, prison, "holder", "abilities", cs);
    const hex = await createFrom(store, made.attackAspect, "Hex Bolt", { category: "Attack", range: "60 ft", description: "A crackling green curse." }, cs);
    await setRoll(store, hex, "Attack", { costs: [{ key: "energy", amount: "25" }, { key: "focus", amount: "1" }] }, cs);
    await setRoll(store, hex, "Damage", { count: "2", die: "8", scale: { step: String(defaultScaleStep(8)), pay: "energy" } }, cs);
    await connect(store, hex, hexer, "ability", "aspects", cs);
    // What the example character has is theirs (in "Player Owned Copies").
    await adoptCharacterCopies(store, cs);
    sheets = 12;
    if (store.scope.kind === "campaign" && store.settings) {
      const st = store.settings;
      if (!st.tracker.pinned.includes(hero.id)) await store.putSettings({ ...st, tracker: { ...st.tracker, pinned: [...st.tracker.pinned, hero.id] } }, cs);
    }
  }
  return { templates: Object.keys(made).length, sheets };
}

/**
 * What characters already have (items, abilities, traits) becomes their own copies,
 * kept in "Player Owned Copies". One made for the character (no folder, or the kit's)
 * simply becomes theirs; an original from one of the GM's folders stays where it is
 * and the character gets a copy. One on several characters: each gets their own.
 */
export async function adoptCharacterCopies(store: ScopeStore, cs: ChangeSet) {
  const isPerson = (n?: AgNote) => !!n && (n.type === "character" || n.type === "npc");
  const kinds: Record<string, string> = { item: "owner", ability: "holder", trait: "holder" };
  for (const n of Array.from(store.notes.values())) {
    if (n.isTemplate || n.copyOf || !kinds[n.type]) continue;
    const held = store.linksOf(n.id).filter((l) => l.fromNoteId === n.id && l.label === kinds[n.type] && isPerson(store.notes.get(l.toNoteId)) && !store.notes.get(l.toNoteId)!.isTemplate);
    if (!held.length) continue;
    const original = !!n.folder && n.folder !== CA_KIT_FOLDER && n.folder !== CA_COPIES_FOLDER;
    const keep = original ? null : held[0];
    if (keep) { await markAsCopy(store, n.id, cs, CA_COPIES_FOLDER); await syncCopyOwners(store, n.id, cs); }
    for (const l of held) {
      if (l === keep) continue;
      const who = store.notes.get(l.toNoteId)!;
      const c = await copySheet(store, n.id, cs, { folder: CA_COPIES_FOLDER, ownerIds: [] });
      await store.removeLink(l.id, cs);
      await store.putLink({ id: randomUUID(), fromNoteId: c.id, toNoteId: who.id, label: l.label, reverseLabel: l.reverseLabel, acl: { ...l.acl }, createdAt: Date.now() }, cs);
      await syncCopyOwners(store, c.id, cs);
    }
  }
}

/** The tracker and tokens show HP and Energy the C.A. way (campaigns only). */
export async function applyCATrackerSettings(store: ScopeStore, cs: ChangeSet) {
  if (store.scope.kind === "campaign" && store.settings) {
    const st = store.settings;
    const cards = [...st.tracker.cards.filter((c) => c.id !== CA_TRACKER_CARD.id), CA_TRACKER_CARD];
    await store.putSettings({
      ...st,
      tracker: { ...st.tracker, cards, cardByType: { ...st.tracker.cardByType, character: CA_TRACKER_CARD.id, npc: CA_TRACKER_CARD.id, beast: CA_TRACKER_CARD.id } },
      tokenBarsByType: {
        ...st.tokenBarsByType,
        character: [{ id: "hp", value: "hp", max: "hp_max", color: "#f43f5e" }, { id: "en", value: "energy", max: "usable_energy", color: "#06b6d4" }],
        npc: [{ id: "hp", value: "hp", max: "hp_max", color: "#dc2626" }],
        beast: [{ id: "hp", value: "hp", max: "hp_max", color: "#dc2626" }],
      },
    }, cs);
  }
}
