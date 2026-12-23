/**
 * The calendar, open.
 *
 * Three jobs in one panel, folded so only the one you came for is in front of
 * you: what the date is now, which calendars this campaign has, and the shape
 * of the one in use.
 *
 * Players get the first two read-only, knowing what day it is and what the
 * months are called is table information, not GM information. Only the GM can
 * move the date or change a calendar, and when they do it lands on everyone's
 * screen without anybody refreshing.
 */
import { useEffect, useMemo, useState } from "react";
import {
  CalendarDays, Check, ChevronLeft, ChevronRight, Download, Globe, Plus, Trash2, X,
} from "lucide-react";
import { FloatingPanel } from "@/components/ui/floating-panel";
import { PanelSection } from "@/components/ui/panel-section";
import { Button } from "@/components/ui/button";
import { useToast } from "@/hooks/use-toast";
import { useCalendarEvents, useCampaignCalendars, useImportableCalendars, type CalEvent } from "@/lib/campaignCalendar";
import { useTrackerBirthdays } from "@/agnostic/trackerBirthdays";
import { AddEvent, ComingUp, EventRow } from "./CalendarEvents";
import { CalendarMonthGrid } from "./CalendarMonthGrid";
import {
  type GameCalendar, type GameDate,
  byDay, dateAtInstant, dayOf, dayPartAt, dayToIso, daysInMonth, eventsBetween,
  formatClock, formatDate, holidayEvents, instantOf, normalize, realDateOf,
  todayDay, weekdayName,
} from "@shared/calendar";

const num = (v: string, fallback: number) => {
  const n = Math.trunc(Number(v));
  return Number.isFinite(n) ? n : fallback;
};

const field = "h-8 w-full rounded border border-stone-700 bg-stone-950 px-2 text-xs text-stone-100 outline-none focus:border-amber-600";
const small = "h-7 px-2 rounded border border-stone-700 bg-stone-800 text-xs text-stone-200 hover:bg-stone-700 disabled:opacity-40";

export function CalendarPanel({ campaignId, isGM, anchor, onClose }: {
  campaignId: string;
  isGM: boolean;
  /**
   * Where the strip along the top ends, so the panel opens tight against
   * its bottom edge and the same width. The two then read as one object
   * instead of as a button that summons a window somewhere else.
   */
  anchor?: { x: number; y: number; width: number } | null;
  onClose: () => void;
}) {
  const { toast } = useToast();
  const cal = useCampaignCalendars(campaignId);
  const { calendars, active, date, activeId } = cal;
  const vw = typeof window !== "undefined" ? window.innerWidth : 1280;

  // At least wide enough for a month of a seven day week; otherwise as wide
  // as the strip it hangs from, and never off the side of the screen.
  const width = Math.min(Math.max(anchor?.width ?? 0, 420), vw - 32);
  // Centred on the strip rather than flush with its left edge: when the panel
  // is the wider of the two, hanging it off the left makes the pair look
  // knocked sideways.
  const under = anchor ? Math.round(anchor.x + anchor.width / 2 - width / 2) : Math.round((vw - width) / 2);
  const x = Math.min(Math.max(12, under), Math.max(12, vw - width - 12));

  return (
    <FloatingPanel
      open
      onClose={onClose}
      title={<span className="flex items-center gap-2 text-amber-100"><CalendarDays className="h-4 w-4 text-amber-400" /> {active?.name ?? "Calendar"}</span>}
      panelKey="calendar"
      defaultSize={{ width, height: 600 }}
      defaultPosition={{ x, y: anchor?.y ?? 72 }}
      minWidth={300}
      minHeight={280}
    >
      <div className="h-full flex flex-col bg-stone-900 text-stone-200">
        {active && date && <Today cal={cal} calendar={active} date={date} isGM={isGM} />}
        <div className="flex-1 min-h-0 overflow-y-auto px-3">
          {active && date ? (
            <MonthSection
              calendar={active} calendars={calendars} date={date} isGM={isGM}
              campaignId={campaignId}
            />
          ) : (
            <div className="py-6 text-center text-sm text-stone-500">
              {isGM ? "No calendar yet. Make one below." : "The GM hasn't set up a calendar yet."}
            </div>
          )}

          <CalendarsSection
            cal={cal} calendars={calendars} activeId={active?.id ?? activeId} isGM={isGM}
            campaignId={campaignId} onProblem={(e) => toast({ title: "That didn't work", description: e, variant: "destructive" })}
          />

          {isGM && active && (
            <>
              <SetDateSection cal={cal} calendar={active} date={date!} />
              <ShapeSection cal={cal} calendar={active} now={date} />
            </>
          )}
        </div>
      </div>
    </FloatingPanel>
  );
}

/** The given hour of the day `at` falls in, leaving the date as it is. */
export function sameDayAt(at: number, hour: number, hoursPerDay: number) {
  return Math.floor(at + 1e-9) + hour / hoursPerDay;
}

/**
 * The date, across the top of the panel, where the strip left off.
 *
 * Not a fold: it is the answer to the question that opened the panel, and
 * burying it under a heading would mean pressing something to find out what
 * day it is.
 */
function Today({ cal, calendar, date, isGM }: {
  cal: ReturnType<typeof useCampaignCalendars>;
  calendar: GameCalendar;
  date: GameDate;
  isGM: boolean;
}) {
  const weekday = weekdayName(calendar, date);
  const at = cal.instant ?? instantOf(calendar, date);
  const move = (by: number) => cal.setInstant(calendar.id, at + by);
  /**
   * That hour of the same day. It never moves the date: going from midnight
   * to dusk and back is changing the time of this day, not passing one. To
   * get to tomorrow's dawn, press +1d too.
   */
  const toHour = (hour: number) => cal.setInstant(calendar.id, sameDayAt(at, hour, calendar.hoursPerDay));
  const h = calendar.hoursPerDay;
  const jumps: [string, number][] = [
    ["Dawn", Math.round(h * 0.25)],
    ["Midday", Math.round(h * 0.5)],
    ["Dusk", Math.round(h * 0.75)],
    ["Midnight", 0],
  ];
  const chip = "h-6 px-2 rounded text-[11px] text-stone-300 bg-stone-800/80 border border-stone-700 hover:bg-stone-700 hover:border-amber-600/60 hover:text-amber-200 transition-colors";

  return (
    <div className="shrink-0 px-3 pt-2.5 pb-2 border-b border-stone-800 bg-stone-950/40" data-testid="calendar-today">
      <div className="flex items-end justify-between gap-3">
        <div className="min-w-0">
          {weekday && <div className="text-[10px] uppercase tracking-wider text-stone-500 leading-none">{weekday}</div>}
          <div className="text-base font-semibold text-amber-100 leading-tight truncate mt-1" data-testid="calendar-now-date">
            {formatDate(calendar, date)}
          </div>
        </div>
        <div className="text-2xl font-semibold text-amber-200 leading-none tabular-nums shrink-0" data-testid="calendar-now-time">
          {formatClock(calendar, at)}
        </div>
      </div>
      {isGM && (
        <div className="flex flex-wrap items-center gap-1 mt-2">
          <button type="button" className={chip} onClick={() => move(-1 / h)} title="An hour earlier">&minus;1h</button>
          <button type="button" className={chip} onClick={() => move(1 / h)} title="An hour later">+1h</button>
          <button type="button" className={chip} onClick={() => move(-1)} title="Yesterday">&minus;1d</button>
          <button type="button" className={chip} onClick={() => move(1)} title="Tomorrow">+1d</button>
          <span className="w-1" />
          {jumps.map(([label, hour]) => (
            <button key={label} type="button" className={chip} onClick={() => toHour(hour)} title={`${label} of this day`}>
              {label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}

// --------------------------------------------------------------------------- setting the date

/** Typing an exact date, for setting a scene rather than playing through it. */
function SetDateSection({ cal, calendar, date }: {
  cal: ReturnType<typeof useCampaignCalendars>;
  calendar: GameCalendar;
  date: GameDate;
}) {
  const move = (next: GameDate) => cal.saveDate(calendar.id, normalize(calendar, next));
  return (
    <PanelSection id="calendar-set" title="Set the date" testId="section-calendar-set">
      <div className="grid grid-cols-4 gap-2">
        <label className="col-span-1">
          <span className="block text-[10px] uppercase tracking-wider text-stone-500 mb-0.5">Year</span>
          <input className={field} type="number" value={date.year}
            onChange={(e) => move({ ...date, year: num(e.target.value, date.year) })}
            data-testid="calendar-year" />
        </label>
        <label className="col-span-2">
          <span className="block text-[10px] uppercase tracking-wider text-stone-500 mb-0.5">Month</span>
          <select className={field} value={date.month}
            onChange={(e) => move({ ...date, month: num(e.target.value, date.month) })}
            data-testid="calendar-month">
            {calendar.months.map((m, i) => <option key={i} value={i}>{m.name}</option>)}
          </select>
        </label>
        <label className="col-span-1">
          <span className="block text-[10px] uppercase tracking-wider text-stone-500 mb-0.5">Hour</span>
          <input className={field} type="number" min={1} max={calendar.hoursPerDay}
            value={date.hour + 1}
            onChange={(e) => move({ ...date, hour: num(e.target.value, date.hour + 1) - 1 })}
            data-testid="calendar-hour" />
        </label>
      </div>
      <p className="text-[11px] text-stone-500">Pick a day on the month above to move the date there.</p>
    </PanelSection>
  );
}

// --------------------------------------------------------------------------- the month

function MonthSection({ calendar, calendars, date, isGM, campaignId }: {
  calendar: GameCalendar;
  calendars: GameCalendar[];
  date: GameDate;
  isGM: boolean;
  campaignId: string;
}) {
  const [month, setMonth] = useState(date.month);
  const [year, setYear] = useState(date.year);
  const [picked, setPicked] = useState<number | null>(null);
  const { events, addEvent, removeEvent } = useCalendarEvents(campaignId);
  const birthdays = useTrackerBirthdays(calendars);

  // Follow the GM when they move the date, rather than stranding everyone on
  // whatever month they were browsing when it changed.
  useEffect(() => { setMonth(date.month); setYear(date.year); setPicked(null); }, [date.month, date.year]);

  const all = useMemo<CalEvent[]>(() => [...events, ...birthdays], [events, birthdays]);
  const calendarOf = useMemo(
    () => (id: string | null | undefined) => calendars.find((c) => c.id === id),
    [calendars],
  );

  // Only ever asked for the month on screen (plus a wide "coming up"
  // window), so a yearly festival doesn't get expanded across all of time
  // to answer "is anything on the 4th".
  const first = dayOf(calendar, { year, month, day: 0, hour: 0 });
  const last = first + daysInMonth(calendar, month) - 1;
  /**
   * The calendar's own holidays, as events.
   *
   * Worked out from the rules on the calendar rather than stored, so a
   * calendar copied into another campaign brings its holidays with it and
   * there is never a second copy going stale.
   */
  const asHolidays = (fromDay: number, toDay: number): { event: CalEvent; day: number }[] =>
    holidayEvents(calendar, fromDay, toDay).map((h) => ({
      day: h.day,
      event: {
        id: h.id, calendarId: calendar.id, instant: h.day, title: h.title,
        body: null, noteId: null, color: "#86a7d8", gmOnly: false, yearly: true,
        derived: "holiday",
      },
    }));

  const inMonth = useMemo(
    () => [...eventsBetween(all, calendarOf, first, last), ...asHolidays(first, last)]
      .sort((a, b) => a.day - b.day),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, calendarOf, first, last, calendar],
  );
  const marked = useMemo(() => {
    const days = new Set<number>();
    for (const { day } of inMonth) days.add(day - first);
    return days;
  }, [inMonth, first]);

  const today = dayOf(calendar, date);
  const soon = useMemo(
    () => [...eventsBetween(all, calendarOf, today, today + 120), ...asHolidays(today, today + 120)]
      .sort((a, b) => a.day - b.day),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [all, calendarOf, today, calendar],
  );

  const pickedDay = picked === null ? null : first + picked;
  const onPickedDay = pickedDay === null ? [] : byDay(inMonth).get(pickedDay) ?? [];

  const step = (by: number) => {
    const next = month + by;
    if (next < 0) { setMonth(calendar.months.length - 1); setYear(year - 1); return; }
    if (next >= calendar.months.length) { setMonth(0); setYear(year + 1); return; }
    setMonth(next);
  };

  const showingNow = year === date.year && month === date.month;

  return (
    <div className="space-y-2.5 pt-2.5" data-testid="section-calendar-month">
      {/* No fold around this. Opening a calendar and being shown a list of
          headings to press is not being shown a calendar. */}
      <div className="flex items-center justify-between gap-2">
        <button type="button" className={`${small} w-7`} onClick={() => step(-1)} aria-label="Previous month" data-testid="calendar-month-back"><ChevronLeft className="h-3.5 w-3.5" /></button>
        <span className="text-sm font-medium text-amber-100 truncate" data-testid="calendar-month-label">
          {calendar.months[month]?.name} {year}{calendar.yearSuffix ? ` ${calendar.yearSuffix}` : ""}
        </span>
        <button type="button" className={`${small} w-7`} onClick={() => step(1)} aria-label="Next month" data-testid="calendar-month-on"><ChevronRight className="h-3.5 w-3.5" /></button>
      </div>
      <CalendarMonthGrid
        cal={calendar} year={year} month={month}
        today={showingNow ? date.day : null}
        selected={picked}
        marked={marked}
        onPick={(d) => setPicked((was) => (was === d ? null : d))}
        testId="calendar-month-grid"
      />

      <div className="pt-1.5 border-t border-stone-800 space-y-1.5" data-testid="calendar-day-detail">
        <div className="text-[10px] uppercase tracking-wider text-stone-500">
          {picked === null ? "Coming up" : formatDate(calendar, { year, month, day: picked, hour: 0 })}
        </div>
        {picked === null ? (
          <ComingUp cal={calendar} now={date} found={soon} />
        ) : (
          <>
            {onPickedDay.length === 0 && <div className="text-[11px] text-stone-500">Nothing on this day.</div>}
            {onPickedDay.map((e) => (
              <EventRow key={e.id} event={e} cal={calendar} onRemove={isGM ? (id) => void removeEvent(id) : undefined} />
            ))}
            {isGM && (
              <AddEvent cal={calendar} day={{ year, month, day: picked, hour: 0 }} onAdd={(body) => addEvent(body)} />
            )}
          </>
        )}
      </div>
    </div>
  );
}


// --------------------------------------------------------------------------- the calendars

function CalendarsSection({ cal, calendars, activeId, isGM, campaignId, onProblem }: {
  cal: ReturnType<typeof useCampaignCalendars>;
  calendars: GameCalendar[];
  activeId: string | null | undefined;
  isGM: boolean;
  campaignId: string;
  onProblem: (message: string) => void;
}) {
  const [importing, setImporting] = useState(false);
  const { data: elsewhere = [], isLoading: loadingImports } = useImportableCalendars(campaignId, importing && isGM);

  const run = (p: Promise<unknown>) => p.catch((e: Error) => onProblem(e.message));

  return (
    <PanelSection id="calendar-list" title="Calendars" testId="section-calendar-list"
      summary={calendars.length === 1 ? calendars[0].name : `${calendars.length}`}>
      {calendars.length === 0 && <div className="text-xs text-stone-500">None yet.</div>}
      {calendars.map((c) => (
        <div key={c.id} className="flex items-center gap-2 rounded border border-stone-700 bg-stone-950/40 px-2 py-1.5" data-testid={`calendar-row-${c.id}`}>
          <span className="flex-1 min-w-0 truncate text-xs text-stone-200">{c.name}</span>
          {c.id === activeId ? (
            <span className="text-[10px] text-amber-400 inline-flex items-center gap-1"><Check className="h-3 w-3" /> In use</span>
          ) : isGM ? (
            <button type="button" className={small} onClick={() => run(cal.chooseCalendar(c.id))} data-testid={`calendar-use-${c.id}`}>Use</button>
          ) : null}
          {isGM && calendars.length > 1 && c.id !== activeId && (
            <button
              type="button"
              className="h-7 w-7 grid place-items-center rounded text-red-400 hover:bg-red-950/40"
              onClick={() => run(cal.deleteCalendar(c.id))}
              title={`Delete ${c.name}`}
              data-testid={`calendar-delete-${c.id}`}
            >
              <Trash2 className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      ))}

      {isGM && !calendars.some((c) => c.leap) && (
        <button type="button" className={`${small} w-full inline-flex items-center justify-center gap-1`}
          onClick={() => run(cal.addRealCalendar())} data-testid="calendar-add-gregorian">
          <Globe className="h-3.5 w-3.5" /> Add the real calendar
        </button>
      )}

      {isGM && (
        <div className="flex gap-2">
          <button type="button" className={`${small} flex-1 inline-flex items-center justify-center gap-1`}
            onClick={() => run(cal.createCalendar("New Calendar"))} data-testid="calendar-new">
            <Plus className="h-3.5 w-3.5" /> New
          </button>
          <button type="button" className={`${small} flex-1 inline-flex items-center justify-center gap-1`}
            onClick={() => setImporting((v) => !v)} data-testid="calendar-import-toggle">
            <Download className="h-3.5 w-3.5" /> Import
          </button>
        </div>
      )}

      {isGM && importing && (
        <div className="rounded border border-stone-700 bg-stone-950/60 p-2 space-y-1.5" data-testid="calendar-import-list">
          {loadingImports && <div className="text-[11px] text-stone-500">Looking…</div>}
          {!loadingImports && elsewhere.length === 0 && (
            <div className="text-[11px] text-stone-500">
              No calendars in your other campaigns. Only campaigns you run are listed.
            </div>
          )}
          {elsewhere.map((group) => (
            <div key={group.campaignId}>
              <div className="text-[10px] uppercase tracking-wide text-stone-500 truncate">{group.campaignName}</div>
              {group.calendars.map((c) => (
                <button
                  key={c.id}
                  type="button"
                  className="w-full text-left text-xs text-stone-200 hover:text-amber-300 py-1 truncate"
                  onClick={() => run(cal.importCalendar(c.id).then(() => setImporting(false)))}
                  data-testid={`calendar-import-${c.id}`}
                >
                  Copy “{c.name}”
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </PanelSection>
  );
}

// --------------------------------------------------------------------------- the shape of it

/**
 * What this calendar is pinned to.
 *
 * The thing that lets two calendars agree about when "now" is. A real date
 * is the reference because it is the one everybody at the table already has,
 * and because it means a GM can say "the campaign started the weekend we
 * actually started it" and have the sums work.
 */
function AnchorRows({ cal, draft, save, commit, now }: {
  cal: ReturnType<typeof useCampaignCalendars>;
  draft: GameCalendar;
  save: (next: GameCalendar) => void;
  commit: (next?: GameCalendar) => void;
  now: GameDate | null;
}) {
  const pinToNow = () => {
    if (!now) return;
    commit({ ...draft, anchorIso: dayToIso(todayDay()), anchorDate: { ...now } });
  };
  return (
    <div className="space-y-1.5 rounded border border-stone-800 bg-stone-950/40 p-2">
      <div className="text-[10px] uppercase tracking-wide text-stone-500">Lines up with</div>
      <div className="grid grid-cols-2 gap-2">
        <label>
          <span className="block text-[10px] text-stone-500 mb-0.5">Real date</span>
          <input className={field} type="date" value={draft.anchorIso}
            onChange={(e) => commit({ ...draft, anchorIso: e.target.value })}
            data-testid="calendar-anchor-iso" />
        </label>
        <label>
          <span className="block text-[10px] text-stone-500 mb-0.5">Year here</span>
          <input className={field} type="number" value={draft.anchorDate.year} onBlur={() => commit()}
            onChange={(e) => save({ ...draft, anchorDate: { ...draft.anchorDate, year: num(e.target.value, 1) } })}
            data-testid="calendar-anchor-year" />
        </label>
        <label>
          <span className="block text-[10px] text-stone-500 mb-0.5">Month here</span>
          <select className={field} value={draft.anchorDate.month}
            onChange={(e) => commit({ ...draft, anchorDate: { ...draft.anchorDate, month: num(e.target.value, 0) } })}
            data-testid="calendar-anchor-month">
            {draft.months.map((m, i) => <option key={i} value={i}>{m.name}</option>)}
          </select>
        </label>
        <label>
          <span className="block text-[10px] text-stone-500 mb-0.5">Day here</span>
          <input className={field} type="number" min={1} max={daysInMonth(draft, draft.anchorDate.month)}
            value={draft.anchorDate.day + 1} onBlur={() => commit()}
            onChange={(e) => save({ ...draft, anchorDate: { ...draft.anchorDate, day: Math.max(0, num(e.target.value, 1) - 1) } })}
            data-testid="calendar-anchor-day" />
        </label>
      </div>
      <button type="button" className={`${small} w-full`} onClick={pinToNow} disabled={!now} data-testid="calendar-anchor-today">
        Pin today to the date we're on
      </button>
      <p className="text-[11px] text-stone-500">
        {now
          ? <>Right now is {realDateOf(draft, now)} in the real world. Switching calendars keeps this moment and changes what it's called.</>
          : <>Two calendars pinned to the same real date agree about when "now" is.</>}
      </p>
    </div>
  );
}

function ShapeSection({ cal, calendar, now }: { cal: ReturnType<typeof useCampaignCalendars>; calendar: GameCalendar; now: GameDate | null }) {
  // Edited locally and saved on blur: a calendar with twelve months is a lot
  // of keystrokes, and sending one per character would be a request per
  // letter and a broadcast to every player with it.
  const [draft, setDraft] = useState<GameCalendar>(calendar);
  useEffect(() => { setDraft(calendar); }, [calendar]);

  const save = (next: GameCalendar) => { setDraft(next); };
  const commit = (next?: GameCalendar) => { void cal.saveCalendar(next ?? draft); };

  const yearLength = useMemo(() => draft.months.reduce((n, m) => n + m.days, 0), [draft.months]);

  const setMonth = (i: number, patch: Partial<{ name: string; days: number }>) =>
    save({ ...draft, months: draft.months.map((m, n) => (n === i ? { ...m, ...patch } : m)) });

  return (
    <PanelSection id="calendar-shape" title="Shape of this calendar" testId="section-calendar-shape"
      summary={`${draft.months.length} months, ${yearLength} days`}>
      <div className="grid grid-cols-2 gap-2">
        <label>
          <span className="block text-[10px] uppercase tracking-wide text-stone-500 mb-0.5">Name</span>
          <input className={field} value={draft.name} onBlur={() => commit()}
            onChange={(e) => save({ ...draft, name: e.target.value })} data-testid="calendar-shape-name" />
        </label>
        <label>
          <span className="block text-[10px] uppercase tracking-wide text-stone-500 mb-0.5">After the year</span>
          <input className={field} value={draft.yearSuffix} placeholder="AR, DR, After Landing" onBlur={() => commit()}
            onChange={(e) => save({ ...draft, yearSuffix: e.target.value })} data-testid="calendar-shape-suffix" />
        </label>
        <label>
          <span className="block text-[10px] uppercase tracking-wide text-stone-500 mb-0.5">Hours in a day</span>
          <input className={field} type="number" min={1} value={draft.hoursPerDay} onBlur={() => commit()}
            onChange={(e) => save({ ...draft, hoursPerDay: Math.max(1, num(e.target.value, 24)) })}
            data-testid="calendar-shape-hours" />
        </label>
        <label>
          <span className="block text-[10px] uppercase tracking-wide text-stone-500 mb-0.5">Year 1 starts on</span>
          <select className={field} value={draft.firstWeekday} disabled={!draft.weekdays.length}
            onChange={(e) => commit({ ...draft, firstWeekday: num(e.target.value, 0) })}
            data-testid="calendar-shape-first-weekday">
            {draft.weekdays.length
              ? draft.weekdays.map((d, i) => <option key={i} value={i}>{d}</option>)
              : <option value={0}>No weekdays</option>}
          </select>
        </label>
      </div>

      <AnchorRows cal={cal} draft={draft} save={save} commit={commit} now={now} />

      <Rows
        label="Months" testId="months"
        items={draft.months.map((m) => m.name)}
        extra={(i) => (
          <input
            className={`${field} w-16 shrink-0`} type="number" min={1} value={draft.months[i].days}
            onBlur={() => commit()} onChange={(e) => setMonth(i, { days: Math.max(1, num(e.target.value, 30)) })}
            title="Days in this month" data-testid={`calendar-month-days-${i}`}
          />
        )}
        onRename={(i, name) => setMonth(i, { name })}
        onCommit={() => commit()}
        onAdd={() => commit({ ...draft, months: [...draft.months, { name: `Month ${draft.months.length + 1}`, days: 30 }] })}
        onRemove={draft.months.length > 1 ? (i) => commit({ ...draft, months: draft.months.filter((_, n) => n !== i) }) : undefined}
      />
      <div className="text-[11px] text-stone-500">{yearLength} days in a year.</div>

      <Rows
        label="Days of the week" testId="weekdays"
        items={draft.weekdays}
        onRename={(i, name) => save({ ...draft, weekdays: draft.weekdays.map((d, n) => (n === i ? name : d)) })}
        onCommit={() => commit()}
        onAdd={() => commit({ ...draft, weekdays: [...draft.weekdays, `Day ${draft.weekdays.length + 1}`] })}
        onRemove={(i) => commit({ ...draft, weekdays: draft.weekdays.filter((_, n) => n !== i) })}
        empty="No weekdays, so this calendar has no weeks."
      />

      <Rows
        label="Parts of the day" testId="dayparts"
        items={draft.dayParts.map((p) => p.name)}
        extra={(i) => (
          <input
            className={`${field} w-16 shrink-0`} type="number" min={1} max={draft.hoursPerDay}
            value={draft.dayParts[i].from + 1} title="Starts at this hour"
            onBlur={() => commit()}
            onChange={(e) => save({ ...draft, dayParts: draft.dayParts.map((p, n) => (n === i ? { ...p, from: Math.max(0, num(e.target.value, 1) - 1) } : p)) })}
            data-testid={`calendar-daypart-from-${i}`}
          />
        )}
        onRename={(i, name) => save({ ...draft, dayParts: draft.dayParts.map((p, n) => (n === i ? { ...p, name } : p)) })}
        onCommit={() => commit()}
        onAdd={() => commit({ ...draft, dayParts: [...draft.dayParts, { name: "Dawn", from: 0 }] })}
        onRemove={(i) => commit({ ...draft, dayParts: draft.dayParts.filter((_, n) => n !== i) })}
        empty="None, so the clock is shown instead."
      />
    </PanelSection>
  );
}

/** A named list you can add to, rename and shorten: months, weekdays, day parts. */
function Rows({ label, items, extra, onRename, onCommit, onAdd, onRemove, empty, testId }: {
  label: string;
  items: string[];
  extra?: (index: number) => React.ReactNode;
  onRename: (index: number, name: string) => void;
  onCommit: () => void;
  onAdd: () => void;
  onRemove?: (index: number) => void;
  empty?: string;
  testId: string;
}) {
  return (
    <div className="space-y-1">
      <div className="flex items-center justify-between">
        <span className="text-[10px] uppercase tracking-wide text-stone-500">{label}</span>
        <button type="button" className={small} onClick={onAdd} data-testid={`calendar-add-${testId}`}>
          <Plus className="h-3 w-3" />
        </button>
      </div>
      {!items.length && empty && <div className="text-[11px] text-stone-500">{empty}</div>}
      {items.map((name, i) => (
        <div key={i} className="flex items-center gap-1.5" data-testid={`calendar-${testId}-${i}`}>
          <input
            className={field} value={name} onBlur={onCommit}
            onChange={(e) => onRename(i, e.target.value)}
            data-testid={`calendar-${testId}-name-${i}`}
          />
          {extra?.(i)}
          {onRemove && (
            <button
              type="button"
              className="h-7 w-7 shrink-0 grid place-items-center rounded text-stone-500 hover:text-red-400 hover:bg-red-950/30"
              onClick={() => onRemove(i)}
              aria-label={`Remove ${name}`}
              data-testid={`calendar-remove-${testId}-${i}`}
            >
              <X className="h-3.5 w-3.5" />
            </button>
          )}
        </div>
      ))}
    </div>
  );
}
