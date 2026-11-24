// The Table's two live blocks, for the Table sheet's page.
//
// The Table is an ordinary sheet — the GM writes on it like any other, moves
// these about, puts headings round them and types whatever else the group
// needs in between. Only the two things that have to be live are components:
// Fate, the GM's count of how close the party is to it landing on them, and
// Tokens, the favours each player is holding.
//
// Both ride on campaign settings, which the server sends to every client the
// moment they change, so a slot filling or a token being spent reaches the
// table without anyone reloading.
import React, { useMemo, useState } from "react";
import { Coins, Flame, Plus, X } from "lucide-react";
import { TABLE_FATE_SLOTS, TABLE_TOKEN_SLOTS, assignedNoteOf, fateSlotsOf } from "@shared/agnostic/types";
import type { AgNote, AgCampaignSettings } from "@shared/agnostic/types";
import type { AgMember } from "@shared/agnostic/protocol";
import { AgSelector } from "./float";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { useAg, useAgMaybe, fieldsOf } from "./hooks";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";

const GILT = "#d4a24c";
const EMBER = "#e11d48";

/**
 * The rail button that opens the Table.
 *
 * The Table is an ordinary sheet, so this just opens it. Nothing shows until
 * the campaign has one, which the kit makes and the upgrade puts back.
 */
export function AgTableButton() {
  const ag = useAgMaybe();
  const sheet = useMemo(
    () => (ag ? (Array.from(ag.state.notes.values()) as AgNote[]).find((n) => !n.isTemplate && n.type === "table") : undefined),
    [ag?.state.notes],
  );
  if (!ag || !sheet) return null;
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <Button variant="ghost" size="icon"
            // Let go of it as well as pressing it: on a touch screen the tap
            // leaves it focused, and a focused button keeps its tooltip up.
            onClick={(e) => { e.currentTarget.blur(); ag.openNote(sheet.id); }}
            className="chrome-frame chrome-btn h-10 w-10 rounded-lg bg-stone-900/70 hover:bg-stone-800/90 border backdrop-blur-sm shadow-lg pointer-events-auto border-stone-600/60 hover:border-amber-500/60 text-white/80 hover:text-white"
            data-testid="button-ag-table">
            <Coins className="h-5 w-5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="right" className="bg-stone-800 border-stone-700 text-stone-200"><p>{sheet.name}</p></TooltipContent>
      </Tooltip>
    </TooltipProvider>
  );
}

/**
 * A row per player, holding the sheet that player is playing.
 *
 * Playing a sheet is one at a time, so there is exactly one answer each.
 * Someone playing nothing still gets a row under their own name — their
 * tokens are theirs, not their character's, so they have them either way.
 * The GM is not a row: the tokens are for the people they are handed to.
 */
export function tableRows(notes: AgNote[], members: AgMember[], settings?: AgCampaignSettings | null): { member: AgMember; note: AgNote | null }[] {
  const by = new Map(notes.filter((n) => !n.isTemplate).map((n) => [n.id, n]));
  return members
    .filter((m) => m.role !== "gm")
    .map((m) => ({ member: m, note: by.get(assignedNoteOf(settings, m.userId) ?? "") ?? null }))
    .sort((a, b) => (a.note?.name ?? a.member.name).localeCompare(b.note?.name ?? b.member.name));
}

/** What a token does, as its sheet says. Shown when you hover it. */
function whatItDoes(state: any, tokenId: string): string {
  const f = fieldsOf(state, tokenId).find((x: any) => x.key === "what");
  const v = f?.eff ?? f?.value;
  return typeof v === "string" && v.trim() ? v.trim() : "Nothing written on this token yet.";
}

const say = (toast: any) => (e: any) =>
  toast({ title: "That didn't work", description: e?.message, variant: "destructive" });

// --------------------------------------------------------------------- fate

/**
 * Three slots burning down like a fuse. The GM fills one as things go wrong;
 * when the third catches, it lands on the party.
 */
export function FateBlock() {
  const { state, viewer, request } = useAg();
  const { toast } = useToast();
  const slots = fateSlotsOf(state.settings);
  const count = slots.filter(Boolean).length;
  const set = (slot: number, lit: boolean) => request({ op: "table.fate", slot, lit }).catch(say(toast));
  const full = count >= TABLE_FATE_SLOTS;

  return (
    <div className="my-2 rounded-xl border p-3"
      style={{
        borderColor: full ? "rgba(225,29,72,0.55)" : "rgba(201,162,39,0.32)",
        background: full
          ? "radial-gradient(120% 140% at 50% 0%, rgba(136,19,55,0.45) 0%, rgba(12,10,9,0.9) 70%)"
          : "radial-gradient(120% 140% at 50% 0%, rgba(41,37,36,0.9) 0%, rgba(12,10,9,0.9) 70%)",
      }}
      data-testid="ag-fate">
      <div className="flex justify-end mb-1.5">
        <span className="text-[11px] tabular-nums tracking-wide" style={{ color: full ? "#fda4af" : "#78716c" }} data-testid="ag-fate-count">
          {count} of {TABLE_FATE_SLOTS}
        </span>
      </div>
      <div className="flex items-center gap-2">
        {Array.from({ length: TABLE_FATE_SLOTS }, (_, i) => {
          const lit = slots[i];
          return (
            <button key={i} type="button" disabled={!viewer.isGM}
              onClick={() => set(i, !lit)}
              aria-label={`Fate ${i + 1} of ${TABLE_FATE_SLOTS}${lit ? ", lit" : ", unlit"}`}
              aria-pressed={lit}
              data-testid={`ag-fate-${i}`}
              className={`relative flex-1 h-14 rounded-lg border grid place-items-center transition-all duration-200 ${
                viewer.isGM ? "cursor-pointer hover:-translate-y-0.5" : "cursor-default"
              }`}
              style={{
                borderColor: lit ? "rgba(225,29,72,0.8)" : "rgba(120,113,108,0.45)",
                background: lit
                  ? "linear-gradient(180deg, rgba(190,18,60,0.45) 0%, rgba(76,5,25,0.6) 100%)"
                  : "rgba(28,25,23,0.75)",
                boxShadow: lit ? `0 0 0 1px rgba(0,0,0,0.5), 0 0 18px -4px ${EMBER}` : "inset 0 1px 0 rgba(255,255,255,0.03)",
              }}>
              <Flame className="h-6 w-6 transition-transform duration-200"
                style={{ color: lit ? "#fb7185" : "rgba(120,113,108,0.55)", filter: lit ? `drop-shadow(0 0 6px ${EMBER})` : undefined }} />
            </button>
          );
        })}
      </div>
      <p className="text-[11px] mt-2 leading-snug" style={{ color: full ? "#fda4af" : "#78716c" }}>
        {full
          ? "All three. Whatever was coming is here."
          : viewer.isGM
            ? "Press any of them to light it, press it again to put it out."
            : "How much has gone wrong. When the third lights, it lands on all of you."}
      </p>
    </div>
  );
}

// ------------------------------------------------------------------- tokens

/** The favours each player is holding: three slots apiece. */
export function TokensBlock() {
  const { state, viewer, request, openNote } = useAg();
  const { toast } = useToast();
  const [giving, setGiving] = useState<string | null>(null);
  const [using, setUsing] = useState<{ userId: string; tokenId: string } | null>(null);
  const fail = say(toast);

  const held = state.settings?.table?.tokens ?? {};
  const notes = useMemo(() => Array.from(state.notes.values()) as AgNote[], [state.notes]);
  const rows = useMemo(() => tableRows(notes, state.members, state.settings), [notes, state.members, state.settings]);
  const tokenSheets = useMemo(
    () => notes.filter((n) => !n.isTemplate && n.type === "table_token").sort((a, b) => a.name.localeCompare(b.name)),
    [notes],
  );

  return (
    <div className="my-2" data-testid="ag-tokens">
      <div className="flex justify-end mb-1.5">
        <span className="text-[11px] text-stone-500">
          {viewer.isGM ? "press an empty slot to hand one out" : "press one to spend it"}
        </span>
      </div>

      {!rows.length && (
        <div className="rounded-lg border border-stone-800 bg-stone-950/50 px-3 py-2 text-[11px] text-stone-500">
          Nobody has joined the campaign yet.
        </div>
      )}

      <div className="space-y-1.5">
        {rows.map(({ member, note: n }) => {
          const mine = viewer.isGM || member.userId === viewer.userId;
          const theirs = held[member.userId] ?? [];
          return (
            <div key={member.userId}
              className="flex items-center gap-3 rounded-lg border border-stone-800 px-2.5 py-2 transition-colors hover:border-stone-700"
              style={{ background: "linear-gradient(90deg, rgba(28,25,23,0.9) 0%, rgba(12,10,9,0.6) 60%)" }}
              data-testid={`ag-table-row-${n?.name ?? member.name}`}>
              {/* Who it is: their face if they are playing someone. */}
              <button type="button" disabled={!n} onClick={() => n && openNote(n.id)}
                className={`h-10 w-10 shrink-0 rounded-full overflow-hidden border grid place-items-center ${n ? "cursor-pointer" : "cursor-default"}`}
                style={{ borderColor: "rgba(201,162,39,0.45)", background: "#1c1917" }}
                aria-label={n ? `Open ${n.name}` : member.name}>
                {n?.portrait
                  ? <img src={n.portrait} alt="" className="h-full w-full object-cover" />
                  : <span className="text-[13px] font-bold" style={{ color: GILT }}>{(n?.name ?? member.name).charAt(0).toUpperCase()}</span>}
              </button>

              <button type="button" disabled={!n} onClick={() => n && openNote(n.id)}
                className="flex-1 min-w-0 text-left">
                <span className="block truncate text-[13px] font-semibold" style={{ color: n ? GILT : "#a8a29e" }}>
                  {n?.name ?? member.name}
                </span>
                <span className="block truncate text-[10px] text-stone-500">
                  {n ? member.name : "not playing anything"}
                </span>
              </button>

              <div className="flex items-center gap-1.5 shrink-0">
                {Array.from({ length: TABLE_TOKEN_SLOTS }, (_, i) => {
                  const tokenId = theirs[i];
                  if (!tokenId) {
                    return (
                      <button key={i} type="button" disabled={!viewer.isGM}
                        onClick={() => setGiving(member.userId)}
                        aria-label={viewer.isGM ? `Give ${n?.name ?? member.name} a token` : "Empty slot"}
                        data-testid={`ag-table-slot-${n?.name ?? member.name}-${i}`}
                        className={`h-9 w-9 rounded-full border border-dashed grid place-items-center transition-colors ${
                          viewer.isGM
                            ? "border-stone-700 text-stone-700 hover:border-amber-600/70 hover:text-amber-400 cursor-pointer"
                            : "border-stone-800 text-stone-800 cursor-default"
                        }`}>
                        {viewer.isGM ? <Plus className="h-3.5 w-3.5" /> : <Coins className="h-3.5 w-3.5" />}
                      </button>
                    );
                  }
                  const token = state.notes.get(tokenId);
                  return (
                    <TooltipProvider key={i} delayDuration={120}>
                      <Tooltip>
                        <TooltipTrigger asChild>
                          <button type="button" disabled={!mine}
                            onClick={() => setUsing({ userId: member.userId, tokenId })}
                            data-testid={`ag-table-token-${n?.name ?? member.name}-${i}`}
                            className={`h-9 w-9 rounded-full border grid place-items-center overflow-hidden transition-transform ${
                              mine ? "cursor-pointer hover:scale-110" : "cursor-default"
                            }`}
                            style={{
                              borderColor: "rgba(201,162,39,0.8)",
                              background: "radial-gradient(circle at 35% 30%, #e2c163 0%, #a07c1c 55%, #6b5214 100%)",
                              boxShadow: "0 0 0 1px rgba(0,0,0,0.6), 0 0 12px -3px var(--ca-gilt)",
                            }}>
                            {token?.portrait
                              ? <img src={token.portrait} alt="" className="h-full w-full object-cover" />
                              : <Coins className="h-4 w-4 text-stone-900" />}
                          </button>
                        </TooltipTrigger>
                        <TooltipContent side="top" className="bg-stone-800 border-stone-700 text-stone-200 max-w-[260px]">
                          <p className="font-semibold text-amber-300">{token?.name ?? "A token"}</p>
                          <p className="text-xs text-stone-300 mt-0.5">{whatItDoes(state, tokenId)}</p>
                          {mine && <p className="text-[10px] text-stone-500 mt-1">Press it to spend it.</p>}
                        </TooltipContent>
                      </Tooltip>
                    </TooltipProvider>
                  );
                })}
              </div>
            </div>
          );
        })}
      </div>

      {giving && (
        <AgSelector title="Give a token" testId="ag-table-give"
          emptyText="No tokens yet — make one below."
          items={tokenSheets.map((t) => ({ id: t.id, name: t.name, sub: whatItDoes(state, t.id) }))}
          onPick={(id) => { const to = giving; setGiving(null); if (to) void request({ op: "table.give", userId: to, tokenId: id }).catch(fail); }}
          onClose={() => setGiving(null)}
          actions={viewer.isGM ? (
            <button type="button" data-testid="ag-table-new-token"
              onClick={() => {
                const tmpl = notes.find((n) => n.isTemplate && n.type === "table_token");
                if (!tmpl) return;
                setGiving(null);
                void request<{ noteId: string }>({ op: "note.create", type: "table_token", name: "New Token", templateId: tmpl.id })
                  .then((r) => openNote(r.noteId)).catch(fail);
              }}
              className="h-8 px-3 rounded border border-stone-700 bg-stone-800 text-xs text-stone-200 hover:border-amber-600/70">
              Make a new one…
            </button>
          ) : undefined} />
      )}

      {using && (() => {
        const token = state.notes.get(using.tokenId);
        return (
          <UseToken name={token?.name ?? "this token"} what={whatItDoes(state, using.tokenId)}
            onClose={() => setUsing(null)}
            onUse={() => { const u = using; setUsing(null); void request({ op: "table.use", userId: u.userId, tokenId: u.tokenId }).catch(fail); }} />
        );
      })()}
    </div>
  );
}

/** The little "Use" prompt a token shows when you press it. */
function UseToken({ name, what, onUse, onClose }: { name: string; what: string; onUse: () => void; onClose: () => void }) {
  return (
    <div className="fixed inset-0 z-[12050] grid place-items-center bg-black/60 p-4" onClick={onClose} data-testid="ag-table-use">
      <div className="chrome-frame w-full max-w-sm rounded-xl border bg-stone-900 p-4 shadow-2xl" onClick={(e) => e.stopPropagation()}>
        <div className="flex items-start justify-between gap-2">
          <h3 className="text-sm font-bold" style={{ color: GILT }}>{name}</h3>
          <button type="button" onClick={onClose} className="text-stone-500 hover:text-stone-200" aria-label="Close"><X className="h-4 w-4" /></button>
        </div>
        <p className="mt-1 text-xs text-stone-300">{what}</p>
        <div className="mt-3 flex justify-end gap-2">
          <button type="button" onClick={onClose} className="h-8 px-3 rounded border border-stone-700 text-xs text-stone-300 hover:bg-stone-800">Not yet</button>
          <button type="button" onClick={onUse} data-testid="ag-table-use-confirm"
            className="h-8 px-3 rounded bg-amber-600 hover:bg-amber-500 text-xs font-semibold text-white">Use</button>
        </div>
      </div>
    </div>
  );
}
