/**
 * The Species box, and the traits that follow it.
 *
 * The rule under test, from both ends: change what a character's Species box
 * says and its traits follow; change what a species grants and every
 * character of it follows. The awkward cases are the ones worth having —
 * traits the GM added by hand must survive all of it, a trait two species
 * share must not be thrown away and remade, and a character must never end
 * up holding two species' worth of traits.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

// copySheet does the real work against these; they only have to make a new
// note that remembers what it came from.
vi.mock("../agnostic/snapshot", () => ({
  takeSnapshot: vi.fn(async (store: any, id: string) => ({ from: id })),
  createFromSnapshot: vi.fn(async (store: any, s: any, opts: any) => {
    const src = store.notes.get(s.from);
    const id = `copy-${++store.__n}`;
    const note = {
      id, name: opts.name ?? src.name, type: src.type, isTemplate: false,
      folder: opts.folder ?? null, ownerIds: [...(opts.ownerIds ?? [])],
      copyOf: opts.copyOf === undefined ? null : opts.copyOf,
    };
    store.notes.set(id, note);
    store.fieldsByNote.set(id, new Map());
    return note;
  }),
}));

import {
  applySpecies, syncSpeciesMembers, afterLinkChange, refreshSpeciesChoices, renameSpeciesOn,
  speciesOf, membersOf, traitsOfSpecies, speciesByName, allSpecies, revokeTrait, speciesGranting,
} from "../agnostic/species";
import { NO_SPECIES, SPECIES_FIELD } from "../agnostic/kits/ca";

let uid = 0;
function world() {
  const notes = new Map<string, any>();
  const links = new Map<string, any>();
  const fieldsByNote = new Map<string, Map<string, any>>();
  const s: any = {
    __n: 0, notes, links, fieldsByNote,
    linksOf: (id: string) => Array.from(links.values()).filter((l) => l.fromNoteId === id || l.toNoteId === id),
    putLink: async (l: any) => { links.set(l.id, l); },
    removeLink: async (id: string) => { links.delete(id); },
    removeNote: async (id: string) => {
      notes.delete(id);
      for (const l of Array.from(links.values())) if (l.fromNoteId === id || l.toNoteId === id) links.delete(l.id);
    },
    putNote: async (n: any) => { notes.set(n.id, n); },
    putField: async (f: any) => {
      if (!fieldsByNote.has(f.noteId)) fieldsByNote.set(f.noteId, new Map());
      fieldsByNote.get(f.noteId)!.set(f.key, f);
    },
    run: async (fn: any) => fn({}),
  };
  const note = (id: string, type: string, extra: any = {}) => {
    const n = { id, type, name: id, isTemplate: false, ownerIds: [], folder: null, copyOf: null, ...extra };
    notes.set(id, n);
    if (!fieldsByNote.has(id)) fieldsByNote.set(id, new Map());
    return n;
  };
  const link = (fromNoteId: string, toNoteId: string, label: string, reverseLabel: string) => {
    const l = { id: `l${++uid}`, fromNoteId, toNoteId, label, reverseLabel, acl: {}, createdAt: 0 };
    links.set(l.id, l);
    return l;
  };
  /** Everything in a character's Traits list, granted or chosen — they share it. */
  const traits = (charId: string) =>
    Array.from(links.values())
      .filter((l) => l.toNoteId === charId && l.reverseLabel === "traits")
      .map((l) => notes.get(l.fromNoteId))
      .filter(Boolean)
      .map((n: any) => n.name)
      .sort();
  const box = (charId: string) => fieldsByNote.get(charId)?.get(SPECIES_FIELD);
  return { store: s, note, link, traits, box };
}

/** A species with some traits on it, and nobody being it yet. */
function aSpecies(w: ReturnType<typeof world>, id: string, traitNames: string[]) {
  w.note(id, "species", { name: id });
  for (const t of traitNames) {
    if (!w.store.notes.get(t)) w.note(t, "trait", { name: t });
    w.link(t, id, "of_species", "granted_traits");
  }
}

/** A character with a Species box, blank unless told otherwise. */
function aCharacter(w: ReturnType<typeof world>, id: string, says = NO_SPECIES, extra: any = {}) {
  w.note(id, "character", { name: id, ...extra });
  w.store.fieldsByNote.get(id)!.set(SPECIES_FIELD, {
    id: `f_${id}`, noteId: id, key: SPECIES_FIELD, label: "Species", type: "select",
    value: says, formula: null, options: { choices: [NO_SPECIES] }, acl: {}, sortOrder: 0, templateFieldId: null,
  });
  return id;
}

/** What picking in the box does: set it, then apply — exactly what the op does. */
async function picks(w: ReturnType<typeof world>, charId: string, name: string) {
  w.box(charId).value = name;
  await applySpecies(w.store, charId, {} as any);
}

beforeEach(() => { uid = 0; vi.clearAllMocks(); });

describe("reading what is there", () => {
  it("finds a species by the name in the box, and ignores the blank one", () => {
    const w = world();
    aSpecies(w, "Dwarf", []);
    expect(speciesByName(w.store, "Dwarf")?.id).toBe("Dwarf");
    expect(speciesByName(w.store, "dwarf")?.id).toBe("Dwarf");   // the box holds what was typed once
    expect(speciesByName(w.store, NO_SPECIES)).toBe(null);
    expect(speciesByName(w.store, "")).toBe(null);
    expect(speciesByName(w.store, "Gnome")).toBe(null);
  });

  it("lists the campaign's species without its template", () => {
    const w = world();
    aSpecies(w, "Elf", []);
    aSpecies(w, "Dwarf", []);
    w.note("CA Species", "species", { isTemplate: true });
    expect(allSpecies(w.store).map((n) => n.id)).toEqual(["Dwarf", "Elf"]);
  });

  it("knows who is one, once they have picked", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aCharacter(w, "Dori"); aCharacter(w, "Nori");
    await picks(w, "Dori", "Dwarf");
    await picks(w, "Nori", "Dwarf");
    expect(speciesOf(w.store, "Dori")?.id).toBe("Dwarf");
    expect(membersOf(w.store, "Dwarf").map((n) => n.id).sort()).toEqual(["Dori", "Nori"]);
    expect(traitsOfSpecies(w.store, "Dwarf").map((n) => n.id)).toEqual(["Stonesense"]);
  });
});

describe("a character that has not picked", () => {
  it("starts blank and gets nothing", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aCharacter(w, "Bilbo");
    expect(w.box("Bilbo").value).toBe(NO_SPECIES);
    await applySpecies(w.store, "Bilbo", {} as any);
    expect(w.traits("Bilbo")).toEqual([]);
    expect(speciesOf(w.store, "Bilbo")).toBe(null);
  });
});

describe("picking a species", () => {
  it("puts every trait it grants in the character's Traits", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense", "Deep Lungs"]);
    aCharacter(w, "Dori");
    await picks(w, "Dori", "Dwarf");
    expect(w.traits("Dori")).toEqual(["Deep Lungs", "Stonesense"]);
  });

  it("puts them in the ordinary Traits list, where a player already looks", async () => {
    // "holder" and "traits", the same as a trait added by hand: every bit of
    // trait machinery already written then works on these with nothing added.
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aCharacter(w, "Dori");
    await picks(w, "Dori", "Dwarf");

    const l = Array.from(w.store.links.values()).find((x: any) => x.toNoteId === "Dori" && x.reverseLabel === "traits");
    expect(l.label).toBe("holder");
  });

  it("gives each character its own copy, not a share of one", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aCharacter(w, "Dori"); aCharacter(w, "Nori");
    await picks(w, "Dori", "Dwarf");
    await picks(w, "Nori", "Dwarf");

    const ids = Array.from(w.store.links.values())
      .filter((l: any) => l.reverseLabel === "traits").map((l: any) => l.fromNoteId);
    expect(new Set(ids).size).toBe(2);
    for (const id of ids) expect(w.store.notes.get(id).copyOf).toBe("Stonesense");
  });

  it("gives the copies to whoever owns the character", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aCharacter(w, "Dori", NO_SPECIES, { ownerIds: ["u1"] });
    await picks(w, "Dori", "Dwarf");
    const copy = Array.from(w.store.notes.values()).find((n: any) => n.copyOf === "Stonesense");
    expect(copy.ownerIds).toEqual(["u1"]);
  });

  it("connects them, so the species' own effects and its member list work", async () => {
    const w = world();
    aSpecies(w, "Dwarf", []);
    aCharacter(w, "Dori");
    await picks(w, "Dori", "Dwarf");
    expect(membersOf(w.store, "Dwarf").map((n) => n.id)).toEqual(["Dori"]);
  });

  it("does nothing for a species that grants no traits", async () => {
    const w = world();
    aSpecies(w, "Human", []);
    aCharacter(w, "Ann");
    await picks(w, "Ann", "Human");
    expect(w.traits("Ann")).toEqual([]);
  });

  it("does nothing for a name no species answers to", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aCharacter(w, "Dori");
    await picks(w, "Dori", "Halfling");
    expect(w.traits("Dori")).toEqual([]);
  });
});

describe("changing the box", () => {
  it("swaps one species' traits for the other's", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aSpecies(w, "Elf", ["Keen Eyes"]);
    aCharacter(w, "Dori");
    await picks(w, "Dori", "Dwarf");
    expect(w.traits("Dori")).toEqual(["Stonesense"]);

    await picks(w, "Dori", "Elf");
    expect(w.traits("Dori")).toEqual(["Keen Eyes"]);
    expect(speciesOf(w.store, "Dori")?.id).toBe("Elf");
  });

  it("leaves a character connected to one species, not two", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aSpecies(w, "Elf", ["Keen Eyes"]);
    aCharacter(w, "Dori");
    await picks(w, "Dori", "Dwarf");
    await picks(w, "Dori", "Elf");
    const mem = Array.from(w.store.links.values()).filter((l: any) => l.toNoteId === "Dori" && l.label === "members");
    expect(mem.length).toBe(1);
  });

  it("keeps a trait the two share rather than churning it", async () => {
    // Deleting and remaking it would throw away whatever the GM had changed
    // on this character's copy.
    const w = world();
    w.note("Tough", "trait", { name: "Tough" });
    aSpecies(w, "Dwarf", ["Stonesense", "Tough"]);
    aSpecies(w, "Orc", ["Tough"]);
    aCharacter(w, "Dori");
    await picks(w, "Dori", "Dwarf");
    const keptId = Array.from(w.store.notes.values()).find((n: any) => n.copyOf === "Tough").id;

    await picks(w, "Dori", "Orc");
    expect(w.traits("Dori")).toEqual(["Tough"]);
    expect(w.store.notes.has(keptId)).toBe(true);
  });

  it("takes everything back when the box goes blank again", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aCharacter(w, "Dori");
    await picks(w, "Dori", "Dwarf");
    await picks(w, "Dori", NO_SPECIES);
    expect(w.traits("Dori")).toEqual([]);
    expect(speciesOf(w.store, "Dori")).toBe(null);
  });

  it("deletes the copy, not just the connection", async () => {
    // A loose copy of a trait nobody has would sit in the library for ever.
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aCharacter(w, "Dori");
    await picks(w, "Dori", "Dwarf");
    const copyId = Array.from(w.store.notes.values()).find((n: any) => n.copyOf === "Stonesense").id;
    await picks(w, "Dori", NO_SPECIES);
    expect(w.store.notes.has(copyId)).toBe(false);
  });

  it("never touches the species' own trait sheets", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aCharacter(w, "Dori");
    await picks(w, "Dori", "Dwarf");
    await picks(w, "Dori", NO_SPECIES);
    expect(w.store.notes.has("Stonesense")).toBe(true);
  });
});

describe("changing the species itself", () => {
  it("adds a new trait to everyone who is one", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    for (const who of ["Dori", "Nori", "Ori"]) { aCharacter(w, who); await picks(w, who, "Dwarf"); }

    w.note("Deep Lungs", "trait", { name: "Deep Lungs" });
    await afterLinkChange(w.store, w.link("Deep Lungs", "Dwarf", "of_species", "granted_traits"), {} as any);

    for (const who of ["Dori", "Nori", "Ori"]) expect(w.traits(who)).toEqual(["Deep Lungs", "Stonesense"]);
  });

  it("takes one off everyone who is one", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense", "Deep Lungs"]);
    for (const who of ["Dori", "Nori"]) { aCharacter(w, who); await picks(w, who, "Dwarf"); }

    const l = Array.from(w.store.links.values()).find((x: any) => x.fromNoteId === "Deep Lungs" && x.toNoteId === "Dwarf");
    w.store.links.delete(l.id);
    await afterLinkChange(w.store, l, {} as any, true);

    for (const who of ["Dori", "Nori"]) expect(w.traits(who)).toEqual(["Stonesense"]);
  });

  it("leaves the other species alone", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aSpecies(w, "Elf", ["Keen Eyes"]);
    aCharacter(w, "Dori"); aCharacter(w, "Arwen");
    await picks(w, "Dori", "Dwarf");
    await picks(w, "Arwen", "Elf");

    w.note("Deep Lungs", "trait", { name: "Deep Lungs" });
    await afterLinkChange(w.store, w.link("Deep Lungs", "Dwarf", "of_species", "granted_traits"), {} as any);
    expect(w.traits("Arwen")).toEqual(["Keen Eyes"]);
  });

  it("takes a deleted trait off everyone, even though its connections went with it", async () => {
    // Deleting the trait sheet removes the connection that said the species
    // granted it, so by the time anything looks there is nothing to say what
    // to take off. The delete names it before it goes.
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense", "Deep Lungs"]);
    for (const who of ["Dori", "Nori"]) { aCharacter(w, who); await picks(w, who, "Dwarf"); }

    expect(speciesGranting(w.store, "Deep Lungs").map((n) => n.id)).toEqual(["Dwarf"]);
    for (const sp of speciesGranting(w.store, "Deep Lungs")) await revokeTrait(w.store, sp.id, "Deep Lungs", {} as any);
    await w.store.removeNote("Deep Lungs");

    for (const who of ["Dori", "Nori"]) expect(w.traits(who)).toEqual(["Stonesense"]);
  });

  it("knows which species grant a trait, so a shared one is taken off all of them", async () => {
    const w = world();
    w.note("Tough", "trait", { name: "Tough" });
    aSpecies(w, "Dwarf", ["Tough"]);
    aSpecies(w, "Orc", ["Tough"]);
    expect(speciesGranting(w.store, "Tough").map((n) => n.id).sort()).toEqual(["Dwarf", "Orc"]);
  });

  it("ignores a connection that has nothing to do with species", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aCharacter(w, "Dori");
    await picks(w, "Dori", "Dwarf");
    w.note("A Sword", "item");
    await afterLinkChange(w.store, w.link("A Sword", "Dori", "owner", "items"), {} as any);
    expect(w.traits("Dori")).toEqual(["Stonesense"]);
  });
});

describe("what it must never touch", () => {
  it("leaves traits the GM added by hand exactly where they are", async () => {
    // The guard that matters most. Granted and chosen traits share one list,
    // so the only thing telling them apart is what each copy came from — and
    // a hand-added trait came from something no species grants.
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aSpecies(w, "Elf", ["Keen Eyes"]);
    aCharacter(w, "Dori");
    w.note("Hand Picked", "trait", { name: "Hand Picked", copyOf: "some-original" });
    w.link("Hand Picked", "Dori", "holder", "traits");

    await picks(w, "Dori", "Dwarf");
    expect(w.traits("Dori")).toEqual(["Hand Picked", "Stonesense"]);
    await picks(w, "Dori", "Elf");
    expect(w.traits("Dori")).toEqual(["Hand Picked", "Keen Eyes"]);
    await picks(w, "Dori", NO_SPECIES);
    expect(w.traits("Dori")).toEqual(["Hand Picked"]);
  });

  it("keeps a trait the character already had, even when the species grants the same one", async () => {
    // The case that bites. The character was given Stonesense by hand; then
    // it becomes a Dwarf, which also grants Stonesense; then it becomes an
    // Elf. Its own Stonesense must still be there — it was never the
    // species' to take, however much it looks like the species' own.
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aSpecies(w, "Elf", ["Keen Eyes"]);
    aCharacter(w, "Dori");
    w.note("Mine", "trait", { name: "Stonesense", copyOf: "Stonesense" });
    w.link("Mine", "Dori", "holder", "traits");

    await picks(w, "Dori", "Dwarf");
    await picks(w, "Dori", "Elf");

    expect(w.traits("Dori")).toEqual(["Keen Eyes", "Stonesense"]);
    expect(w.store.notes.has("Mine")).toBe(true);
  });

  it("keeps one the character had when the species stops granting it", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aCharacter(w, "Dori");
    w.note("Mine", "trait", { name: "Stonesense", copyOf: "Stonesense" });
    w.link("Mine", "Dori", "holder", "traits");
    await picks(w, "Dori", "Dwarf");

    const l = Array.from(w.store.links.values()).find((x: any) => x.fromNoteId === "Stonesense" && x.toNoteId === "Dwarf");
    w.store.links.delete(l.id);
    await afterLinkChange(w.store, l, {} as any, true);

    expect(w.traits("Dori")).toEqual(["Stonesense"]);
    expect(w.store.notes.has("Mine")).toBe(true);
  });

  it("marks what it handed over, and marks nothing else", async () => {
    // The mark is the only thing telling the two apart once they sit in the
    // same list, so it has to be exactly on the copies the species made.
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aCharacter(w, "Dori");
    w.note("Hand Picked", "trait", { name: "Hand Picked", copyOf: "other" });
    w.link("Hand Picked", "Dori", "holder", "traits");
    await picks(w, "Dori", "Dwarf");

    const granted = Array.from(w.store.notes.values()).find((n: any) => n.copyOf === "Stonesense" && n.id.startsWith("copy-")) as any;
    expect(w.store.fieldsByNote.get(granted.id)?.get("granted_by_species")?.value).toBe("Dwarf");
    expect(w.store.fieldsByNote.get("Hand Picked")?.get("granted_by_species")).toBeUndefined();
  });

  it("hands a shared trait on to the new species rather than remaking it", async () => {
    // Both grant Tough, so the copy stays put and only changes hands —
    // keeping whatever the GM had changed on it — and it still leaves when
    // the character stops being either.
    const w = world();
    w.note("Tough", "trait", { name: "Tough" });
    aSpecies(w, "Dwarf", ["Tough"]);
    aSpecies(w, "Orc", ["Tough"]);
    aCharacter(w, "Dori");
    await picks(w, "Dori", "Dwarf");
    const copy = Array.from(w.store.notes.values()).find((n: any) => n.copyOf === "Tough") as any;

    await picks(w, "Dori", "Orc");
    expect(w.store.fieldsByNote.get(copy.id)?.get("granted_by_species")?.value).toBe("Orc");
    await picks(w, "Dori", NO_SPECIES);
    expect(w.traits("Dori")).toEqual([]);
  });

  it("does not hand over a second copy of a trait the character already has", async () => {
    // Two copies of one trait would both be doing their effects.
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aCharacter(w, "Dori");
    w.note("Mine", "trait", { name: "Stonesense", copyOf: "Stonesense" });
    w.link("Mine", "Dori", "holder", "traits");

    await picks(w, "Dori", "Dwarf");
    expect(w.traits("Dori")).toEqual(["Stonesense"]);
  });

  it("does nothing to a template", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aCharacter(w, "CA Character", "Dwarf", { isTemplate: true });
    await applySpecies(w.store, "CA Character", {} as any);
    expect(w.traits("CA Character")).toEqual([]);
  });

  it("does nothing to a sheet that isn't a person", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    w.note("A Sword", "item");
    w.store.fieldsByNote.get("A Sword")!.set(SPECIES_FIELD, { noteId: "A Sword", key: SPECIES_FIELD, type: "select", value: "Dwarf", options: {} });
    await applySpecies(w.store, "A Sword", {} as any);
    expect(w.traits("A Sword")).toEqual([]);
  });
});

describe("running it again", () => {
  it("changes nothing when nothing has changed", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense", "Deep Lungs"]);
    aCharacter(w, "Dori");
    await picks(w, "Dori", "Dwarf");
    const ids = Array.from(w.store.links.values()).filter((l: any) => l.reverseLabel === "traits").map((l: any) => l.fromNoteId).sort();

    for (let i = 0; i < 3; i++) await applySpecies(w.store, "Dori", {} as any);
    const after = Array.from(w.store.links.values()).filter((l: any) => l.reverseLabel === "traits").map((l: any) => l.fromNoteId).sort();
    expect(after).toEqual(ids);
  });

  it("puts back a granted trait that went missing", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aCharacter(w, "Dori");
    await picks(w, "Dori", "Dwarf");
    await w.store.removeNote(Array.from(w.store.notes.values()).find((n: any) => n.copyOf === "Stonesense").id);
    expect(w.traits("Dori")).toEqual([]);

    await applySpecies(w.store, "Dori", {} as any);
    expect(w.traits("Dori")).toEqual(["Stonesense"]);
  });

  it("brings a whole species back into step in one go", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    for (const who of ["Dori", "Nori"]) { aCharacter(w, who); await picks(w, who, "Dwarf"); }
    await syncSpeciesMembers(w.store, "Dwarf", {} as any);
    for (const who of ["Dori", "Nori"]) expect(w.traits(who)).toEqual(["Stonesense"]);
  });
});

describe("the list of options in the box", () => {
  it("is the blank one and then every species, in order", async () => {
    const w = world();
    aSpecies(w, "Elf", []); aSpecies(w, "Dwarf", []);
    aCharacter(w, "Dori");
    await refreshSpeciesChoices(w.store, {} as any);
    expect(w.box("Dori").options.choices).toEqual([NO_SPECIES, "Dwarf", "Elf"]);
  });

  it("is just the blank one when the campaign has no species yet", async () => {
    const w = world();
    aCharacter(w, "Dori");
    await refreshSpeciesChoices(w.store, {} as any);
    expect(w.box("Dori").options.choices).toEqual([NO_SPECIES]);
  });

  it("reaches the templates too, so a new character starts with the list", async () => {
    const w = world();
    aSpecies(w, "Dwarf", []);
    aCharacter(w, "CA Character", NO_SPECIES, { isTemplate: true });
    await refreshSpeciesChoices(w.store, {} as any);
    expect(w.box("CA Character").options.choices).toEqual([NO_SPECIES, "Dwarf"]);
  });

  it("leaves sheets with no Species box alone", async () => {
    const w = world();
    aSpecies(w, "Dwarf", []);
    w.note("A Sword", "item");
    await refreshSpeciesChoices(w.store, {} as any);
    expect(w.store.fieldsByNote.get("A Sword")!.size).toBe(0);
  });
});

describe("renaming a species", () => {
  it("changes the box of everyone who is one, and nobody else", async () => {
    // Without this their boxes would hold a name nothing answers to, and the
    // next time anything was worked out they would quietly lose their traits.
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aSpecies(w, "Elf", []);
    aCharacter(w, "Dori"); aCharacter(w, "Arwen");
    await picks(w, "Dori", "Dwarf");
    await picks(w, "Arwen", "Elf");

    w.store.notes.get("Dwarf").name = "Dwarrow";
    await renameSpeciesOn(w.store, "Dwarf", "Dwarrow", {} as any);

    expect(w.box("Dori").value).toBe("Dwarrow");
    expect(w.box("Arwen").value).toBe("Elf");
    // And the traits are still there afterwards.
    await applySpecies(w.store, "Dori", {} as any);
    expect(w.traits("Dori")).toEqual(["Stonesense"]);
  });
});
