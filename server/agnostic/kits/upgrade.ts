// Bringing CA Agnostic content that already exists up to date with the kit.
// New campaigns and libraries get the current kit when they're filled; these
// steps upgrade ones made before a change, once each (a level stored per
// scope in agnostic_scope_meta). Each step only adds what's missing and leaves
// anything the GM changed alone wherever it can.
import * as Y from "yjs";
import { randomUUID } from "crypto";
import { DEFAULT_ON } from "@shared/agnostic/language";
import { noteDocName, regionDocName, defaultCampaignSettings, TABLE_TOKEN_SLOTS, type AgNote } from "@shared/agnostic/types";
import type { ScopeStore, ChangeSet } from "../store";
import * as repo from "../repo";
import * as docs from "../docs";
import * as snap from "../snapshot";
import { normalizeFolder, inFolder } from "@shared/agnostic/folders";
import { SMITH_APPROVED } from "@shared/agnostic/smithFolders";
import { homeFolderFor } from "@shared/agnostic/homeFolders";
import { refreshSpeciesChoices } from "../species";
import { applyWeaponType, refreshWeaponTypeChoices, kindOf, weaponsOfKind } from "../weaponTypes";
import { syncCopyOwners } from "../copies";
import { bringBackSkills, isSkillPick } from "../skills";
import { fixArrowsAndBows, mergeDuplicateItems } from "../itemCleanup";
import { appendNodes, insertNodes, readNodeBack, p, t, h, icon, muted, val, button, pAlign, hr, section, tip, block, isSummaryBlock, type DocNode } from "./doc";
import { applyCACrafting, giveCopies, STARTER_SCROLLS, STARTER_BREW_EFFECTS, updateWeaponBlueprints, CA_CRAFT_FOLDER } from "./caCrafting";
import { ensureCraftGuide } from "./caGuide";
import { SHIFT_KEY, SHIFT_GROUP_KEY, SHIFT_SHARE_KEY, SHIFT_SHARE_LABEL, SHIFT_SHARE_HELP } from "@shared/agnostic/shapeshift";
import { shouldBecomeDateField } from "@shared/calendar";
import { skillRollName, DC_SAVE_EFFECT_LABEL, INIT_ATTR_EFFECT_LABEL, WEAPON_TYPE_FIELD, WEAPON_TYPE_LABEL, WEAPON_TYPE_HELP, NO_WEAPON_TYPE, LEGACY_WEAPON_TYPES, WEAPON_REACH_FIELD, WEAPON_HANDS_FIELD,
  WEAPON_ATTACK_ATTR_FIELD, WEAPON_ATTACK_ATTR_LABEL, WEAPON_ATTACK_ATTR_HELP, weaponAttackAttrFormula,
  WEAPON_HANDEDNESS_FIELD, WEAPON_HANDEDNESS_LABEL, WEAPON_HANDEDNESS, WEAPON_HANDEDNESS_HELP, guessHandedness, reachAndHandsOf, type WeaponHandedness } from "@shared/agnostic/caSkills";
import type { AgField } from "@shared/agnostic/types";
import {
  CA_KIT_FOLDER, rankTooltip, itemRollsNodes,
  // Levels 1–7 built the single-use abilities that level 8 turns into techniques.
  legacyAbilityTabContent as abilityTabContent, legacyAbilityTemplateSnapshot as abilityTemplateSnapshot, legacyAbilityPage as abilityPage,
  LEGACY_ABILITY_LIST_COLUMNS as ABILITY_LIST_COLUMNS, LEGACY_ABILITY_HELP as ABILITY_HELP, LEGACY_INVENTORY_HELP,
  abilityTabContent as techniqueAbilityTab, abilityTemplateSnapshot as abilityPackSnapshot, aspectAbilityNode as techniqueAbilityNode,
  ASPECT_VIA as TECHNIQUE_VIA, ASPECT_TEMPLATE_DESCRIPTION, INVENTORY_HELP, ABILITY_HELP as ABILITY_SET_HELP, abilityColor,
  CA_COPIES_FOLDER, adoptCharacterCopies, FOCUS_NOTE, woundBadges, LEGACY_ITEM_RANK_CHOICES as ITEM_RANK_CHOICES, CA_CARD_DC,
  ASPECT_VIA, ALL_ABILITIES, ABILITY_LIST_COLUMNS as ABILITY_SET_COLUMNS, ASPECT_HELP, subAbilityNodes,
  FOCUS_FORMULA, CA_SHEET_ACL, CA_ITEM_TEMPLATE_NAMES, itemStatsLine, itemChipsLine,
  effectsNodes, WOUND_EFFECTS_HELP, ITEM_EFFECTS_HELP, USABLE_FORMULA, USABLE_NOTE,
  TEMP_HP_COLOR, TEMP_ENERGY_COLOR, TEMP_ENERGY_LINE,
  ATTR_BUDGET_FORMULA, SKILL_BUDGET_FORMULA, ATTR_BUDGET_NOTE, SKILL_BUDGET_NOTE,
  // Levels before 26 knew the six ranks of five stars; level 26 moves everything onto the Pillars.
  LEGACY_RANK_NAMES as RANK_NAMES, RANK_FORMULAS, LEGACY_LADDER_LABELS as LADDER_LABELS, legacyRankLadder as rankLadder, trainingTemplateSnapshot,
  itemTemplate, tableTokenTemplateSnapshot, addExampleTableToken, addBlankTableToken, tableTemplateSnapshot, addTableSheet, fateBlock, tokensBlock, beastTemplateSnapshot, applyCATrackerSettings, AMMO_TYPES, AMMO_HELP, RANGED_HELP, LEGACY_AMMO, AMMO_HELP_28, RANGED_HELP_28, AMMO_BREAK_CHANCE, AMMO_BREAK_HELP, AMMO_DAMAGE_HELP, RANGED_AMMO_TIP, RANGED_ATTACK_USES, RANGED_DAMAGE_USES, ammoStatsLine, RANGED_HELP_78, AMMO_HELP_78, AMMO_BREAK_HELP_78, CONTAINER_HELP, CONTAINER_HELP_79, CONTAINER_TOTAL_WEIGHT, attackAspectTemplateSnapshot, STATION_HELP, CRAFTING_HELP, speciesTemplateSnapshot, SPECIES_FIELD, NO_SPECIES, SPECIES_FIELD_HELP, weaponTypeTemplateSnapshot,
  languageTemplateSnapshot, LANGUAGE_SHEETS_FOLDER, COMMON_LANGUAGE, LANGUAGE_ON_HELP, LANGUAGE_TRACE_HELP,
  skillTemplateSnapshot, skillSheetValues, SKILL_TEMPLATES_FOLDER, SKILL_SHEETS_FOLDER, SHEET_SUMMARY_HELP,
  INIT_ATTR_LABEL, INIT_ATTR_N_HELP, INIT_ATTR_FORMULA, INITIATIVE_ATTR_HELP, INIT_ATTR_NONE, INIT_ATTR_CHOICES, INIT_ATTR_PICK, INIT_ATTR_PICK_HELP,
  RANK_HELP, RANK_HELP_START, RANK_TOOLTIP_STARTS, LEGACY_RANK_HELP, HEALTH_HELP, LEGACY_HEALTH_HELP, ENERGY_HELP, LEGACY_ENERGY_HELP, LEGACY_FOCUS_NOTE,
  LEGACY_FOCUS_COSTS_NOTE,
  craftingSkillNodes, craftingTabContent, craftBenchNode, scrollNodes, runeSlotNodes, DURABILITY_HELP, SELL_HELP, ITEM_RANKS, ITEM_RANK_COLORS, RUNE_SOCKETS_HELP, RUNE_SPACE_HELP, LEGACY_RUNE_SPACE_HELP, RUNEABLE_KINDS, TOOL_HELP, TOOL_SKILL_HELP, TOOL_MIN_RUNE_HELP, LEGACY_CRAFTING_HELP, LEGACY_CRAFTING_HELP_2, itemRankOf, CRAFT_SKILL_HELP, HEAL_VALUE, POTENCY_HELP, ITEM_TYPES, ITEM_TYPE_COLORS,
  vitalsNodes, identityChips, traitsNodes, budgetNodes, itemsHeading, tagColourLine, consumableLine, traitRollsNodes,
  LEVEL_ATTR_BUDGET_FORMULA, LEVEL_SKILL_BUDGET_FORMULA, WOUNDS_HELP, CULTIVATION_HELP, CONSUMABLE_HELP,
  shiftNodes, SHIFT_HELP,
  // Level 38: one array of attributes, picked skills, every roll a d20.
  ATTRS, SKILLS, ATTR_MIN, ATTR_MAX, ATTR_ARRAY_NOTE, signed,
  SKILL_PICKS, SKILL_PICK_NOTE, attrCanvasItems, skillsTabContent, picked, pickedByName, attackAttrLine,
  // Level 39: the two lines above the attributes, in words.
  ATTR_ARRAY_FORMULA, SKILL_PICKS_FORMULA, skillOptions, bonusOptions, EXTRA_SKILLS, EXTRA_SKILL_MIN, EXTRA_SKILL_MAX, skillsBlock,
  // Level 41: a saving throw per attribute, and a DC that is one of them.
  saveKey, SAVE_ARRAY, WOUND_HEALED_CONDITION, WOUND_STATE_FORMULA, WOUND_STATE_COLORS, WOUND_HEALED_HELP, SAVE_ARRAY_FORMULA, CREATION_FORMULA, CREATION_SKILLS_FORMULA, skillPicksNode, DC_FORMULA, DC_SAVE_PICK, DC_SAVE_CHOICES, DC_SAVE_NONE, DC_SAVE_HELP, DC_SAVE_N_HELP, DC_SAVE_LABEL, ATTR_CANVAS_W, ATTR_CANVAS_H,
  ensureKitTemplates,
  ITEM_FOLD_ID,
} from "./ca";
import type { AgAction, AgRollSpec } from "@shared/agnostic/types";
import { SELL_VALUE_FORMULA } from "@shared/agnostic/crafting";
import { defaultScaleStep } from "@shared/agnostic/types";
import { RENAMED_TEMPLATES, isKitFolder, CA_WOUNDS_FOLDER } from "./caFolders";
import { fold } from "./doc";
import { folderForTemplate } from "./caCrafting";

/** Bump when adding a step below. */
export const CA_KIT_LEVEL = 87;
const marker = (key: string) => `kit-upgrade:${key}`;

/** A scope that was just filled with the current kit needs no upgrades. */
export async function markKitCurrent(store: ScopeStore) {
  await repo.setSeedLevel(marker(store.key), CA_KIT_LEVEL);
}

export async function upgradeCAKit(store: ScopeStore) {
  const level = await repo.getSeedLevel(marker(store.key));
  // Whatever the level, make sure the Skills block is still on the sheets: a
  // browser left open on an older build deletes blocks it doesn't recognise
  // (see healSkillsBlock). Once per scope per run, so it costs a page read.
  await healSkillsBlock(store).catch((e) => console.error("[agnostic] couldn't put the Skills block back", e));
  await healTableBlocks(store).catch((e) => console.error("[agnostic] couldn't put the Table's blocks back", e));
  // And make sure this scope has every template the kit makes. A campaign set
  // up before weapon types existed had no weapon type template and no way to
  // get one: the kit refuses to be applied twice, so anything added to it
  // later reached exactly nobody. Only ever adds what is missing, by name.
  await healKitTemplates(store).catch((e) => console.error("[agnostic] couldn't add the kit's missing templates", e));
  if (level >= CA_KIT_LEVEL) return;
  const characterTemplates = Array.from(store.notes.values()).filter((n) => n.isTemplate && n.name === "CA Character");
  if (!characterTemplates.length) { await repo.setSeedLevel(marker(store.key), CA_KIT_LEVEL); return; }
  if (level < 1) await upgrade1(store, characterTemplates);
  if (level < 2) await upgrade2(store, characterTemplates);
  if (level < 3) await upgrade3(store, characterTemplates);
  if (level < 4) await upgrade4(store, characterTemplates);
  if (level < 5) await upgrade5(store, characterTemplates);
  if (level < 6) await upgrade6(store, characterTemplates);
  if (level < 7) await upgrade7(store, characterTemplates);
  if (level < 8) await upgrade8(store, characterTemplates);
  if (level < 9) await upgrade9(store, characterTemplates);
  if (level < 10) await upgrade10(store, characterTemplates);
  if (level < 11) await upgrade11(store, characterTemplates);
  if (level < 12) await upgrade12(store, characterTemplates);
  if (level < 13) await upgrade13(store);
  if (level < 14) await upgrade14(store);
  if (level < 15) await upgrade15(store);
  if (level < 16) await upgrade16(store, characterTemplates);
  if (level < 17) await upgrade17(store, characterTemplates);
  if (level < 18) await upgrade17(store, characterTemplates);
  if (level < 19) await upgrade19(store, characterTemplates);
  if (level < 20) await upgrade20(store);
  if (level < 21) await upgrade21(store, characterTemplates);
  if (level < 22) await upgrade22(store, characterTemplates);
  if (level < 23) await upgrade23(store, characterTemplates);
  if (level < 25) await upgrade24(store);
  if (level < 26) await upgrade26(store);
  if (level < 27) await upgrade27(store);
  if (level < 28) await upgrade28(store);
  if (level < 29) await upgrade29(store);
  if (level < 30) await upgrade30(store);
  if (level < 31) await upgrade31(store);
  if (level < 32) await upgrade32(store);
  if (level < 33) await upgrade33(store);
  if (level < 34) await upgrade34(store);
  if (level < 35) await upgrade35(store);
  if (level < 36) await upgrade36(store);
  if (level < 37) await upgrade37(store);
  if (level < 38) await upgrade38(store);
  if (level < 39) await upgrade39(store);
  if (level < 40) await healSkillsBlock(store, true);
  if (level < 41) await upgrade41(store);
  if (level < 42) await upgrade42(store);
  if (level < 43) await upgrade43(store);
  if (level < 44) await upgrade44(store);
  if (level < 45) await upgrade45(store);
  if (level < 46) await upgrade46(store);
  if (level < 47) await upgrade47(store);
  if (level < 48) await upgrade48(store);
  if (level < 49) await upgrade49(store);
  if (level < 50) await upgrade50(store);
  if (level < 51) await upgrade51(store);
  if (level < 52) await upgrade52(store);
  if (level < 53) await upgrade53(store);
  // 54 is the same rewrite as 53, for the same reason: the counts a sheet
  // checks itself against are baked into its formulas, and they changed.
  if (level < 54) await upgrade53(store);
  if (level < 55) await upgrade55(store);
  // A blank token to start the next one from, beside the worked example.
  if (level < 56) await store.run(async (cs) => { await addBlankTableToken(store, cs); });
  if (level < 57) await upgrade57(store);
  if (level < 58) await upgrade58(store);
  if (level < 59) await upgrade59(store);
  if (level < 60) await upgrade60(store);
  if (level < 61) await upgrade61(store);
  if (level < 62) await upgrade62(store);
  if (level < 63) await upgrade63(store);
  if (level < 64) await upgrade64(store);
  if (level < 65) await upgrade65(store);
  if (level < 66) await upgrade66(store);
  if (level < 67) await upgrade67(store);
  if (level < 68) await upgrade68(store);
  if (level < 69) await upgrade69(store);
  if (level < 70) await upgrade70(store);
  if (level < 71) await upgrade71(store);
  if (level < 72) await upgrade72(store);
  if (level < 73) await upgrade73(store);
  if (level < 74) await upgrade74(store);
  if (level < 75) await upgrade75(store);
  if (level < 76) await upgrade76(store);
  if (level < 77) await upgrade77(store);
  if (level < 78) await upgrade78(store);
  if (level < 79) await upgrade79(store);
  if (level < 80) await upgrade80(store);
  if (level < 81) await upgrade81(store);
  if (level < 82) await upgrade82(store);
  if (level < 83) await upgrade83(store);
  if (level < 84) await upgrade84(store);
  if (level < 85) await upgrade85(store);
  if (level < 86) await upgrade86(store);
  if (level < 87) await upgrade87(store);
  await repo.setSeedLevel(marker(store.key), CA_KIT_LEVEL);
  console.log(`[agnostic] CA kit: ${store.key} brought up to level ${CA_KIT_LEVEL}`);
}

/** Level 1: rank tooltip; abilities become their own sheets listed on the Ability tab. */
async function upgrade1(store: ScopeStore, characterTemplates: AgNote[]) {
  const templateIds = new Set(characterTemplates.map((t) => t.id));
  const characters = Array.from(store.notes.values()).filter((n) => templateIds.has(n.id) || (n.templateId && templateIds.has(n.templateId)));
  await store.run(async (cs) => {
    // The rank ladder behind a ? beside Rank.
    const tip = rankTooltip();
    for (const n of characters) {
      const f = store.fieldsByNote.get(n.id)?.get("rank");
      if (f && !f.options.tooltip) await store.putField({ ...f, options: { ...f.options, tooltip: tip } }, cs);
    }

    // The ability template.
    let abilityTemplate = Array.from(store.notes.values()).find((n) => n.isTemplate && n.name === "CA Ability");
    if (!abilityTemplate) abilityTemplate = await snap.createFromSnapshot(store, abilityTemplateSnapshot(), {}, cs);

    // Each character's single ability (name + description) becomes an ability sheet in its list.
    for (const n of characters) {
      if (n.isTemplate) continue;
      const fields = store.fieldsByNote.get(n.id);
      const name = String(fields?.get("ability_name")?.value ?? "").trim();
      if (!name) continue;
      const already = Array.from(store.links.values()).some((l) => l.toNoteId === n.id && l.label === "holder" && store.notes.get(l.fromNoteId)?.name === name);
      if (already) continue;
      const s = await snap.takeSnapshot(store, abilityTemplate.id);
      const a = await snap.createFromSnapshot(store, s, { name, folder: n.folder ?? CA_KIT_FOLDER, ownerIds: [...n.ownerIds] }, cs, { fromTemplateId: abilityTemplate.id });
      const desc = store.fieldsByNote.get(a.id)?.get("description");
      const oldDesc = String(fields?.get("ability_description")?.value ?? "");
      if (desc && oldDesc) await store.putField({ ...desc, value: oldDesc }, cs);
      await store.putLink({ id: randomUUID(), fromNoteId: a.id, toNoteId: n.id, label: "holder", reverseLabel: "abilities", acl: { view: "inherit", edit: "inherit" }, createdAt: Date.now() }, cs);
    }
  });

  // The Ability tab of each character (and its template) shows the abilities list.
  for (const n of characters) await replaceAbilityTab(n);
}

async function replaceAbilityTab(note: AgNote) {
  const name = noteDocName(note.id, note.docEpoch);
  const entry = await docs.getDoc(name, note.id);
  const frag = entry.doc.getXmlFragment("default");
  let tab: Y.XmlElement | null = null;
  const walk = (node: Y.XmlFragment | Y.XmlElement) => {
    for (const child of node.toArray()) {
      if (!(child instanceof Y.XmlElement)) continue;
      if (child.nodeName === "agTab" && child.getAttribute("title") === "Ability") { tab = child; return; }
      walk(child);
      if (tab) return;
    }
  };
  walk(frag);
  if (!tab) return;
  const t = tab as Y.XmlElement;
  // Already has the list: leave it be.
  const hasList = (node: Y.XmlElement): boolean => node.toArray().some((c) => c instanceof Y.XmlElement && ((c.nodeName === "agLinks" && c.getAttribute("label") === "abilities") || hasList(c)));
  if (hasList(t)) return;
  entry.doc.transact(() => {
    t.delete(0, t.length);
    appendNodes(t, abilityTabContent());
  });
  // Saved with everything else (the doc saves itself shortly after a change).
  docs.subscribe(entry, "kit-upgrade");
  docs.unsubscribe(name, "kit-upgrade");
}

// --------------------------------------------------------------------------- level 2
// Physique and Aura go; Max Focus is 6 + 2 per star + 4 per rank; characters
// get an Initiative button; abilities and items get Rolls (as many as the GM
// likes, each with its own dice and costs) in place of their fixed buttons;
// new sheets start hidden from players.

const textOf = (el: Y.XmlElement): string => el.toArray().map((c) => (c instanceof Y.XmlText ? c.toDelta().map((d: any) => (typeof d.insert === "string" ? d.insert : "")).join("") : c instanceof Y.XmlElement ? textOf(c) : "")).join("");
function findAll(node: Y.XmlFragment | Y.XmlElement, pred: (el: Y.XmlElement) => boolean, out: Y.XmlElement[] = []): Y.XmlElement[] {
  for (const c of node.toArray()) if (c instanceof Y.XmlElement) { if (pred(c)) out.push(c); findAll(c, pred, out); }
  return out;
}
const hasType = (node: Y.XmlFragment | Y.XmlElement, type: string) => findAll(node, (e) => e.nodeName === type).length > 0;

/** Change a sheet's page in place; it saves itself shortly after. */
async function editPage(note: AgNote, fn: (doc: Y.Doc, frag: Y.XmlFragment) => void) {
  const name = noteDocName(note.id, note.docEpoch);
  const entry = await docs.getDoc(name, note.id);
  entry.doc.transact(() => fn(entry.doc, entry.doc.getXmlFragment("default")));
  docs.subscribe(entry, "kit-upgrade");
  docs.unsubscribe(name, "kit-upgrade");
}

/**
 * The kinds of sheet that carry a Summary line at the top of their page.
 *
 * One list: two steps work off it, and when it was written out twice the
 * second copy was the one that went wrong.
 */
const SUMMARY_TYPES = ["item", "species", "trait", "weapon_type", "wound", "table_token"];

/** "2d6 + 3" → dice, die, bonus (null if it's anything fancier). */
function parseDice(expr: string): { count: string; die: string; bonus: string } | null {
  const m = /^\s*(\d*)\s*d\s*(\d+)\s*(?:([+-])\s*(\d+))?\s*$/i.exec(expr ?? "");
  if (!m) return null;
  return { count: m[1] || "1", die: m[2], bonus: m[3] ? `${m[3] === "-" ? "-" : ""}${m[4]}` : "0" };
}

const rollAction = (noteId: string, name: string, roll: AgRollSpec, icon: string, color: string, sortOrder: number): AgAction =>
  ({ id: randomUUID(), noteId, name, steps: [], acl: { view: "inherit", edit: "owners" }, color, options: { roll, icon, showName: true, showIcon: true, listed: true, sortOrder } });

async function upgrade2(store: ScopeStore, characterTemplates: AgNote[]) {
  const notes = Array.from(store.notes.values());
  const charTemplateIds = new Set(characterTemplates.map((t) => t.id));
  const characters = notes.filter((n) => charTemplateIds.has(n.id) || (n.templateId && charTemplateIds.has(n.templateId)));
  const abilityTemplates = notes.filter((n) => n.isTemplate && n.name === "CA Ability");
  const abilityIds = new Set(abilityTemplates.map((t) => t.id));
  const abilities = notes.filter((n) => abilityIds.has(n.id) || (n.templateId && abilityIds.has(n.templateId)));
  const itemTemplates = notes.filter((n) => n.isTemplate && CA_ITEM_TEMPLATE_NAMES.includes(n.name));
  const itemIds = new Set(itemTemplates.map((t) => t.id));
  const items = notes.filter((n) => itemIds.has(n.id) || (n.templateId && itemIds.has(n.templateId)));
  const fieldOf = (noteId: string, key: string) => store.fieldsByNote.get(noteId)?.get(key);
  const initiativeIds = new Map<string, string>();
  const physiqueRegions = new Map<string, string>();

  await store.run(async (cs) => {
    // New sheets made from the kit's templates start hidden from players.
    for (const t of [...characterTemplates, ...abilityTemplates, ...itemTemplates, ...notes.filter((n) => n.isTemplate && (n.name === "Wound" || n.name === "Trait") && n.folder === CA_KIT_FOLDER)]) {
      if (t.acl.view === "everyone") await store.putNote({ ...t, acl: { ...CA_SHEET_ACL } }, cs, true);
    }

    for (const n of characters) {
      // Physique and Aura are gone.
      for (const key of ["physique", "overload", "aura"]) { const f = fieldOf(n.id, key); if (f) await store.removeField(f.id, cs); }
      const reg = store.regionsOf(n.id).find((r) => r.label === "Physique");
      if (reg) physiqueRegions.set(n.id, reg.id);
      // Max Focus: 6 + 2 per star + 4 per rank (only if it's still the kit's old formula).
      const fm = fieldOf(n.id, "focus_max");
      if (fm && fm.formula?.replace(/\s+/g, "") === "10+2*rank_index") await store.putField({ ...fm, formula: FOCUS_FORMULA }, cs);
      const rank = fieldOf(n.id, "rank");
      if (rank && (!rank.options.tooltip || rank.options.tooltip.startsWith("Your rank is read from your"))) await store.putField({ ...rank, options: { ...rank.options, tooltip: rankTooltip() } }, cs);
      // Initiative.
      let init = store.actionsOf(n.id).find((a) => a.steps.some((st) => st.type === "initiative"));
      if (!init) {
        init = { id: randomUUID(), noteId: n.id, name: "Initiative", steps: [{ type: "initiative", expr: "1d20 + finesse", label: "Initiative" }], acl: { view: "inherit", edit: "owners" }, color: "#b45309", options: { icon: "fa-solid fa-bolt", showName: true, showIcon: true, listed: false } };
        await store.putAction(init, cs);
        initiativeIds.set(n.id, init.id);
      }
    }

    // Abilities: their single Use / effect become rolls with their own costs.
    for (const n of abilities) {
      const f = (k: string) => fieldOf(n.id, k);
      const old = store.actionsOf(n.id).filter((a) => a.name === "Use" || a.name === "Roll effect");
      const hasRolls = store.actionsOf(n.id).some((a) => a.options?.roll);
      if (!hasRolls && (old.length || f("attribute"))) {
        const attr = String(f("attribute")?.value ?? "Anemos");
        const skill = String(f("skill")?.value ?? "None");
        const skillKey = skill === "None" ? "" : skill === "Focus" ? "focus_skill" : skill.toLowerCase().replace(/[^a-z0-9]+/g, "_");
        await store.putAction(rollAction(n.id, "Roll", {
          via: "holder", count: String(f("dice_count")?.value ?? 1), die: attr === "None" ? "20" : `@holder.${attr.toLowerCase()}_die`, add: skillKey,
          bonus: String(f("bonus")?.value ?? 0), costs: [{ key: "energy", amount: String(f("energy_cost")?.value ?? 0) }, { key: "focus", amount: String(f("focus_cost")?.value ?? 0) }],
        }, "die:d20", "#9f1239", 1), cs);
        const fx = parseDice(String(f("effect")?.formula ?? ""));
        if (fx) await store.putAction(rollAction(n.id, "Effect", { via: "holder", ...fx, add: "", costs: [] }, "fa-solid fa-burst", "#7c2d12", 2), cs);
      }
      for (const a of old) await store.removeAction(a.id, cs);
      for (const key of ["energy_cost", "focus_cost", "attribute", "skill", "dice_count", "bonus", "die", "skill_bonus", "roll_text", "cost_text", "usable", "effect", "cooldown"]) {
        const x = f(key); if (x) await store.removeField(x.id, cs);
      }
    }

    // Weapons: Strike and Damage become rolls (Damage keeps its dice); every item gets a Rolls block.
    for (const n of items) {
      const acts = store.actionsOf(n.id);
      const strike = acts.find((a) => a.name === "Strike" && !a.options?.roll);
      const damage = acts.find((a) => a.name === "Damage" && !a.options?.roll);
      if (strike) { await store.removeAction(strike.id, cs); await store.putAction(rollAction(n.id, "Strike", { via: "owner", count: "1", die: "20", add: "", bonus: "0", costs: [] }, "die:d20", strike.color ?? "#b45309", 1), cs); }
      if (damage) {
        const dmgField = fieldOf(n.id, "damage");
        const d = parseDice(String(dmgField?.formula ?? "1d8")) ?? { count: "1", die: "8", bonus: "0" };
        await store.removeAction(damage.id, cs);
        await store.putAction(rollAction(n.id, "Damage", { via: "owner", ...d, add: "", costs: [] }, "die:d8", damage.color ?? "#b91c1c", 2), cs);
        if (dmgField) await store.removeField(dmgField.id, cs);
      }
    }
  });

  // Pages.
  for (const n of characters) {
    const physique = physiqueRegions.get(n.id);
    const initId = initiativeIds.get(n.id);
    await editPage(n, (doc, frag) => {
      // Physique section (and the divider after it).
      if (physique) {
        const sec = findAll(frag, (e) => e.nodeName === "agRegion" && e.getAttribute("regionId") === physique)[0];
        const parent = sec?.parent as Y.XmlElement | Y.XmlFragment | undefined;
        if (sec && parent) {
          const kids = parent.toArray();
          const i = kids.indexOf(sec);
          const next = kids[i + 1];
          parent.delete(i, next instanceof Y.XmlElement && next.nodeName === "horizontalRule" ? 2 : 1);
        }
      }
      // Identity chips: no Aura; Age and Birthday as wide as the chips above, Languages across the last two.
      const canvases = doc.getMap<Y.Map<any>>("canvases");
      canvases.forEach((m) => {
        if (!(m instanceof Y.Map) || !m.has("bg_aura")) return;
        m.delete("bg_aura"); m.delete("v_aura");
        const place = (key: string, x: number, w: number) => {
          const bg = m.get(`bg_${key}`), v = m.get(`v_${key}`);
          if (bg) m.set(`bg_${key}`, { ...bg, x, w });
          if (v) m.set(`v_${key}`, { ...v, x: x + 8, w: w - 12 });
        };
        place("age", 4, 152); place("birthday", 164, 152); place("languages", 324, 312);
      });
      // Initiative button at the top of the Overview tab.
      if (initId) {
        const overview = findAll(frag, (e) => e.nodeName === "agTab" && e.getAttribute("title") === "Overview")[0];
        if (overview && !findAll(overview, (e) => e.nodeName === "agButton" && e.getAttribute("actionId") === initId).length) {
          insertNodes(overview, 0, [pAlign("right", button(initId, "Roll initiative", { height: 30, fontSize: 12 }))]);
        }
      }
      // The help lines under the lists describe the rolls now.
      for (const [starts, text] of [["Use spends the ability", ABILITY_HELP], ["Click an item to open it: its Use, Strike", LEGACY_INVENTORY_HELP]] as const) {
        for (const para of findAll(frag, (e) => e.nodeName === "paragraph" && textOf(e).startsWith(starts))) {
          const parent = para.parent as Y.XmlElement | Y.XmlFragment;
          const i = parent.toArray().indexOf(para);
          parent.delete(i, 1);
          insertNodes(parent, i, [p(muted(text))]);
        }
      }
      // Lists: abilities show their rolls; the inventory shows each item's rolls.
      for (const el of findAll(frag, (e) => e.nodeName === "agLinks")) {
        const label = el.getAttribute("label");
        const cols = el.getAttribute("columns") as any;
        if (label === "abilities") {
          const old = Array.isArray(cols) ? cols : [];
          if (old.some((c: any) => c?.ref === "roll_text" || c?.ref === "Use")) el.setAttribute("columns", ABILITY_LIST_COLUMNS as any);
        } else if (label === "items" && Array.isArray(cols) && !cols.some((c: any) => c?.display === "rolls")) {
          el.setAttribute("columns", [...cols, { ref: "", display: "rolls" }] as any);
        }
      }
    });
  }
  for (const n of abilities) {
    const gm = store.regionsOf(n.id).find((r) => r.label === "GM notes");
    await editPage(n, (_doc, frag) => {
      if (hasType(frag, "agRolls")) return;
      frag.delete(0, frag.length);
      appendNodes(frag, abilityPage(gm?.id ?? null));
    });
  }
  for (const n of items) {
    await editPage(n, (_doc, frag) => {
      if (hasType(frag, "agRolls")) return;
      const top = frag.toArray();
      // A weapon's old Attack / Rolls headings and their lines give way to the Rolls block.
      const attack = top.findIndex((c) => c instanceof Y.XmlElement && c.nodeName === "heading" && textOf(c).trim() === "Attack");
      if (attack >= 0) {
        let end = attack;
        for (let k = attack + 1; k < top.length; k++) {
          const c = top[k];
          if (c instanceof Y.XmlElement && c.nodeName === "paragraph" && hasType(c, "agButton")) { end = k; break; }
          if (c instanceof Y.XmlElement && c.nodeName === "heading" && textOf(c).trim() !== "Rolls") break;
          end = k;
        }
        frag.delete(attack, end - attack + 1);
        insertNodes(frag, attack, [p(muted("HANDEDNESS "), val("handedness", { look: { bold: true } })), ...itemRollsNodes()]);
        return;
      }
      const runes = top.findIndex((c) => c instanceof Y.XmlElement && c.nodeName === "heading" && textOf(c).trim() === "Runes");
      if (runes >= 0) insertNodes(frag, runes, itemRollsNodes());
      else appendNodes(frag, itemRollsNodes());
    });
  }
  // The Physique sections' own text goes with them.
  await store.run(async (cs) => { for (const id of Array.from(physiqueRegions.values())) if (store.regions.has(id)) await store.removeRegion(id, cs); });
}

// --------------------------------------------------------------------------- level 3
// Max Focus is 6 + 1 per star; HP, Energy and Focus go up with their maximum
// (a rank up adds its extra); Temp HP is taken first and shows green on the
// bar; wounds, traits, items and abilities get an Effects block that really
// changes the values of the sheet they're on.

async function editRegion(note: AgNote, regionId: string, fn: (frag: Y.XmlFragment) => void) {
  const name = regionDocName(regionId, note.docEpoch);
  const entry = await docs.getDoc(name, note.id);
  entry.doc.transact(() => fn(entry.doc.getXmlFragment("default")));
  docs.subscribe(entry, "kit-upgrade");
  docs.unsubscribe(name, "kit-upgrade");
}
/** Swap the paragraph that starts with `starts` for new nodes (each match). */
function replacePara(frag: Y.XmlFragment | Y.XmlElement, starts: string, nodes: Parameters<typeof insertNodes>[2]) {
  for (const para of findAll(frag, (e) => e.nodeName === "paragraph" && textOf(e).trim().startsWith(starts))) {
    const parent = para.parent as Y.XmlElement | Y.XmlFragment;
    const i = parent.toArray().indexOf(para);
    parent.delete(i, 1);
    insertNodes(parent, i, nodes);
  }
}
const OLD_FOCUS = ["10+2*rank_index", "6+2*rank_index+4*floor(rank_index/5)"];

async function upgrade3(store: ScopeStore, characterTemplates: AgNote[]) {
  const notes = Array.from(store.notes.values());
  const ids = (names: string[]) => new Set(notes.filter((n) => n.isTemplate && names.includes(n.name)).map((n) => n.id));
  const of = (tpl: Set<string>) => notes.filter((n) => tpl.has(n.id) || (n.templateId && tpl.has(n.templateId)));
  const charIds = new Set(characterTemplates.map((t) => t.id));
  const characters = of(charIds);
  const wounds = of(ids(["Wound"])).filter((n) => n.isTemplate ? n.folder === CA_KIT_FOLDER : true);
  const traits = of(ids(["Trait"]));
  const items = of(ids(CA_ITEM_TEMPLATE_NAMES));
  const abilities = of(ids(["CA Ability"]));
  const fieldOf = (noteId: string, key: string) => store.fieldsByNote.get(noteId)?.get(key);

  await store.run(async (cs) => {
    for (const n of characters) {
      const fm = fieldOf(n.id, "focus_max");
      if (fm && OLD_FOCUS.includes((fm.formula ?? "").replace(/\s+/g, ""))) await store.putField({ ...fm, formula: FOCUS_FORMULA }, cs);
      // Usable Energy: the star's set amount, not half of whatever the pool holds.
      const ue = fieldOf(n.id, "usable_energy");
      if (ue && (ue.formula ?? "").replace(/\s+/g, "") === "floor(energy_pool/2)") await store.putField({ ...ue, formula: USABLE_FORMULA }, cs);
      const rank = fieldOf(n.id, "rank");
      if (rank && (!rank.options.tooltip || rank.options.tooltip.startsWith("Your rank is read from your"))) await store.putField({ ...rank, options: { ...rank.options, tooltip: rankTooltip() } }, cs);
      const hp = fieldOf(n.id, "hp");
      if (hp && !fieldOf(n.id, "temp_hp")) {
        await store.putField({ id: randomUUID(), noteId: n.id, key: "temp_hp", label: "Temp HP", type: "number", value: 0, formula: null, options: { min: 0 }, acl: { view: "inherit", edit: "inherit" }, sortOrder: hp.sortOrder, templateFieldId: null }, cs);
      }
      for (const [key, follows, shield] of [["hp", "hp_max", "temp_hp"], ["energy", "usable_energy", undefined], ["focus", "focus_max", undefined]] as const) {
        const f = fieldOf(n.id, key);
        if (!f || f.type !== "number" || (f.options.follows && (!shield || f.options.shield))) continue;
        await store.putField({ ...f, options: { ...f.options, follows: f.options.follows ?? follows, ...(shield ? { shield: f.options.shield ?? shield } : {}) } }, cs);
      }
    }
    // The wound's old "effects" text: gone from the template; kept on a sheet only if it says something.
    for (const n of wounds) {
      const f = fieldOf(n.id, "effects");
      if (f && (n.isTemplate || !String(f.value ?? "").trim())) await store.removeField(f.id, cs);
    }
  });

  for (const n of characters) {
    const regions = store.regionsOf(n.id);
    const health = regions.find((r) => r.label === "Health");
    if (health) await editRegion(n, health.id, (frag) => {
      if (findAll(frag, (e) => e.nodeName === "agField" && e.getAttribute("ref") === "temp_hp").length) return;
      replacePara(frag, "20 base, +5 per star", [
        p(muted("Temp HP "), val("temp_hp", { display: "input" }), muted(": taken before HP; shows in green on the bar.")),
        p(muted("20 base, +5 per star, +10 per rank, scales with Rank above, and a rank up adds its extra HP to your current HP. Click the bar to heal or hurt.")),
      ]);
    });
    const focus = regions.find((r) => r.label === "Focus");
    if (focus) await editRegion(n, focus.id, (frag) => {
      replacePara(frag, "6 to start, +2 per star", [p(muted("6 to start, +1 per star. Choosing where a wound lands costs Focus: Body 0, Arm 2, Leg 2, Head 4. Resets on a long rest."))]);
      replacePara(frag, "Choosing where a wound lands costs Focus", [p(muted("6 to start, +1 per star. Choosing where a wound lands costs Focus: Body 0, Arm 2, Leg 2, Head 4. Resets on a long rest."))]);
    });
    const energy = regions.find((r) => r.label === "Energy Pool");
    if (energy) await editRegion(n, energy.id, (frag) => {
      for (const para of findAll(frag, (e) => e.nodeName === "paragraph" && textOf(e).includes("half the pool"))) {
        // The value stays; only the words after it change.
        for (const c of para.toArray()) if (c instanceof Y.XmlText && c.toString().includes("half the pool")) {
          const at = c.toDelta().map((d: any) => d.insert).join("").indexOf(": half the pool");
          if (at >= 0) { c.delete(at, ": half the pool".length); c.insert(at, USABLE_NOTE, { textStyle: { color: "#a8a29e" } }); }
        }
      }
    });
    const wounds = regions.find((r) => r.label === "Wounds");
    const fixWoundList = (frag: Y.XmlFragment) => {
      for (const el of findAll(frag, (e) => e.nodeName === "agLinks" && e.getAttribute("label") === "wounds")) {
        const cols = el.getAttribute("columns") as any;
        if (Array.isArray(cols) && !cols.some((c: any) => c?.display === "effects")) {
          el.setAttribute("columns", [...cols.filter((c: any) => c?.ref !== "effects"), { ref: "", display: "effects" }] as any);
        }
      }
    };
    if (wounds) await editRegion(n, wounds.id, fixWoundList);
    await editPage(n, (_doc, frag) => fixWoundList(frag));
  }

  // Wounds: the Effects block takes the place of the old summary and the GM's how-to.
  for (const n of wounds) {
    await editPage(n, (_doc, frag) => {
      if (hasType(frag, "agEffects")) return;
      const top = frag.toArray();
      const head = top.findIndex((c) => c instanceof Y.XmlElement && c.nodeName === "heading" && textOf(c).trim() === "Effects");
      if (head >= 0) {
        let end = head;
        for (let k = head + 1; k < top.length; k++) {
          const c = top[k];
          if (!(c instanceof Y.XmlElement)) break;
          if (c.nodeName === "agFieldBlock" || (c.nodeName === "paragraph" && textOf(c).startsWith("GM: make the effects real"))) end = k; else break;
        }
        frag.delete(head, end - head + 1);
        insertNodes(frag, head, effectsNodes("bearer", "", WOUND_EFFECTS_HELP));
        // A sheet that kept its old summary shows it under the effects.
        if (fieldOf(n.id, "effects")) insertNodes(frag, head + 3, [p(muted("Notes "), val("effects", { look: { bold: true } }))]);
      } else {
        const hr = top.findIndex((c) => c instanceof Y.XmlElement && c.nodeName === "horizontalRule");
        insertNodes(frag, hr >= 0 ? hr : frag.length, effectsNodes("bearer", "", WOUND_EFFECTS_HELP));
      }
    });
  }
  for (const n of traits) {
    await editPage(n, (_doc, frag) => {
      if (hasType(frag, "agEffects")) return;
      replacePara(frag, "GM: a trait can change its holder", []);
      appendNodes(frag, effectsNodes("holder", "", "What this trait changes on its holder, for as long as they have it."));
    });
  }
  const afterRolls = (frag: Y.XmlFragment) => {
    const top = frag.toArray();
    const i = top.findIndex((c) => c instanceof Y.XmlElement && c.nodeName === "agRolls");
    if (i < 0) return frag.length;
    const next = top[i + 1];
    return next instanceof Y.XmlElement && next.nodeName === "paragraph" && !hasType(next, "agField") ? i + 2 : i + 1;
  };
  for (const n of items) {
    await editPage(n, (_doc, frag) => {
      if (hasType(frag, "agEffects")) return;
      insertNodes(frag, afterRolls(frag), effectsNodes("owner", "equipped", ITEM_EFFECTS_HELP));
    });
  }
  for (const n of abilities) {
    await editPage(n, (_doc, frag) => {
      if (hasType(frag, "agEffects")) return;
      insertNodes(frag, afterRolls(frag), effectsNodes("holder", "", "Passive changes this ability makes to its holder (leave empty if none)."));
    });
  }
}

// --------------------------------------------------------------------------- level 4
// Temp Energy, like Temp HP: spent before Energy, pink on the bar (and token).
async function upgrade4(store: ScopeStore, characterTemplates: AgNote[]) {
  const charIds = new Set(characterTemplates.map((t) => t.id));
  const characters = Array.from(store.notes.values()).filter((n) => charIds.has(n.id) || (n.templateId && charIds.has(n.templateId)));
  const fieldOf = (noteId: string, key: string) => store.fieldsByNote.get(noteId)?.get(key);
  await store.run(async (cs) => {
    for (const n of characters) {
      const energy = fieldOf(n.id, "energy");
      if (!energy) continue;
      if (!fieldOf(n.id, "temp_energy")) {
        await store.putField({ id: randomUUID(), noteId: n.id, key: "temp_energy", label: "Temp Energy", type: "number", value: 0, formula: null, options: { min: 0, color: TEMP_ENERGY_COLOR }, acl: { view: "inherit", edit: "inherit" }, sortOrder: energy.sortOrder, templateFieldId: null }, cs);
      }
      if (energy.type === "number" && !energy.options.shield) await store.putField({ ...energy, options: { ...energy.options, shield: "temp_energy" } }, cs);
      const th = fieldOf(n.id, "temp_hp");
      if (th && !th.options.color) await store.putField({ ...th, options: { ...th.options, color: TEMP_HP_COLOR } }, cs);
    }
  });
  for (const n of characters) {
    const energy = store.regionsOf(n.id).find((r) => r.label === "Energy Pool");
    if (!energy) continue;
    await editRegion(n, energy.id, (frag) => {
      if (findAll(frag, (e) => e.nodeName === "agField" && e.getAttribute("ref") === "temp_energy").length) return;
      appendNodes(frag, [TEMP_ENERGY_LINE]);
    });
  }
}

// --------------------------------------------------------------------------- level 5
// Every star brings one more attribute point and one more skill (modifier) point.
async function upgrade5(store: ScopeStore, characterTemplates: AgNote[]) {
  const charIds = new Set(characterTemplates.map((t) => t.id));
  const characters = Array.from(store.notes.values()).filter((n) => charIds.has(n.id) || (n.templateId && charIds.has(n.templateId)));
  const flat = (x: string | null | undefined) => (x ?? "").replace(/\s+/g, "");
  await store.run(async (cs) => {
    for (const n of characters) {
      const a = store.fieldsByNote.get(n.id)?.get("attr_budget");
      if (a && flat(a.formula) === "4+floor(level/3)") await store.putField({ ...a, formula: ATTR_BUDGET_FORMULA }, cs);
      const k = store.fieldsByNote.get(n.id)?.get("skill_budget");
      if (k && flat(k.formula) === "8+(level-1)+skill_reclaimed") await store.putField({ ...k, formula: SKILL_BUDGET_FORMULA }, cs);
    }
  });
  for (const n of characters) {
    await editPage(n, (_doc, frag) => {
      replacePara(frag, "Attributes can't go below 0. 4 + one per 3 levels.", [p(muted(ATTR_BUDGET_NOTE))]);
      replacePara(frag, "8 + one per level; up to 6 back", [p(muted(SKILL_BUDGET_NOTE))]);
    });
  }
}

// --------------------------------------------------------------------------- level 6
// Livelihood, the new top rank. A rank formula is only replaced where it is
// still the kit's own for the old five-rank ladder (or the old Usable Energy).
async function upgrade6(store: ScopeStore, characterTemplates: AgNote[]) {
  const flat = (x: string | null | undefined) => (x ?? "").replace(/\s+/g, "");
  const old = rankLadder(RANK_NAMES.slice(0, 5));
  const charIds = new Set(characterTemplates.map((t) => t.id));
  const notes = Array.from(store.notes.values());
  const characters = notes.filter((n) => charIds.has(n.id) || (n.templateId && charIds.has(n.templateId)));
  const oldTags = ["Unranked", ...old.labels].join("|");
  await store.run(async (cs) => {
    for (const n of characters) {
      for (const [key, formula] of Object.entries(RANK_FORMULAS)) {
        const f = store.fieldsByNote.get(n.id)?.get(key);
        if (f && flat(f.formula) === flat(old.formulas[key]) && f.formula !== formula) await store.putField({ ...f, formula }, cs);
      }
      const rank = store.fieldsByNote.get(n.id)?.get("rank");
      if (rank && (!rank.options.tooltip || rank.options.tooltip.startsWith("Your rank is read from your"))) await store.putField({ ...rank, options: { ...rank.options, tooltip: rankTooltip() } }, cs);
    }
    // Items' Rank tag can be a Livelihood star too.
    for (const fields of Array.from(store.fieldsByNote.values())) {
      const f = fields.get("rank_tag");
      if (f && f.type === "select" && (f.options.choices ?? []).join("|") === oldTags) await store.putField({ ...f, options: { ...f.options, choices: ["Unranked", ...LADDER_LABELS] } }, cs);
    }
  });
}

// --------------------------------------------------------------------------- level 7
// Attribute points: one per main rank (not per star); skill points stay one per
// star. Training items (manuals, pills…) raise values for good or grant points,
// through bonus point values on the character.
async function upgrade7(store: ScopeStore, characterTemplates: AgNote[]) {
  const flat = (x: string | null | undefined) => (x ?? "").replace(/\s+/g, "");
  const charIds = new Set(characterTemplates.map((t) => t.id));
  const characters = Array.from(store.notes.values()).filter((n) => charIds.has(n.id) || (n.templateId && charIds.has(n.templateId)));
  const oldAttr = ["4+floor(level/3)", "4+floor(level/3)+rank_index"];
  const oldSkill = ["8+(level-1)+skill_reclaimed", "8+(level-1)+skill_reclaimed+rank_index"];
  await store.run(async (cs) => {
    for (const n of characters) {
      const fields = store.fieldsByNote.get(n.id);
      const level = fields?.get("level");
      for (const [key, label] of [["bonus_attr_points", "Bonus attribute points"], ["bonus_skill_points", "Bonus skill points"]] as const) {
        if (fields?.get(key)) continue;
        await store.putField({ id: randomUUID(), noteId: n.id, key, label, type: "number", value: 0, formula: null, options: { min: 0, tooltip: `Extra ${key === "bonus_attr_points" ? "attribute" : "skill"} points from training items (manuals, pills, elixirs…). They add to the budget.` }, acl: { view: "inherit", edit: "inherit" }, sortOrder: level?.sortOrder ?? 0, templateFieldId: null }, cs);
      }
      const a = store.fieldsByNote.get(n.id)?.get("attr_budget");
      if (a && oldAttr.includes(flat(a.formula))) await store.putField({ ...a, formula: ATTR_BUDGET_FORMULA }, cs);
      const k = store.fieldsByNote.get(n.id)?.get("skill_budget");
      if (k && oldSkill.includes(flat(k.formula))) await store.putField({ ...k, formula: SKILL_BUDGET_FORMULA }, cs);
    }
    if (!Array.from(store.notes.values()).some((x) => x.isTemplate && x.name === "CA Training Item")) {
      await snap.createFromSnapshot(store, trainingTemplateSnapshot(), {}, cs);
    }
  });
  for (const n of characters) {
    await editPage(n, (_doc, frag) => {
      for (const para of findAll(frag, (e) => e.nodeName === "paragraph" && textOf(e).startsWith("Attributes can't go below 0.") && textOf(e) !== ATTR_BUDGET_NOTE)) {
        const parent = para.parent as Y.XmlElement | Y.XmlFragment; const i = parent.toArray().indexOf(para); parent.delete(i, 1); insertNodes(parent, i, [p(muted(ATTR_BUDGET_NOTE))]);
      }
      for (const para of findAll(frag, (e) => e.nodeName === "paragraph" && textOf(e).startsWith("8 + one per level") && textOf(e) !== SKILL_BUDGET_NOTE)) {
        const parent = para.parent as Y.XmlElement | Y.XmlFragment; const i = parent.toArray().indexOf(para); parent.delete(i, 1); insertNodes(parent, i, [p(muted(SKILL_BUDGET_NOTE))]);
      }
    });
  }
}

// --------------------------------------------------------------------------- level 8
// Abilities become sets of techniques. Each single-use ability sheet becomes a
// Technique (same sheet: its rolls, costs, effects, hotbar slots all carry on),
// put inside a new Ability of the same name that the character has. Its rolls
// and effects now reach the character through its ability (ability.holder).
// The character's Ability tab lists the abilities, then all their techniques
// tagged by ability. Items, abilities and traits removed from a character
// stay in the campaign (they're only disconnected).
async function upgrade8(store: ScopeStore, characterTemplates: AgNote[]) {
  const charIds = new Set(characterTemplates.map((t) => t.id));
  const isCharacter = (n?: AgNote) => !!n && (charIds.has(n.id) || (!!n.templateId && charIds.has(n.templateId)) || n.type === "character" || n.type === "npc");
  const characters = Array.from(store.notes.values()).filter((n) => charIds.has(n.id) || (n.templateId && charIds.has(n.templateId)));
  // Single-use abilities: ability sheets without a tag colour (the new Ability sets have one).
  const legacy = Array.from(store.notes.values()).filter((n) => n.type === "ability" && !store.fieldsByNote.get(n.id)?.get("tag_color"));
  const fix = (x: string) => (x ?? "").replace(/@holder\./g, `@${TECHNIQUE_VIA}.`);
  await store.run(async (cs) => {
    // 1. They become techniques: type, and every route to the character goes through the ability.
    for (const n of legacy) {
      const isKitTemplate = n.isTemplate && n.name === "CA Ability";
      await store.putNote({
        ...n, type: "technique",
        ...(isKitTemplate ? { name: "CA Technique", templateMeta: { ...(n.templateMeta ?? { version: 1 }), description: ASPECT_TEMPLATE_DESCRIPTION } } : {}),
      }, cs);
      for (const a of store.actionsOf(n.id)) {
        const r = a.options?.roll;
        const roll = r ? { ...r, via: r.via === "holder" ? TECHNIQUE_VIA : r.via, count: fix(r.count), die: fix(r.die), bonus: fix(r.bonus), costs: r.costs.map((c) => ({ ...c, amount: fix(c.amount) })) } : undefined;
        const steps = JSON.parse(fix(JSON.stringify(a.steps)));
        await store.putAction({ ...a, steps, ...(roll ? { options: { ...a.options, roll } } : {}) }, cs);
      }
      for (const f of Array.from(store.fieldsByNote.get(n.id)?.values() ?? [])) {
        if (f.formula && f.formula.includes("@holder.")) await store.putField({ ...f, formula: fix(f.formula) }, cs);
      }
      for (const m of Array.from(store.modifiers.values())) {
        if (m.noteId === n.id && m.via === "holder") await store.putModifier({ ...m, via: TECHNIQUE_VIA }, cs);
      }
    }
    // 2. The new Ability (a set of techniques) template.
    let pack = Array.from(store.notes.values()).find((n) => n.isTemplate && n.type === "ability" && store.fieldsByNote.get(n.id)?.get("tag_color"));
    if (!pack) pack = await snap.createFromSnapshot(store, abilityPackSnapshot(), {}, cs);
    const packSnap = await snap.takeSnapshot(store, pack.id);
    // 3. Each technique a character had goes into an Ability of the same name, which the character has.
    const perCharacter = new Map<string, number>();
    for (const n of legacy.filter((x) => !x.isTemplate)) {
      const held = store.linksOf(n.id).map((l) => (l.fromNoteId === n.id && l.label === "holder" ? { l, other: l.toNoteId } : l.toNoteId === n.id && l.reverseLabel === "holder" ? { l, other: l.fromNoteId } : null))
        .filter((x): x is NonNullable<typeof x> => !!x && isCharacter(store.notes.get(x.other)));
      if (!held.length) continue;
      const k = perCharacter.get(held[0].other) ?? 0;
      perCharacter.set(held[0].other, k + 1);
      const a = await snap.createFromSnapshot(store, packSnap, { name: n.name, folder: n.folder, ownerIds: [...n.ownerIds], portrait: n.portrait }, cs, { fromTemplateId: pack.id });
      await store.putNote({ ...store.notes.get(a.id)!, acl: { ...n.acl } }, cs);
      const desc = store.fieldsByNote.get(n.id)?.get("description")?.value;
      const fd = store.fieldsByNote.get(a.id)?.get("description");
      if (fd && typeof desc === "string") await store.putField({ ...fd, value: desc }, cs);
      const fc = store.fieldsByNote.get(a.id)?.get("tag_color");
      if (fc) await store.putField({ ...fc, value: abilityColor(k) }, cs);
      for (const { l, other } of held) {
        await store.removeLink(l.id, cs);
        await store.putLink({ id: randomUUID(), fromNoteId: a.id, toNoteId: other, label: "holder", reverseLabel: "abilities", acl: { ...l.acl }, createdAt: Date.now() }, cs);
      }
      await store.putLink({ id: randomUUID(), fromNoteId: n.id, toNoteId: a.id, label: "ability", reverseLabel: "techniques", acl: { view: "inherit", edit: "inherit" }, createdAt: Date.now() }, cs);
    }
  });
  // 4. Pages: techniques show their ability and roll through it; characters get the new Ability tab.
  for (const n of legacy) {
    await editPage(n, (_doc, frag) => {
      for (const el of findAll(frag, (e) => e.nodeName === "agRolls" || e.nodeName === "agEffects")) {
        if (el.getAttribute("via") === "holder") el.setAttribute("via", TECHNIQUE_VIA);
      }
      if (!findAll(frag, (e) => e.nodeName === "agLinks" && e.getAttribute("label") === "ability").length) insertNodes(frag, 0, [techniqueAbilityNode()]);
    });
  }
  for (const n of characters) {
    await editPage(n, (_doc, frag) => {
      const tab = findAll(frag, (e) => e.nodeName === "agTab" && e.getAttribute("title") === "Ability")[0];
      if (tab && !findAll(tab, (e) => e.nodeName === "agLinks" && String(e.getAttribute("label")).startsWith("abilities.")).length) {
        tab.delete(0, tab.length);
        appendNodes(tab, techniqueAbilityTab());
      }
      // Removing an item or trait takes it off this character only.
      for (const el of findAll(frag, (e) => e.nodeName === "agLinks" && (e.getAttribute("label") === "items" || e.getAttribute("label") === "traits"))) {
        const cfg = (el.getAttribute("config") ?? {}) as any;
        if (cfg.remove === "delete") el.setAttribute("config", { ...cfg, remove: "disconnect" } as any);
      }
      for (const para of findAll(frag, (e) => e.nodeName === "paragraph" && textOf(e) === LEGACY_INVENTORY_HELP)) {
        const parent = para.parent as Y.XmlElement | Y.XmlFragment; const i = parent.toArray().indexOf(para); parent.delete(i, 1); insertNodes(parent, i, [p(muted(INVENTORY_HELP))]);
      }
    });
  }
}

// --------------------------------------------------------------------------- level 9
// Characters' items, abilities and traits become their own copies ("Player Owned
// Copies"): picked or dragged onto a character, an original gives a copy and stays
// as it is; a copy moves; one taken off stays among the copies to give again.
async function upgrade9(store: ScopeStore, characterTemplates: AgNote[]) {
  const charIds = new Set(characterTemplates.map((t) => t.id));
  const characters = Array.from(store.notes.values()).filter((n) => charIds.has(n.id) || (n.templateId && charIds.has(n.templateId)));
  await renameTechniquesToAspects(store, characters);
  // Abilities' own pages: their techniques list gives copies too.
  const abilities = Array.from(store.notes.values()).filter((n) => n.type === "ability" && store.fieldsByNote.get(n.id)?.get("tag_color"));
  await store.run((cs) => adoptCharacterCopies(store, cs));
  const giveCopies = (el: Y.XmlElement) => {
    const cfg = (el.getAttribute("config") ?? {}) as any;
    if (cfg.add && !cfg.add.copy) el.setAttribute("config", { ...cfg, add: { ...cfg.add, copy: true, copyFolder: CA_COPIES_FOLDER } } as any);
  };
  for (const n of characters) {
    await editPage(n, (_doc, frag) => {
      for (const el of findAll(frag, (e) => e.nodeName === "agLinks" && ["items", "traits", "abilities", "abilities.aspects"].includes(String(e.getAttribute("label"))))) giveCopies(el);
      for (const [starts, text] of [["Each item's rolls are on its card", INVENTORY_HELP], ["Each ability is a set of techniques.", ABILITY_SET_HELP]] as const) {
        for (const para of findAll(frag, (e) => e.nodeName === "paragraph" && textOf(e).startsWith(starts) && textOf(e) !== text)) {
          const parent = para.parent as Y.XmlElement | Y.XmlFragment; const i = parent.toArray().indexOf(para); parent.delete(i, 1); insertNodes(parent, i, [p(muted(text))]);
        }
      }
    });
  }
  for (const n of abilities) {
    await editPage(n, (_doc, frag) => {
      for (const el of findAll(frag, (e) => e.nodeName === "agLinks" && e.getAttribute("label") === "aspects")) giveCopies(el);
    });
  }
}

// Techniques are called Ability Aspects: sheet type "aspect", connected to their
// ability as "aspects"; the kit's wording on the pages follows. Text the GM wrote
// is left alone (only the kit's own sentences change).
const KIT_WORDING: Array<[string, string]> = [
  [" Techniques", " Ability Aspects"],
  [": its techniques' tags and cards on the character use it.", ": its aspects' tags and cards on the character use it."],
  ["Each technique is one use of this ability, with its own rolls and Energy / Focus costs. Press Add to make one (or drag one here from the sidebar); open it to set its rolls up. The character who has this ability rolls and pays.",
    "Each aspect is one use of this ability, with its own rolls and Energy / Focus costs. Press Add to make one (or drag one here from the sidebar); open it to set its rolls up. The character who has this ability rolls and pays."],
  ["rolled and paid by whoever has this technique's ability.", "rolled and paid by whoever has this aspect's ability."],
  ["Passive changes this technique makes to whoever has its ability (leave empty if none).", "Passive changes this aspect makes to whoever has its ability (leave empty if none)."],
  ["notes about this technique only the GM sees.", "notes about this aspect only the GM sees."],
];
const renameJson = (v: unknown) => JSON.parse(JSON.stringify(v).replace(/Techniques/g, "Aspects").replace(/techniques/g, "aspects").replace(/Technique/g, "Aspect").replace(/technique/g, "aspect").replace(/a aspect/g, "an aspect"));
function kitWordingToAspects(frag: Y.XmlFragment) {
  for (const el of findAll(frag, () => true)) {
    for (const c of el.toArray()) {
      if (!(c instanceof Y.XmlText)) continue;
      const delta = c.toDelta() as Array<{ insert: unknown; attributes?: Record<string, unknown> }>;
      let changed = false;
      const next = delta.map((d) => {
        if (typeof d.insert !== "string") return d;
        let t = d.insert;
        for (const [a, b] of KIT_WORDING) if (t.includes(a)) t = t.split(a).join(b);
        if (t !== d.insert) changed = true;
        return { ...d, insert: t };
      });
      if (changed) { c.delete(0, c.length); c.applyDelta(next); }
    }
    // The lists: their connection, what they add, their columns and empty text.
    if (el.nodeName === "agLinks") {
      for (const k of ["label", "config", "columns"]) {
        const v = el.getAttribute(k) as unknown;
        if (v === undefined || v === null) continue;
        const r = renameJson(v);
        if (JSON.stringify(r) !== JSON.stringify(v)) el.setAttribute(k, r as any);
      }
    }
  }
}
async function renameTechniquesToAspects(store: ScopeStore, characters: AgNote[]) {
  const techniques = Array.from(store.notes.values()).filter((n) => n.type === "technique");
  const abilities = Array.from(store.notes.values()).filter((n) => n.type === "ability");
  await store.run(async (cs) => {
    for (const n of techniques) {
      const kit = n.isTemplate && n.name === "CA Technique";
      await store.putNote({ ...n, type: "aspect", ...(kit ? { name: "CA Ability Aspect", templateMeta: { ...(n.templateMeta ?? { version: 1 }), description: ASPECT_TEMPLATE_DESCRIPTION } } : {}) }, cs);
    }
    for (const l of Array.from(store.links.values())) {
      if (l.label === "techniques" || l.reverseLabel === "techniques") {
        await store.putLink({ ...l, label: l.label === "techniques" ? "aspects" : l.label, reverseLabel: l.reverseLabel === "techniques" ? "aspects" : l.reverseLabel }, cs);
      }
    }
  });
  const pages = async (n: AgNote) => {
    await editPage(n, (_doc, frag) => kitWordingToAspects(frag));
    for (const r of Array.from(store.regions.values()).filter((x) => x.noteId === n.id)) await editRegion(n, r.id, (frag) => kitWordingToAspects(frag));
  };
  for (const n of [...techniques, ...abilities]) await pages(n);
  // Characters: their Ability tab is the kit's — the new one, with Ability Aspects.
  for (const n of characters) {
    await editPage(n, (_doc, frag) => {
      const tab = findAll(frag, (e) => e.nodeName === "agTab" && e.getAttribute("title") === "Ability")[0];
      if (tab && findAll(tab, (e) => e.nodeName === "agLinks" && e.getAttribute("label") === "abilities.techniques").length) {
        tab.delete(0, tab.length);
        appendNodes(tab, techniqueAbilityTab());
      }
    });
  }
}

// --------------------------------------------------------------------------- level 10
// Abilities inside abilities: an ability's page gets "Abilities within"; an
// aspect rolls as whoever has its ability at the top of the chain
// (ability.holder*); the character's Ability Aspects list shows the aspects of
// the abilities inside its abilities too (abilities+.aspects).
async function upgrade10(store: ScopeStore, characterTemplates: AgNote[]) {
  const charIds = new Set(characterTemplates.map((t) => t.id));
  const characters = Array.from(store.notes.values()).filter((n) => charIds.has(n.id) || (n.templateId && charIds.has(n.templateId)));
  const aspects = Array.from(store.notes.values()).filter((n) => n.type === "aspect");
  const abilities = Array.from(store.notes.values()).filter((n) => n.type === "ability" && store.fieldsByNote.get(n.id)?.get("tag_color"));
  const OLD = "ability.holder";
  const up = (x: string) => (x ?? "").split(`@${OLD}.`).join(`@${ASPECT_VIA}.`);
  await store.run(async (cs) => {
    for (const n of aspects) {
      for (const a of store.actionsOf(n.id)) {
        const r = a.options?.roll;
        const roll = r ? { ...r, via: r.via === OLD ? ASPECT_VIA : r.via, count: up(r.count), die: up(r.die), bonus: up(r.bonus), costs: r.costs.map((c) => ({ ...c, amount: up(c.amount) })) } : undefined;
        const steps = JSON.parse(up(JSON.stringify(a.steps)));
        if (JSON.stringify(roll) !== JSON.stringify(r) || JSON.stringify(steps) !== JSON.stringify(a.steps)) await store.putAction({ ...a, steps, ...(roll ? { options: { ...a.options, roll } } : {}) }, cs);
      }
      for (const f of Array.from(store.fieldsByNote.get(n.id)?.values() ?? [])) if (f.formula?.includes(`@${OLD}.`)) await store.putField({ ...f, formula: up(f.formula) }, cs);
    }
    for (const m of Array.from(store.modifiers.values())) {
      const owner = store.notes.get(m.noteId);
      if (owner?.type === "aspect" && m.via === OLD) await store.putModifier({ ...m, via: ASPECT_VIA }, cs);
      if (owner?.type === "ability" && m.via === "holder") await store.putModifier({ ...m, via: "holder*" }, cs);
    }
  });
  for (const n of aspects) {
    await editPage(n, (_doc, frag) => {
      for (const el of findAll(frag, (e) => e.nodeName === "agRolls" || e.nodeName === "agEffects")) if (el.getAttribute("via") === OLD) el.setAttribute("via", ASPECT_VIA);
    });
  }
  for (const n of abilities) {
    await editPage(n, (_doc, frag) => {
      for (const el of findAll(frag, (e) => e.nodeName === "agEffects")) if (el.getAttribute("via") === "holder") el.setAttribute("via", "holder*");
      replacePara(frag, "Passive changes this ability makes to its holder", [p(muted("Passive changes this ability makes to the character who has it (leave empty if none)."))]);
      if (findAll(frag, (e) => e.nodeName === "agLinks" && e.getAttribute("label") === "abilities").length) return;
      // "Abilities within" goes before the Effects heading (or the GM notes, or at the end).
      const top = frag.toArray();
      let at = top.findIndex((c) => c instanceof Y.XmlElement && c.nodeName === "heading" && textOf(c).trim() === "Effects");
      if (at < 0) at = top.findIndex((c) => c instanceof Y.XmlElement && c.nodeName === "agRegion");
      insertNodes(frag, at < 0 ? top.length : at, subAbilityNodes());
    });
  }
  for (const n of characters) {
    await editPage(n, (_doc, frag) => {
      for (const el of findAll(frag, (e) => e.nodeName === "agLinks")) {
        const label = String(el.getAttribute("label"));
        if (label === "abilities.aspects") el.setAttribute("label", `${ALL_ABILITIES}.aspects`);
        if (label === "abilities") {
          const cols = (el.getAttribute("columns") ?? []) as any[];
          if (Array.isArray(cols) && !cols.some((c) => c?.ref === "abilities")) el.setAttribute("columns", ABILITY_SET_COLUMNS as any);
        }
      }
      replacePara(frag, "Every aspect from this character's abilities", [p(muted(ASPECT_HELP))]);
    });
  }
}

// --------------------------------------------------------------------------- level 11
// A character's items, traits and abilities (and an ability's abilities within)
// are only added — from the sidebar, as the character's own copy — never made
// new right there (a sheet made inside a character had no original to copy).
async function upgrade11(store: ScopeStore, characterTemplates: AgNote[]) {
  const charIds = new Set(characterTemplates.map((t) => t.id));
  const characters = Array.from(store.notes.values()).filter((n) => charIds.has(n.id) || (n.templateId && charIds.has(n.templateId)));
  const abilities = Array.from(store.notes.values()).filter((n) => n.type === "ability" && store.fieldsByNote.get(n.id)?.get("tag_color"));
  const addOnly = (labels: string[]) => (_doc: Y.Doc, frag: Y.XmlFragment) => {
    for (const el of findAll(frag, (e) => e.nodeName === "agLinks" && labels.includes(String(e.getAttribute("label"))))) {
      const cfg = (el.getAttribute("config") ?? {}) as any;
      if (cfg.add && cfg.add.createNew !== false) el.setAttribute("config", { ...cfg, add: { ...cfg.add, createNew: false } } as any);
    }
  };
  for (const n of characters) {
    await editPage(n, addOnly(["items", "traits", "abilities"]));
    for (const r of Array.from(store.regions.values()).filter((x) => x.noteId === n.id)) await editRegion(n, r.id, (frag) => addOnly(["items", "traits", "abilities"])(null as any, frag));
  }
  for (const n of abilities) await editPage(n, addOnly(["abilities"]));
}

// --------------------------------------------------------------------------- level 12
// Focus has nothing to do with wounds (it's spent targeting an enemy, by hand):
// wounds lose their "Focus cost to aim here", and the Focus section its note
// about choosing where a wound lands — it keeps its current / max and bar.
async function upgrade12(store: ScopeStore, characterTemplates: AgNote[]) {
  const charIds = new Set(characterTemplates.map((t) => t.id));
  const characters = Array.from(store.notes.values()).filter((n) => charIds.has(n.id) || (n.templateId && charIds.has(n.templateId)));
  const wounds = Array.from(store.notes.values()).filter((n) => n.type === "wound");
  await store.run(async (cs) => {
    for (const n of wounds) {
      const f = store.fieldsByNote.get(n.id)?.get("focus_cost");
      if (f) await store.removeField(f.id, cs);
    }
  });
  for (const n of wounds) {
    await editPage(n, (_doc, frag) => {
      for (const para of findAll(frag, (e) => e.nodeName === "paragraph" && findAll(e, (x) => x.nodeName === "agField" && x.getAttribute("ref") === "focus_cost").length > 0)) {
        const parent = para.parent as Y.XmlElement | Y.XmlFragment; const i = parent.toArray().indexOf(para); parent.delete(i, 1); insertNodes(parent, i, [woundBadges()]);
      }
    });
  }
  const focusPara = (frag: Y.XmlFragment) => replacePara(frag, "6 to start, +1 per star. Choosing where a wound lands", [p(muted(FOCUS_NOTE))]);
  for (const n of characters) {
    await editPage(n, (_doc, frag) => focusPara(frag));
    for (const r of Array.from(store.regions.values()).filter((x) => x.noteId === n.id)) await editRegion(n, r.id, focusPara);
  }
}

// --------------------------------------------------------------------------- level 13
// Players see and roll what's on their character but don't change it: copies
// lose the owners they picked up from their character (the GM gives ownership
// when they want someone to edit one) and get them as users instead.
async function upgrade13(store: ScopeStore) {
  const copies = Array.from(store.notes.values()).filter((n) => n.copyOf && !n.isTemplate);
  await store.run(async (cs) => {
    for (const n of copies) if (n.ownerIds.length) await store.putNote({ ...n, ownerIds: [] }, cs, true);
    for (const n of copies) await syncCopyOwners(store, n.id, cs);
  });
}

// --------------------------------------------------------------------------- level 14
// Most items have a rank but no star: an item's Rank can be "Gold" as well as
// "Gold 3". Choices the GM added stay (after the kit's).
async function upgrade14(store: ScopeStore) {
  await store.run(async (cs) => {
    for (const fields of Array.from(store.fieldsByNote.values())) {
      const f = fields.get("rank_tag");
      if (!f || f.type !== "select") continue;
      const have = f.options.choices ?? [];
      const choices = [...ITEM_RANK_CHOICES, ...have.filter((c) => !ITEM_RANK_CHOICES.includes(c))];
      if (choices.join("|") !== have.join("|")) await store.putField({ ...f, options: { ...f.options, choices } }, cs);
    }
  });
}

// --------------------------------------------------------------------------- level 15
// The tracker card shows the character's DC where it showed the last roll (rolls
// are in the dice tray and the roll history).
async function upgrade15(store: ScopeStore) {
  const st = store.settings;
  if (store.scope.kind !== "campaign" || !st) return;
  let changed = false;
  const cards = st.tracker.cards.map((c) => {
    if (c.id !== "ca-card") return c;
    const items = c.layout.items.map((it) => {
      if (it.widget.kind !== "lastRoll") return it;
      changed = true;
      return { ...it, y: Math.max(0, it.y - 2), h: Math.max(it.h, 18), widget: { ...CA_CARD_DC } as any };
    });
    return { ...c, layout: { ...c.layout, items } };
  });
  if (changed) await store.run((cs) => store.putSettings({ ...st, tracker: { ...st.tracker, cards } }, cs));
}

// --------------------------------------------------------------------------- level 16
// Help text moves out of the way: each grey description under a title becomes
// a ? beside that title. The Overview is condensed — Rank, DC, Health, Energy
// Pool, Energy and Focus in one panel on top, then the identity chips (no
// Level: C.A. goes by rank; DC is up in the panel; Languages across the whole
// row), the traits as icons, and Wounds. The Traits tab goes (traits are on the
// Overview) and traits get Rolls like items and abilities. The point budgets
// lose their level terms.

const MUTED = "#a8a29e";
/** A plain grey help paragraph the kit put under something (no values or buttons in it). */
function isMutedHelp(el: Y.XmlElement): boolean {
  if (el.nodeName !== "paragraph" || !el.length) return false;
  let text = "";
  for (const c of el.toArray()) {
    if (!(c instanceof Y.XmlText)) return false;
    for (const d of c.toDelta() as Array<{ insert: unknown; attributes?: any }>) {
      if (typeof d.insert !== "string") return false;
      if (!d.insert.trim()) { text += d.insert; continue; }
      if (d.attributes?.textStyle?.color !== MUTED) return false;
      text += d.insert;
    }
  }
  return text.trim().length > 0;
}
const tipNode = (text: string): DocNode => tip(text.trim());
/** Put a ? with `text` beside a title: after a heading's words, or after the bold title in a columns' first cell. */
function addTipTo(title: Y.XmlElement, text: string): boolean {
  if (findAll(title, (e) => e.nodeName === "agTip").length) return true;
  const target = title.nodeName === "heading" ? title : title.nodeName === "agColumns" ? findAll(title, (e) => e.nodeName === "paragraph")[0] : undefined;
  if (!target) return false;
  const last = target.toArray()[target.length - 1];
  if (last instanceof Y.XmlText) last.insert(last.length, " ");
  else appendNodes(target, [{ text: " " } as any]);
  appendNodes(target, [tipNode(text)]);
  return true;
}
/** Every grey help paragraph whose title is close above it becomes that title's ?. */
function helpToTips(frag: Y.XmlFragment | Y.XmlElement) {
  for (const para of findAll(frag, isMutedHelp)) {
    const parent = para.parent as Y.XmlElement | Y.XmlFragment;
    const kids = parent.toArray();
    const at = kids.indexOf(para);
    let title: Y.XmlElement | null = null;
    for (let k = at - 1; k >= Math.max(0, at - 5); k--) {
      const c = kids[k];
      if (!(c instanceof Y.XmlElement) || c.nodeName === "horizontalRule") break;
      if (c.nodeName === "heading" || (c.nodeName === "agColumns" && hasBoldTitle(c))) { title = c; break; }
      if (isMutedHelp(c)) break;
    }
    if (title && addTipTo(title, textOf(para))) parent.delete(parent.toArray().indexOf(para), 1);
  }
}
/** A columns row whose first cell starts with a bold title (a framed section's title row). */
function hasBoldTitle(cols: Y.XmlElement): boolean {
  const para = findAll(cols, (e) => e.nodeName === "paragraph")[0];
  if (!para) return false;
  return para.toArray().some((c) => c instanceof Y.XmlText && (c.toDelta() as any[]).some((d) => typeof d.insert === "string" && d.insert.trim() && d.attributes?.bold));
}
/** Remove the paragraph(s) starting with `starts`. */
function dropPara(frag: Y.XmlFragment | Y.XmlElement, starts: string) {
  for (const para of findAll(frag, (e) => e.nodeName === "paragraph" && textOf(e).trim().startsWith(starts))) {
    const parent = para.parent as Y.XmlElement | Y.XmlFragment;
    parent.delete(parent.toArray().indexOf(para), 1);
  }
}
const KIT_OVERVIEW_SECTIONS = new Set(["Rank", "Health", "Energy Pool", "Focus", "Wounds"]);

async function upgrade16(store: ScopeStore, characterTemplates: AgNote[]) {
  const notes = Array.from(store.notes.values());
  const charIds = new Set(characterTemplates.map((t) => t.id));
  const characters = notes.filter((n) => charIds.has(n.id) || (n.templateId && charIds.has(n.templateId)));
  const fieldOf = (n: AgNote, key: string) => store.fieldsByNote.get(n.id)?.get(key);
  const traits = notes.filter((n) => n.type === "trait" && fieldOf(n, "summary"));

  // Budgets without levels (where the GM hasn't changed them); then Level itself, unless something still uses it.
  const flat = (x: string | null | undefined) => (x ?? "").replace(/\s+/g, "");
  await store.run(async (cs) => {
    for (const n of characters) {
      const a = fieldOf(n, "attr_budget");
      if (a && flat(a.formula) === flat(LEVEL_ATTR_BUDGET_FORMULA)) await store.putField({ ...a, formula: ATTR_BUDGET_FORMULA }, cs);
      const k = fieldOf(n, "skill_budget");
      if (k && flat(k.formula) === flat(LEVEL_SKILL_BUDGET_FORMULA)) await store.putField({ ...k, formula: SKILL_BUDGET_FORMULA }, cs);
    }
    for (const n of characters) {
      const lvl = fieldOf(n, "level");
      if (!lvl) continue;
      const used = Array.from(store.fieldsByNote.get(n.id)?.values() ?? []).some((f) => f.key !== "level" && /\blevel\b/.test(f.formula ?? ""));
      if (!used) await store.removeField(lvl.id, cs);
    }
  });

  // Traits: a Rolls block (before their Effects), and help as ?s.
  for (const n of traits) {
    await editPage(n, (_doc, frag) => {
      if (!hasType(frag, "agRolls")) {
        const top = frag.toArray();
        let at = top.findIndex((c) => c instanceof Y.XmlElement && c.nodeName === "heading" && textOf(c).trim() === "Effects");
        if (at < 0) at = top.length;
        insertNodes(frag, at, traitRollsNodes());
      }
      helpToTips(frag);
    });
  }

  // Every other kit sheet: its help as ?s (abilities, aspects, items, wounds).
  const others = notes.filter((n) => !charIds.has(n.id) && !(n.templateId && charIds.has(n.templateId)) && n.type !== "trait"
    && ["ability", "aspect", "item", "wound"].includes(n.type));
  for (const n of others) {
    await editPage(n, (_doc, frag) => {
      if (n.type === "ability") replacePara(frag, "Tag colour", [tagColourLine()]);
      if (n.type === "item") {
        for (const para of findAll(frag, (e) => e.nodeName === "paragraph" && textOf(e).trim().startsWith("Heals") && textOf(e).includes("Using one takes it from the stack"))) {
          const parent = para.parent as Y.XmlElement | Y.XmlFragment;
          const i = parent.toArray().indexOf(para);
          // The "Use" heading above gets the explanation.
          const head = parent.toArray().slice(0, i).reverse().find((c) => c instanceof Y.XmlElement && c.nodeName === "heading") as Y.XmlElement | undefined;
          if (head) addTipTo(head, CONSUMABLE_HELP);
          parent.delete(i, 1);
          insertNodes(parent, i, [consumableLine()]);
        }
      }
      helpToTips(frag);
    });
    for (const r of store.regionsOf(n.id)) await editRegion(n, r.id, helpToTips);
  }

  // Characters (and their template): the new Overview, no Traits tab, help as ?s.
  for (const n of characters) {
    const regions = store.regionsOf(n.id);
    const wounds = regions.find((r) => r.label === "Wounds");
    const initiative = store.actionsOf(n.id).find((a) => a.name === "Initiative");
    await editPage(n, (doc, frag) => {
      const tabsEls = findAll(frag, (e) => e.nodeName === "agTab");
      const overview = tabsEls.find((e) => e.getAttribute("title") === "Overview");
      const traitsTab = tabsEls.find((e) => e.getAttribute("title") === "Traits");
      if (overview) {
        // What the GM added to the Overview themselves stays, after the kit's parts.
        const keep: Y.XmlElement[] = [];
        let canvasId = "cv_identity";
        for (const c of overview.toArray()) {
          if (!(c instanceof Y.XmlElement)) continue;
          if (c.nodeName === "agCanvas") { canvasId = String(c.getAttribute("canvasId") || canvasId); continue; }
          if (c.nodeName === "horizontalRule") continue;
          if (c.nodeName === "agRegion" && KIT_OVERVIEW_SECTIONS.has(store.regions.get(String(c.getAttribute("regionId")))?.label ?? "")) continue;
          // Empty lines, and the initiative button's line (it moves into the panel).
          if (c.nodeName === "paragraph" && !textOf(c).trim() && !findAll(c, () => true).length) continue;
          if (c.nodeName === "paragraph" && initiative && findAll(c, (e) => e.nodeName === "agButton" && e.getAttribute("actionId") === initiative.id).length) continue;
          // An earlier run's vitals panel.
          if (isVitals(c)) continue;
          if (c.nodeName === "heading" && textOf(c).trim() === "Traits") continue;
          if (c.nodeName === "agLinks" && c.getAttribute("label") === "traits") continue;
          keep.push(c.clone() as Y.XmlElement);
        }
        overview.delete(0, overview.length);
        appendNodes(overview, [
          ...vitalsNodes(initiative?.id ?? null),
          { type: "agCanvas", attrs: { canvasId, width: 648, height: 162, background: "", look: {} } },
          ...traitsNodes(),
          ...(wounds ? [hr(), section(wounds.id, { bg: "#1c1917", outline: "#d4a24c55", radius: 10, padding: 12 })] : []),
        ]);
        if (keep.length) overview.insert(overview.length, keep);
        // The identity chips, rearranged (cleared and laid out afresh; values are untouched).
        const root = doc.getMap<Y.Map<any>>("canvases");
        let m = root.get(canvasId);
        if (!(m instanceof Y.Map)) { m = new Y.Map<any>(); root.set(canvasId, m); }
        const chips = identityChips();
        const ids = new Set(chips.map((c) => String(c.id)));
        for (const k of Array.from(m.keys())) if (!ids.has(k)) m.delete(k);
        for (const c of chips) m.set(String(c.id), c);
      }
      // The Traits tab goes; anything the GM put there besides the list moves to the Overview.
      if (traitsTab) {
        const extra = traitsTab.toArray().filter((c): c is Y.XmlElement => c instanceof Y.XmlElement && !(c.nodeName === "agLinks" && c.getAttribute("label") === "traits") && !(c.nodeName === "paragraph" && !textOf(c).trim() && !c.length));
        if (overview && extra.length) overview.insert(overview.length, extra.map((c) => c.clone() as Y.XmlElement));
        const parent = traitsTab.parent as Y.XmlElement;
        if (parent.length > 1) parent.delete(parent.toArray().indexOf(traitsTab), 1);
      }
      // Skills: the budgets with their ?s; the dice note folds into Attribute Points'.
      for (const cols of findAll(frag, (e) => e.nodeName === "agColumns" && textOf(e).trim().startsWith("Attribute Points"))) {
        const parent = cols.parent as Y.XmlElement | Y.XmlFragment;
        const i = parent.toArray().indexOf(cols);
        parent.delete(i, 1);
        insertNodes(parent, i, [budgetNodes()]);
      }
      dropPara(frag, "Each attribute sets the die its skills roll");
      // Ability tab: Cultivation's note.
      for (const cols of findAll(frag, (e) => e.nodeName === "agColumns" && textOf(e).trim().startsWith("Cultivation"))) {
        const parent = cols.parent as Y.XmlElement | Y.XmlFragment;
        const kids = parent.toArray();
        const next = kids[kids.indexOf(cols) + 1];
        if (next instanceof Y.XmlElement && isMutedHelp(next) && textOf(next).trim().startsWith("Energy type")) { addTipTo(cols, CULTIVATION_HELP); parent.delete(kids.indexOf(next), 1); }
      }
      // Inventory: its help goes behind an "Items" heading over the list.
      for (const para of findAll(frag, (e) => isMutedHelp(e) && /^Each item's rolls are on its card/.test(textOf(e).trim()))) {
        const parent = para.parent as Y.XmlElement | Y.XmlFragment;
        parent.delete(parent.toArray().indexOf(para), 1);
        const list = parent.toArray().findIndex((c) => c instanceof Y.XmlElement && c.nodeName === "agLinks" && c.getAttribute("label") === "items");
        if (list >= 0) insertNodes(parent, list, [itemsHeading()]);
      }
      helpToTips(frag);
    });
    // The Wounds section: its note behind a ? by its title.
    if (wounds) {
      await editRegion(n, wounds.id, (frag) => {
        for (const para of findAll(frag, (e) => isMutedHelp(e) && textOf(e).trim().startsWith("Minor = 5+"))) {
          const parent = para.parent as Y.XmlElement | Y.XmlFragment;
          const title = findAll(frag, (e) => e.nodeName === "agColumns")[0];
          if (title) addTipTo(title, WOUNDS_HELP);
          parent.delete(parent.toArray().indexOf(para), 1);
        }
      });
    }
    for (const r of regions) if (r.id !== wounds?.id && !KIT_OVERVIEW_SECTIONS.has(r.label ?? "")) await editRegion(n, r.id, helpToTips);
  }
  // The old Rank / Health / Energy Pool / Focus sections aren't on the page any more.
  await store.run(async (cs) => {
    for (const n of characters) for (const r of store.regionsOf(n.id)) if (r.label && r.label !== "Wounds" && KIT_OVERVIEW_SECTIONS.has(r.label)) await store.removeRegion(r.id, cs);
  });
}

// --------------------------------------------------------------------------- level 17
// The vitals panel as two mirrored rows of boxes (Rank · Energy Pool · DC, then
// Health · Energy · Focus), each stat framed on its own. Its Initiative button
// is the character's: a lone one left above the tabs goes.
/** The Overview's vitals (either the one-panel version or a row of the boxed one). */
// Level 18 runs it again: four boxes on top (Initiative has its own), the
// resources as taller bars with their numbers on them (Temp is set from the bar).
const VITAL_REFS = ["energy_pool", "hp_max", "focus_max"];
function isVitals(el: Y.XmlElement): boolean {
  return el.nodeName === "agColumns" && findAll(el, (e) => (e.nodeName === "agField" || e.nodeName === "agFieldBlock")
    && (VITAL_REFS.includes(String(e.getAttribute("ref"))) || VITAL_REFS.includes(String(e.getAttribute("maxRef") ?? "")))).length > 0;
}
async function upgrade17(store: ScopeStore, characterTemplates: AgNote[]) {
  const charIds = new Set(characterTemplates.map((t) => t.id));
  const characters = Array.from(store.notes.values()).filter((n) => charIds.has(n.id) || (n.templateId && charIds.has(n.templateId)));
  for (const n of characters) {
    const initiative = store.actionsOf(n.id).find((a) => a.name === "Initiative");
    await editPage(n, (_doc, frag) => {
      const overview = findAll(frag, (e) => e.nodeName === "agTab" && e.getAttribute("title") === "Overview")[0];
      if (!overview) return;
      const kids = overview.toArray();
      const at = kids.findIndex((c) => c instanceof Y.XmlElement && isVitals(c));
      if (at < 0) return;
      // Every old vitals block goes (from the end, so the indexes hold); the new rows take the first one's place.
      for (let i = kids.length - 1; i >= 0; i--) { const c = kids[i]; if (c instanceof Y.XmlElement && isVitals(c)) overview.delete(i, 1); }
      insertNodes(overview, at, vitalsNodes(initiative?.id ?? null));
      // A paragraph holding just the Initiative button, outside the tabs: the vitals have it now.
      if (initiative) {
        for (const c of frag.toArray()) {
          if (!(c instanceof Y.XmlElement) || c.nodeName !== "paragraph" || textOf(c).trim()) continue;
          const els = findAll(c, () => true);
          if (els.length === 1 && els[0].nodeName === "agButton" && els[0].getAttribute("actionId") === initiative.id) frag.delete(frag.toArray().indexOf(c), 1);
        }
      }
    });
  }
}

// --------------------------------------------------------------------------- level 19
// Crafting: Blacksmithing, Alchemy and Rune Making. The crafting item kinds and
// the Blueprint / Recipe / Rune Recipe templates (and the starter set) arrive;
// characters get their crafting skills (on the Skills tab) and a Crafting tab;
// potions get potency (how well they were brewed); weapons get Damage bonus and
// Accuracy, which their rolls add (runes and forging raise them).
async function upgrade19(store: ScopeStore, characterTemplates: AgNote[]) {
  const charIds = new Set(characterTemplates.map((t) => t.id));
  const characters = Array.from(store.notes.values()).filter((n) => charIds.has(n.id) || (n.templateId && charIds.has(n.templateId)));
  const addField = async (note: AgNote, key: string, label: string, value: number | boolean, tooltip: string | undefined, cs: any) => {
    const have = store.fieldsByNote.get(note.id);
    if (have?.get(key)) return false;
    const order = Math.max(0, ...Array.from(have?.values() ?? []).map((f) => f.sortOrder)) + 1;
    const f: AgField = { id: randomUUID(), noteId: note.id, key, label, type: typeof value === "boolean" ? "boolean" : "number", value, formula: null, options: tooltip ? { tooltip } : {}, acl: { view: "inherit", edit: "inherit" }, sortOrder: order, templateFieldId: null };
    await store.putField(f, cs);
    return true;
  };
  await store.run(async (cs) => {
    await applyCACrafting(store, cs, { starter: true });
    // The new item types (the GM's own stay, after the kit's).
    for (const fields of Array.from(store.fieldsByNote.values())) {
      const f = fields.get("item_type");
      if (!f || f.type !== "select") continue;
      const have = f.options.choices ?? [];
      const choices = [...ITEM_TYPES, ...have.filter((c) => !ITEM_TYPES.includes(c))];
      const colors = { ...ITEM_TYPE_COLORS, ...(f.options.choiceColors ?? {}) };
      if (choices.join("|") !== have.join("|")) await store.putField({ ...f, options: { ...f.options, choices, choiceColors: colors } }, cs);
    }
    for (const n of characters) {
      await addField(n, "blacksmithing", "Blacksmithing", 0, CRAFT_SKILL_HELP.blacksmithing, cs);
      await addField(n, "alchemy", "Alchemy", 0, CRAFT_SKILL_HELP.alchemy, cs);
      await addField(n, "rune_making", "Rune Making", 0, CRAFT_SKILL_HELP.rune_making, cs);
    }
    for (const n of Array.from(store.notes.values())) {
      const fields = store.fieldsByNote.get(n.id);
      if (n.type !== "item" || !fields) continue;
      // Potions: potency and inert, and Heal HP adds the potency (unless the GM changed it).
      if (fields.get("heal_dice")) {
        await addField(n, "potency", "Potency", 0, POTENCY_HELP, cs);
        await addField(n, "inert", "Inert", false, undefined, cs);
        for (const a of store.actionsOf(n.id)) {
          if (a.name !== "Heal HP") continue;
          const steps = a.steps.map((st: any) => (st.type === "modify" && st.target === "@owner.hp" && st.op === "add" && st.value === "$heal" ? { ...st, value: HEAL_VALUE } : st));
          if (JSON.stringify(steps) !== JSON.stringify(a.steps)) await store.putAction({ ...a, steps }, cs);
        }
      }
      // Weapons: Damage bonus and Accuracy, which Damage and Strike add.
      if (fields.get("handedness") || String(fields.get("item_type")?.value ?? "") === "Weapon") {
        const newDamage = await addField(n, "damage_bonus", "Damage bonus", 0, "Added to the Damage roll. Forging and runes raise it.", cs);
        await addField(n, "accuracy", "Accuracy", 0, "Added to the Strike roll. A well-forged handle raises it.", cs);
        for (const a of store.actionsOf(n.id)) {
          const r = a.options?.roll;
          if (!r) continue;
          if (/damage/i.test(a.name) && /^-?\d+$/.test(r.bonus.trim())) {
            // A plain number moves into Damage bonus, where runes add to it.
            const fb = store.fieldsByNote.get(n.id)?.get("damage_bonus");
            if (fb && newDamage) await store.putField({ ...fb, value: Number(r.bonus) }, cs);
            await store.putAction({ ...a, options: { ...a.options, roll: { ...r, bonus: Number(r.bonus) && !newDamage ? `${r.bonus} + damage_bonus` : "damage_bonus" } } }, cs);
          } else if (/strike|attack/i.test(a.name) && r.bonus.trim() === "0") {
            await store.putAction({ ...a, options: { ...a.options, roll: { ...r, bonus: "accuracy" } } }, cs);
          }
        }
      }
    }
  });
  // Weapon pages show the two; characters get the crafting box and the Crafting tab.
  for (const n of Array.from(store.notes.values()).filter((x) => x.type === "item" && store.fieldsByNote.get(x.id)?.get("handedness"))) {
    await editPage(n, (_doc, frag) => {
      for (const para of findAll(frag, (e) => e.nodeName === "paragraph" && textOf(e).trim().startsWith("HANDEDNESS") && !textOf(e).includes("DAMAGE"))) {
        appendNodes(para, [{ text: "    " } as any, ...[muted("DAMAGE "), val("damage_bonus", { look: { bold: true } }), { text: "    " } as any, muted("ACCURACY "), val("accuracy", { look: { bold: true } })] as any]);
      }
    });
  }
  for (const n of characters) {
    await editPage(n, (_doc, frag) => {
      const tabsEl = findAll(frag, (e) => e.nodeName === "agTabs")[0];
      if (!tabsEl) return;
      const skills = findAll(tabsEl, (e) => e.nodeName === "agTab" && e.getAttribute("title") === "Skills")[0];
      if (skills && !findAll(skills, (e) => e.nodeName === "agField" && e.getAttribute("ref") === "blacksmithing").length) appendNodes(skills, craftingSkillNodes());
      if (!findAll(tabsEl, (e) => e.nodeName === "agTab" && e.getAttribute("title") === "Crafting").length) {
        appendNodes(tabsEl, [{ type: "agTab", attrs: { title: "Crafting", icon: "Hammer", color: "" }, content: craftingTabContent() }]);
      }
    });
  }
}

// --------------------------------------------------------------------------- level 20
// Crafting stations: a Forge for Blacksmithing, an Alchemist Pot for Alchemy and
// a Runemaking Pen for Rune Making — each craft needs its own in the inventory.
// With them, more to test every craft with: Energy Tonic, Focus Elixir and
// Wound Salve (and their recipes), the Runes of Frost, Storm and Vigor, and
// Bitterroot and Storm Shard.
async function upgrade20(store: ScopeStore) {
  await store.run(async (cs) => {
    await applyCACrafting(store, cs, { starter: true });
    for (const fields of Array.from(store.fieldsByNote.values())) {
      const f = fields.get("item_type");
      if (!f || f.type !== "select") continue;
      const have = f.options.choices ?? [];
      const choices = [...ITEM_TYPES, ...have.filter((c) => !ITEM_TYPES.includes(c))];
      if (choices.join("|") !== have.join("|")) await store.putField({ ...f, options: { ...f.options, choices, choiceColors: { ...ITEM_TYPE_COLORS, ...(f.options.choiceColors ?? {}) } } }, cs);
    }
  });
}

// --------------------------------------------------------------------------- level 21
// Knowledge comes from scrolls: a character knows a blueprint, recipe or rune by
// carrying a scroll that teaches it (Blacksmithing needs one; Alchemy and Rune
// Making work without, but a scroll guides them). Every recipe gets a scroll for
// the GM to hand out, and the example character gets a few. There's no Crafting
// tab any more — a station's own sheet is where its holder crafts.
async function upgrade21(store: ScopeStore, characterTemplates: AgNote[]) {
  let made: Record<string, AgNote> = {};
  await store.run(async (cs) => {
    made = await applyCACrafting(store, cs, { starter: true });
    for (const fields of Array.from(store.fieldsByNote.values())) {
      const f = fields.get("item_type");
      if (!f || f.type !== "select") continue;
      const have = f.options.choices ?? [];
      const choices = [...ITEM_TYPES, ...have.filter((c) => !ITEM_TYPES.includes(c))];
      if (choices.join("|") !== have.join("|")) await store.putField({ ...f, options: { ...f.options, choices, choiceColors: { ...ITEM_TYPE_COLORS, ...(f.options.choiceColors ?? {}) } } }, cs);
    }
    // The example character starts out knowing a few (if it has the starter supplies and no scrolls yet).
    const carried = (id: string) => Array.from(store.links.values()).filter((l) => l.toNoteId === id).map((l) => store.notes.get(l.fromNoteId)).filter((n): n is AgNote => !!n);
    for (const hero of Array.from(store.notes.values()).filter((n) => !n.isTemplate && n.name === "Example Cultivator")) {
      const inv = carried(hero.id);
      if (!inv.some((n) => store.fieldsByNote.get(n.id)?.get("station_for")) || inv.some((n) => store.fieldsByNote.get(n.id)?.get("teaches"))) continue;
      await giveCopies(store, hero, made, STARTER_SCROLLS.map((k): [string, number] => [k, 1]), cs);
    }
  });
  // Characters: the Crafting tab goes (the crafting skills stay on Skills).
  const charIds = new Set(characterTemplates.map((t) => t.id));
  for (const n of Array.from(store.notes.values()).filter((x) => charIds.has(x.id) || (x.templateId && charIds.has(x.templateId)))) {
    await editPage(n, (_doc, frag) => {
      for (const tab of findAll(frag, (e) => e.nodeName === "agTab" && e.getAttribute("title") === "Crafting")) {
        const parent = tab.parent as Y.XmlElement | null;
        if (!parent) continue;
        const idx = parent.toArray().indexOf(tab);
        if (idx >= 0) parent.delete(idx, 1);
      }
    });
  }
  // Stations: their craft opens on their own page.
  for (const n of Array.from(store.notes.values()).filter((x) => x.type === "item" && store.fieldsByNote.get(x.id)?.get("station_for"))) {
    await editPage(n, (_doc, frag) => {
      if (hasType(frag, "agCraftBench")) return;
      const para = findAll(frag, (e) => e.nodeName === "paragraph" && textOf(e).trim().startsWith("FOR"))[0];
      const parent = (para?.parent as Y.XmlElement | Y.XmlFragment | null) ?? frag;
      const idx = para ? parent.toArray().indexOf(para) + 1 : parent.length;
      insertNodes(parent, idx, [craftBenchNode()]);
    });
  }
  // Scrolls (the template and those just made) show what they teach.
  for (const n of Array.from(store.notes.values()).filter((x) => x.type === "item" && store.fieldsByNote.get(x.id)?.get("teaches"))) {
    await editPage(n, (_doc, frag) => { if (!hasType(frag, "agCraftDef") && !hasType(frag, "agCraftBench")) appendNodes(frag, scrollNodes()); });
  }
}

// --------------------------------------------------------------------------- level 22
// An item's rank is its rarity: Rarity goes; Rank (whole ranks, no stars) colours
// the item's card and gives its rune sockets (none at the lowest rank, one more
// each rank up). Gear shows its sockets and the runes set into them.
async function upgrade22(store: ScopeStore, characterTemplates: AgNote[]) {
  const runeable = new Set<string>();
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      const fields = store.fieldsByNote.get(n.id);
      const rank = fields?.get("rank_tag");
      if (!fields || !rank || n.type !== "item") continue;
      if (rank.type === "select") await store.putField({ ...rank, value: itemRankOf(rank.value), options: { ...rank.options, choices: [...ITEM_RANKS], choiceColors: { ...ITEM_RANK_COLORS } } }, cs);
      const rarity = fields.get("rarity");
      if (rarity) await store.removeField(rarity.id, cs);
      const kind = String(fields.get("item_type")?.value ?? "");
      // (Sockets were given here once; level 31 took them out again — runes go by room now.)
      if (RUNEABLE_KINDS.includes(kind) || fields.get("handedness")) runeable.add(n.id);
    }
  });
  // Pages: no Rarity badge; gear gets its sockets line by its runes (or the whole Runes section).
  for (const n of Array.from(store.notes.values()).filter((x) => x.type === "item" && store.fieldsByNote.get(x.id)?.get("rank_tag"))) {
    await editPage(n, (_doc, frag) => {
      for (const el of findAll(frag, (e) => e.nodeName === "agField" && e.getAttribute("ref") === "rarity")) {
        const parent = el.parent as Y.XmlElement | null;
        const idx = parent ? parent.toArray().indexOf(el) : -1;
        if (parent && idx >= 0) parent.delete(idx, 1);
      }
      if (!runeable.has(n.id)) return;
      if (!findAll(frag, (e) => e.nodeName === "agLinks" && e.getAttribute("label") === "runes").length) appendNodes(frag, runeSlotNodes());
    });
  }
  // Inventories: cards coloured by rank, no Rarity badge.
  const charIds = new Set(characterTemplates.map((t) => t.id));
  for (const n of Array.from(store.notes.values()).filter((x) => charIds.has(x.id) || (x.templateId && charIds.has(x.templateId)))) {
    await editPage(n, (_doc, frag) => {
      for (const el of findAll(frag, (e) => e.nodeName === "agLinks" && e.getAttribute("label") === "items")) {
        const cols = (el.getAttribute("columns") ?? []) as any[];
        if (Array.isArray(cols) && cols.some((c) => c?.ref === "rarity")) el.setAttribute("columns", cols.filter((c) => c?.ref !== "rarity") as any);
        const cfg = (el.getAttribute("config") ?? {}) as any;
        if (cfg.accentBy === "rarity") el.setAttribute("config", { ...cfg, accentBy: "rank_tag" } as any);
      }
    });
  }
}

// --------------------------------------------------------------------------- level 23
// Durability is a percentage (0–100) on every item, and an item sells for its
// value at that durability (nothing under 30%). What an item had becomes its
// share of its old maximum; the maximum is always 100.
async function upgrade23(store: ScopeStore, characterTemplates: AgNote[]) {
  const items: AgNote[] = [];
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      const fields = store.fieldsByNote.get(n.id);
      const dur = fields?.get("durability");
      if (!fields || !dur || n.type !== "item") continue;
      items.push(n);
      const max = fields.get("durability_max");
      const d = typeof dur.value === "number" ? dur.value : 100;
      const m = max && typeof max.value === "number" && max.value > 0 ? max.value : null;
      const pct = Math.max(0, Math.min(100, Math.round(m ? (100 * d) / m : d)));
      if (dur.type === "number") await store.putField({ ...dur, value: pct, options: { ...dur.options, min: 0, max: 100, tooltip: DURABILITY_HELP } }, cs);
      if (max && max.type !== "formula") await store.putField({ ...max, type: "formula", value: null, formula: "100", options: { resultType: "number" } }, cs);
      if (!fields.get("sell_value")) {
        const order = Math.max(0, ...Array.from(fields.values()).map((f) => f.sortOrder)) + 1;
        await store.putField({ id: randomUUID(), noteId: n.id, key: "sell_value", label: "Sells for", type: "formula", value: null, formula: SELL_VALUE_FORMULA, options: { resultType: "number", tooltip: SELL_HELP }, acl: { view: "inherit", edit: "inherit" }, sortOrder: order, templateFieldId: null }, cs);
      }
    }
  });
  // Item pages: "Sells for" beside the value.
  for (const n of items) {
    await editPage(n, (_doc, frag) => {
      if (findAll(frag, (e) => e.nodeName === "agField" && e.getAttribute("ref") === "sell_value").length) return;
      const v = findAll(frag, (e) => e.nodeName === "agField" && e.getAttribute("ref") === "value")[0];
      const para = v?.parent as Y.XmlElement | null;
      if (!v || !para) return;
      const idx = para.toArray().indexOf(v);
      insertNodes(para, idx + 1, [{ text: "    " } as any, muted("SELLS FOR "), val("sell_value", { look: { bold: true, textColor: "#facc15" } })] as any);
    });
  }
  // Inventories: what each item sells for.
  const charIds = new Set(characterTemplates.map((t) => t.id));
  for (const n of Array.from(store.notes.values()).filter((x) => charIds.has(x.id) || (x.templateId && charIds.has(x.templateId)))) {
    await editPage(n, (_doc, frag) => {
      for (const el of findAll(frag, (e) => e.nodeName === "agLinks" && e.getAttribute("label") === "items")) {
        const cols = (el.getAttribute("columns") ?? []) as any[];
        if (!Array.isArray(cols) || cols.some((c) => c?.ref === "sell_value")) continue;
        const at = cols.findIndex((c) => c?.ref === "value");
        const next = [...cols]; next.splice(at >= 0 ? at + 1 : next.length, 0, { ref: "sell_value", display: "value", label: "Sells" });
        el.setAttribute("columns", next as any);
      }
    });
  }
}

// --------------------------------------------------------------------------- level 24
// The starter brews say what each grade gives (a Fine draught heals more dice
// and a wound), so it's plain a Fine potion is better. Only recipes the GM
// hasn't given grades of their own.
async function upgrade24(store: ScopeStore) {
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      const effects = STARTER_BREW_EFFECTS[n.name];
      if (!effects || n.isTemplate || n.copyOf) continue;
      const f = store.fieldsByNote.get(n.id)?.get("craft");
      if (!f) continue;
      // Kept as JSON text, or (set from the recipe editor) as the object itself.
      try {
        const c: any = typeof f.value === "string" ? JSON.parse(f.value) : f.value;
        if (!c || typeof c !== "object" || c.kind !== "alchemy" || (Array.isArray(c.effects) && c.effects.length)) continue;
        const next = { ...c, effects };
        await store.putField({ ...f, value: (typeof f.value === "string" ? JSON.stringify(next) : next) as any }, cs);
      } catch { /* the GM's own text: leave it */ }
    }
  });
}

// --------------------------------------------------------------------------- level 26
// The ladder becomes nine ranks (Mortal to Paragon) of nine Pillars: every character's rank, Health, Usable
// Energy, Focus, skill and attribute points, Lifespan and Absorption follow the Energy Pool they already have (HP,
// Energy and Focus rise with their new maximums, as on any rank up). Stars are Pillars in every text. Item ranks are
// the rank names (no Pillars): every item starts Unranked; sockets are 0 Unranked, 1 Mortal … 9 Paragon. Weapons'
// Damage rolls get Damage Die, and the weapon blueprints their new dice (plus Short Sword, Longbow and Warbow).
const LEGACY_TEXTS: Array<[string, string]> = [
  [LEGACY_RANK_HELP, RANK_HELP],
  [LEGACY_HEALTH_HELP, HEALTH_HELP],
  [LEGACY_ENERGY_HELP, ENERGY_HELP],
  [LEGACY_FOCUS_NOTE, FOCUS_NOTE],
  ["8 + one per star (a rank up counts once) + bonus points from training items; up to 6 back from skills below 0.", SKILL_BUDGET_NOTE],
  ["Attributes can't go below 0. 4 + one per rank (Silver, Gold…) + bonus points from training items.", ATTR_BUDGET_NOTE],
  ["Rune sockets come with the item's rank: none at Bronze, one more each rank up. A rune takes one; when they're full, no more can be inscribed.", RUNE_SOCKETS_HELP],
  [": set by your star; it goes up when you break through, not with every point of the pool", USABLE_NOTE],
  // Older wordings still on some pages.
  ["20 base, +5 per star, +10 per rank", "Set by your rank (Mortal 50 … Paragon 1,000)"],
  ["6 to start, +1 per star", "6 to start, +1 on each rank up and on Pillars 2, 4, 6 and 8"],
];
/** Swap old wordings for new in a page: the tips' text, and the words of its paragraphs (keeping their styling). */
function retext(frag: Y.XmlFragment, texts: Array<[string, string]> = LEGACY_TEXTS) {
  const LEGACY_TEXTS_ = texts;
  for (const tipEl of findAll(frag, (e) => e.nodeName === "agTip")) {
    let text = String(tipEl.getAttribute("text") ?? "");
    for (const [from, to] of LEGACY_TEXTS_) if (text.includes(from)) text = text.split(from).join(to);
    if (text !== tipEl.getAttribute("text")) tipEl.setAttribute("text", text);
  }
  const walk = (node: Y.XmlFragment | Y.XmlElement) => {
    for (const c of node.toArray()) {
      if (c instanceof Y.XmlElement) { walk(c); continue; }
      if (!(c instanceof Y.XmlText)) continue;
      for (const [from, to] of LEGACY_TEXTS_) {
        for (let guard = 0; guard < 5; guard++) {
          const delta = c.toDelta() as Array<{ insert: unknown; attributes?: Record<string, unknown> }>;
          const plain = delta.map((d) => (typeof d.insert === "string" ? d.insert : "\u0000")).join("");
          const at = plain.indexOf(from);
          if (at < 0) break;
          // The styling where the old words began.
          let pos = 0, attrs: Record<string, unknown> | undefined;
          for (const d of delta) { const len = typeof d.insert === "string" ? d.insert.length : 1; if (at < pos + len) { attrs = d.attributes; break; } pos += len; }
          c.delete(at, from.length);
          c.insert(at, to, attrs ?? {});
        }
      }
    }
  };
  walk(frag);
}
async function upgrade26(store: ScopeStore) {
  const flat = (x: string | null | undefined) => (x ?? "").replace(/\s+/g, "");
  const ladderKeys = new Set(Object.keys(RANK_FORMULAS));
  const touched = new Set<string>();
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      const fields = store.fieldsByNote.get(n.id);
      if (!fields) continue;
      // Characters (and their templates): the ladder's formulas, Focus and the point budgets.
      const ri = fields.get("rank_index");
      if (ri && ri.type === "formula") {
        touched.add(n.id);
        for (const key of Array.from(ladderKeys)) {
          const f = fields.get(key);
          if (f && f.type === "formula" && flat(f.formula) !== flat(RANK_FORMULAS[key])) await store.putField({ ...f, formula: RANK_FORMULAS[key] }, cs);
        }
        const rank = fields.get("rank");
        if (rank) await store.putField({ ...(store.fieldsByNote.get(n.id)?.get("rank") ?? rank), options: { ...rank.options, tooltip: rankTooltip() } }, cs);
        for (const [key, formula] of [["focus_max", FOCUS_FORMULA], ["attr_budget", ATTR_BUDGET_FORMULA], ["skill_budget", SKILL_BUDGET_FORMULA]] as const) {
          const f = fields.get(key);
          if (f && f.type === "formula" && flat(f.formula) !== flat(formula)) await store.putField({ ...f, formula }, cs);
        }
      }
      // Items: ranks are the rank names now — everything starts Unranked.
      const tag = fields.get("rank_tag");
      if (tag && tag.type === "select") {
        touched.add(n.id);
        await store.putField({ ...tag, value: "Unranked", options: { ...tag.options, choices: [...ITEM_RANKS], choiceColors: { ...ITEM_RANK_COLORS } } }, cs);
      }
      // Weapons: Damage Die on their Damage roll (paid with Energy), for the die they roll.
      if (n.type === "item") {
        for (const a of store.actionsOf(n.id)) {
          const r = a.options?.roll;
          if (!r || r.scale || !/damage/i.test(a.name) || !(fields.get("handedness") || String(fields.get("item_type")?.value ?? "") === "Weapon")) continue;
          const die = /^\s*\d+\s*$/.test(r.die) ? Number(r.die) : 6;
          await store.putAction({ ...a, options: { ...a.options, roll: { ...r, scale: { step: String(defaultScaleStep(die)), pay: r.costs[0]?.key ?? "energy" } } } }, cs);
        }
      }
    }
    await updateWeaponBlueprints(store, cs);
  });
  // The words on their pages: Stars are Pillars, and the new figures.
  for (const id of Array.from(touched)) {
    const n = store.notes.get(id);
    if (!n) continue;
    await editPage(n, (_doc, frag) => {
      retext(frag);
      // The Rank box's icon: a pillared hall, not a star.
      for (const para of findAll(frag, (e) => e.nodeName === "paragraph" && textOf(e).includes("Rank"))) {
        for (const ic of findAll(para, (e) => e.nodeName === "agIcon" && e.getAttribute("name") === "Star")) ic.setAttribute("name", "Landmark");
      }
    });
    for (const r of store.regionsOf(id)) await editRegion(n, r.id, (frag) => retext(frag));
  }
}

// --------------------------------------------------------------------------- level 27
// A clean slate of items: every item, blueprint, recipe and rune recipe the kit made (its starter set, the example
// character's gear, what was crafted from them, scrolls) is deleted — templates stay, one for each kind, ready to use:
// a Ranged Weapon (its Attack uses up ammunition of its Ammo type), Ammunition with an Ammo type, and a Forge,
// Alchemist Pot and Runemaking Pen already set to their craft. Items the GM made themselves are kept.
async function upgrade27(store: ScopeStore) {
  const kitFolders = new Set([CA_KIT_FOLDER, CA_CRAFT_FOLDER]);
  const crafted = ["forged_by", "craft_tier", "part_key", "teaches", "blueprint_id", "part_metal"];
  await store.run(async (cs) => {
    // The new templates.
    if (!Array.from(store.notes.values()).some((n) => n.isTemplate && n.name === "CA Ranged Weapon")) await snap.createFromSnapshot(store, itemTemplate("Ranged Weapon"), {}, cs);
    await applyCACrafting(store, cs);
    // Ammunition gets its Ammo type.
    for (const n of Array.from(store.notes.values())) {
      const fields = store.fieldsByNote.get(n.id);
      if (!n.isTemplate || n.name !== "CA Ammunition" || !fields || fields.get("ammo_type")) continue;
      const order = Math.max(0, ...Array.from(fields.values()).map((f) => f.sortOrder)) + 1;
      await store.putField({ id: randomUUID(), noteId: n.id, key: "ammo_type", label: "Ammo type", type: "select", value: "Arrow", formula: null, options: { choices: [...AMMO_TYPES] }, acl: { view: "inherit", edit: "inherit" }, sortOrder: order, templateFieldId: null }, cs);
    }
    // What the kit made: in its folders, or a copy (however many times over) of something it made or of a template,
    // or made by crafting. Blueprints, recipes and rune recipes all go, and the crafting sessions with them.
    const rootOf = (n: AgNote) => { let at: AgNote | undefined = n; const seen = new Set<string>(); while (at?.copyOf && !seen.has(at.id)) { seen.add(at.id); const next = store.notes.get(at.copyOf); if (!next) return null; at = next; } return at ?? null; };
    const doomed = Array.from(store.notes.values()).filter((n) => {
      if (n.isTemplate) return false;
      if (n.type === "blueprint" || n.type === "recipe" || n.type === "rune_recipe" || n.type === "craft") return true;
      if (n.type !== "item") return false;
      if (kitFolders.has(n.folder ?? "")) return true;
      const fields = store.fieldsByNote.get(n.id);
      if (fields && crafted.some((k) => fields.get(k) !== undefined)) return true;
      if (!n.copyOf) return false;
      const root = rootOf(n);
      return !root || root.isTemplate || kitFolders.has(root.folder ?? "") || (store.fieldsByNote.get(root.id) && crafted.some((k) => store.fieldsByNote.get(root.id)!.get(k) !== undefined));
    });
    for (const n of doomed) if (store.notes.has(n.id)) await store.removeNote(n.id, cs);
    console.log(`[agnostic] CA kit: ${store.key} cleared ${doomed.length} kit-made items, blueprints and recipes`);
  });
  // The Ammunition template's page shows its type.
  for (const n of Array.from(store.notes.values()).filter((x) => x.isTemplate && x.name === "CA Ammunition")) {
    await editPage(n, (_doc, frag) => {
      if (findAll(frag, (e) => e.nodeName === "agField" && e.getAttribute("ref") === "ammo_type").length) return;
      const qty = findAll(frag, (e) => e.nodeName === "paragraph" && findAll(e, (x) => x.nodeName === "agField" && x.getAttribute("ref") === "qty").length > 0)[0];
      const parent = (qty?.parent ?? frag) as Y.XmlElement | Y.XmlFragment;
      const at = qty ? parent.toArray().indexOf(qty) + 1 : parent.length;
      insertNodes(parent, at, [hr(), h(3, icon("Target", "#fb923c", 16), " Ammunition ", tip(AMMO_HELP)), p(muted("TYPE "), val("ammo_type", { display: "badge" }))]);
    });
  }
}

// --------------------------------------------------------------------------- level 28
// Ranged weapons fire the ammunition their owner has equipped, of the weapon's category: Arrow, Bolt, Dart, Pistol
// Round or Rifle Round (Bullets become Pistol Rounds).
const OLD_RANGED_HELP = "A bow, crossbow or sling. Each **Attack** uses up one piece of its ammunition, an item of the same **Ammo** type (Arrow, Bolt…) in its owner's inventory, which goes when the last one is used. With none, it can't attack.";
const OLD_AMMO_HELP = "Ammunition for ranged weapons: a weapon whose **Ammo** is this type uses one up each Attack. Keep them in a stack (Qty); the last one used is gone from the inventory.";
async function upgrade28(store: ScopeStore) {
  const touched = new Set<string>();
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      const f = store.fieldsByNote.get(n.id)?.get("ammo_type");
      if (f && f.type === "select") {
        touched.add(n.id);
        const v = String(f.value ?? "");
        const value = AMMO_TYPES.includes(v) ? v : LEGACY_AMMO[v] ?? AMMO_TYPES[0];
        const label = f.label === "Ammo type" ? "Ammo category" : f.label;
        const tooltip = f.options.tooltip ? "Each Attack uses up one equipped ammunition of this category from its owner's inventory." : undefined;
        await store.putField({ ...f, label, value, options: { ...f.options, choices: [...AMMO_TYPES], ...(tooltip ? { tooltip } : {}) } }, cs);
      }
      for (const a of store.actionsOf(n.id)) {
        const u = a.options?.roll?.uses;
        if (u && u.match === "ammo_type" && !u.only) await store.putAction({ ...a, options: { ...a.options, roll: { ...a.options!.roll!, uses: { ...u, only: "equipped" } } } }, cs);
      }
    }
  });
  for (const id of Array.from(touched)) {
    const n = store.notes.get(id);
    if (!n) continue;
    await editPage(n, (_doc, frag) => {
      for (const tipEl of findAll(frag, (e) => e.nodeName === "agTip")) {
        const text = String(tipEl.getAttribute("text") ?? "");
        if (text === OLD_RANGED_HELP) tipEl.setAttribute("text", RANGED_HELP);
        if (text === OLD_AMMO_HELP) tipEl.setAttribute("text", AMMO_HELP);
      }
    });
  }
}

// --------------------------------------------------------------------------- level 29
// The tracker card's rank fits on one line ("Transcendent Pillar 9"): wider, with DC narrower beside it.
async function upgrade29(store: ScopeStore) {
  const st = store.settings;
  if (store.scope.kind !== "campaign" || !st) return;
  let changed = false;
  const cards = st.tracker.cards.map((c) => {
    if (c.id !== "ca-card") return c;
    const items = c.layout.items.map((it) => {
      if (it.id === "rk" && it.x === 6 && it.w === 90) { changed = true; return { ...it, w: 144 }; }
      if (it.id === "r" && it.x === 100 && it.w === 94) { changed = true; return { ...it, x: 150, w: 44 }; }
      return it;
    });
    return { ...c, layout: { ...c.layout, items } };
  });
  if (changed) await store.run((cs) => store.putSettings({ ...st, tracker: { ...st.tracker, cards } }, cs));
}

// --------------------------------------------------------------------------- level 30
// Focus rises on each rank up and on Pillars 3, 5, 7 and 9 (skill points stay on 2, 4, 6 and 8). No "Strike" roll:
// a weapon's are Attack and Damage. Ability aspects come in two templates: a normal one (a Use roll, 1d20) and
// CA Attack Aspect (Attack and Damage). Help texts put right: Focus and skill points, durability (no mending),
// stations (the first step takes the controls), Rune Making (freehand too).
const PREV_TEXTS: Array<[string, string]> = [
  ["Read off the Energy Pool: nine ranks, Mortal to Paragon, of nine Pillars each. Health and Lifespan come with the rank; Focus and skill points rise on each rank up and on Pillars 2, 4, 6 and 8. The ? beside your rank shows the whole ladder.", RANK_HELP],
  ["Spent to choose where a wound lands on an opponent, when you get to choose:\nWhere | Focus\nBody | 0\nArm or leg | 2\nHead | 4\n\n6 to start, +1 on each rank up and on Pillars 2, 4, 6 and 8. Resets on a long rest. Click the bar to spend or restore it.", FOCUS_NOTE],
  ["A crafting station: a **Forge** for Blacksmithing, an **Alchemist Pot** for Alchemy, a **Runemaking Pen** for Rune Making. Open its sheet to craft, the craft opens right below, for whoever carries it; pressing **Craft** puts you at the controls. Its Quick Craft bonus adds to Quick Craft rolls. The GM's **Station setup** picks which recipes can be made at it, so a better forge can make more. Any item can be made a station (Insert → Crafting station).", STATION_HELP],
  ["How sound the item is, 0 to 100%. It sells for that share of its value (100% = full value, 50% = half), and for nothing below 30%. Use wears it down; a smith can mend it.", DURABILITY_HELP],
  ["Three crafts, each a tool you play: **Blacksmithing** (forge weapon parts at the anvil, then assemble them), **Alchemy** (brew a recipe step by step, or experiment) and **Rune Making** (trace a rune's sigil onto an item). Everything they use and make is ordinary items in your inventory. The GM (and anyone it's shared with) can watch you craft, live.\n\n## Quick Craft · d20 + the craft's skill\nRoll | Result\nNatural 1 | Failed (no effect)\n2 to 11 | Weak\n12 to 19 | Standard\n20 to 24 | Fine\n25+ | Masterwork\n\nA natural 20 is at least Fine. A failed craft still makes the item, it just does nothing.", CRAFTING_HELP],
  ["Added to the Strike roll. A well-forged handle raises it.", "Added to the Attack roll. A well-forged handle raises it."],
];
async function upgrade30(store: ScopeStore) {
  const pages = new Set<string>();
  await store.run(async (cs) => {
    if (!Array.from(store.notes.values()).some((n) => n.isTemplate && n.name === "CA Attack Aspect")) await snap.createFromSnapshot(store, attackAspectTemplateSnapshot(), {}, cs);
    for (const n of Array.from(store.notes.values())) {
      const fields = store.fieldsByNote.get(n.id);
      // Focus on the odd Pillars, and the ladder (with its skill points) behind Rank's ?.
      const fm = fields?.get("focus_max");
      if (fm && fm.type === "formula" && (fm.formula ?? "").includes("rank_index") && fm.formula !== FOCUS_FORMULA) await store.putField({ ...fm, formula: FOCUS_FORMULA }, cs);
      const rank = fields?.get("rank");
      if (rank && fields?.get("rank_index")) { pages.add(n.id); await store.putField({ ...rank, options: { ...rank.options, tooltip: rankTooltip() } }, cs); }
      // Values' own tooltips.
      for (const f of Array.from(fields?.values() ?? [])) {
        const tt = f.options?.tooltip;
        if (!tt) continue;
        let next = tt;
        for (const [from, to] of PREV_TEXTS) if (next.includes(from)) next = next.split(from).join(to);
        if (next !== tt) { pages.add(n.id); await store.putField({ ...f, options: { ...f.options, tooltip: next } }, cs); }
      }
      if (fields?.get("durability") || fields?.get("station_for")) pages.add(n.id);
      // No Strike: Attack.
      for (const a of store.actionsOf(n.id)) if (a.name === "Strike") await store.putAction({ ...a, name: "Attack" }, cs);
      // Ability aspects' one roll is Use (the normal template: a plain 1d20).
      if (n.type === "aspect") for (const a of store.actionsOf(n.id)) {
        if (a.name !== "Roll" || !a.options?.roll) continue;
        const plain = n.isTemplate && n.name === "CA Ability Aspect";
        await store.putAction({ ...a, name: "Use", options: { ...a.options, roll: { ...a.options.roll, ...(plain ? { die: "20", add: "" } : {}) } } }, cs);
      }
      // The normal aspect template starts as Utility (attacks have their own template).
      if (n.isTemplate && n.type === "aspect" && n.name === "CA Ability Aspect") {
        const cat = fields?.get("category");
        if (cat && cat.value === "Attack") await store.putField({ ...cat, value: "Utility" }, cs);
        await store.putNote({ ...n, templateMeta: { ...(n.templateMeta ?? { version: 1 }), description: ASPECT_TEMPLATE_DESCRIPTION } }, cs);
      }
      // Templates' descriptions.
      if (n.isTemplate && n.templateMeta?.description?.includes("Strike")) await store.putNote({ ...n, templateMeta: { ...n.templateMeta, description: n.templateMeta.description.split("Strike").join("Attack") } }, cs);
    }
  });
  for (const id of Array.from(pages)) {
    const n = store.notes.get(id);
    if (!n) continue;
    await editPage(n, (_doc, frag) => retext(frag, PREV_TEXTS));
    for (const r of store.regionsOf(id)) await editRegion(n, r.id, (frag) => retext(frag, PREV_TEXTS));
  }
}

// --------------------------------------------------------------------------- level 31
// Rune sockets go. How many runes an item takes was its rank; now it is how much
// room is left on its face — two runes can't be cut across one another, and a
// rune can be no finer than the tool cutting it. Tools have a say in the work:
// Skill points lent to whoever holds them (on every craft) and, for a rune
// tool, the finest mark it can manage.
const SOCKET_TEXTS: Array<[string, string]> = [
  [RUNE_SOCKETS_HELP, RUNE_SPACE_HELP],
  [LEGACY_CRAFTING_HELP, CRAFTING_HELP],
  [LEGACY_CRAFTING_HELP_2, CRAFTING_HELP],
  ["Your Blacksmithing bonus: its own number, not tied to an attribute. A Quick Craft rolls d20 + this.", CRAFT_SKILL_HELP.blacksmithing],
  ["Rune sockets come with the item's rank: none at Bronze, one more each rank up. A rune takes one; when they're full, no more can be inscribed.", RUNE_SPACE_HELP],
  ["A carving tool or pen for Rune Making. **Carved**: the rune is cut into the item. **Drawn**: it's drawn on. The tool used sets the look.", TOOL_HELP],
];
async function upgrade31(store: ScopeStore) {
  const pages = new Set<string>();
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      const fields = store.fieldsByNote.get(n.id);
      if (!fields) continue;
      const sockets = fields.get("rune_sockets");
      if (sockets) { pages.add(n.id); await store.removeField(sockets.id, cs); }
      // Rune tools: what they lend to the hand, and how fine they cut.
      if (fields.get("mark_style")) {
        pages.add(n.id);
        const order = Math.max(0, ...Array.from(fields.values()).map((f) => f.sortOrder)) + 1;
        if (!fields.get("tool_skill")) await store.putField({ id: randomUUID(), noteId: n.id, key: "tool_skill", label: "Skill points", type: "number", value: 0, formula: null, options: { min: -5, max: 5, tooltip: TOOL_SKILL_HELP }, acl: { view: "inherit", edit: "inherit" }, sortOrder: order, templateFieldId: null }, cs);
        if (!fields.get("tool_min_rune")) await store.putField({ id: randomUUID(), noteId: n.id, key: "tool_min_rune", label: "Finest rune", type: "number", value: 4, formula: null, options: { min: 4, max: 80, tooltip: TOOL_MIN_RUNE_HELP }, acl: { view: "inherit", edit: "inherit" }, sortOrder: order + 1, templateFieldId: null }, cs);
      }
    }
  });
  for (const id of Array.from(pages)) {
    const n = store.notes.get(id);
    if (!n) continue;
    await editPage(n, (_doc, frag) => {
      retext(frag, SOCKET_TEXTS);
      // The SOCKETS line on an item's Runes section: there is no count any more.
      for (const el of findAll(frag, (e) => e.nodeName === "agField" && e.getAttribute("ref") === "rune_sockets")) {
        const parent = el.parent as Y.XmlElement | null;
        const row = parent && parent.nodeName === "paragraph" ? parent : null;
        const grand = row ? (row.parent as Y.XmlElement | Y.XmlFragment | null) : null;
        const idx = grand ? grand.toArray().indexOf(row!) : -1;
        if (grand && idx >= 0) { grand.delete(idx, 1); continue; }
        const at = parent ? parent.toArray().indexOf(el) : -1;
        if (parent && at >= 0) parent.delete(at, 1);
      }
      // A tool's page gets its two new values beside the mark style.
      const marks = findAll(frag, (e) => e.nodeName === "agField" && e.getAttribute("ref") === "mark_style")[0];
      if (marks && !findAll(frag, (e) => e.nodeName === "agField" && e.getAttribute("ref") === "tool_skill").length) {
        const row = marks.parent as Y.XmlElement | null;
        if (row && row.nodeName === "paragraph") {
          const grand = row.parent as Y.XmlElement | Y.XmlFragment | null;
          const idx = grand ? grand.toArray().indexOf(row) : -1;
          if (grand && idx >= 0) {
            grand.delete(idx, 1);
            insertNodes(grand, idx, [p(muted("MARKS "), val("mark_style", { display: "input" }), muted("    SKILL "), val("tool_skill", { display: "input" }), muted("    FINEST RUNE "), val("tool_min_rune", { display: "input" }), muted("%"))]);
          }
        }
      }
    });
    for (const r of store.regionsOf(id)) await editRegion(n, r.id, (frag) => retext(frag, SOCKET_TEXTS));
  }
}

// --------------------------------------------------------------------------- level 32
// A rune is a mark cut into a surface: it stays where it was put, spoiled or
// not, and whoever carries the item doesn't get to rub it out. Only the GM
// takes one off again.
async function upgrade32(store: ScopeStore) {
  for (const n of Array.from(store.notes.values())) {
    if (n.type !== "item") continue;
    await editPage(n, (_doc, frag) => {
      for (const el of findAll(frag, (e) => e.nodeName === "agLinks" && e.getAttribute("label") === "runes")) {
        const cfg = (el.getAttribute("config") as any) ?? {};
        if (cfg && typeof cfg === "object" && !cfg.removeGm) el.setAttribute("config", { ...cfg, removeGm: true } as any);
      }
      retext(frag, [[LEGACY_RUNE_SPACE_HELP, RUNE_SPACE_HELP]]);
    });
  }
}

// --------------------------------------------------------------------------- level 33
// Beasts: a kind of creature rather than one creature. The same sheet a
// character has, but dropping it on the map puts a copy of it out there, so a
// pack of wolves is one sheet and six tokens that die one at a time.
async function upgrade33(store: ScopeStore) {
  const has = Array.from(store.notes.values()).some((n) => n.isTemplate && n.name === "CA Beast");
  await store.run(async (cs) => {
    if (!has) await snap.createFromSnapshot(store, beastTemplateSnapshot(), {}, cs);
    // A beast on the table reads like an NPC: a card on the tracker and a health bar.
    await applyCATrackerSettings(store, cs);
  });
}

// --------------------------------------------------------------------------- level 34
// Aiming costs more, and nowhere is free: the body 2 Focus, an arm or a leg 4,
// the head 6. The note also says when the choice is yours to make — an attack
// that beats the DC by 5 or more, the same roll that wounds.
const FOCUS_TEXTS: Array<[string, string]> = [[LEGACY_FOCUS_COSTS_NOTE, FOCUS_NOTE]];
async function upgrade34(store: ScopeStore) {
  const pages = new Set<string>();
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      for (const f of Array.from(store.fieldsByNote.get(n.id)?.values() ?? [])) {
        const tt = f.options?.tooltip;
        if (!tt || !tt.includes(LEGACY_FOCUS_COSTS_NOTE)) continue;
        pages.add(n.id);
        await store.putField({ ...f, options: { ...f.options, tooltip: tt.split(LEGACY_FOCUS_COSTS_NOTE).join(FOCUS_NOTE) } }, cs);
      }
      // The Focus line on a character's page carries it as a "?" of its own.
      if (store.fieldsByNote.get(n.id)?.get("focus")) pages.add(n.id);
    }
  });
  for (const id of Array.from(pages)) {
    const n = store.notes.get(id);
    if (!n) continue;
    await editPage(n, (_doc, frag) => retext(frag, FOCUS_TEXTS));
    for (const r of store.regionsOf(id)) await editRegion(n, r.id, (frag) => retext(frag, FOCUS_TEXTS));
  }
}

// --------------------------------------------------------------------------- level 35
// A beast put on the table belongs to its token, so the browser leaves it out:
// the only beast anyone can pick up is the original, not one already halfway
// through a fight. The first ones said so in a field on the sheet; it is on
// the sheet itself now, so move them over and take the field off.
async function upgrade35(store: ScopeStore) {
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      const mark = Array.from(store.fieldsByNote.get(n.id)?.values() ?? []).find((f) => f.key === "spawned_from");
      if (!mark) continue;
      const from = String(mark.value ?? "").replace(/^"|"$/g, "");
      if (from && !n.spawnedFrom) await store.putNote({ ...n, spawnedFrom: from }, cs);
      await store.removeField(mark.id, cs);
    }
  });
}

// --------------------------------------------------------------------------- level 36
// Crafting, in writing: how to build a forge, a pot and a pen, the metals,
// ingredients, inks and tools they eat, and the blueprints, recipes and runes
// that say what to make. A note like any other — rewrite it, share it, bin it.
async function upgrade36(store: ScopeStore) {
  await store.run((cs) => ensureCraftGuide(store, cs));
}

// --------------------------------------------------------------------------- level 37
// Shapeshifting. An ability can tick it on and take a number; every character
// or beast holding one with the same number is a shape of the same creature,
// and the block on the ability (and on each of its aspects) lists them with a
// Shift button. Existing abilities get the two values and the block.
async function upgrade37(store: ScopeStore) {
  const pages: AgNote[] = [];
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      if (n.type !== "ability" && n.type !== "aspect") continue;
      if (n.type === "ability") {
        const have = store.fieldsByNote.get(n.id);
        const order = Math.max(0, ...Array.from(have?.values() ?? []).map((x) => x.sortOrder)) + 1;
        if (!have?.get(SHIFT_KEY)) await store.putField({
          id: randomUUID(), noteId: n.id, key: SHIFT_KEY, label: "Shapeshifting", type: "boolean", value: false, formula: null,
          options: { tooltip: SHIFT_HELP }, acl: { view: "inherit", edit: "inherit" }, sortOrder: order, templateFieldId: null,
        }, cs);
        if (!have?.get(SHIFT_GROUP_KEY)) await store.putField({
          id: randomUUID(), noteId: n.id, key: SHIFT_GROUP_KEY, label: "Creature", type: "number", value: 0, formula: null,
          options: { min: 0, max: 9999, tooltip: "Which creature this is. Every character or beast holding a shapeshifting ability with the same number is a shape of it. 0: not linked to anything." },
          acl: { view: "inherit", edit: "inherit" }, sortOrder: order + 1, templateFieldId: null,
        }, cs);
      }
      pages.push(n);
    }
  });
  for (const n of pages) {
    await editPage(n, (_doc, frag) => {
      if (hasType(frag, "agShift")) return;
      // Above the GM's own notes where there are any, otherwise at the end.
      const region = findAll(frag, (e) => e.nodeName === "agRegion")[0];
      const at = region ? frag.toArray().indexOf(region) : -1;
      const nodes = shiftNodes();
      if (at >= 0) insertNodes(frag, at, nodes); else appendNodes(frag, nodes);
    });
  }
}

// --------------------------------------------------------------------------- level 38
// Attributes and skills are made once and then left alone.
//
// Six attributes take one each of +3, +2, +1, 0, −1 and −2, in any order. Six
// skills take +2, one takes +4 and one takes −2. A skill's bonus is its
// attribute plus its pick, and every roll is 1d20 + that bonus — no attribute
// dice any more. Nothing rises with rank, so the point budgets, the bonus
// points and the dice all go, and a training item simply moves the value.
//
// Numbers already on a sheet are kept, only pulled back inside the new range;
// the line at the top of the Skills tab says what is still to assign.
const SHEET_TYPES = new Set(["character", "npc", "beast"]);
const DEAD_SKILL_FIELDS = ["attr_budget", "attr_used", "attr_points", "skill_budget", "skill_used", "skill_points", "skill_reclaimed", "bonus_attr_points", "bonus_skill_points"];
const clampTo = (v: unknown, lo: number, hi: number) => Math.max(lo, Math.min(hi, Math.round(Number(v) || 0)));
// The six attribute dice. A path can walk connections on the way to one
// ("@ability.holder*.will_die"), so the whole reference goes, not just the key.
const ATTR_DICE = new RegExp(`(?:@[\\w.*+]*\\.)?\\b(?:${ATTRS.map((a) => a.key).join("|")})_(?:die|dice)\\b`, "g");
const noDice = (expr: unknown) => (typeof expr === "string" && /_(?:die|dice)\b/.test(expr) ? expr.replace(ATTR_DICE, "20") : null);

async function upgrade38(store: ScopeStore) {
  /** A formula field: put it right, or make it. */
  const calc = async (n: AgNote, key: string, label: string, formula: string, cs: ChangeSet, text = false) => {
    const have = store.fieldsByNote.get(n.id);
    const f = have?.get(key);
    const options = { resultType: text ? "text" : "number" } as AgField["options"];
    if (f) { await store.putField({ ...f, type: "formula", value: null, formula, options: { ...f.options, ...options } }, cs); return; }
    const order = Math.max(0, ...Array.from(have?.values() ?? []).map((x) => x.sortOrder)) + 1;
    await store.putField({ id: randomUUID(), noteId: n.id, key, label, type: "formula", value: null, formula, options, acl: { view: "inherit", edit: "inherit" }, sortOrder: order, templateFieldId: null }, cs);
  };
  const rebuild: Array<{ note: AgNote; rolls: Map<string, string> }> = [];

  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      if (!SHEET_TYPES.has(n.type)) continue;
      const fields = store.fieldsByNote.get(n.id);
      // A C.A. sheet, not somebody's own character sheet of another make.
      if (!fields?.get("might") || !fields.get("athletics")) continue;

      for (const a of ATTRS) {
        const f = fields.get(a.key);
        if (f) await store.putField({ ...f, value: clampTo(f.value, ATTR_MIN, ATTR_MAX), options: { ...f.options, min: ATTR_MIN, max: ATTR_MAX, tooltip: ATTR_ARRAY_NOTE } }, cs);
        // The die each attribute used to roll; everything rolls a d20 now.
        for (const key of [`${a.key}_die`, `${a.key}_dice`]) { const d = fields.get(key); if (d) await store.removeField(d.id, cs); }
      }
      await calc(n, "attr_sum", "Attributes total", ATTRS.map((a) => `base(${a.key})`).join(" + "), cs);
      await calc(n, "attr_squares", "Attributes spread", ATTRS.map((a) => `base(${a.key}) * base(${a.key})`).join(" + "), cs);
      await calc(n, "attr_array", "Array", ATTR_ARRAY_FORMULA, cs, true);

      for (const k of SKILLS) {
        const f = fields.get(k.key);
        if (f) await store.putField({
          ...f, value: clampTo(f.value, SKILL_PICKS.worst.value, SKILL_PICKS.best.value),
          options: { ...f.options, min: SKILL_PICKS.worst.value, max: SKILL_PICKS.best.value, tooltip: `${k.desc}\n\n${SKILL_PICK_NOTE}` },
        }, cs);
        await calc(n, `${k.key}_bonus`, `${k.name} bonus`, `${k.parent} + ${k.key}`, cs);
      }
      const picked = (v: number) => SKILLS.map((k) => `if(base(${k.key}) == ${v}, 1, 0)`).join(" + ");
      const { plus, best, worst } = SKILL_PICKS;
      await calc(n, "skill_plus", `+${plus.value} skills`, picked(plus.value), cs);
      await calc(n, "skill_best", `+${best.value} skill`, picked(best.value), cs);
      await calc(n, "skill_worst", `${signed(worst.value)} skill`, picked(worst.value), cs);
      await calc(n, "skill_picks", "Skill picks", SKILL_PICKS_FORMULA, cs, true);

      for (const key of DEAD_SKILL_FIELDS) { const f = fields.get(key); if (f) await store.removeField(f.id, cs); }

      // The rolls: 1d20 + the skill's bonus, whatever die they used to take.
      const rolls = new Map<string, string>();
      for (const act of store.actionsOf(n.id)) {
        // Named after the skill, or — if the GM renamed the button — a lone
        // roll that adds that skill and nothing else.
        const lone = act.steps.length === 1 && act.steps[0].type === "roll" ? String(act.steps[0].expr ?? "") : "";
        const k = SKILLS.find((k) => k.name === act.name)
          ?? (lone ? SKILLS.find((k) => new RegExp(`\\b${k.key}\\b`).test(lone) && !rolls.has(k.key)) : undefined);
        if (!k) continue;
        rolls.set(k.key, act.id);
        const steps = act.steps.map((st) => (st.type === "roll" ? { ...st, expr: `roll(1, 20) + ${k.key}_bonus` } : st));
        await store.putAction({ ...act, steps }, cs);
      }
      rebuild.push({ note: n, rolls });
    }

    // Everything else that rolled an attribute's die — an ability's Use, a
    // weapon's Attack — rolls a d20 and adds the skill's bonus instead.
    for (const n of Array.from(store.notes.values())) {
      for (const act of store.actionsOf(n.id)) {
        let hit = false;
        const steps = act.steps.map((st) => {
          const next = noDice((st as any).expr);
          if (next === null) return st;
          hit = true;
          return { ...st, expr: next };
        });
        const roll = act.options?.roll;
        const die = roll ? noDice(roll.die) : null;
        const add = roll && SKILLS.some((k) => k.key === roll.add) ? `${roll.add}_bonus` : null;
        if (!hit && die === null && add === null) continue;
        await store.putAction({
          ...act, steps,
          ...(roll && (die !== null || add !== null)
            ? { options: { ...act.options!, roll: { ...roll, ...(die !== null ? { die } : {}), ...(add !== null ? { add } : {}) } } }
            : {}),
        }, cs);
      }
    }

    // Training items hand out points into a budget that no longer exists.
    for (const n of Array.from(store.notes.values())) {
      const fields = store.fieldsByNote.get(n.id);
      if (!fields?.get("raise_key")) continue;
      for (const key of ["grants_attr_points", "grants_skill_points"]) { const f = fields.get(key); if (f) await store.removeField(f.id, cs); }
      const by = fields.get("raise_by");
      if (by) await store.putField({ ...by, options: { ...by.options, min: -10, max: 10 } }, cs);
      for (const act of store.actionsOf(n.id)) {
        const steps = act.steps.filter((st) => !(st.type === "modify" && /bonus_(attr|skill)_points/.test(String((st as any).target ?? ""))));
        if (steps.length !== act.steps.length) await store.putAction({ ...act, steps }, cs);
      }
    }
  });

  // The Skills tab, rebuilt around the array and the picks.
  for (const { note, rolls } of rebuild) {
    await editPage(note, (doc, frag) => {
      const tab = findAll(frag, (e) => e.nodeName === "agTab" && e.getAttribute("title") === "Skills")[0];
      // Only where it is still the kit's own tab: a GM who has rebuilt it keeps theirs.
      const kits = tab && (hasType(tab, "agCanvas") || /Athletics/.test(textOf(tab)));
      if (!tab || !kits) return;
      tab.delete(0, tab.length);
      appendNodes(tab, skillsTabContent((key) => rolls.get(key)));
      const root = doc.getMap<Y.Map<any>>("canvases");
      let m = root.get("cv_attributes");
      if (!(m instanceof Y.Map)) { m = new Y.Map<any>(); root.set("cv_attributes", m); }
      const items = attrCanvasItems();
      const ids = new Set(items.map((c) => String(c.id)));
      for (const k of Array.from(m.keys())) if (!ids.has(k)) m.delete(k);
      for (const c of items) m.set(String(c.id), c);
    });
  }
}

// --------------------------------------------------------------------------- level 39
// The Skills tab, laid out the way you read it.
//
// A row is now the skill's name, what it's for, its bonus and a Roll button —
// the pick has moved inside the bonus, which opens on a double-click and shows
// the attribute and the pick that make it up. The two lines above said
// "+2 0/6   +4 1/1   -2 0/1"; they now say what's actually left. The attribute
// boxes are half the height they were, and the table itself is built from the
// sheet's own values, so a skill can be added or dropped without rewriting the
// page.
//
// Crafting stops being a box of its own: Blacksmithing, Alchemy and Rune Making
// are skills like any other (on Might, Intelligence and Finesse), joined by Orb
// Hunting on Anemos. Nobody starts with them — a sheet keeps one only if it was
// already worth something — and the number keeps its name and its 1–4 range, so
// the forge, the cauldron and the rune pen read it exactly as before.
const SKILL_LABEL = (name: string) => `${name} pick`;

async function upgrade39(store: ScopeStore) {
  const pages: AgNote[] = [];
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      const fields = store.fieldsByNote.get(n.id);
      const array = fields?.get("attr_array"), picks = fields?.get("skill_picks");
      if (!array || !picks || !fields) continue;
      await store.putField({ ...array, formula: ATTR_ARRAY_FORMULA }, cs);
      await store.putField({ ...picks, formula: SKILL_PICKS_FORMULA }, cs);

      // Every skill says what it is, so the block can list it.
      for (const k of SKILLS) {
        const pick = fields.get(k.key);
        if (pick) await store.putField({ ...pick, label: SKILL_LABEL(k.name), options: { ...pick.options, ...skillOptions(k) } }, cs);
        const bonus = fields.get(`${k.key}_bonus`);
        if (bonus) await store.putField({ ...bonus, label: k.name, options: { ...bonus.options, ...bonusOptions(k) } }, cs);
      }

      // Crafting: a skill if it was ever set, gone if it was left at 0.
      for (const k of EXTRA_SKILLS) {
        const pick = fields.get(k.key);
        if (!pick) continue;
        if (Math.round(Number(pick.value) || 0) < EXTRA_SKILL_MIN) {
          for (const key of [k.key, `${k.key}_bonus`]) { const f = fields.get(key); if (f) await store.removeField(f.id, cs); }
          for (const a of store.actionsOf(n.id)) if (a.name === k.name) await store.removeAction(a.id, cs);
          continue;
        }
        await store.putField({
          ...pick, label: SKILL_LABEL(k.name),
          options: { ...pick.options, ...skillOptions(k), min: EXTRA_SKILL_MIN, max: EXTRA_SKILL_MAX, tooltip: CRAFT_SKILL_HELP[k.key as keyof typeof CRAFT_SKILL_HELP] ?? k.desc },
        }, cs);
        const bonusKey = `${k.key}_bonus`, had = fields.get(bonusKey);
        const bonus = { label: k.name, type: "formula" as const, value: null, formula: `${k.parent} + ${k.key}`, options: { ...(had?.options ?? {}), ...bonusOptions(k) } };
        if (had) await store.putField({ ...had, ...bonus }, cs);
        else await store.putField({ ...bonus, id: randomUUID(), noteId: n.id, key: bonusKey, acl: { view: "inherit", edit: "inherit" }, sortOrder: pick.sortOrder + 1, templateFieldId: null }, cs);
        if (!store.actionsOf(n.id).some((a) => a.name === k.name)) {
          await store.putAction({
            id: randomUUID(), noteId: n.id, name: k.name, color: "#78350f", acl: { view: "inherit", edit: "owners" },
            steps: [{ type: "roll", name: "r", expr: `roll(1, 20) + ${bonusKey}`, label: k.name }],
          }, cs);
        }
      }
      pages.push(n);
    }
  });

  // The Skills tab: the two lines, the smaller attribute boxes, and the table
  // that is now a block. A GM who rebuilt their own tab keeps it.
  for (const note of pages) {
    await editPage(note, (doc, frag) => {
      const tab = findAll(frag, (e) => e.nodeName === "agTab" && e.getAttribute("title") === "Skills")[0];
      if (!tab || !(hasType(tab, "agCanvas") || /Athletics/.test(textOf(tab)))) return;
      tab.delete(0, tab.length);
      appendNodes(tab, skillsTabContent());
      const root = doc.getMap<Y.Map<any>>("canvases");
      let m = root.get("cv_attributes");
      if (!(m instanceof Y.Map)) { m = new Y.Map<any>(); root.set("cv_attributes", m); }
      const items = attrCanvasItems();
      const ids = new Set(items.map((c) => String(c.id)));
      for (const k of Array.from(m.keys())) if (!ids.has(k)) m.delete(k);
      for (const c of items) m.set(String(c.id), c);
    });
  }
}

// --------------------------------------------------------------------------- level 40
/**
 * Put the Skills block back when something has eaten it.
 *
 * A sheet's page is a shared document, and the editor builds it against the
 * blocks the browser knows. A browser still running an older build doesn't know
 * `agSkills`, fails to build it — and, being a collaborative document, deletes
 * it for everyone. So anyone who had a C.A. sheet open while the kit updated
 * lost the whole skills table, not just their own view of it.
 *
 * Nothing can stop an old tab doing that, so instead this checks on every run
 * and puts the block back under the Skills heading wherever it has gone
 * missing. Once per scope per run of the server: a page read apiece, and only
 * for C.A. character, NPC and beast sheets.
 */
const healed = new Set<string>();
async function healSkillsBlock(store: ScopeStore, force = false) {
  if (!force && healed.has(store.key)) return;
  healed.add(store.key);
  for (const n of Array.from(store.notes.values())) {
    if (!SHEET_TYPES.has(n.type)) continue;
    const fields = store.fieldsByNote.get(n.id);
    if (!fields?.get("might") || !fields.get("athletics")) continue;
    await editPage(n, (_doc, frag) => {
      const tab = findAll(frag, (e) => e.nodeName === "agTab" && e.getAttribute("title") === "Skills")[0];
      if (!tab || hasType(tab, "agSkills")) return;
      // Only where it's the kit's own tab and the table really is gone — a GM
      // who built their own skills table keeps it.
      if (hasType(tab, "table") || !/Skills/.test(textOf(tab))) return;
      appendNodes(tab, [skillsBlock()]);
      console.log(`[agnostic] CA kit: put the Skills block back on ${n.name}`);
    });
  }
}

// --------------------------------------------------------------------------- level 41
// Every attribute gets a saving throw — the attribute + 12 — and a character's
// DC becomes one of them instead of a number typed in by hand. Might's, unless
// a trait hands it to another: a trait now carries a "DC saving throw" choice,
// and the character reads the highest any of their traits asks for. Armor and
// the rest still add on top, so nothing about equipping changes.
//
// The attribute tooltips go. They repeated the rule that is written on the page
// right above them, and covered the numbers while you read it.
async function upgrade41(store: ScopeStore) {
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      const fields = store.fieldsByNote.get(n.id);
      if (!fields) continue;

      // Traits: the choice that can move its holder's DC, and the effect that
      // carries it over. An ordinary effect, so a trait left alone does nothing.
      if (n.type === "trait") {
        if (!fields.get("dc_save")) {
          await makeField(store, n, fields, "dc_save", DC_SAVE_LABEL, "select", cs, {
            value: DC_SAVE_NONE, options: { choices: DC_SAVE_CHOICES, tooltip: DC_SAVE_HELP },
          });
        }
        await putCalc(store, n, fields, "dc_save_n", `${DC_SAVE_LABEL} (number)`, DC_SAVE_PICK, cs);
        if (!store.modifiersOf(n.id).some((m) => m.targetKey === "dc_save_n")) {
          await store.putModifier({
            id: randomUUID(), noteId: n.id, via: "holder", targetKey: "dc_save_n",
            op: "add", amount: "dc_save_n", condition: "dc_save_n > 0", label: DC_SAVE_EFFECT_LABEL,
          }, cs);
        }
        continue;
      }

      if (!SHEET_TYPES.has(n.type) || !fields.get("might") || !fields.get("athletics")) continue;
      for (const a of ATTRS) {
        const f = fields.get(a.key);
        if (f?.options.tooltip) await store.putField({ ...f, options: { ...f.options, tooltip: undefined } }, cs);
        await putCalc(store, n, fields, saveKey(a.key), `${a.name} Saving Throw`, `${a.key} + 12`, cs);
      }
      if (!fields.get("dc_save_n")) {
        await makeField(store, n, fields, "dc_save_n", DC_SAVE_LABEL, "number", cs, {
          value: 0, options: { min: 0, max: ATTRS.length, tooltip: DC_SAVE_N_HELP },
        });
      }
      // The DC a GM typed in is gone, but armor and effects still add to this.
      await putCalc(store, n, fields, "dc", "DC", DC_FORMULA, cs);
      // The help sits on the DC heading, so the number itself carries none.
      const dc = store.fieldsByNote.get(n.id)?.get("dc");
      if (dc?.options.tooltip) await store.putField({ ...dc, options: { ...dc.options, tooltip: undefined } }, cs);
    }
  });

  // The trait page gets the line that says what it defends on.
  for (const n of Array.from(store.notes.values())) {
    if (n.type !== "trait") continue;
    await editPage(n, (_doc, frag) => {
      if (findAll(frag, (e) => e.nodeName === "agField" && e.getAttribute("ref") === "dc_save").length) return;
      const top = frag.toArray();
      let at = top.findIndex((c) => c instanceof Y.XmlElement && (c.nodeName === "agRolls" || c.nodeName === "agEffects"));
      // Step back over the heading that block sits under, so the line doesn't
      // land inside the Rolls section.
      while (at > 0 && top[at - 1] instanceof Y.XmlElement && (top[at - 1] as Y.XmlElement).nodeName === "heading") at--;
      const line = [p(muted("Defends on "), val("dc_save", { display: "input" })), hr()];
      if (at < 0) appendNodes(frag, line); else insertNodes(frag, at, line);
    });
  }

  // And the attribute boxes, which now carry the saving throw beside the number.
  for (const n of Array.from(store.notes.values())) {
    if (!SHEET_TYPES.has(n.type)) continue;
    const fields = store.fieldsByNote.get(n.id);
    if (!fields?.get("might") || !fields.get("athletics")) continue;
    await editPage(n, (doc, frag) => {
      const tab = findAll(frag, (e) => e.nodeName === "agTab" && e.getAttribute("title") === "Skills")[0];
      if (!tab) return;
      for (const cv of findAll(tab, (e) => e.nodeName === "agCanvas" && e.getAttribute("canvasId") === "cv_attributes")) {
        cv.setAttribute("width", String(ATTR_CANVAS_W) as any);
        cv.setAttribute("height", String(ATTR_CANVAS_H) as any);
      }
      const root = doc.getMap<Y.Map<any>>("canvases");
      let m = root.get("cv_attributes");
      if (!(m instanceof Y.Map)) { m = new Y.Map<any>(); root.set("cv_attributes", m); }
      const items = attrCanvasItems();
      const ids = new Set(items.map((c) => String(c.id)));
      for (const k of Array.from(m.keys())) if (!ids.has(k)) m.delete(k);
      for (const c of items) m.set(String(c.id), c);
    });
  }
}

/** A formula value: put it right, or make it. */
async function putCalc(store: ScopeStore, n: AgNote, fields: Map<string, AgField>, key: string, label: string, formula: string, cs: ChangeSet) {
  const f = store.fieldsByNote.get(n.id)?.get(key);
  if (f) { await store.putField({ ...f, type: "formula", value: null, formula }, cs); return; }
  await makeField(store, n, fields, key, label, "formula", cs, { formula });
}
async function makeField(
  store: ScopeStore, n: AgNote, fields: Map<string, AgField>, key: string, label: string,
  type: AgField["type"], cs: ChangeSet, extra: { value?: unknown; formula?: string; options?: AgField["options"] } = {},
) {
  const order = Math.max(0, ...Array.from(fields.values()).map((x) => x.sortOrder)) + 1;
  await store.putField({
    id: randomUUID(), noteId: n.id, key, label, type,
    value: (extra.value ?? null) as AgField["value"], formula: extra.formula ?? null,
    options: extra.options ?? {}, acl: { view: "inherit", edit: "inherit" }, sortOrder: order, templateFieldId: null,
  }, cs);
}

// --------------------------------------------------------------------------- level 42
// Saving throws stop being worked out and are given out, like the attributes:
// one each of 8, 8, 10, 12, 14 and 16. They are ordinary numbers now, so items,
// armor, traits and wounds move them the way they move anything else — and the
// DC, being one of them, moves with it.
//
// A sheet that was already played gets the array laid over its attributes,
// strongest to weakest, so nobody opens a character with a DC of nothing. It's
// a valid array and a sensible one; rearranging it is a drag of the numbers.
async function upgrade42(store: ScopeStore) {
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      if (!SHEET_TYPES.has(n.type)) continue;
      const fields = store.fieldsByNote.get(n.id);
      if (!fields?.get("might") || !fields.get("athletics")) continue;

      // Strongest attribute takes the best save, and so on down.
      const ranked = ATTRS.map((a) => ({ key: a.key, v: Math.round(Number(fields.get(a.key)?.value) || 0) }))
        .map((x, i) => ({ ...x, i }))
        .sort((p, q) => q.v - p.v || p.i - q.i);
      const best = [...SAVE_ARRAY].sort((p, q) => q - p);
      const blank = ranked.every((x) => x.v === 0);
      const given = new Map(ranked.map((x, i) => [x.key, blank ? 0 : best[i]]));

      for (const a of ATTRS) {
        const key = saveKey(a.key), had = fields.get(key);
        const value = given.get(a.key) ?? 0;
        // The rule is on the heading above the boxes, not on six numbers.
        if (had) await store.putField({ ...had, type: "number", formula: null, value, options: { ...had.options, tooltip: undefined, min: undefined, max: undefined } }, cs);
        else await makeField(store, n, fields, key, `${a.name} Saving Throw`, "number", cs, { value });
        // A floor or ceiling is applied after items and wounds have had their
        // say, so one here would quietly eat what they add. Same for the
        // attribute and every skill pick below.
        const attr = fields.get(a.key);
        if (attr && (attr.options.min !== undefined || attr.options.max !== undefined)) {
          await store.putField({ ...attr, options: { ...attr.options, min: undefined, max: undefined } }, cs);
        }
      }
      for (const k of SKILLS) {
        const pick = fields.get(k.key);
        if (pick && (pick.options.min !== undefined || pick.options.max !== undefined)) {
          await store.putField({ ...pick, options: { ...pick.options, min: undefined, max: undefined } }, cs);
        }
      }
      for (const k of EXTRA_SKILLS) {
        const pick = fields.get(k.key);
        if (pick && (pick.options.min !== undefined || pick.options.max !== undefined)) {
          await store.putField({ ...pick, options: { ...pick.options, min: undefined, max: undefined } }, cs);
        }
      }
      await putCalc(store, n, fields, "save_array", "Saves array", SAVE_ARRAY_FORMULA, cs);
      const arr = store.fieldsByNote.get(n.id)?.get("save_array");
      if (arr) await store.putField({ ...arr, options: { ...arr.options, resultType: "text" } }, cs);
      // The DC still reads whichever saving throw a trait points it at.
      await putCalc(store, n, fields, "dc", "DC", DC_FORMULA, cs);
    }
  });

  // The three lines above the attributes: what's left of each array, and the picks.
  for (const n of Array.from(store.notes.values())) {
    if (!SHEET_TYPES.has(n.type)) continue;
    const fields = store.fieldsByNote.get(n.id);
    if (!fields?.get("might") || !fields.get("athletics")) continue;
    await editPage(n, (_doc, frag) => {
      const tab = findAll(frag, (e) => e.nodeName === "agTab" && e.getAttribute("title") === "Skills")[0];
      if (!tab) return;
      const old = findAll(tab, (e) => e.nodeName === "agColumns" && /Attributes/.test(textOf(e)) && /Skill picks/.test(textOf(e)))[0];
      if (!old) return;
      const at = tab.toArray().indexOf(old);
      if (at < 0) return;
      tab.delete(at, 1);
      insertNodes(tab, at, [budgetNodes()]);
    });
  }
}

// --------------------------------------------------------------------------- level 43
// The three columns of rules above the attributes were in the way every time
// anyone opened the tab, and they only matter once. They move into a
// "Character Creation" tooltip in the corner, and what's left to give out
// becomes one line that clears itself the moment a character is finished.
async function upgrade43(store: ScopeStore) {
  const pages: AgNote[] = [];
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      if (!SHEET_TYPES.has(n.type)) continue;
      const fields = store.fieldsByNote.get(n.id);
      if (!fields?.get("might") || !fields.get("athletics")) continue;
      await putCalc(store, n, fields, "creation", "Still to give out", CREATION_FORMULA, cs);
      const f = store.fieldsByNote.get(n.id)?.get("creation");
      if (f) await store.putField({ ...f, options: { ...f.options, resultType: "text" } }, cs);
      pages.push(n);
    }
  });
  for (const note of pages) {
    await editPage(note, (_doc, frag) => {
      const tab = findAll(frag, (e) => e.nodeName === "agTab" && e.getAttribute("title") === "Skills")[0];
      if (!tab) return;
      // The old block, in either shape it has had: two columns or three.
      const old = findAll(tab, (e) => e.nodeName === "agColumns" && /Attributes/.test(textOf(e)) && /Skill picks/.test(textOf(e)))[0];
      if (!old) return;
      const at = tab.toArray().indexOf(old);
      if (at < 0) return;
      tab.delete(at, 1);
      insertNodes(tab, at, [budgetNodes()]);
    });
  }
}

// --------------------------------------------------------------------------- level 44
// The line above the attributes says only what is wrong — a missing number, a
// pick too many — and empties itself once a character is finished. It used to
// go quiet only on the parts that were short; now it also speaks up when
// something has been given out twice.
async function upgrade44(store: ScopeStore) {
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      if (!SHEET_TYPES.has(n.type)) continue;
      const fields = store.fieldsByNote.get(n.id);
      if (!fields?.get("might") || !fields.get("athletics")) continue;
      await putCalc(store, n, fields, "creation", "Still to give out", CREATION_FORMULA, cs);
      const f = store.fieldsByNote.get(n.id)?.get("creation");
      if (f) await store.putField({ ...f, options: { ...f.options, resultType: "text" } }, cs);
    }
  });
  for (const n of Array.from(store.notes.values())) {
    if (!SHEET_TYPES.has(n.type)) continue;
    const fields = store.fieldsByNote.get(n.id);
    if (!fields?.get("might") || !fields.get("athletics")) continue;
    await editPage(n, (_doc, frag) => {
      const tab = findAll(frag, (e) => e.nodeName === "agTab" && e.getAttribute("title") === "Skills")[0];
      if (!tab) return;
      const old = findAll(tab, (e) => e.nodeName === "agColumns" && /Character Creation|Skill picks/.test(textOf(e)))[0];
      if (!old) return;
      const at = tab.toArray().indexOf(old);
      if (at < 0) return;
      tab.delete(at, 1);
      insertNodes(tab, at, [budgetNodes()]);
    });
  }
}

// --------------------------------------------------------------------------- level 45
// One line a section, each where the thing it is about is: the two arrays above
// the attribute boxes, the picks above the skills table. The arrays line gets
// most of its row, so a whole array fits before the next wraps under it, and a
// number wanted twice reads "8, 8" rather than "8 x2".
async function upgrade45(store: ScopeStore) {
  const pages: AgNote[] = [];
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      if (!SHEET_TYPES.has(n.type)) continue;
      const fields = store.fieldsByNote.get(n.id);
      if (!fields?.get("might") || !fields.get("athletics")) continue;
      for (const [key, label, formula] of [
        ["save_array", "Saves array", SAVE_ARRAY_FORMULA],
        ["creation", "Still to give out", CREATION_FORMULA],
        ["creation_skills", "Still to pick", CREATION_SKILLS_FORMULA],
      ] as const) {
        await putCalc(store, n, fields, key, label, formula, cs);
        const f = store.fieldsByNote.get(n.id)?.get(key);
        if (f) await store.putField({ ...f, options: { ...f.options, resultType: "text" } }, cs);
      }
      pages.push(n);
    }
  });
  for (const note of pages) {
    await editPage(note, (_doc, frag) => {
      const tab = findAll(frag, (e) => e.nodeName === "agTab" && e.getAttribute("title") === "Skills")[0];
      if (!tab) return;
      const old = findAll(tab, (e) => e.nodeName === "agColumns" && /Character Creation/.test(textOf(e)))[0];
      const at = old ? tab.toArray().indexOf(old) : -1;
      if (at >= 0) { tab.delete(at, 1); insertNodes(tab, at, [budgetNodes()]); }
      // The picks line goes under the Skills heading, above the table.
      if (findAll(tab, (e) => e.nodeName === "agField" && e.getAttribute("ref") === "creation_skills").length) return;
      const top = tab.toArray();
      const block = top.findIndex((c) => c instanceof Y.XmlElement && c.nodeName === "agSkills");
      if (block < 0) return;
      insertNodes(tab, block, [skillPicksNode()]);
    });
  }
}

// --------------------------------------------------------------------------- level 46
// The saves array changes from 8, 8, 10, 12, 14, 16 to 8, 10, 11, 13, 14, 16:
// no number twice, and the second-weakest save lifted off the floor.
//
// A sheet that had the old array in full keeps the order it was given out in —
// the strongest save stays the strongest — and only the numbers move onto the
// new ladder. Anything else (a blank sheet, a half-filled one, numbers somebody
// set by hand) is left exactly as it is, and the line above the boxes says what
// the new array is still short of.
const OLD_SAVE_ARRAY = [8, 8, 10, 12, 14, 16];

async function upgrade46(store: ScopeStore) {
  const down = (a: number, b: number) => b - a;
  const was = [...OLD_SAVE_ARRAY].sort(down), now = [...SAVE_ARRAY].sort(down);
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      if (!SHEET_TYPES.has(n.type)) continue;
      const fields = store.fieldsByNote.get(n.id);
      if (!fields?.get("might") || !fields.get("athletics")) continue;

      // The lines that check the array name its numbers, so they are rewritten.
      for (const [key, label, formula] of [
        ["save_array", "Saves array", SAVE_ARRAY_FORMULA],
        ["creation", "Still to give out", CREATION_FORMULA],
      ] as const) {
        await putCalc(store, n, fields, key, label, formula, cs);
        const f = store.fieldsByNote.get(n.id)?.get(key);
        if (f) await store.putField({ ...f, options: { ...f.options, resultType: "text" } }, cs);
      }

      const held = ATTRS.map((a, i) => ({ key: a.key, v: Math.round(Number(fields.get(saveKey(a.key))?.value) || 0), i }));
      const sorted = [...held].sort((p, q) => q.v - p.v || p.i - q.i);
      // Only where the old array is all there, each number exactly once.
      if (sorted.map((x) => x.v).join() !== was.join()) continue;
      const given = new Map(sorted.map((x, k) => [x.key, now[k]]));
      for (const a of ATTRS) {
        const f = fields.get(saveKey(a.key));
        if (f) await store.putField({ ...f, value: given.get(a.key) ?? f.value }, cs);
      }
    }
  });
}

// --------------------------------------------------------------------------- level 47
// The attribute and its saving throw are two readings of the same thing, and
// the boxes had them looking like two different kinds of thing: one gold and
// large in the middle, the other grey and small off to the side. They are a
// matched pair now — same size, same colour, same place in every box, each
// under its own small heading.
async function upgrade47(store: ScopeStore) {
  for (const n of Array.from(store.notes.values())) {
    if (!SHEET_TYPES.has(n.type)) continue;
    const fields = store.fieldsByNote.get(n.id);
    if (!fields?.get("might") || !fields.get("athletics")) continue;
    await editPage(n, (doc, frag) => {
      const tab = findAll(frag, (e) => e.nodeName === "agTab" && e.getAttribute("title") === "Skills")[0];
      if (!tab) return;
      for (const cv of findAll(tab, (e) => e.nodeName === "agCanvas" && e.getAttribute("canvasId") === "cv_attributes")) {
        cv.setAttribute("width", String(ATTR_CANVAS_W) as any);
        cv.setAttribute("height", String(ATTR_CANVAS_H) as any);
      }
      relayAttrCanvas(doc);
    });
  }
}

/** Put the attribute boxes back the way the kit draws them, stale pieces and all. */
function relayAttrCanvas(doc: Y.Doc) {
  const root = doc.getMap<Y.Map<any>>("canvases");
  let m = root.get("cv_attributes");
  if (!(m instanceof Y.Map)) { m = new Y.Map<any>(); root.set("cv_attributes", m); }
  const items = attrCanvasItems();
  const ids = new Set(items.map((c) => String(c.id)));
  for (const k of Array.from(m.keys())) if (!ids.has(k)) m.delete(k);
  for (const c of items) m.set(String(c.id), c);
}

// --------------------------------------------------------------------------- level 48
// Healing a wound used to delete it. Now it keeps it and stops everything it
// was doing, so the GM can write the sheet up as what it left behind — the
// scar, the limp — and taking it off the character altogether is the remove
// button on their wounds, as it always was.
//
// The effects a GM has already written are hung on `!healed` rather than
// retyped, so an old wound heals exactly like a new one.
// An item whose Effects block has gone gets it back.
//
// Once, not every run: a GM who takes the block off on purpose should keep it
// off. This is here because one went missing and undo would not bring it
// back — an item with no Effects block has no way to change anything about
// whoever carries it, which is most of what an item is for.
// Species get a tab, a blank template and a place on the character sheet.
//
// A race was a word typed into a box, so nothing followed from it. Now it is
// a sheet: the GM writes what the species is and which traits it grants, a
// character picks one, and those traits arrive on it as its own copies and
// stay in step from then on (see server/agnostic/species.ts).
//
// The old Race box is left exactly where it is and says what it always said.
// Guessing which of a table's characters meant which species, and making the
// species sheets to match, is the sort of helpfulness that turns into an
// afternoon of tidying up — so existing characters keep their word and pick
// a species when their GM is ready.
/** The kit's own placeholder sentences. Only these come off — never a GM's words. */
const PLACEHOLDER_SENTENCES = [
  "Describe the item here, what it looks like, where it came from.",
  "Describe the species here, where they come from, what they look like, how they are thought of.",
  "Describe the trait here.",
  "Describe this kind of weapon here, what it looks like, how it is used, who carries one.",
  "What happened: describe the wound here. Once it's healed, what it left behind.",
  "A favour this character is holding. The GM puts it in one of their three slots at the Table; whoever plays them spends it.",
];

// Skills become sheets, and a description belongs in Summary.
//
// Two things, both about saying something once.
//
// A skill was three values written onto every character and a list in the
// code: nothing to open, nothing to change, and no way to add one the code
// had not been told about. Each is a sheet now, filed under Skills, with
// what it is for, which attribute it hangs off, and whether a new character
// starts with it. Change it there and every character that has it follows.
//
// And every template's "Describe the X here" sentence comes off, because the
// Summary line at the top of the sheet is where a description goes. Only the
// kit's own wording is removed — a sentence a GM wrote stays exactly where
// they put it — and any sheet that had no Summary gets one, so nothing is
// left with nowhere to write.
async function upgrade65(store: ScopeStore) {
  // --- skills as sheets
  await store.run(async (cs) => {
    let template = Array.from(store.notes.values()).find((n) => n.isTemplate && n.type === "skill");
    if (!template) {
      template = await snap.createFromSnapshot(store, skillTemplateSnapshot(), { folder: SKILL_TEMPLATES_FOLDER }, cs);
      console.log("[agnostic] CA kit: added the blank Skill template");
    } else if (normalizeFolder(template.folder ?? "") !== SKILL_TEMPLATES_FOLDER) {
      await store.putNote({ ...template, folder: SKILL_TEMPLATES_FOLDER }, cs);
    }

    // One sheet per skill the kit knows. The twenty every character starts
    // with are on by default; the four crafting ones are not, which is how
    // they already behaved — the switch is on each sheet now, so changing
    // that is a click rather than a release.
    const known: Array<[{ key: string; name: string; parent: string; desc: string }, boolean]> = [
      ...SKILLS.map((k) => [k, true] as [typeof k, boolean]),
      ...EXTRA_SKILLS.map((k) => [{ key: k.key, name: k.name, parent: k.parent, desc: k.desc }, false] as [any, boolean]),
    ];
    const have = new Map(
      Array.from(store.notes.values())
        .filter((n) => n.type === "skill" && !n.isTemplate)
        .map((n) => [String(store.fieldsByNote.get(n.id)?.get("skill_key")?.value ?? "").trim(), n]),
    );
    for (const [k, onByDefault] of known) {
      if (have.has(k.key)) continue;
      const s = await snap.takeSnapshot(store, template.id);
      const made = await snap.createFromSnapshot(store, s, { name: k.name, folder: SKILL_SHEETS_FOLDER, ownerIds: [] }, cs, { fromTemplateId: template.id });
      for (const [key, value] of Object.entries(skillSheetValues(k, onByDefault))) {
        const f = store.fieldsByNote.get(made.id)?.get(key);
        if (f) await store.putField({ ...f, value }, cs);
      }
    }
    console.log(`[agnostic] CA kit: ${known.length - have.size} skill sheet(s) made`);
  });

  // --- the description sentence comes off, and a Summary goes on
  const needSummary: AgNote[] = [];
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      if (!SUMMARY_TYPES.includes(n.type)) continue;
      const fields = store.fieldsByNote.get(n.id);
      if (!fields) continue;
      // A Table Token says what it does in its own box, so it needs no second one.
      if (n.type === "table_token") continue;
      if (!fields.get("summary")) {
        await makeField(store, n, fields, "summary", "Summary", "text", cs, { value: "", options: { tooltip: SHEET_SUMMARY_HELP } });
        needSummary.push(n);
      }
    }
  });

  for (const n of Array.from(store.notes.values())) {
    if (!SUMMARY_TYPES.includes(n.type)) continue;
    const wantsBlock = n.type !== "table_token" && store.fieldsByNote.get(n.id)?.get("summary");
    await editPage(n, (_doc, frag) => {
      // The kit's sentence, wherever it sits on the page.
      for (const el of findAll(frag, (e) => e.nodeName === "paragraph")) {
        const text = el.toString().replace(/<[^>]*>/g, "").trim();
        if (!PLACEHOLDER_SENTENCES.some((x) => text === x)) continue;
        const at = frag.toArray().indexOf(el);
        if (at >= 0) frag.delete(at, 1);
      }
      // And a Summary at the top for anything that had none.
      if (wantsBlock && !findAll(frag, (e) => isSummaryBlock(e.nodeName, e.getAttribute("ref"))).length) {
        insertNodes(frag, 0, [block("summary", { display: "value", showLabel: false, look: { bold: true } })]);
      }
    });
  }
}

// Every skill on a sheet gets its roll button back.
//
// A skill in the Skills table is three things: the number you set, the bonus
// it works out to with its attribute, and the button that rolls it. The
// table finds that button by name, so a skill whose action went missing —
// or never existed — shows a bonus and no Roll, with nothing to say why.
// That is what happened to the four crafting skills: they were plain
// numbers for the minigames long before they were skills, and the level
// that turned them into skills only reached the ones a character had
// already put points into.
//
// Written for any skill rather than those four, because "a skill with no
// way to roll it" is the thing worth fixing and the crafting ones are only
// how it was noticed. Idempotent: a skill that has its button keeps it.
async function upgrade64(store: ScopeStore) {
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      if (n.type !== "character" && n.type !== "npc" && n.type !== "beast") continue;
      const fields = store.fieldsByNote.get(n.id);
      if (!fields) continue;
      // What the Skills table calls each action it looks for.
      const named = new Set(store.actionsOf(n.id).map((a) => a.name.trim().toLowerCase()));

      for (const pick of Array.from(fields.values())) {
        if (pick.type === "formula" || typeof pick.options.skillOf !== "string") continue;
        const bonus = fields.get(`${pick.key}_bonus`);
        if (!bonus) continue;
        // The table's own naming rule, shared rather than copied, so the
        // button this makes is the button the table goes looking for.
        const name = skillRollName(pick.label, bonus.label);
        if (!name || named.has(name.trim().toLowerCase())) continue;
        await store.putAction({
          id: randomUUID(), noteId: n.id, name, color: "#78350f", acl: { view: "inherit", edit: "owners" },
          steps: [{ type: "roll", name: "r", expr: `roll(1, 20) + ${pick.key}_bonus`, label: name }],
        }, cs);
        named.add(name.trim().toLowerCase());
        console.log(`[agnostic] CA kit: ${n.name} can roll ${name} again`);
      }
    }
  });
}

// A kind of weapon becomes a sheet, so a GM can make their own.
//
// Four fixed options could never say "Longsword" or "Shortbow", which is
// what a species granting proficiency actually wants to name. So a kind is
// a sheet now, and the sheet says how that kind reaches and how many hands
// it takes — which keeps "advantage with any melee weapon" working without
// anyone listing which kinds are melee.
//
// Each of the four words still in use becomes a sheet of its own, with its
// reach and hands already filled in, and the weapons that said it are
// pointed at it. Nothing is guessed at and nothing is lost: a GM renames
// "Melee (two-handed)" to "Greatsword" and every weapon of it follows.
async function upgrade63(store: ScopeStore) {
  await store.run(async (cs) => {
    if (!Array.from(store.notes.values()).some((n) => n.isTemplate && n.type === "weapon_type")) {
      await snap.createFromSnapshot(store, weaponTypeTemplateSnapshot(), {}, cs);
      console.log("[agnostic] CA kit: added the blank Weapon Type template");
    }
  });

  const template = Array.from(store.notes.values()).find((n) => n.isTemplate && n.type === "weapon_type");
  if (!template) return;

  // Which of the old words are actually in use, and on which weapons.
  const usedBy = new Map<string, AgNote[]>();
  for (const n of Array.from(store.notes.values())) {
    if (n.type !== "item" || n.isTemplate) continue;
    const box = store.fieldsByNote.get(n.id)?.get(WEAPON_TYPE_FIELD);
    if (!box) continue;
    const was = String(box.value ?? "").trim();
    if (!LEGACY_WEAPON_TYPES[was]) continue;
    (usedBy.get(was) ?? usedBy.set(was, []).get(was)!).push(n);
  }

  await store.run(async (cs) => {
    for (const [words, weapons] of Array.from(usedBy.entries())) {
      const { reach, hands } = LEGACY_WEAPON_TYPES[words];
      // One sheet per word, named after it — a GM renames it to whatever
      // their game calls that kind.
      let kind = Array.from(store.notes.values()).find((n) => n.type === "weapon_type" && !n.isTemplate && n.name === words);
      if (!kind) {
        const s = await snap.takeSnapshot(store, template.id);
        kind = await snap.createFromSnapshot(store, s, { name: words, folder: CA_KIT_FOLDER, ownerIds: [] }, cs, { fromTemplateId: template.id });
        for (const [key, value] of [[WEAPON_REACH_FIELD, reach], [WEAPON_HANDS_FIELD, hands]] as const) {
          const f = store.fieldsByNote.get(kind.id)?.get(key);
          if (f) await store.putField({ ...f, value }, cs);
        }
        console.log(`[agnostic] CA kit: "${words}" is a Weapon Type sheet now (${weapons.length} weapon(s))`);
      }
      for (const w of weapons) await applyWeaponType(store, w.id, cs);
    }
    // Every weapon's box offers the kinds that now exist — and a weapon whose
    // word was never one of the four is left saying nothing in particular.
    await refreshWeaponTypeChoices(store, cs);
    for (const n of Array.from(store.notes.values())) {
      if (n.type !== "item") continue;
      const box = store.fieldsByNote.get(n.id)?.get(WEAPON_TYPE_FIELD);
      if (!box) continue;
      const choices = (box.options.choices ?? []) as string[];
      if (!choices.includes(String(box.value ?? ""))) await store.putField({ ...box, value: NO_WEAPON_TYPE }, cs);
    }
  });
}

// Handedness becomes Weapon Type, with ranged split into one- and two-handed.
//
// The box only ever said how a weapon was held, and the ranged templates said
// it twice in two different vocabularies — a plain "Ranged" on one and
// "Ranged (one-handed)" on the other. One list for every weapon, because this
// is what a trait reads when it helps or hinders rolls made with a weapon,
// and "advantage with a one-handed weapon" has to mean the same thing
// whichever template the weapon came from.
//
// A weapon that said "Ranged" becomes "Ranged (two-handed)": that is what it
// meant, since the one-handed option only existed on the other template.
async function upgrade62(store: ScopeStore) {
  const touched: AgNote[] = [];
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      if (n.type !== "item") continue;
      const fields = store.fieldsByNote.get(n.id);
      const old = fields?.get("handedness");
      if (!old || fields?.get(WEAPON_TYPE_FIELD)) continue;
      // The words as this level knew them. Level 63 turns each one still in
      // use into a Weapon Type sheet, so they are kept rather than read here.
      const WORDS = ["Melee (one-handed)", "Melee (two-handed)", "Ranged (one-handed)", "Ranged (two-handed)"];
      const was = String(old.value ?? "").trim();
      await store.putField({
        ...old, key: WEAPON_TYPE_FIELD, label: WEAPON_TYPE_LABEL, type: "select",
        value: was === "Ranged" ? "Ranged (two-handed)" : WORDS.includes(was) ? was : WORDS[0],
        options: { ...old.options, choices: [...WORDS], tooltip: WEAPON_TYPE_HELP },
      }, cs);
      touched.push(n);
    }
  });

  // Anything that named the old box by name: the page's label, and any
  // formula or roll that read it.
  for (const n of touched) {
    await editPage(n, (_doc, frag) => {
      for (const el of findAll(frag, (e) => e.nodeName === "agField" && e.getAttribute("ref") === "handedness")) {
        el.setAttribute("ref", WEAPON_TYPE_FIELD as any);
      }
      retext(frag, [["HANDEDNESS", "WEAPON TYPE"], ["Handedness", "Weapon Type"]]);
    });
  }
  if (touched.length) console.log(`[agnostic] CA kit: ${touched.length} weapons now say Weapon Type`);
}

// A trait can move initiative, and a species stops claiming things that
// aren't its to say.
//
// Initiative was 1d20 + Finesse with Finesse written into the roll, so no
// trait could move it however it was worded. It now adds a value that works
// out which attribute to use — Finesse unless something says otherwise —
// and a trait moves it with a dropdown, exactly as one already moves which
// saving throw the DC comes from.
//
// And the Species sheet loses Lifespan and Languages. Lifespan comes off
// rank and languages off the character, so neither is a fact about the
// species; leaving them there only gave a GM a second place to write
// something the sheet would then contradict.
async function upgrade61(store: ScopeStore) {
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      const fields = store.fieldsByNote.get(n.id);
      if (!fields) continue;

      // Characters (and beasts): the number a trait moves, and what it works out to.
      if ((n.type === "character" || n.type === "npc" || n.type === "beast") && fields.get("dc_save_n")) {
        if (!fields.get("init_attr_n")) {
          await makeField(store, n, fields, "init_attr_n", INIT_ATTR_LABEL, "number", cs,
            { value: 0, options: { min: 0, max: 6, tooltip: INIT_ATTR_N_HELP } });
        }
        await putCalc(store, n, fields, "initiative_attr", "Initiative", INIT_ATTR_FORMULA, cs);
        const made = store.fieldsByNote.get(n.id)?.get("initiative_attr");
        if (made && !made.options.tooltip) await store.putField({ ...made, options: { ...made.options, tooltip: INITIATIVE_ATTR_HELP } }, cs);
        // The roll stops naming Finesse and reads the value instead. Only
        // where it still says what the kit wrote: a GM who has changed the
        // expression on purpose keeps theirs.
        for (const a of store.actionsOf(n.id)) {
          const steps = (a.steps ?? []).map((st) =>
            st.type === "initiative" && /^\s*1d20\s*\+\s*finesse\s*$/i.test(String(st.expr ?? ""))
              ? { ...st, expr: "1d20 + initiative_attr" } : st);
          if (steps.some((st, i) => st !== (a.steps ?? [])[i])) await store.putAction({ ...a, steps }, cs);
        }
      }

      // Traits: the dropdown, the number it works out to, and the effect that
      // carries it across to whoever holds the trait.
      if (n.type === "trait" && fields.get("dc_save")) {
        if (!fields.get("init_attr")) {
          await makeField(store, n, fields, "init_attr", INIT_ATTR_LABEL, "select", cs,
            { value: INIT_ATTR_NONE, options: { choices: [...INIT_ATTR_CHOICES], tooltip: INIT_ATTR_PICK_HELP } });
        }
        await putCalc(store, n, fields, "init_attr_n", `${INIT_ATTR_LABEL} (number)`, INIT_ATTR_PICK, cs);
        const has = Array.from(store.modifiers.values()).some((m) => m.noteId === n.id && m.targetKey === "init_attr_n");
        if (!has) {
          await store.putModifier({
            id: randomUUID(), noteId: n.id, via: "holder", targetKey: "init_attr_n",
            op: "add", amount: "init_attr_n", condition: "init_attr_n > 0", label: INIT_ATTR_EFFECT_LABEL,
          }, cs);
        }
      }

      // Species: those two values go, and anything written in them with them.
      if (n.type === "species") {
        for (const key of ["lifespan", "languages"]) {
          const f = fields.get(key);
          if (f) await store.removeField(f.id, cs);
        }
      }
    }
  });

  // The trait's page gains the second dropdown beside "Defends on", and the
  // species' page loses the line that showed the two values that have gone.
  for (const n of Array.from(store.notes.values())) {
    if (n.type === "trait" && store.fieldsByNote.get(n.id)?.get("init_attr")) {
      await editPage(n, (_doc, frag) => {
        if (findAll(frag, (e) => e.nodeName === "agField" && e.getAttribute("ref") === "init_attr").length) return;
        const row = findAll(frag, (e) => e.nodeName === "paragraph" && findAll(e, (x) => x.getAttribute("ref") === "dc_save").length > 0)[0];
        const at = row ? frag.toArray().indexOf(row) : -1;
        if (at < 0) return;
        frag.delete(at, 1);
        insertNodes(frag, at, [p(muted("Defends on "), val("dc_save", { display: "input" }), "    ", muted("Initiative on "), val("init_attr", { display: "input" }))]);
      });
    }
    if (n.type === "species") {
      await editPage(n, (_doc, frag) => {
        for (const el of findAll(frag, (e) => e.nodeName === "paragraph" && findAll(e, (x) => ["lifespan", "languages"].includes(String(x.getAttribute("ref") ?? ""))).length > 0)) {
          const at = frag.toArray().indexOf(el);
          if (at >= 0) frag.delete(at, 1);
        }
      });
    }
  }
}

// The Race box becomes the Species picker.
//
// Level 59 put a Species section and a "From your species" section on the
// character sheet. Wrong shape: picking what you are should be picking from
// a list, in the box that already sat at the top of the sheet saying Race,
// and the traits it brings belong in Traits with all the others, because to
// anyone playing it a trait is a trait. So both sections come off again, the
// Race box becomes a Species choice, and the granted traits land where a
// player already looks.
//
// Every character starts as nothing in particular, which grants nothing,
// until someone picks.
async function upgrade60(store: ScopeStore) {
  const people = Array.from(store.notes.values()).filter(
    (n) => (n.type === "character" || n.type === "npc" || n.type === "beast") && store.fieldsByNote.get(n.id)?.size,
  );

  await store.run(async (cs) => {
    for (const n of people) {
      const fields = store.fieldsByNote.get(n.id);
      const race = fields?.get("race");
      const already = fields?.get(SPECIES_FIELD);
      if (race && !already) {
        // The same box, renamed and turned into a picker. What it used to say
        // is let go of: a word typed in says nothing about which Species
        // sheet was meant, and guessing would be worse than asking.
        await store.putField({
          ...race, key: SPECIES_FIELD, label: "Species", type: "select", value: NO_SPECIES,
          options: { ...race.options, choices: [NO_SPECIES], tooltip: SPECIES_FIELD_HELP },
        }, cs);
        console.log(`[agnostic] CA kit: ${n.name}'s Race box is now a Species picker`);
      } else if (already && already.type !== "select") {
        await store.putField({ ...already, type: "select", value: NO_SPECIES, options: { ...already.options, choices: [NO_SPECIES], tooltip: SPECIES_FIELD_HELP } }, cs);
      }
    }
    // Every species the campaign has, in every box, templates included.
    await refreshSpeciesChoices(store, cs);
  });

  // The two blocks level 59 added come off, and the identity chips are drawn
  // again so the first one says Species and reads the new box.
  for (const n of people) {
    await editPage(n, (doc, frag) => {
      for (const label of [SPECIES_FIELD, "species_traits"]) {
        for (const el of findAll(frag, (e) => e.nodeName === "agLinks" && e.getAttribute("label") === label)) {
          const at = frag.toArray().indexOf(el);
          if (at < 0) continue;
          // The heading above it goes too, and the rule above that.
          const before = at > 0 ? frag.get(at - 1) : null;
          const isHeading = before instanceof Y.XmlElement && before.nodeName === "heading";
          frag.delete(isHeading ? at - 1 : at, isHeading ? 2 : 1);
        }
      }
      for (const el of findAll(frag, (e) => e.nodeName === "horizontalRule")) {
        // A rule left stranded against another rule by the deletions above.
        const at = frag.toArray().indexOf(el);
        const next = at >= 0 ? frag.get(at + 1) : null;
        if (next instanceof Y.XmlElement && next.nodeName === "horizontalRule") frag.delete(at, 1);
      }
      relayIdentityCanvas(doc);
    });
  }
}

/** Put the identity chips back the way the kit draws them — the first one is Species now. */
function relayIdentityCanvas(doc: Y.Doc) {
  const root = doc.getMap<Y.Map<any>>("canvases");
  let m = root.get("cv_identity");
  if (!(m instanceof Y.Map)) { m = new Y.Map<any>(); root.set("cv_identity", m); }
  const items = identityChips();
  const ids = new Set(items.map((c) => String(c.id)));
  for (const k of Array.from(m.keys())) if (!ids.has(k)) m.delete(k);
  for (const c of items) m.set(String(c.id), c);
}

async function upgrade59(store: ScopeStore) {
  await store.run(async (cs) => {
    if (!Array.from(store.notes.values()).some((n) => n.isTemplate && n.type === "species")) {
      await snap.createFromSnapshot(store, speciesTemplateSnapshot(), {}, cs);
      console.log("[agnostic] CA kit: added the blank Species template");
    }
  });
  // This level also put two blocks on every character sheet. They were the
  // wrong shape and level 60 takes them off again, so there is no sense in
  // putting them on first for anyone who has not had this level yet.
}

async function upgrade58(store: ScopeStore) {
  for (const n of Array.from(store.notes.values())) {
    if (n.type !== "item") continue;
    const fields = store.fieldsByNote.get(n.id);
    if (!fields?.get("equipped")) continue;
    await editPage(n, (_doc, frag) => {
      if (hasType(frag, "agEffects")) return;
      appendNodes(frag, effectsNodes("owner", "equipped", ITEM_EFFECTS_HELP));
      console.log(`[agnostic] CA kit: put the Effects block back on ${n.name}`);
    });
  }
}

// Armor's DC bonus was written on the page as bold text rather than as a box,
// so there was no way to change the number it adds. Every armor sheet and the
// template get a box. Only that one value, and only where it is still the
// kit's own plain display — a GM who has changed how it is shown keeps theirs.
async function upgrade57(store: ScopeStore) {
  for (const n of Array.from(store.notes.values())) {
    if (n.type !== "item") continue;
    if (!store.fieldsByNote.get(n.id)?.get("armor_dc")) continue;
    await editPage(n, (_doc, frag) => {
      for (const el of findAll(frag, (e) => e.nodeName === "agField" && e.getAttribute("ref") === "armor_dc")) {
        if ((el.getAttribute("display") ?? "value") !== "value") continue;
        el.setAttribute("display", "input");
      }
    });
  }
}

// The Table becomes a sheet of its own: an ordinary page the GM writes on,
// with the fate slots and the token rows as blocks in it. What was typed into
// the old notes box comes across onto the page, since that is where notes
// live now.
async function upgrade55(store: ScopeStore) {
  if (store.scope.kind !== "campaign") return;
  let sheet: AgNote | null = null;
  await store.run(async (cs) => {
    if (!Array.from(store.notes.values()).some((n) => n.isTemplate && n.type === "table")) {
      await snap.createFromSnapshot(store, tableTemplateSnapshot(), {}, cs);
    }
    sheet = await addTableSheet(store, cs);
  });
  const carried = store.settings?.table?.notes?.trim();
  if (sheet && carried) {
    await editPage(sheet, (_doc, frag) => {
      appendNodes(frag, [p(t(carried))]);
    });
    await store.run(async (cs) => {
      await store.putSettings({ ...store.settings!, table: { ...store.settings!.table!, notes: "" } }, cs);
    });
  }
}

/**
 * The Table's blocks, put back if they have gone.
 *
 * Same reason as the Skills block: a browser left open on an older build
 * deletes node types it has never heard of, and it deletes them out of the
 * shared document, so they go for everyone. Only ever adds to the Table's own
 * sheet, and only what is actually missing — a GM who has moved the blocks
 * about or taken one off on purpose gets them back where the page ends, not
 * a second copy.
 */
const tableHealed = new Set<string>();
async function healTableBlocks(store: ScopeStore, force = false) {
  if (store.scope.kind !== "campaign") return;
  if (!force && tableHealed.has(store.key)) return;
  tableHealed.add(store.key);
  for (const n of Array.from(store.notes.values())) {
    if (n.isTemplate || n.type !== "table") continue;
    await editPage(n, (_doc, frag) => {
      const missing: DocNode[] = [];
      if (!hasType(frag, "agFate")) missing.push(fateBlock());
      if (!hasType(frag, "agTokens")) missing.push(tokensBlock());
      if (!missing.length) return;
      appendNodes(frag, missing);
      console.log(`[agnostic] CA kit: put the Table's blocks back on ${n.name}`);
    });
  }
}

// The skill picks line, and the counts it checks against, live in a formula
// on each sheet — so a change to either has to be written onto every sheet.
// Run once for the wording (53) and again for the 5 / 1 / 2 split (54).
//
// It does not touch anybody's skills. A character built under the old rule
// keeps every pick they made and the line tells them what no longer adds up,
// which is a thing only the person playing them can decide.
async function upgrade53(store: ScopeStore) {
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      if (!SHEET_TYPES.has(n.type)) continue;
      const fields = store.fieldsByNote.get(n.id);
      if (!fields?.get("creation_skills") && !fields?.get("skill_picks")) continue;
      if (fields.get("creation_skills")) await putCalc(store, n, fields, "creation_skills", "Still to pick", CREATION_SKILLS_FORMULA, cs);
      if (fields.get("skill_picks")) await putCalc(store, n, fields, "skill_picks", "Skill picks", SKILL_PICKS_FORMULA, cs);
    }
  });
}

// Tokens were handed to a character; they are handed to a player now, so
// they follow whoever is playing rather than being stranded on a sheet that
// person has since put down. Each sheet's tokens go to whoever is playing it;
// a sheet nobody plays loses them, since there is no one left to hold them.
async function upgrade52(store: ScopeStore) {
  if (store.scope.kind !== "campaign") return;
  const current = store.settings;
  const held = current?.table?.tokens;
  if (!current || !held || !Object.keys(held).length) return;
  const assigned = current.assigned ?? {};
  // Anything already keyed by a player is left exactly as it is.
  const players = new Set(Object.keys(assigned));
  const moved: Record<string, string[]> = {};
  for (const [key, ids] of Object.entries(held)) {
    if (players.has(key)) { moved[key] = ids; continue; }
    for (const [userId, noteId] of Object.entries(assigned)) {
      if (noteId !== key) continue;
      moved[userId] = [...(moved[userId] ?? []), ...ids].slice(0, TABLE_TOKEN_SLOTS);
    }
  }
  await store.run(async (cs) => {
    await store.putSettings({ ...current, table: { ...current.table!, tokens: moved } }, cs);
  });
}

// Who is playing what used to be read straight off who could edit what, so
// everything carried over cleanly needs that written down once: each player
// gets the character sheet they already had, the first by name if they had
// more than one. Without this a campaign would come back with nobody playing
// anything and every speech bubble would stop.
async function upgrade51(store: ScopeStore) {
  if (store.scope.kind !== "campaign") return;
  const current = store.settings;
  if (current?.assigned) return;
  const assigned: Record<string, string> = {};
  const chars = Array.from(store.notes.values())
    .filter((n) => !n.isTemplate && n.type === "character")
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const n of chars) for (const u of n.ownerIds) if (!assigned[u]) assigned[u] = n.id;
  await store.run(async (cs) => {
    await store.putSettings({ ...(current ?? defaultCampaignSettings()), assigned }, cs);
  });
}

// One ready-made token to go with the template, so the Table isn't empty the
// first time it is opened. Campaigns that already have a token of their own
// are left alone.
async function upgrade50(store: ScopeStore) {
  await store.run(async (cs) => { await addExampleTableToken(store, cs); });
}

// The Table: a kind of sheet for the favours the GM hands out there. The
// Table itself only ever offers these, so a campaign without the template has
// nothing to give.
async function upgrade49(store: ScopeStore) {
  if (Array.from(store.notes.values()).some((n) => n.isTemplate && n.name === "CA Table Token")) return;
  await store.run(async (cs) => {
    await snap.createFromSnapshot(store, tableTokenTemplateSnapshot(), {}, cs);
  });
}

async function upgrade48(store: ScopeStore) {
  const pages: AgNote[] = [];
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      if (n.type !== "wound") continue;
      const fields = store.fieldsByNote.get(n.id);
      if (!fields?.get("severity")) continue;

      if (!fields.get("healed")) {
        await makeField(store, n, fields, "healed", "Healed", "boolean", cs, { value: false, options: { tooltip: WOUND_HEALED_HELP } });
      }
      await putCalc(store, n, fields, "open", "Still open", "if(healed, 0, 1)", cs);
      await putCalc(store, n, fields, "state", "State", WOUND_STATE_FORMULA, cs);
      const st = store.fieldsByNote.get(n.id)?.get("state");
      if (st) await store.putField({ ...st, options: { ...st.options, resultType: "text", choiceColors: WOUND_STATE_COLORS } }, cs);

      // Whatever it does to its bearer, it does only while it is open.
      for (const m of store.modifiersOf(n.id)) {
        if (m.via !== "bearer" || (m.condition ?? "").trim()) continue;
        await store.putModifier({ ...m, condition: WOUND_HEALED_CONDITION }, cs);
      }
      // Treat deleted the wound; Heal puts it away and can open it again.
      for (const a of store.actionsOf(n.id)) {
        if (!a.steps.some((st) => st.type === "remove" && st.target === "self")) continue;
        await store.putAction({ ...a, name: a.name === "Treat" ? "Heal" : a.name, steps: [{ type: "modify", target: "healed", op: "set", value: "if(healed, 0, 1)" }] }, cs);
      }
      pages.push(n);
    }

    for (const n of Array.from(store.notes.values())) {
      const fields = store.fieldsByNote.get(n.id);
      // A character counts the wounds still open, not the scars.
      if (fields?.get("wounds_count") && fields.get("might")) {
        await putCalc(store, n, fields, "wounds_count", "Wounds", "sum(@wounds.open)", cs);
      }
      // A potion heals its wound instead of wiping it off the character.
      for (const a of store.actionsOf(n.id)) {
        const pick = a.steps.findIndex((st) => st.type === "choose" && (st as any).from === "@owner.wounds");
        if (pick < 0) continue;
        const name = (a.steps[pick] as any).name;
        const steps = a.steps.map((st, i) => {
          if (i === pick) {
            const f = String((st as any).filter ?? "").trim();
            return { ...st, filter: f.includes("healed") ? f : (f ? `${f} && !healed` : "!healed") };
          }
          return st.type === "remove" && st.target === name
            ? { type: "modify" as const, target: `@${name}.healed`, op: "set" as const, value: "1" }
            : st;
        });
        await store.putAction({ ...a, steps }, cs);
      }
      const help = fields?.get("heal_wounds");
      if (help) await store.putField({ ...help, options: { ...help.options, tooltip: help.options.tooltip ? CONSUMABLE_HELP : help.options.tooltip } }, cs);
    }
  });

  // The badge row gains the state, and the button says Heal.
  for (const note of pages) {
    await editPage(note, (_doc, frag) => {
      if (findAll(frag, (e) => e.nodeName === "agField" && e.getAttribute("ref") === "state").length) return;
      const row = findAll(frag, (e) => e.nodeName === "paragraph" && findAll(e, (f) => f.getAttribute("ref") === "severity").length > 0)[0];
      const at = row ? frag.toArray().indexOf(row) : -1;
      if (at < 0) return;
      frag.delete(at, 1);
      insertNodes(frag, at, [woundBadges()]);
      for (const b of findAll(frag, (e) => e.nodeName === "agButton")) {
        if (/removes the wound/i.test(String(b.getAttribute("label") ?? ""))) b.setAttribute("label", "Heal" as any);
      }
    });
  }
}


/**
 * The crafting templates get a folder, and the miscellaneous one gets its
 * name.
 *
 * Every template landed in one flat folder, which was fine at ten of them and
 * is not at thirty-odd: most of what a GM scrolls past belongs to the
 * crafting systems, and a campaign not using crafting never touches any of
 * it. And the one template for "a thing that is just a thing" was called
 * "CA Item", which is the hardest possible name to find among forty things
 * that are all items.
 *
 * Only ever moves a template still sat in the kit's own folder. One that has
 * been filed somewhere by a GM is where they put it, and this is not an
 * invitation to tidy up after them.
 */
async function upgrade66(store: ScopeStore) {
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      if (!n.isTemplate) continue;
      const renamedTo = RENAMED_TEMPLATES.find(([from]) => from === n.name)?.[1];
      const name = renamedTo ?? n.name;
      // Where it goes is decided by what it is called, so the rename has to
      // be settled first — "CA Item" and "CA Miscellaneous" are the same
      // template and belong in the same place either way.
      const folder = isKitFolder(n.folder) ? folderForTemplate(name) : n.folder;
      if (name === n.name && folder === n.folder) continue;
      // A rename must not collide with a template that already has the name.
      if (renamedTo && Array.from(store.notes.values()).some((o) => o.id !== n.id && o.isTemplate && o.name === renamedTo)) continue;
      await store.putNote({ ...n, name, folder }, cs);
    }
  });
}


/**
 * Add any of the kit's templates this scope hasn't got.
 *
 * Runs on every scope that has the kit, whatever its level, for the same
 * reason the Skills block is put back on every run: a scope that was filled
 * once and never again drifts further from the kit with every release, and
 * nobody notices until somebody goes looking for a template that was added
 * after their campaign was made.
 */
async function healKitTemplates(store: ScopeStore) {
  // Only where the kit is actually in use. An empty Agnostic scope stays empty.
  if (!Array.from(store.notes.values()).some((n) => n.isTemplate && n.name === "CA Character")) return;
  const added = await store.run((cs) => ensureKitTemplates(store, cs));
  if (added.length) console.log(`[agnostic] ${store.key}: added the kit's missing templates (${added.join(", ")})`);
}


/**
 * An item's bookkeeping folds away.
 *
 * The slab at the top of every item sheet — what it is, what it weighs, what
 * it sells for, how worn it is — matters when you are pricing something and
 * is in the way every other time. It goes into one block that folds shut,
 * open to start with, and each viewer's own after that.
 *
 * Identified by exactly the run of blocks the kit has always put there, in
 * order: the chips, the GM note, the stats line, the durability bar. A sheet
 * somebody has rearranged does not match, and is left alone — a fold wrapped
 * round the wrong half of somebody's page would be worse than no fold.
 */
async function upgrade67(store: ScopeStore) {
  const notes = Array.from(store.notes.values());
  const itemTemplateIds = new Set(notes.filter((n) => n.isTemplate && CA_ITEM_TEMPLATE_NAMES.includes(n.name)).map((n) => n.id));
  const items = notes.filter((n) => itemTemplateIds.has(n.id) || (n.templateId && itemTemplateIds.has(n.templateId)));

  for (const note of items) {
    await editPage(note, (_doc, frag) => {
      // Already done, or done by hand.
      if (hasType(frag, "agFold")) return;
      const top = frag.toArray();
      // Find the chips line: the first paragraph holding the type badge.
      const chipsAt = top.findIndex((el) =>
        el instanceof Y.XmlElement && el.nodeName === "paragraph"
        && findAll(el, (f) => f.nodeName === "agField" && f.getAttribute("ref") === "item_type").length > 0);
      if (chipsAt < 0) return;

      // The run the kit puts there, and nothing else: chips, GM note, stats,
      // durability. Any other shape and this is not a sheet we recognise.
      const want: Array<(el: Y.XmlElement) => boolean> = [
        (el) => el.nodeName === "paragraph",
        (el) => el.nodeName === "agRegion",
        (el) => el.nodeName === "paragraph" && findAll(el, (f) => f.getAttribute("ref") === "qty").length > 0,
        (el) => el.nodeName === "agFieldBlock" && el.getAttribute("ref") === "durability",
      ];
      const run: Y.XmlElement[] = [];
      for (let i = 0; i < want.length; i++) {
        const el = top[chipsAt + i];
        if (!(el instanceof Y.XmlElement) || !want[i](el)) return;
        run.push(el);
      }

      // Rebuilt rather than moved: a Yjs element belongs to one parent, so
      // the only way into a new one is as a fresh node from its own shape.
      const inner = run.map(readNodeBack);
      frag.delete(chipsAt, run.length);
      insertNodes(frag, chipsAt, [fold(ITEM_FOLD_ID, "Item", inner, note.name !== "CA Book" && !/\bBook\b/.test(note.name))]);
    });
  }
}



/**
 * Wounds get a folder of their own.
 *
 * They share the Characters tab with the character sheets, and there are a
 * great many more of them — every scratch anybody has taken is a sheet. Loose
 * at the top of the tab they bury the characters.
 *
 * Two halves: the wounds that already exist move, and the Wounds list on
 * every character is told to file the next one there too. Only wounds sitting
 * where the kit left them (its own folder, or loose) are moved; one a GM has
 * filed somewhere is theirs.
 */
async function upgrade68(store: ScopeStore) {
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      if (n.type !== "wound") continue;
      const loose = !n.folder || n.folder === CA_KIT_FOLDER;
      if (!loose || n.folder === CA_WOUNDS_FOLDER) continue;
      await store.putNote({ ...n, folder: CA_WOUNDS_FOLDER }, cs);
    }
  });

  // And the list that makes them, so the next one lands there without anybody
  // moving it.
  for (const note of Array.from(store.notes.values())) {
    if (note.type !== "character" && note.type !== "npc" && note.type !== "beast") continue;
    await editPage(note, (_doc, frag) => {
      for (const el of findAll(frag, (e) => e.nodeName === "agLinks" && e.getAttribute("label") === "wounds")) {
        const config = (el.getAttribute("config") ?? {}) as any;
        const add = config?.add;
        // Only the kit's own list. One a GM has rebuilt is theirs.
        if (!add || typeof add !== "object" || add.folder) continue;
        el.setAttribute("config", { ...config, add: { ...add, folder: CA_WOUNDS_FOLDER } } as any);
      }
    });
  }
}

/**
 * Birthday becomes a date on the campaign's calendar.
 *
 * Only the ones still holding what the kit put there, which is nothing at
 * all. A birthday somebody has typed into is theirs: plenty of sheets say
 * "late summer, nobody wrote it down", and that is a better answer than any
 * date, so those are left as plain text for their owner to convert or not.
 */
async function upgrade69(store: ScopeStore) {
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      if (n.type !== "character" && n.type !== "npc" && n.type !== "beast") continue;
      const f = store.fieldsByNote.get(n.id)?.get("birthday");
      if (!f || f.options.isDate) continue;
      if (!shouldBecomeDateField(f.value)) continue;
      await store.putField({ ...f, options: { ...f.options, isDate: true } }, cs);
    }
  });
}

/**
 * One Summary per sheet, not two.
 *
 * The step that put a Summary on everything checked whether a page already
 * had one by looking for an "agField" node. `block()` makes an
 * "agFieldBlock". So the check found nothing on any page, including the
 * pages that had had a Summary since the day they were written, and put a
 * second one at the top of each. Templates got it too, which is why every
 * sheet made from one since says its own sentence twice.
 *
 * The check is fixed where it lives (see isSummaryBlock in ./doc). This
 * clears up after it: anything with more than one Summary at the top of its
 * page keeps the first and loses the rest. Pages with one are untouched, so
 * it costs a read on a campaign that never had the problem.
 */
async function upgrade70(store: ScopeStore) {
  let fixed = 0;
  for (const note of Array.from(store.notes.values())) {
    if (!SUMMARY_TYPES.includes(note.type)) continue;
    await editPage(note, (_doc, frag) => {
      // Only the top level of the page, which is where both the template's
      // own Summary and the extra one sit. A value written into the middle
      // of a sentence somewhere is somebody's own and is left alone.
      const at: number[] = [];
      frag.toArray().forEach((c, i) => {
        if (c instanceof Y.XmlElement && isSummaryBlock(c.nodeName, c.getAttribute("ref"))) at.push(i);
      });
      if (at.length < 2) return;
      // Back to front, so the indexes still mean what they meant.
      for (let i = at.length - 1; i >= 1; i--) frag.delete(at[i], 1);
      fixed++;
    });
  }
  if (fixed) console.log(`[agnostic] CA kit: ${fixed} sheet(s) had a doubled Summary taken off`);
}

/**
 * Put the words back on the item bookkeeping line.
 *
 * Folding that line into the Item block rebuilt it through a reader that
 * collected the elements and the words separately and then wrote back only
 * the elements. So the line that reads
 *
 *   QTY 1    WEIGHT 1 lb    VALUE 10    SELLS FOR 10    EQUIPPED [ ]
 *
 * came out as "111010" and a tick box with no labels at all, on every item
 * and every item template in the game. The chips line above it lost the
 * space between its two badges the same way.
 *
 * The reader is fixed where it lives. This puts right what it already did:
 * inside the Item fold, a chips line or a stats line with no words left in
 * it is replaced with the real one. A line that still has its words is
 * somebody's own and is left alone, so this does nothing twice and nothing
 * to a page a GM has written on.
 */
async function upgrade71(store: ScopeStore) {
  const notes = Array.from(store.notes.values());
  const itemTemplateIds = new Set(notes.filter((n) => n.isTemplate && CA_ITEM_TEMPLATE_NAMES.includes(n.name)).map((n) => n.id));
  const items = notes.filter((n) => itemTemplateIds.has(n.id) || (n.templateId && itemTemplateIds.has(n.templateId)));
  let fixed = 0;

  /** A paragraph holding this value and no words at all is one that lost them. */
  const stripped = (el: Y.XmlElement, ref: string) =>
    el.nodeName === "paragraph"
    && findAll(el, (f) => f.getAttribute("ref") === ref).length > 0
    && !el.toArray().some((c) => c instanceof Y.XmlText && c.toString().trim().length > 0);

  for (const note of items) {
    await editPage(note, (_doc, frag) => {
      for (const fold of findAll(frag, (e) => e.nodeName === "agFold" && e.getAttribute("foldId") === ITEM_FOLD_ID)) {
        const kids = fold.toArray();
        // Back to front, so an index still means what it meant.
        for (let i = kids.length - 1; i >= 0; i--) {
          const el = kids[i];
          if (!(el instanceof Y.XmlElement)) continue;
          const put = stripped(el, "qty") ? itemStatsLine() : stripped(el, "item_type") ? itemChipsLine() : null;
          if (!put) continue;
          fold.delete(i, 1);
          insertNodes(fold, i, [put]);
          fixed++;
        }
      }
    });
  }
  if (fixed) console.log(`[agnostic] CA kit: ${fixed} item line(s) got their labels back`);
}

/**
 * Languages as sheets, and Common to start with.
 *
 * A campaign that existed before this had a Languages box on every
 * character with words typed into it. Those words stay exactly where
 * they are: this adds the blank template and Common beside them, and
 * the character sheet starts offering the list. Nothing anybody typed
 * is read, rewritten or thrown away, because a guess at which made-up
 * language "Old Veridish" means would be wrong as often as not.
 */
async function upgrade72(store: ScopeStore) {
  await store.run(async (cs) => {
    const notes = Array.from(store.notes.values());
    if (!notes.some((n) => n.isTemplate && n.type === "language")) {
      await snap.createFromSnapshot(store, languageTemplateSnapshot(), {}, cs);
      console.log("[agnostic] CA kit: added the blank Language template");
    }
    const template = Array.from(store.notes.values()).find((n) => n.isTemplate && n.type === "language");
    if (!template) return;
    const haveCommon = Array.from(store.notes.values())
      .some((n) => !n.isTemplate && n.type === "language" && n.name.trim().toLowerCase() === COMMON_LANGUAGE.toLowerCase());
    if (haveCommon) return;
    const made = await snap.createFromSnapshot(
      store, await snap.takeSnapshot(store, template.id),
      { name: COMMON_LANGUAGE, folder: LANGUAGE_SHEETS_FOLDER, ownerIds: [] }, cs, { fromTemplateId: template.id },
    );
    const fields = store.fieldsByNote.get(made.id);
    const plain = fields?.get("plain_english");
    if (plain) await store.putField({ ...plain, value: true }, cs);
    const summary = fields?.get("summary");
    if (summary) await store.putField({ ...summary, value: "The tongue nearly everyone shares. Written in plain English, so there is nothing to convert and nothing to draw." }, cs);
    console.log("[agnostic] CA kit: added Common");
  });
}

/**
 * Which pairs each language uses, for sheets made before the question
 * was asked.
 *
 * The twenty six to start with, the same as a new one. A language made
 * yesterday that had drawn TH keeps the drawing either way; it simply
 * stops being used in a word until somebody turns it on, which is the
 * point of the setting.
 */
async function upgrade73(store: ScopeStore) {
  await store.run(async (cs) => {
    const langs = Array.from(store.notes.values()).filter((n) => n.type === "language");
    let added = 0;
    for (const n of langs) {
      const fields = store.fieldsByNote.get(n.id);
      if (fields?.get("glyph_on")) continue;
      const key = fields?.get("glyph_key");
      if (!key) continue;
      await store.putField({
        id: randomUUID(), noteId: n.id, key: "glyph_on", label: "Pairs it uses",
        type: "text", value: JSON.stringify(DEFAULT_ON), formula: null,
        options: { tooltip: LANGUAGE_ON_HELP },
        acl: { view: "owners", edit: "gm" },
        sortOrder: (key.sortOrder ?? 0) + 1, templateFieldId: null,
      }, cs);
      added++;
    }
    if (added) console.log(`[agnostic] CA kit: ${added} language(s) got their list of pairs`);
  });
}

/** Somewhere to keep a tracing picture, for languages made before there was one. */
async function upgrade74(store: ScopeStore) {
  await store.run(async (cs) => {
    let added = 0;
    for (const n of Array.from(store.notes.values()).filter((x) => x.type === "language")) {
      const fields = store.fieldsByNote.get(n.id);
      const after = fields?.get("glyph_on");
      if (!after) continue;
      if (!fields?.get("glyph_trace")) {
        await store.putField({
          id: randomUUID(), noteId: n.id, key: "glyph_trace", label: "Tracing pictures",
          type: "text", value: "", formula: null, options: { tooltip: LANGUAGE_TRACE_HELP },
          acl: { view: "owners", edit: "gm" }, sortOrder: (after.sortOrder ?? 0) + 1, templateFieldId: null,
        }, cs);
        added++;
      }
      if (!fields?.get("trace_opacity")) {
        await store.putField({
          id: randomUUID(), noteId: n.id, key: "trace_opacity", label: "Tracing strength",
          type: "number", value: 35, formula: null, options: { min: 5, max: 100 },
          acl: { view: "inherit", edit: "inherit" }, sortOrder: (after.sortOrder ?? 0) + 2, templateFieldId: null,
        }, cs);
      }
    }
    if (added) console.log(`[agnostic] CA kit: ${added} language(s) can take tracing pictures`);
  });
}

/**
 * Everything the smith already made, filed with its own kind.
 *
 * Approving used to leave a sheet in "Item Smith/Approved/Items", so a
 * campaign that has been using the smith for a while has every sword,
 * potion and length of rope it ever approved sitting in one pile.
 * Approval files them now; this is the backlog.
 *
 * Only ever touches sheets still sitting in the smith's Approved
 * folder. Anything the GM has already moved somewhere is left exactly
 * where they put it.
 */
async function upgrade75(store: ScopeStore) {
  await store.run(async (cs) => {
    let filed = 0;
    for (const n of Array.from(store.notes.values())) {
      if (n.isTemplate) continue;
      if (!inFolder(n.folder ?? "", SMITH_APPROVED)) continue;
      const template = n.templateId ? store.notes.get(n.templateId) : null;
      const home = homeFolderFor(n.type, template?.name ?? null);
      if (!home || n.folder === home) continue;
      await store.putNote({ ...n, folder: home }, cs);
      filed++;
    }
    if (filed) console.log(`[agnostic] CA kit: filed ${filed} approved sheet(s) with their own kind`);
  });
}

/**
 * The Languages box on a character sheet becomes a picker.
 *
 * It was a line of text you typed into, sitting in the identity chips
 * at the top of the Overview. A list of the campaign's own language
 * sheets was added below Traits a while back and the typed box was
 * left where it was, on the grounds that reading "Old Veridish" and
 * guessing which sheet it meant would be wrong as often as right.
 *
 * Two Languages on one sheet, one of them a dead end, turned out to be
 * worse than either on its own: the one at the top is the one you see,
 * and it does nothing. So the box comes off, and what was typed in it
 * is carried across wherever the name matches a language sheet exactly.
 *
 * Anything that does not match is left in the field, which is still on
 * the sheet's Values tab. Nothing typed is thrown away.
 */
async function upgrade76(store: ScopeStore) {
  const languages = Array.from(store.notes.values()).filter((n) => n.type === "language" && !n.isTemplate);
  const byName = new Map(languages.map((n) => [n.name.trim().toLowerCase(), n]));
  const sheets = Array.from(store.notes.values()).filter((n) => n.type === "character" || n.type === "beast");

  let linked = 0;
  let leftOver = 0;
  await store.run(async (cs) => {
    for (const note of sheets) {
      if (note.isTemplate) {
        // The template keeps no data worth saving, so the dead field goes
        // and characters made from here on do not start with one.
        const dead = store.fieldsByNote.get(note.id)?.get("languages");
        if (dead) await store.removeField(dead.id, cs);
        continue;
      }
      const typed = String(store.fieldsByNote.get(note.id)?.get("languages")?.value ?? "");
      if (!typed.trim()) continue;
      // "Common, Old Veridish and Draconic" is three.
      const names = typed.split(/[,;\/]|\band\b/i).map((w) => w.trim()).filter(Boolean);
      const already = new Set(
        store.linksOf(note.id)
          .filter((l) => l.toNoteId === note.id && l.reverseLabel === "languages_known")
          .map((l) => l.fromNoteId),
      );
      for (const name of names) {
        const lang = byName.get(name.toLowerCase());
        if (!lang) { leftOver++; continue; }
        if (already.has(lang.id)) continue;
        already.add(lang.id);
        await store.putLink({
          id: randomUUID(), fromNoteId: lang.id, toNoteId: note.id,
          label: "speakers", reverseLabel: "languages_known",
          acl: { view: "inherit", edit: "inherit" }, createdAt: Date.now(),
        }, cs);
        linked++;
      }
    }
  });

  for (const note of sheets) await languagesOntoTheChip(note);

  if (linked) console.log(`[agnostic] CA kit: ${linked} language(s) moved from the typed box onto the sheets that knew them`);
  if (leftOver) console.log(`[agnostic] CA kit: ${leftOver} typed language name(s) match no language sheet; left on the Values tab`);
}

/**
 * The languages go back where the typed box was.
 *
 * Replacing the box with a list of the campaign's own language sheets
 * gave it a heading and a section of its own, which is a lot of
 * furniture for three words and a long way from the row of chips it
 * used to sit in. Worse, on a sheet whose Traits block had been moved
 * into a tab there was nowhere above to put it, so it went on the end
 * of the page — which is outside the tabs, and therefore on every one
 * of them at once.
 *
 * So: off the page, and onto the identity canvas as a row of name tags
 * the size the box was. Same place, same box, same label underneath,
 * and you pick from the campaign's languages instead of typing a word.
 */
async function languagesOntoTheChip(note: AgNote) {
  await editPage(note, (doc, frag) => {
    // Drawn again from the kit's own list of chips, which now has the
    // picker in it.
    relayIdentityCanvas(doc);
    for (const el of findAll(frag, (e) => e.nodeName === "agLinks" && e.getAttribute("label") === "languages_known")) {
      const at = frag.toArray().indexOf(el);
      if (at < 0) continue;
      frag.delete(at, 1);
      // The heading that was put above it goes too, or the sheet keeps
      // a Languages heading with nothing under it.
      const before = at > 0 ? frag.get(at - 1) : null;
      if (before instanceof Y.XmlElement && before.nodeName === "heading" && (before.toString() || "").includes("Languages")) {
        frag.delete(at - 1, 1);
      }
    }
  });
}

/** For campaigns that already had the section put on them. */
async function upgrade77(store: ScopeStore) {
  for (const note of Array.from(store.notes.values())) {
    if (note.type !== "character" && note.type !== "beast") continue;
    await languagesOntoTheChip(note);
  }
}

// --------------------------------------------------------------------------- level 78
// Ammunition has a Break chance (10%) and a Damage bonus (0). A ranged weapon's Attack only loses the piece it fires
// when that piece breaks, and its Damage needs the right ammunition equipped and adds the ammunition's bonus.
const OLD_RANGED_AMMO_TIP = "Each Attack uses up one equipped ammunition of this category from its owner's inventory.";
/** A ranged weapon's two rolls as level 78 left them. Level 79 moves the break roll from the Attack to the Damage. */
const ATTACK_USES_78 = { list: "items", match: "ammo_type", qty: "1", only: "equipped", breaks: "break_chance" };
const DAMAGE_USES_78 = { list: "items", match: "ammo_type", qty: "0", only: "equipped", ready: true, add: "damage_bonus" };
async function upgrade78(store: ScopeStore) {
  const pages = new Set<string>();
  const num = (x: string) => { const v = Number(x); return Number.isFinite(v) ? v : 1; };
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      const fields = store.fieldsByNote.get(n.id);
      if (!fields?.get("ammo_type")) continue;
      const actions = store.actionsOf(n.id);
      const fires = actions.filter((a) => a.options?.roll?.uses?.match === "ammo_type");
      if (fires.length) {
        // A ranged weapon: the roll that fires may break what it fires.
        pages.add(n.id);
        for (const a of fires) {
          const u = a.options!.roll!.uses!;
          if (u.breaks || u.ready || num(u.qty) <= 0) continue;
          await store.putAction({ ...a, options: { ...a.options, roll: { ...a.options!.roll!, uses: { ...u, breaks: ATTACK_USES_78.breaks } } } }, cs);
        }
        // Its Damage needs that ammunition equipped, and adds what the ammunition adds.
        const list = fires[0].options!.roll!.uses!.list;
        for (const a of actions) {
          const r = a.options?.roll;
          if (!r || r.uses || !(r.scale || /damage/i.test(a.name))) continue;
          await store.putAction({ ...a, options: { ...a.options, roll: { ...r, uses: { ...DAMAGE_USES_78, list } } } }, cs);
        }
        const box = fields.get("ammo_type")!;
        if (box.options.tooltip === OLD_RANGED_AMMO_TIP) await store.putField({ ...box, options: { ...box.options, tooltip: RANGED_AMMO_TIP } }, cs);
        continue;
      }
      // Ammunition: its break chance and damage bonus, where it hasn't got them.
      pages.add(n.id);
      let order = Math.max(0, ...Array.from(fields.values()).map((f) => f.sortOrder)) + 1;
      const add = async (key: string, label: string, value: number, options: AgField["options"]) => {
        if (fields.get(key)) return;
        await store.putField({ id: randomUUID(), noteId: n.id, key, label, type: "number", value, formula: null, options, acl: { view: "inherit", edit: "inherit" }, sortOrder: order++, templateFieldId: null }, cs);
      };
      await add("break_chance", "Break chance", AMMO_BREAK_CHANCE, { min: 0, max: 100, tooltip: AMMO_BREAK_HELP });
      await add("damage_bonus", "Damage bonus", 0, { tooltip: AMMO_DAMAGE_HELP });
    }
  });
  // Their pages: the help says how it works now, and ammunition shows its two new values under its type.
  for (const id of Array.from(pages)) {
    const n = store.notes.get(id);
    if (!n) continue;
    const isAmmo = !store.actionsOf(id).some((a) => a.options?.roll?.uses?.match === "ammo_type");
    await editPage(n, (_doc, frag) => {
      for (const tipEl of findAll(frag, (e) => e.nodeName === "agTip")) {
        const text = String(tipEl.getAttribute("text") ?? "");
        if (text === RANGED_HELP_28) tipEl.setAttribute("text", RANGED_HELP);
        if (text === AMMO_HELP_28) tipEl.setAttribute("text", AMMO_HELP);
      }
      if (!isAmmo || findAll(frag, (e) => e.nodeName === "agField" && e.getAttribute("ref") === "break_chance").length) return;
      const type = findAll(frag, (e) => e.nodeName === "paragraph" && findAll(e, (x) => x.nodeName === "agField" && x.getAttribute("ref") === "ammo_type").length > 0)[0];
      if (!type) return;
      const parent = (type.parent ?? frag) as Y.XmlElement | Y.XmlFragment;
      insertNodes(parent, parent.toArray().indexOf(type) + 1, [ammoStatsLine()]);
    });
  }
}

// --------------------------------------------------------------------------- level 79
// The arrow's break chance is rolled when the bow's Damage is rolled, not its Attack, and the result goes to chat on
// its own. So the Attack only needs the right ammunition equipped, and the Damage fires one.
async function upgrade79(store: ScopeStore) {
  const pages = new Set<string>();
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      const fields = store.fieldsByNote.get(n.id);
      if (!fields?.get("ammo_type")) continue;
      for (const a of store.actionsOf(n.id)) {
        const r = a.options?.roll;
        const u = r?.uses;
        if (!r || !u || u.match !== "ammo_type") continue;
        // Level 78's Attack: fired one and rolled whether it broke.
        if (u.breaks && !u.ready && !u.add) {
          const { breaks: _b, ...rest } = u;
          await store.putAction({ ...a, options: { ...a.options, roll: { ...r, uses: { ...rest, qty: RANGED_ATTACK_USES.qty, ready: true } } } }, cs);
          pages.add(n.id);
        }
        // Level 78's Damage: needed one there, took none, added its bonus.
        else if (u.ready && u.add && !u.breaks && Number(u.qty) === 0) {
          const { ready: _r, ...rest } = u;
          await store.putAction({ ...a, options: { ...a.options, roll: { ...r, uses: { ...rest, qty: RANGED_DAMAGE_USES.qty, breaks: RANGED_DAMAGE_USES.breaks } } } }, cs);
          pages.add(n.id);
        }
      }
      // Ammunition: its Break chance says when it is rolled now.
      const bc = fields.get("break_chance");
      if (bc && bc.options.tooltip === AMMO_BREAK_HELP_78) { await store.putField({ ...bc, options: { ...bc.options, tooltip: AMMO_BREAK_HELP } }, cs); pages.add(n.id); }
    }
  });
  // Every arrow is Arrow ammunition that breaks 10% of the time, every bow fires Arrows, and items given to several
  // people that were made once per person become one item (see ../itemCleanup).
  await store.run(async (cs) => {
    const fixed = await fixArrowsAndBows(store, cs, AMMO_BREAK_HELP);
    const merged = await mergeDuplicateItems(store, cs);
    if (fixed.arrows || fixed.bows || merged.length) {
      console.log(`[agnostic] ${store.scope.kind}:${store.scope.id}: ${fixed.arrows} arrows and ${fixed.bows} bows set to Arrow; ${merged.length} duplicate items swapped${merged.length ? `: ${merged.join("; ")}` : ""}`);
    }
  });
  for (const id of Array.from(pages)) {
    const n = store.notes.get(id);
    if (!n) continue;
    await editPage(n, (_doc, frag) => {
      for (const tipEl of findAll(frag, (e) => e.nodeName === "agTip")) {
        const text = String(tipEl.getAttribute("text") ?? "");
        if (text === RANGED_HELP_78) tipEl.setAttribute("text", RANGED_HELP);
        if (text === AMMO_HELP_78) tipEl.setAttribute("text", AMMO_HELP);
      }
    });
  }
}

/**
 * Level 80: a container weighs what is in it.
 *
 * A Backpack with eight pounds of rope and torches in it weighed its own two
 * pounds, so nothing in it counted toward its owner's Weight carried. Now
 * its total weight is itself plus its contents. Its help says so, and how to
 * open it in an inventory and move things in and out.
 */
async function upgrade80(store: ScopeStore) {
  const pages = new Set<string>();
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      const fields = store.fieldsByNote.get(n.id);
      const total = fields?.get("total_weight");
      if (!total || !fields?.get("stored")) continue;
      if (String(total.formula ?? "").replace(/\s+/g, "") === "weight*qty") {
        await store.putField({ ...total, formula: CONTAINER_TOTAL_WEIGHT }, cs);
      }
      pages.add(n.id);
    }
  });
  for (const id of Array.from(pages)) {
    const n = store.notes.get(id);
    if (!n) continue;
    await editPage(n, (_doc, frag) => {
      for (const tipEl of findAll(frag, (e) => e.nodeName === "agTip")) {
        if (String(tipEl.getAttribute("text") ?? "") === CONTAINER_HELP_79) tipEl.setAttribute("text", CONTAINER_HELP);
      }
    });
  }
}

/**
 * Level 81: skills added to a sheet count toward its picks.
 *
 * The three counts behind the picks line (how many skills sit at +2, at +4 and
 * at -2) named the ready-made skills one by one, so Alchemy, Orb Hunting,
 * Blacksmithing, Rune Making and any skill of the GM's own never counted: a
 * player who put Alchemy at +2 was still told to pick five at +2. They count
 * every skill on the sheet now, whenever it was added.
 */
async function upgrade81(store: ScopeStore) {
  const squash = (f: string | null | undefined) => String(f ?? "").replace(/\s+/g, "");
  const { plus, best, worst } = SKILL_PICKS;
  const counts: Array<[string, number]> = [["skill_plus", plus.value], ["skill_best", best.value], ["skill_worst", worst.value]];
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      const fields = store.fieldsByNote.get(n.id);
      if (!fields) continue;
      for (const [key, v] of counts) {
        const f = fields.get(key);
        if (f && f.type === "formula" && squash(f.formula) === squash(pickedByName(v))) await store.putField({ ...f, formula: picked(v) }, cs);
      }
    }
  });
}

/**
 * Level 82: a weapon's Attack adds its wielder's attribute.
 *
 * Which one is read off the weapon's kind: one-handed Finesse, two-handed
 * Might, one-handed ranged Finesse, two-handed ranged Will. Every weapon gets
 * an "Attack adds" value saying which (shown under its stats), its Attack roll
 * adds that attribute of whoever holds it, and every weapon is tied to the kind
 * its box names, which is what the value reads.
 */
async function upgrade82(store: ScopeStore) {
  const weapons = Array.from(store.notes.values())
    .filter((n) => n.type === "item" && store.fieldsByNote.get(n.id)?.get(WEAPON_TYPE_FIELD))
    // Templates first, so a weapon made from one can point at the template's value.
    .sort((a, b) => Number(b.isTemplate) - Number(a.isTemplate));
  await store.run(async (cs) => {
    for (const n of weapons) {
      const fields = store.fieldsByNote.get(n.id)!;
      if (!fields.get(WEAPON_ATTACK_ATTR_FIELD)) {
        const order = Math.max(0, ...Array.from(fields.values()).map((f) => f.sortOrder)) + 1;
        const fromTemplate = n.templateId ? store.fieldsByNote.get(n.templateId)?.get(WEAPON_ATTACK_ATTR_FIELD) : undefined;
        await store.putField({
          id: randomUUID(), noteId: n.id, key: WEAPON_ATTACK_ATTR_FIELD, label: WEAPON_ATTACK_ATTR_LABEL, type: "formula", value: null,
          formula: weaponAttackAttrFormula(), options: { resultType: "text", tooltip: WEAPON_ATTACK_ATTR_HELP },
          acl: { view: "inherit", edit: "inherit" }, sortOrder: order, templateFieldId: fromTemplate?.id ?? null,
        }, cs);
      }
      const attack = store.actionsOf(n.id).find((a) => a.options?.roll && /^attack$/i.test(a.name.trim()));
      const roll = attack?.options?.roll;
      if (attack && roll && !roll.addFrom) {
        await store.putAction({ ...attack, options: { ...attack.options, roll: { ...roll, addFrom: WEAPON_ATTACK_ATTR_FIELD } } }, cs);
      }
      if (!n.isTemplate) await applyWeaponType(store, n.id, cs);
    }
  });
  // The line under the weapon's stats saying which attribute it adds.
  for (const n of weapons) {
    await editPage(n, (_doc, frag) => {
      if (findAll(frag, (e) => e.nodeName === "paragraph" && textOf(e).includes("ATTACK ADDS")).length) return;
      const stats = findAll(frag, (e) => e.nodeName === "paragraph" && textOf(e).includes("ACCURACY"))[0];
      if (!stats) return;
      const parent = stats.parent as Y.XmlElement | Y.XmlFragment;
      insertNodes(parent, parent.toArray().indexOf(stats) + 1, [attackAttrLine()]);
    });
  }
}

/**
 * The GM's word for particular weapons, over whatever the logic would say:
 * the shield Austin carries is held in two hands, the spear Andrew carries
 * in one. "Austin" is the character's name or the name of the player whose
 * character it is.
 */
const HANDEDNESS_ASKED: Array<{ who: RegExp; item: RegExp; hands: WeaponHandedness }> = [
  { who: /\baustin\b/i, item: /shield|buckler/i, hands: "Two-handed" },
  { who: /\bandrew\b/i, item: /spear/i, hands: "One-handed" },
];

/** The character (or NPC, or beast) carrying an item, through any bags it's in. */
function carrierOf(store: ScopeStore, itemId: string, depth = 0): AgNote | null {
  if (depth > 6) return null;
  for (const l of store.linksOf(itemId)) {
    const mine = l.fromNoteId === itemId ? l.label : l.toNoteId === itemId ? l.reverseLabel : "";
    if (mine !== "owner" && mine !== "container") continue;
    const other = store.notes.get(l.fromNoteId === itemId ? l.toNoteId : l.fromNoteId);
    if (!other || other.isTemplate) continue;
    if (other.type === "character" || other.type === "npc" || other.type === "beast") return other;
    const up = carrierOf(store, other.id, depth + 1);
    if (up) return up;
  }
  return null;
}

/**
 * Level 83: every weapon says how it's held again.
 *
 * The Handedness box went when kinds of weapon became sheets of their own,
 * and with it the one place a weapon said whether it took one hand or two.
 * It's back on every weapon (One-handed, Two-handed, One-handed ranged,
 * Two-handed ranged), and it's what the Attack roll reads.
 *
 * Filled in by what's known about each weapon (see guessHandedness): the old
 * handedness words where its kind still carries them, then its name, then
 * whether it fires ammunition. Kinds that only had the starting values get
 * the same logic, so picking one later fills a weapon in properly.
 */
async function upgrade83(store: ScopeStore) {
  const fieldsOf = (id: string) => store.fieldsByNote.get(id);
  const str = (v: unknown) => String(v ?? "").trim();
  const isWeapon = (n: AgNote) => n.type === "item" && !!fieldsOf(n.id)?.get(WEAPON_TYPE_FIELD);
  const firesAmmo = (n: AgNote) => !!fieldsOf(n.id)?.get("ammo_type") || str(fieldsOf(n.id)?.get("item_type")?.value).toLowerCase() === "ranged weapon";
  const kindInfo = (k: AgNote | null) => k ? { name: k.name, reach: fieldsOf(k.id)?.get(WEAPON_REACH_FIELD)?.value, hands: fieldsOf(k.id)?.get(WEAPON_HANDS_FIELD)?.value } : null;

  // Who's who: a character's own name, and its players' names.
  const users = new Map<string, string>();
  const people = Array.from(store.notes.values()).filter((n) => !n.isTemplate && (n.type === "character" || n.type === "npc" || n.type === "beast"));
  const ownerIds = Array.from(new Set(people.flatMap((n) => n.ownerIds ?? [])));
  if (ownerIds.length) {
    try {
      const { storage } = await import("../../storage");
      for (const id of ownerIds) {
        const u = await storage.getUser(id).catch(() => undefined);
        if (u) users.set(id, `${u.name ?? ""} ${u.username ?? ""}`);
      }
    } catch { /* no player names: characters' own names still count */ }
  }
  const namesOf = (n: AgNote) => [n.name, ...(n.ownerIds ?? []).map((id) => users.get(id) ?? "")].join(" | ");

  // Every weapon's answer, worked out against its kind as it is now.
  const weapons = Array.from(store.notes.values()).filter(isWeapon)
    .sort((a, b) => Number(b.isTemplate) - Number(a.isTemplate));
  const answer = new Map<string, WeaponHandedness>();
  const asked: string[] = [];
  for (const w of weapons) {
    const kind = w.isTemplate ? null : kindOf(store, w.id);
    let h = guessHandedness({ names: [w.name, kind?.name], ranged: firesAmmo(w), kind: kindInfo(kind) });
    const carrier = w.isTemplate ? null : carrierOf(store, w.id);
    if (carrier) {
      const said = HANDEDNESS_ASKED.find((x) => x.item.test(w.name) && x.who.test(namesOf(carrier)));
      if (said) { h = said.hands; asked.push(`${carrier.name}'s ${w.name}: ${h}`); }
    }
    answer.set(w.id, h);
  }
  // Shields and spears asked about that aren't weapon sheets: said, so it's known.
  for (const n of Array.from(store.notes.values())) {
    if (n.isTemplate || n.type !== "item" || isWeapon(n)) continue;
    const carrier = carrierOf(store, n.id);
    if (carrier && HANDEDNESS_ASKED.some((x) => x.item.test(n.name) && x.who.test(namesOf(carrier)))) {
      console.log(`[agnostic] CA kit: ${carrier.name}'s ${n.name} isn't a weapon sheet, so it has no Handedness to set`);
    }
  }

  await store.run(async (cs) => {
    // Kinds still on their starting values get the same logic.
    for (const k of Array.from(store.notes.values()).filter((n) => n.type === "weapon_type" && !n.isTemplate)) {
      const info = kindInfo(k)!;
      const ranged = str(info.reach) === "Ranged" || weaponsOfKind(store, k.id).some(firesAmmo);
      const want = reachAndHandsOf(guessHandedness({ names: [k.name], ranged, kind: info }));
      for (const [key, value] of [[WEAPON_REACH_FIELD, want.reach], [WEAPON_HANDS_FIELD, want.hands]] as const) {
        const f = fieldsOf(k.id)?.get(key);
        if (f && str(f.value) !== value) await store.putField({ ...f, value }, cs);
      }
    }
    // Every weapon: the box, filled in, and the Attack adds reading it.
    for (const w of weapons) {
      const fields = fieldsOf(w.id)!;
      const value = answer.get(w.id)!;
      const box = fields.get(WEAPON_HANDEDNESS_FIELD);
      const options = { ...(box?.options ?? {}), choices: [...WEAPON_HANDEDNESS], tooltip: WEAPON_HANDEDNESS_HELP };
      if (box) {
        await store.putField({ ...box, type: "select", label: WEAPON_HANDEDNESS_LABEL, value, formula: null, options }, cs);
      } else {
        const order = Math.max(0, ...Array.from(fields.values()).map((f) => f.sortOrder)) + 1;
        const fromTemplate = w.templateId ? fieldsOf(w.templateId)?.get(WEAPON_HANDEDNESS_FIELD) : undefined;
        await store.putField({
          id: randomUUID(), noteId: w.id, key: WEAPON_HANDEDNESS_FIELD, label: WEAPON_HANDEDNESS_LABEL, type: "select", value, formula: null,
          options, acl: { view: "inherit", edit: "inherit" }, sortOrder: Number.isFinite(order) ? order : 0, templateFieldId: fromTemplate?.id ?? null,
        }, cs);
      }
      const attr = fieldsOf(w.id)?.get(WEAPON_ATTACK_ATTR_FIELD);
      if (attr && attr.formula !== weaponAttackAttrFormula()) await store.putField({ ...attr, formula: weaponAttackAttrFormula() }, cs);
    }
  });

  // The page: Handedness beside Attack adds, under the weapon's stats.
  for (const w of weapons) {
    await editPage(w, (_doc, frag) => {
      // The Attack adds line becomes this one (it may already be: it's the same line again).
      const line = findAll(frag, (e) => e.nodeName === "paragraph" && textOf(e).includes("ATTACK ADDS"))[0];
      if (line) {
        const parent = line.parent as Y.XmlElement | Y.XmlFragment;
        const at = parent.toArray().indexOf(line);
        parent.delete(at, 1);
        insertNodes(parent, at, [attackAttrLine()]);
        return;
      }
      const stats = findAll(frag, (e) => e.nodeName === "paragraph" && textOf(e).includes("ACCURACY"))[0];
      if (!stats) return;
      const parent = stats.parent as Y.XmlElement | Y.XmlFragment;
      insertNodes(parent, parent.toArray().indexOf(stats) + 1, [attackAttrLine()]);
    });
  }
  if (weapons.length) console.log(`[agnostic] CA kit: ${weapons.length} weapon(s) say how they're held again${asked.length ? ` (as asked: ${asked.join("; ")})` : ""}`);
}

// --------------------------------------------------------------------------- level 84
/**
 * Level 84: a shape can share its rank and resources with the creature's
 * other shapes, or keep its own (the default). Every ability gets the box,
 * off, right after its Creature number; nothing shares until it's ticked.
 */
async function upgrade84(store: ScopeStore) {
  let added = 0;
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      if (n.type !== "ability") continue;
      const have = store.fieldsByNote.get(n.id);
      if (!have || have.get(SHIFT_SHARE_KEY)) continue;
      const order = Math.max(0, ...Array.from(have.values()).map((x) => x.sortOrder)) + 1;
      await store.putField({
        id: randomUUID(), noteId: n.id, key: SHIFT_SHARE_KEY, label: SHIFT_SHARE_LABEL, type: "boolean", value: false, formula: null,
        options: { tooltip: SHIFT_SHARE_HELP }, acl: { view: "inherit", edit: "inherit" }, sortOrder: order, templateFieldId: null,
      }, cs);
      added++;
    }
  });
  if (added) console.log(`[agnostic] CA kit: ${added} abilit${added === 1 ? "y" : "ies"} can now share values between shapes`);
}

// --------------------------------------------------------------------------- level 85
/**
 * Level 85: the rank ladder says what ranking up really does now.
 *
 * The ladder behind the ? by Rank was last written onto sheets at level 30,
 * when skill and attribute points still rose with rank, so older sheets
 * still listed them. It is written again everywhere the ladder is the kit's
 * own (the sheet's Rank step reads the kit's thresholds, and the text is one
 * the kit wrote), and the Rank help on each page is put right too.
 */
async function upgrade85(store: ScopeStore) {
  const flat = (x: string | null | undefined) => (x ?? "").replace(/\s+/g, "");
  const kitLadder = flat(RANK_FORMULAS.rank_index);
  const tip = rankTooltip();
  const pages: AgNote[] = [];
  let ladders = 0;
  await store.run(async (cs) => {
    for (const n of Array.from(store.notes.values())) {
      const fields = store.fieldsByNote.get(n.id);
      const rank = fields?.get("rank");
      const ri = fields?.get("rank_index");
      if (!rank || !ri) continue;
      pages.push(n);
      if (flat(ri.formula) !== kitLadder) continue;
      const had = String(rank.options?.tooltip ?? "");
      const kits = !had.trim() || RANK_TOOLTIP_STARTS.some((x) => had.startsWith(x)) || had.includes("| Energy Pool |");
      if (!kits || had === tip) continue;
      await store.putField({ ...rank, options: { ...rank.options, tooltip: tip } }, cs);
      ladders++;
    }
  });
  for (const n of pages) {
    await editPage(n, (_doc, frag) => {
      for (const el of findAll(frag, (e) => e.nodeName === "agTip")) {
        const text = String(el.getAttribute("text") ?? "");
        if (text.startsWith(RANK_HELP_START) && text !== RANK_HELP) el.setAttribute("text", RANK_HELP);
      }
    });
  }
  if (ladders) console.log(`[agnostic] CA kit: the rank ladder is up to date on ${ladders} sheet(s)`);
}

// --------------------------------------------------------------------------- level 86
/**
 * Level 86: an item in someone's inventory is fully theirs, original or copy.
 *
 * Copies already followed the sheets they're on. An original that went
 * straight into an inventory didn't, so the player carrying it couldn't even
 * see it. From now on every item does (syncCopyOwners); this brings the ones
 * already carried up to date once.
 */
async function upgrade86(store: ScopeStore) {
  let n = 0;
  await store.run(async (cs) => {
    for (const note of Array.from(store.notes.values())) {
      if (note.isTemplate || note.copyOf || note.type !== "item") continue;
      const before = [...(note.userIds ?? [])].sort().join(",");
      await syncCopyOwners(store, note.id, cs);
      if ([...(store.notes.get(note.id)?.userIds ?? [])].sort().join(",") !== before) n++;
    }
  });
  if (n) console.log(`[agnostic] CA kit: ${n} item(s) in someone's inventory are now theirs to see`);
}

// --------------------------------------------------------------------------- level 87
/**
 * Level 87: a sheet that has lost every one of its skills gets them back.
 *
 * Every character, NPC and beast starts with skills, so one with none at all
 * has lost them (a template update that dropped what the template no longer
 * had could do it, and no longer can). They come back from the newest saved
 * version of the sheet that still had them, with the numbers it had then;
 * failing that, from the sheet's template, as a new character gets them.
 * Anything still on the sheet is left alone.
 */
async function upgrade87(store: ScopeStore) {
  const PEOPLE = new Set(["character", "npc", "beast"]);
  const lost = Array.from(store.notes.values()).filter((n) =>
    !n.isTemplate && PEOPLE.has(n.type) && !Array.from(store.fieldsByNote.get(n.id)?.values() ?? []).some(isSkillPick));
  for (const n of lost) {
    let from: Parameters<typeof bringBackSkills>[2] | null = null;
    let fromTemplate = false;
    for (const v of await repo.listVersions(n.id)) {
      const got = await repo.getVersion(v.id);
      if (got?.snapshot.fields.some(isSkillPick)) { from = got.snapshot; break; }
    }
    if (!from && n.templateId && store.notes.get(n.templateId)?.isTemplate) {
      const t = await snap.takeSnapshot(store, n.templateId);
      if (t.fields.some(isSkillPick)) { from = t; fromTemplate = true; }
    }
    if (!from) continue;
    const source = from;
    let back = 0;
    await store.run(async (cs) => { back = await bringBackSkills(store, n.id, source, cs, { fromTemplate }); });
    if (back) console.log(`[agnostic] CA kit: ${back} skill(s) are back on ${n.name || "a sheet"} (from ${fromTemplate ? "its template" : "a saved version"})`);
  }
}
