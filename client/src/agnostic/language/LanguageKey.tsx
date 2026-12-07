/**
 * The key: every piece of English a language can have a symbol for,
 * and the one being drawn.
 *
 * Laid out by group, the way the pieces are taught: the twenty six on
 * their own, then the pairs that make one sound, then the blends, the
 * vowel teams, and the beginnings and endings. Over a hundred in all,
 * which sounds like a lot until you see them in groups and realise most
 * languages only ever need the first forty.
 *
 * Nothing has to be drawn for the language to work. Whatever has no
 * symbol yet is written in plain letters, so a key three rows in still
 * writes a sentence, and the sentence improves as the key fills up
 * without anything already written needing to be redone.
 */
import React, { useMemo, useState } from "react";
import { Check, Eye, EyeOff } from "lucide-react";
import { AG_TOKEN_GROUPS } from "@shared/agnostic/language";
import { readMap, newGlyphId, glyphFor, type AgShapes, type AgGlyphKey } from "@shared/agnostic/glyphs";
import { GlyphPad, Glyph } from "./GlyphPad";

export interface LanguageKeyProps {
  /** Symbol id to strokes. Everyone can see these. */
  shapes: AgShapes;
  /** Symbol id to the letter it stands for. Withheld from those who do not know the language. */
  glyphKey: AgGlyphKey;
  /** Both at once: they are two halves of one edit and must not drift apart. */
  onChange: (next: { shapes: AgShapes; glyphKey: AgGlyphKey }) => void;
  readOnly?: boolean;
}

export function LanguageKey({ shapes, glyphKey, onChange, readOnly = false }: LanguageKeyProps) {
  const [token, setToken] = useState<string>("A");
  const [showEmpty, setShowEmpty] = useState(true);

  const idFor = useMemo(() => (t: string) => glyphFor(glyphKey, t), [glyphKey]);
  const strokesFor = (t: string) => {
    const id = idFor(t);
    return id ? shapes[id] ?? "" : "";
  };
  const drawn = useMemo(
    () => new Set(Object.entries(glyphKey).filter(([id]) => (shapes[id] ?? "").length > 0).map(([, t]) => t.toUpperCase())),
    [glyphKey, shapes],
  );

  /**
   * Save what was drawn for a token.
   *
   * A symbol gets its id the first time it is drawn, and that id is
   * noise rather than a number: the shapes are public, so ids handed out
   * in the order they were drawn would let somebody line them up with A,
   * B, C and read the language without ever being given the key.
   */
  const save = (t: string, encoded: string) => {
    const existing = idFor(t);
    if (!encoded) {
      if (!existing) return;
      const nextShapes = { ...shapes };
      const nextKey = { ...glyphKey };
      delete nextShapes[existing];
      delete nextKey[existing];
      onChange({ shapes: nextShapes, glyphKey: nextKey });
      return;
    }
    const id = existing ?? newGlyphId();
    onChange({ shapes: { ...shapes, [id]: encoded }, glyphKey: { ...glyphKey, [id]: t } });
  };

  const total = AG_TOKEN_GROUPS.reduce((n, g) => n + g.tokens.length, 0);

  return (
    <div className="flex flex-col gap-3" contentEditable={false} data-testid="ag-language-key">
      <div className="flex flex-wrap items-center gap-3">
        <GlyphPad
          token={token}
          value={strokesFor(token)}
          onChange={() => { /* kept until the pen lifts: a half-drawn stroke is not an edit */ }}
          onDone={(encoded) => save(token, encoded)}
          readOnly={readOnly}
        />
        <div className="text-[11px] text-stone-400 max-w-[22rem] space-y-1.5">
          <p className="text-stone-300">
            <span className="font-semibold text-amber-300">{drawn.size}</span> of {total} drawn.
          </p>
          <p>
            Nothing here has to be drawn. Anything without a symbol is written in
            plain letters, so a key three rows in already writes a sentence, and
            it improves as you fill it in without anything already written needing
            to be redone.
          </p>
          <p>
            Start with the twenty six. Then do TH, SH, CH and ING: those four are
            most of what makes writing look like a language rather than a code.
          </p>
          <button
            type="button"
            onClick={() => setShowEmpty((v) => !v)}
            className="inline-flex items-center gap-1 rounded border border-stone-700 bg-stone-800 px-1.5 py-0.5 text-[10px] text-stone-300 hover:border-amber-600"
            data-testid="ag-language-key-filter"
          >
            {showEmpty ? <EyeOff className="h-3 w-3" /> : <Eye className="h-3 w-3" />}
            {showEmpty ? "Only what I've drawn" : "Show them all"}
          </button>
        </div>
      </div>

      <div className="space-y-2.5">
        {AG_TOKEN_GROUPS.map((g) => {
          const shown = showEmpty ? g.tokens : g.tokens.filter((t) => drawn.has(t));
          if (!shown.length) return null;
          return (
            <div key={g.id} data-testid={`ag-language-group-${g.id}`}>
              <div className="flex items-baseline gap-2">
                <span className="text-[10px] uppercase tracking-wide text-stone-400">{g.label}</span>
                <span className="text-[10px] text-stone-600">
                  {g.tokens.filter((t) => drawn.has(t)).length} of {g.tokens.length}
                </span>
              </div>
              {g.hint && <p className="mb-1 text-[10px] text-stone-500">{g.hint}</p>}
              <div className="flex flex-wrap gap-1">
                {shown.map((t) => {
                  const has = drawn.has(t);
                  const on = t === token;
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={() => setToken(t)}
                      title={has ? `${t}: drawn` : `${t}: not drawn yet`}
                      data-testid={`ag-language-token-${t}`}
                      className={`flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded border text-[10px] ${
                        on ? "border-amber-500 bg-amber-500/10" : has ? "border-stone-600 bg-stone-900" : "border-stone-800 bg-stone-950 text-stone-500"
                      }`}
                    >
                      {has
                        ? <Glyph strokes={strokesFor(t)} size={22} color="#fbbf24" title={t} />
                        : <span className="text-stone-600">·</span>}
                      <span className={on ? "text-amber-300" : ""}>{t}</span>
                    </button>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}
