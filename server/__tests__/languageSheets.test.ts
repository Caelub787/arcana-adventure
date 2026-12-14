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
  });

  it("and the sheets go straight in it", () => {
    // Not "Languages/Languages", which reads like a mistake even though
    // the skills folder happens to be shaped that way.
    expect(LANGUAGE_SHEETS_FOLDER).toBe(LANGUAGES_FOLDER);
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
    expect(src).toMatch(/if \(level < 72\) await upgrade72\(store\)/);
  });
});

describe("a campaign made from scratch", () => {
  it("gets the language template with the rest of the kit", async () => {
    const { kitTemplates } = await import("../agnostic/kits/ca");
    expect(kitTemplates().some(([key]) => key === "language")).toBe(true);
  });
});

describe("a character picking its languages", () => {
  const ca = require("fs").readFileSync(
    require("path").join(process.cwd(), "server/agnostic/kits/ca.ts"), "utf8",
  );
  const up = require("fs").readFileSync(
    require("path").join(process.cwd(), "server/agnostic/kits/upgrade.ts"), "utf8",
  );

  it("picks from the campaign's languages rather than typing a word", () => {
    expect(ca).toMatch(/add: \{ types: \["language"\]/);
  });

  it("can have several, since most characters do", () => {
    // A connections block rather than a select: a select is one answer.
    expect(ca).toMatch(/links\("languages_known", \[\], CHARACTER_LANGUAGES_CONFIG\)/);
  });

  it("is on the sheet beside the traits, not in with the numbers", () => {
    expect(ca).toMatch(/\.\.\.traitsNodes\(\),\s*\n\s*\.\.\.languagesNodes\(\),/);
  });

  it("reaches sheets that already exist", () => {
    expect(up).toMatch(/putLanguagesOnCharacters/);
  });

  it("without being added twice to one that has it", () => {
    expect(up).toMatch(/languages_known"\).length\) return;/);
  });

  it("and the first pass left whatever was typed into the old box alone", () => {
    // Reading "Old Veridish" and guessing which sheet it means would be
    // wrong as often as right, and quietly wrong at that.
    const at = up.indexOf("async function putLanguagesOnCharacters");
    const fn = up.slice(at, up.indexOf("\nasync function", at + 10));
    expect(fn).not.toMatch(/field\.set|putField|"languages"/);
  });
});

describe("the typed in box it replaces", () => {
  const ca = require("fs").readFileSync(
    require("path").join(process.cwd(), "server/agnostic/kits/ca.ts"), "utf8",
  );
  const up = require("fs").readFileSync(
    require("path").join(process.cwd(), "server/agnostic/kits/upgrade.ts"), "utf8",
  );
  const chips = ca.slice(ca.indexOf("export function identityChips"), ca.indexOf("TRAIT_ICON_COLUMNS"));
  const migration = up.slice(up.indexOf("async function upgrade76"));

  it("is off the sheet", () => {
    // Two Languages on one sheet, one of them a box you type into that
    // does nothing, is worse than either on its own: the one at the top
    // is the one you see.
    expect(chips).not.toMatch(/chip\("languages"/);
  });

  it("and off the template, so a new character does not start with one", () => {
    expect(ca).not.toMatch(/\.text\("languages", "Languages"/);
    expect(migration).toMatch(/removeField/);
  });

  it("but what was typed in it is carried across where the name matches", () => {
    // "Common" on forty sheets is forty links, not forty people being
    // asked to do it by hand.
    expect(migration).toMatch(/reverseLabel: "languages_known"/);
    expect(migration).toMatch(/label: "speakers"/);
  });

  it("splitting a list the way somebody would have written it", () => {
    expect(migration).toMatch(/typed\.split/);
  });

  it("without linking the same language twice", () => {
    expect(migration).toMatch(/already\.has\(lang\.id\)/);
  });

  it("and nothing typed is thrown away", () => {
    // A name matching no sheet stays in the field, which is still on
    // the Values tab. Deleting it would be guessing.
    expect(migration).toMatch(/leftOver/);
    expect(migration).not.toMatch(/removeField\(.*typed|value: ""/);
  });

  it("the list reaches a sheet whose Traits block somebody took off", () => {
    // The first attempt gave up when there was no Traits block to sit
    // under, which left those sheets with the typed box and nothing else.
    expect(migration).toMatch(/else appendNodes\(frag, languagesNodes\(\)/);
  });

  it("and it is drawn in a layout the browser actually knows", () => {
    // "chips" was not one of them, so it quietly came out as a table of
    // one column.
    expect(ca).not.toMatch(/layout: "chips"/);
    const at = ca.indexOf("CHARACTER_LANGUAGES_CONFIG = {");
    const cfg = ca.slice(at, ca.indexOf("};", at));
    expect(cfg).toMatch(/layout: "cards"/);
    // And the name shows without being hunted for: the icons layout
    // keeps it behind a hover, which on a phone is a long press on a
    // picture of nothing.
    expect(cfg).not.toMatch(/layout: "icons"/);
  });
});

describe("which pairs a language has", () => {
  it("is on the sheet, and starts as the twenty six", () => {
    const f = field("glyph_on");
    expect(f).toBeTruthy();
    expect(JSON.parse(String(f!.value))).toHaveLength(26);
  });

  it("is kept with the key rather than on show", () => {
    // Which pairs a language uses says something about how it sounds.
    expect(field("glyph_on")?.acl.view).toBe("owners");
  });

  it("reaches languages made before the question was asked", () => {
    const src = require("fs").readFileSync(
      require("path").join(process.cwd(), "server/agnostic/kits/upgrade.ts"), "utf8",
    );
    expect(src).toMatch(/if \(level < 73\) await upgrade73\(store\)/);
    const at = src.indexOf("async function upgrade73");
    const up = src.slice(at, src.indexOf("\nasync function", at + 10));
    expect(up).toMatch(/glyph_on/);
    // And never twice on the same sheet.
    expect(up).toMatch(/if \(fields\?\.get\("glyph_on"\)\) continue;/);
  });

  it("and turning one off never deletes what was drawn for it", () => {
    const src = require("fs").readFileSync(
      require("path").join(process.cwd(), "server/agnostic/kits/upgrade.ts"), "utf8",
    );
    const at = src.indexOf("async function upgrade73");
    const up = src.slice(at, src.indexOf("\nasync function", at + 10));
    expect(up).not.toMatch(/glyph_shapes|removeField/);
  });
});

describe("tracing a letter drawn somewhere else", () => {
  it("has somewhere to keep the picture", () => {
    expect(field("glyph_trace")).toBeTruthy();
  });

  it("kept with the key, since a picture filed under a letter is that letter", () => {
    expect(field("glyph_trace")?.acl.view).toBe("owners");
  });

  it("and how strongly it shows, which is not a secret", () => {
    const o = field("trace_opacity");
    expect(o?.type).toBe("number");
    expect(o?.value).toBe(35);
  });

  it("reaches languages made before there was one", () => {
    const src = require("fs").readFileSync(
      require("path").join(process.cwd(), "server/agnostic/kits/upgrade.ts"), "utf8",
    );
    expect(src).toMatch(/if \(level < 74\) await upgrade74\(store\)/);
    const at = src.indexOf("async function upgrade74");
    const up = src.slice(at);
    expect(up).toMatch(/glyph_trace/);
    expect(up).toMatch(/if \(!fields\?\.get\("glyph_trace"\)\)/);
  });
});
