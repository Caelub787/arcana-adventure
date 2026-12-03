/**
 * The week along the top of the table.
 *
 * It took the spot the Soundscape button used to have, which is the right
 * trade: what day it is gets looked at constantly during play and the music
 * mixer gets opened once an evening.
 *
 * The time of day sits on the left, because during a session that is the
 * number that actually moves — combat creeps it six seconds at a time, and a
 * GM says "you travel until dusk" far more often than they change the date.
 * Hover it (or tap on a phone) and the controls come out: a quick hour or
 * day either way, the amounts a GM actually says out loud, and a box for
 * anything else. The rest of the bar is the week, with today picked out.
 *
 * On a phone there is no room for a week, so it is the day and the time and
 * nothing else.
 *
 * Everyone sees it. Only the GM can move it, and when they do it moves on
 * everybody's screen at once.
 */
import { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronDown } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { useCampaignCalendars } from "@/lib/campaignCalendar";
import { CalendarPanel } from "./CalendarPanel";
import {
  type GameCalendar, type Instant,
  absoluteDay, afterHours, afterMinutes, dayPartAt, formatClock,
  formatDate, formatDayAndMonth, instantOf, ordinal, weekAround,
} from "@shared/calendar";

/**
 * The jumps a GM actually says out loud.
 *
 * Not a tidy doubling series: these are "a few minutes while you argue",
 * "an hour of searching", "a short rest", "a night", "a week of travel".
 */
const JUMPS: { label: string; minutes: number }[] = [
  { label: "10 min", minutes: 10 },
  { label: "30 min", minutes: 30 },
  { label: "1 hr", minutes: 60 },
  { label: "4 hrs", minutes: 240 },
  { label: "8 hrs", minutes: 480 },
  { label: "1 day", minutes: 1440 },
  { label: "3 days", minutes: 4320 },
  { label: "1 week", minutes: 10080 },
];

export function CalendarTracker({ campaignId, isGM, hidden }: {
  campaignId: string | undefined;
  isGM: boolean;
  /** Spectator view: no chrome of any kind. */
  hidden?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const isMobile = useIsMobile();
  const { calendars, active, date, instant, setInstant } = useCampaignCalendars(campaignId);

  if (hidden || !campaignId) return null;

  // Nothing set up yet. A player has nothing to be told about this; the GM
  // gets a quiet way in rather than a banner nagging them to make one.
  if (!active || !date) {
    if (!isGM) return null;
    return (
      <>
        <div className="fixed top-[calc(0.75rem+var(--sa-t))] left-1/2 -translate-x-1/2 z-40 pointer-events-auto">
          <button
            type="button"
            onClick={() => setOpen(true)}
            className="chrome-frame chrome-btn flex items-center gap-2 h-9 px-3 rounded-md border border-stone-600/60 bg-stone-900/70 hover:bg-stone-800/90 hover:border-amber-500/60 backdrop-blur-sm shadow-lg text-sm text-white/70"
            data-testid="button-calendar-setup"
          >
            <CalendarDays className="h-4 w-4" />
            <span className="hidden sm:inline">Set up a calendar</span>
          </button>
        </div>
        {open && <CalendarPanel campaignId={campaignId} isGM={isGM} onClose={() => setOpen(false)} />}
      </>
    );
  }

  // The clock is read off the shared instant, not off the date, so the
  // minutes combat has been quietly adding are actually on screen.
  const at: Instant = instant ?? instantOf(active, date);
  const today = absoluteDay(active, date);
  const week = weekAround(active, date);
  const part = dayPartAt(active, at);
  const move = (to: Instant) => setInstant(active.id, to);

  return (
    <>
      <div
        className="fixed top-[calc(0.75rem+var(--sa-t))] left-1/2 -translate-x-1/2 z-40 pointer-events-auto"
        data-testid="calendar-tracker"
      >
        <div className="chrome-frame flex items-stretch rounded-md border border-stone-600/60 bg-stone-900/70 backdrop-blur-sm shadow-lg overflow-hidden">
          <TimeCorner cal={active} at={at} part={part} isGM={isGM} onMove={move} />

          {isMobile || week.length <= 1 ? (
            <button
              type="button"
              onClick={() => setOpen(true)}
              className="flex items-center gap-2 px-3 text-sm hover:bg-stone-800/60"
              data-testid="calendar-tracker-today"
            >
              <CalendarDays className="h-4 w-4 text-amber-400 shrink-0" />
              <span className="font-medium text-amber-100">{formatDayAndMonth(active, date)}</span>
            </button>
          ) : (
            <button
              type="button"
              onClick={() => setOpen(true)}
              title={formatDate(active, date)}
              className="flex items-stretch hover:bg-stone-800/40"
              data-testid="button-calendar-tracker"
            >
              <span className="flex items-stretch">
                {week.map((day, i) => {
                  const isToday = absoluteDay(active, day) === today;
                  return (
                    <span
                      key={absoluteDay(active, day)}
                      className={`flex flex-col items-center justify-center px-2.5 py-1 min-w-[3.25rem] border-r border-stone-700/60 ${
                        isToday ? "bg-amber-600/25 text-amber-100" : "text-stone-400"
                      }`}
                      data-testid={isToday ? "calendar-day-today" : undefined}
                    >
                      <span className="text-[10px] uppercase tracking-wide truncate max-w-[4.5rem]">
                        {active.weekdays[i]?.slice(0, 3) ?? ""}
                      </span>
                      <span className={`text-sm leading-tight ${isToday ? "font-bold" : ""}`}>
                        {ordinal(day.day + 1)}
                      </span>
                    </span>
                  );
                })}
              </span>
              <span className="flex flex-col items-start justify-center px-3 py-1" data-testid="calendar-tracker-date">
                <span className="text-xs text-amber-200 leading-tight whitespace-nowrap">
                  {formatDate(active, date)}
                </span>
                {calendars.length > 1 && (
                  <span className="text-[10px] text-stone-500 leading-tight truncate max-w-[9rem]">{active.name}</span>
                )}
              </span>
            </button>
          )}
        </div>
      </div>

      {open && <CalendarPanel campaignId={campaignId} isGM={isGM} onClose={() => setOpen(false)} />}
    </>
  );
}

/** The clock, and everything a GM does to it mid-session. */
function TimeCorner({ cal, at, part, isGM, onMove }: {
  cal: GameCalendar;
  at: Instant;
  part: string | null;
  isGM: boolean;
  onMove: (to: Instant) => void;
}) {
  const [showing, setShowing] = useState(false);
  const [amount, setAmount] = useState("1");
  const [unit, setUnit] = useState<"minutes" | "hours" | "days">("hours");
  const box = useRef<HTMLDivElement>(null);
  const shut = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Tapping outside closes it. A phone has no hover, so the controls open on
  // a tap and have to be dismissable the same way.
  useEffect(() => {
    if (!showing) return;
    const away = (e: PointerEvent) => {
      if (!box.current?.contains(e.target as Node)) setShowing(false);
    };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [showing]);

  const clock = formatClock(cal, at);
  const hold = () => { if (shut.current) { clearTimeout(shut.current); shut.current = null; } };
  const leave = () => { hold(); shut.current = setTimeout(() => setShowing(false), 250); };

  const by = (minutes: number) => onMove(afterMinutes(at, minutes, cal));
  const custom = (sign: 1 | -1) => {
    const n = Math.abs(Number(amount)) || 0;
    if (!n) return;
    const minutes = unit === "minutes" ? n : unit === "hours" ? n * 60 : n * 60 * cal.hoursPerDay;
    by(sign * minutes);
  };

  const step = "h-7 px-2 rounded border border-stone-700 bg-stone-800 text-xs text-stone-200 hover:bg-stone-700";

  return (
    <div
      ref={box}
      className="relative"
      onPointerEnter={() => { if (isGM) { hold(); setShowing(true); } }}
      onPointerLeave={leave}
    >
      <button
        type="button"
        onClick={() => isGM && setShowing((v) => !v)}
        className={`h-full flex flex-col items-center justify-center px-3 border-r border-stone-700/60 min-w-[4.5rem] ${isGM ? "hover:bg-stone-800/60" : "cursor-default"}`}
        title={isGM ? "Change the time" : clock}
        data-testid="calendar-time"
      >
        <span className="text-sm font-medium text-amber-100 leading-tight tabular-nums">{clock}</span>
        <span className="text-[10px] text-stone-400 leading-tight inline-flex items-center gap-0.5">
          {part ?? (isGM ? "time" : "")}
          {isGM && <ChevronDown className="h-2.5 w-2.5" />}
        </span>
      </button>

      {isGM && showing && (
        <div
          className="absolute left-0 top-full mt-1 w-60 rounded-md border border-stone-700 bg-stone-900/95 backdrop-blur-sm shadow-xl p-2 space-y-2"
          onPointerEnter={hold}
          onPointerLeave={leave}
          data-testid="calendar-time-controls"
        >
          <div className="grid grid-cols-4 gap-1">
            <button type="button" className={step} onClick={() => onMove(afterHours(at, -1, cal))} data-testid="time-hour-back">−1h</button>
            <button type="button" className={step} onClick={() => onMove(afterHours(at, 1, cal))} data-testid="time-hour-on">+1h</button>
            <button type="button" className={step} onClick={() => by(-60 * cal.hoursPerDay)} data-testid="time-day-back">−1d</button>
            <button type="button" className={step} onClick={() => by(60 * cal.hoursPerDay)} data-testid="time-day-on">+1d</button>
          </div>

          <div>
            <div className="text-[10px] uppercase tracking-wide text-stone-500 mb-1">Let time pass</div>
            <div className="grid grid-cols-4 gap-1">
              {JUMPS.map((j) => (
                <button key={j.label} type="button" className={step} onClick={() => by(j.minutes)} title={`Forward ${j.label}`}
                  data-testid={`time-jump-${j.minutes}`}>
                  {j.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1">
            <input
              value={amount}
              onChange={(e) => setAmount(e.target.value.replace(/[^0-9.]/g, ""))}
              inputMode="decimal"
              className="h-7 w-12 rounded border border-stone-700 bg-stone-950 px-1.5 text-xs text-center text-stone-100 outline-none focus:border-amber-600"
              aria-label="How much"
              data-testid="time-amount"
            />
            <select
              value={unit}
              onChange={(e) => setUnit(e.target.value as typeof unit)}
              className="h-7 flex-1 min-w-0 rounded border border-stone-700 bg-stone-950 px-1 text-xs text-stone-100 outline-none focus:border-amber-600"
              data-testid="time-unit"
            >
              <option value="minutes">minutes</option>
              <option value="hours">hours</option>
              <option value="days">days</option>
            </select>
            <button type="button" className={step} onClick={() => custom(-1)} aria-label="Back by that much" data-testid="time-custom-back">−</button>
            <button type="button" className={step} onClick={() => custom(1)} aria-label="On by that much" data-testid="time-custom-on">+</button>
          </div>
        </div>
      )}
    </div>
  );
}
