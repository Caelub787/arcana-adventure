/**
 * A birthday that knows what calendar it's on.
 *
 * Double-click the birthday on a sheet and you get the campaign's calendar
 * rather than a text box: pick the calendar, the year, the month and the day,
 * and the age works itself out from how many of that calendar's years have
 * gone by. The calendar id travels with the date, so a sheet copied into
 * another campaign, or read after the GM switches calendars, still says what
 * it meant rather than silently re-reading 3/4/1450 against different months.
 *
 * It degrades on purpose. A sheet sitting in somebody's library with no
 * campaign around it, or a campaign whose GM hasn't made a calendar, still
 * gets a plain text box — and a birthday somebody typed as prose years ago
 * ("late summer, nobody wrote it down") is left exactly as it is, because
 * that is still the answer to the question.
 */
import { useEffect, useMemo, useState } from "react";
import { CalendarDays, X } from "lucide-react";
import { CalendarMonthGrid } from "@/components/game/CalendarMonthGrid";
import { CommitInput } from "@/agnostic/widgets";
import { useAg, useRef1, effOf } from "@/agnostic/hooks";
import { useCampaignCalendars } from "@/lib/campaignCalendar";
import type { AgField } from "@shared/agnostic/types";
import {
  type Birthday, type GameCalendar,
  ageOn, birthdayToDate, formatDate, normalize, parseBirthday,
} from "@shared/calendar";

/** The campaign this sheet is being looked at in, if it's in one at all. */
function useCampaignId(): string | undefined {
  const { scope } = useAg();
  return scope && (scope as any).kind === "campaign" ? (scope as any).id : undefined;
}

const field = "h-8 w-full rounded border border-stone-700 bg-stone-950 px-2 text-xs text-stone-100 outline-none focus:border-amber-600";

/** How a birthday reads on the sheet: the date, and how old that makes them. */
export function BirthdayValue({ field: f }: { field: AgField }) {
  const campaignId = useCampaignId();
  const { calendars, active, date } = useCampaignCalendars(campaignId);
  const raw = effOf(f);
  const born = parseBirthday(raw);

  // Prose, or nothing. Either way it's shown as written.
  if (!born) return <>{String(raw ?? "")}</>;

  const cal = calendars.find((c) => c.id === born.calendarId);
  if (!cal) {
    // The calendar it was written on is gone, or this sheet came from another
    // campaign. The numbers are meaningless without it, so say so rather than
    // reading them against whatever calendar happens to be in use now.
    return <span className="text-stone-400" title="Written on a calendar this campaign doesn't have">Another calendar</span>;
  }

  const when = formatDate(cal, birthdayToDate(born));
  const age = active?.id === cal.id && date ? ageOn(cal, birthdayToDate(born), date) : null;
  return (
    <span>
      {when}
      {age !== null && <span className="text-stone-400"> · {age}</span>}
    </span>
  );
}

export function BirthdayEditor({ field: f }: { field: AgField }) {
  const campaignId = useCampaignId();
  const { calendars, active, date } = useCampaignCalendars(campaignId);
  const ageField = useRef1(f.noteId, "age");
  const writer = useBirthdayWriter();

  const raw = effOf(f);
  const saved = parseBirthday(raw);

  const [calId, setCalId] = useState(() => saved?.calendarId ?? active?.id ?? "");
  const cal: GameCalendar | undefined = calendars.find((c) => c.id === calId) ?? active ?? undefined;

  const [year, setYear] = useState(() => saved?.year ?? (date?.year ?? 1));
  const [month, setMonth] = useState(() => saved?.month ?? 0);
  const [day, setDay] = useState<number | null>(() => saved?.day ?? null);

  // A calendar appearing late (or the GM switching) shouldn't leave the
  // picker pointing at nothing.
  useEffect(() => { if (!calId && active) setCalId(active.id); }, [calId, active]);

  const picked: Birthday | null = useMemo(
    () => (cal && day !== null ? { calendarId: cal.id, year, month, day } : null),
    [cal, year, month, day],
  );

  const age = useMemo(() => {
    if (!picked || !cal || !date || active?.id !== cal.id) return null;
    return ageOn(cal, birthdayToDate(picked), date);
  }, [picked, cal, date, active]);

  // No calendar to pick from: a library sheet, or a GM who hasn't made one.
  // A text box is more use here than an empty grid.
  if (!cal) {
    return (
      <div className="space-y-2">
        <CommitInput value={String(raw ?? "")} className="h-8 w-full" onCommit={(s) => writer.write(f, s, null, null)} aria-label={f.label} />
        <p className="text-[11px] text-stone-500">
          {campaignId
            ? "Once this campaign has a calendar, this becomes a date you can pick and an age that works itself out."
            : "Sheets outside a campaign have no calendar to count against."}
        </p>
      </div>
    );
  }

  const save = (b: Birthday | null) => {
    const nextAge = b && date && active?.id === b.calendarId ? ageOn(cal, birthdayToDate(b), date) : null;
    writer.write(f, b ? JSON.stringify(b) : "", ageField, nextAge);
  };

  return (
    <div className="space-y-2" data-testid="ag-birthday-editor">
      {calendars.length > 1 && (
        <label className="block">
          <span className="block text-[10px] uppercase tracking-wide text-stone-500 mb-0.5">Calendar</span>
          <select className={field} value={cal.id} onChange={(e) => setCalId(e.target.value)} data-testid="birthday-calendar">
            {calendars.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </label>
      )}

      <div className="grid grid-cols-3 gap-2">
        <label className="col-span-2">
          <span className="block text-[10px] uppercase tracking-wide text-stone-500 mb-0.5">Month</span>
          <select className={field} value={month} onChange={(e) => setMonth(Number(e.target.value))} data-testid="birthday-month">
            {cal.months.map((m, i) => <option key={i} value={i}>{m.name}</option>)}
          </select>
        </label>
        <label>
          <span className="block text-[10px] uppercase tracking-wide text-stone-500 mb-0.5">Year</span>
          <input className={field} type="number" value={year}
            onChange={(e) => setYear(Math.trunc(Number(e.target.value)) || 1)} data-testid="birthday-year" />
        </label>
      </div>

      <CalendarMonthGrid
        cal={cal} year={year} month={month} selected={day}
        today={date && active?.id === cal.id && date.year === year && date.month === month ? date.day : null}
        onPick={(d) => { setDay(d); save({ calendarId: cal.id, year, month, day: d }); }}
        testId="birthday-grid"
      />

      <div className="flex items-center justify-between gap-2 pt-1">
        <span className="text-xs text-stone-300 truncate" data-testid="birthday-summary">
          {picked ? (
            <>
              <CalendarDays className="inline h-3 w-3 text-amber-400 mr-1" />
              {formatDate(cal, normalize(cal, birthdayToDate(picked)))}
              {age !== null && <span className="text-amber-300"> · {age} years old</span>}
            </>
          ) : (
            <span className="text-stone-500">Pick a day.</span>
          )}
        </span>
        {(picked || raw) && (
          <button
            type="button"
            onClick={() => { setDay(null); save(null); }}
            className="h-7 px-2 rounded text-xs text-stone-400 hover:text-red-300 inline-flex items-center gap-1 shrink-0"
            data-testid="birthday-clear"
          >
            <X className="h-3 w-3" /> Clear
          </button>
        )}
      </div>

      {picked && age === null && (
        <p className="text-[11px] text-stone-500">
          {active?.id === cal.id
            ? "That's in the future, so there's no age to work out yet."
            : "The campaign is keeping time on a different calendar, so there's no age to count against this one."}
        </p>
      )}
    </div>
  );
}

/**
 * Writing the birthday, and the Age beside it.
 *
 * Age is its own number on the sheet and people roll it into descriptions, so
 * it gets written rather than only displayed. It's set at the moment a
 * birthday is picked: keeping every character's Age in step with the campaign
 * date would mean writing to every sheet in the campaign each time the GM
 * nudges the clock, which is a lot of traffic for a number nobody is looking
 * at. The birthday itself is the real record, and it is always right.
 */
function useBirthdayWriter() {
  // Imported lazily through the same module the rest of the sheet writes with.
  const { request } = useAg();
  return {
    write: (f: AgField, value: string, ageField: AgField | undefined | null, age: number | null) => {
      void request({ op: "field.set", id: f.id, value });
      if (ageField && age !== null) void request({ op: "field.set", id: ageField.id, value: age });
    },
  };
}
