import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { sameDayAt } from "./CalendarPanel";

// Going from midnight to dusk and back pushed the date a day forward each
// time. The GM is changing the time of the day they're on, not passing days.
describe("Dawn, Midday, Dusk and Midnight keep the date", () => {
  const day = 100; // the 8th, as a day count; 24 hours a day
  it("dusk then midnight stays on the same day", () => {
    const dusk = sameDayAt(day + 12 / 24, 18, 24);
    expect(dusk).toBeCloseTo(day + 18 / 24);
    const midnight = sameDayAt(dusk, 0, 24);
    expect(midnight).toBe(day);
    expect(sameDayAt(midnight, 18, 24)).toBeCloseTo(day + 18 / 24);
  });

  it("an earlier hour goes back within the day, not forward to tomorrow", () => {
    expect(sameDayAt(day + 20 / 24, 6, 24)).toBeCloseTo(day + 6 / 24);
  });

  it("the same hour again changes nothing", () => {
    expect(sameDayAt(day + 12 / 24, 12, 24)).toBeCloseTo(day + 12 / 24);
  });

  it("the buttons use it and no longer roll into tomorrow", () => {
    const src = readFileSync(resolve(__dirname, "CalendarPanel.tsx"), "utf8");
    expect(src).toMatch(/const toHour = \(hour: number\) => cal\.setInstant\(calendar\.id, sameDayAt\(at, hour, calendar\.hoursPerDay\)\);/);
    expect(src).not.toMatch(/want \+ 1/);
  });
});
