/**
 * Languages as sheets.
 *
 * A character used to have a Languages box with words typed into it, so
 * "Old Veridish" was a string and nothing else. A language is a thing
 * now: a sheet with a key on it, pickable from a list, and something a
 * passage can be written in.
 *
 * The two halves of the sheet matter. The shapes are public, because
 * they are drawn on the page where everyone can see them. The key is
 * not, and it is withheld by the server rather than hidden by the page,
 * so the developer tools are no help.
 */
import { describe, it, expect, vi } from "vitest";
vi.mock("../agnostic/snapshot", () => ({ createFromSnapshot: vi.fn(), copyNotes: vi.fn(), takeSnapshot: vi.fn() }));
vi.mock("../db", () => ({ pool: { query: async () => ({ rows: [] }) } }));
import { AG_BUILTIN_TYPES } from "@shared/agnostic/types";
import { languageTemplateSnapshot, LANGUAGES_FOLDER, LANGUAGE_SHEETS_FOLDER, COMMON_LANGUAGE } from "../agnostic/kits/ca";

const snap = languageTemplateSnapshot();
const field = (key: string) => snap.fields.find((f) => f.key === key);

describe("the kind of sheet", () => {
  it("exists", () => {
    const t = AG_BUILTIN_TYPES.find((x) => x.id === "language");
    expect(t).toBeTruthy();
    expect(t!.plural).toBe("Languages");
  });

  it("is offered in the library, since a language outlives one campaign", () => {
    expect(AG_BUILTIN_TYPES.find((x) => x.id === "language")!.library).toBe(true);
  });
});

describe("the blank template", () => {
  it("is a language, and named so it is findable", () => {
    expect(snap.note.type).toBe("language");
    expect(snap.note.name).toBe("CA Language");
  });

  it("says which way the writing runs, with the three choices", () => {
    const d = field("direction");
    expect(d?.options?.choices).toEqual(["Left to right", "Right to left", "Top to bottom"]);
    expect(d?.value).toBe("Left to right");
  });

  it("can be marked as plain English, for the ones with no writing of their own", () => {
    expect(field("plain_english")?.type).toBe("boolean");
  });

  it("keeps the shapes where everyone can see them", () => {
    // They are drawn on the page in front of the player either way.
    expect(field("glyph_shapes")?.acl.view).toBe("everyone");
  });

  it("and the key where only the GM and those who know it can", () => {
    // "owners" covers the sheet's owners and its users, and the users are
    // kept in step with the characters that have the language.
    expect(field("glyph_key")?.acl.view).toBe("owners");
    expect(field("glyph_key")?.acl.edit).toBe("gm");
  });

  it("lets nobody but the GM change either", () => {
    expect(field("glyph_shapes")?.acl.edit).toBe("gm");
  });
});

describe("where they live", () => {
  it("has a folder of its own", () => {
    expect(LANGUAGES_FOLDER).toBe("Languages");
    expect(LANGUAGE_SHEETS_FOLDER.startsWith(LANGUAGES_FOLDER + "/")).toBe(true);
  });
});

describe("Common", () => {
  it("is named the thing everybody calls it", () => {
    expect(COMMON_LANGUAGE).toBe("Common");
  });

  it("is added by the upgrade, as plain English", () => {
    const src = require("fs").readFileSync(
      require("path").join(process.cwd(), "server/agnostic/kits/upgrade.ts"), "utf8",
    );
    const up = src.slice(src.indexOf("async function upgrade72"));
    expect(up).toMatch(/COMMON_LANGUAGE/);
    expect(up).toMatch(/plain_english/);
  });

  it("is only added when it is not already there", () => {
    const src = require("fs").readFileSync(
      require("path").join(process.cwd(), "server/agnostic/kits/upgrade.ts"), "utf8",
    );
    expect(src.slice(src.indexOf("async function upgrade72"))).toMatch(/haveCommon/);
  });

  it("and the kit level went up, so old campaigns get all of it", () => {
    const src = require("fs").readFileSync(
      require("path").join(process.cwd(), "server/agnostic/kits/upgrade.ts"), "utf8",
    );
    expect(src).toMatch(/CA_KIT_LEVEL = 72/);
    expect(src).toMatch(/if \(level < 72\) await upgrade72\(store\)/);
  });
});

describe("a campaign made from scratch", () => {
  it("gets the language template with the rest of the kit", async () => {
    const { kitTemplates } = await import("../agnostic/kits/ca");
    expect(kitTemplates().some(([key]) => key === "language")).toBe(true);
  });
});
