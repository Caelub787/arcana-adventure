/**
 * Who may read a language.
 *
 * The key on a language sheet is the secret half: whoever has it can
 * read every passage ever written in that language. It is kept from
 * everyone else by the server, not by the page, so the developer tools
 * are no way round it.
 *
 * Who gets it has to follow the fiction rather than being a list the GM
 * keeps by hand, or it will be wrong within a week. So: the players of
 * the characters that have this language on their sheets, worked out
 * from the connections between them, and written onto the language as
 * its users every time one of those connections changes.
 *
 * That is also what makes it live. The users of a sheet are part of
 * what the server sends down the same channel as everything else, so a
 * character handed a language mid-session means its player can read the
 * page they already have open, with nothing to reload and no second
 * mechanism to go wrong.
 */
import type { ChangeSet, ScopeStore } from "./store";
import type { AgLink, AgNote } from "@shared/agnostic/types";

/** The connection a character makes to a language it can read. */
export const SPEAKS_LABEL = "languages";
/** What the language's own sheet calls the other end of it. */
export const SPOKEN_BY_LABEL = "speakers";

/** Kinds of sheet that can know a language. */
const CAN_SPEAK = new Set(["character", "npc", "beast"]);

/**
 * Point the language at everyone who can read it.
 *
 * Owners rather than a separate list, because the sheet's own rules
 * already say the key is for its owners and its users: this just keeps
 * the users right.
 */
export async function syncLanguageReaders(store: ScopeStore, langId: string, cs: ChangeSet): Promise<void> {
  const lang = store.notes.get(langId);
  if (!lang || lang.type !== "language") return;

  const readers = new Set<string>();
  for (const l of store.linksOf(langId)) {
    const otherId = l.fromNoteId === langId ? l.toNoteId : l.fromNoteId;
    const who = store.notes.get(otherId);
    if (!who || !CAN_SPEAK.has(who.type)) continue;
    for (const owner of who.ownerIds ?? []) readers.add(owner);
    for (const user of who.userIds ?? []) readers.add(user);
  }

  const now = Array.from(readers).sort();
  const was = (lang.userIds ?? []).slice().sort();
  if (now.length === was.length && now.every((id, i) => id === was[i])) return;
  await store.putNote({ ...lang, userIds: now }, cs);
}

/** Either end of a connection that touches a language, after it changed. */
export async function afterLanguageLink(store: ScopeStore, link: Pick<AgLink, "fromNoteId" | "toNoteId">, cs: ChangeSet): Promise<void> {
  for (const id of [link.fromNoteId, link.toNoteId]) {
    if (store.notes.get(id)?.type === "language") await syncLanguageReaders(store, id, cs);
  }
}

/**
 * A character changed hands, so every language it can read changes with it.
 *
 * Without this, handing a character to another player leaves the old
 * player able to read everything that character knew.
 */
export async function afterSpeakerOwnersChanged(store: ScopeStore, note: AgNote, cs: ChangeSet): Promise<void> {
  if (!CAN_SPEAK.has(note.type)) return;
  for (const l of store.linksOf(note.id)) {
    const otherId = l.fromNoteId === note.id ? l.toNoteId : l.fromNoteId;
    if (store.notes.get(otherId)?.type === "language") await syncLanguageReaders(store, otherId, cs);
  }
}
