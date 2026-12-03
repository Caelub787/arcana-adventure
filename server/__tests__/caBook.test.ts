/**
 * The book, and the fold every item sheet gained with it.
 *
 * The shape of the page rather than how it draws: that the bookkeeping is
 * inside one folding block, that it starts open everywhere except a book,
 * and that a book has pages to turn.
 */
import { describe, it, expect, vi } from "vitest";
vi.mock("../agnostic/snapshot", () => ({ createFromSnapshot: vi.fn(), copyNotes: vi.fn(), takeSnapshot: vi.fn() }));
import { itemTemplate, itemPage, ITEM_FOLD_ID, BOOK_PAGES_ID, kitTemplates, ITEM_TYPES, CA_ITEM_TEMPLATE_NAMES } from "../agnostic/kits/ca";

/**
 * The page a kind of item is laid out as.
 *
 * Built the same way the template builds it, from the same function, so what
 * is asserted here is what a sheet gets.
 */
const pageOf = (kind: any): any[] => {
  const t: any = itemTemplate(kind);
  // itemTemplate stores the page as a document; this rebuilds the shape it
  // was built from, which is what there is to make assertions about.
  return (t.__page as any[]) ?? [];
};

/** Every node on a template's page, however deep. */
const all = (nodes: any[]): any[] => nodes.flatMap((n) => [n, ...all(n?.content ?? [])]);


describe("the fold every item sheet gained", () => {
  const sheet = (kind: any) => all(pageOf(kind));

  it("puts the bookkeeping inside one folding block", () => {
    const folds = sheet("Weapon").filter((n) => n.type === "agFold");
    expect(folds.length).toBe(1);
    const inside = all(folds[0].content).map((n) => n.attrs?.ref ?? n.type);
    // The chips, the GM note, the stats and the durability bar — the slab
    // from the top of the sheet, now in one place.
    expect(inside).toContain("item_type");
    expect(inside).toContain("qty");
    expect(inside).toContain("durability");
    expect(inside).toContain("agRegion");
  });

  it("leaves the summary outside it, which is the thing you read", () => {
    const top = pageOf("Weapon");
    expect(top[0]?.attrs?.ref).toBe("summary");
  });

  it("starts open on everything but a book", () => {
    for (const kind of ["Weapon", "Armor", "Consumable", "Miscellaneous", "Currency"]) {
      const fold = sheet(kind as any).find((n) => n.type === "agFold");
      expect(fold.attrs.open, kind).toBe(true);
    }
  });

  it("starts shut on a book, because you opened it to read", () => {
    expect(sheet("Book").find((n) => n.type === "agFold").attrs.open).toBe(false);
  });

  it("uses one id, so an upgrade can find the block it made last time", () => {
    for (const kind of ["Weapon", "Book", "Station"]) {
      expect(sheet(kind as any).find((n) => n.type === "agFold").attrs.foldId, kind).toBe(ITEM_FOLD_ID);
    }
  });

  it("keeps the rest of the sheet out of the fold", () => {
    // A weapon's rolls and runes are what the sheet is for; folding those
    // away with the bookkeeping would hide the useful half.
    const fold = sheet("Weapon").find((n) => n.type === "agFold");
    const inside = all(fold.content).map((n) => n.type);
    expect(inside).not.toContain("agRolls");
    expect(inside).not.toContain("agEffects");
  });
});

describe("the book", () => {
  const sheet = all(pageOf("Book"));

  it("has pages", () => {
    const pages = sheet.filter((n) => n.type === "agPages");
    expect(pages.length).toBe(1);
    expect(pages[0].attrs.pagesId).toBe(BOOK_PAGES_ID);
    expect(pages[0].content.every((c: any) => c.type === "agPage")).toBe(true);
    expect(pages[0].content.length).toBeGreaterThanOrEqual(2);
  });

  it("starts as a book rather than a scroll", () => {
    expect(sheet.find((n) => n.type === "agPages").attrs.mode).toBe("book");
  });

  it("never has an empty page, which the editor cannot hold", () => {
    for (const pg of sheet.find((n) => n.type === "agPages").content) {
      expect(pg.content.length).toBeGreaterThan(0);
    }
  });

  it("is an ordinary item sheet otherwise", () => {
    // GM notes, rolls, effects — all of it, because it is a sheet like any
    // other and that was the point.
    const types = sheet.map((n) => n.type);
    expect(types).toContain("agRegion");
    expect(types).toContain("agRolls");
    expect(types).toContain("agEffects");
  });

  it("is a kind of item anybody can pick", () => {
    expect(ITEM_TYPES).toContain("Book");
  });

  it("is one of the templates every campaign gets", () => {
    // Which is what gets it to campaigns made before it existed.
    expect(kitTemplates().map(([, s]) => (s as any).note.name)).toContain("CA Book");
    expect(CA_ITEM_TEMPLATE_NAMES).toContain("CA Book");
  });

  it("gave the miscellaneous template its new name in the list too", () => {
    expect(CA_ITEM_TEMPLATE_NAMES).toContain("CA Miscellaneous");
    expect(CA_ITEM_TEMPLATE_NAMES).not.toContain("CA Item");
  });

  it("says what it is for", () => {
    expect((itemTemplate("Book") as any).note.templateMeta.description).toMatch(/pages/i);
    expect((itemTemplate("Book") as any).note.templateMeta.description).toMatch(/scroll/i);
  });
});
