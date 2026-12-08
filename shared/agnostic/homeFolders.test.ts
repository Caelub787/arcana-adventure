/**
 * Everything the smith makes used to stay in the smith's own folders,
 * approved or not, which is a pile rather than a library.
 */
import { describe, it, expect } from "vitest";
import { homeFolderFor, pluralOf, templateKind, agTypePlural } from "./homeFolders";

describe("filing a finished sheet", () => {
  it("puts an item in the folder for its kind, not one called Items", () => {
    // One type covers a sword, a potion, a handful of herbs and some
    // rope. "Items" is not organised, it is the same pile with a name.
    expect(homeFolderFor("item", "CA Weapon")).toBe("Weapons");
    expect(homeFolderFor("item", "CA Consumable")).toBe("Consumables");
    expect(homeFolderFor("item", "CA Ingredient")).toBe("Ingredients");
    expect(homeFolderFor("item", "CA Ranged Weapon")).toBe("Ranged Weapons");
  });

  it("lands on the folder somebody already made by hand", () => {
    // A folder is only a path written on the sheet, so matching the
    // name is all there is to joining it.
    expect(homeFolderFor("item", "CA Weapon")).toBe("Weapons");
  });

  it("files everything else by its kind", () => {
    expect(homeFolderFor("ability", "CA Ability")).toBe("Abilities");
    expect(homeFolderFor("aspect", "CA Ability Aspect")).toBe("Aspects");
    expect(homeFolderFor("beast", null)).toBe("Beasts");
    expect(homeFolderFor("weapon_type", "CA Weapon Type")).toBe("Weapon Types");
    expect(homeFolderFor("recipe", "CA Recipe")).toBe("Recipes");
  });

  it("copes with an item whose template has gone", () => {
    expect(homeFolderFor("item", null)).toBe("Items");
    expect(homeFolderFor("item", "")).toBe("Items");
  });

  it("and with a kind the GM invented", () => {
    expect(homeFolderFor("spell", null)).toBe("Spells");
  });
});

describe("writing one of something as many", () => {
  it("leaves the words a plain s ruins", () => {
    // "Armors" in a sheet list is the kind of small wrongness that
    // makes an app feel machine made.
    expect(pluralOf("Armor")).toBe("Armor");
    expect(pluralOf("Miscellaneous")).toBe("Miscellaneous");
    expect(pluralOf("Ammunition")).toBe("Ammunition");
    expect(homeFolderFor("item", "CA Armor")).toBe("Armor");
    expect(homeFolderFor("item", "CA Miscellaneous")).toBe("Miscellaneous");
  });

  it("handles the endings that need more than an s", () => {
    expect(pluralOf("Torch")).toBe("Torches");
    expect(pluralOf("Box")).toBe("Boxes");
    expect(pluralOf("Accessory")).toBe("Accessories");
    expect(pluralOf("Key")).toBe("Keys");
  });

  it("and says nothing for nothing", () => {
    expect(pluralOf("")).toBe("");
    expect(pluralOf("   ")).toBe("");
  });
});

describe("reading the kit's name off a template", () => {
  it("drops the prefix and any version", () => {
    expect(templateKind("CA Weapon")).toBe("Weapon");
    expect(templateKind("CA Character v1")).toBe("Character");
    expect(templateKind("Homebrew Shield")).toBe("Homebrew Shield");
    expect(templateKind(null)).toBe("");
  });
});

describe("the plural the app already uses", () => {
  it("is taken from the kind rather than guessed", () => {
    expect(agTypePlural("species")).toBe("Species");
    expect(agTypePlural("npc")).toBe("NPCs");
    expect(agTypePlural("weapon_type")).toBe("Weapon Types");
  });
});
