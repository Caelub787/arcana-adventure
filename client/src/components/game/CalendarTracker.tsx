/**
 * The week along the top of the table.
 *
 * One strip, three parts, left to right in the order they get looked at: the
 * time, the week with today picked out, and the date. The time is on the
 * left because during a session it is the part that actually moves, and the
 * GM's controls for it hang off it.
 *
 * Pressing it opens the calendar directly underneath, the same width and
 * tight against the bottom edge, so the strip and the panel read as one
 * thing rather than as a button that happens to summon a window.
 *
 * On a phone there is no room for a week, so it is the day and the time.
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
  formatDate, formatDayAndMonth, instantOf, weekAround,
} from "@shared/calendar";

/**
 * The jumps a GM actually says out loud.
 *
 * Not a tidy doubling series: these are "a few minutes while you argue", "an
 * hour of searching", "a short rest", "a night", "a week of travel".
 */
const JUMPS: { label: string; minutes: number }[] = [
  { label: "10m", minutes: 10 },
  { label: "30m", minutes: 30 },
  { label: "1h", minutes: 60 },
  { label: "4h", minutes: 240 },
  { label: "8h", minutes: 480 },
  { label: "1 day", minutes: 1440 },
  { label: "3 days", minutes: 4320 },
  { label: "1 week", minutes: 10080 },
];

export interface Anchor { x: number; y: number; width: number }

export function CalendarTracker({ campaignId, isGM, hidden }: {
  campaignId: string | undefined;
  isGM: boolean;
  /** Spectator view: no chrome of any kind. */
  hidden?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  const isMobile = useIsMobile();
  const { calendars, active, date, instant, setInstant } = useCampaignCalendars(campaignId);

  /** Open the panel where the strip ends, so the two touch. */
  const show = () => {
    const r = bar.current?.getBoundingClientRect();
    if (r) setAnchor({ x: Math.round(r.left), y: Math.round(r.bottom + 6), width: Math.round(r.width) });
    setOpen(true);
  };

  if (hidden || !campaignId) return null;

  // Nothing set up yet. A player has nothing to be told about this; the GM
  // gets a quiet way in rather than a banner nagging them to make one.
  if (!active || !date) {
    if (!isGM) return null;
    return (
      <>
        <div ref={bar} className="fixed top-[calc(0.75rem+var(--sa-t))] left-1/2 -translate-x-1/2 z-40 pointer-events-auto">
          <button
            type="button"
            onClick={show}
            className="chrome-frame chrome-btn flex items-center gap-2 h-9 px-3 rounded-lg border border-stone-600/60 bg-stone-900/80 hover:bg-stone-800/90 hover:border-amber-500/60 backdrop-blur-sm shadow-lg text-sm text-white/70"
            data-testid="button-calendar-setup"
          >
            <CalendarDays className="h-4 w-4" />
            <span className="hidden sm:inline">Set up a calendar</span>
          </button>
        </div>
        {open && <CalendarPanel campaignId={campaignId} isGM={isGM} anchor={anchor} onClose={() => setOpen(false)} />}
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
  const compact = isMobile || week.length <= 1;

  return (
    <>
      <div
        ref={bar}
        className="fixed top-[calc(0.75rem+var(--sa-t))] left-1/2 -translate-x-1/2 z-40 pointer-events-auto"
        data-testid="calendar-tracker"
      >
        <div
          className={`chrome-frame flex items-stretch border border-stone-600/60 bg-stone-900/85 backdrop-blur-sm shadow-lg overflow-hidden transition-[border-radius] ${
            open ? "rounded-t-lg rounded-b-none border-b-transparent border-amber-600/50" : "rounded-lg"
          }`}
        >
          <TimeCorner cal={active} at={at} part={part} isGM={isGM} onMove={move} />

          <button
            type="button"
            onClick={show}
            title={formatDate(active, date)}
            className="flex items-stretch hover:bg-amber-500/10 transition-colors group"
            data-testid="button-calendar-tracker"
          >
            {compact ? (
              <span className="flex items-center gap-2 px-3" data-testid="calendar-tracker-today">
                <CalendarDays className="h-4 w-4 text-amber-400/80 shrink-0" />
                <span className="text-sm font-medium text-amber-100">{formatDayAndMonth(active, date)}</span>
              </span>
            ) : (
              <>
                <span className="flex items-stretch px-1 gap-0.5">
                  {week.map((day, i) => {
                    const isToday = absoluteDay(active, day) === today;
                    return (
                      <span
                        key={absoluteDay(active, day)}
                        className="flex flex-col items-center justify-center w-11 py-1.5"
                        data-testid={isToday ? "calendar-day-today" : undefined}
                      >
                        <span className={`text-[9px] uppercase tracking-wider leading-none mb-1 ${isToday ? "text-amber-300/90" : "text-stone-500"}`}>
                          {active.weekdays[i]?.slice(0, 3) ?? ""}
                        </span>
                        <span
                          className={`grid place-items-center h-6 w-6 rounded-full text-[13px] leading-none tabular-nums ${
                            isToday ? "bg-amber-500 text-stone-950 font-bold" : "text-stone-300"
                          }`}
                        >
                          {day.day + 1}
                        </span>
                      </span>
                    );
                  })}
                </span>
                <span className="flex flex-col items-start justify-center pl-2.5 pr-3 border-l border-stone-700/60" data-testid="calendar-tracker-date">
                  <span className="text-[13px] text-amber-100 leading-tight whitespace-nowrap font-medium">
                    {formatDate(active, date)}
                  </span>
                  <span className="text-[10px] text-stone-500 leading-tight truncate max-w-[10rem]">
                    {calendars.length > 1 ? active.name : "Open the calendar"}
                  </span>
                </span>
              </>
            )}
            <span className="grid place-items-center pr-2 text-stone-600 group-hover:text-amber-400 transition-colors">
              <ChevronDown className={`h-3.5 w-3.5 transition-transform ${open ? "rotate-180" : ""}`} />
            </span>
          </button>
        </div>
      </div>

      {open && <CalendarPanel campaignId={campaignId} isGM={isGM} anchor={anchor} onClose={() => setOpen(false)} />}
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

  const step = "h-7 rounded border border-stone-700 bg-stone-800 text-xs text-stone-200 hover:bg-stone-700 hover:border-amber-600/60 transition-colors";

  return (
    <div
      ref={box}
      className="relative border-r border-stone-700/60"
      onPointerEnter={() => { if (isGM) { hold(); setShowing(true); } }}
      onPointerLeave={leave}
    >
      <button
        type="button"
        onClick={() => isGM && setShowing((v) => !v)}
        className={`h-full flex flex-col items-center justify-center px-3.5 min-w-[5rem] ${isGM ? "hover:bg-amber-500/10 transition-colors" : "cursor-default"}`}
        title={isGM ? "Change the time" : clock}
        data-testid="calendar-time"
      >
        <span className="text-[17px] font-semibold text-amber-100 leading-none tabular-nums">{clock}</span>
        <span className="mt-1 text-[10px] text-stone-500 leading-none inline-flex items-center gap-0.5">
          {part ?? (isGM ? "change" : "")}
          {isGM && <ChevronDown className="h-2.5 w-2.5" />}
        </span>
      </button>

      {isGM && showing && (
        <div
          className="absolute left-0 top-full mt-1 w-64 rounded-lg border border-stone-700 bg-stone-900/95 backdrop-blur-sm shadow-xl p-2.5 space-y-2.5"
          onPointerEnter={hold}
          onPointerLeave={leave}
          data-testid="calendar-time-controls"
        >
          <div className="grid grid-cols-4 gap-1">
            <button type="button" className={step} onClick={() => onMove(afterHours(at, -1, cal))} data-testid="time-hour-back">&minus;1h</button>
            <button type="button" className={step} onClick={() => onMove(afterHours(at, 1, cal))} data-testid="time-hour-on">+1h</button>
            <button type="button" className={step} onClick={() => by(-60 * cal.hoursPerDay)} data-testid="time-day-back">&minus;1d</button>
            <button type="button" className={step} onClick={() => by(60 * cal.hoursPerDay)} data-testid="time-day-on">+1d</button>
          </div>

          <div>
            <div className="text-[10px] uppercase tracking-wider text-stone-500 mb-1">Let time pass</div>
            <div className="grid grid-cols-4 gap-1">
              {JUMPS.map((j) => (
                <button key={j.label} type="button" className={step} onClick={() => by(j.minutes)} title={`Forward ${j.label}`}
                  data-testid={`time-jump-${j.minutes}`}>
                  {j.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center gap-1 pt-0.5 border-t border-stone-800">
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
            <button type="button" className={`${step} w-7`} onClick={() => custom(-1)} aria-label="Back by that much" data-testid="time-custom-back">&minus;</button>
            <button type="button" className={`${step} w-7`} onClick={() => custom(1)} aria-label="On by that much" data-testid="time-custom-on">+</button>
          </div>
        </div>
      )}
    </div>
  );
}
