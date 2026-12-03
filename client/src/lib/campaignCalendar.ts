/**
 * The campaign's calendars, live.
 *
 * One hook everything calendar-shaped reads from: the tracker along the top,
 * the editor, and the birthday picker on a character sheet. They all need the
 * same three things — which calendars exist, which one the table is keeping
 * time on, and what the date is — and they all need them to change the moment
 * the GM changes them, on everybody's screen, without anyone refreshing.
 *
 * The date lives on the calendar row rather than on the campaign, so each
 * calendar remembers where it was. Switching to a second calendar and back
 * lands you where you left off on the first instead of resetting it.
 */
import { useCallback, useEffect, useMemo } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { gameWs } from "@/lib/api";
import {
  type CalendarRow, type GameCalendar, type GameDate,
  calendarFromRow, dateAtInstant, dateFromRow, instantOf, rowFromCalendar, rowFromDate, starterCalendar,
} from "@shared/calendar";

async function send(url: string, options?: RequestInit) {
  const res = await fetch(url, {
    ...options,
    headers: { "Content-Type": "application/json", ...options?.headers },
    credentials: "include",
  });
  if (!res.ok) throw new Error((await res.text()) || res.statusText);
  return res.status === 204 ? null : res.json();
}

const calendarsKey = (campaignId: string | undefined) => ["campaign-calendars", campaignId];

/** Which other campaigns of this GM's have calendars worth copying. */
export interface ImportableCalendars {
  campaignId: string;
  campaignName: string;
  calendars: { id: string; name: string }[];
}

/**
 * Every message that means the calendars changed.
 *
 * Listed out rather than matched loosely, so a new unrelated message type
 * can't quietly start refetching calendars on every tick of something else.
 */
const CALENDAR_EVENTS = new Set([
  "world_calendar_created",
  "world_calendar_updated",
  "world_calendar_deleted",
  "calendar_active_changed",
  "calendar_clock_changed",
]);

export function useCampaignCalendars(campaignId: string | undefined) {
  const qc = useQueryClient();

  const { data: rows = [], isLoading } = useQuery<CalendarRow[]>({
    queryKey: calendarsKey(campaignId),
    queryFn: () => send(`/api/campaigns/${campaignId}/calendars`),
    enabled: !!campaignId,
  });

  const { data: campaign } = useQuery<{ activeCalendarId?: string | null; calendarInstant?: number | null }>({
    queryKey: [`/api/campaigns/${campaignId}`],
    enabled: !!campaignId,
  });

  /**
   * The GM moves the date; everyone else finds out here. No refresh, no poll.
   *
   * Two things happen on every calendar message, and the order matters.
   *
   * First, when the message carries the new clock, it goes straight into the
   * cache. That is what makes it instant: the screen changes on the message
   * itself, with no round trip to wait for, which is the difference between
   * "it updated" and "it updated a moment later" when a GM is stepping
   * through combat six seconds at a time.
   *
   * Then both queries are invalidated — not just the one that obviously
   * changed. Which key holds a given fact has moved twice while this was
   * being built (the date used to live on the calendar row and now lives on
   * the campaign), and each time, one message type was left invalidating the
   * wrong half and the screen sat there looking stale. Refetching both costs
   * two small requests on an event that happens when a person presses a
   * button, and it cannot be wrong.
   */
  useEffect(() => {
    if (!campaignId) return;
    const key = `/api/campaigns/${campaignId}`;
    const off = gameWs.onMessage((msg: any) => {
      if (!msg || !CALENDAR_EVENTS.has(msg.type)) return;
      if (msg.type === "calendar_clock_changed" && typeof msg.instant === "number") {
        qc.setQueryData([key], (old: any) => (old ? { ...old, calendarInstant: msg.instant } : old));
      }
      if (msg.type === "calendar_active_changed" && "calendarId" in msg) {
        qc.setQueryData([key], (old: any) => (old ? { ...old, activeCalendarId: msg.calendarId } : old));
      }
      qc.invalidateQueries({ queryKey: calendarsKey(campaignId) });
      qc.invalidateQueries({ queryKey: [key] });
    });
    return () => { off?.(); };
  }, [campaignId, qc]);

  const calendars = useMemo(() => rows.map(calendarFromRow), [rows]);

  const activeId = campaign?.activeCalendarId ?? null;
  // Falling back to the first calendar matters: a GM who has made exactly one
  // calendar has obviously chosen it, and making them also press "use this
  // one" before anything appears reads as the feature being broken.
  const active = useMemo(
    () => calendars.find((c) => c.id === activeId) ?? calendars[0] ?? null,
    [calendars, activeId],
  );
  const activeRow = useMemo(
    () => rows.find((r) => r.id === active?.id) ?? null,
    [rows, active],
  );
  /**
   * One clock, read through whichever calendar is in use.
   *
   * The per-calendar current* columns are still written so anything else
   * reading a calendar row keeps working, but they are not the truth: a
   * campaign that has never had its clock set falls back to them once, and
   * from then on the shared instant is what everybody reads. That is what
   * makes switching calendars land on the same morning instead of on
   * whatever date that calendar was last left on.
   */
  const instant = campaign?.calendarInstant ?? null;
  const date: GameDate | null = useMemo(() => {
    if (!active) return null;
    if (instant !== null && Number.isFinite(instant)) return dateAtInstant(active, instant);
    return activeRow ? dateFromRow(active, activeRow) : null;
  }, [active, activeRow, instant]);

  const patch = useMutation({
    mutationFn: ({ id, body }: { id: string; body: Record<string, unknown> }) =>
      send(`/api/campaigns/${campaignId}/calendars/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: calendarsKey(campaignId) }),
  });

  const create = useMutation({
    mutationFn: (name: string) =>
      send(`/api/campaigns/${campaignId}/calendars`, {
        method: "POST",
        body: JSON.stringify({ ...rowFromCalendar(starterCalendar("new", name)), ...rowFromDate({ year: 1, month: 0, day: 0, hour: 0 }) }),
      }),
    onSuccess: () => qc.invalidateQueries({ queryKey: calendarsKey(campaignId) }),
  });

  const remove = useMutation({
    mutationFn: (id: string) => send(`/api/campaigns/${campaignId}/calendars/${id}`, { method: "DELETE" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: calendarsKey(campaignId) });
      qc.invalidateQueries({ queryKey: [`/api/campaigns/${campaignId}`] });
    },
  });

  const choose = useMutation({
    mutationFn: (id: string | null) =>
      send(`/api/campaigns/${campaignId}/active-calendar`, { method: "PUT", body: JSON.stringify({ calendarId: id }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [`/api/campaigns/${campaignId}`] }),
  });

  const addEarth = useMutation({
    mutationFn: () => send(`/api/campaigns/${campaignId}/calendars/earth`, { method: "POST" }),
    onSuccess: () => {
      qc.invalidateQueries({ queryKey: calendarsKey(campaignId) });
      qc.invalidateQueries({ queryKey: [`/api/campaigns/${campaignId}`] });
    },
  });

  const importFrom = useMutation({
    mutationFn: (calendarId: string) =>
      send(`/api/campaigns/${campaignId}/calendars/import`, { method: "POST", body: JSON.stringify({ calendarId }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: calendarsKey(campaignId) }),
  });

  /** Save the shape of a calendar: months, weekdays, hours, the lot. */
  const saveCalendar = useCallback(
    (cal: GameCalendar) => patch.mutateAsync({ id: cal.id, body: rowFromCalendar(cal) }),
    [patch],
  );

  const setClock = useMutation({
    mutationFn: (value: number) =>
      send(`/api/campaigns/${campaignId}/calendar-clock`, { method: "PUT", body: JSON.stringify({ instant: value }) }),
    onSuccess: () => qc.invalidateQueries({ queryKey: [`/api/campaigns/${campaignId}`] }),
  });

  /**
   * Move the date.
   *
   * Writes the shared instant, which is what everyone reads, and the
   * calendar's own columns alongside it so a row read on its own still says
   * something sensible.
   */
  const saveDate = useCallback(
    async (calendarId: string, when: GameDate) => {
      const on = calendars.find((c) => c.id === calendarId);
      if (on) await setClock.mutateAsync(instantOf(on, when));
      await patch.mutateAsync({ id: calendarId, body: rowFromDate(when) });
    },
    [patch, setClock, calendars],
  );

  /**
   * Move the clock to an exact moment, minutes and all.
   *
   * saveDate goes through a GameDate, which only carries an hour, so it
   * rounds the minutes off — fine when the GM is deliberately setting an
   * hour, wrong for "let four hours pass" and very wrong for the six
   * seconds a combat turn adds.
   */
  const setInstant = useCallback(
    async (calendarId: string, to: number) => {
      await setClock.mutateAsync(to);
      const on = calendars.find((c) => c.id === calendarId);
      if (on) await patch.mutateAsync({ id: calendarId, body: rowFromDate(dateAtInstant(on, to)) });
    },
    [patch, setClock, calendars],
  );

  return {
    rows, calendars, active, date, activeId, instant, isLoading,
    saveCalendar, saveDate, setInstant,
    createCalendar: create.mutateAsync,
    deleteCalendar: remove.mutateAsync,
    chooseCalendar: choose.mutateAsync,
    importCalendar: importFrom.mutateAsync,
    addEarthCalendar: addEarth.mutateAsync,
    busy: patch.isPending || create.isPending || remove.isPending || choose.isPending || importFrom.isPending || setClock.isPending || addEarth.isPending,
  };
}

/** Only asked for when the import picker is actually open. */
export function useImportableCalendars(campaignId: string | undefined, enabled: boolean) {
  return useQuery<ImportableCalendars[]>({
    queryKey: ["campaign-calendars-importable", campaignId],
    queryFn: () => send(`/api/campaigns/${campaignId}/calendars/importable`),
    enabled: !!campaignId && enabled,
    staleTime: 30_000,
  });
}

// --------------------------------------------------------------------------- events

export interface CalEvent {
  id: string;
  calendarId: string | null;
  instant: number;
  title: string;
  body: string | null;
  noteId: string | null;
  color: string | null;
  gmOnly: boolean;
  yearly: boolean;
  /**
   * Worked out from a sheet rather than stored as a row, so it can't be
   * edited here and changing the sheet changes the calendar at once.
   */
  derived?: "birthday" | "holiday";
}

const eventsKey = (campaignId: string | undefined) => ["campaign-calendar-events", campaignId];

export function useCalendarEvents(campaignId: string | undefined) {
  const qc = useQueryClient();

  const { data: events = [] } = useQuery<CalEvent[]>({
    queryKey: eventsKey(campaignId),
    queryFn: () => send(`/api/campaigns/${campaignId}/calendar-events`),
    enabled: !!campaignId,
  });

  useEffect(() => {
    if (!campaignId) return;
    const off = gameWs.onMessage((msg: any) => {
      // Not just "events changed": deleting a calendar takes its holidays
      // and orphans the events written on it, and switching calendars
      // changes which ones are even showable. Same reasoning as above —
      // one small request on a button press, and it cannot be wrong.
      if (msg?.type === "calendar_events_changed" || CALENDAR_EVENTS.has(msg?.type)) {
        qc.invalidateQueries({ queryKey: eventsKey(campaignId) });
      }
    });
    return () => { off?.(); };
  }, [campaignId, qc]);

  const done = { onSuccess: () => qc.invalidateQueries({ queryKey: eventsKey(campaignId) }) };

  const add = useMutation({
    mutationFn: (body: Partial<CalEvent>) =>
      send(`/api/campaigns/${campaignId}/calendar-events`, { method: "POST", body: JSON.stringify(body) }),
    ...done,
  });
  const change = useMutation({
    mutationFn: ({ id, ...body }: Partial<CalEvent> & { id: string }) =>
      send(`/api/campaigns/${campaignId}/calendar-events/${id}`, { method: "PATCH", body: JSON.stringify(body) }),
    ...done,
  });
  const remove = useMutation({
    mutationFn: (id: string) =>
      send(`/api/campaigns/${campaignId}/calendar-events/${id}`, { method: "DELETE" }),
    ...done,
  });

  return {
    events,
    addEvent: add.mutateAsync,
    changeEvent: change.mutateAsync,
    removeEvent: remove.mutateAsync,
    savingEvent: add.isPending || change.isPending || remove.isPending,
  };
}
