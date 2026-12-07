/**
 * Turning a line of English into a run of symbols, and back again.
 *
 * What gets stored is the symbols, never the English. That is the whole
 * security of this: a player who opens the developer tools finds a list
 * of symbol names and no letters, and the names are noise. Reading it
 * back needs the key, which the server only sends to people whose
 * characters know the language.
 *
 * The one leak, said plainly because it cannot be designed away: a
 * letter the language has no symbol for is written as it is. Draw the
 * alphabet before hiding anything that matters.
 */
import { cutUp, type AgPiece } from "@shared/agnostic/language";
import { glyphFor, tokensWithGlyphs, type AgGlyphKey } from "@shared/agnostic/glyphs";

/** One piece of a written passage: a symbol, or something written plainly. */
export type AgWritten = { g: string } | { t: string };

export const isGlyph = (w: AgWritten): w is { g: string } => typeof (w as any).g === "string";

/**
 * Write English in a language.
 *
 * Capitals are not kept. A made-up script has no reason to have two of
 * every letter, and keeping them would mean the shape of a sentence
 * gives away where its names and its sentence starts are.
 */
export function writeIn(text: string, key: AgGlyphKey, on?: Set<string>): AgWritten[] {
  const drawn = tokensWithGlyphs(key);
  // Turned on AND drawn. Turned off means the language does not have
  // that pair at all, so the word goes down as single letters; drawn but
  // off is a symbol kept for later rather than one in use.
  const has = (t: string) => {
    const up = t.toUpperCase();
    return drawn.has(up) && (!on || on.has(up));
  };
  const pieces: AgPiece[] = cutUp(text, has);
  const out: AgWritten[] = [];
  for (const p of pieces) {
    const id = p.token && has(p.token) ? glyphFor(key, p.token) : null;
    if (id) { out.push({ g: id }); continue; }
    // Not a letter at all (a space, a comma), or a letter with no symbol
    // yet. Either way it goes down as it was written.
    const last = out[out.length - 1];
    if (last && !isGlyph(last)) last.t += p.text;
    else out.push({ t: p.text });
  }
  return out;
}

/**
 * Read a passage back, for somebody who has the key.
 *
 * Not the original string: capitals are gone, so this is the sentence in
 * lower case with whatever was written plainly left as it was. It is
 * what the words were, which is what somebody translating wants.
 */
export function readBack(written: AgWritten[], key: AgGlyphKey): string {
  return written
    .map((w) => (isGlyph(w) ? (key[w.g] ?? "?").toLowerCase() : w.t))
    .join("");
}

/** What one symbol stands for, for reading a passage a letter at a time. */
export const standsFor = (key: AgGlyphKey, id: string): string => (key[id] ?? "").toUpperCase();

/** How much of a passage is symbols rather than plain letters. */
export function howHidden(written: AgWritten[]): { symbols: number; plain: number } {
  let symbols = 0, plain = 0;
  for (const w of written) {
    if (isGlyph(w)) symbols++;
    else plain += w.t.replace(/[^A-Za-z]/g, "").length;
  }
  return { symbols, plain };
}
