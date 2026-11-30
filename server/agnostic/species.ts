/**
 * A species hands its traits to everyone who is one.
 *
 * The rule the whole file exists to keep: a character of a species has, at
 * all times, exactly the traits that species grants — no more, none missing,
 * whichever end the change came from. Add a trait to Dwarf and every dwarf
 * at the table has it a moment later; take it off and it goes from all of
 * them; change a character's species and its granted traits are swapped for
 * the new lot. Nobody has to remember to do anything.
 *
 * Each member gets its own COPY of the trait, not a share of one. That is
 * how the rest of the app already works — a character's items and abilities
 * are its own copies — and it matters here for the same reason: a GM can
 * tune one dwarf's version of a trait without quietly changing it for every
 * other dwarf in the world. The copies land in the character's ordinary
 * Traits list, beside the ones it was given by hand, because to everyone
 * playing it there is no difference: a trait is a trait.
 *
 * A picker and a connection
 * -------------------------
 * The GM picks a species in the Species box at the top of the sheet — a
 * plain choice, because picking what you are should be picking from a list.
 * Behind it the server keeps a connection between the character and the
 * species sheet, and that is what the species' own effects and its list of
 * members run on. Two things in step rather than one, which is a cost, but
 * the alternative is either a picker that nothing can follow or a list block
 * where a one-of-a-kind choice ought to be.
 *
 *   trait     --of_species-->  species    (the species' list: granted_traits)
 *   species   --members----->  character  (kept in step with the box)
 *   copy      --holder------>  character  (the character's Traits list)
 *
 * The last one uses "holder" and "traits", the same as a trait added by
 * hand, so every bit of machinery already written for traits — their
 * effects, their rolls, who may see them — works on these with nothing
 * added, and they appear where a player already looks.
 */
import { randomUUID } from "crypto";
import type { AgNote } from "@shared/agnostic/types";
import type { ChangeSet, ScopeStore } from "./store";
import { copySheet } from "./copies";
import { CA_COPIES_FOLDER, OF_SPECIES_LABEL, MEMBERS_LABEL, SPECIES_FIELD, NO_SPECIES } from "./kits/ca";

const HOLDER = "holder";
const TRAITS = "traits";
const isPerson = (n?: AgNote) => !!n && (n.type === "character" || n.type === "npc" || n.type === "beast");
/** A copy remembers what it came from, so one trait and its copies all answer to the same id. */
const rootOf = (n: AgNote) => n.copyOf ?? n.id;

/** Every species sheet in the campaign, by name. */
export function allSpecies(store: ScopeStore): AgNote[] {
  return Array.from(store.notes.values())
    .filter((n) => n.type === "species" && !n.isTemplate)
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** The species of that name, if there is one. Names are what the box holds, so this is how it is found. */
export function speciesByName(store: ScopeStore, name: string): AgNote | null {
  const want = String(name ?? "").trim().toLowerCase();
  if (!want || want === NO_SPECIES.toLowerCase()) return null;
  return allSpecies(store).find((n) => n.name.trim().toLowerCase() === want) ?? null;
}

/** What the character's Species box says. */
export function speciesNameOn(store: ScopeStore, characterId: string): string {
  const f = store.fieldsByNote.get(characterId)?.get(SPECIES_FIELD);
  return f ? String(f.value ?? "").trim() : "";
}

/** The species a character is connected to — the plumbing behind the box. */
export function speciesOf(store: ScopeStore, characterId: string): AgNote | null {
  for (const l of store.linksOf(characterId)) {
    if (l.toNoteId === characterId && l.label === MEMBERS_LABEL) {
      const n = store.notes.get(l.fromNoteId);
      if (n?.type === "species") return n;
    }
  }
  return null;
}

/** Everyone connected to this species. */
export function membersOf(store: ScopeStore, speciesId: string): AgNote[] {
  return store.linksOf(speciesId)
    .filter((l) => l.fromNoteId === speciesId && l.label === MEMBERS_LABEL)
    .map((l) => store.notes.get(l.toNoteId))
    .filter((n): n is AgNote => isPerson(n));
}

/** The traits this species grants — the originals, which members get copies of. */
export function traitsOfSpecies(store: ScopeStore, speciesId: string): AgNote[] {
  return store.linksOf(speciesId)
    .filter((l) => l.toNoteId === speciesId && l.label === OF_SPECIES_LABEL)
    .map((l) => store.notes.get(l.fromNoteId))
    .filter((n): n is AgNote => !!n && n.type === "trait")
    .sort((a, b) => a.name.localeCompare(b.name));
}

/** Everything in a character's Traits list, with the connection that puts it there. */
function traitsOn(store: ScopeStore, characterId: string): { note: AgNote; linkId: string }[] {
  return store.linksOf(characterId)
    .filter((l) => l.toNoteId === characterId && l.reverseLabel === TRAITS)
    .map((l) => ({ note: store.notes.get(l.fromNoteId)!, linkId: l.id }))
    .filter((x) => !!x.note && x.note.type === "trait");
}

/**
 * Make a character's traits match the species in its box.
 *
 * Safe to call at any time and as often as you like: it works out the
 * difference and does only that, so calling it when nothing has changed does
 * nothing at all.
 *
 * What leaves is worked out from the species it *was*, read off the
 * connection before that connection is moved. That is the only reliable
 * answer — once the box says Elf there is nothing left on the character to
 * say it used to say Dwarf.
 */
export async function applySpecies(store: ScopeStore, characterId: string, cs: ChangeSet): Promise<void> {
  const character = store.notes.get(characterId);
  if (!isPerson(character) || character!.isTemplate) return;

  const want = speciesByName(store, speciesNameOn(store, characterId));
  const had = speciesOf(store, characterId);

  if (had?.id !== want?.id) {
    const leaving = new Set(had ? traitsOfSpecies(store, had.id).map(rootOf) : []);
    const arriving = new Set(want ? traitsOfSpecies(store, want.id).map(rootOf) : []);
    // Off with the old — but not with anything the new species also grants,
    // which stays exactly as it is rather than being deleted and remade.
    // Remaking it would throw away whatever the GM had changed on it.
    for (const t of traitsOn(store, characterId)) {
      const root = rootOf(t.note);
      if (!leaving.has(root) || arriving.has(root)) continue;
      await store.removeLink(t.linkId, cs);
      await store.removeNote(t.note.id, cs);
    }
    // Move the connection to match the box.
    for (const l of store.linksOf(characterId)) {
      if (l.toNoteId === characterId && l.label === MEMBERS_LABEL && store.notes.get(l.fromNoteId)?.type === "species") {
        await store.removeLink(l.id, cs);
      }
    }
    if (want) {
      await store.putLink({
        id: randomUUID(), fromNoteId: want.id, toNoteId: characterId,
        label: MEMBERS_LABEL, reverseLabel: SPECIES_FIELD,
        acl: { view: "inherit", edit: "inherit" }, createdAt: Date.now(),
      }, cs);
    }
  }

  // On with anything the species grants that this character hasn't got. A
  // trait it already has by hand counts: one copy of a trait is enough, and
  // two of the same would both be doing their effects.
  if (!want) return;
  const here = new Set(traitsOn(store, characterId).map((t) => rootOf(t.note)));
  for (const trait of traitsOfSpecies(store, want.id)) {
    if (here.has(rootOf(trait))) continue;
    const copy = await copySheet(store, trait.id, cs, { folder: CA_COPIES_FOLDER, ownerIds: [...(character!.ownerIds ?? [])] });
    await store.putLink({
      id: randomUUID(), fromNoteId: copy.id, toNoteId: characterId,
      label: HOLDER, reverseLabel: TRAITS,
      acl: { view: "inherit", edit: "inherit" }, createdAt: Date.now(),
    }, cs);
    here.add(rootOf(trait));
  }
}

/** Bring every member of a species back into step — after its trait list changes. */
export async function syncSpeciesMembers(store: ScopeStore, speciesId: string, cs: ChangeSet): Promise<void> {
  for (const m of membersOf(store, speciesId)) await applySpecies(store, m.id, cs);
}

/**
 * Put the campaign's species in every character's Species box as the choices.
 *
 * The box holds a name, so the list of names has to be kept current — a
 * species made, renamed or deleted changes what every character may be. Run
 * on every one of those, and on the templates too, so a character made after
 * the fact starts with the same list.
 */
export async function refreshSpeciesChoices(store: ScopeStore, cs: ChangeSet): Promise<void> {
  const choices = [NO_SPECIES, ...allSpecies(store).map((n) => n.name)];
  const same = (a: string[] | undefined) => !!a && a.length === choices.length && a.every((x, i) => x === choices[i]);
  for (const note of Array.from(store.notes.values())) {
    const f = store.fieldsByNote.get(note.id)?.get(SPECIES_FIELD);
    if (!f || f.type !== "select" || same(f.options?.choices)) continue;
    await store.putField({ ...f, options: { ...f.options, choices: [...choices] } }, cs);
  }
}

/**
 * A species was renamed: every character that was one says the new name.
 *
 * Without this the box would hold a name nothing answers to any more, and
 * the character would quietly lose its traits the next time anything was
 * worked out. The connection is what says who was one, so a rename reaches
 * exactly the right characters and no others.
 */
export async function renameSpeciesOn(store: ScopeStore, speciesId: string, newName: string, cs: ChangeSet): Promise<void> {
  for (const m of membersOf(store, speciesId)) {
    const f = store.fieldsByNote.get(m.id)?.get(SPECIES_FIELD);
    if (f && String(f.value ?? "") !== newName) await store.putField({ ...f, value: newName }, cs);
  }
}

/**
 * Take one trait back off everyone who has it for being this species.
 *
 * Needed as its own step because granted and chosen traits share one list.
 * When a species stops granting something, there is nothing left on the
 * character to say that copy came from the species rather than from the GM
 * — so the answer has to come from the change itself, which names the trait
 * exactly. Works whether or not the trait sheet still exists: a copy points
 * at the original by id either way.
 */
export async function revokeTrait(store: ScopeStore, speciesId: string, traitId: string, cs: ChangeSet): Promise<void> {
  const trait = store.notes.get(traitId);
  const root = trait ? rootOf(trait) : traitId;
  for (const m of membersOf(store, speciesId)) {
    for (const t of traitsOn(store, m.id)) {
      if (rootOf(t.note) !== root) continue;
      await store.removeLink(t.linkId, cs);
      await store.removeNote(t.note.id, cs);
    }
  }
}

/** Every species that grants this trait — for when the trait sheet itself is deleted. */
export function speciesGranting(store: ScopeStore, traitId: string): AgNote[] {
  return store.linksOf(traitId)
    .filter((l) => l.fromNoteId === traitId && l.label === OF_SPECIES_LABEL)
    .map((l) => store.notes.get(l.toNoteId))
    .filter((n): n is AgNote => n?.type === "species");
}

/**
 * Everything a change to a connection means for species traits.
 *
 * Only one kind of connection is made by hand now — a trait being given to
 * or taken off a species — so that is all this watches for. The membership
 * connection is the server's own doing and never arrives here.
 *
 * `gone` says which way: a trait taken off a species has to be named and
 * revoked, because by the time anyone looks the species no longer says it
 * ever granted it.
 */
export async function afterLinkChange(
  store: ScopeStore,
  link: { id?: string; fromNoteId: string; toNoteId: string; label: string },
  cs: ChangeSet,
  gone = false,
): Promise<void> {
  if (link.label !== OF_SPECIES_LABEL) return;
  if (store.notes.get(link.toNoteId)?.type !== "species") return;
  if (gone) await revokeTrait(store, link.toNoteId, link.fromNoteId, cs);
  await syncSpeciesMembers(store, link.toNoteId, cs);
}
