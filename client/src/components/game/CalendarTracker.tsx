/**
 * The week along the top of the table.
 *
 * One strip, three parts, left to right in the order they get looked at: the
 * time, the week with today picked out, and the date. The time is on the
 * left because during a session it is the part that actually moves, and the
 * GM's controls for it hang off it.
 *
 * Pressing it opens the calendar directly underneath, centred on the strip,
 * so the two read as one thing rather than as a button that happens to
 * summon a window somewhere else.
 *
 * On a phone there is no room for a week, so it is the day and the time.
 *
 * Everyone sees it. Only the GM can move it, and when they do it moves on
 * everybody's screen at once.
 */
import React, { useEffect, useRef, useState } from "react";
import { CalendarDays, ChevronDown, GripVertical, RotateCcw, Check } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { useFloatingSpot } from "@/lib/useFloatingSpot";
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

/**
 * Where the strip sits: dropped somewhere, or along the top.
 *
 * `shift` is only ever non-zero while it is where it normally goes, and is
 * how far the free part of the screen is from the middle of the window
 * (see lib/screenFurniture). On a desktop it is zero and this is the same
 * centred strip it always was.
 */
function spotStyle(spot: { at: { x: number; y: number } | null; shift: number }): React.CSSProperties {
  if (spot.at) return { left: spot.at.x, top: spot.at.y };
  return {
    top: "calc(0.75rem + var(--sa-t))",
    left: "50%",
    transform: `translateX(calc(-50% + ${spot.shift}px))`,
  };
}

export interface Anchor { x: number; y: number; width: number }

export function CalendarTracker({ campaignId, isGM, hidden }: {
  campaignId: string | undefined;
  isGM: boolean;
  /** Spectator view (no chrome of any kind), or a phone's side panel filling the screen. */
  hidden?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState<Anchor | null>(null);
  const bar = useRef<HTMLDivElement>(null);
  // The menu lives up here because the grip opens it two ways: a right
  // click on the grip itself, and a second press, which the drag handler
  // is the only thing in a position to notice.
  const [menu, setMenu] = useState(false);
  const spot = useFloatingSpot("calendar", bar, () => setMenu((v) => !v));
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
        <div ref={bar} className="fixed z-40 pointer-events-auto" style={spotStyle(spot)}>
          <button
            type="button"
            onClick={show}
            className="chrome-frame chrome-btn flex items-center gap-2 h-11 px-3.5 rounded-lg border border-stone-600/60 bg-stone-900/80 hover:bg-stone-800/90 hover:border-amber-500/60 backdrop-blur-sm shadow-lg text-sm text-white/70"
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
  const month = active.months[date.month]?.name ?? "";
  const year = active.yearSuffix ? `${date.year} ${active.yearSuffix}` : date.year;

  return (
    <>
      <div ref={bar} className="fixed z-40 pointer-events-auto" style={spotStyle(spot)} data-testid="calendar-tracker">
        {menu && <PlaceMenu spot={spot} close={() => setMenu(() => false)} />}
        <div
          className={`chrome-frame flex items-stretch h-14 rounded-lg border bg-stone-900/85 backdrop-blur-sm shadow-lg overflow-hidden ${
            open ? "border-amber-600/60" : "border-stone-600/60"
          }`}
        >
          <Grip spot={spot} setMenu={setMenu} />
          <TimeCorner cal={active} at={at} part={part} isGM={isGM} onMove={move} />

          <button
            type="button"
            onClick={show}
            title={formatDate(active, date)}
            className="flex items-center gap-2 pl-2 pr-2.5 hover:bg-amber-500/10 transition-colors group"
            data-testid="button-calendar-tracker"
          >
            {compact ? (
              <span className="flex items-center gap-1.5 text-[15px]" data-testid="calendar-tracker-today">
                <CalendarDays className="h-[18px] w-[18px] text-amber-400/80 shrink-0" />
                <span className="font-medium text-amber-100">{formatDayAndMonth(active, date)}</span>
              </span>
            ) : (
              /* The week, with the month underneath it rather than beside
                 it. Side by side the strip ran about four hundred and fifty
                 pixels wide, which on a tablet reached far enough across the
                 top to sit under the toolbar buttons in the corner. */
              <span className="flex flex-col items-center gap-0.5">
                {/* Today is the only thing picked out, because the rest of
                    the row is there to say where today sits, not to be
                    read. */}
                <span className="flex items-center gap-px">
                  {week.map((day, i) => {
                    const isToday = absoluteDay(active, day) === today;
                    return (
                      <span
                        key={absoluteDay(active, day)}
                        className={`flex flex-col items-center justify-center w-8 h-8 rounded ${
                          isToday ? "bg-amber-500 text-stone-950" : "text-stone-400"
                        }`}
                        data-testid={isToday ? "calendar-day-today" : undefined}
                      >
                        <span className={`text-[9px] uppercase leading-none ${isToday ? "text-stone-900/70" : "text-stone-600"}`}>
                          {active.weekdays[i]?.slice(0, 1) ?? ""}
                        </span>
                        <span className={`text-[13px] leading-none mt-0.5 tabular-nums ${isToday ? "font-bold" : ""}`}>
                          {day.day + 1}
                        </span>
                      </span>
                    );
                  })}
                </span>
                <span className="text-[11px] leading-none text-amber-100/90 whitespace-nowrap" data-testid="calendar-tracker-date">
                  {month} {year}
                </span>
              </span>
            )}
            <ChevronDown className={`h-4 w-4 shrink-0 text-stone-600 group-hover:text-amber-400 transition-all ${open ? "rotate-180" : ""}`} />
          </button>
        </div>
      </div>

      {open && <CalendarPanel campaignId={campaignId} isGM={isGM} anchor={anchor} onClose={() => setOpen(false)} />}
    </>
  );
}

/**
 * The handle you move it by, and the little menu behind it.
 *
 * The same two gestures as the hotbar's, because they are the same thing:
 * drag to move, right-click or a second press to get at Reset. The
 * centring switch lives here too rather than in Settings, since here is
 * where you are when you notice the strip is in the way, and it is a
 * choice about this screen rather than about the campaign.
 */
function Grip({ spot, setMenu }: {
  spot: ReturnType<typeof useFloatingSpot>;
  setMenu: (f: (v: boolean) => boolean) => void;
}) {
  return (
    <div className="flex items-stretch">
      <button
        type="button"
        {...spot.grip}
        onPointerDown={(e) => { if (e.button === 2) return; spot.grip.onPointerDown(e); }}
        onContextMenu={(e) => { e.preventDefault(); setMenu((v) => !v); }}
        className="px-1 grid place-items-center text-stone-600 hover:text-amber-400 cursor-grab active:cursor-grabbing touch-none border-r border-stone-700/60"
        title="Drag to move the calendar. Right-click or press twice for more."
        aria-label="Move the calendar"
        data-testid="calendar-grip"
      >
        <GripVertical className="h-4 w-4" />
      </button>

    </div>
  );
}

/**
 * What to do with the strip: put it back, or change what "centred" means.
 *
 * Its own thing rather than part of the grip, because the strip clips its
 * children to its rounded corners and a menu inside it is a menu nobody
 * ever sees.
 */
function PlaceMenu({ spot, close }: { spot: ReturnType<typeof useFloatingSpot>; close: () => void }) {
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const away = (e: PointerEvent) => { if (!box.current?.contains(e.target as Node)) close(); };
    document.addEventListener("pointerdown", away);
    return () => document.removeEventListener("pointerdown", away);
  }, [close]);

  return (
    <div
      ref={box}
      className="absolute left-0 top-full mt-1 w-60 rounded-lg border border-stone-700 bg-stone-900/95 backdrop-blur-sm shadow-xl p-1 z-10"
      data-testid="calendar-place-menu"
    >
      <button
        type="button"
        onClick={() => { spot.reset(); close(); }}
        disabled={!spot.at}
        className="w-full flex items-center gap-2 px-2 py-1.5 rounded text-xs text-stone-300 hover:text-amber-300 hover:bg-stone-800 disabled:opacity-40 disabled:hover:bg-transparent disabled:hover:text-stone-300"
        data-testid="calendar-reset-position"
      >
        <RotateCcw className="h-3.5 w-3.5" /> Reset position
      </button>
      <button
        type="button"
        onClick={() => spot.setCentred(!spot.centred)}
        className="w-full flex items-start gap-2 px-2 py-1.5 rounded text-left text-xs text-stone-300 hover:text-amber-300 hover:bg-stone-800"
        data-testid="calendar-centre-open-space"
      >
        <Check className={`h-3.5 w-3.5 mt-px shrink-0 ${spot.centred ? "text-amber-400" : "text-transparent"}`} />
        <span>
          Centre in the open space
          <span className="block text-[10px] text-stone-500 leading-snug mt-0.5">
            This device only. Centres between the side buttons and the panel rather than on the screen, and moves the hotbar with it.
          </span>
        </span>
      </button>
    </div>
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
        className={`h-full flex flex-col items-center justify-center px-3 ${isGM ? "hover:bg-amber-500/10 transition-colors" : "cursor-default"}`}
        title={isGM ? "Change the time" : clock}
        data-testid="calendar-time"
      >
        <span className="text-[18px] font-semibold text-amber-100 leading-none tabular-nums">{clock}</span>
        {part && <span className="mt-1 text-[10px] uppercase tracking-wide text-stone-500 leading-none">{part}</span>}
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
