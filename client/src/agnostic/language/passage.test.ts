/**
 * Writing English in a language, and reading it back.
 *
 * The rule that matters: the English is never stored. What goes into
 * the page is a list of symbol names, and those names are noise, so a
 * player with the developer tools open has a list of nonsense and no
 * letters. Reading it needs the key, which the server only sends to
 * people whose characters know the language.
 */
import { describe, it, expect } from "vitest";
import { writeIn, readBack, isGlyph, standsFor, howHidden } from "./passage";

/** A small language: the letters it needs, plus TH. */
const key = {
  gtttt: "T", ghhhh: "H", geeee: "E", gdddd: "D", goooo: "O", grrrr: "R",
  gthth: "TH", gaaaa: "A", gcccc: "C", gllll: "L", gssss: "S",
};

describe("writing it down", () => {
  it("uses a symbol for every piece it has one for", () => {
    const written = writeIn("the", key);
    expect(written).toEqual([{ g: "gthth" }, { g: "geeee" }]);
  });

  it("stores no English at all", () => {
    const written = writeIn("the door", key);
    const asText = JSON.stringify(written);
    // "door" is d, oo, r, and the language has no OO, so O then O.
    expect(asText).not.toMatch(/door/i);
    expect(asText).not.toMatch(/"[A-Z]"/);
  });

  it("keeps spaces and punctuation as they were", () => {
    const written = writeIn("the, the", key);
    expect(written.filter((w) => !isGlyph(w))).toEqual([{ t: ", " }]);
  });

  it("writes a letter it has no symbol for as that letter", () => {
    // The one leak there is, and it cannot be designed away: the GM has
    // to draw the alphabet before hiding anything that matters.
    const written = writeIn("zed", key);
    expect(written[0]).toEqual({ t: "z" });
  });

  it("runs plain letters together rather than one part each", () => {
    const written = writeIn("xyz", key);
    expect(written).toEqual([{ t: "xyz" }]);
  });

  it("does not care about capitals", () => {
    expect(writeIn("The", key)).toEqual(writeIn("the", key));
  });
});

describe("reading it back with the key", () => {
  it("gives the words back", () => {
    expect(readBack(writeIn("the cold", key), key)).toBe("the cold");
  });

  it("keeps what was written plainly", () => {
    expect(readBack(writeIn("the, the!", key), key)).toBe("the, the!");
  });

  it("comes back in lower case, since the script has no capitals", () => {
    expect(readBack(writeIn("The Door", key), key)).toBe("the door");
  });

  it("says so for a symbol the key no longer has", () => {
    // A symbol cleared off the sheet after a passage was written.
    expect(readBack([{ g: "gone" }], key)).toBe("?");
  });
});

describe("reading one symbol at a time", () => {
  it("says what it stands for", () => {
    expect(standsFor(key, "gthth")).toBe("TH");
  });

  it("and nothing for one that is not in the key", () => {
    expect(standsFor(key, "gnope")).toBe("");
  });
});

describe("how much is actually hidden", () => {
  it("counts the symbols and the letters left in the open", () => {
    const written = writeIn("the zed", key);
    const { symbols, plain } = howHidden(written);
    expect(symbols).toBeGreaterThan(0);
    expect(plain).toBe(1); // the z
  });

  it("is all symbols for a language with a full alphabet", () => {
    expect(howHidden(writeIn("the", key)).plain).toBe(0);
  });
});

describe("pairs the language has not turned on", () => {
  it("are written as single letters even when a symbol was drawn", () => {
    // Drawn but off is a symbol kept for later, not one in use.
    const on = new Set(["T", "H", "E"]);
    const written = writeIn("the", key, on);
    expect(written).toEqual([{ g: "gtttt" }, { g: "ghhhh" }, { g: "geeee" }]);
  });

  it("and are used again the moment they are turned on", () => {
    const on = new Set(["T", "H", "E", "TH"]);
    expect(writeIn("the", key, on)).toEqual([{ g: "gthth" }, { g: "geeee" }]);
  });

  it("with everything on when nothing says otherwise", () => {
    expect(writeIn("the", key)).toEqual([{ g: "gthth" }, { g: "geeee" }]);
  });

  it("and a language with nothing on writes in plain letters", () => {
    const written = writeIn("the", key, new Set());
    expect(written).toEqual([{ t: "the" }]);
  });
});
