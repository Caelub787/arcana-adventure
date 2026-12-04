/**
 * A month, laid out.
 *
 * Shared by the calendar panel and the birthday picker on a character sheet,
 * because they are the same question asked twice: here is a month, pick a day
 * on it.
 *
 * Columns are however many weekdays the calendar has, which may be four or
 * eleven or none. With none there is no grid to build, so the days just wrap,
 * and that is the honest layout rather than forcing a week onto a calendar
 * that hasn't got one.
 */
import {
  type GameCalendar, type GameDate,
  daysInMonth, weekdayOf,
} from "@shared/calendar";

export function CalendarMonthGrid({ cal, year, month, selected, today, marked, onPick, testId = "month-grid" }: {
  cal: GameCalendar;
  year: number;
  month: number;
  /** Day index (0-based) that's picked, if any. */
  selected?: number | null;
  /** Day index to ring as "now", if this month is the current one. */
  today?: number | null;
  /** Day indexes with something happening on them, so the grid says so. */
  marked?: ReadonlySet<number>;
  onPick?: (day: number) => void;
  testId?: string;
}) {
  const total = daysInMonth(cal, month);
  const days = Array.from({ length: total }, (_, i) => i);
  const columns = cal.weekdays.length;

  // Where in the week the 1st of this month falls, so the grid lines up.
  const lead = columns ? (weekdayOf(cal, { year, month, day: 0, hour: 0 } as GameDate) ?? 0) : 0;

  const cell = (day: number) => {
    const picked = selected === day;
    const isToday = today === day;
    const busy = marked?.has(day) ?? false;
    // A fixed row height rather than a square: a square cell at panel width
    // makes December three hundred pixels tall and pushes everything under
    // the grid off the bottom of the panel.
    const base = "relative h-8 rounded text-[13px] flex items-center justify-center transition-colors";
    const look = picked
      ? "bg-amber-600 text-white font-bold"
      : isToday
        ? "bg-amber-500/15 text-amber-200 font-semibold ring-1 ring-amber-500/70"
        : "bg-stone-800/50 text-stone-300 hover:bg-stone-700/80";
    return (
      <button
        key={day}
        type="button"
        disabled={!onPick}
        onClick={() => onPick?.(day)}
        className={`${base} ${look} ${onPick ? "" : "cursor-default"}`}
        data-testid={`${testId}-day-${day + 1}`}
        aria-current={isToday ? "date" : undefined}
        aria-pressed={picked}
      >
        {day + 1}
        {/* A dot rather than a count: the grid answers "is anything on?",
            and the list underneath answers what. */}
        {busy && (
          <span
            className={`absolute bottom-0.5 left-1/2 -translate-x-1/2 h-1 w-1 rounded-full ${picked ? "bg-white" : "bg-amber-400"}`}
            data-testid={`${testId}-mark-${day + 1}`}
          />
        )}
      </button>
    );
  };

  if (!columns) {
    return (
      <div className="flex flex-wrap gap-1" data-testid={testId}>
        {days.map((d) => (
          <span key={d} className="w-9">{cell(d)}</span>
        ))}
      </div>
    );
  }

  return (
    <div data-testid={testId}>
      <div className="grid gap-1 mb-1" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {cal.weekdays.map((name) => (
          <span key={name} className="text-[10px] uppercase tracking-wider text-stone-500 text-center truncate pb-0.5" title={name}>
            {name.slice(0, 3)}
          </span>
        ))}
      </div>
      <div className="grid gap-1" style={{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }}>
        {Array.from({ length: lead }, (_, i) => <span key={`lead-${i}`} />)}
        {days.map(cell)}
      </div>
    </div>
  );
}
