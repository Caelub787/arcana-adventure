// Effects: what a sheet does to the sheets it's connected to — a wound's
// −2 Athletics and −5 Speed on its bearer, a ring's +1 DC on its owner while
// equipped, a trait's +1 Might on whoever has it. Each effect is a real change
// to that value (the green / red number beside it).
//
// The job of this screen is to answer three questions at a glance: what is
// being changed, by how much, and when. It used to ask them in one flat row
// of boxes with a dropdown that listed every number on a character — well
// over a hundred on a C.A. sheet, in one alphabetical heap, so finding
// "Might Saving Throw" meant scrolling past forty skills. Now the values are
// sorted into the kinds a person actually thinks in (attributes, saving
// throws, skills, health, defence, movement), the chooser searches, and each
// effect says what the value is now and what it becomes.
import React, { useMemo, useState } from "react";
import { useRemovingShown } from "./safety";
import { Trash2, Activity, ArrowRight, Dices } from "lucide-react";
import type { AgField, AgModifier } from "@shared/agnostic/types";
import { asNumber, formatValue } from "@shared/agnostic/formula";
import { isDcSaveEffect } from "@shared/agnostic/caSkills";
import { isRollRule, ruleChoices, ruleName, type RuleChoice } from "@shared/agnostic/rollTags";
import { useAg, follow, fieldsOf, resolveRef, effOf } from "./hooks";
import { PickField, type SelItem } from "./float";
import { useToast } from "@/hooks/use-toast";

type State = ReturnType<typeof useAg>["state"];

/** The sheet the effects land on (or a character template's values when nothing's connected yet). */
function targetFields(state: State, noteId: string, via: string): { id: string | null; fields: AgField[] } {
  const id = via && via !== "self" ? follow(state, noteId, via)[0] ?? null : noteId;
  if (id) return { id, fields: fieldsOf(state, id) };
  const t = Array.from(state.notes.values()).find((n) => n.isTemplate && (n.type === "character" || n.type === "npc") && fieldsOf(state, n.id).length);
  return { id: null, fields: t ? fieldsOf(state, t.id) : [] };
}

// --------------------------------------------------------------------------- sorting the values
/**
 * The kinds a person thinks in, in the order they are thought of.
 *
 * Worked out from the sheet rather than from a list of C.A. keys, so it
 * sorts another system's sheet as well as it sorts this one: a skill says
 * which attribute it hangs off, so the attributes are whatever the skills
 * point at, and a saving throw is a value named after one. Anything a rule
 * here doesn't recognise lands in Other, which is honest rather than wrong.
 */
export const GROUP_ORDER = ["Attributes", "Saving throws", "Skills", "Health & resources", "Defence", "Movement", "Rank", "Other"] as const;
type Group = typeof GROUP_ORDER[number];

const VITALS = /^(hp|temp_hp|hp_max|energy|temp_energy|usable_energy|focus|focus_max|wounds_count)$/;
const DEFENCE = /^(dc|dc_save_n|armor_dc|init_attr_n|initiative_attr)$/;
const MOVEMENT = /^(speed|fly_speed|swim_speed|climb_speed|burrow_speed)$/;
const RANK = /^(energy_pool|rank_index|to_next_rank|lifespan|absorption_limit)$/;

export function groupOf(f: AgField, attrs: Set<string>): Group {
  if (attrs.has(f.key)) return "Attributes";
  if (/_save$/.test(f.key) && attrs.has(f.key.replace(/_save$/, ""))) return "Saving throws";
  if (f.options?.skillOf) return "Skills";
  if (VITALS.test(f.key)) return "Health & resources";
  if (DEFENCE.test(f.key)) return "Defence";
  if (MOVEMENT.test(f.key)) return "Movement";
  if (RANK.test(f.key)) return "Rank";
  return "Other";
}

/** Every value an effect can land on, sorted into kinds and ready to search. */
export function targetItems(fields: AgField[], targetId: string | null): SelItem[] {
  // A skill names the attribute it hangs off, so the attributes are whatever
  // the skills point at — no list of key names to go stale.
  const attrs = new Set(fields.map((f) => String(f.options?.skillOf ?? "")).filter(Boolean));
  const usable = fields.filter(
    (f) => (f.type === "number" || f.type === "formula") && f.options?.resultType !== "text" && !/_dice$/.test(f.key),
  );
  return usable
    .map((f) => ({ f, g: groupOf(f, attrs) }))
    .sort((a, b) => GROUP_ORDER.indexOf(a.g) - GROUP_ORDER.indexOf(b.g) || a.f.label.localeCompare(b.f.label))
    .map(({ f, g }) => ({
      id: f.key,
      name: f.label,
      group: g,
      // Its key as well as its name, so searching "dc" finds DC and
      // searching "might_save" finds the Might Saving Throw.
      words: `${f.key} ${g}`,
      sub: targetId ? `now ${formatValue(effOf(f))}` : f.key,
      mono: false,
    }));
}

/**
 * What a rule about rolls can be written about: the skills and saving throws
 * of the sheet it lands on, and the kinds of weapon the campaign has.
 */
function rollChoicesFor(fields: AgField[], weaponTypes: { id: string; name: string }[]): RuleChoice[] {
  const attrs = new Set(fields.map((f) => String(f.options?.skillOf ?? "")).filter(Boolean));
  const skills = fields
    .filter((f) => /_bonus$/.test(f.key) && typeof f.options?.skillOf === "string")
    .map((f) => ({ key: f.key.replace(/_bonus$/, ""), name: f.label }))
    .sort((a, b) => a.name.localeCompare(b.name));
  const saves = fields
    .filter((f) => /_save$/.test(f.key) && attrs.has(f.key.replace(/_save$/, "")))
    .map((f) => ({ key: f.key.replace(/_save$/, ""), name: f.label }))
    .sort((a, b) => a.name.localeCompare(b.name));
  return ruleChoices({ weaponTypes, skills, saves });
}

// --------------------------------------------------------------------------- reading an effect
/** "−2", "+1", "×2", or the amount's formula when it isn't a plain number. */
function amountText(state: State, m: AgModifier): { text: string; n: number | null } {
  const raw = m.amount.trim();
  let n: number | null = /^-?\d+(\.\d+)?$/.test(raw) ? Number(raw) : null;
  if (n === null) { const f = resolveRef(state, m.noteId, raw)[0]; if (f) n = asNumber(effOf(f) as any); }
  if (m.op === "multiply") return { text: `×${n ?? raw}`, n };
  if (n === null) return { text: `+ (${raw})`, n };
  return { text: n < 0 ? `−${formatValue(-n)}` : `+${formatValue(n)}`, n };
}

/** A sheet's effects as small chips ("Athletics −2 · Speed −5"). */
export function EffectsList({ noteId, empty }: { noteId: string; empty?: React.ReactNode }) {
  const { state } = useAg();
  // A trait's "defends on" and "initiative on" plumbing is driven by its own
  // dropdowns, not by hand.
  const mods = Array.from(state.modifiers.values()).filter((m) => m.noteId === noteId && !isDcSaveEffect(m) && !isRollRule(m.op));
  if (!mods.length) return <>{empty ?? null}</>;
  const tgt = (m: AgModifier) => targetFields(state, noteId, m.via).fields.find((f) => f.key === m.targetKey);
  return (
    <span className="inline-flex flex-wrap gap-1" data-testid="ag-effects-list">
      {mods.map((m) => {
        const a = amountText(state, m);
        const bad = a.n !== null && (m.op === "multiply" ? a.n < 1 : a.n < 0);
        return (
          <span key={m.id} className={`inline-flex items-center gap-1 h-5 px-1.5 rounded-full border text-[10.5px] ${bad ? "border-red-800/70 text-red-300 bg-red-950/30" : "border-emerald-800/70 text-emerald-300 bg-emerald-950/30"}`}
            title={m.condition ? `Only while: ${m.condition}` : undefined}>
            {tgt(m)?.label ?? m.targetKey} <b className="font-mono">{a.text}</b>{m.condition ? <span className="text-stone-500">*</span> : null}
          </span>
        );
      })}
    </span>
  );
}

export interface EffectsBlockAttrs {
  /** The connection the effects reach ("bearer" on a wound, "owner" on an item, "holder" on a trait). */
  via: string;
  /** Only while this is true on this sheet (e.g. "equipped"); "" = always. */
  condition: string;
}

/** Every effect a sheet has: chips for everyone; the GM adds and changes them here. */
export function EffectsBlock({ noteId, attrs }: { noteId: string; attrs: EffectsBlockAttrs }) {
  const { state, request, realViewer } = useAg();
  const { toast } = useToast();
  const gm = realViewer.isGM;
  const all = Array.from(state.modifiers.values()).filter((m) => m.noteId === noteId && !isDcSaveEffect(m));
  const mods = all.filter((m) => !isRollRule(m.op));
  const rules = all.filter((m) => isRollRule(m.op));
  const target = useMemo(() => targetFields(state, noteId, attrs.via), [state, noteId, attrs.via]);
  const items = useMemo(() => targetItems(target.fields, target.id), [target]);
  // The kinds of weapon this campaign has, so a rule can name one.
  const weaponTypes = useMemo(
    () => Array.from(state.notes.values())
      .filter((n) => n.type === "weapon_type" && !n.isTemplate)
      .sort((a, b) => a.name.localeCompare(b.name))
      .map((n) => ({ id: n.id, name: n.name })),
    [state.notes],
  );
  const rollChoices = useMemo(() => rollChoicesFor(target.fields, weaponTypes), [target, weaponTypes]);
  const byKey = useMemo(() => new Map(items.map((i) => [i.id, i])), [items]);

  const save = (m: Partial<AgModifier> & { id?: string }) => {
    const base = m.id ? state.modifiers.get(m.id)! : { noteId, via: attrs.via || "self", targetKey: "", op: "add" as const, amount: "1", condition: attrs.condition || null, label: state.notes.get(noteId)?.name ?? null };
    request({ op: "modifier.upsert", modifier: { ...base, ...m } }).catch((e: any) => toast({ title: "Couldn't save", description: e.message, variant: "destructive" }));
  };
  const remove = (id: string) => request({ op: "modifier.delete", id }).catch((e: any) => toast({ title: "Couldn't remove it", description: e.message, variant: "destructive" }));
  const who = attrs.via && attrs.via !== "self" ? (target.id ? state.notes.get(target.id)?.name : null) ?? `its ${attrs.via}` : "this sheet";

  // Effects under the same headings the chooser uses, so a trait with eight of
  // them reads as a short list of kinds rather than eight rows of boxes.
  const grouped = useMemo(() => {
    const out = new Map<string, AgModifier[]>();
    for (const m of mods) {
      const g = byKey.get(m.targetKey)?.group ?? "Other";
      (out.get(g) ?? out.set(g, []).get(g)!).push(m);
    }
    return Array.from(out.entries()).sort(
      (a, b) => GROUP_ORDER.indexOf(a[0] as Group) - GROUP_ORDER.indexOf(b[0] as Group),
    );
  }, [mods, byKey]);

  if (!gm) return <div className="py-0.5"><EffectsList noteId={noteId} empty={<span className="text-xs text-stone-500">No effects.</span>} /></div>;
  return (
    <div className="space-y-2" data-testid="ag-effects">
      {!mods.length && (
        <div className="text-xs text-stone-500">
          Nothing yet. Press <b className="text-stone-400">Change a value</b> to make this sheet move one of {who}'s numbers.
        </div>
      )}
      {!!mods.length && <div className="text-[10px] uppercase tracking-wide text-amber-500/80">Values it changes</div>}
      {grouped.map(([group, rows]) => (
        <div key={group} className="space-y-1" data-testid={`ag-effects-group-${group}`}>
          <div className="text-[10px] uppercase tracking-wide text-stone-500">{group}</div>
          {rows.map((m) => (
            <EffectRow key={m.id} m={m} items={items} item={byKey.get(m.targetKey)} state={state}
              onSave={(p) => save({ ...p, id: m.id })} onRemove={() => remove(m.id)} />
          ))}
        </div>
      ))}
      <RollRules rules={rules} choices={rollChoices} who={who}
        onAdd={(targetKey) => save({ targetKey, op: "adv", amount: "0" })}
        onSave={(id, p) => save({ ...p, id })} onRemove={remove} />
      <div className="flex flex-wrap items-center gap-2 pt-0.5">
        <div className="w-56">
          <PickField value="" items={items} placeholder="+ Change a value…" testId="ag-effects-add"
            title={`Which of ${who}'s values does this change?`}
            hint="Search by name, or pick a kind along the top."
            onChange={(targetKey) => targetKey && save({ targetKey })} />
        </div>
        <span className="text-[10px] text-stone-500 inline-flex items-center gap-1">
          <Activity className="h-3 w-3" /> Changes {who}{attrs.condition ? <> while <span className="font-mono">{attrs.condition}</span></> : null}. It shows as the green / red number beside the value.
        </span>
      </div>
    </div>
  );
}

/**
 * One effect, written as a sentence: which value, what it does to it, when.
 *
 * The "now → then" at the end is the part that was missing. An effect is a
 * number in a box until you can see what it does to the number it lands on,
 * and a GM writing +2 Might wants to see 1 become 3 rather than take it on
 * trust.
 */
function EffectRow({ m, items, item, state, onSave, onRemove }: {
  m: AgModifier; items: SelItem[]; item?: SelItem; state: State;
  onSave: (p: Partial<AgModifier>) => void; onRemove: () => void;
}) {
  const num = /^-?\d+(\.\d+)?$/.test(m.amount.trim()) ? Number(m.amount) : null;
  const [text, setText] = useState(m.amount);
  const [focus, setFocus] = useState(false);
  const step = (d: number) => num !== null && onSave({ amount: String(num + d) });
  const removingShown = useRemovingShown();

  // What it does to the value as it stands, when that can be worked out.
  const field = targetFields(state, m.noteId, m.via).fields.find((f) => f.key === m.targetKey);
  const before = field ? asNumber(effOf(field) as any) : null;
  const after = before === null || num === null ? null : (m.op === "multiply" ? before * num : before + num);
  const down = num !== null && (m.op === "multiply" ? num < 1 : num < 0);

  return (
    <div className="flex flex-wrap items-center gap-1.5 rounded border border-stone-800 bg-stone-950/50 px-2 py-1.5" data-testid={`ag-effect-${m.targetKey}`}>
      <div className="w-40 shrink-0">
        <PickField value={m.targetKey} items={items} onChange={(targetKey) => targetKey && onSave({ targetKey })}
          title="Which value does this change?" hint="Search by name, or pick a kind along the top."
          display={m.targetKey} placeholder="pick a value" />
      </div>
      <select value={m.op} onChange={(e) => onSave({ op: e.target.value as AgModifier["op"] })}
        className="h-7 bg-stone-900 border border-stone-700 rounded px-1 text-xs" title="Add to it, or multiply it">
        <option value="add">adds</option>
        <option value="multiply">× times</option>
      </select>
      <span className="inline-flex items-center gap-1">
        <button type="button" onClick={() => step(-1)} disabled={num === null} className="h-7 w-6 rounded border border-stone-700 bg-stone-800 text-stone-300 disabled:opacity-30" title="One less">−</button>
        <input value={focus ? text : m.amount} onFocus={() => { setText(m.amount); setFocus(true); }} onChange={(e) => setText(e.target.value)}
          onBlur={() => { setFocus(false); if (text.trim() && text.trim() !== m.amount) onSave({ amount: text.trim() }); }}
          onKeyDown={(e) => { if (e.key === "Enter") (e.target as HTMLInputElement).blur(); }}
          title="How much. A value's name works here too, so one sheet's number can drive another."
          className={`h-7 w-16 text-center bg-stone-950 border rounded text-xs font-mono ${down ? "border-red-800/60 text-red-300" : "border-emerald-800/60 text-emerald-300"}`}
          data-testid="ag-effect-amount" />
        <button type="button" onClick={() => step(1)} disabled={num === null} className="h-7 w-6 rounded border border-stone-700 bg-stone-800 text-stone-300 disabled:opacity-30" title="One more">+</button>
      </span>
      {after !== null && (
        <span className="inline-flex items-center gap-1 text-[11px] text-stone-500 font-mono" data-testid="ag-effect-preview"
          title={`${item?.name ?? m.targetKey} is ${formatValue(before)} now, and ${formatValue(after)} with this`}>
          {formatValue(before)} <ArrowRight className="h-3 w-3" /> <b className={down ? "text-red-300" : "text-emerald-300"}>{formatValue(after)}</b>
        </span>
      )}
      <input defaultValue={m.condition ?? ""} placeholder="always"
        title="Only while this is true on this sheet, e.g. equipped. Leave it empty for always."
        onBlur={(e) => { const v = e.target.value.trim(); if (v !== (m.condition ?? "")) onSave({ condition: v || null }); }}
        className="h-7 w-24 bg-stone-900 border border-stone-700 rounded px-1.5 text-[11px] font-mono" />
      {removingShown && <button type="button" onClick={onRemove} className="ml-auto h-7 w-7 grid place-items-center text-stone-500 hover:text-red-400" title="Remove this effect"><Trash2 className="h-3.5 w-3.5" /></button>}
    </div>
  );
}

/**
 * Rolls this sheet helps or hinders.
 *
 * Separate from the values above because it is a different kind of thing: an
 * effect changes a number, a rule here changes how a roll is made. Mixing
 * them in one list was the quickest way to write it and the slowest to read.
 *
 * A rule names a kind of roll rather than one button — "any melee weapon",
 * "Athletics", "any saving throw" — so it applies to rolls that don't exist
 * yet, which is what a trait wants. Several rules stack and cancel: two
 * advantages and one disadvantage is still advantage.
 */
function RollRules({ rules, choices, who, onAdd, onSave, onRemove }: {
  rules: AgModifier[]; choices: RuleChoice[]; who: string;
  onAdd: (selector: string) => void;
  onSave: (id: string, patch: Partial<AgModifier>) => void;
  onRemove: (id: string) => void;
}) {
  const removingShown = useRemovingShown();
  const items: SelItem[] = choices.map((c) => ({ id: c.id, name: c.name, group: c.group, words: c.id }));
  return (
    <div className="space-y-1 border-t border-stone-800 pt-2" data-testid="ag-roll-rules">
      <div className="text-[10px] uppercase tracking-wide text-amber-500/80">Rolls it helps or hinders</div>
      {rules.map((m) => (
        <div key={m.id} className="flex flex-wrap items-center gap-1.5 rounded border border-stone-800 bg-stone-950/50 px-2 py-1.5" data-testid={`ag-roll-rule-${m.targetKey}`}>
          <select value={m.op} onChange={(e) => onSave(m.id, { op: e.target.value as AgModifier["op"] })}
            className={`h-7 bg-stone-900 border rounded px-1 text-xs ${m.op === "adv" ? "border-emerald-800/60 text-emerald-300" : "border-red-800/60 text-red-300"}`}>
            <option value="adv">Advantage</option>
            <option value="dis">Disadvantage</option>
          </select>
          <span className="text-[11px] text-stone-500">on</span>
          <div className="w-52">
            <PickField value={m.targetKey} items={items} display={ruleName(m.targetKey, choices)}
              title="Which rolls?" hint="A kind of roll, not one button — so it covers rolls that don't exist yet."
              onChange={(id) => id && onSave(m.id, { targetKey: id })} />
          </div>
          <input defaultValue={m.condition ?? ""} placeholder="always"
            title="Only while this is true on this sheet, e.g. equipped. Leave it empty for always."
            onBlur={(e) => { const v = e.target.value.trim(); if (v !== (m.condition ?? "")) onSave(m.id, { condition: v || null }); }}
            className="h-7 w-24 bg-stone-900 border border-stone-700 rounded px-1.5 text-[11px] font-mono" />
          {removingShown && <button type="button" onClick={() => onRemove(m.id)} className="ml-auto h-7 w-7 grid place-items-center text-stone-500 hover:text-red-400" title="Remove this rule"><Trash2 className="h-3.5 w-3.5" /></button>}
        </div>
      ))}
      <div className="flex flex-wrap items-center gap-2">
        <div className="w-56">
          <PickField value="" items={items} placeholder="+ Help or hinder a roll…" testId="ag-roll-rules-add"
            title={`Which of ${who}'s rolls?`} hint="A kind of roll, not one button. Pick a kind along the top, or search."
            onChange={(id) => id && onAdd(id)} />
        </div>
        <span className="text-[10px] text-stone-500 inline-flex items-center gap-1">
          <Dices className="h-3 w-3" /> Applies on its own when {who} rolls. Several stack, and advantage and disadvantage cancel.
        </span>
      </div>
    </div>
  );
}
