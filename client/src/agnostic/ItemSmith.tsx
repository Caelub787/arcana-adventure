// Describe an item and have it designed.
//
// The button only appears for the account the deployment named — the server
// decides that and answers a flat no to everyone else, so there is nothing
// here to find by poking at it. Nothing about the credential ever reaches
// this file: a description goes up, a proposal comes back.
//
// It proposes and the GM accepts. Nothing is made until the Create button is
// pressed, so a suggestion that misses is a shrug rather than a sheet to go
// and delete.
import React, { useEffect, useMemo, useState } from "react";
import { Wand2, X, RotateCcw } from "lucide-react";
import type { AgNote } from "@shared/agnostic/types";
import { AgPanel } from "./float";
import { useAg } from "./hooks";
import { useToast } from "@/hooks/use-toast";

const GILT = "#d4a24c";

interface Proposal {
  template?: string;
  name?: string;
  values?: Record<string, unknown>;
  reasoning?: string;
}

/** Whether this account may use the smith. One ask, on mount. */
export function useItemSmith(): boolean {
  const [ok, setOk] = useState(false);
  useEffect(() => {
    let live = true;
    fetch("/api/ca/item-smith/status", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : { available: false }))
      .then((d) => { if (live) setOk(!!d.available); })
      .catch(() => { /* not available, which is the default */ });
    return () => { live = false; };
  }, []);
  return ok;
}

export function ItemSmithButton({ onOpen }: { onOpen: () => void }) {
  return (
    <button type="button" onClick={onOpen}
      className="h-8 w-8 grid place-items-center rounded bg-stone-800/80 text-stone-300 hover:text-amber-300"
      title="Describe an item and have it designed" data-testid="ag-item-smith-open">
      <Wand2 className="h-3.5 w-3.5" />
    </button>
  );
}

export function ItemSmithDialog({ campaignId, onClose }: { campaignId: string; onClose: () => void }) {
  const { state, openNote } = useAg();
  const { toast } = useToast();
  const [description, setDescription] = useState("");
  const [busy, setBusy] = useState(false);
  const [making, setMaking] = useState(false);
  const [proposal, setProposal] = useState<Proposal | null>(null);

  const templates = useMemo(
    () => (Array.from(state.notes.values()) as AgNote[]).filter((n) => n.isTemplate && n.type === "item"),
    [state.notes],
  );
  const chosen = proposal?.template
    ? templates.find((t) => t.name.toLowerCase() === String(proposal.template).toLowerCase())
    : undefined;

  const design = async () => {
    if (!description.trim() || busy) return;
    setBusy(true);
    setProposal(null);
    try {
      const res = await fetch("/api/ca/item-smith", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaignId, description }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "That didn't work");
      setProposal(body.proposal as Proposal);
    } catch (e: any) {
      toast({ title: "Couldn't design it", description: e?.message, variant: "destructive" });
    } finally {
      setBusy(false);
    }
  };

  /**
   * Make the sheet and open it to be checked.
   *
   * The server does the making: a new sheet's values only exist once it has
   * been made, and they reach this browser a moment later over the socket,
   * so setting them from here would be a race against our own copy.
   */
  const create = async () => {
    if (!proposal || !chosen || making) return;
    setMaking(true);
    try {
      const res = await fetch("/api/ca/item-smith/create", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaignId, template: chosen.name, name: proposal.name, values: proposal.values ?? {} }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok || !body.noteId) throw new Error(body.error || "That didn't work");
      toast({ title: `${proposal.name} made`, description: "Check it over — nobody has it yet." });
      openNote(body.noteId);
      onClose();
    } catch (e: any) {
      toast({ title: "Couldn't make it", description: e?.message, variant: "destructive" });
    } finally {
      setMaking(false);
    }
  };

  return (
    <AgPanel title={<span className="flex items-center gap-2"><Wand2 className="h-4 w-4" style={{ color: GILT }} /> Describe an item</span>}
      onClose={onClose} width={520} height={560} panelKey="ag-item-smith" testId="ag-item-smith">
      <div className="space-y-3 text-sm text-stone-200">
        <textarea
          value={description}
          onChange={(e) => setDescription(e.target.value)}
          rows={4}
          autoFocus
          placeholder={"What is it? Give it the name you want it to have.\n\ne.g. “A rune called Ember Bite that adds a little fire damage to a weapon.”"}
          className="w-full rounded border border-stone-700 bg-stone-950 px-2 py-1.5 text-[13px] leading-snug text-stone-200 placeholder:text-stone-600 outline-none focus:border-amber-600 resize-y"
          data-testid="ag-item-smith-text"
        />
        <div className="flex items-center gap-2">
          <button type="button" onClick={design} disabled={busy || !description.trim()}
            className="h-9 px-3 rounded bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-sm font-semibold text-white"
            data-testid="ag-item-smith-design">
            {busy ? "Designing…" : proposal ? "Design again" : "Design it"}
          </button>
          <span className="text-[11px] text-stone-500">
            It uses the name you give it, and pitches the numbers against the items you already have.
          </span>
        </div>

        {proposal && (
          <div className="rounded-lg border border-stone-800 bg-stone-950/60 p-3 space-y-2" data-testid="ag-item-smith-proposal">
            <div className="flex items-baseline justify-between gap-2">
              <span className="text-[15px] font-bold" style={{ color: GILT }}>{proposal.name || "Untitled"}</span>
              <span className="text-[11px] text-stone-500">{proposal.template || "no template"}</span>
            </div>
            {proposal.reasoning && <p className="text-[11px] text-stone-400 italic">{proposal.reasoning}</p>}

            {!chosen && (
              <p className="text-[11px] text-rose-300" data-testid="ag-item-smith-unknown">
                It picked a template this campaign hasn't got, so there is nothing to make it from. Try again, or say which kind it should be.
              </p>
            )}

            <div className="rounded border border-stone-800/80 divide-y divide-stone-800/80">
              {Object.entries(proposal.values ?? {}).map(([k, v]) => (
                <div key={k} className="flex items-baseline justify-between gap-3 px-2 py-1">
                  <span className="text-[11px] text-stone-500 truncate">{k}</span>
                  <span className="text-[12px] font-mono text-stone-200 truncate">{String(v)}</span>
                </div>
              ))}
              {!Object.keys(proposal.values ?? {}).length && (
                <div className="px-2 py-1 text-[11px] text-stone-500">No values — it left everything at the template's defaults.</div>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 pt-1">
              <button type="button" onClick={() => setProposal(null)}
                className="h-8 px-3 rounded border border-stone-700 text-xs text-stone-300 hover:bg-stone-800 inline-flex items-center gap-1">
                <RotateCcw className="h-3.5 w-3.5" /> Discard
              </button>
              <button type="button" onClick={create} disabled={!chosen || making}
                className="h-8 px-3 rounded bg-amber-600 hover:bg-amber-500 disabled:opacity-40 text-xs font-semibold text-white"
                data-testid="ag-item-smith-create">
                {making ? "Making…" : "Make it"}
              </button>
            </div>
          </div>
        )}
      </div>
    </AgPanel>
  );
}
