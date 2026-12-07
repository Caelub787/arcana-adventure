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
import { Eye, EyeOff, Plus, Minus } from "lucide-react";
import { AG_TOKEN_GROUPS, DEFAULT_ON } from "@shared/agnostic/language";
import { readMap, newGlyphId, glyphFor, type AgShapes, type AgGlyphKey, type AgTrace } from "@shared/agnostic/glyphs";
import { GlyphPad, Glyph } from "./GlyphPad";

export interface LanguageKeyProps {
  /** Symbol id to strokes. Everyone can see these. */
  shapes: AgShapes;
  /** Symbol id to the letter it stands for. Withheld from those who do not know the language. */
  glyphKey: AgGlyphKey;
  /** Which pieces this language has at all. The letters, plus whatever was turned on. */
  on: Set<string>;
  /** A picture to trace per piece, with where it sits, and how strongly it shows. */
  traces: Record<string, AgTrace>;
  traceOpacity: number;
  onTraces: (next: Record<string, AgTrace>) => void;
  onTraceOpacity: (opacity: number) => void;
  /** Both at once: they are two halves of one edit and must not drift apart. */
  onChange: (next: { shapes: AgShapes; glyphKey: AgGlyphKey }) => void;
  onToggle: (next: string[]) => void;
  readOnly?: boolean;
}

export function LanguageKey({
  shapes, glyphKey, on, traces, traceOpacity,
  onChange, onToggle, onTraces, onTraceOpacity, readOnly = false,
}: LanguageKeyProps) {
  const [token, setToken] = useState<string>("A");
  const [showEmpty, setShowEmpty] = useState(true);
  /** Show the pairs this language has not got, so they can be turned on. */
  const [showOff, setShowOff] = useState(false);

  const flip = (t: string) => {
    const next = new Set(on);
    if (next.has(t)) next.delete(t); else next.add(t);
    onToggle(Array.from(next));
  };
  const flipGroup = (tokens: string[], want: boolean) => {
    const next = new Set(on);
    for (const t of tokens) { if (want) next.add(t); else next.delete(t); }
    onToggle(Array.from(next));
  };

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

  const total = AG_TOKEN_GROUPS.reduce((n, g) => n + g.tokens.filter((t) => on.has(t)).length, 0);

  return (
    <div
      className="flex flex-col gap-3"
      contentEditable={false}
      // The whole block, not only the rows with sliders in them. This
      // sits inside a part of the page that can be dragged, so a drag
      // starting anywhere in here used to pick the page up and smear a
      // ghost of it across the screen. Catching it at the top means a
      // control added here next year is covered without anybody having
      // to know about this.
      draggable={false}
      onDragStart={(e) => { e.preventDefault(); e.stopPropagation(); }}
      data-testid="ag-language-key"
    >
      <div className="flex flex-wrap items-center gap-3">
        <GlyphPad
          token={token}
          value={strokesFor(token)}
          onChange={() => { /* kept until the pen lifts: a half-drawn stroke is not an edit */ }}
          onDone={(encoded) => save(token, encoded)}
          trace={traces[token] ?? null}
          traceOpacity={traceOpacity}
          onTrace={(t) => {
            const next = { ...traces };
            if (t) next[token] = t; else delete next[token];
            onTraces(next);
          }}
          onTraceOpacity={onTraceOpacity}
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
            Only the twenty six are on to start with. No language has every pair
            in the list, so turn on the ones yours has and leave the rest: a pair
            that is off is simply written as single letters. TH, SH, CH and ING
            are the four worth having first.
          </p>
          <button
            type="button"
            onClick={() => setShowOff((v) => !v)}
            className="mr-1 inline-flex items-center gap-1 rounded border border-stone-700 bg-stone-800 px-1.5 py-0.5 text-[10px] text-stone-300 hover:border-amber-600"
            data-testid="ag-language-show-off"
          >
            {showOff ? <Minus className="h-3 w-3" /> : <Plus className="h-3 w-3" />}
            {showOff ? "Hide the ones it hasn't got" : "Add pairs and compounds"}
          </button>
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
          const here = showOff ? g.tokens : g.tokens.filter((t) => on.has(t));
          const shown = showEmpty ? here : here.filter((t) => drawn.has(t));
          if (!shown.length) return null;
          const allOn = g.tokens.every((t) => on.has(t));
          return (
            <div key={g.id} data-testid={`ag-language-group-${g.id}`}>
              <div className="flex items-baseline gap-2">
                <span className="text-[10px] uppercase tracking-wide text-stone-400">{g.label}</span>
                <span className="text-[10px] text-stone-600">
                  {g.tokens.filter((t) => drawn.has(t) && on.has(t)).length} of {g.tokens.filter((t) => on.has(t)).length}
                </span>
                {showOff && !readOnly && g.id !== "letters" && (
                  <button
                    type="button"
                    onClick={() => flipGroup(g.tokens, !allOn)}
                    className="text-[10px] text-stone-500 underline decoration-dotted hover:text-amber-400"
                    data-testid={`ag-language-group-all-${g.id}`}
                  >
                    {allOn ? "none of these" : "all of these"}
                  </button>
                )}
              </div>
              {g.hint && <p className="mb-1 text-[10px] text-stone-500">{g.hint}</p>}
              <div className="flex flex-wrap gap-1">
                {shown.map((t) => {
                  const has = drawn.has(t);
                  const using = on.has(t);
                  const picked = t === token;
                  // A pair the language has not got cannot be drawn: it
                  // would be a symbol that never gets used, which looks
                  // like the drawing not having worked.
                  const press = () => (using ? setToken(t) : !readOnly && flip(t));
                  return (
                    <button
                      key={t}
                      type="button"
                      onClick={press}
                      onContextMenu={(e) => { if (!readOnly && t.length > 1) { e.preventDefault(); flip(t); } }}
                      title={
                        !using ? `${t}: this language hasn't got it. Click to add it.`
                          : has ? `${t}: drawn${t.length > 1 ? ". Right click to take it out of this language." : ""}`
                            : `${t}: not drawn yet`
                      }
                      data-testid={`ag-language-token-${t}`}
                      data-on={using ? "yes" : "no"}
                      className={`flex h-12 w-12 shrink-0 flex-col items-center justify-center rounded border text-[10px] ${
                        !using ? "border-dashed border-stone-800 bg-stone-950/40 text-stone-600"
                          : picked ? "border-amber-500 bg-amber-500/10"
                            : has ? "border-stone-600 bg-stone-900" : "border-stone-800 bg-stone-950 text-stone-500"
                      }`}
                    >
                      {!using
                        ? <Plus className="h-3 w-3 opacity-50" />
                        : has
                          ? <Glyph strokes={strokesFor(t)} size={22} color="#fbbf24" title={t} />
                          : <span className="text-stone-600">·</span>}
                      <span className={picked && using ? "text-amber-300" : ""}>{t}</span>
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
