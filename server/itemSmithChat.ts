/**
 * One turn of a conversation with the item smith.
 *
 * The shape of a turn: send the conversation, see what comes back. If it is
 * text, that is the smith's reply — usually an answer, sometimes a question
 * it needs answered before it can build. If it is a tool call, run it, hand
 * back what happened, and go round again so the smith can say what it did.
 * Either way the turn ends with something to show the GM.
 *
 * Nothing forces a tool call. That is deliberate and it is what makes the
 * conversation real: the smith decides whether it knows enough to build, and
 * asks when it doesn't.
 *
 * Every sheet it makes lands in the review folder. There is no path through
 * this file that writes anywhere else, so a conversation can never quietly
 * change the campaign proper — approving is a separate, deliberate act by
 * the GM, and it is the only thing that moves a sheet out.
 */
import type Anthropic from "@anthropic-ai/sdk";
import type { ChangeSet, ScopeStore } from "./agnostic/store";
import type { AgField, AgNote } from "@shared/agnostic/types";
import { agTypeLabel } from "@shared/agnostic/types";
import { normalizeFolder } from "@shared/agnostic/folders";
import { defaultScaleStep, scaleFollowsDie } from "@shared/agnostic/types";
import * as agSnap from "./agnostic/snapshot";
import { afterSheetMade, afterValueSet, kindsFirst } from "./agnostic/afterEdit";
import { weaponTypeByName } from "./agnostic/weaponTypes";
import { WEAPON_TYPE_FIELD, WEAPON_REACH_FIELD, WEAPON_HANDS_FIELD, NO_WEAPON_TYPE, WEAPON_HANDEDNESS_FIELD, guessHandedness, reachAndHandsOf } from "@shared/agnostic/caSkills";

/**
 * A weapon's kind before its Handedness: picking a kind fills Handedness in,
 * so a Handedness said in the same breath has to land after it to count.
 */
function kindBeforeHands<T extends { key: string }>(pairs: T[]): T[] {
  const rank = (k: string) => (k === WEAPON_TYPE_FIELD ? 0 : k === WEAPON_HANDEDNESS_FIELD ? 2 : 1);
  return pairs.map((p, i) => ({ p, i })).sort((a, b) => rank(String(a.p?.key)) - rank(String(b.p?.key)) || a.i - b.i).map((x) => x.p);
}
import {
  type Smith, MODEL_FOR_SMITH, EFFORT_FOR_SMITH, MAX_TOKENS, MAX_STEPS,
  SMITH_ROOT, SMITH_WAITING, SMITH_APPROVED, SMITH_TOOLS, coerce, textOf, toolUsesOf,
  pendingFolderFor, approvedFolderFor, workingFolderFor, isPending, isWorking, isDraft, isSmithMade,
} from "./itemSmith";
import { APP_KNOWLEDGE, campaignKnowledge, smithableTypes } from "./itemSmithKnowledge";
import { homeFolderFor } from "@shared/agnostic/homeFolders";
import * as ledger from "./itemSmithBudget";
import * as pc from "./itemSmithPc";
import * as imageIndex from "./imageIndex";
import type { AgViewer } from "@shared/agnostic/types";
import type { HostHooks } from "./agnostic/ops";

/**
 * The ops layer, reached for when a sheet is about to change rather than when
 * this file loads.
 *
 * It pulls in the database, and a module that insists on a database
 * connection to be imported cannot be tested without one — which would make
 * every test of a conversation need a Postgres.
 */
const opsOf = async () => (await import("./agnostic/ops")).runOp;

/** Everything currently waiting, oldest first. */
// Filing is defined next to the folder itself; re-exported so callers have
// one place to reach for everything about what is waiting.
export { pendingFolderFor, approvedFolderFor, workingFolderFor, isPending, isWorking, isDraft, isSmithMade };

export function pendingOf(store: ScopeStore): AgNote[] {
  return Array.from(store.notes.values())
    .filter((n) => !n.isTemplate && isPending(n))
    .sort((a, b) => a.name.localeCompare(b.name));
}

export interface DraftResult {
  id: string;
  name: string;
  type: string;
  template: string;
  note: string;
  /** Keys the model asked for that the template hasn't got, so the GM can see what was dropped. */
  ignored: string[];
}

/**
 * Write a value the way its own type is stored.
 *
 * A dice value keeps its expression in `formula` and leaves `value` null.
 * The smith wrote `value` for everything, so setting a dice value did
 * nothing at all, silently: the Potion of Featherstep that healed 2d6 HP
 * could not have been fixed by the smith even if it had tried, and it
 * would have been told that it had been.
 */
function written(f: AgField, raw: string): AgField {
  const text = String(raw ?? "").trim();
  if (f.type === "dice") return { ...f, formula: text, value: null };
  // Clearing means the type's own idea of empty, not the string "": a
  // number set to nothing is nothing, not zero.
  if (!text) return { ...f, value: f.type === "number" ? null : f.type === "boolean" ? false : "" };
  return { ...f, value: coerce(text, f.type) };
}

/**
 * A template, by the name the smith gave and the kind of sheet it said it
 * was making.
 *
 * Two signals, and the kind wins, because the names are the unreliable
 * half. "CA Weapon" is an item: a spear, with an attack roll, that goes in
 * somebody's bag. "CA Weapon Type" is a weapon_type: the idea of a spear,
 * with reach and hands on it. One word apart, and picking the second for a
 * spear gives you a sheet with no attack, no damage and no inventory. That
 * is exactly what kept happening.
 *
 * So: look among the templates of the kind it says it is making first, and
 * only fall back to matching the name alone when it did not say.
 */
export function pickTemplate(store: ScopeStore, name: string, type?: string): AgNote | undefined {
  const want = name.trim().toLowerCase();
  const smithable = smithableTypes(store);
  const all = Array.from(store.notes.values()).filter((n) => n.isTemplate && smithable.has(n.type));
  const wantType = String(type ?? "").trim().toLowerCase();
  const ofType = wantType ? all.filter((n) => n.type.toLowerCase() === wantType) : [];
  // A near miss ("Weapons" for "Weapon") is worth catching: the alternative
  // is throwing away a whole turn the GM has already paid for.
  const loose = (x: string) => x.toLowerCase().replace(/s$/, "");

  const byName = (pool: AgNote[]) =>
    pool.find((n) => n.name.toLowerCase() === want) ?? pool.find((n) => loose(n.name) === loose(want));

  const right = byName(ofType);
  if (right) return right;

  // Named one of a pair whose names contain each other, and said the kind:
  // take the one of that kind. "CA Weapon Type" asked for as an item is the
  // spear, not the idea of a spear.
  if (ofType.length) {
    const near = ofType.filter((n) => {
      const other = n.name.toLowerCase();
      return other !== want && (want.includes(other) || other.includes(want));
    });
    if (near.length === 1) return near[0];
  }

  return byName(all);
}

/**
 * Every weapon has a kind, whether the smith remembered or not.
 *
 * A weapon names its kind in a box, and the kind is a sheet of its own
 * saying how it reaches and how many hands it takes. A weapon with an empty
 * box is half a weapon: no trait about Spears will ever fire on it, and the
 * kind's list of its own weapons is wrong.
 *
 * The smith is told to make both. It is also, now, not relied upon to: if a
 * weapon comes out of a draft without a kind, or naming one that does not
 * exist, the kind is made here and the box filled in. A rule the server
 * keeps is a rule; a rule in a prompt is a hope.
 *
 * It only ever fills a gap. A kind the smith made itself, in this same
 * answer, is found by name and used — kinds are made before the weapons
 * that name them, so there is no second copy.
 *
 * Returns the name of a kind it had to invent, so the GM can be told.
 */
async function ensureWeaponKind(store: ScopeStore, weaponId: string, cs: ChangeSet): Promise<AgNote | null> {
  const box = store.fieldsByNote.get(weaponId)?.get(WEAPON_TYPE_FIELD);
  const weapon = store.notes.get(weaponId);
  // No box means it isn't a weapon, which is most sheets.
  if (!box || !weapon) return null;

  const said = String(box.value ?? "").trim();
  // Nothing in the box: the weapon's own name is the obvious kind, and a
  // Spear called Spear is right far more often than no kind at all.
  const wanted = (!said || said === NO_WEAPON_TYPE) ? weapon.name.trim() : said;
  if (!wanted) return null;

  let kind = weaponTypeByName(store, wanted);
  let invented: AgNote | null = null;
  if (!kind) {
    const template = Array.from(store.notes.values()).find((n) => n.isTemplate && n.type === "weapon_type");
    if (!template) return null;
    const snapshot = await agSnap.takeSnapshot(store, template.id);
    kind = await agSnap.createFromSnapshot(
      store, snapshot,
      { name: wanted, folder: pendingFolderFor(template.type), ownerIds: [] },
      cs, { fromTemplateId: template.id },
    );
    // How it's held, read off the weapon rather than left at the template's
    // default: its name (a longbow, a halberd) and whether it fires
    // ammunition, which only the ranged weapon template does.
    const ranged = !!store.fieldsByNote.get(weaponId)?.get("ammo_type");
    const { reach, hands } = reachAndHandsOf(guessHandedness({ names: [weapon.name, wanted], ranged }));
    for (const [key, value] of [[WEAPON_REACH_FIELD, reach], [WEAPON_HANDS_FIELD, hands]] as const) {
      const f = store.fieldsByNote.get(kind.id)?.get(key);
      if (f && f.value !== value) await store.putField({ ...f, value }, cs);
    }
    await afterSheetMade(store, kind, cs);
    invented = kind;
  }

  // Say the kind's name exactly, then join the two. The box is read fresh:
  // making the kind rewrote every weapon's choices, this one included.
  const now = store.fieldsByNote.get(weaponId)?.get(WEAPON_TYPE_FIELD);
  if (now) {
    const put = { ...now, value: kind.name };
    await store.putField(put, cs);
    await afterValueSet(store, put, cs);
  }
  return invented;
}

/** Make the sheets one `draft` call asked for. */
async function runDraft(store: ScopeStore, input: any): Promise<{ made: DraftResult[]; failed: string[] }> {
  const made: DraftResult[] = [];
  const failed: string[] = [];
  /** Kinds of weapon that had to be invented because a weapon had none. */
  const extra: { for: string; kind: string }[] = [];
  const asked = Array.isArray(input?.sheets) ? input.sheets : [];

  // A weapon can only name a kind of weapon that already exists, and "make
  // me a spear and a kind called Spear" is one answer, not two turns. So the
  // sheets other sheets pick from are made first, whatever order they came
  // in. Worked out from the template's type rather than from the order the
  // model happened to use, because that order is a guess and this isn't.
  const sheets = kindsFirst(asked, (s: any) => pickTemplate(store, String(s?.template ?? ""), s?.type)?.type);

  for (const s of sheets) {
    const templateName = String(s?.template ?? "");
    const name = String(s?.name ?? "").trim().slice(0, 200);
    const template = pickTemplate(store, templateName, s?.type);
    if (!template) { failed.push(`No template called "${templateName}": nothing made for "${name}".`); continue; }
    if (!name) { failed.push(`A sheet from "${templateName}" had no name, so it was skipped.`); continue; }
    // One item for several people is one item, given to each of them. Making a
    // second with the same name is what turned Andrew's rations and Candace's
    // into two different things, so a change to one missed the other. The one
    // already there is used: the gives and tunes that name it reach it.
    if (template.type === "item") {
      // The item itself where there is one, else the one somebody carries (a
      // thing the GM put straight onto a character): giving it hands over a
      // copy of it, and the person who has it keeps theirs (see runGive).
      const items = Array.from(store.notes.values()).filter((n) => !n.isTemplate && n.type === "item" && sameThing(n.name, name));
      const there = items.find((n) => baseOf(store, n).id === n.id && !holdersOf(store, n).length) ?? items[0];
      if (there) {
        failed.push(`There's already an item called "${there.name}", so a second one wasn't made: that one is used as it is. To make it different, change it instead, or give the new one its own name.`);
        continue;
      }
    }

    const pairs: { key: string; value: string }[] = kindBeforeHands(Array.isArray(s?.values) ? s.values : []);
    const ignored: string[] = [];
    try {
      await store.run(async (cs) => {
        const snapshot = await agSnap.takeSnapshot(store, template.id);
        const node = await agSnap.createFromSnapshot(
          store, snapshot,
          { name, folder: pendingFolderFor(template.type), ownerIds: [] },
          cs, { fromTemplateId: template.id },
        );
        // Everything the rest of the campaign has to be told about a new
        // sheet: a kind of weapon joining the list every weapon picks from,
        // a species joining the Species box. Skipping it is what made the
        // smith's weapons unable to name the kinds it had just made.
        await afterSheetMade(store, node, cs);
        const fields = store.fieldsByNote.get(node.id);
        for (const { key, value } of pairs) {
          const f = fields?.get(String(key));
          // A formula works itself out, so writing to one does nothing; an
          // invented key has nowhere to go. Both are told to the GM rather
          // than failing the sheet, which is usually right apart from them.
          if (!f || f.type === "formula") { ignored.push(String(key)); continue; }
          const put = written(f, String(value));
          await store.putField(put, cs);
          // Some boxes are a choice that does something: naming a kind of
          // weapon is what joins the weapon to that kind.
          await afterValueSet(store, put, cs);
        }
        // A weapon without its kind is half a weapon, so it does not leave
        // here without one.
        const invented = await ensureWeaponKind(store, node.id, cs);
        // A Handedness the smith said for this one weapon outlasts the kind
        // that had to be made for it.
        const saidHands = pairs.find((x) => String(x?.key) === WEAPON_HANDEDNESS_FIELD);
        const handsBox = saidHands ? store.fieldsByNote.get(node.id)?.get(WEAPON_HANDEDNESS_FIELD) : undefined;
        if (invented && handsBox) await store.putField(written(handsBox, String(saidHands!.value)), cs);
        if (invented) {
          extra.push({ for: name, kind: invented.name });
          // It is a sheet like any other, so it is in the list of things
          // that get a picture looked for. Left out, a kind of weapon was
          // the one grey square in a row of them.
          made.push({
            id: invented.id, name: invented.name, type: invented.type, template: "",
            note: `the kind of weapon "${name}" is`, ignored: [],
          });
        }
        made.push({
          id: node.id, name, type: template.type, template: template.name,
          note: `${String(s?.note ?? "").slice(0, 300)}${invented ? ` (also made the "${invented}" weapon type for it)` : ""}`,
          ignored,
        });
      });
    } catch (e: any) {
      console.error("Item smith: couldn't make a sheet:", e?.message || e);
      failed.push(`"${name}" couldn't be made.`);
    }
  }
  // Said once at the end rather than per weapon: a list of five weapons
  // with no kinds should not read as five complaints.
  if (extra.length) {
    failed.push(
      `Every weapon needs a kind of weapon to go with it, and ${extra.length === 1 ? "one was" : `${extra.length} were`} missing, ` +
      `so ${extra.length === 1 ? "it was" : "they were"} made: ${extra.map((e) => `${e.kind} (for ${e.for})`).join(", ")}. ` +
      `Check the reach and hands on ${extra.length === 1 ? "it" : "them"}.`,
    );
  }
  return { made, failed };
}

/**
 * Change sheets: waiting ones, and ones already in play. Only what is named is
 * touched, on the sheet named and the item it was copied from (and every copy
 * of it, when asked).
 */
async function runRevise(store: ScopeStore, input: any): Promise<{ made: DraftResult[]; failed: string[] }> {
  const made: DraftResult[] = [];
  const failed: string[] = [];
  const sheets = Array.isArray(input?.sheets) ? input.sheets : [];

  for (const s of sheets) {
    const id = String(s?.id ?? "");
    // By id or by name. Nobody types a uuid at a chat box, and the smith
    // only holds ids for things it made in that same conversation, so
    // "make the Featherstep Tonic worth 150" had nothing to work with.
    const found = findSheet(store, id, undefined, s?.on);
    const note = found.note;
    if (!note) { failed.push(`Couldn't change "${id}": ${found.why}`); continue; }
    // A sheet the GM has approved can be changed now, which it could not
    // be before. It is not changed quietly though: the reply says which
    // ones were already in play, because those took effect at the table
    // the moment they were written rather than waiting for a yes.
    const live = !isDraft(note);
    const reached = reachOf(store, note, yes(s?.every_copy));

    const pairs: { key: string; value: string }[] = kindBeforeHands(Array.isArray(s?.values) ? s.values : []);
    const ignored: string[] = [];
    const newName = String(s?.name ?? "").trim().slice(0, 200);
    try {
      await store.run(async (cs) => {
        for (const target of reached) {
          const now = store.notes.get(target.id);
          if (!now) continue;
          if (newName && newName !== now.name) await store.putNote({ ...now, name: newName }, cs);
          const fields = store.fieldsByNote.get(target.id);
          for (const { key, value } of pairs) {
            const f = fields?.get(String(key));
            if (!f || f.type === "formula") { if (target.id === note.id) ignored.push(String(key)); continue; }
            const put = written(f, String(value));
            await store.putField(put, cs);
            await afterValueSet(store, put, cs);
          }
        }
      });
      made.push({
        id: note.id, name: newName || note.name, type: note.type,
        template: "",
        note: `${String(s?.note ?? "").slice(0, 300)}${live ? `${s?.note ? ", " : ""}already approved, so this change is in play now` : ""}${reachNote(store, note, reached)}`,
        ignored,
      });
    } catch (e: any) {
      console.error("Item smith: couldn't change a sheet:", e?.message || e);
      failed.push(`"${note.name}" couldn't be changed.`);
    }
  }
  return { made, failed };
}

/**
 * Put a picture on everything in the campaign that hasn't got one.
 *
 * For the sheets that were made while this was broken. The smith gives a
 * character their own copy of an item, so the thing with no picture is
 * often the copy rather than the draft, and the draft may have been
 * approved and filed weeks ago. Chasing that through the smith's folders
 * would miss most of it, so this asks the plain question: which sheets in
 * this campaign are the kind of thing that should have a picture, and
 * haven't got one.
 *
 * It only ever adds. A sheet with a picture is never touched, so it can
 * be run again and again and costs a text search each time.
 */
const WANTS_A_PICTURE = new Set(["item", "ability", "ability_aspect", "weapon_type", "species", "trait", "beast", "wound"]);

/** Said whenever pictures are wanted and none have been looked at. */
const NOTHING_LOOKED_AT_YET =
  "Nothing in your picture library has been looked at yet, so there's nothing to pick a picture from. " +
  "Press Refresh in the image library to have it looked at, then try again.";

export async function fillMissingPictures(
  store: ScopeStore, client?: Anthropic | null,
): Promise<{ set: number; looked: number; missed: string[]; why?: string }> {
  if (!(await imageIndex.libraryUsable())) return { set: 0, looked: 0, missed: [], why: "This server can't reach your picture library." };
  const pics = await imageIndex.savedCaptions();
  // Never starts the picture check itself: only Refresh in the image
  // library does that, because the owner asked for it to run then and at
  // no other time.
  if (!pics.size) return { set: 0, looked: 0, missed: [], why: NOTHING_LOOKED_AT_YET };

  const blank = Array.from(store.notes.values())
    .filter((n) => !n.isTemplate && !n.portrait && WANTS_A_PICTURE.has(n.type))
    .sort((a, b) => a.name.localeCompare(b.name));

  const wants: Wanted[] = blank.map((n) => {
    const summary = String(store.fieldsByNote.get(n.id)?.get("summary")?.value ?? "").trim();
    return { sheet: n.id, looking_for: [n.name, summary].filter(Boolean).join(", ").slice(0, 200), note: "" };
  });

  const out = await setPictures(store, wants, pics);
  const missed = blank.filter((n) => !store.notes.get(n.id)?.portrait).map((n) => n.name);
  return { set: out.made.length, looked: blank.length, missed };
}

/**
 * Taking a button off a sheet that should not have it.
 *
 * The gap that made "understand what you are making" impossible to act
 * on. A potion that silences footsteps is made from the healing
 * consumable template, because that is the consumable template, and it
 * arrives with Heal HP and Heal a wound on it. The smith could see that
 * was wrong and had no way to say so: it could set values, and a button
 * is not a value.
 *
 * So it can take one off. Only off a sheet still being drafted, like
 * everything else here, and only buttons — what the sheet IS stays the
 * template's business.
 */
export interface Strip { sheet: string; button: string; note?: string; on?: string; every_copy?: boolean | string }

async function runStrip(store: ScopeStore, asked: Strip[]): Promise<{ made: DraftResult[]; failed: string[] }> {
  const made: DraftResult[] = [];
  const failed: string[] = [];
  for (const x of asked.slice(0, 25)) {
    const wantButton = String(x?.button ?? "").trim().toLowerCase();
    const found = findSheet(store, x?.sheet, (n) =>
      store.actionsOf(n.id).some((a) => a.name.trim().toLowerCase() === wantButton), (x as any)?.on);
    const note = found.note;
    if (!note) { failed.push(`Couldn't take a button off "${x?.sheet}": ${found.why}`); continue; }
    const want = wantButton;
    const action = store.actionsOf(note.id).find((a) => a.name.trim().toLowerCase() === want);
    if (!action) {
      const has = store.actionsOf(note.id).map((a) => a.name);
      failed.push(`"${note.name}" has no button called "${x?.button}"${has.length ? `: it has ${has.join(", ")}` : " at all"}.`);
      continue;
    }
    // Off the item it was copied from too, or the next one handed out has it back.
    const reached = reachOf(store, note, yes((x as any)?.every_copy));
    const live = !isDraft(note);
    try {
      await store.run(async (cs) => {
        for (const target of reached) {
          const same = store.actionsOf(target.id).find((a) => a.name.trim().toLowerCase() === want);
          if (same) await store.removeAction(same.id, cs);
        }
      });
      made.push({
        id: note.id, name: note.name, type: note.type, template: "",
        note: `took "${action.name}" off${x?.note ? `: ${String(x.note).slice(0, 200)}` : ""}${live ? ", already approved, so this is in play now" : ""}${reachNote(store, note, reached)}`, ignored: [],
      });
    } catch (e: any) {
      console.error("Item smith: couldn't take a button off:", e?.message || e);
      failed.push(`Couldn't take "${action.name}" off "${note.name}".`);
    }
  }
  return { made, failed };
}

/**
 * Throwing away a sheet that is still waiting for review.
 *
 * The other half of being able to talk to the smith about what it made. A
 * GM reading twenty-five drafts does not want to describe a fix for the
 * three that are wrong; they want to say "the boomerang is wrong, bin it
 * and do it again", and have that be one turn.
 *
 * Only ever a sheet that is waiting. Nothing approved, nothing the GM made
 * themselves, nothing in the campaign proper — the same rule as `revise`,
 * and for the same reason: a conversation must not be able to delete the
 * campaign.
 */
export interface Scrap { sheet: string; note?: string }

async function runScrap(store: ScopeStore, sheets: Scrap[], act?: Acting): Promise<{ made: DraftResult[]; failed: string[] }> {
  const made: DraftResult[] = [];
  const failed: string[] = [];
  if (!sheets.length) return { made, failed };
  if (!act) return { made, failed: ["Couldn't throw anything away: this conversation isn't allowed to."] };

  for (const s of sheets.slice(0, 50)) {
    const found = findSheet(store, s?.sheet);
    const note = found.note;
    if (!note) { failed.push(`Couldn't scrap "${s?.sheet}": ${found.why}`); continue; }
    if (!isDraft(note)) { failed.push(`"${note.name}" isn't one of the smith's drafts, so it wasn't touched.`); continue; }
    try {
      // The same door the GM's own Discard uses, so a draft that was handed
      // to somebody comes back off them either way.
      const { missed } = await discard(store, [note.id], act);
      if (missed.length) { failed.push(`"${note.name}" couldn't be scrapped.`); continue; }
      made.push({
        id: note.id, name: note.name, type: note.type, template: "",
        note: `scrapped${s?.note ? `: ${String(s.note).slice(0, 200)}` : ""}`, ignored: [],
      });
    } catch (e: any) {
      console.error("Item smith: couldn't scrap a sheet:", e?.message || e);
      failed.push(`"${note.name}" couldn't be scrapped.`);
    }
  }
  return { made, failed };
}

/**
 * Finding a picture for a sheet.
 *
 * Only ever searches what has already been looked at — see ./imageIndex for
 * why that is the whole trick. Matching words against filenames picks wrong
 * confidently and forever, because the files are not reliably named; matching
 * against a sentence somebody wrote after looking at the picture is a plain
 * text problem with a right answer.
 *
 * The smith says what it wants a picture OF, in words, rather than naming a
 * file. It has never seen the library and should not be made to guess at it.
 */
export interface Wanted { sheet: string; looking_for: string; note?: string }

async function runPictures(
  store: ScopeStore, wants: Wanted[], client?: Anthropic | null,
): Promise<{ made: DraftResult[]; failed: string[] }> {
  const made: DraftResult[] = [];
  const failed: string[] = [];
  if (!wants.length) return { made, failed };

  // Asked of the library rather than of an environment variable: there are
  // two ways in and the key is only the first.
  if (!(await imageIndex.libraryUsable())) {
    failed.push("The image library can't be reached from this server, so there are no pictures to search.");
    return { made, failed };
  }

  // Whatever has been looked at so far is what there is to choose from.
  // It used to hold sheets back and start a look through the whole library
  // when that wasn't finished, which is the picture check running on its
  // own. Only Refresh in the image library starts that now.
  const pics = await imageIndex.savedCaptions();
  if (!pics.size) {
    failed.push(NOTHING_LOOKED_AT_YET);
    return { made, failed };
  }
  return setPictures(store, wants, pics);
}

/**
 * A picture for everything, whether the smith remembered or not.
 *
 * It was told to ask for one for every sheet it makes, and it asked for
 * them for the items and not for the abilities: the sentence telling it so
 * said "a thing somebody can look at" and gave an item as the example, and
 * an ability is not a thing you can look at in any literal reading. That is
 * the prompt's fault rather than the model's, but a prompt is a hope either
 * way, so this is the rule.
 *
 * Anything made in this turn that was not named in the picture list gets
 * added to it, searched for by its name and whatever it says about itself.
 * Searching is text against text, no model and no money, so asking for
 * twenty-five costs the same as asking for one.
 */
function picturesForEverything(store: ScopeStore, made: DraftResult[], asked: Wanted[]): Wanted[] {
  const named = new Set<string>();
  for (const w of asked) {
    named.add(String(w?.sheet ?? "").trim().toLowerCase());
    const found = findSheet(store, w?.sheet);
    if (found.note) named.add(found.note.id);
  }

  const extra: Wanted[] = [];
  for (const d of made) {
    if (named.has(d.id) || named.has(d.name.trim().toLowerCase())) continue;
    // Its own summary first: that is the sentence somebody wrote about what
    // the thing IS, which is exactly what the captions are written like.
    const summary = String(store.fieldsByNote.get(d.id)?.get("summary")?.value ?? "").trim();
    const words = [d.name, summary || d.note].filter(Boolean).join(", ").slice(0, 200);
    extra.push({ sheet: d.id, looking_for: words, note: "" });
  }
  return [...asked, ...extra];
}

/** Find each one and put it on, with a library that has been looked at. */
async function setPictures(
  store: ScopeStore, wants: Wanted[], pics: Map<string, imageIndex.Pic>,
): Promise<{ made: DraftResult[]; failed: string[] }> {
  const made: DraftResult[] = [];
  const failed: string[] = [];
  /** Sheets nothing in the library matched, said once at the end. */
  const noPicture: string[] = [];
  for (const w of wants.slice(0, 25)) {
    const found = findSheet(store, w?.sheet);
    if (!found.note) { failed.push(`Couldn't put a picture on "${w?.sheet}": ${found.why}`); continue; }
    const note = found.note;
    // The words asked for, then the sheet's own name, then single words
    // out of either. A sheet with no picture is the thing to avoid, and a
    // loose match beats a grey box.
    // Asking about the copy on somebody's character is asking about the
    // item. The original and every other copy of it change together, or
    // the same question comes back tomorrow about a different one.
    const root = (note.copyOf ? store.notes.get(note.copyOf) : null) ?? note;
    // Everything already tried on this item is ruled out, so "give me a
    // different one" means something. Without this the search is handed
    // the same words against the same library, returns the same picture,
    // and saves it over the top of itself: the smith reports success and
    // the sheet does not change, which is exactly what it was doing.
    const already = note.portrait ? await imageIndex.sourceOfPicture(note.portrait) : null;
    const tried = await imageIndex.triedOn(root.id);
    // The one on there now counts as tried even if nothing wrote it down.
    if (already && !tried.has(already)) { tried.add(already); await imageIndex.noteTried(root.id, already); }
    // A picture put on before any of this was recorded leaves no trail
    // at all, and the search gives the same answer every time, so the
    // picture it already has is whatever comes back first. Ruling out
    // the top answer is the only way an ask can change anything.
    const blind = !!note.portrait && tried.size === 0;
    const words = [String(w?.looking_for ?? ""), note.name];
    const pool = () => pics.values();
    let best = imageIndex.bestEffort(words, pool(), tried.size ? tried : undefined);
    if (blind && best) {
      const next = imageIndex.bestEffort(words, pool(), new Set([best.pic.fileId]));
      if (next) best = next;
    }
    // Been through everything in the library that matches: round again
    // rather than saying there is nothing left when there are hundreds.
    if (!best && tried.size) {
      await imageIndex.startOver(root.id);
      best = imageIndex.bestEffort(words, pool(), already ? new Set([already]) : undefined);
      if (already) await imageIndex.noteTried(root.id, already);
    }
    if (!best) { noPicture.push(note.name); continue; }
    try {
      const url = await imageIndex.saveFor(best.pic.fileId);
      await imageIndex.noteTried(root.id, best.pic.fileId);
      // Every copy somebody is carrying follows. An item handed to a
      // character is a copy of this one, and the copy is the only
      // picture that player ever sees.
      const family = [root, ...copiesOfDraft(store, root.id)].filter((n) => n.id !== note.id);
      const copies = family.length;
      await store.run(async (cs) => {
        await store.putNote({ ...note, portrait: url }, cs);
        for (const other of family) await store.putNote({ ...other, portrait: url }, cs);
      });
      made.push({
        id: note.id, name: note.name, type: note.type, template: "",
        note: `${w?.note ? `${String(w.note).slice(0, 200)}, ` : ""}picture: ${best.pic.caption}`
          + (copies ? ` (and ${copies} other cop${copies === 1 ? "y" : "ies"} of it)` : ""),
        ignored: [],
      });
    } catch (e: any) {
      console.error("Item smith: couldn't put a picture on a sheet:", e?.message || e);
      failed.push(`Couldn't put a picture on "${note.name}".`);
    }
  }
  // Never silent. A grey box in an inventory is the one outcome nobody
  // notices until they are looking at it, so it is said out loud.
  if (noPicture.length) {
    failed.push(
      `Nothing in your library matched ${noPicture.length === 1 ? "this" : "these"}, so ${noPicture.length === 1 ? "it has" : "they have"} no picture: ` +
      `${noPicture.join(", ")}. Say what you'd like on ${noPicture.length === 1 ? "it" : "them"} and I'll look again.`,
    );
  }
  return { made, failed };
}

/**
 * Changing a roll on a sheet, waiting for review or already in play.
 *
 * This exists because of a gap that made half of what people ask for
 * impossible. A weapon's damage die is not a value on the sheet — it is part
 * of the roll the template came with. So "a spear, 1d8, and a dagger, 1d6"
 * made two sheets that both rolled whatever the template rolled, and nothing
 * the smith could set would change it. Same for an aspect costing 10 energy
 * rather than 20: the cost lives on the roll.
 *
 * Narrow on purpose. It changes the die, how many, the flat bonus and what
 * the roll costs, and nothing else — not the steps, not the colour, not what
 * the roll is called or who it rolls through. A roll is a small program, and
 * handing a model the whole of one to rewrite is a different and much larger
 * promise than "make the dagger a d6".
 *
 * Any sheet, the same as `revise`: "make the bow Candace has a d10" is a
 * thing a GM says about something in play. It changes that sheet and the item
 * it was copied from, so the next one handed out matches, and every copy when
 * asked ("all the players' daggers"). The reply says which were in play.
 */
export interface Tuning {
  sheet: string;
  /** Whose: the character it's on, when the GM means one person's copy. */
  on?: string;
  /** Every copy of it too: "all the players' daggers". */
  every_copy?: boolean | string;
  roll: string;
  die?: string;
  count?: string;
  bonus?: string;
  costs?: { key: string; amount: string }[];
  note?: string;
}

/** A plain whole number within reason, or null for anything else. */
export function plainCount(raw: unknown, max: number): number | null {
  const n = Number(String(raw ?? "").trim());
  if (!Number.isFinite(n) || n < 0 || n > max || !Number.isInteger(n)) return null;
  return n;
}

/**
 * The roll named, on that sheet.
 *
 * By name, ignoring case, because "damage" is what a person says and
 * "a_damage" is what the row happens to be keyed by.
 */
export function findRoll(store: ScopeStore, noteId: string, name: string) {
  const want = String(name ?? "").trim().toLowerCase();
  const rolls = store.actionsOf(noteId).filter((a) => a.options?.roll);
  return rolls.find((a) => a.name.toLowerCase() === want)
    ?? rolls.find((a) => a.name.toLowerCase().replace(/\s+/g, "") === want.replace(/\s+/g, ""))
    ?? rolls.find((a) => a.id.toLowerCase() === want);
}

export async function runTune(store: ScopeStore, tunings: Tuning[]): Promise<{ made: DraftResult[]; failed: string[] }> {
  const made: DraftResult[] = [];
  const failed: string[] = [];

  for (const t of tunings.slice(0, 25)) {
    const found = findSheet(store, t?.sheet, (n) => !!findRoll(store, n.id, t?.roll), t?.on);
    if (!found.note) { failed.push(`Couldn't change a roll on "${t?.sheet}": ${found.why}`); continue; }
    const note = found.note;
    const action = findRoll(store, note.id, t?.roll);
    if (!action) {
      const has = store.actionsOf(note.id).filter((a) => a.options?.roll).map((a) => a.name);
      failed.push(`"${note.name}" has no roll called "${t?.roll}"${has.length ? `: it has: ${has.join(", ")}` : " at all"}.`);
      continue;
    }

    // What to change, worked out once; then done to each sheet's own roll.
    const changed: string[] = [];
    let die: number | null = null;
    let count: number | null = null;
    let bonus: string | null = null;
    let costs: { key: string; amount: string }[] | null = null;

    if (t?.die !== undefined && t.die !== "") {
      die = plainCount(t?.die, 1000);
      if (die === null || die < 2) { failed.push(`"${t.die}" isn't a die size.`); continue; }
      changed.push(`d${die}`);
    }

    if (t?.count !== undefined && t.count !== "") {
      count = plainCount(t?.count, 100);
      if (count === null || count < 1) { failed.push(`"${t.count}" isn't a number of dice.`); continue; }
      changed.push(`${count} of them`);
    }

    if (t?.bonus !== undefined && t.bonus !== "") {
      // A number, or the key of a value on this sheet. Not an expression:
      // a roll is a small program and this is not the place to write one.
      bonus = String(t.bonus).trim();
      const isKey = /^[a-z0-9_]+$/i.test(bonus) && !!store.fieldsByNote.get(note.id)?.get(bonus);
      if (plainCount(bonus, 1000) === null && !isKey) {
        failed.push(`"${bonus}" isn't a number, or a value on "${note.name}".`);
        continue;
      }
      changed.push(`+${bonus}`);
    }

    if (Array.isArray(t?.costs)) {
      const list: { key: string; amount: string }[] = [];
      let bad = "";
      for (const c of t.costs.slice(0, 8)) {
        const key = String(c?.key ?? "").trim().toLowerCase();
        const amount = plainCount(c?.amount, 100_000);
        if (!/^[a-z0-9_]+$/.test(key) || amount === null) { bad = `"${c?.key}: ${c?.amount}" isn't a cost.`; break; }
        list.push({ key, amount: String(amount) });
      }
      if (bad) { failed.push(bad); continue; }
      costs = list;
      changed.push(list.length ? list.map((c) => `${c.amount} ${c.key}`).join(", ") : "free");
    }

    if (!changed.length) { failed.push(`Nothing was said to change about "${action.name}" on "${note.name}".`); continue; }

    const tuned = (was: NonNullable<NonNullable<typeof action.options>["roll"]>) => {
      const roll = { ...was };
      if (die !== null) {
        roll.die = String(die);
        // The Damage Die cost follows the die unless somebody typed their own
        // number — the same rule the sheet editor uses, so a tuned roll and a
        // hand-edited one end up priced the same way.
        if (roll.scale && scaleFollowsDie(was)) roll.scale = { ...roll.scale, step: String(defaultScaleStep(die)) };
      }
      if (count !== null) roll.count = String(count);
      if (bonus !== null) roll.bonus = bonus;
      if (costs !== null) roll.costs = costs;
      return roll;
    };

    // The same roll on the item it was copied from (and every copy, when asked),
    // so the next one handed out rolls the same.
    const reached = reachOf(store, note, yes(t?.every_copy));
    const live = !isDraft(note);
    try {
      await store.run(async (cs) => {
        for (const target of reached) {
          const same = target.id === note.id ? action : findRoll(store, target.id, action.name);
          if (!same?.options?.roll) continue;
          await store.putAction({ ...same, options: { ...same.options, roll: tuned(same.options.roll) } }, cs);
        }
      });
      made.push({
        id: note.id, name: note.name, type: note.type, template: "",
        note: `${t?.note ? `${String(t.note).slice(0, 250)}, ` : ""}${action.name}: ${changed.join(", ")}${live ? ", already approved, so this is in play now" : ""}${reachNote(store, note, reached)}`,
        ignored: [],
      });
    } catch (e: any) {
      console.error("Item smith: couldn't change a roll:", e?.message || e);
      failed.push(`Couldn't change "${action.name}" on "${note.name}".`);
    }
  }
  return { made, failed };
}

/**
 * Putting a sheet onto another sheet.
 *
 * The one thing the smith does that changes the campaign rather than the
 * review folder, which is why it is worth being clear about how little of it
 * is new. Where a sheet goes on another sheet is already decided, by that
 * sheet's own lists: a character's Inventory says it takes items, its
 * Abilities list says it takes abilities. So this does not choose a place, or
 * know the name of one. It names two sheets and hands them to `note.attach`,
 * the same op the Add button on those lists calls — which means copying an
 * original rather than moving it, stacking what is already there, refusing a
 * sheet that would end up inside itself, and saying "that sheet has no list
 * for item sheets" are all behaviour the smith inherits rather than
 * reimplements. A second idea of where things go is how the two drift apart.
 */
export interface Gift { sheet: string; to: string; qty?: string; note?: string }

/**
 * Sheets that are a category rather than a thing.
 *
 * A weapon kind is not a weapon; a species is not a creature. They exist to
 * be chosen from, and they are named after the thing that led to them being
 * made, which is why the collision below is the normal case and not a rare
 * one.
 */
const A_CATEGORY = new Set(["weapon_type", "species", "trait", "skill"]);

/** What to call one in a sentence, for the moment somebody has to choose. */
const whatItIs = (type: string): string =>
  type === "weapon_type" ? "weapon kind" : type.replace(/_/g, " ");

/**
 * The one sheet that name means.
 *
 * An id, then an exact name, then a name ignoring case and spacing. Never a
 * guess at a near miss: two swords called nearly the same thing and a wrong
 * pick is a wrong sheet in somebody's bag, so an ambiguous name is reported
 * rather than resolved.
 *
 * Two things settle a tie before it gets reported, because the smith makes
 * a weapon and a weapon kind of the same name every single time and sending
 * the GM a pair of ids is not an answer:
 *
 * `narrow` is the caller saying what it needs the sheet to have — the roll
 * it is about to change, the button it is about to take off. One sheet
 * having it and the other not is not a guess, it is the question.
 *
 * And failing that, a thing beats a category. "Put a picture on Sword"
 * means the sword. Nobody illustrates a category.
 */
export function findSheet(
  store: ScopeStore,
  who: string,
  narrow?: (n: AgNote) => boolean,
  holder?: string,
): { note?: AgNote; why?: string } {
  const want = String(who ?? "").trim();
  if (!want) return { why: "no sheet was named" };
  const byId = store.notes.get(want);
  if (byId && !byId.isTemplate) return { note: byId };

  const real = Array.from(store.notes.values()).filter((n) => !n.isTemplate);
  const loose = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

  /** Narrow a tie, but never down to nothing: no answer is worse than this one. */
  const thin = (match: AgNote[], by: (n: AgNote) => boolean): AgNote[] => {
    const left = match.filter(by);
    return left.length ? left : match;
  };

  // "The bow Candace has": the one on that sheet, which is a copy with the
  // same name as the bow it was copied from and every other copy of it.
  const on = String(holder ?? "").trim() ? findSheet(store, String(holder)) : null;
  if (on && !on.note) return { why: `couldn't tell whose: ${on.why}` };

  for (const found of [
    real.filter((n) => n.name === want),
    real.filter((n) => loose(n.name) === loose(want)),
    // "Ration" for the Rations: the same thing, so that one.
    real.filter((n) => sameThing(n.name, want)),
  ]) {
    let match = found;
    if (on?.note && match.length) {
      const theirs = match.filter((n) => holdersOf(store, n).some((h) => h.id === on.note!.id));
      if (!theirs.length) return { why: `${on.note.name} has nothing called "${want}"` };
      match = theirs;
    }
    if (match.length > 1 && narrow) match = thin(match, narrow);
    if (match.length > 1) match = thin(match, (n) => !A_CATEGORY.has(n.type));
    // One item and the copies of it people are carrying all share its name.
    // Named on its own, that is the item itself: the one they were copied from.
    if (match.length > 1) {
      const roots = new Set(match.map((n) => baseOf(store, n).id));
      if (roots.size === 1) {
        const base = match.find((n) => !n.copyOf || n.id === Array.from(roots)[0]);
        if (base) return { note: base };
      }
    }
    if (match.length === 1) return { note: match[0] };
    if (match.length > 1) {
      return {
        why: `"${want}" is the name of ${match.length} sheets, say which by id, or whose it is: ` +
          match.slice(0, 6).map((n) => {
            const where = holdersOf(store, n).map((h) => h.name).join(", ");
            return `${n.name}, the ${whatItIs(n.type)}${where ? ` on ${where}` : ""} (${n.id})`;
          }).join("; "),
      };
    }
  }
  const near = real.filter((n) => loose(n.name).includes(loose(want))).slice(0, 4);
  return { why: `there is no sheet called "${want}"${near.length ? `. Did you mean: ${near.map((n) => n.name).join(", ")}?` : ""}` };
}

/**
 * The same thing, however it was typed: case, spacing and one or many don't
 * make two things different. "Ration" and "Rations" are one item.
 */
export function sameThing(a: string, b: string): boolean {
  const one = (s: string) => String(s ?? "").toLowerCase().replace(/\s+/g, " ").trim().split(" ")
    .map((w) => (w.length > 3 && /[^s]s$/.test(w) ? w.slice(0, -1) : w)).join(" ");
  return !!one(a) && one(a) === one(b);
}

/** The characters (or other sheets) a sheet is on: an item in Candace's inventory is on Candace. */
export function holdersOf(store: ScopeStore, note: AgNote): AgNote[] {
  const out = new Map<string, AgNote>();
  for (const l of store.linksOf(note.id)) {
    const other = store.notes.get(l.fromNoteId === note.id ? l.toNoteId : l.fromNoteId);
    if (other && !other.isTemplate && TAKES_SHEETS.has(other.type)) out.set(other.id, other);
  }
  return Array.from(out.values());
}

/** The item a copy was made from, or the sheet itself when it isn't a copy (or was copied from a template). */
export function baseOf(store: ScopeStore, note: AgNote): AgNote {
  const base = note.copyOf ? store.notes.get(note.copyOf) : undefined;
  return base && !base.isTemplate ? base : note;
}

/**
 * Every sheet one change to `note` reaches.
 *
 * A change to the copy on a character is a change to that item: the copy
 * and the item it was copied from, so the next one handed out matches. With
 * `everyCopy` ("all the players' daggers"), every other copy of it too.
 * Never a template.
 */
export function reachOf(store: ScopeStore, note: AgNote, everyCopy = false): AgNote[] {
  const base = baseOf(store, note);
  const out = new Map<string, AgNote>([[note.id, note], [base.id, base]]);
  if (everyCopy) for (const c of copiesOfDraft(store, base.id)) out.set(c.id, c);
  return Array.from(out.values());
}

/** "true" from the PC, true from the API: either asks for every copy. */
const yes = (v: unknown) => v === true || /^(true|yes|1)$/i.test(String(v ?? "").trim());

/** How a change that reached more than one sheet reads to the GM. */
function reachNote(store: ScopeStore, note: AgNote, reached: AgNote[]): string {
  const others = reached.filter((n) => n.id !== note.id);
  if (!others.length) return "";
  const base = baseOf(store, note);
  const copies = others.filter((n) => n.id !== base.id).length;
  const where = holdersOf(store, note).map((h) => h.name).join(", ");
  const also = [
    base.id !== note.id ? "the item it was copied from" : "",
    copies ? `${copies} ${base.id !== note.id ? "other " : ""}cop${copies === 1 ? "y" : "ies"} of it` : "",
  ].filter(Boolean);
  return ` (${[where ? `on ${where}` : "", also.length ? `also changed ${also.join(" and ")}` : ""].filter(Boolean).join(", ")})`;
}

/** Hand sheets over. Only ever called when the caller passed someone to act as. */
async function runGive(store: ScopeStore, act: Acting, gifts: Gift[]): Promise<{ made: DraftResult[]; failed: string[] }> {
  const made: DraftResult[] = [];
  const failed: string[] = [];

  for (const g of gifts.slice(0, 25)) {
    const what = findSheet(store, g?.sheet);
    const who = findSheet(store, g?.to);
    if (!what.note) { failed.push(`Couldn't give "${g?.sheet}": ${what.why}`); continue; }
    if (!who.note) { failed.push(`Couldn't give "${what.note.name}" to "${g?.to}": ${who.why}`); continue; }

    const n = Math.max(1, Math.min(1000, Math.round(Number(g?.qty) || 1)));
    // Somebody else's: what goes over is a copy of the item it came from, or of
    // theirs when that is the item itself. Handing over theirs would take it off them.
    const holders = holdersOf(store, what.note);
    if (holders.length && !holders.some((h) => h.id === who.note!.id)) {
      const base = baseOf(store, what.note);
      if (base.id !== what.note.id) what.note = base;
      else {
        try {
          const source = what.note;
          const { copySheet } = await import("./agnostic/copies");
          const copy = await store.run(async (cs) => {
            const c = await copySheet(store, source.id, cs, { folder: source.folder, ownerIds: [] });
            await store.putNote({ ...c, copyOf: source.id }, cs);
            const q = store.fieldsByNote.get(c.id)?.get("qty");
            if (q) await store.putField({ ...q, value: n }, cs);
            return store.notes.get(c.id)!;
          });
          what.note = copy;
        } catch (e: any) {
          failed.push(`Couldn't copy "${what.note.name}" for "${who.note.name}": ${String(e?.message || e).slice(0, 200)}`);
          continue;
        }
      }
    }
    try {
      // A sheet still waiting for review goes over anyway, and stays
      // waiting.
      //
      // This used to approve it on the way, on the reasoning that handing
      // something over puts it in play. That made the review pointless for
      // the thing people actually ask for: "make these twenty items and put
      // them on Andrew" either approved all twenty sight unseen, or made
      // the GM approve them first and ask again. Now it is on Andrew AND
      // still in the list, so the GM reads it in place and says yes or no
      // afterwards. Saying no takes it back off him (see `discard`).
      const runOp = await opsOf();
      const out = await runOp({ store, viewer: act.viewer, host: act.host }, {
        op: "note.attach", hostNoteId: who.note.id, noteId: what.note.id, qty: n,
      } as any) as any;
      const how = out?.already ? "was already there" : out?.how === "stacked" ? `stacked: now ×${out.qty}`
        : out?.how === "moved" ? "moved there" : out?.how === "copied" ? "a copy of it" : "added";
      made.push({
        id: String(out?.noteId || what.note.id), name: what.note.name, type: what.note.type,
        template: "", note: `${g?.note ? `${String(g.note).slice(0, 250)}, ` : ""}on ${who.note.name}${n > 1 ? ` ×${n}` : ""} (${how})`,
        ignored: [],
      });
    } catch (e: any) {
      // note.attach says exactly why in words worth passing on, e.g. that the
      // receiving sheet has no list for that kind of sheet.
      failed.push(`Couldn't put "${what.note.name}" on "${who.note.name}": ${String(e?.message || e).slice(0, 200)}`);
    }
  }
  return { made, failed };
}

/** What a tool call did, written for the model to read on the next step. */
function resultText(made: DraftResult[], failed: string[]): string {
  const lines: string[] = [];
  for (const m of made) {
    lines.push(`Done: "${m.name}" (id ${m.id})${m.ignored.length ? `: these keys aren't on that template and were dropped: ${m.ignored.join(", ")}` : ""}`);
  }
  for (const f of failed) lines.push(`Not done: ${f}`);
  if (!lines.length) lines.push("Nothing was made: the call listed no sheets.");
  return lines.join("\n");
}

export interface TurnInput {
  smith: Smith;
  store: ScopeStore;
  /** The conversation so far, oldest first: what the GM said and what the smith replied. */
  history: { role: "user" | "assistant"; text: string }[];
  /** What the GM has just said. */
  message: string;
  /** Which brain the owner would rather use. The computer unless they said otherwise. */
  prefer?: pc.Brain;
  /** Whether the owner's computer is there right now. Passed in so a turn can be tested without one. */
  pcOn?: boolean;
  /**
   * Who to act as when the smith changes the campaign itself.
   *
   * Left out, and the smith can still make and revise sheets in the review
   * folder but cannot put anything onto a character. That is the shape on
   * purpose: the power to change the campaign arrives with somebody to
   * exercise it as, rather than being the smith's by default.
   */
  act?: Acting;
}

/** Someone to act as, and the host's hooks, so sheets change exactly as they would by hand. */
export interface Acting { viewer: AgViewer; host: HostHooks }

export interface TurnOutput {
  reply: string;
  drafted: DraftResult[];
  /** Millionths of a dollar this turn cost. Zero on the owner's own computer. */
  costMicro: number;
  budget: ledger.Budget;
  /** True when the turn stopped because it had gone round the loop too many times. */
  cutShort: boolean;
  /** Which brain answered. */
  source: pc.Brain;
  /** Why the preferred brain didn't, when something else had to step in. */
  fellBack?: string;
}

/**
 * The sheets that can be given things, with their ids.
 *
 * In the message rather than the cached blocks, like what is waiting: a new
 * character would otherwise throw away the whole cached prefix, and the
 * cheap-read cache is the only reason a conversation costs pennies.
 */
function receiversText(store: ScopeStore): string {
  const takers = Array.from(store.notes.values())
    .filter((n) => !n.isTemplate && !isDraft(n) && TAKES_SHEETS.has(n.type))
    .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
  if (!takers.length) return "There are no characters or species in this campaign yet.";
  const shown = takers.slice(0, 80);
  return [
    "Sheets you can put things onto (name, then id):",
    ...shown.map((n) => `- ${n.name} (${agTypeLabel(n.type)}, id ${n.id})`),
    takers.length > shown.length ? `- ...and ${takers.length - shown.length} more; ask the GM for the name if you need one.` : "",
  ].filter(Boolean).join("\n");
}

/**
 * What each character is carrying, with the dice its rolls use, so "the bow
 * Candace has" and "every player's dagger" name things that are there. Out of
 * the cached blocks like the list of what is waiting: it changes as people
 * pick things up.
 */
export function carriedText(store: ScopeStore): string {
  const people = Array.from(store.notes.values())
    .filter((n) => !n.isTemplate && !isDraft(n) && (n.type === "character" || n.type === "npc"))
    .sort((a, b) => a.name.localeCompare(b.name))
    .slice(0, 40);
  const lines: string[] = [];
  for (const who of people) {
    const things = new Map<string, AgNote>();
    for (const l of store.linksOf(who.id)) {
      const other = store.notes.get(l.fromNoteId === who.id ? l.toNoteId : l.fromNoteId);
      if (other && !other.isTemplate && other.type === "item") things.set(other.id, other);
    }
    if (!things.size) continue;
    const said = Array.from(things.values()).sort((a, b) => a.name.localeCompare(b.name)).slice(0, 30).map((n) => {
      const qty = store.fieldsByNote.get(n.id)?.get("qty")?.value;
      const rolls = store.actionsOf(n.id).filter((a) => a.options?.roll)
        .map((a) => { const r = a.options!.roll!; return `${a.name} ${r.count === "1" ? "" : r.count}d${r.die}`; });
      return `${n.name}${typeof qty === "number" && qty !== 1 ? ` x${qty}` : ""}${rolls.length ? ` (${rolls.join(", ")})` : ""}`;
    });
    lines.push(`- ${who.name}: ${said.join("; ")}`);
  }
  return lines.length
    ? ["What each character carries (item, then its rolls). Each is a copy of the item it was handed out from:", ...lines].join("\n")
    : "Nobody is carrying anything yet.";
}

/**
 * Every item the campaign already has, once each, so the smith gives the one
 * that is there rather than making another of the same thing under a new name.
 */
export function itemsText(store: ScopeStore): string {
  const seen = new Map<string, string>();
  const items = Array.from(store.notes.values())
    .filter((n) => !n.isTemplate && n.type === "item" && baseOf(store, n).id === n.id)
    .sort((a, b) => a.name.localeCompare(b.name));
  for (const n of items) {
    const key = n.name.toLowerCase().replace(/\s+/g, " ").trim();
    if (!key || seen.has(key)) continue;
    const kind = store.fieldsByNote.get(n.id)?.get("item_type")?.value;
    seen.set(key, `${n.name}${typeof kind === "string" && kind ? ` (${kind})` : ""}`);
  }
  const names = Array.from(seen.values());
  if (!names.length) return "The campaign has no items yet.";
  return [
    "Items this campaign already has. When the GM asks for one of these, or for the same thing under another name",
    "(\"rations\" for Trail Rations), give the one that is here. Never make a new item for something on this list:",
    names.slice(0, 250).join("; ") + (names.length > 250 ? `; ...and ${names.length - 250} more` : ""),
  ].join("\n");
}

/** The kinds of sheet that hold other sheets. */
const TAKES_SHEETS = new Set(["character", "npc", "beast", "species"]);

/**
 * What is waiting for review, written for the model.
 *
 * Shared by both brains, and deliberately kept out of the cached blocks: it
 * changes every time a sheet is made, and one changing byte in a cached
 * prefix means every later request pays full price for the lot.
 */
function waitingText(store: ScopeStore): string {
  const waiting = pendingOf(store);
  return waiting.length
    ? ["Waiting for the GM's review right now:",
       ...waiting.map((n) => `- ${n.name} (${agTypeLabel(n.type)}, id ${n.id})`)].join("\n")
    : "Nothing is waiting for review.";
}

/**
 * How the owner's computer is asked to answer.
 *
 * The API path gets strict tool schemas; this path cannot, because the
 * computer is running a whole agent rather than answering one Messages
 * request. So the shapes are spelled out in words — and they are the same
 * shapes, key for key, as the two tools in ./itemSmith, so the server runs
 * the answer through exactly the same code either way. Two descriptions of
 * one shape is already one too many; three would be asking for them to drift.
 */
const PC_CONTRACT = `
# How to answer

Answer with ONE JSON object and nothing else. No explanation around it, no
markdown fence. This exact shape:

{
  "reply": "what you want to say to the GM",
  "make": [
    {
      "template": "the exact name of a template from this campaign",
      "type": "the kind of sheet it is: item, weapon_type, ability, ability_aspect, species, trait",
      "name": "what the sheet is called",
      "values": [ { "key": "damage_bonus", "value": "2" } ],
      "note": "one short line for the GM on what you made and why"
    }
  ],
  "change": [
    {
      "id": "the exact name (or id) of the sheet",
      "on": "whose: the character it is on, when the GM means one person's copy (\"the bow Candace has\"), or \"\"",
      "every_copy": "true to change every copy people carry too (\"all the players' daggers\"), or \"false\"",
      "name": "a new name, or the current one to leave it",
      "values": [ { "key": "weight", "value": "3" } ],
      "note": "one short line on what you changed"
    }
  ],
  "tune": [
    {
      "sheet": "the exact name (or id) of the sheet",
      "on": "whose: the character it is on, when the GM means one person's copy (\"the bow Candace has\"), or \"\"",
      "every_copy": "true to change every copy people carry too (\"all the players' daggers\"), or \"false\"",
      "roll": "which roll, by the name on the button: Damage, Attack, Use",
      "die": "6",
      "count": "1",
      "bonus": "",
      "costs": [ { "key": "energy", "amount": "10" } ],
      "note": "one short line on what you changed"
    }
  ],
  "picture": [
    {
      "sheet": "the exact name (or id) of the sheet to put a picture on",
      "looking_for": "what the picture should be of, in a few plain words",
      "note": "one short line for the GM"
    }
  ],
  "scrap": [
    {
      "sheet": "the exact name (or id) of a sheet waiting for review, to throw away",
      "note": "one short line on why it went"
    }
  ],
  "strip": [
    {
      "sheet": "the exact name (or id) of the sheet",
      "on": "whose: the character it is on, when the GM means one person's copy (\"the bow Candace has\"), or \"\"",
      "every_copy": "true to change every copy people carry too (\"all the players' daggers\"), or \"false\"",
      "button": "the name of a button the template brought that this thing shouldn't have",
      "note": "one short line on why it came off"
    }
  ],
  "give": [
    {
      "sheet": "the exact name (or id) of the sheet to hand over",
      "to": "the exact name (or id) of the sheet it goes onto",
      "qty": "1",
      "note": "one short line on what you did"
    }
  ]
}

Rules:

- "reply" is always there. "make", "change", "tune", "picture", "scrap",
  "strip" and "give" are [] when there is nothing to do, which is the right answer when
  you need to ask the GM something first. Ask in "reply" and leave the rest
  empty.
- Put EVERY sheet the GM asked for in the one "make" list.
- "change", "tune" and "strip" work on ANY sheet, waiting for review or
  already in play. Never tell the GM a sheet is out of reach because it was
  approved. A change to the copy on a character ("the bow Candace has": put
  the sheet's name in "sheet" or "id" and Candace in "on") also changes the
  item it was copied from, so the next one handed out matches. "every_copy"
  "true" changes every copy people carry as well: "all the players' daggers".
- "picture" finds a picture in the GM's library and puts it on a sheet. Say
  what the picture should be OF, in plain words, never a filename. The files
  are not reliably named and you have not seen them; every picture has been
  looked at and described, and your words are matched against those
  descriptions.
- "tune" changes a ROLL rather than a value: its die, how many dice, its flat
  bonus, and what it costs. A weapon's damage die and an aspect's energy cost
  live there, not among the values, so setting a value cannot reach them.
  Leave "die", "count" or "bonus" as "" to leave that part alone, and leave
  "costs" out entirely to leave the cost alone. On something you are making
  in this answer, tune it BEFORE you give it, so the copy handed over has it.
- "give" puts a sheet onto another sheet: an item into a character's
  inventory, an ability onto a character, a trait onto a species. Use it
  whenever the GM asks for something to be added to, given to or put on a
  sheet. You do NOT say where on the sheet it goes, that is worked out from
  the receiving sheet's own lists.
- You can make a thing, tune its roll, give it a picture and hand it over
  all in one answer: name it in "make", then by the same name in "tune", in
  "picture" and in "give". They happen in that order, and that is how every
  answer should look: one message from the GM, one answer that finishes the
  job. Something still waiting for review is handed over anyway and stays
  waiting, so there is never anything to approve first and never a reason
  to ask.
- "give" is what puts something on a character. Use it whenever the GM asks
  for that, including when the asking is one line at the end of a long
  list, and never ask whether to.
- "strip" takes a button off a sheet. A template brings its buttons with
  it, and the template nearest to what the GM asked for is often not an
  exact fit: the healing consumable template is the consumable template,
  so a potion that silences footsteps arrives with Heal HP and Heal a
  wound on it. Take them off. Clearing the value they use is not enough,
  because the button is still there to press.
- "scrap" throws a waiting sheet away for good. Use it when the GM says one
  of them is wrong and should go, and make the replacement in the same
  answer if they asked for one. It happens before anything in "make", so
  binning a boomerang and making a better one in one answer keeps the new
  one. Only ever a sheet still waiting for review, and only ones the GM
  named.
- Every value is a string, even a number ("2", not 2), even a tick box
  ("true", not true).
- Only use value keys the chosen template actually lists. A key it hasn't got
  is dropped and the GM is told it was.
- "type" is what the sheet IS, spelled as the template list spells it. Say
  it for every sheet. A spear somebody swings is an "item"; "weapon_type"
  is the kind of weapon, which is a different sheet. If the type and the
  template name disagree, the type wins and the right template is used,
  so an honest type is worth more than a careful name.
`;

/** The conversation, for the brain that takes one block of text rather than messages. */
function askText(store: ScopeStore, history: TurnInput["history"], message: string): string {
  const said = history.length
    ? ["# The conversation so far", ...history.map((h) => `${h.role === "user" ? "GM" : "You"}: ${h.text}`)].join("\n\n")
    : "# The conversation so far\n\n(this is the first thing said)";
  return [
    receiversText(store),
    carriedText(store),
    itemsText(store),
    waitingText(store),
    said,
    `# The GM has just said\n\n${message}`,
    PC_CONTRACT,
  ].join("\n\n---\n\n");
}

/**
 * Do what one answer asked for, whichever brain produced it.
 *
 * In this order on purpose: a sheet has to exist before it can be given, and
 * "make me a sword and put it in Ragnar's bag" is one answer, not two turns.
 */
async function runBoth(
  store: ScopeStore,
  make: PcLikeMake[],
  change: PcLikeChange[],
  gifts: Gift[],
  act?: Acting,
  tunings: Tuning[] = [],
  wants: Wanted[] = [],
  scraps: Scrap[] = [],
  client?: Anthropic | null,
  strips: Strip[] = [],
): Promise<{ made: DraftResult[]; failed: string[] }> {
  // Scrapping first, so "bin the boomerang and make a better one" doesn't
  // find two boomerangs and delete the new one.
  const s0 = await runScrap(store, Array.isArray(scraps) ? scraps : [], act);
  const a = await runDraft(store, { sheets: make });
  const b = await runRevise(store, { sheets: change });
  // Before giving, not after: a copy handed over is made from the sheet as it
  // is then, and changing the sheet afterwards doesn't reach that copy.
  const t = await runTune(store, Array.isArray(tunings) ? tunings : []);
  const x = await runStrip(store, Array.isArray(strips) ? strips : []);
  // Every sheet it just made gets a picture looked for, not only the ones
  // it remembered to ask about.
  const everything = picturesForEverything(store, a.made, Array.isArray(wants) ? wants : []);
  const p = await runPictures(store, everything, client);

  // Belt and braces: this list comes from another process on the PC path, and
  // a missing one should mean "nothing to give", not a crashed turn.
  gifts = Array.isArray(gifts) ? gifts : [];

  // Everything goes out now, with whatever picture the library could give
  // it. Sheets used to be held back while a look through the whole library
  // ran, and that look is only started by Refresh in the image library now.
  const c = gifts.length
    ? act ? await runGive(store, act, gifts)
      : { made: [], failed: ["Couldn't put anything on a sheet: this conversation isn't allowed to change the campaign."] }
    : { made: [], failed: [] };

  return {
    made: [...s0.made, ...a.made, ...b.made, ...t.made, ...x.made, ...p.made, ...c.made],
    failed: [...s0.failed, ...a.failed, ...b.failed, ...t.failed, ...x.failed, ...p.failed, ...c.failed],
  };
}

type PcLikeMake = pc.PcAnswer["make"][number];
type PcLikeChange = pc.PcAnswer["change"][number];

/**
 * Run one turn on the owner's own computer.
 *
 * Costs nothing and so checks nothing: the month's cap is about the API bill,
 * and a cap that stopped the free path too would be a cap for its own sake.
 * The answer is cut to shape in ./itemSmithPc before it gets here, and every
 * sheet is still built by the server from a real template into the review
 * folder, so the computer cannot reach past what it is for.
 */
export async function runPcTurn({ smith, store, history, message, act }: TurnInput): Promise<TurnOutput> {
  const answer = await pc.ask({
    system: `${APP_KNOWLEDGE}\n\n${campaignKnowledge(store)}`,
    ask: askText(store, history, message),
  });
  // The API client, when there is one, is only ever used to look at the
  // picture library: the thinking happened on the GM's computer.
  const { made, failed } = await runBoth(store, answer.make, answer.change, answer.give, act, answer.tune, answer.picture, answer.scrap, smith?.api ?? null, answer.strip);
  const notes = failed.length ? `\n\n${failed.map((f) => `- ${f}`).join("\n")}` : "";
  return {
    reply: (answer.reply || "(nothing said)") + notes,
    drafted: made, costMicro: 0, budget: await ledger.budget(), cutShort: false, source: "pc",
  };
}

/**
 * Run one turn, on whichever brain can.
 *
 * The owner's computer when it is awake, from any device, because the browser
 * never talks to it — it asks the server and the server decides. The API when
 * the computer is off, or when it was on and then wasn't: a computer that
 * doesn't pick the job up is the same as a computer that isn't there, so the
 * question falls through rather than hanging.
 */
export async function runTurn(input: TurnInput): Promise<TurnOutput> {
  const { smith, prefer = "pc", pcOn = pc.pcAwake() } = input;
  const hasApi = !!smith.api;
  const brain = pc.chooseBrain(prefer, pcOn, hasApi);
  if (!brain) {
    return {
      reply: prefer === "pc"
        ? "Your computer isn't connected, so there's nothing to answer with. It's set to your computer only, so nothing is going to the API: start the Arcana AI program on it and ask again."
        : "The item smith has nowhere to think right now: your computer isn't connected and there's no API key set up.",
      drafted: [], costMicro: 0, budget: await ledger.budget(), cutShort: false, source: "pc",
    };
  }

  if (brain === "pc") {
    try {
      return await runPcTurn(input);
    } catch (e: any) {
      const why = String(e?.message || e || "your computer didn't answer");
      console.error("Item smith: the owner's computer couldn't answer:", why);
      // Not even after a failure. "Your own computer" is a promise about
      // where the money goes, and a promise that quietly stops holding
      // the moment something goes wrong is not one.
      if (prefer === "pc") {
        return {
          reply: `That didn't work on your computer: ${why}. It's set to your computer only, so nothing was sent to the API and nothing was made.`,
          drafted: [], costMicro: 0, budget: await ledger.budget(), cutShort: false, source: "pc",
        };
      }
      if (!hasApi) {
        return {
          reply: `That didn't work on your computer: ${why}. There's no API key set up as a backup, so nothing was made.`,
          drafted: [], costMicro: 0, budget: await ledger.budget(), cutShort: false, source: "pc",
        };
      }
      const out = await runApiTurn(input);
      return { ...out, fellBack: why };
    }
  }
  return runApiTurn(input);
}

/**
 * Run one turn against the API.
 *
 * This checks what is left in the month's budget, and checks it again before
 * every single call rather than once at the top — a turn can make several,
 * and the cap has to hold in the middle of one as firmly as at the start.
 */
export async function runApiTurn({ smith, store, history, message, act }: TurnInput): Promise<TurnOutput> {
  if (!smith.api) throw new Error("No API key is set up");
  const budget = await ledger.budget();
  if (!budget.room) {
    return {
      reply: `The item smith has used its whole budget for ${budget.month} (${ledger.usd(budget.capMicro)}). It'll start again next month, or you can raise ITEM_SMITH_MONTHLY_USD. Running it on your own computer doesn't touch this budget at all.`,
      drafted: [], costMicro: 0, budget, cutShort: false, source: "api",
    };
  }

  // Cached, in this order, and nothing in either block may vary between
  // requests: the cache is a prefix match, so one stray timestamp here and
  // every later request pays full price for the whole lot.
  const system: Anthropic.TextBlockParam[] = [
    { type: "text", text: APP_KNOWLEDGE, cache_control: { type: "ephemeral", ttl: "1h" } },
    { type: "text", text: campaignKnowledge(store), cache_control: { type: "ephemeral", ttl: "1h" } },
  ];

  // Everything that changes goes here, after the last cached block.
  const messages: Anthropic.MessageParam[] = [
    ...history.map((h) => ({ role: h.role, content: h.text } as Anthropic.MessageParam)),
    { role: "user", content: `${receiversText(store)}\n\n${carriedText(store)}\n\n${itemsText(store)}\n\n${waitingText(store)}\n\n---\n\n${message}` },
  ];

  const drafted: DraftResult[] = [];
  let costMicro = 0;
  let reply = "";
  let cutShort = false;

  for (let step = 0; step < MAX_STEPS; step++) {
    if (step > 0) {
      // The cap holds mid-turn too: a turn that has already spent its way to
      // the line stops there rather than finishing out of politeness.
      const now = await ledger.budget();
      if (!now.room) { reply = (reply ? reply + "\n\n" : "") + `Stopped partway: that used the last of the ${now.month} budget.`; break; }
    }

    const res = await smith.api.messages.create({
      model: MODEL_FOR_SMITH,
      max_tokens: MAX_TOKENS,
      output_config: { effort: EFFORT_FOR_SMITH },
      system,
      tools: SMITH_TOOLS,
      messages,
    });
    costMicro += await ledger.record(MODEL_FOR_SMITH, res.usage);

    const said = textOf(res.content);
    if (said) reply = reply ? `${reply}\n\n${said}` : said;

    const calls = toolUsesOf(res.content);
    if (!calls.length) break;

    // Every tool_result for one assistant turn goes back in a single user
    // message; splitting them teaches the model to stop calling tools in
    // parallel.
    const results: Anthropic.ToolResultBlockParam[] = [];
    for (const call of calls) {
      const input = call.input as any;
      const { made, failed } =
        call.name === "draft" ? await runDraft(store, input)
        : call.name === "revise" ? await runRevise(store, input)
        : call.name === "give" ? await runBoth(store, [], [], Array.isArray(input?.gifts) ? input.gifts : [], act)
        : call.name === "tune" ? await runTune(store, Array.isArray(input?.rolls) ? input.rolls : [])
        : call.name === "picture" ? await runPictures(store, Array.isArray(input?.pictures) ? input.pictures : [], smith.api)
        : call.name === "scrap" ? await runScrap(store, Array.isArray(input?.sheets) ? input.sheets : [], act)
        : call.name === "strip" ? await runStrip(store, Array.isArray(input?.buttons) ? input.buttons : [])
        : { made: [], failed: [`There is no tool called "${call.name}".`] };
      drafted.push(...made);
      results.push({ type: "tool_result", tool_use_id: call.id, content: resultText(made, failed), is_error: !made.length && !!failed.length });
    }

    messages.push({ role: "assistant", content: res.content });
    messages.push({ role: "user", content: results });

    if (step === MAX_STEPS - 1) cutShort = true;
  }

  return { reply: reply || "(nothing said)", drafted, costMicro, budget: await ledger.budget(), cutShort, source: "api" };
}

/**
 * Approve sheets: out of Waiting, into Approved, and no further.
 */
/**
 * What the smith put on a sheet when it handed a draft over.
 *
 * Giving an item makes the character their own copy of it, which is the
 * right thing for an item and means the copy is a different sheet from the
 * draft the GM is reviewing. Saying no to the draft has to take that copy
 * with it, or "deny" leaves the thing it denied sitting in somebody's
 * inventory.
 *
 * A copy records what it is a copy of, so this is a lookup rather than a
 * guess. And a draft has only ever been in the review folder, so anything
 * that is a copy of one got there by being handed over.
 */
export function copiesOfDraft(store: ScopeStore, draftId: string): AgNote[] {
  return Array.from(store.notes.values()).filter((n) => !n.isTemplate && n.copyOf === draftId);
}

/**
 * Say no to drafts: off any sheet they were put on, then gone.
 *
 * The other half of giving before approving. Only ever reaches a sheet
 * still waiting and the copies that sheet made, so there is no path here to
 * anything the GM approved or made themselves.
 */
export async function discard(store: ScopeStore, ids: string[], act: Acting): Promise<{ gone: string[]; missed: string[] }> {
  const gone: string[] = [];
  const missed: string[] = [];
  const runOp = await opsOf();
  for (const id of ids) {
    const note = store.notes.get(id);
    if (!note || !isDraft(note)) { missed.push(id); continue; }
    try {
      // The copies first, while the draft is still there to recognise them by.
      for (const copy of copiesOfDraft(store, id)) {
        await runOp({ store, viewer: act.viewer, host: act.host }, { op: "note.delete", id: copy.id } as any);
      }
      await runOp({ store, viewer: act.viewer, host: act.host }, { op: "note.delete", id } as any);
      gone.push(id);
    } catch (e: any) {
      console.error("Item smith: couldn't discard a sheet:", e?.message || e);
      missed.push(id);
    }
  }
  return { gone, missed };
}

/**
 * Where a sheet goes once it is approved.
 *
 * By the template it was made from for an item, because one type
 * covers a sword, a potion and a length of rope; by its kind for
 * everything else.
 */
export function homeFolder(store: ScopeStore, note: AgNote): string {
  const template = note.templateId ? store.notes.get(note.templateId) : null;
  return homeFolderFor(note.type, template?.name ?? null);
}

export async function approve(store: ScopeStore, ids: string[]): Promise<{ approved: string[]; missed: string[] }> {
  const approved: string[] = [];
  const missed: string[] = [];
  for (const id of ids) {
    const note = store.notes.get(id);
    if (!note || !isPending(note)) { missed.push(id); continue; }
    try {
      // Out of the smith's folders and in with its own kind: a sword
      // joins Weapons, a potion joins Consumables, an ability joins
      // Abilities. It used to stop at "Item Smith/Approved/Items" on
      // the grounds that where a thing belongs is the GM's decision.
      // That is true of which shelf, and it is not worth leaving a
      // hundred sheets in a pile to be right about: filing by what the
      // thing is was never the contentious part, and it is one drag to
      // move it. A folder is only a path written on the sheet, so this
      // lands in the folder of that name the GM already made.
      await store.run(async (cs) => { await store.putNote({ ...note, folder: homeFolder(store, note) }, cs); });
      approved.push(id);
    } catch (e: any) {
      console.error("Item smith: couldn't approve a sheet:", e?.message || e);
      missed.push(id);
    }
  }
  return { approved, missed };
}
