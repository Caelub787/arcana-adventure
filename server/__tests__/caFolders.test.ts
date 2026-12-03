/**
 * Where the kit's templates are filed.
 *
 * Every template used to land in one flat folder. At ten that was fine; at
 * thirty-odd most of what a GM scrolls past belongs to the crafting systems,
 * which a campaign not using crafting never touches.
 */
import { describe, it, expect, vi } from "vitest";
// From caFolders, not caCrafting: the filing has to be answerable without a
// database, which is the whole reason the names moved there.
import {
  CA_KIT_FOLDER, CA_CRAFTING_FOLDER, RENAMED_TEMPLATES, isKitFolder, folderForTemplate,
  CA_CRAFTING_TEMPLATE_NAMES, CA_CRAFT_ITEM_TEMPLATE_NAMES, CA_DEF_TEMPLATE_NAMES, CA_STATION_TEMPLATES,
  CA_WOUNDS_FOLDER,
} from "../agnostic/kits/caFolders";
// ca.ts reaches the database through the store it writes to, so the list of
// templates is read with the rest of it stubbed out. The list itself is pure.
vi.mock("../agnostic/snapshot", () => ({ createFromSnapshot: vi.fn(), copyNotes: vi.fn(), takeSnapshot: vi.fn() }));
import { readFileSync } from "fs";
import { kitTemplates } from "../agnostic/kits/ca";

describe("which folder a template goes in", () => {
  it("puts the crafting ones together", () => {
    for (const name of ["CA Blueprint", "CA Recipe", "CA Rune Recipe", "CA Forge", "CA Alchemist Pot", "CA Material", "CA Ingredient"]) {
      expect(folderForTemplate(name), name).toBe(CA_CRAFTING_FOLDER);
    }
  });

  it("leaves everything else where the kit has always put it", () => {
    for (const name of ["CA Character", "CA Weapon", "CA Armor", "CA Consumable", "CA Species", "CA Ability"]) {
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

// --------------------------------------------------------------------------- every template, everywhere

describe("the kit's own list of templates", () => {
  it("names each one once", () => {
    // Two entries with the same name would mean one of them never exists,
    // because filling in what is missing goes by name.
    const names = kitTemplates().map(([, s]) => s.note.name);
    expect(new Set(names).size).toBe(names.length);
  });

  it("includes the ones added after the kit shipped", () => {
    // These are exactly the templates a campaign made two years ago would be
    // missing, which is the gap filling-in closes.
    const names = new Set(kitTemplates().map(([, s]) => s.note.name));
    for (const late of ["CA Weapon Type", "CA Species", "Trait", "CA Ability", "CA Ability Aspect", "CA Attack Aspect"]) {
      expect(names.has(late), late).toBe(true);
    }
  });

  it("has a name on every one, since that is what missing is judged by", () => {
    for (const [key, s] of kitTemplates()) expect(s.note.name, key).toBeTruthy();
  });

  it("marks every one as a template", () => {
    for (const [key, s] of kitTemplates()) expect(s.note.isTemplate, key).toBe(true);
  });

  it("files each one where the table says", () => {
    for (const [, s] of kitTemplates()) {
      expect(folderForTemplate(s.note.name)).toMatch(/^Cultivator's Adventure/);
    }
  });

  it("gives the same list every time it is asked", () => {
    // It is called once to fill a new campaign and again to patch an old one;
    // a list that varied would give two campaigns different templates.
    expect(kitTemplates().map(([k, s]) => `${k}:${s.note.name}`))
      .toEqual(kitTemplates().map(([k, s]) => `${k}:${s.note.name}`));
  });
});

// --------------------------------------------------------------------------- wounds

describe("where wounds live", () => {
  it("keeps the wound template with the wounds", () => {
    expect(folderForTemplate("CA Wound")).toBe(CA_WOUNDS_FOLDER);
  });

  it("is a folder inside the kit's, like the crafting one", () => {
    expect(CA_WOUNDS_FOLDER.startsWith(`${CA_KIT_FOLDER}/`)).toBe(true);
    expect(CA_WOUNDS_FOLDER).not.toBe(CA_CRAFTING_FOLDER);
  });

  it("counts as the kit's own, so the next upgrade leaves it be", () => {
    // isKitFolder is what says "the kit put this here, it may move it". A
    // folder it did not know about would be treated as somebody's own filing
    // and never tidied again.
    expect(isKitFolder(CA_WOUNDS_FOLDER)).toBe(true);
  });

  it("doesn't drag the character sheet in with them", () => {
    // Wounds share the Characters tab with the characters; the point is that
    // the characters stay at the top of it.
    expect(folderForTemplate("CA Character")).toBe(CA_KIT_FOLDER);
    expect(folderForTemplate("CA Beast")).toBe(CA_KIT_FOLDER);
  });
});

describe("the list that makes wounds", () => {
  it("files what it makes in the wounds folder", () => {
    // Every scratch anybody takes is a sheet. Without this they land loose at
    // the top of the Characters tab and bury the characters.
    const kit = readFileSync(new URL("../agnostic/kits/ca.ts", import.meta.url), "utf8");
    const list = kit.slice(kit.indexOf('links("wounds"'), kit.indexOf('links("wounds"') + 400);
    expect(list).toContain("folder: CA_WOUNDS_FOLDER");
  });

  it("is honoured by the op that makes it, not just written down", () => {
    const ops = readFileSync(new URL("../agnostic/ops.ts", import.meta.url), "utf8");
    const made = ops.slice(ops.indexOf('case "note.createLinked"'), ops.indexOf('case "note.removeLinked"'));
    expect(made).toContain("listCfg?.add?.folder");
    expect(made).toContain("folder: listFolder");
  });
});
