/**
 * What the real calendar is called.
 *
 * It went out as "Earth Calendar", which reads badly on a table playing
 * somewhere that hasn't got an Earth. Renaming it is three places that have
 * to agree: the calendar a new campaign is given, the button that adds one
 * to an old campaign, and the boot migration that renames the ones already
 * out there. Miss the last and the name only changes for campaigns started
 * after the deploy, which is the sort of thing nobody notices for months.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { GREGORIAN_NAME, PAST_GREGORIAN_NAMES, gregorianCalendar } from "../calendar";

const read = (p: string) => readFileSync(new URL(p, import.meta.url), "utf8");
const app = read("../../server/app.ts");
const routes = read("../../server/routes.ts");
const client = read("../../client/src/lib/campaignCalendar.ts");

describe("the name itself", () => {
  it("is what the calendar comes out called", () => {
    expect(gregorianCalendar("x").name).toBe(GREGORIAN_NAME);
    expect(GREGORIAN_NAME).toBe("Gregorian Calendar");
  });

  it("is not also listed as an old name", () => {
    expect(PAST_GREGORIAN_NAMES).not.toContain(GREGORIAN_NAME);
    expect(PAST_GREGORIAN_NAMES).toContain("Earth Calendar");
  });
});

describe("a campaign that gets one from now on", () => {
  it("is given the calendar under its own name, not one passed in", () => {
    // gregorianCalendar takes an override, and the seed used to pass one.
    // Passing a name here is how the default quietly stops mattering.
    const seed = /gregorianCalendar\((.*?)\)/.exec(routes)?.[1] ?? "";
    expect(seed, `routes.ts seeds with gregorianCalendar(${seed})`).not.toContain(",");
  });

  it("is reachable at the path the client asks for", () => {
    const asked = /calendars\/([a-z]+)`, \{ method: "POST" \}/.exec(client)?.[1];
    expect(asked, "the client stopped asking for a calendar").toBeTruthy();
    expect(routes).toContain(`/api/campaigns/:campaignId/calendars/${asked}"`);
  });
});

describe("campaigns that already have one", () => {
  const guard = /UPDATE world_calendars SET name[\s\S]*?`,/.exec(app)?.[0] ?? "";

  it("get it renamed on the next boot", () => {
    expect(guard, "server/app.ts has no rename for the calendar").toBeTruthy();
  });

  it("read both names off the shared constants, so they cannot drift", () => {
    // Spelling either name into the SQL by hand is how the migration ends up
    // renaming to something the code no longer calls it.
    expect(guard).toContain("sqlText(GREGORIAN_NAME)");
    expect(guard).toContain("PAST_GREGORIAN_NAMES.map(sqlText)");
  });

  it("leaves a calendar somebody built themselves alone", () => {
    // A GM is allowed to name their own twelve-month calendar whatever they
    // like. Only one that still looks like the one we handed out is touched.
    expect(guard).toMatch(/leap IS NOT NULL/);
    expect(guard).toMatch(/month_names @> /);
  });
});
