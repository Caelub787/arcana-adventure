/**
 * Where the conversations actually live, and the one place that talks to the
 * smith.
 *
 * Outside React on purpose. A request started in the panel has to finish
 * whether the panel is open, shut, or showing a different conversation —
 * otherwise "ask, switch away, come back" loses the answer, and that is half
 * of what having several conversations is for.
 *
 * The pure rules about conversations are next door in ./smithChats; this is
 * the bit with the fetch, the browser storage and the subscriptions.
 */
import {
  type Chats, type SmithTurn, emptyChat, forSaving, fromSaved, started, closed,
  trimmed, withChat, withTurn,
} from "./smithChats";

/** One set of conversations per person per campaign, in this browser. */
export const keyFor = (userId: string, campaignId: string) => `ag-smith-chats:${userId}:${campaignId}`;

const states = new Map<string, Chats>();
const watchers = new Map<string, Set<() => void>>();

const fresh = (): Chats => { const c = emptyChat(); return { list: [c], currentId: c.id }; };

function read(key: string): Chats {
  const known = states.get(key);
  if (known) return known;
  let from: Chats | null = null;
  try { from = fromSaved(localStorage.getItem(key)); } catch { /* private mode, or no storage */ }
  const now = from ?? fresh();
  states.set(key, now);
  return now;
}

function write(key: string, next: Chats): void {
  states.set(key, next);
  try { localStorage.setItem(key, JSON.stringify(forSaving(next))); } catch { /* not worth failing over */ }
  for (const tell of Array.from(watchers.get(key) ?? [])) tell();
}

/** React's useSyncExternalStore needs these two. */
export function subscribe(key: string, tell: () => void): () => void {
  const set = watchers.get(key) ?? new Set<() => void>();
  watchers.set(key, set);
  set.add(tell);
  return () => { set.delete(tell); };
}
export const snapshot = (key: string): Chats => read(key);

/** Change them, however. */
const change = (key: string, how: (c: Chats) => Chats) => write(key, trimmed(how(read(key))));

export const startChat = (key: string) => change(key, started);
export const closeChat = (key: string, id: string) => change(key, (c) => closed(c, id));
export const showChat = (key: string, id: string) => change(key, (c) => ({ ...c, currentId: id }));

/** Forget the lot. */
export function clearChats(key: string): void {
  states.delete(key);
  try { localStorage.removeItem(key); } catch { /* nothing to remove */ }
  write(key, fresh());
}

/** For tests. */
export function forget(key: string): void { states.delete(key); watchers.delete(key); }

/**
 * Say something, and put the answer where it was asked.
 *
 * The conversation's id is captured here and used when the answer lands, so
 * it goes to that conversation however long it takes and whatever is on
 * screen by then. A conversation already waiting is left alone: one question
 * at a time within a conversation, as many conversations as you like.
 */
export async function say(key: string, chatId: string, campaignId: string, message: string): Promise<void> {
  const text = message.trim();
  if (!text) return;
  const chat = read(key).list.find((c) => c.id === chatId);
  if (!chat || chat.busy) return;

  // What the smith is told: this conversation only, never another's.
  const history = chat.turns.map((t) => ({ role: t.role, text: t.text }));
  change(key, (c) => withChat(withTurn(c, chatId, { role: "user", text }), chatId, (x) => ({ ...x, busy: true })));

  let turn: SmithTurn;
  try {
    const res = await fetch("/api/ca/item-smith/chat", {
      method: "POST", credentials: "include",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ campaignId, message: text, history }),
    });
    const body = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(body.error || "That didn't work");
    turn = {
      role: "assistant", text: body.reply, drafted: body.drafted ?? [], cost: body.cost,
      source: body.source, fellBack: body.fellBack, cutShort: body.cutShort === true ? true : undefined,
    };
  } catch (e: any) {
    turn = { role: "assistant", text: `— ${e?.message || "that didn't work"} —` };
  }
  change(key, (c) => withChat(withTurn(c, chatId, turn), chatId, (x) => ({ ...x, busy: false })));
}
