/**
 * Cutting English into the pieces a fantasy language has symbols for.
 *
 * The whole feel of a made-up written language comes from this. Spell
 * every word out letter by letter and it reads as a cipher: one shape
 * per English letter, crackable by a player with a pencil and ten
 * minutes. Give "TH" and "ING" and "STR" their own symbols and it reads
 * as writing.
 *
 * So the rule is longest first, with two exceptions that stop it being
 * silly: a beginning only counts at the start of a word and an ending
 * only at the end, or "sting" comes out as ST and ING and "under" as UN
 * and DER, neither of which is how anybody says them.
 */
import { describe, it, expect } from "vitest";
import { cutUp, joinUp, AG_TOKENS, AG_TOKEN_GROUPS, isAgToken, DEFAULT_ON, tokensOn } from "./language";

const tokens = (s: string, has?: (t: string) => boolean) =>
  cutUp(s, has).map((p) => p.token || p.text);

describe("the key itself", () => {
  it("has no entry twice, however the groups are arranged", () => {
    const seen = AG_TOKENS.map((t) => t.token);
    expect(new Set(seen).size).toBe(seen.length);
  });

  it("is all capitals, since that is how the key is written down", () => {
    for (const t of AG_TOKENS) expect(t.token).toBe(t.token.toUpperCase());
  });

  it("has the twenty six on their own", () => {
    const letters = AG_TOKEN_GROUPS.find((g) => g.id === "letters")!.tokens;
    expect(letters).toHaveLength(26);
    expect(letters[0]).toBe("A");
    expect(letters[25]).toBe("Z");
  });

  it("knows what is in it", () => {
    expect(isAgToken("th")).toBe(true);
    expect(isAgToken("ZZ")).toBe(false);
  });
});

describe("cutting a word up", () => {
  it("takes the longest symbol that fits", () => {
    // TCH over CH over C and H. A key with a symbol for TCH should use it.
    expect(tokens("catch")).toEqual(["C", "A", "TCH"]);
    expect(tokens("chat")).toEqual(["CH", "A", "T"]);
  });

  it("prefers a three letter blend to the two inside it", () => {
    expect(tokens("strap")).toEqual(["STR", "A", "P"]);
    // "shred" comes out SHR then the ED ending. Nothing here knows that
    // the "ed" in shred is not a past tense, and a dictionary is not worth
    // carrying for this: what matters is that it is cut the same way every
    // time, so a passage reads back exactly as it was written.
    expect(tokens("shred")).toEqual(["SHR", "ED"]);
  });

  it("takes vowel teams whole", () => {
    expect(tokens("boat")).toEqual(["B", "OA", "T"]);
    expect(tokens("night")).toEqual(["N", "IGH", "T"]);
  });

  it("and r with a vowel", () => {
    expect(tokens("far")).toEqual(["F", "AR"]);
    expect(tokens("chair")).toEqual(["CH", "AIR"]);
  });
});

describe("beginnings and endings, which only count where they belong", () => {
  it("takes a beginning at the start of a word", () => {
    expect(tokens("undo")).toEqual(["UN", "D", "O"]);
    expect(tokens("rewrite")).toEqual(["RE", "WR", "I", "T", "E"]);
  });

  it("does not take one in the middle", () => {
    // "fun" must not end up as F plus the beginning UN.
    expect(tokens("fun")).toEqual(["F", "U", "N"]);
  });

  it("takes an ending at the end of a word", () => {
    // MP is an end-of-word blend, so it is not taken mid-word here.
    expect(tokens("jumping")).toEqual(["J", "U", "M", "P", "ING"]);
    expect(tokens("jump")).toEqual(["J", "U", "MP"]);
    expect(tokens("sadly")).toEqual(["S", "A", "D", "LY"]);
  });

  it("does not take one in the middle", () => {
    // "lying" must not be L, then the ending ING sitting mid-word.
    expect(tokens("linger")).toEqual(["L", "I", "NG", "ER"]);
  });

  it("will not make a whole word out of nothing but an ending", () => {
    // "ing" on its own is a word being spelled, not a suffix with no stem.
    expect(tokens("ing")).toEqual(["I", "NG"]);
    expect(tokens("ed")).toEqual(["E", "D"]);
  });

  it("nor out of nothing but a beginning", () => {
    // "in" is a preposition here, not the front of "inside".
    expect(tokens("in")).toEqual(["I", "N"]);
    expect(tokens("re")).toEqual(["R", "E"]);
  });

  it("which still holds once whole words are in play", () => {
    // "in" has no symbol of its own, so it is still spelled out rather
    // than taking the prefix IN with a single letter hanging off it.
    expect(tokens("in", () => true)).toEqual(["I", "N"]);
  });
});

describe("everything that is not a letter", () => {
  it("comes through exactly as it was", () => {
    // Nothing enabled beyond the sounds, so "you" is spelled out and the
    // comma and the bang are written as themselves.
    const sounds = (t: string) => !/^[A-Z]{2,}$/.test(t) || !["YOU", "THE", "AND"].includes(t);
    expect(tokens("hi, you!", sounds)).toEqual(["H", "I", ",", " ", "Y", "OU", "!"]);
  });

  it("keeps numbers alone", () => {
    expect(tokens("3 cats")).toEqual(["3", " ", "C", "A", "T", "S"]);
  });

  it("and puts the sentence back together exactly", () => {
    for (const line of ["The thorn-struck rider!", "a", "", "Catch 22 things, quickly.", "ÆØ ligatures"]) {
      expect(joinUp(cutUp(line))).toBe(line);
    }
  });
});

describe("a key that is only half drawn", () => {
  it("falls back to single letters for what it has no symbol for", () => {
    const onlyLetters = (t: string) => t.length === 1;
    expect(tokens("that", onlyLetters)).toEqual(["T", "H", "A", "T"]);
  });

  it("uses the pairs it does have", () => {
    const some = (t: string) => t.length === 1 || t === "TH";
    expect(tokens("that", some)).toEqual(["TH", "A", "T"]);
  });

  it("leaves a letter with no symbol as plain text", () => {
    const noQ = (t: string) => t !== "Q";
    const pieces = cutUp("quit", noQ);
    expect(pieces[0]).toMatchObject({ token: "", text: "q" });
  });
});

describe("capitals", () => {
  it("are remembered, so the English comes back the way it was written", () => {
    // "The" is a whole word with a symbol of its own here, so it is one
    // piece rather than TH and E, and the capital is still remembered.
    const pieces = cutUp("The Thing");
    expect(pieces[0]).toMatchObject({ token: "THE", text: "The", caps: true });
    expect(pieces[2]).toMatchObject({ token: "TH", text: "Th", caps: true });
    expect(joinUp(pieces)).toBe("The Thing");
  });

  it("are not a different symbol", () => {
    expect(tokens("THE")).toEqual(tokens("the"));
  });
});

describe("which pieces a language has turned on", () => {
  it("starts as the twenty six and nothing else", () => {
    // A hundred and seven cells of nothing to scroll past is not a
    // starting point, and a half-drawn pair would get used in a word
    // before anybody meant it to.
    expect(DEFAULT_ON).toHaveLength(26);
    expect(DEFAULT_ON).toContain("A");
    expect(DEFAULT_ON).not.toContain("TH");
    expect(tokensOn(null).size).toBe(26);
    expect(tokensOn("").has("SH")).toBe(false);
  });

  it("reads what a sheet has turned on", () => {
    expect(tokensOn('["A","TH","sh"]')).toEqual(new Set(["A", "TH", "SH"]));
  });

  it("takes a list it is handed rather than only a string", () => {
    expect(tokensOn(["A", "TH"])).toEqual(new Set(["A", "TH"]));
  });

  it("ignores anything that is not a real piece", () => {
    expect(tokensOn('["A","ZZZ",3,null]')).toEqual(new Set(["A"]));
  });

  it("lets everything be turned off, which writes in plain letters", () => {
    // Different from never having been asked, which is the alphabet.
    expect(tokensOn("[]").size).toBe(0);
  });

  it("falls back to the alphabet on junk, rather than to nothing", () => {
    expect(tokensOn("{not json").size).toBe(26);
  });
});

describe("whole words with a symbol of their own", () => {
  const all = () => true;

  it("takes the word rather than spelling it", () => {
    // The point of the group: "and" having a mark of its own is what
    // makes a script look old, the way & does.
    expect(tokens("and", all)).toEqual(["AND"]);
    expect(tokens("the", all)).toEqual(["THE"]);
  });

  it("only when it is the whole word", () => {
    // Otherwise "sand" ends with the word "and" and "them" is "the" and m.
    expect(tokens("sand", all)).not.toContain("AND");
    expect(tokens("theme", all)).not.toContain("THE");
  });

  it("beats the letters and pairs that would swallow it", () => {
    expect(tokens("of", all)).toEqual(["OF"]);
  });

  it("and is spelled out when the language has no symbol for it", () => {
    const noWords = (t: string) => t !== "AND";
    // ND is an end-of-word blend and needs a stem to hang off, so a three
    // letter word falls all the way back to single letters.
    expect(tokens("and", noWords)).toEqual(["A", "N", "D"]);
  });

  it("does not care about capitals", () => {
    expect(tokens("And", all)).toEqual(tokens("and", all));
  });

  it("leaves single letter words to the alphabet", () => {
    // A and I already have symbols as letters; two symbols for one thing
    // would be a key that contradicts itself.
    const words = AG_TOKEN_GROUPS.find((g) => g.id === "words")!.tokens;
    expect(words.every((w) => w.length > 1)).toBe(true);
  });
});

describe("punctuation with a symbol of its own", () => {
  const all = () => true;

  it("takes a mark the language has one for", () => {
    expect(tokens("hi.", all)).toEqual(["H", "I", "."]);
  });

  it("takes the longest mark first", () => {
    expect(tokens("wait...", all)).toContain("...");
  });

  it("writes a mark it has no symbol for as itself", () => {
    const noStop = (t: string) => t !== ".";
    const pieces = cutUp("hi.", noStop);
    expect(pieces[pieces.length - 1]).toMatchObject({ token: "", text: "." });
  });

  it("and a space is always a space", () => {
    // Nothing is gained by a symbol for the gap between words.
    expect(tokens("a b", all)).toEqual(["A", " ", "B"]);
  });
});

describe("what a new language starts with", () => {
  it("has neither words nor punctuation turned on", () => {
    // Both are choices about how a script looks, not things every
    // language has.
    expect(DEFAULT_ON).not.toContain("AND");
    expect(DEFAULT_ON).not.toContain(".");
  });
});
