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
import type { ScopeStore } from "./agnostic/store";
import type { AgNote } from "@shared/agnostic/types";
import { agTypeLabel } from "@shared/agnostic/types";
import { normalizeFolder } from "@shared/agnostic/folders";
import * as agSnap from "./agnostic/snapshot";
import {
  type Smith, MODEL_FOR_SMITH, EFFORT_FOR_SMITH, MAX_TOKENS, MAX_STEPS,
  SMITH_ROOT, SMITH_WAITING, SMITH_APPROVED, SMITH_TOOLS, coerce, textOf, toolUsesOf,
  pendingFolderFor, approvedFolderFor, isPending, isSmithMade,
} from "./itemSmith";
import { APP_KNOWLEDGE, campaignKnowledge, SMITH_TYPES } from "./itemSmithKnowledge";
import * as ledger from "./itemSmithBudget";

/** Everything currently waiting, oldest first. */
// Filing is defined next to the folder itself; re-exported so callers have
// one place to reach for everything about what is waiting.
export { pendingFolderFor, approvedFolderFor, isPending, isSmithMade };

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

/** A template by name, among the kinds the smith may build from. */
function findTemplate(store: ScopeStore, name: string): AgNote | undefined {
  const want = name.trim().toLowerCase();
  const smithable = new Set<string>(SMITH_TYPES);
  const of = Array.from(store.notes.values()).filter((n) => n.isTemplate && smithable.has(n.type));
  return of.find((n) => n.name.toLowerCase() === want)
    // A near miss ("Weapons" for "Weapon") is worth catching: the alternative
    // is throwing away a whole turn the GM has already paid for.
    ?? of.find((n) => n.name.toLowerCase().replace(/s$/, "") === want.replace(/s$/, ""));
}

/** Make the sheets one `draft` call asked for. */
async function runDraft(store: ScopeStore, input: any): Promise<{ made: DraftResult[]; failed: string[] }> {
  const made: DraftResult[] = [];
  const failed: string[] = [];
  const sheets = Array.isArray(input?.sheets) ? input.sheets : [];

  for (const s of sheets) {
    const templateName = String(s?.template ?? "");
    const name = String(s?.name ?? "").trim().slice(0, 200);
    const template = findTemplate(store, templateName);
    if (!template) { failed.push(`No template called "${templateName}" — nothing made for "${name}".`); continue; }
    if (!name) { failed.push(`A sheet from "${templateName}" had no name, so it was skipped.`); continue; }

    const pairs: { key: string; value: string }[] = Array.isArray(s?.values) ? s.values : [];
    const ignored: string[] = [];
    try {
      await store.run(async (cs) => {
        const snapshot = await agSnap.takeSnapshot(store, template.id);
        const node = await agSnap.createFromSnapshot(
          store, snapshot,
          { name, folder: pendingFolderFor(template.type), ownerIds: [] },
          cs, { fromTemplateId: template.id },
        );
        const fields = store.fieldsByNote.get(node.id);
        for (const { key, value } of pairs) {
          const f = fields?.get(String(key));
          // A formula works itself out, so writing to one does nothing; an
          // invented key has nowhere to go. Both are told to the GM rather
          // than failing the sheet, which is usually right apart from them.
          if (!f || f.type === "formula") { ignored.push(String(key)); continue; }
          await store.putField({ ...f, value: coerce(String(value), f.type) }, cs);
        }
        made.push({
          id: node.id, name, type: template.type, template: template.name,
          note: String(s?.note ?? "").slice(0, 300), ignored,
        });
      });
    } catch (e: any) {
      console.error("Item smith: couldn't make a sheet:", e?.message || e);
      failed.push(`"${name}" couldn't be made.`);
    }
  }
  return { made, failed };
}

/** Change sheets already waiting. Only what is named is touched. */
async function runRevise(store: ScopeStore, input: any): Promise<{ made: DraftResult[]; failed: string[] }> {
  const made: DraftResult[] = [];
  const failed: string[] = [];
  const sheets = Array.isArray(input?.sheets) ? input.sheets : [];

  for (const s of sheets) {
    const id = String(s?.id ?? "");
    const note = store.notes.get(id);
    // Only ever a sheet that is waiting for review. A conversation must not
    // be able to reach into the campaign proper and rewrite something the GM
    // already approved.
    if (!note || !isPending(note)) { failed.push(`Nothing waiting with the id "${id}".`); continue; }

    const pairs: { key: string; value: string }[] = Array.isArray(s?.values) ? s.values : [];
    const ignored: string[] = [];
    const newName = String(s?.name ?? "").trim().slice(0, 200);
    try {
      await store.run(async (cs) => {
        if (newName && newName !== note.name) await store.putNote({ ...note, name: newName }, cs);
        const fields = store.fieldsByNote.get(note.id);
        for (const { key, value } of pairs) {
          const f = fields?.get(String(key));
          if (!f || f.type === "formula") { ignored.push(String(key)); continue; }
          await store.putField({ ...f, value: coerce(String(value), f.type) }, cs);
        }
      });
      made.push({
        id: note.id, name: newName || note.name, type: note.type,
        template: "", note: String(s?.note ?? "").slice(0, 300), ignored,
      });
    } catch (e: any) {
      console.error("Item smith: couldn't change a sheet:", e?.message || e);
      failed.push(`"${note.name}" couldn't be changed.`);
    }
  }
  return { made, failed };
}

/** What a tool call did, written for the model to read on the next step. */
function resultText(made: DraftResult[], failed: string[]): string {
  const lines: string[] = [];
  for (const m of made) {
    lines.push(`Done: "${m.name}" (id ${m.id})${m.ignored.length ? ` — these keys aren't on that template and were dropped: ${m.ignored.join(", ")}` : ""}`);
  }
  for (const f of failed) lines.push(`Not done: ${f}`);
  if (!lines.length) lines.push("Nothing was made — the call listed no sheets.");
  return lines.join("\n");
}

export interface TurnInput {
  smith: Smith;
  store: ScopeStore;
  /** The conversation so far, oldest first: what the GM said and what the smith replied. */
  history: { role: "user" | "assistant"; text: string }[];
  /** What the GM has just said. */
  message: string;
}

export interface TurnOutput {
  reply: string;
  drafted: DraftResult[];
  /** Millionths of a dollar this turn cost. */
  costMicro: number;
  budget: ledger.Budget;
  /** True when the turn stopped because it had gone round the loop too many times. */
  cutShort: boolean;
}

/**
 * Run one turn.
 *
 * The caller has already checked who is asking. This checks what is left in
 * the month's budget, and checks it again before every single call to the
 * API rather than once at the top — a turn can make several, and the cap has
 * to hold in the middle of one as firmly as at the start.
 */
export async function runTurn({ smith, store, history, message }: TurnInput): Promise<TurnOutput> {
  const budget = await ledger.budget();
  if (!budget.room) {
    return {
      reply: `The item smith has used its whole budget for ${budget.month} (${ledger.usd(budget.capMicro)}). It'll start again next month, or you can raise ITEM_SMITH_MONTHLY_USD.`,
      drafted: [], costMicro: 0, budget, cutShort: false,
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
  const waiting = pendingOf(store);
  const waitingText = waiting.length
    ? ["Waiting for the GM's review right now:",
       ...waiting.map((n) => `- ${n.name} (${agTypeLabel(n.type)}, id ${n.id})`)].join("\n")
    : "Nothing is waiting for review.";

  const messages: Anthropic.MessageParam[] = [
    ...history.map((h) => ({ role: h.role, content: h.text } as Anthropic.MessageParam)),
    { role: "user", content: `${waitingText}\n\n---\n\n${message}` },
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

    const res = await smith.client.messages.create({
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
      const { made, failed } =
        call.name === "draft" ? await runDraft(store, call.input)
        : call.name === "revise" ? await runRevise(store, call.input)
        : { made: [], failed: [`There is no tool called "${call.name}".`] };
      drafted.push(...made);
      results.push({ type: "tool_result", tool_use_id: call.id, content: resultText(made, failed), is_error: !made.length && !!failed.length });
    }

    messages.push({ role: "assistant", content: res.content });
    messages.push({ role: "user", content: results });

    if (step === MAX_STEPS - 1) cutShort = true;
  }

  return { reply: reply || "(nothing said)", drafted, costMicro, budget: await ledger.budget(), cutShort };
}

/**
 * Approve sheets: out of Waiting, into Approved, and no further.
 */
export async function approve(store: ScopeStore, ids: string[]): Promise<{ approved: string[]; missed: string[] }> {
  const approved: string[] = [];
  const missed: string[] = [];
  for (const id of ids) {
    const note = store.notes.get(id);
    if (!note || !isPending(note)) { missed.push(id); continue; }
    try {
      // Out of Waiting and into Approved, and no further. Where a thing
      // belongs in the campaign is a decision, and making it quietly on
      // somebody's behalf is how a sheet ends up somewhere nobody meant to
      // put it. Approving says "this is good"; moving it says "this is
      // where it goes". Drag it wherever you like from here.
      await store.run(async (cs) => { await store.putNote({ ...note, folder: approvedFolderFor(note.type) }, cs); });
      approved.push(id);
    } catch (e: any) {
      console.error("Item smith: couldn't approve a sheet:", e?.message || e);
      missed.push(id);
    }
  }
  return { approved, missed };
}
