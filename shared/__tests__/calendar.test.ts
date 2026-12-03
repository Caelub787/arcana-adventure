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
