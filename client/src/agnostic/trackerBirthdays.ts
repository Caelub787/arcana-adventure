/**
 * Birthdays of whoever is on the player tracker, as calendar events.
 *
 * Worked out from the sheets rather than stored anywhere. A birthday is
 * already written on the sheet; copying it into an events table would mean
 * keeping two records in step, and the day somebody edits a sheet and the
 * calendar still shows the old date is the day the feature stops being
 * trusted. So it is read every time, and changing a sheet changes the
 * calendar at once.
 *
 * Only the pinned ones. The whole campaign's birthdays would bury the
 * calendar under NPCs nobody is playing; the tracker is already the GM's
 * answer to "who is at this table".
 */
import { useMemo } from "react";
import { useAgMaybe } from "@/agnostic/hooks";
import type { CalEvent } from "@/lib/campaignCalendar";
import { type GameCalendar, birthdayToDate, instantOf, parseBirthday } from "@shared/calendar";

export function useTrackerBirthdays(calendars: readonly GameCalendar[]): CalEvent[] {
  const ag = useAgMaybe();
  const version = ag?.state.version ?? 0;
  const calKey = calendars.map((c) => c.id).join(",");

  return useMemo(() => {
    if (!ag) return [];
    const pinned = ag.state.settings?.tracker?.pinned ?? [];
    if (!pinned.length) return [];
    const wanted = new Set(pinned);
    const out: CalEvent[] = [];

    for (const f of Array.from(ag.state.fields.values())) {
      if (f.key !== "birthday" || !wanted.has(f.noteId)) continue;
      const born = parseBirthday(f.value);
      if (!born) continue;
      // The calendar it was written on has to still be here. Without it the
      // numbers mean nothing, and guessing which calendar they belong to
      // would put somebody's birthday on a random day for ever.
      const on = calendars.find((c) => c.id === born.calendarId);
      if (!on) continue;
      const note = ag.state.notes.get(f.noteId);
      out.push({
        id: `birthday:${f.noteId}`,
        calendarId: on.id,
        instant: instantOf(on, birthdayToDate(born)),
        title: `${note?.name || "Someone"}'s birthday`,
        body: null,
        noteId: f.noteId,
        color: null,
        gmOnly: false,
        yearly: true,
        derived: "birthday",
      });
    }
    return out;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ag, version, calKey]);
}
