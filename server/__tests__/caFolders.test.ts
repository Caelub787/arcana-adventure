/**
 * Where the kit's templates are filed.
 *
 * Every template used to land in one flat folder. At ten that was fine; at
 * thirty-odd most of what a GM scrolls past belongs to the crafting systems,
 * which a campaign not using crafting never touches.
 */
import { describe, it, expect } from "vitest";
// From caFolders, not caCrafting: the filing has to be answerable without a
// database, which is the whole reason the names moved there.
import {
  CA_KIT_FOLDER, CA_CRAFTING_FOLDER, RENAMED_TEMPLATES, isKitFolder, folderForTemplate,
  CA_CRAFTING_TEMPLATE_NAMES, CA_CRAFT_ITEM_TEMPLATE_NAMES, CA_DEF_TEMPLATE_NAMES, CA_STATION_TEMPLATES,
} from "../agnostic/kits/caFolders";

describe("which folder a template goes in", () => {
  it("puts the crafting ones together", () => {
    for (const name of ["CA Blueprint", "CA Recipe", "CA Rune Recipe", "CA Forge", "CA Alchemist Pot", "CA Material", "CA Ingredient"]) {
      expect(folderForTemplate(name), name).toBe(CA_CRAFTING_FOLDER);
    }
  });

  it("leaves everything else where the kit has always put it", () => {
    for (const name of ["CA Character", "CA Weapon", "CA Armor", "CA Consumable", "CA Wound", "CA Species", "CA Ability"]) {
      expect(folderForTemplate(name), name).toBe(CA_KIT_FOLDER);
    }
  });

  it("knows every crafting template without anybody listing them twice", () => {
    // Built from the crafting kit's own lists, so one added there is filed
    // with its own kind on its own.
    for (const name of Object.values(CA_CRAFT_ITEM_TEMPLATE_NAMES)) expect(CA_CRAFTING_TEMPLATE_NAMES.has(name)).toBe(true);
    for (const name of Object.values(CA_DEF_TEMPLATE_NAMES)) expect(CA_CRAFTING_TEMPLATE_NAMES.has(name)).toBe(true);
    for (const st of CA_STATION_TEMPLATES) expect(CA_CRAFTING_TEMPLATE_NAMES.has(st.name)).toBe(true);
  });

  it("keeps the crafting folder inside the kit's folder", () => {
    // So one kit is one tree, rather than two things at the top level.
    expect(CA_CRAFTING_FOLDER.startsWith(`${CA_KIT_FOLDER}/`)).toBe(true);
  });

  it("counts both as the kit's own, and nothing else", () => {
    expect(isKitFolder(CA_KIT_FOLDER)).toBe(true);
    expect(isKitFolder(CA_CRAFTING_FOLDER)).toBe(true);
    for (const mine of ["Gear/Weapons", "", null, undefined, "Cultivator's Adventure/Mine"]) {
      expect(isKitFolder(mine as any), String(mine)).toBe(false);
    }
  });
});

describe("the template that was renamed", () => {
  it("gives the miscellaneous one a name you can find", () => {
    expect(RENAMED_TEMPLATES).toContainEqual(["CA Item", "CA Miscellaneous"]);
  });

  it("files it with the ordinary templates either way", () => {
    // The rename and the filing have to agree, or a template moves because
    // it was renamed.
    for (const [from, to] of RENAMED_TEMPLATES) expect(folderForTemplate(from)).toBe(folderForTemplate(to));
  });
});
