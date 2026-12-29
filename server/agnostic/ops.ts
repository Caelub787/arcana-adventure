// Agnostic mutation handlers. Every op is validated and permission-checked
// here, on the server — the client hiding a control is never what keeps a
// player from changing something.
import { randomUUID } from "crypto";
import type {
  AgAcl, AgAction, AgActionChoice, AgActionOptions, AgActionResult, AgActionStep, AgCampaignSettings, AgRollMods, AgRollSpec, AgComponentDef, AgExportBundle, AgField, AgFieldOptions,
  AgFieldType, AgLayout, AgLink, AgLook, AgModifier, AgNote, AgScope, AgTokenBar, AgValue, AgViewer, AgTableState } from "@shared/agnostic/types";
import { defaultCampaignSettings, isValidKey, slugifyKey, noteDocName, regionDocName, scaleCost, TABLE_FATE_SLOTS, TABLE_TOKEN_SLOTS, TABLE_NOTES_MAX, fateSlotsOf } from "@shared/agnostic/types";
import {
  canEditBody, canEditField, canEditNoteHeader, canRunAction, canViewNote, mayPlayNote, normalizeAcl, normalizeAudience,
} from "@shared/agnostic/acl";
import { FormulaError, interpolate, parseFormula, toFieldValue, asNumber, isTruthy } from "@shared/agnostic/formula";
import { rollDie } from "@shared/agnostic/compute";
import { critOfDice, type Crit } from "@shared/crit";
import { normalizeFolder } from "@shared/agnostic/folders";
import type { AgOp, AgOpResult } from "@shared/agnostic/protocol";
import { getStore, type ChangeSet, type ScopeStore } from "./store";
import { resolveScopeAccess } from "./access";
import { asHolder, formsOfNote, shiftIndexOf, shiftWorld } from "./shift";
import { sameCreature, shiftCarries, shiftSettings, SHIFT_SHARED_KEYS } from "@shared/agnostic/shapeshift";
import * as snap from "./snapshot";
import * as docs from "./docs";
import { copySheet, markAsCopy, syncCopyOwners, syncCopiesOn } from "./copies";
import { withRollRules } from "./rollRules";
import { isRollRule } from "@shared/agnostic/rollTags";
import { afterLinkChange, applySpecies, refreshSpeciesChoices, renameSpeciesOn, membersOf, revokeTrait, speciesGranting } from "./species";
import { SPECIES_FIELD, NO_SPECIES } from "./kits/ca";
import { WEAPON_TYPE_FIELD } from "@shared/agnostic/caSkills";
import { applyWeaponType, refreshWeaponTypeChoices, renameWeaponTypeOn, clearWeaponTypeOn } from "./weaponTypes";
import { syncSkill, syncSkillDefaults, clearSkillFromTemplates } from "./skills";
import { applyCAKit } from "./kits/ca";
import { runCraftOp, CraftError, syncScrolls } from "./crafting";
import { afterSheetMade, afterValueSet } from "./afterEdit";
import { systemOfScope } from "./systemSeed";
import * as repo from "./repo";

export interface HostHooks {
  /** Remove battlemap tokens that stood for a deleted note. */
  deleteTokensForNote(campaignId: string, noteId: string): Promise<void>;
  /** Save a pasted / library image (a data: URL) as a file and return its link. */
  saveImage?(dataUrl: string): Promise<string>;
  /** A sheet's picture changed: its battlemap tokens show the new one for everyone. */
  refreshNoteTokens?(campaignId: string, noteId: string, portrait: string | null): Promise<void>;
  /**
   * A creature changed shape: its tokens on the map, and its place in the
   * fight, now stand for the new sheet (see note.shift).
   */
  swapNoteTokens?(campaignId: string, fromNoteId: string, toNoteId: string, portrait: string | null, name: string, sizes?: { from: string | null; to: string | null }): Promise<void>;
  /** Put a sheet into the campaign's initiative order (or update its place). */
  joinInitiative?(campaignId: string, sheet: { noteId: string; name: string; portrait: string | null }, value: number): Promise<void>;
  /** A line in the campaign's chat — for everyone, or only the GMs (who can act on it there). */
  postChat?(campaignId: string, msg: { sender: string; text: string; audience: "everyone" | "gm" }): Promise<void>;
}

export class OpError extends Error {}
const fail = (msg: string): never => { throw new OpError(msg); };

const FIELD_TYPES: AgFieldType[] = ["number", "text", "boolean", "select", "formula", "dice", "image"];
const MAX_TEXT = 20_000;

function requireGM(viewer: AgViewer) {
  if (!viewer.isGM) fail("Only the GM can do that");
}
function noteOf(store: ScopeStore, id: string): AgNote {
  return store.notes.get(id) ?? fail("That sheet no longer exists");
}
/**
 * The same sheet, as a permission check should see it: whoever plays any form
 * of this creature plays this one too (shapeshifting). Never written back —
 * the borrowed owners belong to the question, not to the sheet.
 */
function playable(store: ScopeStore, note: AgNote): AgNote {
  return asHolder(store, note) ?? note;
}
function fieldOf(store: ScopeStore, id: string): AgField {
  return store.fields.get(id) ?? fail("That field no longer exists");
}

function cleanOptions(raw: unknown): AgFieldOptions {
  const o = (raw && typeof raw === "object" ? raw : {}) as any;
  const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : undefined);
  const out: AgFieldOptions = {};
  if (n(o.min) !== undefined) out.min = o.min;
  if (n(o.max) !== undefined) out.max = o.max;
  if (n(o.step) !== undefined && o.step > 0) out.step = o.step;
  if (n(o.decimals) !== undefined) out.decimals = Math.max(0, Math.min(6, Math.round(o.decimals)));
  if (Array.isArray(o.choices)) out.choices = o.choices.filter((c: unknown) => typeof c === "string").map((c: string) => c.slice(0, 200)).slice(0, 100);
  if (typeof o.color === "string") out.color = o.color.slice(0, 40);
  if (o.resultType === "text" || o.resultType === "number") out.resultType = o.resultType;
  if (o.choiceColors && typeof o.choiceColors === "object") {
    const cc: Record<string, string> = {};
    for (const [k, v] of Object.entries(o.choiceColors).slice(0, 100)) if (typeof v === "string" && /^#[0-9a-f]{3,8}$/i.test(v)) cc[String(k).slice(0, 200)] = v;
    if (Object.keys(cc).length) out.choiceColors = cc;
  }
  if (typeof o.tooltip === "string" && o.tooltip.trim()) out.tooltip = o.tooltip.slice(0, 8000);
  if (typeof o.follows === "string" && isValidKey(o.follows)) out.follows = o.follows;
  if (typeof o.shield === "string" && isValidKey(o.shield)) out.shield = o.shield;
  if (o.isColor === true) out.isColor = true;
  if (typeof o.skillOf === "string" && (o.skillOf === "" || isValidKey(o.skillOf))) out.skillOf = o.skillOf;
  if (typeof o.about === "string" && o.about.trim()) out.about = o.about.slice(0, 500);
  const keys = (v: unknown) => (Array.isArray(v) ? v.filter((k: unknown) => typeof k === "string" && isValidKey(k)).slice(0, 8) : undefined);
  if (keys(o.reads)?.length) out.reads = keys(o.reads);
  if (keys(o.opens)?.length) out.opens = keys(o.opens);
  return out;
}

/** Coerce a value to what the field type stores. */
export function coerceValue(f: Pick<AgField, "type" | "options">, raw: AgValue): AgValue {
  switch (f.type) {
    case "number": {
      if (raw === null || raw === "") return null;
      const v = typeof raw === "number" ? raw : Number(raw);
      if (!Number.isFinite(v)) fail("That's not a number");
      let x = v as number;
      if (typeof f.options.min === "number") x = Math.max(f.options.min, x);
      if (typeof f.options.max === "number") x = Math.min(f.options.max, x);
      return x;
    }
    case "boolean": return raw === true || raw === "true" || raw === 1;
    case "select": {
      const s = raw === null ? "" : String(raw);
      if (s && f.options.choices && !f.options.choices.includes(s)) fail("Not one of the choices");
      return s;
    }
    case "image": {
      const s = raw === null ? "" : String(raw);
      if (s.length > 4096) fail("Image link is too long, upload the image instead");
      if (s && !/^(https?:\/\/|\/|data:image\/)/.test(s)) fail("Not an image link");
      return s;
    }
    case "text": return raw === null ? "" : String(raw).slice(0, MAX_TEXT);
    default: fail("This field's value is calculated");
  }
  return null;
}

function uniqueKey(store: ScopeStore, noteId: string, wanted: string, exceptId?: string): string {
  let key = isValidKey(wanted) ? wanted : slugifyKey(wanted);
  const taken = (k: string) => { const f = store.fieldsByNote.get(noteId)?.get(k); return !!f && f.id !== exceptId; };
  if (!taken(key)) return key;
  for (let i = 2; i < 1000; i++) if (!taken(`${key}_${i}`)) return `${key}_${i}`;
  return `${key}_${randomUUID().slice(0, 4)}`;
}

function cleanLabel(s: unknown, max = 120) {
  const v = String(s ?? "").trim().slice(0, max);
  return v;
}
const labelKey = (s: unknown) => slugifyKey(String(s ?? "")).slice(0, 40);
/** A connection label or a path of them ("ability.holder"). */
const pathKey = (s: unknown) => String(s ?? "").split(".").map((seg) => { const m = /[*+]$/.exec(seg.trim()); const k = labelKey(seg.trim().replace(/[*+]$/, "")); return k && m ? `${k}${m[0]}` : k; }).filter(Boolean).slice(0, 4).join(".");

/** Presentation only — but still bounded: short strings, finite numbers, known keys. */
function cleanLook(raw: unknown): AgLook | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(raw as Record<string, unknown>).slice(0, 40)) {
    if (!/^[a-zA-Z]{1,20}$/.test(k)) continue;
    if (typeof v === "number" && Number.isFinite(v)) out[k] = Math.max(-5000, Math.min(5000, v));
    else if (typeof v === "string") out[k] = v.slice(0, k === "tooltip" ? 8000 : 60);
    else if (typeof v === "boolean") out[k] = v;
  }
  return Object.keys(out).length ? (out as AgLook) : undefined;
}

function cleanTokenBars(raw: unknown): AgTokenBar[] | null {
  if (raw === null) return null;
  if (!Array.isArray(raw)) return null;
  return raw.slice(0, 6).map((b: any) => ({
    id: typeof b?.id === "string" ? b.id.slice(0, 40) : randomUUID().slice(0, 8),
    value: String(b?.value ?? "").slice(0, 200),
    max: b?.max ? String(b.max).slice(0, 200) : undefined,
    color: typeof b?.color === "string" ? b.color.slice(0, 40) : "#16a34a",
    showNumbers: !!b?.showNumbers,
    label: b?.label ? String(b.label).slice(0, 40) : undefined,
    look: cleanLook(b?.look),
  })).filter((b) => b.value);
}

function cleanSteps(raw: unknown): AgActionStep[] {
  if (!Array.isArray(raw)) return [];
  const steps: AgActionStep[] = [];
  const formula = (v: unknown, what: string) => {
    const t = String(v ?? "").slice(0, 500);
    if (t.trim()) { try { parseFormula(t); } catch (e) { fail(`${what}: ${(e as Error).message}`); } }
    return t.trim() || undefined;
  };
  for (const s of raw.slice(0, 30)) {
    const when = formula(s?.when, "“Only if”");
    const before = steps.length;
    if (s?.type === "choose") {
      steps.push({ type: "choose", name: labelKey(s.name || "pick") || "pick", from: String(s.from ?? "").slice(0, 200), filter: formula(s.filter, "Choose filter"), prompt: s.prompt ? String(s.prompt).slice(0, 120) : undefined });
    } else if (s?.type === "remove") {
      steps.push({ type: "remove", target: labelKey(s.target || "self") || "self" });
    } else if (s?.type === "roll") {
      const expr = String(s.expr ?? "").slice(0, 500);
      try { parseFormula(expr); } catch (e) { fail(`Roll "${s.name || "roll"}": ${(e as Error).message}`); }
      steps.push({ type: "roll", name: labelKey(s.name || "r") || "r", expr, label: s.label ? String(s.label).slice(0, 80) : undefined });
    } else if (s?.type === "modify") {
      const value = String(s.value ?? "").slice(0, 500);
      try { parseFormula(value); } catch (e) { fail(`Change value: ${(e as Error).message}`); }
      const op = s.op === "set" || s.op === "add" || s.op === "subtract" ? s.op : "subtract";
      steps.push({ type: "modify", target: String(s.target ?? "").slice(0, 200), op, value });
    } else if (s?.type === "message") {
      steps.push({ type: "message", text: String(s.text ?? "").slice(0, 1000) });
    } else if (s?.type === "stop") {
      steps.push({ type: "stop" });
    } else if (s?.type === "initiative") {
      const expr = String(s.expr ?? "").slice(0, 500) || "1d20";
      try { parseFormula(expr); } catch (e) { fail(`Initiative: ${(e as Error).message}`); }
      steps.push({ type: "initiative", expr, label: s.label ? String(s.label).slice(0, 80) : undefined });
    }
    if (when && steps.length > before) steps[steps.length - 1].when = when;
  }
  return steps;
}

/**
 * The roller's value that a value on this sheet names, by key or by name, and
 * what it's worth: a weapon's "Attack adds" saying Finesse finds the wielder's
 * Finesse.
 */
function namedRollerField(store: ScopeStore, comp: ReturnType<ScopeStore["computer"]>, noteId: string, rollerId: string, fromKey?: string) {
  if (!fromKey) return null;
  const from = store.fieldsByNote.get(noteId)?.get(fromKey);
  const want = from ? String(comp.effOf(from).eff ?? "").trim() : "";
  if (!want) return null;
  const theirs = store.fieldsByNote.get(rollerId);
  const field = theirs?.get(want) ?? theirs?.get(want.toLowerCase().replace(/\s+/g, "_"))
    ?? Array.from(theirs?.values() ?? []).find((f) => f.label.trim().toLowerCase() === want.toLowerCase() && f.type !== "text");
  if (!field) return null;
  return { field, value: asNumber((comp.effOf(field).eff as any) ?? 0) };
}

/** How long after a roll its chat lines (an arrow breaking) are posted, so they land under the roll itself. */
export const CHAT_AFTER_ROLL_MS = 1500;

/** A button's look and its simple roll, bounded and checked like everything else. */
function cleanActionOptions(raw: unknown): AgActionOptions | undefined {
  if (!raw || typeof raw !== "object") return undefined;
  const o = raw as any;
  const out: AgActionOptions = {};
  const formula = (v: unknown, what: string, d: string) => {
    const t = String(v ?? "").slice(0, 500).trim() || d;
    try { parseFormula(t); } catch (e) { fail(`${what}: ${(e as Error).message}`); }
    return t;
  };
  if (o.roll && typeof o.roll === "object") {
    const r = o.roll;
    out.roll = {
      via: pathKey(r.via ?? "") || "",
      count: formula(r.count, "Dice", "1"),
      die: formula(r.die, "Die", "20"),
      add: typeof r.add === "string" && /^[a-z][a-z0-9_]{0,39}$/.test(r.add) ? r.add : "",
      bonus: formula(r.bonus, "Bonus", "0"),
      ...(typeof r.addFrom === "string" && /^[a-z][a-z0-9_]{0,39}$/.test(r.addFrom) ? { addFrom: r.addFrom } : {}),
      costs: (Array.isArray(r.costs) ? r.costs : []).slice(0, 8)
        .filter((c: any) => c && typeof c.key === "string" && /^[a-z][a-z0-9_]{0,39}$/.test(c.key))
        .map((c: any) => ({ key: c.key, amount: formula(c.amount, "Cost", "0") })),
      ...(r.scale && typeof r.scale === "object" && typeof r.scale.pay === "string" && /^[a-z][a-z0-9_]{0,39}$/.test(r.scale.pay)
        ? { scale: { step: formula(r.scale.step, "Damage Die step", "20"), pay: r.scale.pay } } : {}),
      ...(r.uses && typeof r.uses === "object" && typeof r.uses.list === "string" && /^[a-z][a-z0-9_]{0,39}$/.test(r.uses.list)
        ? { uses: {
          list: r.uses.list, match: typeof r.uses.match === "string" && /^[a-z][a-z0-9_]{0,39}$/.test(r.uses.match) ? r.uses.match : "", qty: formula(r.uses.qty, "Uses", "1"),
          ...(typeof r.uses.only === "string" && /^[a-z][a-z0-9_]{0,39}$/.test(r.uses.only) ? { only: r.uses.only } : {}),
          ...(typeof r.uses.breaks === "string" && /^[a-z][a-z0-9_]{0,39}$/.test(r.uses.breaks) ? { breaks: r.uses.breaks } : {}),
          ...(r.uses.ready === true ? { ready: true } : {}),
          ...(typeof r.uses.add === "string" && /^[a-z][a-z0-9_]{0,39}$/.test(r.uses.add) ? { add: r.uses.add } : {}),
        } } : {}),
    };
  }
  if (typeof o.icon === "string" && o.icon.trim()) out.icon = o.icon.trim().slice(0, 120);
  if (typeof o.showName === "boolean") out.showName = o.showName;
  if (typeof o.showIcon === "boolean") out.showIcon = o.showIcon;
  if (typeof o.listed === "boolean") out.listed = o.listed;
  if (typeof o.sortOrder === "number" && Number.isFinite(o.sortOrder)) out.sortOrder = o.sortOrder;
  return Object.keys(out).length ? out : undefined;
}

/** The sheets a "choose" step offers: its connection path, filtered, and only ones this viewer can see. */
function chooseOptions(store: ScopeStore, action: AgAction, step: Extract<AgActionStep, { type: "choose" }>, roots: Record<string, string[]>, viewer: AgViewer, locals: Record<string, any> = {}): string[] {
  const comp = store.computer();
  const path = step.from.replace(/^@/, "").toLowerCase().split(".").filter(Boolean);
  if (!path.length) return [];
  const { noteIds } = comp.targetsOf(action.noteId, [...path, "_"], undefined, roots);
  return noteIds.filter((id) => {
    const n = store.notes.get(id);
    if (!n || !canViewNote(playable(store, n), viewer)) return false;
    if (!step.filter) return true;
    try { return isTruthy(comp.evalIn(id, step.filter, { locals, roots }).value as any); } catch { return false; }
  });
}

function cleanLayout(raw: unknown): AgLayout {
  const l = (raw && typeof raw === "object" ? raw : {}) as any;
  const num = (v: unknown, d: number, lo = -10000, hi = 10000) => (typeof v === "number" && Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : d);
  return {
    width: num(l.width, 300, 20, 4000),
    height: num(l.height, 120, 20, 4000),
    background: typeof l.background === "string" ? l.background.slice(0, 200) : undefined,
    border: typeof l.border === "string" ? l.border.slice(0, 60) : undefined,
    radius: num(l.radius, 8, 0, 200),
    items: Array.isArray(l.items) ? l.items.slice(0, 200).filter((i: any) => i && typeof i.widget === "object" && typeof i.widget.kind === "string").map((i: any) => ({
      id: typeof i.id === "string" ? i.id.slice(0, 40) : randomUUID().slice(0, 8),
      x: num(i.x, 0), y: num(i.y, 0), w: num(i.w, 40, 2), h: num(i.h, 20, 2), z: num(i.z, 0),
      widget: JSON.parse(JSON.stringify(i.widget).slice(0, 20_000)),
      showTo: i.showTo ? normalizeAudience(i.showTo, false) : undefined,
    })) : [],
  };
}

/** The campaign's settings as they stand, or the defaults if none are saved. */
function settingsNow(store: ScopeStore): AgCampaignSettings {
  return store.settings ?? defaultCampaignSettings();
}
/** The Table as it stands. Campaigns made before it existed have none. */
function tableNow(store: ScopeStore): AgTableState {
  return settingsNow(store).table ?? { fate: [], tokens: {} };
}

function cleanSettings(raw: unknown): AgCampaignSettings {
  const d = defaultCampaignSettings();
  const s = (raw && typeof raw === "object" ? raw : {}) as any;
  const t = s.tracker ?? {};
  const strMap = (m: any) => Object.fromEntries(Object.entries(m && typeof m === "object" ? m : {}).filter(([k, v]) => typeof k === "string" && typeof v === "string").slice(0, 500)) as Record<string, string>;
  return {
    tracker: {
      placement: ["top", "left", "right", "bottom"].includes(t.placement) ? t.placement : d.tracker.placement,
      pinned: Array.isArray(t.pinned) ? t.pinned.filter((x: unknown) => typeof x === "string").slice(0, 60) : [],
      cards: Array.isArray(t.cards) && t.cards.length ? t.cards.slice(0, 30).map((c: any) => ({ id: String(c.id ?? randomUUID()).slice(0, 40), name: cleanLabel(c.name, 60) || "Card", layout: cleanLayout(c.layout) })) : d.tracker.cards,
      cardByType: strMap(t.cardByType),
      cardByNote: strMap(t.cardByNote),
      scale: typeof t.scale === "number" ? Math.max(0.4, Math.min(2.5, t.scale)) : 1,
      diceTray: t.diceTray !== false,
    },
    tokenBarsByType: Object.fromEntries(Object.entries(s.tokenBarsByType && typeof s.tokenBarsByType === "object" ? s.tokenBarsByType : d.tokenBarsByType).slice(0, 50).map(([k, v]) => [k.slice(0, 40), cleanTokenBars(v) ?? []])),
    folders: Array.isArray(s.folders)
      ? Array.from(new Set<string>(s.folders.filter((x: unknown) => typeof x === "string").map((x: string) => normalizeFolder(x)).filter(Boolean))).slice(0, 300)
      : [],
    table: cleanTable(s.table),
    assigned: strMap(s.assigned),
  };
}

/** The Table's own state, kept through a settings write like everything else. */
function cleanTable(raw: unknown): AgTableState {
  const t = (raw && typeof raw === "object" ? raw : {}) as any;
  // Stored as a list of lit slots; campaigns from before that stored a count.
  const fate = Array.from({ length: TABLE_FATE_SLOTS }, (_, i) =>
    Array.isArray(t.fate) ? !!t.fate[i] : typeof t.fate === "number" ? i < t.fate : false);
  const notes = typeof t.notes === "string" ? t.notes.slice(0, TABLE_NOTES_MAX) : "";
  const tokens: Record<string, string[]> = {};
  for (const [k, v] of Object.entries(t.tokens && typeof t.tokens === "object" ? t.tokens : {}).slice(0, 200)) {
    if (typeof k !== "string" || !Array.isArray(v)) continue;
    const ids = v.filter((x: unknown) => typeof x === "string").slice(0, TABLE_TOKEN_SLOTS) as string[];
    if (ids.length) tokens[k.slice(0, 60)] = ids;
  }
  return { fate, tokens, notes };
}

function newNote(store: ScopeStore, init: Partial<AgNote>): AgNote {
  const now = Date.now();
  return {
    id: randomUUID(), scope: store.scope.kind, scopeId: store.scope.id, type: "note", isTemplate: false, templateMeta: null,
    templateId: null, templateVersion: null, name: "", portrait: null, ownerIds: [],
    acl: { view: "everyone", edit: "gm" }, bodyAcl: { view: "inherit", edit: "inherit" }, tokenBars: null,
    folder: null, sortOrder: now % 1_000_000_000, docEpoch: 0, createdAt: now, updatedAt: now, ...init,
  };
}

/** Starter fields a blank sheet of a built-in type gets. Templates replace these entirely. */
function starterFields(type: string): Array<Pick<AgField, "key" | "label" | "type" | "value" | "formula">> {
  if (type === "character" || type === "npc") return [
    { key: "hp", label: "HP", type: "number", value: 10, formula: null },
    { key: "hp_max", label: "Max HP", type: "number", value: 10, formula: null },
  ];
  return [];
}

export interface OpContext {
  store: ScopeStore;
  viewer: AgViewer;
  host: HostHooks;
}

/** A copy no one has changed: the same values as its original (how many, and whether it's equipped, aside), the same
 *  picture, and nothing attached to it (no runes) — so more of it can simply join its stack. */
const STACK_NEUTRAL = new Set(["qty", "equipped"]);
function sameAsOriginal(store: ScopeStore, copy: AgNote, original: AgNote, holderId: string): boolean {
  if (copy.name !== original.name || (copy.portrait ?? null) !== (original.portrait ?? null)) return false;
  if (store.linksOf(copy.id).some((l) => !(l.fromNoteId === copy.id && l.toNoteId === holderId))) return false;
  const a = store.fieldsByNote.get(copy.id) ?? new Map(), b = store.fieldsByNote.get(original.id) ?? new Map();
  const keys = new Set([...Array.from(a.keys()), ...Array.from(b.keys())]);
  for (const k of Array.from(keys)) {
    if (STACK_NEUTRAL.has(k)) continue;
    const x = a.get(k), y = b.get(k);
    if (!x || !y || JSON.stringify(x.value ?? null) !== JSON.stringify(y.value ?? null) || (x.formula ?? null) !== (y.formula ?? null)) return false;
  }
  return true;
}

/** "Wolf 3": the next free number among the ones already on the table. */
function nextSpawnName(store: ScopeStore, source: AgNote): string {
  const taken = new Set<number>();
  for (const n of Array.from(store.notes.values())) {
    const m = n.name.match(new RegExp(`^${source.name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")} (\\d+)$`));
    if (m) taken.add(Number(m[1]));
  }
  let i = 1;
  while (taken.has(i)) i++;
  return `${source.name} ${i}`;
}

export async function runOp(ctx: OpContext, body: AgOp): Promise<AgOpResult> {
  const { store, viewer } = ctx;
  switch (body.op) {
    // ------------------------------------------------------------------ notes
    case "note.create": {
      const type = labelKey(body.type) || "note";
      // Notes are everybody's: a player keeps their own, and it is theirs.
      // Everything else a campaign is made of is the GM's to make.
      if (type !== "note" || body.isTemplate) requireGM(viewer);
      const name = cleanLabel(body.name) || "Untitled";
      const hiddenByDefault = (await systemOfScope(store.scope).catch(() => null)) === "ca-agnostic";
      return store.run(async (cs) => {
        if (body.templateId) {
          const t = noteOf(store, body.templateId);
          if (!t.isTemplate) fail("That isn't a template");
          const s = await snap.takeSnapshot(store, t.id);
          const n = await snap.createFromSnapshot(store, s, {
            name, folder: normalizeFolder(body.folder) || null, portrait: body.portrait ?? null,
            ownerIds: viewer.isGM ? (body.ownerIds ?? []).slice(0, 50) : [viewer.userId],
          }, cs, { fromTemplateId: t.id });
          await afterSheetMade(store, n, cs);
          return { noteId: n.id };
        }
        const n = newNote(store, {
          type, name, folder: normalizeFolder(body.folder) || null, portrait: body.portrait ?? null,
          ownerIds: viewer.isGM ? (body.ownerIds ?? []).slice(0, 50) : [viewer.userId],
          isTemplate: !!body.isTemplate, templateMeta: body.isTemplate ? { version: 1 } : null,
          // A template's own permissions are what its sheets start with; the
          // template itself is always GM-only (see acl.ts templateGuard).
          // CA Agnostic: nothing is visible to players until the GM shares it.
          // A player's own note is theirs to write in, and nobody else's to read
          // until they share it.
          acl: viewer.isGM ? { view: hiddenByDefault ? "owners" : "everyone", edit: "gm" } : { view: "owners", edit: "owners" },
        });
        await store.putNote(n, cs);
        let order = 0;
        for (const f of starterFields(type)) {
          await store.putField({ id: randomUUID(), noteId: n.id, ...f, options: {}, acl: { view: "inherit", edit: "inherit" }, sortOrder: order++, templateFieldId: null }, cs);
        }
        await afterSheetMade(store, n, cs);
        return { noteId: n.id };
      });
    }
    case "note.update": {
      const n = noteOf(store, body.id);
      const p = body.patch ?? {};
      // Filing a sheet is tidying, not building: anyone who may rename it may
      // also say which folder it sits in.
      const headerOnly = Object.keys(p).every((k) => k === "name" || k === "portrait" || k === "folder" || k === "sortOrder");
      if (headerOnly ? !canEditNoteHeader(playable(store, n), viewer) : !viewer.isGM) fail("You can't change that");
      return store.run(async (cs) => {
        const note = noteOf(store, body.id);
        let aclChanged = false;
        const wasCalled = note.name;
        if (p.name !== undefined) note.name = cleanLabel(p.name) || note.name;
        if (p.portrait !== undefined) {
          const s = p.portrait ? await storedImage(ctx.host, String(p.portrait)) : null;
          if (s && (s.length > 4096 || !/^(https?:\/\/|\/|data:image\/)/.test(s))) fail("Upload the image instead of pasting it");
          const changed = note.portrait !== s;
          note.portrait = s;
          if (changed && store.scope.kind === "campaign") void ctx.host.refreshNoteTokens?.(store.scope.id, note.id, s).catch(() => {});
        }
        // A folder is a path ("Weapons/Templates"), tidied of stray slashes.
        if (p.folder !== undefined) note.folder = normalizeFolder(cleanLabel(p.folder, 200)) || null;
        if (p.sortOrder !== undefined && Number.isFinite(p.sortOrder)) note.sortOrder = p.sortOrder;
        if (p.type !== undefined) note.type = labelKey(p.type) || note.type;
        if (p.ownerIds !== undefined) { note.ownerIds = (p.ownerIds ?? []).filter((x) => typeof x === "string").slice(0, 50); aclChanged = true; }
        if (p.acl !== undefined) { note.acl = normalizeAcl(p.acl, true, { view: "everyone", edit: "gm" }); aclChanged = true; }
        if (p.bodyAcl !== undefined) { note.bodyAcl = normalizeAcl(p.bodyAcl, true); aclChanged = true; }
        if (p.tokenBars !== undefined) note.tokenBars = cleanTokenBars(p.tokenBars);
        if (p.templateMeta !== undefined && note.isTemplate) {
          note.templateMeta = {
            ...note.templateMeta!,
            ...(p.templateMeta?.description !== undefined ? { description: cleanLabel(p.templateMeta?.description, 500) } : {}),
            ...(p.templateMeta?.playersCanCreate !== undefined ? { playersCanCreate: !!p.templateMeta.playersCanCreate } : {}),
          };
        }
        // A template's window size is every sheet made from it's (for everyone).
        let sizeFollowers: AgNote[] = [];
        if (p.windowSize !== undefined) {
          const w = Number((p.windowSize as any)?.width), h = Number((p.windowSize as any)?.height);
          note.windowSize = p.windowSize && Number.isFinite(w) && Number.isFinite(h) ? { width: Math.round(Math.max(320, Math.min(2400, w))), height: Math.round(Math.max(260, Math.min(2000, h))) } : null;
          if (note.isTemplate) sizeFollowers = Array.from(store.notes.values()).filter((x) => x.templateId === note.id);
        }
        await store.putNote(note, cs, aclChanged);
        for (const x of sizeFollowers) await store.putNote({ ...x, windowSize: note.windowSize ?? null }, cs);
        // Its own copies (items given to it…) are seen by whoever has it.
        if (p.ownerIds !== undefined) { await syncCopiesOn(store, note.id, cs); await syncCopyOwners(store, note.id, cs); }
        // A renamed species: the Species box of everyone who is one says the
        // new name, and the new name is what every box offers. Without this
        // their boxes would hold a name nothing answers to.
        if (note.type === "species" && note.name !== wasCalled) {
          await renameSpeciesOn(store, note.id, note.name, cs);
          await refreshSpeciesChoices(store, cs);
        }
        // Same for a kind of weapon: every weapon of it says the new name, or
        // a trait about that kind quietly stops firing.
        if (note.type === "weapon_type" && note.name !== wasCalled) {
          await renameWeaponTypeOn(store, note.id, note.name, cs);
          await refreshWeaponTypeChoices(store, cs);
        }
        // A renamed skill is renamed on every character that has it, and on
        // its roll button, which the Skills table finds by name.
        if (note.type === "skill" && note.name !== wasCalled) await syncSkill(store, note.id, cs);
        return { ok: true as const };
      });
    }
    case "note.delete": {
      requireGM(viewer);
      return store.run(async (cs) => {
        const going = noteOf(store, body.id);
        // A species is deleted while its members still point at it, so they
        // are turned back into nothing-in-particular here, where that can
        // still be worked out. Afterwards there would be nothing left to say
        // who had been one, and their traits would be stranded.
        if (going.type === "trait") {
          // Deleting the trait takes its connections with it, so the species
          // would stop granting it with nobody left to say what to take off.
          for (const sp of speciesGranting(store, body.id)) await revokeTrait(store, sp.id, body.id, cs);
        }
        if (going.type === "species") {
          for (const m of membersOf(store, body.id)) {
            const f = store.fieldsByNote.get(m.id)?.get(SPECIES_FIELD);
            if (f) await store.putField({ ...f, value: NO_SPECIES }, cs);
            await applySpecies(store, m.id, cs);
          }
        }
        // A kind of weapon: its weapons stop being it while the connection
        // saying which they are still exists to be read.
        if (going.type === "weapon_type") await clearWeaponTypeOn(store, body.id, cs);
        // A deleted skill stops being something a new character starts with.
        // Characters that already have it keep it: it is their number, and a
        // sheet being tidied away is no reason to take it off them.
        if (going.type === "skill") await clearSkillFromTemplates(store, body.id, cs);
        const attached = store.linksOf(body.id).filter((l) => l.toNoteId === body.id).map((l) => l.fromNoteId);
        await store.removeNote(body.id, cs);
        if (going.type === "species") await refreshSpeciesChoices(store, cs);
        if (going.type === "weapon_type") await refreshWeaponTypeChoices(store, cs);
        for (const id of attached) await syncCopyOwners(store, id, cs);
        if (store.scope.kind === "campaign") void ctx.host.deleteTokensForNote(store.scope.id, body.id).catch(() => {}); // map tokens follow; nobody waits on it
        return { ok: true as const };
      });
    }
    case "note.duplicate": {
      requireGM(viewer);
      return store.run(async (cs) => {
        const n = noteOf(store, body.id);
        if (n.copyOf) {
          // Duplicating someone's copy gives a normal sheet (with what's inside it, e.g. an
          // ability's aspects): the GM's, kept where its original is (or with its kind).
          const original = store.notes.get(n.copyOf);
          const folder = original && !original.isTemplate && !original.copyOf ? original.folder : null;
          const dup = await copySheet(store, n.id, cs, { folder, ownerIds: [], asOriginal: true });
          return { noteId: dup.id };
        }
        const s = await snap.takeSnapshot(store, n.id);
        const copy = await snap.createFromSnapshot(store, s, { name: `${n.name} (copy)` }, cs);
        return { noteId: copy.id };
      });
    }
    case "note.shift": {
      // One creature, another shape. Only between forms of the same creature,
      // and only for whoever is playing it (the GM may shift anyone).
      const from = noteOf(store, body.fromId);
      const to = noteOf(store, body.toId);
      if (!sameCreature(shiftWorld(store), from.id, to.id)) fail("Those aren't two forms of the same creature");
      if (!viewer.isGM && !mayPlayNote(playable(store, from), viewer.userId)) fail("That isn't yours to shift");
      // A shape somebody else is already in isn't free to take.
      if (!viewer.isGM && to.ownerIds.length && !to.ownerIds.includes(viewer.userId)) fail(`Somebody else is in ${to.name || "that shape"}`);
      return store.run(async (cs) => {
        // The share of each pool, not the number in it: at 1 of 10 health you
        // come out of a bigger shape at 10 of 100, hurt exactly as badly.
        // Temporary health and energy come along as they are.
        // Two shapes that share their values (see SHIFT_SHARE_KEY) already
        // hold the same numbers: the exact ones go across, not a share.
        const toFields = store.fieldsByNote.get(to.id);
        const ix = shiftIndexOf(store);
        if (ix.shared.has(from.id) && ix.shared.has(to.id)) {
          const fromFields = store.fieldsByNote.get(from.id);
          for (const key of SHIFT_SHARED_KEYS) {
            const a = fromFields?.get(key), b = toFields?.get(key);
            if (a && b && a.type === "number" && b.type === "number" && a.value !== b.value) await store.putField({ ...b, value: a.value }, cs);
          }
        } else for (const c of shiftCarries(store.fieldsByNote.get(from.id), toFields)) {
          const f = toFields?.get(c.key);
          if (f) await store.putField({ ...f, value: c.value }, cs);
        }
        // Whoever was playing the old shape plays the new one, and isn't left
        // holding the old: the creature is in one place at a time.
        const moving = Array.from(new Set([...from.ownerIds, ...(viewer.isGM ? [] : [viewer.userId])]));
        if (moving.length) {
          await store.putNote({ ...to, ownerIds: Array.from(new Set([...to.ownerIds, ...moving])) }, cs, true);
          await store.putNote({ ...from, ownerIds: from.ownerIds.filter((id) => !moving.includes(id)) }, cs, true);
          // What's on each sheet goes with it: the shape's own items, abilities
          // and their aspects follow the sheet's owners, both ways.
          for (const id of [to.id, from.id]) await syncCopiesOn(store, id, cs);
        }
        // Its card on the player tracker is the creature's place, not the
        // shape's, and whoever was playing it is playing the new shape.
        if (store.settings) {
          const next = shiftSettings(store.settings, from.id, to.id);
          if (next) await store.putSettings(next, cs);
        }
        if (store.scope.kind === "campaign") {
          const cid = store.scope.id;
          // Each shape's Size, so the token can stay centred where it stood.
          const sizeOf = (id: string) => { const f = store.fieldsByNote.get(id)?.get("size"); const v = f ? (f.eff ?? f.value) : null; return v == null ? null : String(v); };
          void ctx.host.swapNoteTokens?.(cid, from.id, to.id, to.portrait ?? null, to.name, { from: sizeOf(from.id), to: sizeOf(to.id) }).catch((e) => console.error("[agnostic] shift: map tokens didn't follow", e));
          void ctx.host.postChat?.(cid, { sender: from.name || "Someone", text: `${from.name || "Someone"} shifts into ${to.name || "another shape"}.`, audience: "everyone" }).catch(() => {});
        }
        return { noteId: to.id };
      });
    }
    case "note.spawn": {
      // One of a kind of creature, put on the table. Players put beasts out too
      // (the GM decides who sees the sheet), so this isn't GM-only — but it
      // only ever copies a sheet the viewer can already see.
      const n = noteOf(store, body.id);
      if (!canViewNote(playable(store, n), viewer)) fail("You can't see that sheet");
      return store.run(async (cs) => {
        const s = await snap.takeSnapshot(store, n.id);
        const name = String(body.name ?? "").trim().slice(0, 80) || nextSpawnName(store, n);
        // Marked as one that came off a sheet: the browser leaves it out, so
        // nobody picks up the wounded copy by mistake, and it goes when its
        // token does.
        const copy = await snap.createFromSnapshot(store, s, { name, folder: n.folder, ownerIds: [...n.ownerIds], spawnedFrom: n.id }, cs);
        return { noteId: copy.id };
      });
    }
    case "note.copyFrom": {
      requireGM(viewer);
      const src = body.sourceScope;
      const srcViewer = await resolveScopeAccess(viewer.userId, src);
      if (!srcViewer?.isGM) fail("You can't copy from there");
      const srcStore = await getStore(src);
      const source = srcStore.notes.get(body.sourceNoteId) ?? fail("That sheet no longer exists");
      const s = await snap.takeSnapshot(srcStore, source.id);
      return store.run(async (cs) => {
        const isTemplate = body.asTemplate ?? source.isTemplate;
        const componentIds = srcStore === store ? undefined : await snap.carryComponents(srcStore, store, s, cs);
        const copy = await snap.createFromSnapshot(store, { ...s, note: { ...s.note, isTemplate, templateMeta: isTemplate ? (s.note.templateMeta ?? { version: 1 }) : null, templateId: null, templateVersion: null, ownerIds: [] } }, {}, cs, { componentIds });
        return { noteId: copy.id };
      });
    }
    /**
     * Bring sheets in from somewhere else: the system's admin library, or
     * another campaign of your own.
     *
     * Three promises, in order of how badly breaking them would hurt:
     *
     * It is a copy and nothing else. No template link, no owners, no trace of
     * where it came from — the two campaigns know nothing of each other
     * afterwards, and editing one can never touch the other. That is checked
     * twice: the snapshot copy clears the template link, and the connections
     * are rebuilt only among the sheets that came along, so nothing can end
     * up pointing into another campaign.
     *
     * You can only take from somewhere you run. The source is checked against
     * the asking person's own access, not against anything the browser said.
     *
     * It brings what the sheet holds. An ability without its aspects is a
     * title; a species without its traits is a name.
     */
    case "note.importFrom": {
      requireGM(viewer);
      const src = body.sourceScope;
      const srcViewer = await resolveScopeAccess(viewer.userId, src);
      if (!srcViewer?.isGM) fail("You can't bring anything in from there");
      const srcStore = await getStore(src);
      if (srcStore === store) fail("That's this campaign");
      const asked = (Array.isArray(body.noteIds) ? body.noteIds : []).map(String).filter((id) => srcStore.notes.has(id));
      if (!asked.length) fail("Nothing to bring in");
      // What it holds comes too, unless the caller says otherwise.
      const ids = body.withRelated === false ? asked : snap.relatedTo(srcStore, asked);
      return store.run(async (cs) => {
        const idMap = await snap.copyNotes(srcStore, store, ids, cs);
        const links = await snap.relinkCopies(srcStore, store, idMap, cs);
        return {
          copied: ids.length,
          extra: ids.length - asked.length,
          links,
          noteIds: asked.map((id) => idMap.get(id)).filter(Boolean) as string[],
        };
      });
    }
    case "kit.apply": {
      requireGM(viewer);
      if (body.kit !== "ca") fail("Unknown kit");
      return store.run(async (cs) => {
        try { return await applyCAKit(store, cs, { examples: body.examples !== false }); }
        catch (e) { return fail((e as Error).message); }
      });
    }
    case "note.creatableTemplates": {
      const types = (body.types ?? []).map(labelKey).filter(Boolean);
      const list = Array.from(store.notes.values())
        .filter((n) => n.isTemplate && (!types.length || types.includes(n.type)) && (viewer.isGM || n.templateMeta?.playersCanCreate))
        .map((n) => ({ id: n.id, name: n.name, type: n.type, portrait: n.portrait, description: n.templateMeta?.description ?? null }));
      return { templates: list };
    }
    case "note.createLinked": {
      const host = noteOf(store, body.hostNoteId);
      const listCfg = (await listsOnSheet(store, host)).find((l) => l.label === labelKey(body.label))?.config;
      // A list that only takes existing sheets (a character's items: they're added, not made there).
      if (listCfg?.add?.createNew === false) fail("Nothing new can be made here, add one from the sidebar (drag it here, or Add → pick it)");
      const template = body.templateId ? noteOf(store, body.templateId) : null;
      if (template && !template.isTemplate) fail("That isn't a template");
      if (!viewer.isGM) {
        // Players: only from templates the GM opened up, only onto sheets they can edit.
        if (!template?.templateMeta?.playersCanCreate) fail("Only the GM can add that");
        if (!canEditBody(playable(store, host), viewer) && !playable(store, host).ownerIds.includes(viewer.userId)) fail("You can't add to that sheet");
      }
      const label = labelKey(body.label) || "linked", reverse = labelKey(body.reverseLabel) || "link";
      return store.run(async (cs) => {
        let n: AgNote;
        // A list can say where what it makes is filed — the Wounds list keeps
        // every scratch anybody has taken in one folder rather than loose at
        // the top of the Characters tab with the characters.
        const listFolder = typeof listCfg?.add?.folder === "string" && listCfg.add.folder.trim()
          ? normalizeFolder(listCfg.add.folder.trim().slice(0, 200)) : null;
        const init = { name: cleanLabel(body.name) || template?.name || "New", ownerIds: [...host.ownerIds], folder: listFolder, portrait: template?.portrait ?? null };
        if (template) {
          const s = await snap.takeSnapshot(store, template.id);
          n = await snap.createFromSnapshot(store, s, init, cs, { fromTemplateId: template.id });
        } else {
          n = newNote(store, { ...init, type: labelKey(body.type) || "note" });
          await store.putNote(n, cs);
        }
        await store.putLink({ id: randomUUID(), fromNoteId: n.id, toNoteId: host.id, label: reverse, reverseLabel: label, acl: { view: "inherit", edit: "inherit" }, createdAt: Date.now() }, cs);
        // A list that gives copies: what's made in it is this sheet's own, kept with the other copies.
        if (listCfg?.add?.copy) {
          // The host's players use it; the GM decides who owns (can change) it.
          await markAsCopy(store, n.id, cs, copyFolderOf(listCfg));
          await store.putNote({ ...store.notes.get(n.id)!, ownerIds: [] }, cs, true);
          await syncCopyOwners(store, n.id, cs);
        }
        return { noteId: n.id };
      });
    }
    case "note.attach": {
      const host = noteOf(store, body.hostNoteId);
      const n = noteOf(store, body.noteId);
      if (host.id === n.id) fail("A sheet can't go onto itself");
      // Nor inside something that's inside it (an ability into one of its own sub-abilities).
      const inside = (id: string, seen = new Set<string>()): boolean => store.linksOf(id).some((l) => l.toNoteId === id && !seen.has(l.fromNoteId) && (seen.add(l.fromNoteId), l.fromNoteId === host.id || inside(l.fromNoteId, seen)));
      if (inside(n.id)) fail(`${host.name || "That sheet"} is inside ${n.name || "it"}, it can't also hold it`);
      if (n.isTemplate) fail("Drag a sheet, not a template, make one from it first");
      const fromHost = body.fromNoteId && body.fromNoteId !== host.id ? store.notes.get(body.fromNoteId) : undefined;
      // The GM, or a player putting their own sheet onto their own character (moving it off one of theirs).
      // "Their own" includes what their character carries: an item given to a
      // character is a copy the player uses rather than owns, and so is the
      // backpack it goes into. Without this a player couldn't put their own
      // torch in their own bag.
      const theirs = (x: AgNote) => x.ownerIds.includes(viewer.userId) || (x.userIds ?? []).includes(viewer.userId);
      if (!viewer.isGM && !(theirs(n) && theirs(host) && (!fromHost || theirs(fromHost)))) fail("Only the GM can do that");
      // The host's lists say where that kind of sheet goes (its page, and its sections) — the
      // one named when picked from a list's Add, else the one that takes this kind of sheet.
      const lists = await listsOnSheet(store, host);
      const wanted = body.label ? labelKey(body.label) : "";
      const list = wanted ? lists.find((l) => l.label === wanted) ?? (viewer.isGM && body.reverseLabel ? { label: wanted, config: { add: { reverse: body.reverseLabel } } } : undefined)
        : lists.find((l) => !l.label.includes(".") && Array.isArray(l.config?.add?.types) && l.config.add.types.includes(n.type));
      if (!list) fail(`${host.name || "That sheet"} has no list for ${n.type} sheets`);
      const label = labelKey(list!.label), reverse = labelKey(list!.config?.add?.reverse) || "owner";
      // An item from the library going into an item somebody carries (a backpack
      // on a character) goes in as a copy, as it would onto the character: the
      // library keeps the original.
      const copies = !!list!.config?.add?.copy || (host.type === "item" && n.type === "item" && !!host.copyOf && !n.copyOf && !fromHost);
      return store.run(async (cs) => {
        const already = store.linksOf(n.id).some((l) => (l.fromNoteId === n.id && l.toNoteId === host.id && l.label === reverse) || (l.toNoteId === n.id && l.fromNoteId === host.id && l.label === label));
        if (already) return { ok: true as const, label, already: true };
        let item = n;
        let how: "linked" | "copied" | "moved" = "linked";
        if (fromHost) {
          // Dragged from one sheet to another: off that one, onto this one (no new copy).
          const off = store.linksOf(n.id).filter((l) => (l.fromNoteId === n.id && l.toNoteId === fromHost.id) || (l.toNoteId === n.id && l.fromNoteId === fromHost.id));
          for (const l of off) await store.removeLink(l.id, cs);
          how = "moved";
        } else if (n.copyOf) {
          // Someone's copy: it moves here (off the sheets it was on, in this kind of list).
          const from = store.linksOf(n.id).filter((l) => l.fromNoteId === n.id && l.label === reverse && l.toNoteId !== host.id);
          for (const l of from) await store.removeLink(l.id, cs);
          how = from.length ? "moved" : "linked";
        } else if (copies) {
          const qty = body.qty !== undefined ? Math.max(1, Math.min(1_000_000, Math.round(Number(body.qty) || 1))) : 1;
          // Already holding an unchanged copy of it: that stack just grows.
          const stack = store.linksOf(host.id).filter((l) => l.toNoteId === host.id && l.label === reverse).map((l) => store.notes.get(l.fromNoteId))
            .find((x): x is AgNote => !!x && x.copyOf === n.id && sameAsOriginal(store, x, n, host.id));
          const qf = stack ? store.fieldsByNote.get(stack.id)?.get("qty") : undefined;
          if (stack && qf) {
            const now = (typeof qf.value === "number" ? qf.value : 1) + qty;
            await store.putField({ ...qf, value: now }, cs);
            return { ok: true as const, label, how: "stacked" as const, noteId: stack.id, qty: now };
          }
          // An original: this sheet gets its own copy; the original stays as it was.
          item = await copySheet(store, n.id, cs, { folder: copyFolderOf(list!.config), ownerIds: [] });
          how = "copied";
          const q = store.fieldsByNote.get(item.id)?.get("qty");
          if (q && body.qty !== undefined) await store.putField({ ...q, value: qty }, cs);
        }
        await store.putLink({ id: randomUUID(), fromNoteId: item.id, toNoteId: host.id, label: reverse, reverseLabel: label, acl: { view: "inherit", edit: "inherit" }, createdAt: Date.now() }, cs);
        await syncCopyOwners(store, item.id, cs);
        return { ok: true as const, label, how, noteId: item.id };
      });
    }
    case "note.removeLinked": {
      const host = noteOf(store, body.hostNoteId);
      const n = noteOf(store, body.noteId);
      if (!viewer.isGM) {
        const t = n.templateId ? store.notes.get(n.templateId) : undefined;
        // Theirs, or on a sheet of theirs: a wound on their own character
        // written up before it was theirs is still theirs to take off.
        const onTheirs = host.ownerIds.includes(viewer.userId) && store.linksOf(n.id).some((l) => l.fromNoteId === host.id || l.toNoteId === host.id);
        if (!t?.templateMeta?.playersCanCreate || !(n.ownerIds.includes(viewer.userId) || onTheirs)) fail("Only the GM can remove that");
        if (!canEditBody(playable(store, host), viewer) && !playable(store, host).ownerIds.includes(viewer.userId)) fail("You can't change that sheet");
      }
      return store.run(async (cs) => {
        const links = store.linksOf(n.id).filter((l) => l.fromNoteId === host.id || l.toNoteId === host.id);
        if (body.mode === "delete") {
          await store.removeNote(n.id, cs);
          if (store.scope.kind === "campaign") void ctx.host.deleteTokensForNote(store.scope.id, n.id).catch(() => {});
        } else {
          for (const l of links) await store.removeLink(l.id, cs);
          // A copy taken off stays (with its notes) among the copies, for the GM to give again.
          await syncCopyOwners(store, n.id, cs);
        }
        return { ok: true as const };
      });
    }
    case "note.switchTemplate": {
      requireGM(viewer);
      return store.run(async (cs) => {
        const t = body.templateId ? noteOf(store, body.templateId) : null;
        if (t && !t.isTemplate) fail("That isn't a template");
        noteOf(store, body.id);
        const versionId = await snap.switchTemplate(store, body.id, t, viewer.userId, cs);
        return { versionId };
      });
    }

    // ------------------------------------------------------------------ fields
    case "field.create": {
      requireGM(viewer);
      if (!FIELD_TYPES.includes(body.type)) fail("Unknown field type");
      return store.run(async (cs) => {
        const n = noteOf(store, body.noteId);
        const label = cleanLabel(body.label) || "Field";
        const key = uniqueKey(store, n.id, body.key || slugifyKey(label));
        const options = cleanOptions(body.options);
        const f: AgField = {
          id: randomUUID(), noteId: n.id, key, label, type: body.type, value: null,
          formula: body.formula ? String(body.formula).slice(0, 2000) : null, options,
          acl: normalizeAcl(body.acl), sortOrder: store.fieldsOf(n.id).length, templateFieldId: null,
        };
        f.value = body.value !== undefined && body.type !== "formula" && body.type !== "dice"
          ? coerceValue(f, body.value)
          : body.type === "number" ? 0 : body.type === "boolean" ? false : body.type === "formula" || body.type === "dice" ? null : "";
        await store.putField(f, cs);
        return { fieldId: f.id, key: f.key };
      });
    }
    case "field.update": {
      requireGM(viewer);
      return store.run(async (cs) => {
        const f = { ...fieldOf(store, body.id) };
        const p = body.patch ?? {};
        if (p.label !== undefined) f.label = cleanLabel(p.label) || f.label;
        if (p.key !== undefined && p.key !== f.key) f.key = uniqueKey(store, f.noteId, p.key, f.id);
        if (p.type !== undefined) {
          if (!FIELD_TYPES.includes(p.type)) fail("Unknown field type");
          if (p.type !== f.type) {
            f.type = p.type;
            try { f.value = f.type === "formula" || f.type === "dice" ? null : coerceValue(f, f.value); }
            catch { f.value = f.type === "number" ? 0 : f.type === "boolean" ? false : ""; }
          }
        }
        if (p.formula !== undefined) f.formula = p.formula ? String(p.formula).slice(0, 2000) : null;
        if (p.options !== undefined) f.options = cleanOptions(p.options);
        if (p.acl !== undefined) f.acl = normalizeAcl(p.acl);
        if (p.sortOrder !== undefined && Number.isFinite(p.sortOrder)) f.sortOrder = p.sortOrder;
        delete f.eff; delete f.err;
        await store.putField(f, cs);
        return { ok: true as const };
      });
    }
    case "field.set":
    case "field.adjust": {
      const f0 = fieldOf(store, body.id);
      if (!canEditField(f0, playable(store, noteOf(store, f0.noteId)), viewer)) fail("You can't change that value");
      return store.run(async (cs) => {
        const f = { ...fieldOf(store, body.id) };
        if (body.op === "field.adjust") {
          if (f.type !== "number") fail("Only numbers can be adjusted");
          const d = Number(body.delta);
          if (!Number.isFinite(d)) fail("Bad amount");
          f.value = capToMax(store, f, coerceValue(f, asNumber((f.value as number) ?? 0) + await absorb(store, f, d, cs)));
        } else {
          const raw = f.type === "image" && typeof body.value === "string" ? await storedImage(ctx.host, body.value) : body.value;
          f.value = capToMax(store, f, coerceValue(f, raw));
        }
        delete f.eff; delete f.err;
        await store.putField(f, cs);
        await afterValueSet(store, f, cs);
        return { ok: true as const };
      });
    }
    case "field.delete": {
      requireGM(viewer);
      return store.run(async (cs) => { await store.removeField(body.id, cs); return { ok: true as const }; });
    }

    // ------------------------------------------------------------------ skills
    // A skill is three things that have to agree: the number you set, the bonus
    // it works out to with its attribute, and the button that rolls it. They're
    // made together here so they can't drift apart, and so a player can give
    // their own character a skill without being handed field editing.
    case "skill.add": {
      const n = noteOf(store, body.noteId);
      if (!canEditBody(n, viewer) && !n.ownerIds.includes(viewer.userId)) fail("You can't change that sheet");
      const name = cleanLabel(body.name, 60);
      if (!name) fail("A skill needs a name");
      const want = body.key && isValidKey(body.key) ? body.key : slugifyKey(name);
      const fields = store.fieldsByNote.get(n.id);
      if (fields?.get(want) || fields?.get(`${want}_bonus`)) fail(`This sheet already has ${want}`);
      const parent = body.parent && isValidKey(body.parent) && fields?.get(body.parent) ? body.parent : "";
      const about = typeof body.about === "string" ? body.about.slice(0, 500) : "";
      const min = Number.isFinite(body.min) ? Math.round(body.min as number) : 1;
      const max = Number.isFinite(body.max) ? Math.round(body.max as number) : 4;
      const order = Math.max(0, ...Array.from(fields?.values() ?? []).map((f) => f.sortOrder)) + 1;
      return store.run(async (cs) => {
        const base = { noteId: n.id, acl: { view: "inherit", edit: "inherit" } as AgAcl, templateFieldId: null };
        await store.putField({
          // No min / max: a value's limits are applied after items and wounds
          // have had their say, so a ceiling would quietly eat what they add.
          ...base, id: randomUUID(), key: want, label: `${name} pick`, type: "number", value: min, formula: null, sortOrder: order,
          options: { skillOf: parent, ...(about ? { about } : {}), ...(about ? { tooltip: about } : {}) },
        }, cs);
        await store.putField({
          ...base, id: randomUUID(), key: `${want}_bonus`, label: name, type: "formula", value: null,
          formula: parent ? `${parent} + ${want}` : want, sortOrder: order + 1,
          options: { skillOf: parent, ...(about ? { about } : {}), ...(parent ? { reads: [parent] } : {}), opens: [want] },
        }, cs);
        await store.putAction({
          id: randomUUID(), noteId: n.id, name, color: "#78350f", acl: { view: "inherit", edit: "owners" },
          steps: [{ type: "roll", name: "r", expr: `roll(1, 20) + ${want}_bonus`, label: name }],
        }, cs);
        return { ok: true as const, key: want };
      });
    }
    case "skill.remove": {
      const n = noteOf(store, body.noteId);
      if (!canEditBody(n, viewer) && !n.ownerIds.includes(viewer.userId)) fail("You can't change that sheet");
      const fields = store.fieldsByNote.get(n.id);
      const pick = fields?.get(body.key);
      if (!pick || typeof pick.options.skillOf !== "string") return fail("That isn't a skill on this sheet");
      const name = pick.label.replace(/\s+pick$/i, "");
      return store.run(async (cs) => {
        for (const key of [body.key, `${body.key}_bonus`]) { const f = fields?.get(key); if (f) await store.removeField(f.id, cs); }
        for (const a of store.actionsOf(n.id)) if (a.name === name) await store.removeAction(a.id, cs);
        return { ok: true as const };
      });
    }

    // ------------------------------------------------------------------ regions
    case "region.create": {
      requireGM(viewer);
      return store.run(async (cs) => {
        const n = noteOf(store, body.noteId);
        const r = { id: randomUUID(), noteId: n.id, inline: !!body.inline, acl: normalizeAcl(body.acl, true, { view: "gm", edit: "gm" }), label: body.label ? cleanLabel(body.label, 80) : null, templateRegionId: null };
        await store.putRegion(r, cs);
        return { regionId: r.id };
      });
    }
    case "region.update": {
      requireGM(viewer);
      return store.run(async (cs) => {
        const r = store.regions.get(body.id) ?? fail("That block no longer exists");
        const next = { ...r };
        if (body.patch.acl !== undefined) next.acl = normalizeAcl(body.patch.acl);
        if (body.patch.label !== undefined) next.label = body.patch.label ? cleanLabel(body.patch.label, 80) : null;
        await store.putRegion(next, cs);
        cs.aclNotes.add(r.noteId);
        return { ok: true as const };
      });
    }
    case "region.delete": {
      requireGM(viewer);
      return store.run(async (cs) => { await store.removeRegion(body.id, cs); return { ok: true as const }; });
    }

    // ------------------------------------------------------------------ links & modifiers
    case "link.create": {
      requireGM(viewer);
      return store.run(async (cs) => {
        const from = noteOf(store, body.fromNoteId), to = noteOf(store, body.toNoteId);
        if (from.id === to.id) fail("A sheet can't connect to itself");
        const label = labelKey(body.label) || "link", reverseLabel = labelKey(body.reverseLabel) || "linked";
        const dupe = [...Array.from(store.links.values())].find((l) => l.fromNoteId === from.id && l.toNoteId === to.id && l.label === label);
        if (dupe) return { linkId: dupe.id };
        const l: AgLink = { id: randomUUID(), fromNoteId: from.id, toNoteId: to.id, label, reverseLabel, acl: normalizeAcl(body.acl), createdAt: Date.now() };
        await store.putLink(l, cs);
        await syncCopyOwners(store, from.id, cs);
        // A species connection means traits change hands — see ./species.
        await afterLinkChange(store, l, cs);
        return { linkId: l.id };
      });
    }
    case "link.update": {
      requireGM(viewer);
      return store.run(async (cs) => {
        const l = { ...(store.links.get(body.id) ?? fail("That connection no longer exists")) };
        if (body.patch.label !== undefined) l.label = labelKey(body.patch.label) || l.label;
        if (body.patch.reverseLabel !== undefined) l.reverseLabel = labelKey(body.patch.reverseLabel) || l.reverseLabel;
        if (body.patch.acl !== undefined) l.acl = normalizeAcl(body.patch.acl);
        await store.putLink(l, cs);
        return { ok: true as const };
      });
    }
    case "link.delete": {
      requireGM(viewer);
      return store.run(async (cs) => {
        const l = store.links.get(body.id);
        await store.removeLink(body.id, cs);
        if (l) {
          await syncCopyOwners(store, l.fromNoteId, cs);
          // Taking the connection away means the same work as making it,
          // plus naming what left: once the species no longer says it
          // granted that trait, nothing on the character could say so.
          await afterLinkChange(store, l, cs, true);
        }
        return { ok: true as const };
      });
    }
    case "modifier.upsert": {
      requireGM(viewer);
      const m = body.modifier;
      for (const [what, expr] of [["Amount", m.amount], ["Condition", m.condition]] as const) {
        if (expr) { try { parseFormula(expr); } catch (e) { fail(`${what}: ${(e as Error).message}`); } }
      }
      return store.run(async (cs) => {
        noteOf(store, m.noteId);
        const mod: AgModifier = {
          id: m.id && store.modifiers.has(m.id) ? m.id : randomUUID(), noteId: m.noteId,
          via: pathKey(m.via) || "self",
          // A rule about rolls names a kind of roll ("weapon:melee"), not a
          // value, so it must not be put through a field key's tidying.
          targetKey: isRollRule(m.op) ? String(m.targetKey ?? "").trim().slice(0, 80) : labelKey(m.targetKey),
          op: m.op === "multiply" ? "multiply" : isRollRule(m.op) ? (m.op as "adv" | "dis") : "add",
          amount: String(m.amount ?? "0").slice(0, 500), condition: m.condition ? String(m.condition).slice(0, 500) : null,
          label: m.label ? cleanLabel(m.label, 80) : null,
        };
        if (!mod.targetKey) fail(isRollRule(mod.op) ? "Pick which rolls it affects" : "Pick the value to change");
        await store.putModifier(mod, cs);
        return { modifierId: mod.id };
      });
    }
    case "modifier.delete": {
      requireGM(viewer);
      return store.run(async (cs) => { await store.removeModifier(body.id, cs); return { ok: true as const }; });
    }

    // ------------------------------------------------------------------ actions
    case "action.upsert": {
      // Players: their own roll functions (for the hotbar), on a sheet they own.
      if (!viewer.isGM) return store.run((cs) => upsertPlayerFunction(store, viewer, body.action, cs));
      const a = body.action;
      const steps = cleanSteps(a.steps);
      return store.run(async (cs) => {
        noteOf(store, a.noteId);
        // An id is only reused when it belongs to THIS scope — never another campaign's row.
        const existing = a.id ? store.actions.get(a.id) : undefined;
        const action: AgAction = {
          id: existing?.id ?? randomUUID(), noteId: a.noteId, name: cleanLabel(a.name, 80) || "Action", steps,
          acl: a.acl ? normalizeAcl(a.acl) : existing?.acl ?? { view: "inherit", edit: "owners" },
          color: a.color ? String(a.color).slice(0, 40) : existing?.color ?? null,
          options: a.options !== undefined ? cleanActionOptions(a.options) : existing?.options,
        };
        // Still the player's own function after the GM changes it.
        if (existing?.options?.playerMade && action.options) action.options.playerMade = true;
        if (!action.options) delete action.options;
        await store.putAction(action, cs);
        return { actionId: action.id };
      });
    }
    case "action.delete": {
      if (!viewer.isGM) {
        // A player deletes only their own functions.
        const act = store.actions.get(body.id) ?? fail("That button no longer exists");
        const host = noteOf(store, act.noteId);
        if (!act.options?.playerMade || !host.ownerIds.includes(viewer.userId)) fail("Only the GM can delete that");
      }
      return store.run(async (cs) => { await store.removeAction(body.id, cs); return { ok: true as const }; });
    }
    case "action.prepare": {
      // What the presser has to pick before the button can run (its "choose" steps).
      const action = store.actions.get(body.id) ?? fail("That button no longer works, its action was deleted");
      const note = noteOf(store, action.noteId);
      if (!canRunAction(action, playable(store, note), viewer)) fail("You can't use that");
      const targets = (body.targetNoteIds ?? []).filter((id) => store.notes.has(id)).slice(0, 20);
      // @source = the sheet the button is on (so a choose filter can compare against it).
      const roots: Record<string, string[]> = { target: targets, targets, source: [action.noteId] };
      const choices: AgActionChoice[] = [];
      for (const step of action.steps) {
        if (step.type !== "choose") continue;
        const ids = chooseOptions(store, action, step, roots, viewer);
        choices.push({
          name: step.name, prompt: step.prompt || `Choose for “${action.name}”`,
          options: ids.map((id) => { const n = store.notes.get(id)!; return { id, name: n.name || "Untitled", portrait: n.portrait, sub: n.type }; }),
        });
        // Later choices can depend on this one only at run time; offer the full list now.
        roots[step.name] = ids;
      }
      return { choices };
    }
    case "action.run": {
      const action = store.actions.get(body.id) ?? fail("That button no longer works, its action was deleted");
      const note = noteOf(store, action.noteId);
      if (!canRunAction(action, playable(store, note), viewer)) fail("You can't use that");
      const targets = (body.targetNoteIds ?? []).filter((id) => store.notes.has(id)).slice(0, 20);
      // What the person pressing it asked for, plus whatever their traits say
      // about a roll of this kind (see ./rollRules).
      const mods = withRollRules(store, action, cleanMods(body.mods));
      return store.run(async (cs) => {
        const result = await executeAction(store, action, targets, cs, { viewer, choices: body.choices ?? {}, host: ctx.host, mods });
        // Who the roll belongs to: the sheet itself if it's a character/NPC, else the
        // character it hangs off (a sword's owner, an ability's holder) — so the roll
        // lands under that character's player tracker card.
        const roller = personOf(store, note);
        // Lines that aren't rolls (an arrow breaking) go to chat on their own. A moment later, so they land under
        // the roll they came from: that one is posted by the browser once this answer reaches it.
        if (result.chat?.length && store.scope.kind === "campaign") {
          const cid = store.scope.id, lines = result.chat.slice(0, 10), sender = roller?.name ?? note.name;
          setTimeout(() => { for (const text of lines) void ctx.host.postChat?.(cid, { sender, text, audience: "everyone" }).catch(() => {}); }, CHAT_AFTER_ROLL_MS);
        }
        return { result, noteName: note.name, rollerName: roller?.name ?? note.name };
      });
    }

    // ------------------------------------------------------------------ settings & components
    /**
     * Who is playing this sheet.
     *
     * One at a time: the map is keyed by player, so assigning someone takes
     * them off whatever they were on. Playing a sheet also means being able
     * to change it, so it grants edit access — but giving it back does not
     * take that away again, because edit access is its own thing and the GM
     * may well have meant them to keep it.
     */
    case "note.assign": {
      if (store.scope.kind !== "campaign") fail("Playing a sheet belongs to a campaign");
      const userId = String(body.userId ?? viewer.userId);
      if (!viewer.isGM && userId !== viewer.userId) fail("Only the GM says who plays what");
      const assigned = { ...(settingsNow(store).assigned ?? {}) };
      if (!body.noteId) {
        delete assigned[userId];
        return store.run(async (cs) => {
          await store.putSettings({ ...settingsNow(store), assigned }, cs);
          return { ok: true as const };
        });
      }
      const note = noteOf(store, String(body.noteId));
      if (note.isTemplate) fail("A template isn't something to play");
      // Taking up a sheet that isn't yours would be wearing a face that isn't
      // yours, so a player may only pick one they are an owner of — which is
      // what the Assign dialog calls "can change it", and what the GM hands
      // out. Not canEditBody: that reads acl.edit, which is "gm" on anything
      // the GM made, so it would refuse a player their own character. The GM
      // may put anyone on anything.
      if (!viewer.isGM && !note.ownerIds.includes(viewer.userId)) fail("You can only play a sheet you can change");
      assigned[userId] = note.id;
      return store.run(async (cs) => {
        await store.putSettings({ ...settingsNow(store), assigned }, cs);
        if (!note.ownerIds.includes(userId)) {
          await store.putNote({ ...note, ownerIds: [...note.ownerIds, userId] }, cs);
        }
        return { ok: true as const };
      });
    }

    // ---- The Table -----------------------------------------------------
    // Fate is the GM's reckoning of how close the party is to something
    // landing on them, so only they move it. One slot at a time, any of them.
    case "table.fate": {
      requireGM(viewer);
      if (store.scope.kind !== "campaign") fail("The Table belongs to a campaign");
      const slot = Math.round(Number(body.slot));
      if (!(slot >= 0 && slot < TABLE_FATE_SLOTS)) fail("There is no such fate slot");
      const table = tableNow(store);
      const fate = fateSlotsOf(settingsNow(store));
      fate[slot] = !!body.lit;
      return store.run(async (cs) => {
        await store.putSettings({ ...settingsNow(store), table: { ...table, fate } }, cs);
        return { ok: true as const };
      });
    }
    // Handing a token out is the GM's. Spending one is not — that is the
    // whole point of holding it — so table.use is open to whoever plays the
    // character as well.
    case "table.give": {
      requireGM(viewer);
      if (store.scope.kind !== "campaign") fail("The Table belongs to a campaign");
      const userId = String(body.userId);
      const token = noteOf(store, String(body.tokenId));
      if (token.type !== "table_token") fail("Only a table token goes in a token slot");
      const table = tableNow(store);
      const held = table.tokens[userId] ?? [];
      if (held.length >= TABLE_TOKEN_SLOTS) fail("Their token slots are full");
      return store.run(async (cs) => {
        await store.putSettings({
          ...settingsNow(store),
          table: { ...table, tokens: { ...table.tokens, [userId]: [...held, token.id] } },
        }, cs);
        return { ok: true as const };
      });
    }
    case "table.use": {
      if (store.scope.kind !== "campaign") fail("The Table belongs to a campaign");
      const userId = String(body.userId);
      if (!viewer.isGM && userId !== viewer.userId) fail("That isn't your token");
      const table = tableNow(store);
      const held = table.tokens[userId] ?? [];
      const at = held.indexOf(String(body.tokenId));
      if (at < 0) fail("That token has already been used");
      const left = held.filter((_, i) => i !== at);
      return store.run(async (cs) => {
        const tokens = { ...table.tokens };
        if (left.length) tokens[userId] = left; else delete tokens[userId];
        await store.putSettings({ ...settingsNow(store), table: { ...table, tokens } }, cs);
        return { ok: true as const };
      });
    }

    // What the GM has written up for the table to read.
    case "table.notes": {
      requireGM(viewer);
      if (store.scope.kind !== "campaign") fail("The Table belongs to a campaign");
      const text = String(body.text ?? "").slice(0, TABLE_NOTES_MAX);
      return store.run(async (cs) => {
        await store.putSettings({ ...settingsNow(store), table: { ...tableNow(store), notes: text } }, cs);
        return { ok: true as const };
      });
    }

    case "settings.update": {
      requireGM(viewer);
      if (store.scope.kind !== "campaign") fail("Settings belong to a campaign");
      return store.run(async (cs) => {
        const before = store.settings?.tracker.pinned ?? [];
        const next = cleanSettings(body.settings);
        await store.putSettings(next, cs);
        // Putting a sheet on the player tracker shows its card to the whole
        // table, taking it off takes it away again, and redesigning a card
        // changes which of its values are on show. All of that is a change in
        // who may see what, so every sheet involved is sent round afresh.
        for (const id of Array.from(new Set([...before, ...next.tracker.pinned]))) {
          cs.notes.add(id);
          store.fieldsOf(id).forEach((f) => cs.fields.add(f.id));
        }
        return { ok: true as const };
      });
    }
    case "component.upsert": {
      requireGM(viewer);
      const c = body.component;
      return store.run(async (cs) => {
        const comp: AgComponentDef = {
          id: c.id && store.components.has(c.id) ? c.id : randomUUID(), scope: store.scope.kind, scopeId: store.scope.id,
          name: cleanLabel(c.name, 80) || "Component",
          params: (Array.isArray(c.params) ? c.params : []).map(labelKey).filter(Boolean).slice(0, 30),
          layout: cleanLayout(c.layout), updatedAt: Date.now(),
        };
        await store.putComponent(comp, cs);
        return { componentId: comp.id };
      });
    }
    case "component.delete": {
      requireGM(viewer);
      return store.run(async (cs) => { await store.removeComponent(body.id, cs); return { ok: true as const }; });
    }

    // ------------------------------------------------------------------ templates & versions
    case "template.saveVersion": {
      requireGM(viewer);
      return store.run(async (cs) => {
        const t = noteOf(store, body.id);
        if (!t.isTemplate) fail("That isn't a template");
        const version = (t.templateMeta?.version ?? 1) + 1;
        t.templateMeta = { ...t.templateMeta, version, savedAt: Date.now() };
        await store.putNote(t, cs);
        const v = await snap.recordVersion(store, t.id, "template-version", `v${version}${body.label ? `: ${cleanLabel(body.label, 80)}` : ""}`, viewer.userId);
        return { versionId: v.id, version };
      });
    }
    case "template.apply": {
      requireGM(viewer);
      return store.run(async (cs) => {
        const t = noteOf(store, body.templateId);
        if (!t.isTemplate) fail("That isn't a template");
        const ids = body.noteIds.filter((id) => store.notes.get(id)?.templateId === t.id).slice(0, 500);
        for (const id of ids) await snap.applyTemplate(store, t, id, body.mode === "full" ? "full" : "fields", !!body.removeMissing, viewer.userId, cs);
        return { applied: ids.length };
      });
    }
    case "version.list": {
      requireGM(viewer);
      noteOf(store, body.noteId);
      return { versions: await repo.listVersions(body.noteId) };
    }
    case "version.create": {
      requireGM(viewer);
      noteOf(store, body.noteId);
      const v = await snap.recordVersion(store, body.noteId, "manual", body.label ? cleanLabel(body.label, 80) : null, viewer.userId);
      return { versionId: v.id };
    }
    case "version.restore": {
      requireGM(viewer);
      const v = await repo.getVersion(body.versionId) ?? fail("That version no longer exists");
      noteOf(store, v.noteId);
      return store.run(async (cs) => {
        const before = await snap.recordVersion(store, v.noteId, "before-restore", "Before restoring an older version", viewer.userId);
        await snap.restoreSnapshot(store, v.noteId, v.snapshot, cs);
        return { versionId: before.id };
      });
    }

    // ------------------------------------------------------------------ import / export
    case "export": {
      requireGM(viewer);
      const templates = [];
      for (const id of body.templateIds.slice(0, 200)) {
        const n = store.notes.get(id);
        if (!n?.isTemplate) continue;
        templates.push(snap.sanitizeForExport(await snap.takeSnapshot(store, id), !!body.includeGmText));
      }
      const components = body.componentIds.map((id) => store.components.get(id)).filter(Boolean).map((c) => ({ name: c!.name, params: c!.params, layout: c!.layout }));
      const bundle: AgExportBundle = {
        format: "arcana-agnostic", version: 1, exportedAt: Date.now(), templates, components,
        trackerCards: body.includeTracker && store.settings ? store.settings.tracker.cards : undefined,
      };
      return { bundle };
    }
    case "import": {
      requireGM(viewer);
      const b = body.bundle;
      if (!b || b.format !== "arcana-agnostic" || b.version !== 1) fail("That isn't an Arcana Agnostic export");
      return store.run(async (cs) => {
        let templates = 0, components = 0;
        for (const t of (b.templates ?? []).slice(0, 200)) {
          if (!t?.note) continue;
          const s = {
            note: { ...t.note, isTemplate: true, templateMeta: { version: 1, description: t.note.templateMeta?.description }, ownerIds: [], templateId: null, templateVersion: null, name: cleanLabel(t.note.name) || "Imported template" },
            fields: (t.fields ?? []).map((f) => ({ ...f, options: cleanOptions(f.options), acl: normalizeAcl(f.acl) })),
            regions: (t.regions ?? []).map((r) => ({ ...r, acl: normalizeAcl(r.acl) })),
            actions: (t.actions ?? []).map((a) => ({ ...a, steps: cleanSteps(a.steps), acl: normalizeAcl(a.acl), options: cleanActionOptions(a.options) })),
            modifiers: t.modifiers ?? [],
            docs: Object.fromEntries(Object.entries(t.docs ?? {}).filter(([, v]) => typeof v === "string" && v.length < 5_000_000)),
          };
          s.note.acl = normalizeAcl(s.note.acl, true, { view: "everyone", edit: "gm" });
          s.note.bodyAcl = normalizeAcl(s.note.bodyAcl);
          await snap.createFromSnapshot(store, s as any, {}, cs);
          templates++;
        }
        for (const c of (b.components ?? []).slice(0, 200)) {
          await store.putComponent({ id: randomUUID(), scope: store.scope.kind, scopeId: store.scope.id, name: cleanLabel(c.name, 80) || "Component", params: (c.params ?? []).map(labelKey).filter(Boolean), layout: cleanLayout(c.layout), updatedAt: Date.now() }, cs);
          components++;
        }
        if (b.trackerCards?.length && store.settings) {
          const next = cleanSettings({ ...store.settings, tracker: { ...store.settings.tracker, cards: [...store.settings.tracker.cards, ...b.trackerCards.map((c) => ({ ...c, id: randomUUID().slice(0, 8) }))] } });
          await store.putSettings(next, cs);
        }
        return { templates, components };
      });
    }
    case "craft.session": case "craft.close": case "craft.forgePart": case "craft.forgeWeapon": case "craft.forgeQuick":
    case "craft.forgeMold": case "craft.brew": case "craft.experiment": case "craft.resolveExperiment": case "craft.rune":
    case "craft.makeScroll": {
      try { return await runCraftOp(ctx, body); }
      catch (e) { if (e instanceof CraftError) fail(e.message); throw e; }
    }
    case "eval": {
      requireGM(viewer);
      noteOf(store, body.noteId);
      try {
        const r = store.computer().evalIn(body.noteId, body.expr);
        const v = r.value;
        return { value: Array.isArray(v) ? (v.flat(5) as AgValue[]) : (v as AgValue) };
      } catch (e) {
        return { value: null, error: e instanceof FormulaError ? e.message : String(e) };
      }
    }
  }
  fail("Unknown operation");
  return { ok: true };
}

/** A whole image pasted in (a data: URL from the image library or the clipboard) is stored (in the database); a link stays as it is. */
async function storedImage(host: HostHooks, v: string): Promise<string> {
  if (!/^data:image\//.test(v) || !host.saveImage) return v;
  try { return await host.saveImage(v); } catch { fail("Couldn't save that image, try uploading it"); }
  return v;
}

/**
 * A current value that goes up with its maximum (HP with Max HP) can't be
 * raised past it — only its temporary points (Temp HP) go over.
 */
function capToMax(store: ScopeStore, f: AgField, v: AgValue): AgValue {
  if (typeof v !== "number" || !f.options.follows) return v;
  const max = store.fieldsByNote.get(f.noteId)?.get(f.options.follows);
  const m = max ? (max.eff !== undefined ? max.eff : max.value) : undefined;
  return typeof m === "number" && Number.isFinite(m) ? Math.min(v, Math.max(0, m)) : v;
}

/**
 * A loss to a value with temporary points (its "shield", e.g. Temp HP) comes off
 * those first. Returns what's left to change on the value itself.
 */
async function absorb(store: ScopeStore, f: AgField, delta: number, cs: ChangeSet, result?: AgActionResult): Promise<number> {
  if (delta >= 0 || !f.options.shield) return delta;
  const s = store.fieldsByNote.get(f.noteId)?.get(f.options.shield);
  if (!s || s.type !== "number") return delta;
  const have = Math.max(0, asNumber((s.value as any) ?? 0));
  const soak = Math.min(have, -delta);
  if (soak <= 0) return delta;
  const from = s.value;
  const to = coerceValue(s, have - soak);
  await store.putField({ ...s, value: to }, cs);
  result?.changes.push({ noteId: s.noteId, key: s.key, from, to });
  return delta + soak;
}

const isPerson = (n?: AgNote) => !!n && (n.type === "character" || n.type === "npc");
/** The character a sheet stands for: itself, or the character/NPC it hangs off (a sword's owner). */
function personOf(store: ScopeStore, note: AgNote): AgNote | undefined {
  // The nearest character up its connections: a sword's owner, an aspect's ability's holder.
  let level = [note.id];
  const seen = new Set(level);
  for (let depth = 0; depth < 4 && level.length; depth++) {
    const n = store.notes.get(level[0]);
    if (depth === 0 && isPerson(n)) return n;
    const next: string[] = [];
    for (const id of level) {
      for (const l of store.linksOf(id)) {
        if (l.fromNoteId !== id || seen.has(l.toNoteId)) continue;
        const to = store.notes.get(l.toNoteId);
        if (isPerson(to)) return to;
        seen.add(l.toNoteId); next.push(l.toNoteId);
      }
    }
    level = next;
  }
  return undefined;
}

function cleanMods(raw: unknown): AgRollMods {
  const m = (raw && typeof raw === "object" ? raw : {}) as any;
  const bonus = Number(m.bonus), extra = Number(m.extra);
  return {
    mode: m.mode === "adv" || m.mode === "dis" ? m.mode : null, bonus: Number.isFinite(bonus) ? Math.max(-1000, Math.min(1000, Math.round(bonus))) : 0,
    extra: Number.isFinite(extra) ? Math.max(0, Math.min(99, Math.floor(extra))) : 0,
    // Never taken from the client: the server works out where an advantage
    // came from, so nobody can write their own reason into the working.
  };
}
const round2 = (x: number) => Math.round(x * 100) / 100;
const signed = (x: number) => (x < 0 ? `− ${round2(-x)}` : `+ ${round2(x)}`);

/**
 * Roll an expression once, or twice keeping the better/worse (advantage /
 * disadvantage), then add the press's one-off modifier. The working says which.
 */
type Rolled = { total: number; breakdown: string; crit?: Crit };
function rollWithMods(once: () => Rolled, mods: AgRollMods): Rolled {
  let r = once();
  if (mods.mode) {
    const r2 = once();
    const keepSecond = mods.mode === "adv" ? r2.total > r.total : r2.total < r.total;
    const kept = keepSecond ? r2 : r, dropped = keepSecond ? r : r2;
    const from = mods.why?.length ? `: ${mods.why.join(", ")}` : "";
    // A crit is the kept roll's: a natural 20 thrown away under disadvantage isn't one.
    r = { total: kept.total, crit: kept.crit, breakdown: `${kept.breakdown}  (${mods.mode === "adv" ? "advantage" : "disadvantage"}: kept ${round2(kept.total)}, dropped ${round2(dropped.total)}${from})` };
  }
  // Rules that cancelled out changed nothing, but saying so is better than a
  // roll that quietly ignores a trait the character has.
  else if (mods.why?.length) r = { ...r, breakdown: `${r.breakdown}  (${mods.why.join(", ")})` };
  if (mods.bonus) r = { ...r, total: r.total + mods.bonus, breakdown: `${r.breakdown} ${signed(mods.bonus)} temp` };
  return r;
}

/** Roll a step's expression (a lone dice value rolls its own dice so the working shows them). */
function rollExpr(store: ScopeStore, noteId: string, exprIn: string, locals: Record<string, any>, roots: Record<string, string[]>, mods: AgRollMods) {
  const comp = store.computer();
  let expr = exprIn, at = noteId;
  try {
    const node = parseFormula(exprIn);
    if (node.t === "ref") {
      const { noteIds, key } = comp.targetsOf(noteId, node.path, node.abs, roots);
      const f = noteIds.length === 1 ? store.fieldsByNote.get(noteIds[0])?.get(key) : undefined;
      if (f?.type === "dice" && f.formula?.trim()) { expr = f.formula; at = f.noteId; }
    }
  } catch { /* fall through to the plain evaluation, which reports the error */ }
  const r = rollWithMods(() => {
    // Every die thrown, to find the one that decides a crit.
    const dice: Array<{ sides: number; value: number }> = [];
    const die = (sides: number) => { const value = rollDie(sides); dice.push({ sides, value }); return value; };
    const e = comp.evalIn(at, expr, { rollDie: die, locals, roots });
    return { total: asNumber(e.value as any), breakdown: e.breakdown, crit: critOfDice(dice) };
  }, mods);
  return { total: r.total, breakdown: `${r.breakdown} = ${round2(r.total)}`, crit: r.crit };
}

/**
 * A button's simple roll: check and spend its costs on the rolling sheet, then
 * roll the dice and add the value and bonus. Returns false when it couldn't go
 * ahead (nothing to roll with, or not enough to pay).
 */
async function runRollSpec(store: ScopeStore, action: AgAction, spec: AgRollSpec, cs: ChangeSet, result: AgActionResult, locals: Record<string, any>, roots: Record<string, string[]>, mods: AgRollMods): Promise<boolean> {
  const comp = store.computer();
  const me = store.notes.get(action.noteId)!;
  const via = spec.via;
  const rollerId = via ? comp.follow(action.noteId, via)[0] : action.noteId;
  if (!rollerId) { result.messages.push(`${me.name || "This"} isn't connected to anyone to roll it (needs a “${via}”).`); return false; }
  const roller = store.notes.get(rollerId)!;
  const num = (expr: string, d: number) => { try { return asNumber(comp.evalIn(action.noteId, expr || String(d), { locals, roots }).value as any); } catch (e) { result.messages.push(`⚠ ${(e as Error).message}`); return d; } };

  // Damage Die: extra dice bought for this roll, each a step dearer than the last, paid with the other costs.
  const extra = spec.scale ? Math.max(0, Math.min(99, Math.floor(mods.extra ?? 0))) : 0;
  const extraCost = extra ? scaleCost(num(spec.scale!.step, 0), extra) : 0;
  const costList = spec.costs.map((c) => ({ c, f: store.fieldsByNote.get(rollerId)?.get(c.key), amount: num(c.amount, 0) }));
  if (extraCost) {
    const same = costList.find((x) => x.c.key === spec.scale!.pay);
    if (same) same.amount += extraCost;
    else costList.push({ c: { key: spec.scale!.pay, amount: String(extraCost) }, f: store.fieldsByNote.get(rollerId)?.get(spec.scale!.pay), amount: extraCost });
  }
  // Costs: all checked first, so nothing is spent unless everything can be.
  const costs = costList.filter((x) => x.amount !== 0);
  // Ammunition (or anything a roll uses up): enough matching items in the roller's inventory, checked first too.
  let useUp: Array<{ id: string; take: number }> = [];
  let usedName = "";
  /** The piece of ammunition this roll is made with: its bonus is added (an arrow's damage bonus). */
  let firedWith: string | null = null;
  if (spec.uses) {
    const need = Math.max(0, Math.floor(num(spec.uses.qty, 1)));
    const own = spec.uses.match ? store.fieldsByNote.get(action.noteId)?.get(spec.uses.match) : undefined;
    const want = own ? String(comp.effOf(own).eff ?? own.value ?? "").trim().toLowerCase() : "";
    const qtyOf = (id: string) => { const q = store.fieldsByNote.get(id)?.get("qty"); return q ? Math.max(0, Math.floor(asNumber((q.value as any) ?? 0))) : 1; };
    const matches = comp.follow(rollerId, spec.uses.list).filter((id) => {
      if (id === action.noteId || !store.notes.has(id)) return false;
      // Only the ones they have ready (equipped), when the roll says so.
      if (spec.uses!.only) { const on = store.fieldsByNote.get(id)?.get(spec.uses!.only); const v = on ? (comp.effOf(on).eff ?? on.value) : null; if (!(v === true || v === "true" || (typeof v === "number" && v !== 0))) return false; }
      if (!spec.uses!.match) return true;
      const f = store.fieldsByNote.get(id)?.get(spec.uses!.match);
      return !!f && String(comp.effOf(f).eff ?? f.value ?? "").trim().toLowerCase() === want && !!want;
    }).sort((a, b) => qtyOf(a) - qtyOf(b));
    const have = matches.reduce((s, id) => s + qtyOf(id), 0);
    usedName = (own ? String(comp.effOf(own).eff ?? own.value ?? "") : "") || (matches[0] ? store.notes.get(matches[0])!.name : "ammunition");
    const ready = spec.uses.only ? ` ${spec.uses.only.replace(/_/g, " ")}` : "";
    if (need > 0 && have < need) { result.messages.push(have ? `${roller.name} has only ${have} ${usedName}${ready}, ${me.name}'s ${action.name} needs ${need}.` : `${roller.name} has no ${usedName}${ready}${ready ? "" : " left"} for ${me.name}'s ${action.name}.`); return false; }
    // Takes none but needs one there: a bow's Attack needs the right arrow equipped.
    if (spec.uses.ready && !have) { result.messages.push(`${roller.name} has no ${usedName}${ready}${ready ? "" : " left"} for ${me.name}'s ${action.name}.`); return false; }
    firedWith = matches.find((id) => qtyOf(id) > 0) ?? matches[0] ?? null;
    let left = need;
    for (const id of matches) { if (left <= 0) break; const take = Math.min(left, qtyOf(id)); if (take > 0) useUp.push({ id, take }); left -= take; }
  }
  for (const { c, f, amount } of costs) {
    if (!f || f.type === "formula" || f.type === "dice") { result.messages.push(`⚠ ${roller.name} has no “${c.key}” to spend.`); return false; }
    // Temporary points (Temp Energy…) count, and are spent first.
    const temp = f.options.shield ? store.fieldsByNote.get(rollerId)?.get(f.options.shield) : undefined;
    const have = asNumber((comp.effOf(f).eff as any) ?? 0) + (temp ? Math.max(0, asNumber((temp.value as any) ?? 0)) : 0);
    if (have < amount) { result.messages.push(`Not enough ${f.label} for ${action.name}: it needs ${round2(amount)} and ${roller.name} has ${round2(have)}.`); return false; }
  }
  for (const { f, amount } of costs) {
    const cur = store.fieldsByNote.get(rollerId)?.get(f!.key) ?? f!;
    const rest = await absorb(store, cur, -amount, cs, result);
    if (rest === 0) continue;
    const from = cur.value;
    const to = coerceValue(cur, asNumber((from as any) ?? 0) + rest);
    await store.putField({ ...cur, value: to }, cs);
    result.changes.push({ noteId: rollerId, key: cur.key, from, to });
  }

  // Ammunition that can break: each piece fired is only lost when it breaks (its % chance, a d100 rolled per
  // piece). What happened goes to chat as its own line, not into the roll.
  if (spec.uses?.breaks) {
    useUp = useUp.map(({ id, take }) => {
      const f = store.fieldsByNote.get(id)?.get(spec.uses!.breaks!);
      const chance = Math.max(0, Math.min(100, f ? asNumber((comp.effOf(f).eff as any) ?? f.value ?? 0) : 0));
      const name = store.notes.get(id)?.name ?? usedName;
      const q = store.fieldsByNote.get(id)?.get("qty");
      const had = q ? Math.max(0, Math.floor(asNumber((q.value as any) ?? 0))) : 1;
      let lost = 0;
      for (let i = 0; i < take; i++) {
        const d = rollDie(100);
        const breaks = chance > 0 && d <= chance;
        if (breaks) lost++;
        const left = had - lost;
        (result.chat ??= []).push(
          `${roller.name}'s ${name} ${breaks ? "broke" : "held"} (d100: ${d}, breaks on ${round2(chance)} or less). ` +
          `${breaks ? (left > 0 ? `${left} left.` : `That was the last one.`) : `${left} left.`}`,
        );
      }
      return { id, take: lost };
    }).filter((u) => u.take > 0);
  }
  // Used up: each item's quantity goes down, and it leaves the inventory when none are left.
  for (const { id, take } of useUp) {
    const q = store.fieldsByNote.get(id)?.get("qty");
    const rest = (q ? asNumber((q.value as any) ?? 0) : 1) - take;
    if (q && rest > 0) { await store.putField({ ...q, value: rest }, cs); result.changes.push({ noteId: id, key: "qty", from: q.value, to: rest }); }
    else { const was = store.linksOf(id).filter((l) => l.toNoteId === id).map((l) => l.fromNoteId); await store.removeNote(id, cs); for (const o of was) await syncCopyOwners(store, o, cs); }
  }
  const usedTotal = spec.uses?.breaks ? 0 : useUp.reduce((s, u) => s + u.take, 0);
  const count = Math.max(1, Math.min(100, Math.floor(num(spec.count, 1)) + extra));
  const die = Math.max(1, Math.min(1000, Math.floor(num(spec.die, 20))));
  const after = store.computer();
  const addField = spec.add ? store.fieldsByNote.get(rollerId)?.get(spec.add) : undefined;
  const addVal = addField ? asNumber((after.effOf(addField).eff as any) ?? 0) : 0;
  const bonus = num(spec.bonus, 0);
  const r = rollWithMods(() => {
    const dice = Array.from({ length: count }, () => rollDie(die));
    const sum = dice.reduce((a, b) => a + b, 0);
    return { total: sum, breakdown: `${count}d${die} [${dice.join(", ")}]`, crit: critOfDice(dice.map((value) => ({ sides: die, value }))) };
  }, { mode: mods.mode });
  let total = r.total, breakdown = r.breakdown;
  if (addField && addVal) { total += addVal; breakdown += ` ${signed(addVal)} ${addField.label}`; }
  // The roller's value this sheet names: a weapon's Attack adds its wielder's
  // Finesse, Might or Will, whichever its kind calls for.
  const named = namedRollerField(store, after, action.noteId, rollerId, spec.addFrom);
  if (named && named.value) { total += named.value; breakdown += ` ${signed(named.value)} ${named.field.label}`; }
  if (bonus) { total += bonus; breakdown += ` ${signed(bonus)} bonus`; }
  // What the ammunition adds (an arrow's damage bonus), nothing unless it has some.
  const ammoF = spec.uses?.add && firedWith ? store.fieldsByNote.get(firedWith)?.get(spec.uses.add) : undefined;
  const ammoVal = ammoF ? asNumber((after.effOf(ammoF).eff as any) ?? 0) : 0;
  if (ammoVal) { total += ammoVal; breakdown += ` ${signed(ammoVal)} ${store.notes.get(firedWith!)?.name ?? usedName}`; }
  if (mods.bonus) { total += mods.bonus; breakdown += ` ${signed(mods.bonus)} temp`; }
  const spent = [costs.map(({ f, amount }) => `${round2(amount)} ${f!.label}`).join(", ") + (extra ? ` (${extra} extra ${extra === 1 ? "die" : "dice"})` : ""), usedTotal ? `${usedTotal} ${usedName}` : ""].filter(Boolean).join(", ");
  locals.roll = total;
  result.rolls.push({ name: "roll", label: action.name, expr: `${count}d${die}`, total, breakdown: `${breakdown} = ${round2(total)}${spent ? `  · spent ${spent}` : ""}`, ...(r.crit ? { crit: r.crit } : {}) });
  return true;
}

/** Run an action's steps with the GM-authored authority of the action itself. */
async function executeAction(
  store: ScopeStore, action: AgAction, targetNoteIds: string[], cs: ChangeSet,
  run: { viewer: AgViewer; choices: Record<string, string>; host: HostHooks; mods?: AgRollMods },
): Promise<AgActionResult> {
  const result: AgActionResult = { rolls: [], changes: [], messages: [] };
  const locals: Record<string, any> = {};
  const roots: Record<string, string[]> = { target: targetNoteIds, targets: targetNoteIds, source: [action.noteId] };
  const mods: AgRollMods = run.mods ?? {};
  if (action.options?.roll && !(await runRollSpec(store, action, action.options.roll, cs, result, locals, roots, mods))) return result;
  for (const step of action.steps) {
    const comp = store.computer();
    if (!store.notes.has(action.noteId)) break; // the button's own sheet was removed by an earlier step
    if (step.when) {
      let go = false;
      try { go = isTruthy(comp.evalIn(action.noteId, step.when, { locals, roots }).value as any); } catch (e) { result.messages.push(`⚠ ${(e as Error).message}`); }
      if (!go) continue;
    }
    if (step.type === "stop") break;
    if (step.type === "choose") {
      const allowed = chooseOptions(store, action, step, roots, run.viewer, locals);
      const picked = run.choices[step.name];
      if (!allowed.length) { result.messages.push(step.prompt ? `Nothing to choose for “${step.prompt}”.` : "There was nothing to choose."); break; }
      if (!picked || !allowed.includes(picked)) { result.messages.push("Nothing was chosen, so the rest didn't happen."); break; }
      roots[step.name] = [picked];
      continue;
    }
    if (step.type === "remove") {
      const id = step.target === "self" ? action.noteId : roots[step.target]?.[0];
      if (!id || !store.notes.has(id)) { result.messages.push("⚠ Nothing to remove."); continue; }
      const name = store.notes.get(id)!.name;
      await store.removeNote(id, cs);
      if (store.scope.kind === "campaign") void run.host.deleteTokensForNote(store.scope.id, id).catch(() => {});
      result.messages.push(`${name || "A sheet"} was removed.`);
      continue;
    }
    if (step.type === "roll") {
      try {
        const r = rollExpr(store, action.noteId, step.expr, locals, roots, mods);
        locals[step.name] = r.total;
        // A label can name things on the sheet: "{name} hits" → "Fireball hits".
        const label = step.label?.includes("{") ? interpolate(step.label, (e) => store.computer().evalIn(action.noteId, e, { locals, roots }).value) : step.label;
        result.rolls.push({ name: step.name, label: label || action.name, expr: step.expr, total: r.total, breakdown: r.breakdown, ...(r.crit ? { crit: r.crit } : {}) });
      } catch (e) {
        result.messages.push(`⚠ ${step.label || step.name}: ${(e as Error).message}`);
      }
    } else if (step.type === "initiative") {
      try {
        const me = store.notes.get(action.noteId)!;
        const who = personOf(store, me) ?? me;
        const r = rollExpr(store, action.noteId, step.expr || "1d20", locals, roots, mods);
        locals.initiative = r.total;
        const label = step.label || "Initiative";
        result.rolls.push({ name: "initiative", label, expr: step.expr, total: r.total, breakdown: r.breakdown, ...(r.crit ? { crit: r.crit } : {}) });
        if (store.scope.kind === "campaign" && run.host.joinInitiative) {
          await run.host.joinInitiative(store.scope.id, { noteId: who.id, name: who.name || "Untitled", portrait: who.portrait }, Math.round(r.total));
          result.initiative = { noteId: who.id, name: who.name, total: Math.round(r.total) };
        } else {
          result.messages.push("Initiative only works in a campaign.");
        }
      } catch (e) {
        result.messages.push(`⚠ ${step.label || "Initiative"}: ${(e as Error).message}`);
      }
    } else if (step.type === "modify") {
      try {
        // The target can be worked out from the sheet: "@owner.{raise_key}" changes whichever value raise_key names.
        const target = step.target.includes("{") ? interpolate(step.target, (e) => store.computer().evalIn(action.noteId, e, { locals, roots }).value) : step.target;
        const ref = parseFormula(target);
        if (ref.t !== "ref") fail("Change target must be a field");
        const { noteIds, key } = comp.targetsOf(action.noteId, (ref as any).path, (ref as any).abs, roots);
        const amount = asNumber(comp.evalIn(action.noteId, step.value, { locals, roots }).value as any);
        for (const nid of noteIds) {
          const f = store.fieldsByNote.get(nid)?.get(key);
          if (!f || f.type === "formula" || f.type === "dice") { result.messages.push(`⚠ ${store.notes.get(nid)?.name ?? "Sheet"} has no "${key}" value to change`); continue; }
          const from = f.value;
          const base = asNumber((from as any) ?? 0);
          // A loss comes off temporary points first (e.g. Temp HP before HP).
          const change = step.op === "set" ? 0 : await absorb(store, f, step.op === "add" ? amount : -amount, cs, result);
          const to = capToMax(store, f, coerceValue(f, step.op === "set" ? amount : base + change));
          await store.putField({ ...f, value: to }, cs);
          result.changes.push({ noteId: nid, key, from, to });
        }
      } catch (e) {
        result.messages.push(`⚠ ${(e as Error).message}`);
      }
    } else if (step.type === "message") {
      result.messages.push(interpolate(step.text, (expr) => store.computer().evalIn(action.noteId, expr, { locals, roots }).value));
    }
  }
  return result;
}

export { toFieldValue };

/** Every connections list on a sheet (its page and its sections): connection + settings. */
async function listsOnSheet(store: ScopeStore, host: AgNote): Promise<Array<{ label: string; config: any }>> {
  const names = [noteDocName(host.id, host.docEpoch), ...Array.from(store.regions.values()).filter((r) => r.noteId === host.id).map((r) => regionDocName(r.id, host.docEpoch))];
  return (await docs.linkListsOf(names)).map((l) => ({ ...l, label: l.label.split(".").map(labelKey).filter(Boolean).join(".") }));
}
const copyFolderOf = (config: any): string => (typeof config?.add?.copyFolder === "string" && config.add.copyFolder.trim() ? config.add.copyFolder.trim().slice(0, 80) : "Copies");

/**
 * A player's own roll function (for their hotbar): kept on a sheet they own, it
 * only rolls dice and that sheet's own values and spends its own resources — no
 * steps, no other sheets — so it can't change or reveal anything they couldn't
 * already. Numbers, or names of values on that sheet; nothing else is accepted.
 */
async function upsertPlayerFunction(store: ScopeStore, viewer: AgViewer, a: any, cs: ChangeSet) {
  const note = noteOf(store, String(a?.noteId ?? ""));
  if (note.isTemplate || !note.ownerIds.includes(viewer.userId)) fail("You can only make functions on your own sheets");
  const existing = a?.id ? store.actions.get(a.id) : undefined;
  if (existing && (existing.noteId !== note.id || !existing.options?.playerMade)) fail("Only the GM can change that button");
  const own = store.fieldsByNote.get(note.id) ?? new Map<string, AgField>();
  const plain = (v: unknown, what: string, d: string) => {
    const t = String(v ?? "").trim() || d;
    if (/^-?\d{1,6}$/.test(t)) return t;
    if (/^[a-z][a-z0-9_]{0,39}$/.test(t) && own.has(t)) return t;
    return fail(`${what}: use a number or one of this sheet's values`);
  };
  const r = a?.options?.roll ?? {};
  const add = typeof r.add === "string" && r.add ? r.add : "";
  if (add && !own.has(add)) fail("Adds: one of this sheet's values");
  const costs = (Array.isArray(r.costs) ? r.costs : []).slice(0, 8).map((c: any) => {
    const f = own.get(String(c?.key ?? ""));
    if (!f || f.type !== "number") fail("A cost must be one of this sheet's numbers (Energy, Focus…)");
    return { key: f!.key, amount: plain(c.amount, "Cost", "0") };
  });
  const o = a?.options ?? {};
  const options: AgActionOptions = {
    roll: { via: "", count: plain(r.count, "Dice", "1"), die: plain(r.die, "Die", "20"), add, bonus: plain(r.bonus, "Bonus", "0"), costs },
    icon: typeof o.icon === "string" && o.icon.trim() ? o.icon.trim().slice(0, 120) : existing?.options?.icon ?? "die:d20",
    showName: typeof o.showName === "boolean" ? o.showName : existing?.options?.showName ?? true,
    showIcon: typeof o.showIcon === "boolean" ? o.showIcon : existing?.options?.showIcon ?? true,
    listed: typeof o.listed === "boolean" ? o.listed : existing?.options?.listed ?? false,
    sortOrder: typeof o.sortOrder === "number" && Number.isFinite(o.sortOrder) ? o.sortOrder : existing?.options?.sortOrder ?? 100,
    playerMade: true,
  };
  const action: AgAction = {
    id: existing?.id ?? randomUUID(), noteId: note.id, name: cleanLabel(a?.name, 80) || existing?.name || "My roll", steps: [],
    acl: { view: "owners", edit: "owners" },
    color: typeof a?.color === "string" && /^#[0-9a-f]{3,8}$/i.test(a.color) ? a.color : existing?.color ?? "#7c3aed",
    options,
  };
  await store.putAction(action, cs);
  return { actionId: action.id };
}
