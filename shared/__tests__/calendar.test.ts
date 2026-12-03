/**
 * Made-up calendars have to behave like real ones without being one.
 *
 * The temptation in a file like this is to quietly assume twelve months,
 * thirty-ish days and a week of seven, and then every test passes on a
 * calendar nobody at the table actually invented. So the fixtures here are
 * deliberately awkward: a three month year, a four day week, a ten hour day,
 * a one day festival month.
 */
import { describe, it, expect } from "vitest";
import {
  type GameCalendar, type GameDate,
  sanitizeCalendar, starterCalendar, daysInYear, daysInMonth, dayOfYear,
  absoluteDay, dateFromAbsoluteDay, normalize, addDays, addHours, compareDates,
  weekdayOf, weekdayName, weekAround, dayPartOf, formatTime, formatDate,
  formatDayAndMonth, ageOn, daysBetween, ordinal, parseBirthday, sanitizeState,
  calendarFromRow, dateFromRow, rowFromCalendar, rowFromDate, shouldBecomeDateField,
  instantOf, dateAtInstant, convert, realDateOf, isoToDay, dayToIso, cleanIso,
  occurrences, eventsBetween, byDay, dayOf, visibleEvents,
  gregorianCalendar, isLeapYear, holidaysInYear, holidayDay, holidayEvents,
  GREGORIAN_WEEKDAYS, US_HOLIDAYS,
  timeOfDay, formatClock, afterTurns, afterHours, afterMinutes,
} from "../calendar";

/** Three months, 10 + 1 + 5 = 16 days a year. Four day week. Ten hour day. */
const odd: GameCalendar = {
  id: "odd",
  name: "The Odd Reckoning",
  months: [
    { name: "Longmonth", days: 10 },
    { name: "Midwinter", days: 1 },
    { name: "Shortmonth", days: 5 },
  ],
  weekdays: ["Ash", "Briar", "Cinder", "Dusk"],
  hoursPerDay: 10,
  dayParts: [],
  yearSuffix: "AR",
  firstWeekday: 0,
};

const at = (year: number, month: number, day: number, hour = 0): GameDate => ({ year, month, day, hour });

describe("the shape of a year", () => {
  it("is however long the months add up to", () => {
    expect(daysInYear(odd)).toBe(16);
    expect(daysInYear(starterCalendar("x"))).toBe(360);
  });

  it("lets a month be a single day, because a festival is a month here", () => {
    expect(daysInMonth(odd, 1)).toBe(1);
  });

  it("counts into the year across months of different lengths", () => {
    expect(dayOfYear(odd, at(1, 0, 0))).toBe(0);
    expect(dayOfYear(odd, at(1, 0, 9))).toBe(9);
    expect(dayOfYear(odd, at(1, 1, 0))).toBe(10); // the festival
    expect(dayOfYear(odd, at(1, 2, 0))).toBe(11);
    expect(dayOfYear(odd, at(1, 2, 4))).toBe(15);
  });
});

describe("dates as a single number line", () => {
  it("starts year 1 day 1 at zero", () => {
    expect(absoluteDay(odd, at(1, 0, 0))).toBe(0);
  });

  it("goes backwards into years before the first one", () => {
    // There is no year-zero gap: a made-up calendar may have one, and
    // leaving a hole would break every sum that crosses it.
    expect(absoluteDay(odd, at(0, 0, 0))).toBe(-16);
    expect(absoluteDay(odd, at(-1, 2, 4))).toBe(-17);
  });

  it("round-trips through the day number, both ways and both signs", () => {
    for (const d of [at(1, 0, 0), at(1, 1, 0), at(4, 2, 3), at(0, 0, 5), at(-7, 1, 0)]) {
      const back = dateFromAbsoluteDay(odd, absoluteDay(odd, d), d.hour);
      expect(back, JSON.stringify(d)).toEqual(d);
    }
  });
});

describe("moving around", () => {
  it("rolls over a short month without landing inside it", () => {
    expect(addDays(odd, at(1, 0, 9), 1)).toEqual(at(1, 1, 0));
    expect(addDays(odd, at(1, 1, 0), 1)).toEqual(at(1, 2, 0));
  });

  it("crosses into the next year", () => {
    expect(addDays(odd, at(1, 2, 4), 1)).toEqual(at(2, 0, 0));
  });

  it("goes backwards across a year boundary too", () => {
    expect(addDays(odd, at(2, 0, 0), -1)).toEqual(at(1, 2, 4));
  });

  it("rolls the day over when the clock passes the end of it", () => {
    expect(addHours(odd, at(1, 0, 0, 9), 1)).toEqual(at(1, 0, 1, 0));
    expect(addHours(odd, at(1, 0, 0, 0), -1)).toEqual({ year: 0, month: 2, day: 4, hour: 9 });
  });

  it("handles a jump of more than a day in one go", () => {
    expect(addHours(odd, at(1, 0, 0, 0), 25)).toEqual(at(1, 0, 2, 5));
  });

  it("orders two moments, by day and then by hour", () => {
    expect(compareDates(odd, at(1, 0, 0, 1), at(1, 0, 0, 2))).toBeLessThan(0);
    expect(compareDates(odd, at(2, 0, 0), at(1, 2, 4))).toBeGreaterThan(0);
    expect(compareDates(odd, at(1, 1, 0, 3), at(1, 1, 0, 3))).toBe(0);
  });
});

describe("weeks of any length", () => {
  it("cycles through however many weekdays there are", () => {
    expect(weekdayName(odd, at(1, 0, 0))).toBe("Ash");
    expect(weekdayName(odd, at(1, 0, 3))).toBe("Dusk");
    expect(weekdayName(odd, at(1, 0, 4))).toBe("Ash");
  });

  it("keeps cycling across the end of the year, since 16 isn't a multiple of 4", () => {
    // Day 16 of year 1 is absolute day 15 -> Dusk; the next day starts year 2.
    expect(weekdayName(odd, at(1, 2, 4))).toBe("Dusk");
    expect(weekdayName(odd, at(2, 0, 0))).toBe("Ash");
  });

  it("respects which weekday the calendar starts on", () => {
    const shifted = { ...odd, firstWeekday: 2 };
    expect(weekdayName(shifted, at(1, 0, 0))).toBe("Cinder");
  });

  it("doesn't fall over on dates before year 1", () => {
    // A negative day number must still land on a real weekday.
    for (const y of [0, -1, -5]) {
      const i = weekdayOf(odd, at(y, 0, 0));
      expect(i, `year ${y}`).toBeGreaterThanOrEqual(0);
      expect(i).toBeLessThan(odd.weekdays.length);
    }
  });

  it("lays out the whole week around a day, for the tracker", () => {
    const week = weekAround(odd, at(1, 0, 5));
    expect(week).toHaveLength(4);
    expect(week.map((d) => weekdayName(odd, d))).toEqual(["Ash", "Briar", "Cinder", "Dusk"]);
    expect(week[0]).toEqual(at(1, 0, 4));
    expect(week.some((d) => d.day === 5)).toBe(true);
  });

  it("has no weeks at all when the calendar names no weekdays", () => {
    const noWeeks = { ...odd, weekdays: [] };
    expect(weekdayOf(noWeeks, at(1, 0, 0))).toBeNull();
    expect(weekAround(noWeeks, at(1, 0, 3))).toEqual([at(1, 0, 3)]);
  });
});

describe("telling the time", () => {
  it("reads as a clock on a 24 hour day, because everyone can read one", () => {
    const earthish = { ...odd, hoursPerDay: 24 };
    expect(formatTime(earthish, at(1, 0, 0, 9))).toBe("09:00");
  });

  it("says which hour of how many on any other day length", () => {
    // Inventing a clock convention nobody agreed to would read as a bug.
    expect(formatTime(odd, at(1, 0, 0, 3))).toBe("Hour 4 of 10");
  });

  it("prefers the calendar's own names for parts of the day", () => {
    const named = { ...odd, dayParts: [{ name: "Dawn", from: 0 }, { name: "High Sun", from: 4 }, { name: "Dark", from: 8 }] };
    expect(formatTime(named, at(1, 0, 0, 0))).toBe("Dawn");
    expect(formatTime(named, at(1, 0, 0, 5))).toBe("High Sun");
    expect(formatTime(named, at(1, 0, 0, 9))).toBe("Dark");
  });

  it("counts the hours before the first named part as still being the last one", () => {
    // Small hours belong to the night that started yesterday evening.
    const named = { ...odd, dayParts: [{ name: "Morning", from: 2 }, { name: "Night", from: 7 }] };
    expect(dayPartOf(named, at(1, 0, 0, 0))).toBe("Night");
  });
});

describe("writing a date down", () => {
  it("reads the way somebody would say it", () => {
    expect(formatDate(odd, at(1482, 0, 2))).toBe("3rd of Longmonth, 1482 AR");
  });

  it("leaves the suffix off when the calendar has none", () => {
    expect(formatDate({ ...odd, yearSuffix: "" }, at(12, 2, 0))).toBe("1st of Shortmonth, 12");
  });

  it("drops the year where there's no room for it", () => {
    expect(formatDayAndMonth(odd, at(1482, 1, 0))).toBe("1st of Midwinter");
  });

  it("gets the awkward ordinals right", () => {
    expect([1, 2, 3, 4, 11, 12, 13, 21, 22, 23, 101, 111].map(ordinal))
      .toEqual(["1st", "2nd", "3rd", "4th", "11th", "12th", "13th", "21st", "22nd", "23rd", "101st", "111th"]);
  });
});

describe("how old somebody is", () => {
  it("counts whole years, the way a person says their age", () => {
    expect(ageOn(odd, at(1000, 0, 0), at(1030, 0, 0))).toBe(30);
  });

  it("waits for the birthday to come round again", () => {
    expect(ageOn(odd, at(1000, 2, 4), at(1030, 0, 0))).toBe(29);
    expect(ageOn(odd, at(1000, 2, 4), at(1030, 2, 3))).toBe(29);
    expect(ageOn(odd, at(1000, 2, 4), at(1030, 2, 4))).toBe(30);
  });

  it("is zero on the day you're born, not one", () => {
    expect(ageOn(odd, at(1000, 1, 0), at(1000, 1, 0))).toBe(0);
  });

  it("says nothing rather than a negative age for a date in the future", () => {
    // Almost always a mistyped year, and "-3" helps nobody work that out.
    expect(ageOn(odd, at(1050, 0, 0), at(1030, 0, 0))).toBeNull();
  });

  it("works across the year-1 boundary, for the very old", () => {
    expect(ageOn(odd, at(-5, 0, 0), at(5, 0, 0))).toBe(10);
  });

  it("counts plain days too", () => {
    expect(daysBetween(odd, at(1, 0, 0), at(2, 0, 0))).toBe(16);
    expect(daysBetween(odd, at(2, 0, 0), at(1, 0, 0))).toBe(-16);
  });
});

describe("dates that have wandered out of range", () => {
  it("pulls a day back inside a month that got shorter", () => {
    // Editing Midwinter down to one day must not strand everyone on its 9th.
    expect(normalize(odd, { year: 3, month: 1, day: 8, hour: 0 })).toEqual(at(3, 1, 0));
  });

  it("pulls a month back inside a calendar that lost some", () => {
    expect(normalize(odd, { year: 3, month: 11, day: 0, hour: 0 })).toEqual(at(3, 2, 0));
  });

  it("pulls the clock back inside a shorter day", () => {
    expect(normalize(odd, { year: 1, month: 0, day: 0, hour: 23 })).toEqual(at(1, 0, 0, 9));
  });

  it("fills in a date that is missing pieces entirely", () => {
    expect(normalize(odd, undefined)).toEqual(at(1, 0, 0, 0));
    expect(normalize(odd, {})).toEqual(at(1, 0, 0, 0));
  });
});

describe("calendars arriving from the database", () => {
  it("always has at least one month, so a date can exist on it", () => {
    const cal = sanitizeCalendar({ months: [] }, "c");
    expect(cal.months).toHaveLength(1);
    expect(daysInYear(cal)).toBeGreaterThan(0);
  });

  it("never has a zero-day or negative month", () => {
    const cal = sanitizeCalendar({ months: [{ name: "Void", days: 0 }, { name: "Worse", days: -4 }] }, "c");
    for (const m of cal.months) expect(m.days).toBeGreaterThanOrEqual(1);
  });

  it("never has a zero-hour day", () => {
    expect(sanitizeCalendar({ hoursPerDay: 0 }, "c").hoursPerDay).toBeGreaterThanOrEqual(1);
  });

  it("names anything that arrived nameless", () => {
    const cal = sanitizeCalendar({ months: [{ name: "  ", days: 5 }], weekdays: ["", "Briar"] }, "c");
    expect(cal.months[0].name).toBeTruthy();
    expect(cal.weekdays[0]).toBeTruthy();
  });

  it("keeps the first weekday inside the week", () => {
    expect(sanitizeCalendar({ weekdays: ["A", "B"], firstWeekday: 9 }, "c").firstWeekday).toBe(1);
    expect(sanitizeCalendar({ weekdays: [], firstWeekday: 9 }, "c").firstWeekday).toBe(0);
  });

  it("puts the parts of the day in order, whatever order they were typed in", () => {
    const cal = sanitizeCalendar({ hoursPerDay: 10, dayParts: [{ name: "Night", from: 8 }, { name: "Dawn", from: 0 }] }, "c");
    expect(cal.dayParts.map((p) => p.name)).toEqual(["Dawn", "Night"]);
  });

  it("takes the id it was asked for, not one from the data", () => {
    expect(sanitizeCalendar({ id: "spoofed" }, "real").id).toBe("real");
  });
});

describe("what a campaign stores", () => {
  it("survives nothing at all being saved yet", () => {
    expect(sanitizeState(null)).toEqual({ calendarId: null, date: { year: 1, month: 0, day: 0, hour: 0 } });
  });

  it("keeps a chosen calendar and date", () => {
    expect(sanitizeState({ calendarId: "c1", date: { year: 7, month: 2, day: 3, hour: 4 } }))
      .toEqual({ calendarId: "c1", date: { year: 7, month: 2, day: 3, hour: 4 } });
  });
});

describe("a birthday on a sheet", () => {
  it("reads one that was saved properly", () => {
    expect(parseBirthday({ calendarId: "c1", year: 1450, month: 2, day: 3 }))
      .toEqual({ calendarId: "c1", year: 1450, month: 2, day: 3 });
  });

  it("reads one that came back as text", () => {
    expect(parseBirthday('{"calendarId":"c1","year":1450,"month":2,"day":3}')?.year).toBe(1450);
  });

  it("leaves prose alone instead of mangling it into a date", () => {
    // Sheets written before calendars existed say things like "3rd of
    // Frostfall" or "late summer, nobody wrote it down". That is still the
    // answer to the question, so it stays as it is.
    expect(parseBirthday("3rd of Frostfall")).toBeNull();
    expect(parseBirthday("")).toBeNull();
    expect(parseBirthday(null)).toBeNull();
  });

  it("refuses a date with no calendar attached, which could mean anything", () => {
    expect(parseBirthday({ year: 1450, month: 2, day: 3 })).toBeNull();
    expect(parseBirthday('{"calendarId":"","year":1}')).toBeNull();
  });

  it("doesn't throw on text that only looks like it might be JSON", () => {
    expect(parseBirthday("{not json at all")).toBeNull();
  });
});

describe("translating the stored row", () => {
  const row = {
    id: "r1",
    name: "Harptos",
    monthNames: ["Hammer", "Alturiak", "Ches"],
    daysPerMonth: [30, 30, 30],
    weekDayNames: ["First", "Second"],
    currentYear: 1492,
    currentMonth: 1,
    currentDay: 5,
    currentHour: 9,
    hoursPerDay: 24,
    dayParts: [],
    firstWeekday: 0,
    yearSuffix: "DR",
  };

  it("joins the two parallel arrays back into months", () => {
    const cal = calendarFromRow(row);
    expect(cal.months).toEqual([
      { name: "Hammer", days: 30 }, { name: "Alturiak", days: 30 }, { name: "Ches", days: 30 },
    ]);
  });

  it("copes with the arrays being different lengths", () => {
    // A real state a row can be in, and the names list winning silently
    // would quietly delete months somebody set the length of.
    const cal = calendarFromRow({ ...row, monthNames: ["Hammer"], daysPerMonth: [30, 12, 7] });
    expect(cal.months).toHaveLength(3);
    expect(cal.months[1].days).toBe(12);
    expect(cal.months[1].name).toBeTruthy();
  });

  it("reads the day from 1 and the month from 0, as stored", () => {
    const cal = calendarFromRow(row);
    expect(dateFromRow(cal, row)).toEqual({ year: 1492, month: 1, day: 4, hour: 9 });
  });

  it("fills in the columns older rows don't have yet", () => {
    const old = { id: "r2", name: "Old", monthNames: ["M"], daysPerMonth: [20], weekDayNames: [], yearSuffix: null };
    const cal = calendarFromRow(old);
    expect(cal.hoursPerDay).toBe(24);
    expect(cal.dayParts).toEqual([]);
    expect(dateFromRow(cal, old)).toEqual({ year: 1, month: 0, day: 0, hour: 0 });
  });

  it("round-trips a calendar back out to columns", () => {
    const cal = calendarFromRow(row);
    const back = calendarFromRow({ ...(rowFromCalendar(cal) as any), id: "r1" });
    expect(back).toEqual(cal);
  });

  it("round-trips a date back out to columns", () => {
    const cal = calendarFromRow(row);
    const date = { year: 1492, month: 2, day: 0, hour: 3 };
    expect(dateFromRow(cal, { ...row, ...(rowFromDate(date) as any) })).toEqual(date);
  });
});

describe("turning an old birthday field into a date picker", () => {
  it("converts one nobody has filled in", () => {
    expect(shouldBecomeDateField("")).toBe(true);
    expect(shouldBecomeDateField("   ")).toBe(true);
    expect(shouldBecomeDateField(null)).toBe(true);
    expect(shouldBecomeDateField(undefined)).toBe(true);
  });

  it("converts one that is already a date", () => {
    expect(shouldBecomeDateField('{"calendarId":"c1","year":1450,"month":2,"day":3}')).toBe(true);
  });

  it("leaves prose alone", () => {
    // "late summer, nobody wrote it down" is a better answer than any date,
    // and a grid cannot hold it. Converting would throw it away.
    expect(shouldBecomeDateField("3rd of Frostfall")).toBe(false);
    expect(shouldBecomeDateField("late summer, nobody wrote it down")).toBe(false);
    expect(shouldBecomeDateField("unknown")).toBe(false);
  });

  it("leaves text that only looks like a date alone", () => {
    expect(shouldBecomeDateField('{"year":1450}')).toBe(false);
    expect(shouldBecomeDateField("{not json")).toBe(false);
  });
});

/**
 * Two calendars, one "now".
 *
 * The thing that would make this feature useless: switching calendars and
 * landing on whatever date that calendar happened to be left on last time,
 * so the table loses a day — or, with a thousand-year-old elf's calendar, a
 * century. A real date is the shared reference because it's the one
 * everybody at the table already has.
 */
describe("keeping two calendars in step", () => {
  /** 16 days a year, 10 hour days, pinned to a real new year. */
  const a: GameCalendar = { ...odd, anchorIso: "2000-01-01", anchorDate: at(1, 0, 0) };
  /** 24 hour days, 20 days a year, pinned to the same morning. */
  const b: GameCalendar = {
    id: "b", name: "Other", months: [{ name: "Alpha", days: 20 }], weekdays: [],
    hoursPerDay: 24, dayParts: [], yearSuffix: "", firstWeekday: 0,
    anchorIso: "2000-01-01", anchorDate: { year: 500, month: 0, day: 0, hour: 0 },
  };

  it("puts the anchor date itself at the anchor day", () => {
    expect(instantOf(a, at(1, 0, 0))).toBe(isoToDay("2000-01-01"));
  });

  it("round-trips a date through the clock and back", () => {
    for (const d of [at(1, 0, 0), at(1, 1, 0, 5), at(47, 2, 4, 9), at(-3, 0, 2)]) {
      expect(dateAtInstant(a, instantOf(a, d)), JSON.stringify(d)).toEqual(d);
    }
  });

  it("lands on the same morning when you switch calendars", () => {
    // Both are pinned to 2000-01-01, so their anchor dates are the same day.
    expect(convert(a, at(1, 0, 0), b)).toEqual({ year: 500, month: 0, day: 0, hour: 0 });
    expect(convert(b, { year: 500, month: 0, day: 0, hour: 0 }, a)).toEqual(at(1, 0, 0));
  });

  it("keeps the same number of days between the two readings", () => {
    const start = at(1, 0, 0);
    const later = addDays(a, start, 37);
    const there = convert(a, later, b);
    expect(daysBetween(b, convert(a, start, b), there)).toBe(37);
  });

  it("translates the time of day as a share of it, not as an hour count", () => {
    // Hour 5 of 10 is halfway through the day, which on a 24 hour day is
    // noon — not five in the morning.
    expect(convert(a, at(1, 0, 0, 5), b).hour).toBe(12);
    expect(convert(b, { year: 500, month: 0, day: 0, hour: 12 }, a).hour).toBe(5);
  });

  it("survives a round trip through the awkward fractions", () => {
    // 9/24 and 7/10 don't land exactly in binary, and a day slipping
    // backwards at the boundary is exactly how this would break.
    for (let hour = 0; hour < a.hoursPerDay; hour++) {
      const there = convert(a, at(9, 2, 3, hour), b);
      expect(convert(b, there, a), `hour ${hour}`).toEqual(at(9, 2, 3, hour));
    }
  });

  it("agrees across a whole year of days", () => {
    let day = at(1, 0, 0);
    for (let i = 0; i < 40; i++) {
      expect(convert(b, convert(a, day, b), a), `day ${i}`).toEqual(day);
      day = addDays(a, day, 1);
    }
  });

  it("lets two calendars be pinned to different real dates", () => {
    // Somebody's second calendar starts its year 1 a decade later.
    const late = { ...b, anchorIso: "2010-01-01" };
    const shift = isoToDay("2010-01-01") - isoToDay("2000-01-01");
    expect(convert(a, at(1, 0, 0), late))
      .toEqual(dateFromAbsoluteDay(late, absoluteDay(late, late.anchorDate) - shift, 0));
  });

  it("says what real date a game date falls on", () => {
    expect(realDateOf(a, at(1, 0, 0))).toBe("2000-01-01");
    expect(realDateOf(a, addDays(a, at(1, 0, 0), 31))).toBe("2000-02-01");
  });
});

describe("real dates", () => {
  it("round-trips through the day number", () => {
    for (const iso of ["1970-01-01", "2000-01-01", "2026-12-03", "1899-12-31", "2400-02-29"]) {
      expect(dayToIso(isoToDay(iso)), iso).toBe(iso);
    }
  });

  it("counts from the epoch", () => {
    expect(isoToDay("1970-01-01")).toBe(0);
    expect(isoToDay("1970-01-02")).toBe(1);
    expect(isoToDay("1969-12-31")).toBe(-1);
  });

  it("doesn't drag an early year into the 1900s", () => {
    // Date.UTC(50, ...) means 1950, which would quietly move an anchor
    // somebody typed as year 50 by nineteen centuries.
    expect(dayToIso(isoToDay("0050-06-15"))).toBe("0050-06-15");
  });

  it("falls back to the shared default rather than NaN", () => {
    for (const bad of ["", "not a date", "2026-13-99x", null, 7]) {
      expect(cleanIso(bad as any), String(bad)).toBe("2000-01-01");
    }
    expect(cleanIso("2026-12-03")).toBe("2026-12-03");
  });

  it("leaves two unpinned calendars agreeing with each other", () => {
    const one = starterCalendar("one");
    const two = { ...starterCalendar("two"), months: [{ name: "Only", days: 7 }] };
    expect(convert(one, { year: 1, month: 0, day: 0, hour: 0 }, two))
      .toEqual({ year: 1, month: 0, day: 0, hour: 0 });
  });
});

/**
 * Putting events on a calendar.
 *
 * The two that matter: a one-off stays on the morning it was set even after
 * the GM switches calendars, and a yearly one comes round on ITS calendar's
 * anniversary rather than on whatever date happens to share a number on
 * whichever calendar you're looking at.
 */
describe("events on a calendar", () => {
  const home: GameCalendar = { ...odd, anchorIso: "2000-01-01", anchorDate: at(1, 0, 0) };
  const other: GameCalendar = {
    id: "other", name: "Other", months: [{ name: "Alpha", days: 7 }, { name: "Beta", days: 7 }],
    weekdays: [], hoursPerDay: 24, dayParts: [], yearSuffix: "", firstWeekday: 0,
    anchorIso: "2000-01-01", anchorDate: { year: 100, month: 0, day: 0, hour: 0 },
  };
  const lookup = (id: string | null | undefined) =>
    id === "home" ? home : id === "other" ? other : undefined;

  /** Midwinter (the one-day month) of year 3 on `home`. */
  const midwinter = instantOf(home, at(3, 1, 0));
  const festival = { id: "f", instant: midwinter, calendarId: "home", yearly: true };
  const oneOff = { id: "o", instant: midwinter, calendarId: "home", yearly: false };

  it("shows a one-off once, on its own day", () => {
    const found = occurrences(oneOff, home, dayOf(home, at(1, 0, 0)), dayOf(home, at(9, 0, 0)));
    expect(found).toHaveLength(1);
    expect(found[0].day).toBe(Math.floor(midwinter));
  });

  it("leaves a one-off out when it's outside the window", () => {
    expect(occurrences(oneOff, home, dayOf(home, at(5, 0, 0)), dayOf(home, at(9, 0, 0)))).toHaveLength(0);
  });

  it("brings a yearly one round once a year", () => {
    const found = occurrences(festival, home, dayOf(home, at(1, 0, 0)), dayOf(home, at(6, 2, 4)));
    expect(found).toHaveLength(6); // years 1 through 6
    for (const { day } of found) {
      expect(dateAtInstant(home, day)).toMatchObject({ month: 1, day: 0 });
    }
  });

  it("keeps a yearly one on its own calendar's anniversary when read off another", () => {
    // 16 days a year here, 14 there: the numbers never line up, so a naive
    // month/day match would scatter it.
    const found = occurrences(festival, home, dayOf(home, at(1, 0, 0)), dayOf(home, at(4, 0, 0)));
    for (const { day } of found) {
      expect(dateAtInstant(home, day).month).toBe(1);
      // And the same day read on the other calendar is the same morning.
      expect(dayOf(other, dateAtInstant(other, day))).toBe(day);
    }
  });

  it("doesn't repeat an event whose calendar has gone", () => {
    // Showing it every year on a date nobody chose is worse than showing it
    // once on the day it was actually set.
    const orphan = { id: "x", instant: midwinter, calendarId: "deleted", yearly: true };
    const found = occurrences(orphan, lookup("deleted"), dayOf(home, at(1, 0, 0)), dayOf(home, at(9, 0, 0)));
    expect(found).toHaveLength(1);
    expect(found[0].day).toBe(Math.floor(midwinter));
  });

  it("stops rather than looping forever on a silly range", () => {
    const tiny = { ...home, months: [{ name: "Only", days: 1 }] };
    const yearly = { id: "y", instant: instantOf(tiny, { year: 1, month: 0, day: 0, hour: 0 }), calendarId: "home", yearly: true };
    expect(occurrences(yearly, tiny, -100000, 100000).length).toBeLessThanOrEqual(500);
  });

  it("sorts what's happening by when", () => {
    const later = { id: "l", instant: midwinter + 5, calendarId: "home", yearly: false };
    const found = eventsBetween([later, oneOff], lookup, Math.floor(midwinter) - 1, Math.floor(midwinter) + 10);
    expect(found.map((f) => f.event.id)).toEqual(["o", "l"]);
  });

  it("groups them by day for the grid", () => {
    const also = { id: "a", instant: midwinter, calendarId: "home", yearly: false };
    const map = byDay(eventsBetween([oneOff, also], lookup, Math.floor(midwinter), Math.floor(midwinter)));
    expect(map.get(Math.floor(midwinter))?.map((e) => e.id).sort()).toEqual(["a", "o"]);
  });

  it("puts a birthday on the right morning every year", () => {
    // The thing this is really for: a sheet says 3rd of Shortmonth, 1000,
    // and it should come round on the 3rd of Shortmonth for ever after.
    const born = { id: "b", instant: instantOf(home, { year: 1000, month: 2, day: 2, hour: 0 }), calendarId: "home", yearly: true };
    const found = occurrences(born, home, dayOf(home, at(1030, 0, 0)), dayOf(home, at(1032, 2, 4)));
    expect(found.length).toBeGreaterThanOrEqual(2);
    for (const { day } of found) {
      expect(dateAtInstant(home, day)).toMatchObject({ month: 2, day: 2 });
    }
  });
});

describe("what a player is allowed to see", () => {
  const rows = [
    { id: "a", gmOnly: false, title: "Harvest Festival" },
    { id: "b", gmOnly: true, title: "The cult meets" },
    { id: "c", gmOnly: null as any, title: "Market day" },
  ];

  it("gives the GM everything", () => {
    expect(visibleEvents(rows, true).map((r) => r.id)).toEqual(["a", "b", "c"]);
  });

  it("drops the GM's own notes for a player, rather than flagging them", () => {
    // Sent with a flag, it only takes one careless render. Not sent, it
    // cannot leak at all.
    const seen = visibleEvents(rows, false);
    expect(seen.map((r) => r.id)).toEqual(["a", "c"]);
    expect(JSON.stringify(seen)).not.toContain("cult");
  });

  it("doesn't hide an event whose flag was never set", () => {
    expect(visibleEvents(rows, false).some((r) => r.id === "c")).toBe(true);
  });

  it("hands back a copy, so filtering can't edit the list it was given", () => {
    const original = [...rows];
    visibleEvents(rows, true).pop();
    expect(rows).toEqual(original);
  });
});

/**
 * The real calendar, as one of the faces.
 *
 * It is the reference every other calendar gets pinned to, so it has to be
 * right rather than nearly right. The tests here check it against what a
 * browser's own Date says, because "I worked out the arithmetic and it
 * looked fine" is exactly how a calendar ends up a day out in 2100.
 */
describe("the Earth calendar", () => {
  const g = gregorianCalendar("g");
  /** The same date, read by the thing that already knows. */
  const real = (iso: string) => new Date(`${iso}T00:00:00Z`);

  it("has twelve months, January to December", () => {
    expect(g.months.map((m) => m.name)).toEqual([
      "January", "February", "March", "April", "May", "June",
      "July", "August", "September", "October", "November", "December",
    ]);
    expect(daysInYear(g)).toBe(365);
  });

  it("knows which years are longer", () => {
    for (const [year, leap] of [[1999, false], [2000, true], [2004, true], [1900, false], [2100, false], [2400, true]] as const) {
      expect(isLeapYear(g, year), String(year)).toBe(leap);
    }
    expect(daysInMonth(g, 1, 2024)).toBe(29);
    expect(daysInMonth(g, 1, 2023)).toBe(28);
    expect(daysInYear(g, 2024)).toBe(366);
  });

  it("agrees with a real date, across leap years and centuries", () => {
    const check = (iso: string) => {
      const d = real(iso);
      const mine = { year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate() - 1, hour: 0 };
      expect(realDateOf(g, mine), iso).toBe(iso);
    };
    for (const iso of [
      "1970-01-01", "1999-12-31", "2000-01-01", "2000-02-29", "2001-03-01",
      "2024-02-29", "2026-12-03", "2100-03-01", "2400-02-29", "1900-03-01",
    ]) check(iso);
  });

  it("says the right day of the week", () => {
    for (const iso of ["1970-01-01", "2000-01-01", "2024-02-29", "2026-12-03", "2100-03-01"]) {
      const d = real(iso);
      const mine = { year: d.getUTCFullYear(), month: d.getUTCMonth(), day: d.getUTCDate() - 1, hour: 0 };
      expect(weekdayName(g, mine), iso).toBe(GREGORIAN_WEEKDAYS[d.getUTCDay()]);
    }
  });

  it("counts the days between two real dates the way the calendar does", () => {
    const from = { year: 2024, month: 0, day: 0, hour: 0 };
    const to = { year: 2025, month: 0, day: 0, hour: 0 };
    expect(daysBetween(g, from, to)).toBe(366); // 2024 is a leap year
  });

  it("round-trips every day of a leap February", () => {
    for (let day = 0; day < 29; day++) {
      const date = { year: 2024, month: 1, day, hour: 0 };
      expect(dateFromAbsoluteDay(g, absoluteDay(g, date)), `day ${day + 1}`).toEqual(date);
    }
  });

  it("round-trips across the 1900 and 2000 century rules", () => {
    for (const year of [1899, 1900, 1901, 1999, 2000, 2001, 2099, 2100, 2101]) {
      for (const month of [0, 1, 2, 11]) {
        const date = { year, month, day: 0, hour: 0 };
        expect(dateFromAbsoluteDay(g, absoluteDay(g, date)), `${year}-${month}`).toEqual(date);
      }
    }
  });

  it("lets a fantasy calendar be pinned to a real date", () => {
    // The thing the whole feature is for: "the 3rd of January 2012 is the
    // 8th of Longmonth, year 814" and every conversion follows.
    const pinned = { year: 814, month: 0, day: 7, hour: 0 };
    const fantasy: GameCalendar = { ...odd, anchorIso: "2012-01-03", anchorDate: pinned };
    expect(convert(g, { year: 2012, month: 0, day: 2, hour: 0 }, fantasy)).toEqual(pinned);
    // And a day later on each is still a day later on the other.
    expect(convert(g, { year: 2012, month: 0, day: 3, hour: 0 }, fantasy))
      .toEqual(addDays(fantasy, pinned, 1));
    // Including across a leap day on the real side, which the fantasy
    // calendar knows nothing about and must not be confused by.
    expect(daysBetween(fantasy,
      convert(g, { year: 2012, month: 1, day: 27, hour: 0 }, fantasy),
      convert(g, { year: 2012, month: 2, day: 0, hour: 0 }, fantasy))).toBe(2);
  });
});

describe("American holidays", () => {
  const g = gregorianCalendar("g");
  const on = (year: number, name: string) => {
    const hit = holidaysInYear(g, year).find((h) => h.name === name);
    return hit ? realDateOf(g, hit.date) : null;
  };

  it("puts the fixed ones on their date", () => {
    expect(on(2026, "New Year's Day")).toBe("2026-01-01");
    expect(on(2026, "Independence Day")).toBe("2026-07-04");
    expect(on(2026, "Juneteenth")).toBe("2026-06-19");
    expect(on(2026, "Halloween")).toBe("2026-10-31");
    expect(on(2026, "Veterans Day")).toBe("2026-11-11");
    expect(on(2026, "Christmas Day")).toBe("2026-12-25");
    expect(on(2026, "New Year's Eve")).toBe("2026-12-31");
  });

  it("works out the moving ones", () => {
    // Checked against the real 2026 dates.
    expect(on(2026, "Martin Luther King Jr. Day")).toBe("2026-01-19");
    expect(on(2026, "Presidents' Day")).toBe("2026-02-16");
    expect(on(2026, "Memorial Day")).toBe("2026-05-25");
    expect(on(2026, "Labor Day")).toBe("2026-09-07");
    expect(on(2026, "Thanksgiving")).toBe("2026-11-26");
  });

  it("gets the moving ones right in a different year too", () => {
    expect(on(2024, "Thanksgiving")).toBe("2024-11-28");
    expect(on(2024, "Memorial Day")).toBe("2024-05-27");
    expect(on(2025, "Thanksgiving")).toBe("2025-11-27");
    expect(on(2025, "Labor Day")).toBe("2025-09-01");
  });

  it("always lands a 'last Monday' inside its own month", () => {
    for (let year = 2020; year <= 2040; year++) {
      const iso = on(year, "Memorial Day")!;
      const d = new Date(`${iso}T00:00:00Z`);
      expect(d.getUTCMonth(), iso).toBe(4);
      expect(d.getUTCDay(), iso).toBe(1);
      expect(d.getUTCDate(), iso).toBeGreaterThan(24);
    }
  });

  it("always lands a 'fourth Thursday' on a Thursday", () => {
    for (let year = 2020; year <= 2040; year++) {
      const d = new Date(`${on(year, "Thanksgiving")}T00:00:00Z`);
      expect(d.getUTCDay(), String(year)).toBe(4);
      expect(d.getUTCDate()).toBeGreaterThanOrEqual(22);
      expect(d.getUTCDate()).toBeLessThanOrEqual(28);
    }
  });

  it("gives nothing rather than spilling into the next month", () => {
    // There is no fifth Monday in most Februaries, and quietly answering
    // "the 3rd of March" would be worse than answering nothing.
    expect(holidayDay(g, { name: "Nope", month: 1, weekday: 1, nth: 5 }, 2026)).toBeNull();
    expect(holidayDay(g, { name: "Nope", month: 0, day: 60 }, 2026)).toBeNull();
  });

  it("shows up as events on the days it should", () => {
    const from = dayOf(g, { year: 2026, month: 10, day: 0, hour: 0 });
    const to = from + 29;
    const found = holidayEvents(g, from, to);
    expect(found.map((f) => f.title)).toEqual(["Veterans Day", "Thanksgiving"]);
  });

  it("brings its holidays with it when the calendar is copied", () => {
    // They live on the calendar, not in an events table, so there is never
    // a second copy to keep in step.
    const copy = sanitizeCalendar(JSON.parse(JSON.stringify(g)), "copy");
    expect(copy.holidays).toHaveLength(US_HOLIDAYS.length);
    expect(copy.leap).toEqual(g.leap);
  });

  it("drops a leap rule that would divide by nothing", () => {
    expect(sanitizeCalendar({ leap: { month: 1, every: 0 } }, "x").leap).toBeNull();
    expect(sanitizeCalendar({ leap: { month: 1, every: -4 } }, "x").leap).toBeNull();
  });
});

/**
 * Minutes, which only started mattering when combat began moving the clock.
 *
 * Six seconds a turn means twenty turns is two minutes. An hour-granular
 * display would say nothing had happened for the whole fight, which reads
 * as the feature being broken rather than as the clock being coarse.
 */
describe("the time of day, to the minute", () => {
  const g = gregorianCalendar("g");
  const noon = instantOf(g, { year: 2026, month: 0, day: 0, hour: 12 });

  it("reads the clock off the instant", () => {
    expect(timeOfDay(g, noon)).toEqual({ hour: 12, minute: 0 });
    expect(formatClock(g, noon)).toBe("12:00");
  });

  it("moves six seconds at a time without losing them", () => {
    let at = noon;
    for (let i = 0; i < 10; i++) at = afterTurns(at, 1);
    expect(formatClock(g, at)).toBe("12:01");
  });

  it("comes back to where it started when the turns are stepped back", () => {
    let at = noon;
    for (let i = 0; i < 37; i++) at = afterTurns(at, 1);
    for (let i = 0; i < 37; i++) at = afterTurns(at, -1);
    expect(formatClock(g, at)).toBe("12:00");
    expect(dateAtInstant(g, at)).toEqual({ year: 2026, month: 0, day: 0, hour: 12 });
  });

  it("rolls the day over when the clock passes midnight", () => {
    const lateOn = instantOf(g, { year: 2026, month: 0, day: 0, hour: 23 });
    const past = afterMinutes(lateOn, 61, g);
    expect(dateAtInstant(g, past)).toMatchObject({ year: 2026, month: 0, day: 1, hour: 0 });
    expect(formatClock(g, past)).toBe("00:01");
  });

  it("works before the epoch too", () => {
    const old = instantOf(g, { year: 1910, month: 5, day: 4, hour: 9 });
    expect(old).toBeLessThan(0);
    expect(formatClock(g, old)).toBe("09:00");
    expect(formatClock(g, afterMinutes(old, 45, g))).toBe("09:45");
  });

  it("says which hour of how many on a calendar that isn't Earth's", () => {
    const ten = { ...odd, anchorIso: "2000-01-01", anchorDate: at(1, 0, 0) };
    const when = instantOf(ten, at(1, 0, 0, 3));
    expect(formatClock(ten, when)).toBe("4:00 of 10");
  });

  it("adds hours without disturbing the minutes", () => {
    const quarterPast = afterMinutes(noon, 15, g);
    expect(formatClock(g, afterHours(quarterPast, 3, g))).toBe("15:15");
    expect(formatClock(g, afterHours(quarterPast, -3, g))).toBe("09:15");
  });
});
