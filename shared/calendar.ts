/**
 * Made-up calendars.
 *
 * A GM invents the months, how long each one is, how many hours are in a day
 * and what the days of the week are called, and then the table tracks a date
 * on it. Nothing here knows about Earth: there are no leap years, no fixed
 * week of seven, no assumption that a month is roughly thirty of anything. A
 * "month" of one day is a perfectly good midwinter festival, and a calendar
 * with no weekdays at all just doesn't have weeks.
 *
 * All of it is pure arithmetic on plain objects so it can be trusted the same
 * way on the server, in the browser, and in a test. The one rule that makes
 * the sums work: every year has the same number of days, because every year
 * has the same months. Dates therefore map cleanly onto a single number line
 * and everything else (what weekday it is, how far apart two dates are, how
 * old somebody is) falls out of that.
 */

export interface CalMonth {
  name: string;
  /** At least 1. A one-day month is a festival. */
  days: number;
}

/** A named stretch of the day, starting at an hour: Dawn, Midday, Dusk. */
export interface CalDayPart {
  name: string;
  /** First hour of this part, 0-based. */
  from: number;
}

export interface GameCalendar {
  id: string;
  name: string;
  months: CalMonth[];
  /** Any number of them, in order. Empty means this calendar has no weeks. */
  weekdays: string[];
  hoursPerDay: number;
  /** Optional. Empty means show the clock instead. */
  dayParts: CalDayPart[];
  /** Printed after the year: "AR", "Age of Ruin", "After Landing". */
  yearSuffix: string;
  /** Which weekday the very first day of year 1 lands on. */
  firstWeekday: number;
  /**
   * What this calendar is pinned to, so two of them can agree on when "now"
   * is. A real date (YYYY-MM-DD) and the date on THIS calendar that falls on
   * it. Without a shared reference, switching calendars would only ever show
   * each one's own remembered date and the table would lose a day or a
   * century crossing over.
   *
   * A real date is the baseline because it is the one everybody already has.
   */
  anchorIso: string;
  anchorDate: GameDate;
  /**
   * A year that is one day longer, now and then. Null on most made-up
   * calendars, which is why every other sum here can assume a fixed year
   * length and stay simple.
   *
   * It exists because a real calendar is one of the faces a table wants, and
   * a 365 day Gregorian would slip a day every four years — which, with the
   * anchor tying it to real dates, you would actually see.
   */
  leap: CalLeap | null;
  /** Days that come round every year on this calendar, by rule. */
  holidays: CalHoliday[];
}

/**
 * When a year gets an extra day.
 *
 * The rule rather than a list, so it is right for every year instead of for
 * the range somebody remembered to fill in. Gregorian is every 4, except
 * every 100, except that every 400 counts after all.
 */
export interface CalLeap {
  /** Which month the extra day goes on the end of. */
  month: number;
  every: number;
  /** ...but not these. */
  exceptEvery?: number;
  /** ...except these after all. */
  alsoEvery?: number;
}

/**
 * A day that comes round every year.
 *
 * Either a fixed date (the 4th of July) or an nth weekday of a month (the
 * fourth Thursday of November), because half the ones people actually mark
 * move around. `nth: -1` is the last one in the month.
 */
export interface CalHoliday {
  name: string;
  /** 0-based. */
  month: number;
  /** 0-based day of the month, for a fixed date. */
  day?: number;
  /** Index into the calendar's weekdays, for a moving one. */
  weekday?: number;
  /** Which one: 1 is the first, -1 is the last. */
  nth?: number;
}

/** A moment on a calendar. `month` and `day` are 0-based; `year` may be negative. */
export interface GameDate {
  year: number;
  month: number;
  day: number;
  hour: number;
}

export const DEFAULT_HOURS_PER_DAY = 24;

/**
 * Where an unpinned calendar is assumed to start.
 *
 * Two calendars nobody has pinned still have to agree with each other, so
 * they share this: year 1 day 1 on each of them is the same morning. It is a
 * round real date with nothing special about it, chosen so the arithmetic
 * never goes near a year that needs explaining.
 */
export const DEFAULT_ANCHOR_ISO = "2000-01-01";

/**
 * What a brand new calendar looks like before anybody renames anything.
 *
 * Deliberately a plain twelve-and-seven so the first thing a GM sees is
 * something they already understand, and the editing is about changing it
 * rather than building one from nothing.
 */
export const STARTER_MONTHS: CalMonth[] = [
  { name: "First Month", days: 30 },
  { name: "Second Month", days: 30 },
  { name: "Third Month", days: 30 },
  { name: "Fourth Month", days: 30 },
  { name: "Fifth Month", days: 30 },
  { name: "Sixth Month", days: 30 },
  { name: "Seventh Month", days: 30 },
  { name: "Eighth Month", days: 30 },
  { name: "Ninth Month", days: 30 },
  { name: "Tenth Month", days: 30 },
  { name: "Eleventh Month", days: 30 },
  { name: "Twelfth Month", days: 30 },
];

export const STARTER_WEEKDAYS = ["First Day", "Second Day", "Third Day", "Fourth Day", "Fifth Day", "Sixth Day", "Seventh Day"];

export function starterCalendar(id: string, name = "Campaign Calendar"): GameCalendar {
  return {
    id,
    name,
    months: STARTER_MONTHS.map((m) => ({ ...m })),
    weekdays: [...STARTER_WEEKDAYS],
    hoursPerDay: DEFAULT_HOURS_PER_DAY,
    dayParts: [],
    yearSuffix: "",
    firstWeekday: 0,
    anchorIso: DEFAULT_ANCHOR_ISO,
    anchorDate: { year: 1, month: 0, day: 0, hour: 0 },
    leap: null,
    holidays: [],
  };
}

const whole = (n: unknown, fallback: number): number => {
  const v = Math.trunc(Number(n));
  return Number.isFinite(v) ? v : fallback;
};

const text = (s: unknown, fallback: string): string => {
  const v = typeof s === "string" ? s.trim() : "";
  return v || fallback;
};

/**
 * Make a usable calendar out of whatever came back from the database.
 *
 * Rows are edited by people and travel between campaigns, so this is the one
 * place that decides what a broken calendar turns into rather than letting a
 * zero-month calendar reach the arithmetic and divide the UI by nothing.
 */
export function sanitizeCalendar(raw: unknown, id: string): GameCalendar {
  const r = (raw ?? {}) as Partial<GameCalendar>;
  const months: CalMonth[] = Array.isArray(r.months)
    ? r.months
        .map((m, i) => ({ name: text((m as CalMonth)?.name, `Month ${i + 1}`), days: Math.max(1, whole((m as CalMonth)?.days, 30)) }))
        .slice(0, 100)
    : [];
  const weekdays: string[] = Array.isArray(r.weekdays)
    ? r.weekdays.map((d, i) => text(d, `Day ${i + 1}`)).slice(0, 100)
    : [];
  const hoursPerDay = Math.min(1000, Math.max(1, whole(r.hoursPerDay, DEFAULT_HOURS_PER_DAY)));
  const dayParts: CalDayPart[] = Array.isArray(r.dayParts)
    ? r.dayParts
        .map((p, i) => ({ name: text((p as CalDayPart)?.name, `Part ${i + 1}`), from: Math.min(hoursPerDay - 1, Math.max(0, whole((p as CalDayPart)?.from, 0))) }))
        .sort((a, b) => a.from - b.from)
        .slice(0, 24)
    : [];
  return {
    id,
    name: text(r.name, "Calendar"),
    // A calendar with no months can't hold a date at all, so it gets one.
    months: months.length ? months : [{ name: "Month", days: 30 }],
    weekdays,
    hoursPerDay,
    dayParts,
    yearSuffix: typeof r.yearSuffix === "string" ? r.yearSuffix.trim().slice(0, 40) : "",
    firstWeekday: weekdays.length ? Math.min(weekdays.length - 1, Math.max(0, whole(r.firstWeekday, 0))) : 0,
    leap: cleanLeap(r.leap, months.length || 1),
    holidays: Array.isArray(r.holidays)
      ? r.holidays
          .map((h, i) => cleanHoliday(h, months.length || 1, weekdays.length, i))
          .filter((h): h is CalHoliday => !!h)
          .slice(0, 100)
      : [],
    anchorIso: cleanIso(r.anchorIso),
    anchorDate: {
      year: whole((r.anchorDate as Partial<GameDate> | undefined)?.year, 1),
      month: Math.max(0, whole((r.anchorDate as Partial<GameDate> | undefined)?.month, 0)),
      day: Math.max(0, whole((r.anchorDate as Partial<GameDate> | undefined)?.day, 0)),
      hour: Math.max(0, whole((r.anchorDate as Partial<GameDate> | undefined)?.hour, 0)),
    },
  };
}

/**
 * A real date as YYYY-MM-DD, or the shared default if it isn't one.
 *
 * Checked by converting and converting back, not by the shape of the string.
 * Date.UTC happily rolls a 13th month into next January and a 99th day into
 * the month after that, so "2026-13-99" is a finite number and looks fine
 * right up until the anchor is three months off.
 */
function cleanLeap(raw: unknown, monthCount: number): CalLeap | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<CalLeap>;
  const every = whole(r.every, 0);
  // "Every 0 years" is a division by nothing waiting to happen, so it
  // becomes no leap rule at all rather than an infinity in the arithmetic.
  if (every < 1) return null;
  const out: CalLeap = { month: Math.min(monthCount - 1, Math.max(0, whole(r.month, 0))), every };
  const except = whole(r.exceptEvery, 0);
  if (except > 0) out.exceptEvery = except;
  const also = whole(r.alsoEvery, 0);
  if (also > 0) out.alsoEvery = also;
  return out;
}

function cleanHoliday(raw: unknown, monthCount: number, weekdayCount: number, i: number): CalHoliday | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Partial<CalHoliday>;
  const out: CalHoliday = {
    name: text(r.name, `Holiday ${i + 1}`),
    month: Math.min(monthCount - 1, Math.max(0, whole(r.month, 0))),
  };
  if (r.weekday !== undefined && r.weekday !== null && weekdayCount > 0) {
    out.weekday = Math.min(weekdayCount - 1, Math.max(0, whole(r.weekday, 0)));
    const nth = whole(r.nth, 1);
    out.nth = nth === 0 ? 1 : Math.max(-1, Math.min(10, nth));
  } else {
    out.day = Math.max(0, whole(r.day, 0));
  }
  return out;
}

export function cleanIso(raw: unknown): string {
  const s = typeof raw === "string" ? raw.trim() : "";
  if (!/^-?\d{4,6}-\d{2}-\d{2}$/.test(s)) return DEFAULT_ANCHOR_ISO;
  const day = isoToDay(s);
  if (!Number.isFinite(day) || dayToIso(day) !== s) return DEFAULT_ANCHOR_ISO;
  return s;
}

/** Every year is this long, which is what makes the rest of the file simple. */
export function daysInYear(cal: GameCalendar, year?: number): number {
  const base = cal.months.reduce((n, m) => n + Math.max(1, m.days), 0);
  return base + (year !== undefined && isLeapYear(cal, year) ? 1 : 0);
}

export function daysInMonth(cal: GameCalendar, month: number, year?: number): number {
  const m = clampMonth(cal, month);
  const base = Math.max(1, cal.months[m]?.days ?? 1);
  const extra = year !== undefined && cal.leap?.month === m && isLeapYear(cal, year) ? 1 : 0;
  return base + extra;
}

/** Whole division that treats negative years the way a number line does. */
const divides = (year: number, n: number): boolean => n > 0 && ((year % n) + n) % n === 0;

export function isLeapYear(cal: GameCalendar, year: number): boolean {
  const rule = cal.leap;
  if (!rule) return false;
  let leap = divides(year, rule.every);
  if (leap && rule.exceptEvery) leap = !divides(year, rule.exceptEvery);
  if (!leap && rule.alsoEvery && divides(year, rule.alsoEvery)) leap = true;
  return leap;
}

/**
 * How many longer years there have been before this one.
 *
 * Counted with a formula rather than by walking the years, because walking
 * from year 1 to year 2026 on every weekday lookup and every event on the
 * grid adds up fast. Math.floor is floor division for negatives too, which
 * is exactly the signed count wanted on the far side of year 1.
 */
function leapsBefore(cal: GameCalendar, year: number): number {
  const rule = cal.leap;
  if (!rule) return 0;
  const n = year - 1;
  let count = Math.floor(n / rule.every);
  if (rule.exceptEvery) count -= Math.floor(n / rule.exceptEvery);
  if (rule.alsoEvery) count += Math.floor(n / rule.alsoEvery);
  return count;
}

const clampMonth = (cal: GameCalendar, month: number): number =>
  Math.min(cal.months.length - 1, Math.max(0, whole(month, 0)));

/** How far into its year a date sits, counting from 0. */
export function dayOfYear(cal: GameCalendar, date: GameDate): number {
  const month = clampMonth(cal, date.month);
  const year = whole(date.year, 1);
  let n = 0;
  for (let i = 0; i < month; i++) n += daysInMonth(cal, i, year);
  return n + Math.min(daysInMonth(cal, month, year) - 1, Math.max(0, whole(date.day, 0)));
}

/**
 * One number for a date, counting days from the first day of year 1.
 *
 * Year 1 day 1 is 0, and years before it go negative — there is no year
 * zero problem here because a made-up calendar can perfectly well have one,
 * and pretending otherwise would only put a hole in the number line.
 */
export function absoluteDay(cal: GameCalendar, date: GameDate): number {
  const year = whole(date.year, 1);
  return (year - 1) * daysInYear(cal) + leapsBefore(cal, year) + dayOfYear(cal, date);
}

/** Turn a day number back into a date. The inverse of absoluteDay. */
export function dateFromAbsoluteDay(cal: GameCalendar, abs: number, hour = 0): GameDate {
  const perYear = daysInYear(cal);
  const startOf = (y: number) => (y - 1) * perYear + leapsBefore(cal, y);
  // Guess, then step. With a leap rule the years aren't all the same length,
  // so there is no closed form; but the guess is never more than a day or
  // two out, so this settles in one or two turns rather than counting up
  // from year 1.
  let year = Math.floor(abs / perYear) + 1;
  for (let i = 0; i < 8 && startOf(year) > abs; i++) year--;
  for (let i = 0; i < 8 && startOf(year + 1) <= abs; i++) year++;

  let left = abs - startOf(year);
  let month = 0;
  while (month < cal.months.length - 1 && left >= daysInMonth(cal, month, year)) {
    left -= daysInMonth(cal, month, year);
    month++;
  }
  return { year, month, day: left, hour: Math.min(cal.hoursPerDay - 1, Math.max(0, whole(hour, 0))) };
}

/** Pull a date back inside the calendar it's being read on. */
export function normalize(cal: GameCalendar, date: Partial<GameDate> | null | undefined): GameDate {
  const d = date ?? {};
  const month = clampMonth(cal, d.month ?? 0);
  const year = whole(d.year, 1);
  return {
    year,
    month,
    day: Math.min(daysInMonth(cal, month, year) - 1, Math.max(0, whole(d.day, 0))),
    hour: Math.min(cal.hoursPerDay - 1, Math.max(0, whole(d.hour, 0))),
  };
}

export function addDays(cal: GameCalendar, date: GameDate, n: number): GameDate {
  return dateFromAbsoluteDay(cal, absoluteDay(cal, date) + whole(n, 0), date.hour);
}

/** Moving the clock rolls the date over, forwards or back. */
export function addHours(cal: GameCalendar, date: GameDate, n: number): GameDate {
  const total = date.hour + whole(n, 0);
  const dayShift = Math.floor(total / cal.hoursPerDay);
  const hour = ((total % cal.hoursPerDay) + cal.hoursPerDay) % cal.hoursPerDay;
  return dateFromAbsoluteDay(cal, absoluteDay(cal, date) + dayShift, hour);
}

/** Negative if a is earlier, positive if later, 0 if the same moment. */
export function compareDates(cal: GameCalendar, a: GameDate, b: GameDate): number {
  const byDay = absoluteDay(cal, a) - absoluteDay(cal, b);
  return byDay !== 0 ? byDay : a.hour - b.hour;
}

/** Which weekday a date falls on, or null on a calendar without weeks. */
export function weekdayOf(cal: GameCalendar, date: GameDate): number | null {
  if (!cal.weekdays.length) return null;
  const n = cal.weekdays.length;
  const abs = absoluteDay(cal, date) + cal.firstWeekday;
  return ((abs % n) + n) % n;
}

export function weekdayName(cal: GameCalendar, date: GameDate): string | null {
  const i = weekdayOf(cal, date);
  return i === null ? null : cal.weekdays[i];
}

/**
 * The whole week a date sits in, for the tracker along the top.
 *
 * On a calendar with no weekdays there is nothing to lay out, so it's just
 * the one day — which is also what a phone shows anyway.
 */
export function weekAround(cal: GameCalendar, date: GameDate): GameDate[] {
  const i = weekdayOf(cal, date);
  if (i === null) return [normalize(cal, date)];
  const start = absoluteDay(cal, date) - i;
  return cal.weekdays.map((_, n) => dateFromAbsoluteDay(cal, start + n, date.hour));
}

/** The named part of the day, if this calendar names any. */
export function dayPartOf(cal: GameCalendar, date: GameDate): string | null {
  if (!cal.dayParts.length) return null;
  let found = cal.dayParts[cal.dayParts.length - 1]; // before the first part is still last night
  for (const part of cal.dayParts) {
    if (date.hour >= part.from) found = part;
  }
  return found.name;
}

/**
 * The clock, or the name of this part of the day if the calendar has them.
 *
 * A 24 hour day reads as a clock because everyone can already read one. Any
 * other length doesn't, so it says which hour of how many instead of
 * inventing a convention nobody at the table has agreed to.
 */
export function formatTime(cal: GameCalendar, date: GameDate): string {
  const part = dayPartOf(cal, date);
  if (part) return part;
  if (cal.hoursPerDay === 24) return `${String(date.hour).padStart(2, "0")}:00`;
  return `Hour ${date.hour + 1} of ${cal.hoursPerDay}`;
}

export const ordinal = (n: number): string => {
  const abs = Math.abs(n);
  if (abs % 100 >= 11 && abs % 100 <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][abs % 10] ?? "th"}`;
};

/** "3rd of Frostfall, 1482 AR" */
export function formatDate(cal: GameCalendar, date: GameDate): string {
  const d = normalize(cal, date);
  const month = cal.months[d.month]?.name ?? "Month";
  const year = cal.yearSuffix ? `${d.year} ${cal.yearSuffix}` : String(d.year);
  return `${ordinal(d.day + 1)} of ${month}, ${year}`;
}

/** "3rd of Frostfall" — the date without the year, for a crowded bar. */
export function formatDayAndMonth(cal: GameCalendar, date: GameDate): string {
  const d = normalize(cal, date);
  return `${ordinal(d.day + 1)} of ${cal.months[d.month]?.name ?? "Month"}`;
}

/**
 * How old somebody born on one date is on another.
 *
 * Whole years, the way a person says their age: the birthday has to have
 * come round again for it to count. Returns null when the birth date is in
 * the future, because "minus three" is not an age and a GM who has just
 * mistyped a year is better told that than shown a negative number.
 */
export function ageOn(cal: GameCalendar, born: GameDate, now: GameDate): number | null {
  const b = normalize(cal, born);
  const n = normalize(cal, now);
  if (absoluteDay(cal, n) < absoluteDay(cal, b)) return null;
  let years = n.year - b.year;
  const hadBirthday = n.month > b.month || (n.month === b.month && n.day >= b.day);
  if (!hadBirthday) years--;
  return Math.max(0, years);
}

/** Whole days between two dates, positive when `to` is later. */
export function daysBetween(cal: GameCalendar, from: GameDate, to: GameDate): number {
  return absoluteDay(cal, to) - absoluteDay(cal, from);
}

// --------------------------------------------------------------------------- stored shape

/** What a campaign remembers: which calendar is in use and what the date is. */
export interface CalendarState {
  calendarId: string | null;
  date: GameDate;
}

export const EMPTY_DATE: GameDate = { year: 1, month: 0, day: 0, hour: 0 };

export function sanitizeState(raw: unknown): CalendarState {
  const r = (raw ?? {}) as Partial<CalendarState>;
  const d = (r.date ?? {}) as Partial<GameDate>;
  return {
    calendarId: typeof r.calendarId === "string" && r.calendarId ? r.calendarId : null,
    date: {
      year: whole(d.year, 1),
      month: Math.max(0, whole(d.month, 0)),
      day: Math.max(0, whole(d.day, 0)),
      hour: Math.max(0, whole(d.hour, 0)),
    },
  };
}

/**
 * A birthday on a character sheet: a date, plus which calendar it was
 * written on, so it still means something after the campaign switches
 * calendars or the sheet is copied somewhere else.
 */
export interface Birthday {
  calendarId: string;
  year: number;
  month: number;
  day: number;
}

export function parseBirthday(raw: unknown): Birthday | null {
  if (!raw) return null;
  let v: any = raw;
  if (typeof v === "string") {
    const s = v.trim();
    if (!s.startsWith("{")) return null; // plain prose, typed before calendars existed
    try { v = JSON.parse(s); } catch { return null; }
  }
  if (typeof v !== "object" || typeof v.calendarId !== "string" || !v.calendarId) return null;
  return {
    calendarId: v.calendarId,
    year: whole(v.year, 1),
    month: Math.max(0, whole(v.month, 0)),
    day: Math.max(0, whole(v.day, 0)),
  };
}

export const birthdayToDate = (b: Birthday): GameDate => ({ year: b.year, month: b.month, day: b.day, hour: 0 });

// --------------------------------------------------------------------------- the stored row

/**
 * The database's idea of a calendar, which is not this file's idea of one.
 *
 * `world_calendars` was already here, with the months as two parallel arrays
 * (names in one, lengths in the other) and the current day counted from 1
 * while the month is counted from 0. Rather than add a second calendar table
 * and leave the campaign with two of them, everything above works on a tidy
 * shape and these two functions translate at the edge.
 *
 * Parallel arrays are the awkward part: they can be different lengths, and
 * one of them having fewer entries than the other is a real state a row can
 * be in, so the join takes the longer of the two and fills the gaps.
 */
export interface CalendarRow {
  id: string;
  name: string;
  monthNames: unknown;
  daysPerMonth: unknown;
  weekDayNames: unknown;
  currentYear?: number | null;
  /** 0-based, unlike currentDay. */
  currentMonth?: number | null;
  /** 1-based, unlike currentMonth. */
  currentDay?: number | null;
  currentHour?: number | null;
  hoursPerDay?: number | null;
  dayParts?: unknown;
  firstWeekday?: number | null;
  yearSuffix?: string | null;
  anchorIso?: string | null;
  anchorDate?: unknown;
  leap?: unknown;
  holidays?: unknown;
}

const list = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);

export function calendarFromRow(row: CalendarRow): GameCalendar {
  const names = list(row.monthNames);
  const lengths = list(row.daysPerMonth);
  const count = Math.max(names.length, lengths.length);
  const months: CalMonth[] = [];
  for (let i = 0; i < count; i++) {
    months.push({ name: text(names[i], `Month ${i + 1}`), days: Math.max(1, whole(lengths[i], 30)) });
  }
  return sanitizeCalendar(
    {
      name: row.name,
      months,
      weekdays: list(row.weekDayNames).map((d, i) => text(d, `Day ${i + 1}`)),
      hoursPerDay: row.hoursPerDay ?? DEFAULT_HOURS_PER_DAY,
      dayParts: list(row.dayParts),
      yearSuffix: row.yearSuffix ?? "",
      firstWeekday: row.firstWeekday ?? 0,
      anchorIso: row.anchorIso ?? DEFAULT_ANCHOR_ISO,
      anchorDate: row.anchorDate ?? { year: 1, month: 0, day: 0, hour: 0 },
      leap: row.leap ?? null,
      holidays: row.holidays ?? [],
    },
    row.id,
  );
}

/** The date this calendar is currently sitting on. */
export function dateFromRow(cal: GameCalendar, row: CalendarRow): GameDate {
  return normalize(cal, {
    year: whole(row.currentYear, 1),
    month: whole(row.currentMonth, 0),
    // Stored from 1, used from 0.
    day: whole(row.currentDay, 1) - 1,
    hour: whole(row.currentHour, 0),
  });
}

/** The columns to write when the calendar itself changes. */
export function rowFromCalendar(cal: GameCalendar): Record<string, unknown> {
  return {
    name: cal.name,
    monthNames: cal.months.map((m) => m.name),
    daysPerMonth: cal.months.map((m) => m.days),
    weekDayNames: [...cal.weekdays],
    hoursPerDay: cal.hoursPerDay,
    dayParts: cal.dayParts.map((p) => ({ ...p })),
    yearSuffix: cal.yearSuffix,
    firstWeekday: cal.firstWeekday,
    anchorIso: cal.anchorIso,
    anchorDate: { ...cal.anchorDate },
    leap: cal.leap ? { ...cal.leap } : null,
    holidays: cal.holidays.map((h) => ({ ...h })),
  };
}

/** The columns to write when only the date moved. */
export function rowFromDate(date: GameDate): Record<string, unknown> {
  return {
    currentYear: date.year,
    currentMonth: date.month,
    currentDay: date.day + 1,
    currentHour: date.hour,
  };
}

/**
 * Should this birthday become a pickable date?
 *
 * The rule the kit upgrade follows, pulled out here so it can be tested
 * rather than read. Empty means nobody has answered the question yet, so it
 * may as well become a date picker. Something already stored as a date
 * obviously is one. Anything else is prose somebody wrote on purpose — "late
 * summer, nobody wrote it down" is a better answer than any date, and
 * turning it into a grid would throw it away.
 */
export function shouldBecomeDateField(value: unknown): boolean {
  if (value === null || value === undefined) return true;
  if (typeof value !== "string") return false;
  const s = value.trim();
  if (!s) return true;
  return !!parseBirthday(s);
}

// --------------------------------------------------------------------------- one clock, many faces

/**
 * The shared instant: a real-world day number, with the time of day as a
 * fraction of it.
 *
 * This is what the campaign actually stores. A calendar is a way of reading
 * it, not a place the date lives, which is the whole point — the table has
 * one "now", and switching from one calendar to another changes what it is
 * called, never when it is.
 *
 * Time of day is a fraction rather than an hour count because calendars
 * disagree about how many hours a day has. Nine in the morning on a 24 hour
 * day is 0.375 of the way through it, which on a 10 hour day is hour 4 — the
 * same part of the same morning, which is the honest answer.
 */
export type Instant = number;

const MS_PER_DAY = 86_400_000;

/** Days since 1970-01-01, from a YYYY-MM-DD real date. */
export function isoToDay(iso: string): number {
  const m = /^(-?\d{4,6})-(\d{2})-(\d{2})$/.exec(iso.trim());
  if (!m) return NaN;
  const ms = Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  // Date.UTC maps years 0-99 into the 1900s, which would silently move an
  // anchor somebody typed as "0050-01-01" by nineteen centuries.
  const d = new Date(ms);
  if (Number(m[1]) >= 0 && Number(m[1]) <= 99) d.setUTCFullYear(Number(m[1]));
  const fixed = d.getTime();
  return Number.isFinite(fixed) ? Math.round(fixed / MS_PER_DAY) : NaN;
}

/** The YYYY-MM-DD real date for a day number. */
export function dayToIso(day: number): string {
  const d = new Date(Math.round(day) * MS_PER_DAY);
  const year = d.getUTCFullYear();
  const pad = (n: number) => String(n).padStart(2, "0");
  const y = year < 0 ? `-${String(-year).padStart(4, "0")}` : String(year).padStart(4, "0");
  return `${y}-${pad(d.getUTCMonth() + 1)}-${pad(d.getUTCDate())}`;
}

/** Today, as a real day number. */
export const todayDay = (): number => Math.floor(Date.now() / MS_PER_DAY);

/** Where a date on this calendar sits on the shared clock. */
export function instantOf(cal: GameCalendar, date: GameDate): Instant {
  const d = normalize(cal, date);
  const offset = absoluteDay(cal, d) - absoluteDay(cal, normalize(cal, cal.anchorDate));
  return isoToDay(cal.anchorIso) + offset + d.hour / cal.hoursPerDay;
}

/** What this calendar calls a moment on the shared clock. */
export function dateAtInstant(cal: GameCalendar, instant: Instant): GameDate {
  const base = isoToDay(cal.anchorIso);
  // The epsilon is for the fractions: 9/24 and friends don't land exactly,
  // and without it a date can slip back a whole day at the boundary.
  const shift = instant - base;
  const days = Math.floor(shift + 1e-9);
  const frac = Math.max(0, Math.min(1 - 1e-12, shift - days));
  const hour = Math.min(cal.hoursPerDay - 1, Math.max(0, Math.round(frac * cal.hoursPerDay)));
  return dateFromAbsoluteDay(cal, absoluteDay(cal, normalize(cal, cal.anchorDate)) + days, hour);
}

/** The same moment, read off a different calendar. */
export function convert(from: GameCalendar, date: GameDate, to: GameCalendar): GameDate {
  return dateAtInstant(to, instantOf(from, date));
}

/** The real-world date a moment on this calendar falls on. */
export const realDateOf = (cal: GameCalendar, date: GameDate): string =>
  dayToIso(Math.floor(instantOf(cal, date) + 1e-9));

// --------------------------------------------------------------------------- events

/**
 * Enough of an event to place it on a calendar.
 *
 * Dated by the shared instant, like everything else, so it stays on the same
 * morning when the GM switches calendars. `calendarId` is which calendar it
 * was written on, which only matters for the yearly ones: "the 3rd of
 * Frostfall, every year" is a statement about a calendar that has a
 * Frostfall, and reading it off a different one would be nonsense.
 */
export interface PlacedEvent {
  id: string;
  instant: Instant;
  calendarId?: string | null;
  yearly?: boolean;
}

/** One showing of an event: the event, and the day number it lands on. */
export interface Occurrence<E extends PlacedEvent> {
  event: E;
  /** Real-world day number, so it can be compared with any calendar. */
  day: number;
}

/** The day number a date falls on, with the fractions handled. */
export const dayOf = (cal: GameCalendar, date: GameDate): number =>
  Math.floor(instantOf(cal, { ...date, hour: 0 }) + 1e-9);

/**
 * Every day an event shows up on, between two day numbers.
 *
 * A one-off is itself, if it's in range. A yearly one repeats on its own
 * calendar's anniversary — the same month and day of that calendar, which is
 * then converted back to a day number so a viewer on a different calendar
 * still sees it land on the right morning rather than on a date that happens
 * to share a number.
 *
 * Capped, because a yearly event and a wide enough range is an unbounded
 * loop, and a calendar with a one-day year would find that out the hard way.
 */
export function occurrences<E extends PlacedEvent>(
  event: E,
  writtenOn: GameCalendar | undefined,
  fromDay: number,
  toDay: number,
  cap = 500,
): Occurrence<E>[] {
  const own = Math.floor(event.instant + 1e-9);
  if (!event.yearly || !writtenOn) {
    return own >= fromDay && own <= toDay ? [{ event, day: own }] : [];
  }
  const born = dateAtInstant(writtenOn, event.instant);
  const perYear = daysInYear(writtenOn);
  // Which of the calendar's years the window could touch, with a year of
  // slack either side so an anniversary just inside the edge isn't missed.
  const firstYear = born.year + Math.floor((fromDay - own) / perYear) - 1;
  const lastYear = born.year + Math.ceil((toDay - own) / perYear) + 1;
  const out: Occurrence<E>[] = [];
  for (let year = firstYear; year <= lastYear && out.length < cap; year++) {
    const when = normalize(writtenOn, { ...born, year });
    const day = dayOf(writtenOn, when);
    if (day >= fromDay && day <= toDay) out.push({ event, day });
  }
  return out;
}

/**
 * Everything happening between two day numbers, soonest first.
 *
 * `calendarOf` looks up the calendar an event was written on; an event whose
 * calendar has since been deleted falls back to being a one-off, which is
 * the safe way to be wrong: it shows once, on the day it was actually set,
 * rather than every year on a date nobody chose.
 */
export function eventsBetween<E extends PlacedEvent>(
  events: readonly E[],
  calendarOf: (id: string | null | undefined) => GameCalendar | undefined,
  fromDay: number,
  toDay: number,
): Occurrence<E>[] {
  const out: Occurrence<E>[] = [];
  for (const event of events) out.push(...occurrences(event, calendarOf(event.calendarId), fromDay, toDay));
  return out.sort((a, b) => a.day - b.day);
}

/** Group what's happening by day number, for a month grid. */
export function byDay<E extends PlacedEvent>(found: readonly Occurrence<E>[]): Map<number, E[]> {
  const map = new Map<number, E[]>();
  for (const { event, day } of found) {
    const list = map.get(day);
    if (list) list.push(event);
    else map.set(day, [event]);
  }
  return map;
}

/**
 * What a given person is allowed to see of the calendar.
 *
 * A GM-only event is dropped from the response rather than sent with a flag
 * on it. A flag is one careless render away from being on screen, and the
 * whole point of writing something as GM-only is that it is the one thing
 * that must not turn up in a player's browser. Nothing can leak a field that
 * was never sent.
 */
export function visibleEvents<E extends { gmOnly?: boolean | null }>(events: readonly E[], isGM: boolean): E[] {
  return isGM ? [...events] : events.filter((e) => !e.gmOnly);
}

// --------------------------------------------------------------------------- holidays

/**
 * Where a holiday lands in a given year.
 *
 * Returns null when the rule asks for something that year hasn't got — a
 * fifth Monday in a month with four of them. Better nothing than a day
 * quietly moved into the next month.
 */
export function holidayDay(cal: GameCalendar, h: CalHoliday, year: number): number | null {
  const month = clampMonth(cal, h.month);
  const length = daysInMonth(cal, month, year);
  if (h.weekday === undefined || !cal.weekdays.length) {
    const day = Math.max(0, whole(h.day, 0));
    return day < length ? day : null;
  }
  const week = cal.weekdays.length;
  const firstOn = weekdayOf(cal, { year, month, day: 0, hour: 0 }) ?? 0;
  const offset = ((h.weekday - firstOn) % week + week) % week;
  const nth = h.nth ?? 1;
  const day = nth === -1
    ? offset + Math.floor((length - 1 - offset) / week) * week
    : offset + (nth - 1) * week;
  return day >= 0 && day < length ? day : null;
}

/** Every holiday this calendar keeps, placed in one of its years. */
export function holidaysInYear(cal: GameCalendar, year: number): { name: string; date: GameDate }[] {
  const out: { name: string; date: GameDate }[] = [];
  for (const h of cal.holidays) {
    const day = holidayDay(cal, h, year);
    if (day === null) continue;
    out.push({ name: h.name, date: { year, month: clampMonth(cal, h.month), day, hour: 0 } });
  }
  return out.sort((a, b) => absoluteDay(cal, a.date) - absoluteDay(cal, b.date));
}

/**
 * Holidays between two day numbers, as events the calendar can show.
 *
 * Worked out on the spot rather than stored, the same way birthdays are:
 * they are a property of the calendar, so importing one brings its holidays
 * with it and nobody ends up with a copy to maintain.
 */
export function holidayEvents(
  cal: GameCalendar,
  fromDay: number,
  toDay: number,
): { id: string; title: string; day: number; date: GameDate }[] {
  if (!cal.holidays.length || toDay < fromDay) return [];
  const first = dateAtInstant(cal, fromDay).year;
  const last = dateAtInstant(cal, toDay).year;
  const out: { id: string; title: string; day: number; date: GameDate }[] = [];
  // A window wider than a few years is the month grid being asked something
  // silly; the cap keeps it from turning into thousands of rows.
  for (let year = first; year <= last && year - first < 200; year++) {
    for (const { name, date } of holidaysInYear(cal, year)) {
      const day = dayOf(cal, date);
      if (day >= fromDay && day <= toDay) out.push({ id: `holiday:${cal.id}:${year}:${name}`, title: name, day, date });
    }
  }
  return out.sort((a, b) => a.day - b.day);
}

// --------------------------------------------------------------------------- the real one

export const GREGORIAN_MONTHS: CalMonth[] = [
  { name: "January", days: 31 }, { name: "February", days: 28 }, { name: "March", days: 31 },
  { name: "April", days: 30 }, { name: "May", days: 31 }, { name: "June", days: 30 },
  { name: "July", days: 31 }, { name: "August", days: 31 }, { name: "September", days: 30 },
  { name: "October", days: 31 }, { name: "November", days: 30 }, { name: "December", days: 31 },
];

export const GREGORIAN_WEEKDAYS = ["Sunday", "Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday"];

/** Sunday is 0, as in the list above. */
const SUN = 0, MON = 1, THU = 4;

export const US_HOLIDAYS: CalHoliday[] = [
  { name: "New Year's Day", month: 0, day: 0 },
  { name: "Martin Luther King Jr. Day", month: 0, weekday: MON, nth: 3 },
  { name: "Valentine's Day", month: 1, day: 13 },
  { name: "Presidents' Day", month: 1, weekday: MON, nth: 3 },
  { name: "St. Patrick's Day", month: 2, day: 16 },
  { name: "Mother's Day", month: 4, weekday: SUN, nth: 2 },
  { name: "Memorial Day", month: 4, weekday: MON, nth: -1 },
  { name: "Juneteenth", month: 5, day: 18 },
  { name: "Father's Day", month: 5, weekday: SUN, nth: 3 },
  { name: "Independence Day", month: 6, day: 3 },
  { name: "Labor Day", month: 8, weekday: MON, nth: 1 },
  { name: "Indigenous Peoples' Day", month: 9, weekday: MON, nth: 2 },
  { name: "Halloween", month: 9, day: 30 },
  { name: "Veterans Day", month: 10, day: 10 },
  { name: "Thanksgiving", month: 10, weekday: THU, nth: 4 },
  { name: "Christmas Eve", month: 11, day: 23 },
  { name: "Christmas Day", month: 11, day: 24 },
  { name: "New Year's Eve", month: 11, day: 30 },
];

/**
 * The real calendar, as one of the faces.
 *
 * It is the one every table already has, which makes it the natural thing
 * to pin a made-up calendar to: say that the 3rd of January 2012 is the 12th
 * of Frostfall in year 814, and every conversion after that falls out of it.
 *
 * Leap years are the reason this file grew a leap rule at all. Without one
 * it would slip a day every four years against the real dates it is supposed
 * to be the reference for, which is the one thing a reference may not do.
 *
 * Easter and the rest of the moveable feasts are not here. They are worked
 * out from the moon rather than from a weekday rule, and a calendar that
 * quietly got Easter wrong would be worse than one that doesn't claim to
 * know.
 */
/**
 * What the real calendar is called when it is added to a campaign.
 *
 * Its actual name. It was "Earth Calendar" for a while, which is a fine name
 * for a calendar in a setting that has an Earth and a silly one everywhere
 * else: a table playing in Faerun has no Earth, and the calendar they are
 * borrowing is the Gregorian one either way.
 */
export const GREGORIAN_NAME = "Gregorian Calendar";

/**
 * Names it has gone out under before, so a campaign that already has one
 * gets it renamed on the next boot instead of keeping the old name forever.
 * Add to this rather than editing it if it ever changes again.
 */
export const PAST_GREGORIAN_NAMES = ["Earth Calendar"];

export function gregorianCalendar(id: string, name = GREGORIAN_NAME): GameCalendar {
  return {
    id,
    name,
    months: GREGORIAN_MONTHS.map((m) => ({ ...m })),
    weekdays: [...GREGORIAN_WEEKDAYS],
    hoursPerDay: 24,
    dayParts: [],
    yearSuffix: "",
    // Chosen so the anchor day comes out on the weekday it really was; see
    // the test that checks real dates against the ones a browser agrees with.
    firstWeekday: 1,
    anchorIso: "2000-01-01",
    anchorDate: { year: 2000, month: 0, day: 0, hour: 0 },
    leap: { month: 1, every: 4, exceptEvery: 100, alsoEvery: 400 },
    holidays: US_HOLIDAYS.map((h) => ({ ...h })),
  };
}

// --------------------------------------------------------------------------- combat

/**
 * How long a turn in combat takes.
 *
 * Six seconds, the length everyone already assumes, so a fight that runs
 * thirty turns moves the clock three minutes rather than leaving the table
 * at the same minute it started a hour of play ago.
 *
 * Seconds of real time, not of calendar time: the instant counts real days,
 * and a calendar only decides what to call them. A world with ten hours in
 * its day still has a six second round.
 */
export const SECONDS_PER_TURN = 6;

/** Seconds, as the fraction of a day the shared clock is measured in. */
export const secondsAsDays = (seconds: number): number => seconds / 86_400;

/** Move the clock on by some turns of combat. Negative goes back. */
export const afterTurns = (instant: Instant, turns: number): Instant =>
  instant + secondsAsDays(turns * SECONDS_PER_TURN);

/**
 * The time of day on the shared clock, down to the minute.
 *
 * A GameDate only carries an hour, which is all most of this file needs. The
 * instant carries more, and once combat started moving the clock six seconds
 * at a time it had to: a fight that runs twenty turns moves it two minutes,
 * and an hour-granular display would say nothing happened.
 *
 * An instant is a whole day plus the fraction through it, so the fraction is
 * the time of day directly. Math.floor is floor division, so this is right
 * on the far side of the epoch too.
 */
export function timeOfDay(cal: GameCalendar, instant: Instant): { hour: number; minute: number } {
  const frac = Math.min(1 - 1e-12, Math.max(0, instant - Math.floor(instant)));
  const total = Math.round(frac * cal.hoursPerDay * 60);
  const hour = Math.min(cal.hoursPerDay - 1, Math.floor(total / 60));
  return { hour, minute: Math.min(59, total - hour * 60) };
}

/** The clock, with minutes. "09:34", or "4:12 of 10" on a stranger day. */
export function formatClock(cal: GameCalendar, instant: Instant): string {
  const { hour, minute } = timeOfDay(cal, instant);
  const mm = String(minute).padStart(2, "0");
  if (cal.hoursPerDay === 24) return `${String(hour).padStart(2, "0")}:${mm}`;
  return `${hour + 1}:${mm} of ${cal.hoursPerDay}`;
}

/** The named part of the day for an instant, if the calendar names any. */
export function dayPartAt(cal: GameCalendar, instant: Instant): string | null {
  return dayPartOf(cal, { year: 1, month: 0, day: 0, hour: timeOfDay(cal, instant).hour });
}

/** Move the clock by some hours, keeping the minutes. */
export const afterHours = (instant: Instant, hours: number, cal: GameCalendar): Instant =>
  instant + hours / cal.hoursPerDay;

/** Move the clock by some minutes. */
export const afterMinutes = (instant: Instant, minutes: number, cal: GameCalendar): Instant =>
  instant + minutes / (cal.hoursPerDay * 60);
