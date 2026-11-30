/**
 * A species hands its traits to everyone who is one, and keeps doing it.
 *
 * The rule under test, from both ends: change the species and every member
 * follows; change which species a character is and its granted traits are
 * swapped. The awkward cases are the ones worth having — traits the GM added
 * by hand must survive all of it, and a character must never end up holding
 * two races' worth of traits at once.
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
    return note;
  }),
}));

import {
  syncSpeciesTraits, syncSpeciesMembers, afterLinkChange, speciesOf, membersOf, traitsOfSpecies,
} from "../agnostic/species";

let uid = 0;
function world() {
  const notes = new Map<string, any>();
  const links = new Map<string, any>();
  const s: any = {
    __n: 0,
    notes, links,
    fieldsByNote: new Map(),
    linksOf: (id: string) => Array.from(links.values()).filter((l) => l.fromNoteId === id || l.toNoteId === id),
    putLink: async (l: any) => { links.set(l.id, l); },
    removeLink: async (id: string) => { links.delete(id); },
    removeNote: async (id: string) => {
      notes.delete(id);
      for (const l of Array.from(links.values())) if (l.fromNoteId === id || l.toNoteId === id) links.delete(l.id);
    },
    putNote: async (n: any) => { notes.set(n.id, n); },
    run: async (fn: any) => fn({}),
  };
  const note = (id: string, type: string, extra: any = {}) => {
    const n = { id, type, name: id, isTemplate: false, ownerIds: [], folder: null, copyOf: null, ...extra };
    notes.set(id, n);
    return n;
  };
  const link = (fromNoteId: string, toNoteId: string, label: string, reverseLabel: string) => {
    const l = { id: `l${++uid}`, fromNoteId, toNoteId, label, reverseLabel, acl: {}, createdAt: 0 };
    links.set(l.id, l);
    return l;
  };
  /** The traits a character is holding because of its species. */
  const granted = (charId: string) =>
    Array.from(links.values())
      .filter((l) => l.toNoteId === charId && l.reverseLabel === "species_traits")
      .map((l) => notes.get(l.fromNoteId))
      .filter(Boolean)
      .sort((a: any, b: any) => a.name.localeCompare(b.name));
  /** The traits a character chose for itself. */
  const chosen = (charId: string) =>
    Array.from(links.values())
      .filter((l) => l.toNoteId === charId && l.reverseLabel === "traits")
      .map((l) => notes.get(l.fromNoteId))
      .filter(Boolean);
  return { store: s, note, link, granted, chosen };
}

/** A species with some traits on it, and nobody being it yet. */
function aSpecies(w: ReturnType<typeof world>, id: string, traitNames: string[]) {
  w.note(id, "species", { name: id });
  for (const t of traitNames) {
    w.note(t, "trait", { name: t });
    w.link(t, id, "of_species", "granted_traits");
  }
}

/** A character who has picked that species. Returns the link, as the op would have it. */
function picks(w: ReturnType<typeof world>, charId: string, speciesId: string) {
  if (!w.store.notes.get(charId)) w.note(charId, "character", { name: charId });
  return w.link(speciesId, charId, "members", "species");
}

beforeEach(() => { uid = 0; vi.clearAllMocks(); });

describe("reading the connections", () => {
  it("knows which species a character is, and who is one", () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    picks(w, "Dori", "Dwarf");
    picks(w, "Nori", "Dwarf");

    expect(speciesOf(w.store, "Dori")?.id).toBe("Dwarf");
    expect(membersOf(w.store, "Dwarf").map((n) => n.id).sort()).toEqual(["Dori", "Nori"]);
    expect(traitsOfSpecies(w.store, "Dwarf").map((n) => n.id)).toEqual(["Stonesense"]);
  });

  it("says a character with no species has none", () => {
    const w = world();
    w.note("Bilbo", "character");
    expect(speciesOf(w.store, "Bilbo")).toBe(null);
  });
});

describe("picking a species", () => {
  it("hands over every trait it grants", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense", "Deep Lungs"]);
    const l = picks(w, "Dori", "Dwarf");
    await afterLinkChange(w.store, l, {} as any);

    expect(w.granted("Dori").map((n: any) => n.name)).toEqual(["Deep Lungs", "Stonesense"]);
  });

  it("gives each character its own copy, not a share of one", async () => {
    // The whole reason for copying: a GM tuning one dwarf's version must not
    // change it for every dwarf in the world.
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    for (const who of ["Dori", "Nori"]) await afterLinkChange(w.store, picks(w, who, "Dwarf"), {} as any);

    const a = w.granted("Dori")[0], b = w.granted("Nori")[0];
    expect(a.id).not.toBe(b.id);
    expect(a.copyOf).toBe("Stonesense");
    expect(b.copyOf).toBe("Stonesense");
  });

  it("attaches them by 'holder', so every bit of trait machinery still works", async () => {
    // A trait's effects and rolls reach their character through "holder". If
    // a granted trait arrived under any other name it would sit there inert,
    // and nothing would say so.
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    await afterLinkChange(w.store, picks(w, "Dori", "Dwarf"), {} as any);

    const copy = w.granted("Dori")[0];
    const l = Array.from(w.store.links.values()).find((x: any) => x.fromNoteId === copy.id && x.toNoteId === "Dori");
    expect(l.label).toBe("holder");
    expect(l.reverseLabel).toBe("species_traits");
  });

  it("gives the copies to whoever owns the character", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    w.note("Dori", "character", { ownerIds: ["u1"] });
    await afterLinkChange(w.store, picks(w, "Dori", "Dwarf"), {} as any);
    expect(w.granted("Dori")[0].ownerIds).toEqual(["u1"]);
  });

  it("does nothing for a species that grants no traits", async () => {
    const w = world();
    aSpecies(w, "Human", []);
    await afterLinkChange(w.store, picks(w, "Ann", "Human"), {} as any);
    expect(w.granted("Ann")).toEqual([]);
  });
});

describe("changing species", () => {
  it("swaps one race's traits for the other's", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aSpecies(w, "Elf", ["Keen Eyes"]);
    await afterLinkChange(w.store, picks(w, "Dori", "Dwarf"), {} as any);
    expect(w.granted("Dori").map((n: any) => n.name)).toEqual(["Stonesense"]);

    await afterLinkChange(w.store, picks(w, "Dori", "Elf"), {} as any);
    expect(w.granted("Dori").map((n: any) => n.name)).toEqual(["Keen Eyes"]);
  });

  it("leaves a character one species, not two", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aSpecies(w, "Elf", ["Keen Eyes"]);
    await afterLinkChange(w.store, picks(w, "Dori", "Dwarf"), {} as any);
    await afterLinkChange(w.store, picks(w, "Dori", "Elf"), {} as any);

    const species = Array.from(w.store.links.values()).filter((l: any) => l.toNoteId === "Dori" && l.label === "members");
    expect(species.length).toBe(1);
    expect(speciesOf(w.store, "Dori")?.id).toBe("Elf");
  });

  it("keeps a trait the two races share rather than churning it", async () => {
    // Deleting and remaking it would throw away whatever the GM had changed
    // on this character's copy.
    const w = world();
    w.note("Tough", "trait", { name: "Tough" });
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aSpecies(w, "Orc", []);
    w.link("Tough", "Dwarf", "of_species", "granted_traits");
    w.link("Tough", "Orc", "of_species", "granted_traits");

    await afterLinkChange(w.store, picks(w, "Dori", "Dwarf"), {} as any);
    const keptId = w.granted("Dori").find((n: any) => n.name === "Tough").id;

    await afterLinkChange(w.store, picks(w, "Dori", "Orc"), {} as any);
    expect(w.granted("Dori").map((n: any) => n.name)).toEqual(["Tough"]);
    expect(w.granted("Dori")[0].id).toBe(keptId);
  });

  it("takes the traits away when the species is dropped altogether", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    const l = picks(w, "Dori", "Dwarf");
    await afterLinkChange(w.store, l, {} as any);
    expect(w.granted("Dori").length).toBe(1);

    // What link.delete does: the link goes, then the sync runs.
    w.store.links.delete(l.id);
    await afterLinkChange(w.store, l, {} as any);
    expect(w.granted("Dori")).toEqual([]);
  });

  it("deletes the copy, not just the connection", async () => {
    // A loose copy of a trait nobody has would sit in the library for ever.
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    const l = picks(w, "Dori", "Dwarf");
    await afterLinkChange(w.store, l, {} as any);
    const copyId = w.granted("Dori")[0].id;

    w.store.links.delete(l.id);
    await afterLinkChange(w.store, l, {} as any);
    expect(w.store.notes.has(copyId)).toBe(false);
  });
});

describe("changing the species itself", () => {
  it("adds a new trait to everyone who is one", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    for (const who of ["Dori", "Nori", "Ori"]) await afterLinkChange(w.store, picks(w, who, "Dwarf"), {} as any);

    w.note("Deep Lungs", "trait", { name: "Deep Lungs" });
    const l = w.link("Deep Lungs", "Dwarf", "of_species", "granted_traits");
    await afterLinkChange(w.store, l, {} as any);

    for (const who of ["Dori", "Nori", "Ori"]) {
      expect(w.granted(who).map((n: any) => n.name)).toEqual(["Deep Lungs", "Stonesense"]);
    }
  });

  it("takes one off everyone who is one", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense", "Deep Lungs"]);
    for (const who of ["Dori", "Nori"]) await afterLinkChange(w.store, picks(w, who, "Dwarf"), {} as any);

    const l = Array.from(w.store.links.values()).find((x: any) => x.fromNoteId === "Deep Lungs" && x.toNoteId === "Dwarf");
    w.store.links.delete(l.id);
    await afterLinkChange(w.store, l, {} as any);

    for (const who of ["Dori", "Nori"]) expect(w.granted(who).map((n: any) => n.name)).toEqual(["Stonesense"]);
  });

  it("leaves the other race alone", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    aSpecies(w, "Elf", ["Keen Eyes"]);
    await afterLinkChange(w.store, picks(w, "Dori", "Dwarf"), {} as any);
    await afterLinkChange(w.store, picks(w, "Arwen", "Elf"), {} as any);

    w.note("Deep Lungs", "trait", { name: "Deep Lungs" });
    await afterLinkChange(w.store, w.link("Deep Lungs", "Dwarf", "of_species", "granted_traits"), {} as any);

    expect(w.granted("Arwen").map((n: any) => n.name)).toEqual(["Keen Eyes"]);
  });
});

describe("what it must never touch", () => {
  it("leaves traits the GM added by hand exactly where they are", async () => {
    // The guard that matters most. A character's chosen traits are attached
    // as "traits", granted ones as "species_traits", and the sync only ever
    // looks at the second.
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    w.note("Dori", "character");
    w.note("Hand Picked", "trait", { name: "Hand Picked", copyOf: "some-original" });
    w.link("Hand Picked", "Dori", "holder", "traits");

    await afterLinkChange(w.store, picks(w, "Dori", "Dwarf"), {} as any);
    expect(w.chosen("Dori").map((n: any) => n.name)).toEqual(["Hand Picked"]);

    // And still there after a species change, and after dropping it.
    aSpecies(w, "Elf", ["Keen Eyes"]);
    await afterLinkChange(w.store, picks(w, "Dori", "Elf"), {} as any);
    expect(w.chosen("Dori").map((n: any) => n.name)).toEqual(["Hand Picked"]);
    expect(w.store.notes.has("Hand Picked")).toBe(true);
  });

  it("leaves the species' own trait sheets alone — members get copies", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    await afterLinkChange(w.store, picks(w, "Dori", "Dwarf"), {} as any);

    const l = picks(w, "Dori", "Dwarf");
    w.store.links.delete(l.id);
    await afterLinkChange(w.store, l, {} as any);
    expect(w.store.notes.has("Stonesense")).toBe(true);
  });

  it("does nothing to a template", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    w.note("CA Character", "character", { isTemplate: true });
    w.link("Dwarf", "CA Character", "members", "species");
    await syncSpeciesTraits(w.store, "CA Character", {} as any);
    expect(w.granted("CA Character")).toEqual([]);
  });

  it("does nothing to a sheet that isn't a person", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    w.note("A Sword", "item");
    w.link("Dwarf", "A Sword", "members", "species");
    await syncSpeciesTraits(w.store, "A Sword", {} as any);
    expect(w.granted("A Sword")).toEqual([]);
  });

  it("ignores a connection that has nothing to do with species", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    await afterLinkChange(w.store, picks(w, "Dori", "Dwarf"), {} as any);
    const before = w.granted("Dori").map((n: any) => n.id);

    w.note("A Sword", "item");
    await afterLinkChange(w.store, w.link("A Sword", "Dori", "owner", "items"), {} as any);
    expect(w.granted("Dori").map((n: any) => n.id)).toEqual(before);
  });
});

describe("running it again", () => {
  it("changes nothing when nothing has changed", async () => {
    // Called on every link change, including ones that turn out not to
    // matter, so doing nothing twice has to be free and harmless.
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense", "Deep Lungs"]);
    await afterLinkChange(w.store, picks(w, "Dori", "Dwarf"), {} as any);
    const ids = w.granted("Dori").map((n: any) => n.id);

    for (let i = 0; i < 3; i++) await syncSpeciesTraits(w.store, "Dori", {} as any);
    expect(w.granted("Dori").map((n: any) => n.id)).toEqual(ids);
  });

  it("puts back a granted trait that went missing", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    await afterLinkChange(w.store, picks(w, "Dori", "Dwarf"), {} as any);

    await w.store.removeNote(w.granted("Dori")[0].id);
    expect(w.granted("Dori")).toEqual([]);
    await syncSpeciesTraits(w.store, "Dori", {} as any);
    expect(w.granted("Dori").map((n: any) => n.name)).toEqual(["Stonesense"]);
  });

  it("brings a whole species back into step in one go", async () => {
    const w = world();
    aSpecies(w, "Dwarf", ["Stonesense"]);
    for (const who of ["Dori", "Nori"]) picks(w, who, "Dwarf");
    await syncSpeciesMembers(w.store, "Dwarf", {} as any);
    for (const who of ["Dori", "Nori"]) expect(w.granted(who).length).toBe(1);
  });
});
