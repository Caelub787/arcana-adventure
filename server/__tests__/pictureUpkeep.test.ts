/**
 * Why nothing ever got a picture, and the button for the ones that missed.
 *
 * The pass that looks at the library lives in the server process and was
 * only ever started by somebody opening a conversation. So every deploy
 * killed it halfway. On a day with ten deploys it never got near the end
 * of eight thousand pictures, "has everything been looked at" was never
 * true, and so nothing the smith made ever got one. Every run did real
 * work and kept it; it simply never arrived.
 *
 * The server used to pick the pass back up itself after a restart. It no
 * longer does: only Refresh in the image library starts it (see
 * refreshOnly.test.ts). What is left here is the way to put pictures on
 * the sheets that were made while it was broken.
 */
import { describe, it, expect, vi } from "vitest";
vi.mock("../agnostic/snapshot", () => ({ createFromSnapshot: vi.fn(), copyNotes: vi.fn(), takeSnapshot: vi.fn() }));

// Hoisted, because vi.mock runs before anything else in the file.
const { savedCaptions, libraryUsable, indexLibrary, saveFor, lookerNow, pcAwake } = vi.hoisted(() => ({
  savedCaptions: vi.fn(), libraryUsable: vi.fn(), indexLibrary: vi.fn(), saveFor: vi.fn(),
  lookerNow: vi.fn(), pcAwake: vi.fn(),
}));
vi.mock("../imageIndex", async (orig) => {
  const real = await (orig() as any);
  return { ...real, savedCaptions, libraryUsable, indexLibrary, saveFor, lookerNow };
});
vi.mock("../itemSmithPc", async (orig) => {
  const real = await (orig() as any);
  return { ...real, pcAwake, preferred: async () => "pc" };
});

import { fillMissingPictures } from "../itemSmithChat";

/** A campaign with some sheets, some already carrying a picture. */
function campaign() {
  const notes = new Map<string, any>();
  const fieldsByNote = new Map<string, Map<string, any>>();
  const add = (id: string, type: string, portrait: string | null, summary = "") => {
    notes.set(id, { id, name: id, type, isTemplate: false, portrait });
    fieldsByNote.set(id, new Map([["summary", { key: "summary", type: "text", value: summary }]]));
  };
  add("Bandages", "item", null, "a roll of linen for binding a wound");
  add("Health Potion", "item", "ag-image:already");
  add("Kindled Alchemy", "ability", null, "a hand wreathed in green light");
  add("Deep Infusion", "ability_aspect", null, "");
  add("Andrew", "character", null);                 // people are not items
  add("CA Weapon", "item", null); notes.get("CA Weapon").isTemplate = true;
  return {
    notes, fieldsByNote,
    run: async (fn: any) => fn({}),
    putNote: async (n: any) => { notes.set(n.id, n); },
  } as any;
}

const captions = new Map([
  ["a", { fileId: "a", name: "a.png", folder: "Gear", caption: "a roll of linen bandage" }],
  ["b", { fileId: "b", name: "b.png", folder: "Magic", caption: "a hand wreathed in green light" }],
  ["c", { fileId: "c", name: "c.png", folder: "Magic", caption: "a deep blue infusion swirling in a flask" }],
]);

describe("filling in the ones that were missed", () => {
  it("puts a picture on every sheet that hasn't got one", async () => {
    libraryUsable.mockResolvedValue(true);
    savedCaptions.mockResolvedValue(captions);
    saveFor.mockResolvedValue("ag-image:new");
    const s = campaign();
    const out = await fillMissingPictures(s, {} as any);
    expect(out.set).toBeGreaterThanOrEqual(3);
    expect(s.notes.get("Bandages").portrait).toBe("ag-image:new");
    expect(s.notes.get("Kindled Alchemy").portrait).toBe("ag-image:new");
    expect(s.notes.get("Deep Infusion").portrait).toBe("ag-image:new");
  });

  it("leaves a sheet that already has one alone", async () => {
    libraryUsable.mockResolvedValue(true);
    savedCaptions.mockResolvedValue(captions);
    saveFor.mockResolvedValue("ag-image:new");
    const s = campaign();
    await fillMissingPictures(s, {} as any);
    expect(s.notes.get("Health Potion").portrait).toBe("ag-image:already");
  });

  it("leaves people and templates out of it", async () => {
    libraryUsable.mockResolvedValue(true);
    savedCaptions.mockResolvedValue(captions);
    saveFor.mockResolvedValue("ag-image:new");
    const s = campaign();
    await fillMissingPictures(s, {} as any);
    expect(s.notes.get("Andrew").portrait).toBeNull();
    expect(s.notes.get("CA Weapon").portrait).toBeNull();
  });

  it("says why rather than doing nothing quietly when the library is out of reach", async () => {
    libraryUsable.mockResolvedValue(false);
    const out = await fillMissingPictures(campaign(), {} as any);
    expect(out.why).toMatch(/can't reach/);
    expect(out.set).toBe(0);
  });

  it("says to press Refresh when nothing has been looked at yet, and starts nothing", async () => {
    // Only Refresh in the image library starts a look through it. This
    // used to start one itself, which is the picture check running when
    // nobody asked.
    libraryUsable.mockResolvedValue(true);
    savedCaptions.mockResolvedValue(new Map());
    indexLibrary.mockClear();
    lookerNow.mockClear();
    lookerNow.mockResolvedValue({ looker: { where: "pc", look: vi.fn() } });
    const out = await fillMissingPictures(campaign(), {} as any);
    expect(out.why).toMatch(/Press Refresh in the image library/);
    expect(out.set).toBe(0);
    expect(indexLibrary).not.toHaveBeenCalled();
    expect(lookerNow).not.toHaveBeenCalled();
  });
});

describe("after a restart", () => {
  const read = () => require("fs").readFileSync(new URL("../app.ts", import.meta.url), "utf8");

  it("nothing picks the pass back up by itself", () => {
    // It used to, every five minutes, and that is what kept the database
    // awake around the clock. Refresh in the image library carries on
    // from where it stopped, since a caption is never written twice.
    expect(read()).not.toMatch(/keepLookingAtPictures/);
    expect(read()).not.toMatch(/indexLibrary\(/);
  });
});
