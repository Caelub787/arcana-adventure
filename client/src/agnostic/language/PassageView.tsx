/**
 * A passage written in a fantasy language, on the page.
 *
 * It holds symbol names and nothing else, so there is no English here
 * to find. Whether it can be read depends on whether the server sent
 * this viewer the key, which depends on whether one of their characters
 * knows the language, and because that arrives over the same live
 * channel as everything else, a player handed the language mid-session
 * can read the page they already have open, with nothing to reload.
 */
import React, { useMemo, useState } from "react";
import { Languages, Eye, EyeOff } from "lucide-react";
import { readMap } from "@shared/agnostic/glyphs";
import { WRITING_DIRECTIONS, type AgWritingDirection } from "@shared/agnostic/language";
import { Glyph } from "./GlyphPad";
import { readBack, standsFor, isGlyph, type AgWritten } from "./passage";

/** The stored word for a direction, as the sheet's select holds it. */
export function directionOf(value: unknown): AgWritingDirection {
  const s = String(value ?? "").toLowerCase();
  if (s.startsWith("right")) return "rtl";
  if (s.startsWith("top")) return "ttb";
  return "ltr";
}

export const directionLabel = (d: AgWritingDirection): string =>
  WRITING_DIRECTIONS.find((x) => x.id === d)?.label ?? "Left to right";

export interface PassageViewProps {
  written: AgWritten[];
  /** Symbol name to strokes. Public: these are drawn on the page anyway. */
  shapes: Record<string, string>;
  /** Symbol name to letter, or null when this viewer has not been sent it. */
  glyphKey: Record<string, string> | null;
  direction: AgWritingDirection;
  languageName: string;
  size?: number;
}

export function PassageView({ written, shapes, glyphKey, direction, languageName, size = 22 }: PassageViewProps) {
  const [english, setEnglish] = useState(false);
  const knowsIt = !!glyphKey;

  const flow =
    direction === "ttb" ? "flex-col items-center" :
    direction === "rtl" ? "flex-row-reverse flex-wrap justify-end" :
    "flex-row flex-wrap";

  const plain = useMemo(() => (glyphKey ? readBack(written, glyphKey) : ""), [written, glyphKey]);

  return (
    <span className="inline-block align-top" data-testid="ag-passage" data-direction={direction}>
      <span className="inline-flex items-start gap-1.5">
        {english && knowsIt ? (
          <span className="italic text-stone-200" data-testid="ag-passage-english">{plain}</span>
        ) : (
          <span className={`inline-flex gap-[1px] ${flow}`} data-testid="ag-passage-glyphs">
            {written.map((w, i) =>
              isGlyph(w) ? (
                <Glyph
                  key={i}
                  strokes={shapes[w.g] ?? ""}
                  size={size}
                  color="#e7e5e4"
                  // One symbol at a time, for somebody reading with the key
                  // in front of them rather than pressing translate.
                  title={knowsIt ? standsFor(glyphKey!, w.g) : undefined}
                />
              ) : (
                <span key={i} className="whitespace-pre text-stone-400" style={{ fontSize: size * 0.8 }}>{w.t}</span>
              ),
            )}
          </span>
        )}

        {knowsIt ? (
          <button
            type="button"
            onClick={() => setEnglish((v) => !v)}
            title={english ? `Back to ${languageName}` : `Read it in English (you know ${languageName})`}
            className="mt-0.5 shrink-0 rounded border border-stone-700 bg-stone-800 px-1 py-0.5 text-[10px] text-stone-300 hover:border-amber-600"
            data-testid="ag-passage-translate"
          >
            {english ? <EyeOff className="h-3 w-3" /> : <Languages className="h-3 w-3" />}
          </button>
        ) : (
          <span
            className="mt-0.5 shrink-0 text-[10px] text-stone-600"
            title={`Written in ${languageName}. Your character cannot read it.`}
            data-testid="ag-passage-locked"
          >
            <Eye className="h-3 w-3 opacity-40" />
          </span>
        )}
      </span>
    </span>
  );
}
