/**
 * What's happening, and when.
 *
 * Everyone reads the calendar; the GM writes it. A GM-only event never
 * reaches a player's browser at all — the server leaves it out of the
 * response rather than sending it with a flag, because a flag in a payload
 * is one careless render away from being on screen.
 *
 * Birthdays of whoever is on the player tracker appear here without anybody
 * adding them. They are read off the sheets every time rather than copied
 * into the events table: two records of the same birthday is two records to
 * get out of step, and the day the calendar shows the old one is the day
 * nobody trusts it again.
 */
import { useMemo, useState } from "react";
import { Cake, FileText, Link2, Lock, PartyPopper, Plus, Repeat, Trash2 } from "lucide-react";
import { useAgMaybe } from "@/agnostic/hooks";
import type { CalEvent } from "@/lib/campaignCalendar";
import {
  type GameCalendar, type GameDate,
  dateAtInstant, dayOf, formatDate, formatTime, instantOf, normalize,
} from "@shared/calendar";

const field = "h-8 w-full rounded border border-stone-700 bg-stone-950 px-2 text-xs text-stone-100 outline-none focus:border-amber-600";
const small = "h-7 px-2 rounded border border-stone-700 bg-stone-800 text-xs text-stone-200 hover:bg-stone-700 disabled:opacity-40";

/** One event, as it reads in a list. */
export function EventRow({ event, cal, onRemove }: {
  event: CalEvent;
  cal: GameCalendar;
  onRemove?: (id: string) => void;
}) {
  const ag = useAgMaybe();
  const when = dateAtInstant(cal, event.instant);
  const openable = event.noteId && ag;

  return (
    <div className="flex items-start gap-2 rounded border border-stone-800 bg-stone-950/40 px-2 py-1.5" data-testid={`calendar-event-${event.id}`}>
      <span className="mt-0.5 shrink-0">
        {event.derived === "birthday"
          ? <Cake className="h-3.5 w-3.5 text-pink-300" />
          : event.derived === "holiday"
            ? <PartyPopper className="h-3.5 w-3.5 text-sky-300" />
            : <span className="block h-2.5 w-2.5 rounded-full mt-0.5" style={{ background: event.color || "#d4a24c" }} />}
      </span>
      <span className="flex-1 min-w-0">
        <span className="flex items-center gap-1.5">
          <span className="text-xs text-stone-100 truncate">{event.title}</span>
          {event.gmOnly && <Lock className="h-3 w-3 text-amber-500 shrink-0" aria-label="GM only" />}
          {event.yearly && event.derived !== "birthday" && <Repeat className="h-3 w-3 text-stone-500 shrink-0" aria-label="Every year" />}
        </span>
        {event.body && <span className="block text-[11px] text-stone-400 whitespace-pre-wrap">{event.body}</span>}
        {!event.derived && <span className="block text-[10px] text-stone-500">{formatTime(cal, when)}</span>}
        {openable && (
          <button
            type="button"
            onClick={() => ag!.openNote(event.noteId!)}
            className="text-[11px] text-sky-300 hover:text-sky-200 inline-flex items-center gap-1"
            data-testid={`calendar-event-note-${event.id}`}
          >
            <FileText className="h-3 w-3" /> Open the note
          </button>
        )}
      </span>
      {onRemove && !event.derived && (
        <button
          type="button"
          onClick={() => onRemove(event.id)}
          className="h-6 w-6 shrink-0 grid place-items-center rounded text-stone-500 hover:text-red-400 hover:bg-red-950/30"
          aria-label={`Remove ${event.title}`}
          data-testid={`calendar-event-remove-${event.id}`}
        >
          <Trash2 className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}

/** Adding one, on the day that's selected. */
export function AddEvent({ cal, day, onAdd }: {
  cal: GameCalendar;
  /** The game date it lands on. */
  day: GameDate;
  onAdd: (event: Partial<CalEvent>) => Promise<unknown>;
}) {
  const ag = useAgMaybe();
  const [open, setOpen] = useState(false);
  const [title, setTitle] = useState("");
  const [body, setBody] = useState("");
  const [hour, setHour] = useState(0);
  const [noteId, setNoteId] = useState("");
  const [gmOnly, setGmOnly] = useState(false);
  const [yearly, setYearly] = useState(false);
  const [busy, setBusy] = useState(false);

  // Only sheets and places worth pointing at, and only ones with names.
  const notes = useMemo(() => {
    if (!ag) return [];
    return Array.from(ag.state.notes.values())
      .filter((n) => !n.isTemplate && n.name)
      .sort((a, b) => a.name.localeCompare(b.name))
      .slice(0, 400);
  }, [ag, ag?.state.version]); // eslint-disable-line react-hooks/exhaustive-deps

  const submit = async () => {
    const name = title.trim();
    if (!name || busy) return;
    setBusy(true);
    try {
      await onAdd({
        calendarId: cal.id,
        instant: instantOf(cal, normalize(cal, { ...day, hour })),
        title: name,
        body: body.trim() || null,
        noteId: noteId || null,
        gmOnly,
        yearly,
      });
      setTitle(""); setBody(""); setNoteId(""); setGmOnly(false); setYearly(false); setOpen(false);
    } finally {
      setBusy(false);
    }
  };

  if (!open) {
    return (
      <button type="button" className={`${small} w-full inline-flex items-center justify-center gap-1`}
        onClick={() => setOpen(true)} data-testid="calendar-event-add">
        <Plus className="h-3.5 w-3.5" /> Add something on this day
      </button>
    );
  }

  return (
    <div className="space-y-1.5 rounded border border-stone-700 bg-stone-950/60 p-2" data-testid="calendar-event-form">
      <input className={field} value={title} autoFocus placeholder="What happens?"
        onChange={(e) => setTitle(e.target.value)}
        onKeyDown={(e) => { if (e.key === "Enter") void submit(); if (e.key === "Escape") setOpen(false); }}
        data-testid="calendar-event-title" />
      <textarea className={`${field} h-14 py-1 resize-none`} value={body} placeholder="Anything worth remembering (optional)"
        onChange={(e) => setBody(e.target.value)} data-testid="calendar-event-body" />
      <div className="grid grid-cols-2 gap-1.5">
        <label>
          <span className="block text-[10px] text-stone-500 mb-0.5">Hour</span>
          <input className={field} type="number" min={1} max={cal.hoursPerDay} value={hour + 1}
            onChange={(e) => setHour(Math.max(0, Math.min(cal.hoursPerDay - 1, (Number(e.target.value) || 1) - 1)))}
            data-testid="calendar-event-hour" />
        </label>
        {ag && (
          <label>
            <span className="block text-[10px] text-stone-500 mb-0.5">Note</span>
            <select className={field} value={noteId} onChange={(e) => setNoteId(e.target.value)} data-testid="calendar-event-note">
              <option value="">None</option>
              {notes.map((n) => <option key={n.id} value={n.id}>{n.name}</option>)}
            </select>
          </label>
        )}
      </div>
      <div className="flex items-center gap-3 text-[11px] text-stone-400">
        <label className="inline-flex items-center gap-1.5">
          <input type="checkbox" className="accent-amber-500" checked={yearly}
            onChange={(e) => setYearly(e.target.checked)} data-testid="calendar-event-yearly" />
          Every year
        </label>
        <label className="inline-flex items-center gap-1.5">
          <input type="checkbox" className="accent-amber-500" checked={gmOnly}
            onChange={(e) => setGmOnly(e.target.checked)} data-testid="calendar-event-gmonly" />
          Just for me
        </label>
      </div>
      <div className="flex gap-1.5">
        <button type="button" className={`${small} flex-1`} onClick={submit} disabled={!title.trim() || busy} data-testid="calendar-event-save">
          {busy ? "Saving…" : "Add it"}
        </button>
        <button type="button" className={small} onClick={() => setOpen(false)}>Cancel</button>
      </div>
    </div>
  );
}

/** The next few things coming up, from today onwards. */
export function ComingUp({ cal, now, found }: {
  cal: GameCalendar;
  now: GameDate;
  found: { event: CalEvent; day: number }[];
}) {
  const today = dayOf(cal, now);
  const soon = found.filter((f) => f.day >= today).slice(0, 8);
  if (!soon.length) return <div className="text-[11px] text-stone-500">Nothing coming up.</div>;
  return (
    <div className="space-y-1.5">
      {soon.map(({ event, day }) => (
        <div key={`${event.id}:${day}`} className="flex items-baseline gap-2">
          <span className="text-[10px] text-stone-500 shrink-0 w-7 text-right tabular-nums">
            {day === today ? "now" : `+${day - today}`}
          </span>
          <span className="flex-1 min-w-0">
            <span className="block text-xs text-stone-200 truncate">
              {event.derived === "birthday" && <Cake className="inline h-3 w-3 text-pink-300 mr-1" />}
              {event.derived === "holiday" && <PartyPopper className="inline h-3 w-3 text-sky-300 mr-1" />}
              {event.title}
            </span>
            <span className="block text-[10px] text-stone-500 truncate">{formatDate(cal, dateAtInstant(cal, day))}</span>
          </span>
          {event.noteId && <Link2 className="h-3 w-3 text-sky-400/70 shrink-0" aria-label="Has a note" />}
        </div>
      ))}
    </div>
  );
}
