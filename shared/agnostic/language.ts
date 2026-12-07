/**
 * Fantasy languages: the letters, and how English is cut into them.
 *
 * A language is a key. Each entry pairs a piece of written English with a
 * symbol somebody drew. Most are single letters, but the interesting ones
 * are not: "TH" is one sound and deserves one symbol, and a language whose
 * every word is spelled out letter by letter looks like a cipher rather
 * than a language.
 *
 * Nothing here knows about drawing, sheets or the app. It is the rule for
 * cutting a sentence into pieces, which has to be exactly the same
 * wherever it runs: the editor converting a passage, and the reader
 * turning it back. Two copies of that rule would mean a passage that
 * cannot be read back by the thing that wrote it.
 */

/** Which way the writing runs. */
export type AgWritingDirection = "ltr" | "rtl" | "ttb";

export const WRITING_DIRECTIONS: { id: AgWritingDirection; label: string; hint: string }[] = [
  { id: "ltr", label: "Left to right", hint: "Like English" },
  { id: "rtl", label: "Right to left", hint: "Like Arabic or Hebrew" },
  { id: "ttb", label: "Top to bottom", hint: "Columns, like traditional Japanese" },
];

export interface AgTokenGroup {
  id: string;
  label: string;
  /** Why these belong together, shown above the group while drawing. */
  hint: string;
  tokens: string[];
}

/**
 * Everything a language can have a symbol for.
 *
 * Ordered by group for the drawing sheet. The order WITHIN a group does
 * not matter to the tokenizer — that sorts by length — but it is the
 * order somebody draws them in, so it follows how they are taught.
 */
export const AG_TOKEN_GROUPS: AgTokenGroup[] = [
  {
    id: "letters",
    label: "Letters",
    hint: "The twenty six on their own. A language needs these even if it also has symbols for pairs, because not every pair turns up in every word.",
    tokens: "A B C D E F G H I J K L M N O P Q R S T U V W X Y Z".split(" "),
  },
  {
    id: "digraphs",
    label: "Pairs that make one sound",
    hint: "Two or three letters, one sound. These are the ones that make a language look written rather than enciphered.",
    tokens: ["TCH", "DGE", "TH", "SH", "CH", "WH", "PH", "GH", "CK", "NG", "KN", "WR", "GN", "MB"],
  },
  {
    id: "blends_l",
    label: "Blends with L",
    hint: "Two sounds run together. Each letter is still heard, so a symbol here is a shorthand rather than a new sound.",
    tokens: ["BL", "CL", "FL", "GL", "PL", "SL"],
  },
  {
    id: "blends_r",
    label: "Blends with R",
    hint: "",
    tokens: ["BR", "CR", "DR", "FR", "GR", "PR", "TR"],
  },
  {
    id: "blends_s",
    label: "Blends with S",
    hint: "",
    tokens: ["SQU", "SC", "SK", "SM", "SN", "SP", "ST", "SW"],
  },
  {
    id: "blends_three",
    label: "Three letter blends",
    hint: "",
    tokens: ["SCR", "SPL", "SPR", "STR", "SHR", "THR"],
  },
  {
    id: "blends_end",
    label: "Blends at the end of a word",
    hint: "These only ever close a word, so a symbol for one doubles as a full stop to the eye.",
    tokens: ["ND", "NT", "NK", "MP", "LD", "LT", "LK", "FT", "PT", "XT"],
  },
  {
    id: "vowel_teams",
    label: "Vowel teams",
    hint: "Two vowels, one sound. Worth a symbol each: they are everywhere, and they carry most of how a language sounds.",
    tokens: ["IGH", "AI", "AY", "EA", "EE", "EI", "EY", "IE", "OA", "OE", "OO", "OU", "OW", "OI", "OY", "UE", "UI", "AU", "AW", "EW"],
  },
  {
    id: "r_vowels",
    label: "R with a vowel",
    hint: "",
    tokens: ["AIR", "EAR", "EER", "ORE", "OUR", "AR", "ER", "IR", "OR", "UR"],
  },
  {
    id: "endings",
    label: "Common endings",
    hint: "Only matched at the end of a word, so \"linger\" does not end up with ING sitting in the middle of it.",
    // ER is left out here on purpose: it is already under R with a vowel,
    // where it matches anywhere in a word, which is what "person" needs.
    // One entry, one symbol, or the key has two shapes for one sound.
    tokens: ["TION", "SION", "MENT", "ABLE", "IBLE", "NESS", "LESS", "ING", "ION", "OUS", "FUL", "ED", "ES", "LY", "LE"],
  },
  {
    id: "words",
    label: "Whole words",
    hint: "One symbol for a whole word. This is what makes a script look old: the words that turn up in every sentence stop being spelled out and become a mark of their own, the way & stands for and. Single letter words are left out, since A and I already have symbols as letters.",
    tokens: [
      // "in" and "or" are left out on purpose: both already have a symbol
      // as a sound, and that symbol is used when they stand alone too.
      // Two entries for one piece of writing would be a key that
      // contradicts itself.
      "AND", "THE", "OF", "TO", "IS", "IT", "BUT", "FOR", "WITH",
      "THAT", "THIS", "NOT", "ALL", "ONE", "SO", "AS", "AT", "ON", "BY", "FROM",
      "NO", "YES", "IF", "THEN", "WHEN", "WHERE", "WHO", "WHAT", "WHY", "HOW",
      "BE", "HAVE", "DO", "GO", "SAY", "MY", "YOUR", "HIS", "HER", "THEY", "WE",
      "HE", "SHE", "YOU", "ME", "US", "THEM", "HERE", "THERE", "NOW", "UP", "DOWN", "OUT",
    ],
  },
  {
    id: "punctuation",
    label: "Punctuation",
    hint: "Marks rather than sounds. Worth a symbol or two: a script that borrows our full stop and our question mark reads as English in a costume. Anything you leave off is written as itself.",
    tokens: [".", ",", "!", "?", ";", ":", "'", "\"", "-", "(", ")", "..."],
  },
  {
    id: "beginnings",
    label: "Common beginnings",
    hint: "Only matched at the start of a word, for the same reason.",
    tokens: ["PRE", "DIS", "MIS", "NON", "SUB", "UN", "RE", "EX", "IN", "IM"],
  },
];

/**
 * The shortest thing a beginning or an ending can hang off.
 *
 * Below this they are not affixes at all: "ing" would be the prefix IN
 * and a stray G, and "led" the letter L and a past tense.
 */
const MIN_STEM = 2;

/** Groups whose symbols only count at the start of a word. */
const ONLY_AT_START = new Set(["beginnings"]);
/** Groups whose symbols only count at the end of one. */
const ONLY_AT_END = new Set(["endings", "blends_end"]);
/** The group that stands for a whole word rather than a sound inside one. */
const WHOLE_WORD = "words";
/** The group that is marks rather than letters. */
const MARKS = "punctuation";

export interface AgTokenFact {
  token: string;
  group: string;
  atStart: boolean;
  atEnd: boolean;
}

/** Every token, with where in a word it is allowed to match. */
export const AG_TOKENS: AgTokenFact[] = AG_TOKEN_GROUPS.flatMap((g) =>
  g.tokens.map((token) => ({
    token,
    group: g.id,
    atStart: !ONLY_AT_END.has(g.id),
    atEnd: !ONLY_AT_START.has(g.id),
  })),
);

/** Marks, which are matched where a letter is not. */
const PUNCTUATION: AgTokenFact[] = AG_TOKENS.filter((t) => t.group === MARKS);

export const AG_TOKEN_COUNT = AG_TOKENS.length;

/**
 * What a brand new language has turned on: the twenty six, and nothing
 * else.
 *
 * A language does not have every pair in this list, and should not be
 * asked to. Turning them all on by default means a hundred and seven
 * cells of nothing to scroll past, and a half-drawn one would get used
 * in a word before anybody meant it to. So they start off and each is
 * turned on when somebody decides this language has it.
 */
export const DEFAULT_ON: string[] = AG_TOKEN_GROUPS.find((g) => g.id === "letters")!.tokens.slice();

/** The tokens a language has turned on, read off its sheet. */
export function tokensOn(raw: unknown): Set<string> {
  if (raw === null || raw === undefined || raw === "") return new Set(DEFAULT_ON);
  let list: unknown = raw;
  if (typeof raw === "string") {
    try { list = JSON.parse(raw); } catch { return new Set(DEFAULT_ON); }
  }
  if (!Array.isArray(list)) return new Set(DEFAULT_ON);
  const known = new Set(AG_TOKENS.map((t) => t.token));
  const on = new Set<string>();
  for (const t of list) {
    const up = String(t ?? "").toUpperCase();
    if (known.has(up)) on.add(up);
  }
  // An empty list is somebody turning everything off, which is allowed:
  // it writes in plain letters. It is not the same as never having said.
  return on;
}

/** Is this one of the pieces a language can have a symbol for? */
export const isAgToken = (s: string): boolean => AG_TOKENS.some((t) => t.token === s.toUpperCase());

/**
 * One piece of a sentence that has been cut up.
 *
 * `token` is the key's entry, in capitals, when this is something a symbol
 * can stand for. Anything else — a space, a comma, a digit, a letter the
 * language has no symbol for — comes through as `plain` and is written as
 * it was.
 */
export interface AgPiece {
  /** The key's entry, in capitals. Empty for anything not in the key. */
  token: string;
  /** Exactly the characters this came from, so it can be put back. */
  text: string;
  /** Was the English written in capitals here? */
  caps: boolean;
}

const LETTER = /[A-Za-z]/;

/**
 * Cut a run of English into the pieces a key has symbols for.
 *
 * Longest first, so "TCH" beats "CH" beats "C", and a key that has a
 * symbol for "STR" uses it rather than spelling S T R. That is the whole
 * reason the list is ordered by length here rather than by hand: adding a
 * four letter entry later must not need this rewritten.
 *
 * `has` is which symbols this particular language actually has. A key
 * halfway through being drawn still writes: what it has no symbol for
 * falls back to single letters, and what it has no letter for comes
 * through as plain text.
 */
export function cutUp(text: string, has: (token: string) => boolean = () => true): AgPiece[] {
  const out: AgPiece[] = [];
  const src = String(text ?? "");
  // Longest first, and alphabetically within a length so the result is the
  // same every time rather than depending on how the groups are ordered.
  const byLength = AG_TOKENS.slice().sort((a, b) => b.token.length - a.token.length || a.token.localeCompare(b.token));

  // Marks, longest first, so "..." beats ".".
  const marks = PUNCTUATION.slice().sort((a, b) => b.token.length - a.token.length);

  let i = 0;
  while (i < src.length) {
    if (!LETTER.test(src[i])) {
      // A mark can have a symbol of its own. A script that borrows our
      // full stop reads as English in a costume.
      const mark = marks.find((m) => src.startsWith(m.token, i) && has(m.token));
      if (mark) {
        out.push({ token: mark.token, text: src.slice(i, i + mark.token.length), caps: false });
        i += mark.token.length;
        continue;
      }
      out.push({ token: "", text: src[i], caps: false });
      i++;
      continue;
    }
    // Where this word starts and ends, so start-only and end-only symbols
    // know whether they are allowed here.
    let wordFrom = i;
    while (wordFrom > 0 && LETTER.test(src[wordFrom - 1])) wordFrom--;
    let wordTo = i;
    while (wordTo < src.length && LETTER.test(src[wordTo])) wordTo++;

    // A whole word first, before it is cut into sounds. "and" having a
    // symbol of its own is the point of that group, and it must beat the
    // A, the N and the D that would otherwise swallow it.
    if (i === wordFrom) {
      const word = src.slice(wordFrom, wordTo).toUpperCase();
      const whole = byLength.find((t) => t.group === WHOLE_WORD && t.token === word && has(t.token));
      if (whole) {
        const raw = src.slice(wordFrom, wordTo);
        out.push({ token: whole.token, text: raw, caps: raw[0] === raw[0].toUpperCase() });
        i = wordTo;
        continue;
      }
    }

    let took: AgTokenFact | null = null;
    for (const t of byLength) {
      // Words and marks are handled above; they must not be reached for
      // in the middle of a word, or "sand" ends with the word "and".
      if (t.group === WHOLE_WORD || t.group === MARKS) continue;
      const end = i + t.token.length;
      if (end > wordTo) continue;
      if (!t.atStart && i === wordFrom && end !== wordTo) continue;
      if (t.group === "beginnings" && i !== wordFrom) continue;
      if (ONLY_AT_END.has(t.group) && end !== wordTo) continue;
      if (src.slice(i, end).toUpperCase() !== t.token) continue;
      if (!has(t.token)) continue;
      // A beginning or an ending needs a word to be attached to. Without
      // this, "ing" comes out as the prefix IN and a stray G, and "led"
      // as L and the past tense ED, neither of which is how they are
      // said. Two letters is the smallest thing that reads as a stem.
      if (ONLY_AT_START.has(t.group) && wordTo - end < MIN_STEM) continue;
      if (ONLY_AT_END.has(t.group) && i - wordFrom < MIN_STEM) continue;
      took = t;
      break;
    }
    if (!took) {
      out.push({ token: "", text: src[i], caps: src[i] === src[i].toUpperCase() });
      i++;
      continue;
    }
    const raw = src.slice(i, i + took.token.length);
    out.push({ token: took.token, text: raw, caps: raw[0] === raw[0].toUpperCase() });
    i += took.token.length;
  }
  return out;
}

/** Put the English back together from the pieces. */
export const joinUp = (pieces: AgPiece[]): string => pieces.map((p) => p.text).join("");
