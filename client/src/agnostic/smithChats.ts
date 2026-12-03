/**
 * Several conversations with the item smith at once.
 *
 * One panel used to mean one conversation, living in the component's own
 * state. Which made two things impossible that both want the same fix: having
 * a second conversation going, and asking something, switching away, and
 * still getting the answer. A reply that only lands if you are looking at the
 * right thing is a reply that gets lost.
 *
 * So the conversations live here instead, outside React, and the panel is a
 * view onto them. Asking something carries on whether the panel is open, shut,
 * or showing a different conversation — the answer goes where it was asked
 * rather than wherever you happen to be.
 *
 * Kept per person and per campaign, in this browser only. They are notes to
 * yourself about what you were in the middle of, not campaign data: another
 * GM on the same campaign has their own, and nothing here is worth a row in a
 * database.
 */

export interface SmithDrafted {
  id: string; name: string; type: string; template: string; note: string; ignored: string[];
}

export interface SmithTurn {
  role: "user" | "assistant";
  text: string;
  drafted?: SmithDrafted[];
  cost?: number;
  source?: "pc" | "api";
  fellBack?: string;
  /** The turn ran out of steps partway. Kept on the turn rather than shown as a toast, so it is still there later. */
  cutShort?: boolean;
}

export interface Chat {
  id: string;
  /** Taken from the first thing said, so the list reads as what you asked rather than "Chat 3". */
  title: string;
  turns: SmithTurn[];
  /** Waiting on an answer right now. Never saved: a reload has nothing in flight. */
  busy: boolean;
  /** Last touched, for ordering. */
  at: number;
}

export interface Chats {
  list: Chat[];
  currentId: string;
}

/** How many conversations to keep, and how much of each. */
export const MAX_CHATS = 20;
export const MAX_TURNS = 60;

export const newId = () =>
  (globalThis.crypto?.randomUUID?.() ?? `c${Date.now()}${Math.random().toString(36).slice(2, 8)}`);

export const emptyChat = (): Chat => ({ id: newId(), title: "New chat", turns: [], busy: false, at: Date.now() });

/**
 * What to call a conversation, from the first thing said in it.
 *
 * One line, trimmed to something that fits the panel. A conversation nobody
 * has said anything in yet keeps its placeholder.
 */
export function titleOf(text: string): string {
  const one = String(text ?? "").replace(/\s+/g, " ").trim();
  if (!one) return "New chat";
  return one.length > 44 ? `${one.slice(0, 43).trimEnd()}…` : one;
}

/** Newest first, so the list reads as what you were just doing. */
export const ordered = (list: Chat[]): Chat[] => [...list].sort((a, b) => b.at - a.at);

/**
 * Keep it to a sensible size.
 *
 * Trimming the oldest conversations and the oldest turns within them, and
 * never a conversation that is waiting on an answer — dropping that would
 * throw away a reply that is already on its way.
 */
export function trimmed(chats: Chats): Chats {
  const kept = ordered(chats.list).filter((c, i) => i < MAX_CHATS || c.busy || c.id === chats.currentId);
  const list = kept.map((c) => (c.turns.length > MAX_TURNS ? { ...c, turns: c.turns.slice(-MAX_TURNS) } : c));
  return { list, currentId: list.some((c) => c.id === chats.currentId) ? chats.currentId : (list[0]?.id ?? "") };
}

/** Everything but what is in flight, which never survives a reload anyway. */
export function forSaving(chats: Chats): Chats {
  return { ...trimmed(chats), list: trimmed(chats).list.map((c) => ({ ...c, busy: false })) };
}

/** A saved blob, read back defensively: it is a year-old string from a browser. */
export function fromSaved(raw: string | null): Chats | null {
  if (!raw) return null;
  try {
    const d = JSON.parse(raw);
    if (!d || !Array.isArray(d.list)) return null;
    const list: Chat[] = d.list
      .filter((c: any) => c && typeof c.id === "string" && Array.isArray(c.turns))
      .map((c: any) => ({
        id: String(c.id),
        title: typeof c.title === "string" && c.title ? c.title : "New chat",
        at: Number(c.at) || 0,
        busy: false,
        turns: c.turns
          .filter((t: any) => t && (t.role === "user" || t.role === "assistant") && typeof t.text === "string")
          .map((t: any) => ({
            role: t.role, text: String(t.text),
            drafted: Array.isArray(t.drafted) ? t.drafted : undefined,
            cost: typeof t.cost === "number" ? t.cost : undefined,
            source: t.source === "pc" || t.source === "api" ? t.source : undefined,
            fellBack: typeof t.fellBack === "string" ? t.fellBack : undefined,
            cutShort: t.cutShort === true ? true : undefined,
          })),
      }));
    if (!list.length) return null;
    return trimmed({ list, currentId: typeof d.currentId === "string" ? d.currentId : list[0].id });
  } catch { return null; }
}

/** Replace one conversation, leaving the others alone. */
export function withChat(chats: Chats, id: string, change: (c: Chat) => Chat): Chats {
  return { ...chats, list: chats.list.map((c) => (c.id === id ? change(c) : c)) };
}

/** Add a turn to one conversation, and name it if this is the first thing said. */
export function withTurn(chats: Chats, id: string, turn: SmithTurn): Chats {
  return withChat(chats, id, (c) => ({
    ...c,
    at: Date.now(),
    title: c.turns.length === 0 && turn.role === "user" ? titleOf(turn.text) : c.title,
    turns: [...c.turns, turn],
  }));
}

/**
 * Start a new conversation, or go to the empty one already waiting.
 *
 * Pressing "new chat" twice should not leave two blank conversations sat
 * next to each other, so an untouched one is reused.
 */
export function started(chats: Chats): Chats {
  const blank = chats.list.find((c) => !c.turns.length && !c.busy);
  if (blank) return { ...chats, currentId: blank.id, list: chats.list.map((c) => (c.id === blank.id ? { ...c, at: Date.now() } : c)) };
  const chat = emptyChat();
  return trimmed({ list: [chat, ...chats.list], currentId: chat.id });
}

/**
 * Throw one away.
 *
 * Never the last one: closing the only conversation leaves an empty one
 * rather than nothing, because nothing has no box to type in.
 */
export function closed(chats: Chats, id: string): Chats {
  const left = chats.list.filter((c) => c.id !== id);
  if (!left.length) { const chat = emptyChat(); return { list: [chat], currentId: chat.id }; }
  const current = chats.currentId === id ? ordered(left)[0].id : chats.currentId;
  return { list: left, currentId: current };
}

/** The conversation being looked at. */
export const currentOf = (chats: Chats): Chat =>
  chats.list.find((c) => c.id === chats.currentId) ?? ordered(chats.list)[0] ?? emptyChat();

/** How many are waiting on an answer, for the badge on the panel. */
export const busyCount = (chats: Chats): number => chats.list.filter((c) => c.busy).length;
