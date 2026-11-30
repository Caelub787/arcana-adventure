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
 * other dwarf in the world.
 *
 * How the connections lie
 * -----------------------
 * A link is written from one sheet's point of view and read from both: the
 * sheet it points from sees `label`, the sheet it points to sees
 * `reverseLabel`.
 *
 *   trait     --of_species-->  species    (species' list: granted_traits)
 *   species   --members----->  character  (character's list: species)
 *   copy      --holder------>  character  (character's list: species_traits)
 *
 * The last one is the point of the design. A granted trait reaches its
 * character by "holder", exactly as a trait added by hand does, so every bit
 * of machinery that already works on traits — their effects, their rolls,
 * who may see them — works on these with nothing added. Only the name the
 * character's page uses for the list differs, and that is what lets us tell
 * granted traits from chosen ones without marking anything.
 */
import { randomUUID } from "crypto";
import type { AgNote } from "@shared/agnostic/types";
import type { ChangeSet, ScopeStore } from "./store";
import { copySheet } from "./copies";
import {
  CA_COPIES_FOLDER, OF_SPECIES_LABEL, SPECIES_LABEL, MEMBERS_LABEL, SPECIES_TRAITS_ON_CHARACTER,
} from "./kits/ca";

const HOLDER = "holder";
const isPerson = (n?: AgNote) => !!n && (n.type === "character" || n.type === "npc");

/** The species a character has picked, if any. At most one is ever kept (see pickSpecies). */
export function speciesOf(store: ScopeStore, characterId: string): AgNote | null {
  for (const l of store.linksOf(characterId)) {
    if (l.toNoteId === characterId && l.label === MEMBERS_LABEL) {
      const n = store.notes.get(l.fromNoteId);
      if (n?.type === "species") return n;
    }
  }
  return null;
}

/** Everyone who has picked this species. */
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

/** The copies a character is holding because of its species, with the link that attaches each. */
function grantedOn(store: ScopeStore, characterId: string): { note: AgNote; linkId: string }[] {
  return store.linksOf(characterId)
    .filter((l) => l.toNoteId === characterId && l.reverseLabel === SPECIES_TRAITS_ON_CHARACTER)
    .map((l) => ({ note: store.notes.get(l.fromNoteId)!, linkId: l.id }))
    .filter((x) => !!x.note);
}

/**
 * Make a character's granted traits match its species. Safe to call at any
 * time and as often as you like: it works out the difference and does only
 * that, so calling it when nothing has changed does nothing at all.
 */
export async function syncSpeciesTraits(store: ScopeStore, characterId: string, cs: ChangeSet): Promise<void> {
  const character = store.notes.get(characterId);
  if (!isPerson(character) || character!.isTemplate) return;

  const species = speciesOf(store, characterId);
  const want = species ? traitsOfSpecies(store, species.id) : [];
  // A copy remembers what it came from, so "is this the granted copy of that
  // trait?" needs nothing stored on top. The original may itself be a copy,
  // in which case copyOf points past it to the same root for both.
  const rootOf = (n: AgNote) => n.copyOf ?? n.id;
  const wantRoots = new Set(want.map(rootOf));

  const have = grantedOn(store, characterId);
  const haveRoots = new Set(have.map((h) => h.note.copyOf ?? h.note.id));

  // Gone from the species (or the species itself has gone): take it off and
  // delete the copy. Deleting is right — it is the character's copy of
  // something it no longer has, not a sheet anybody made on purpose.
  for (const h of have) {
    if (wantRoots.has(h.note.copyOf ?? h.note.id)) continue;
    await store.removeLink(h.linkId, cs);
    await store.removeNote(h.note.id, cs);
  }

  // New on the species: give this character its own copy.
  for (const trait of want) {
    if (haveRoots.has(rootOf(trait))) continue;
    const copy = await copySheet(store, trait.id, cs, { folder: CA_COPIES_FOLDER, ownerIds: [...(character!.ownerIds ?? [])] });
    await store.putLink({
      id: randomUUID(), fromNoteId: copy.id, toNoteId: characterId,
      // "holder" so every piece of trait machinery already written works on
      // it; the reverse label is what marks it as the species' doing.
      label: HOLDER, reverseLabel: SPECIES_TRAITS_ON_CHARACTER,
      acl: { view: "inherit", edit: "inherit" }, createdAt: Date.now(),
    }, cs);
  }
}

/** Bring every member of a species back into step — after its trait list changes. */
export async function syncSpeciesMembers(store: ScopeStore, speciesId: string, cs: ChangeSet): Promise<void> {
  for (const m of membersOf(store, speciesId)) await syncSpeciesTraits(store, m.id, cs);
}

/**
 * A character is one species at a time.
 *
 * Picking a second would leave it holding two sets of granted traits with
 * nothing to say which was meant, so picking one drops the one before it.
 * Done here rather than refused, because replacing is what someone pressing
 * Add on a species they have already chosen a different one for means.
 */
export async function keepOneSpecies(store: ScopeStore, characterId: string, keepLinkId: string, cs: ChangeSet): Promise<void> {
  for (const l of store.linksOf(characterId)) {
    if (l.id === keepLinkId) continue;
    if (l.toNoteId !== characterId || l.label !== MEMBERS_LABEL) continue;
    if (store.notes.get(l.fromNoteId)?.type !== "species") continue;
    await store.removeLink(l.id, cs);
  }
}

/**
 * Everything a newly made or newly changed link means for species traits.
 *
 * Called from the link ops rather than worked out by them, so there is one
 * place that knows which links matter and what each one implies.
 */
export async function afterLinkChange(
  store: ScopeStore,
  link: { id?: string; fromNoteId: string; toNoteId: string; label: string },
  cs: ChangeSet,
): Promise<void> {
  const from = store.notes.get(link.fromNoteId);
  const to = store.notes.get(link.toNoteId);

  // A character picked (or dropped) a species.
  if (link.label === MEMBERS_LABEL && from?.type === "species" && isPerson(to)) {
    if (link.id) await keepOneSpecies(store, link.toNoteId, link.id, cs);
    await syncSpeciesTraits(store, link.toNoteId, cs);
    return;
  }
  // A trait was given to (or taken off) a species: everyone who is one follows.
  if (link.label === OF_SPECIES_LABEL && to?.type === "species") {
    await syncSpeciesMembers(store, link.toNoteId, cs);
  }
}
