/**
 * The week along the top of the table.
 *
 * It took the spot the Soundscape button used to have, which is the right
 * trade: what day it is gets looked at constantly during play and the music
 * mixer gets opened once an evening. On a desktop it shows the whole week
 * with today picked out; on a phone there is no room for that, so it shows
 * today and what time it is and nothing else.
 *
 * Everyone sees it. Only the GM can move it, and when they do it moves on
 * everybody's screen at once.
 */
import { useState } from "react";
import { CalendarDays } from "lucide-react";
import { useIsMobile } from "@/hooks/use-mobile";
import { useCampaignCalendars } from "@/lib/campaignCalendar";
import { CalendarPanel } from "./CalendarPanel";
import {
  absoluteDay, formatDate, formatDayAndMonth, formatTime, ordinal, weekAround,
} from "@shared/calendar";

export function CalendarTracker({ campaignId, isGM, hidden }: {
  campaignId: string | undefined;
  isGM: boolean;
  /** Spectator view: no chrome of any kind. */
  hidden?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const isMobile = useIsMobile();
  const { calendars, active, date } = useCampaignCalendars(campaignId);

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

  const today = absoluteDay(active, date);
  const week = weekAround(active, date);
  const time = formatTime(active, date);

  return (
    <>
      <div
        className="fixed top-[calc(0.75rem+var(--sa-t))] left-1/2 -translate-x-1/2 z-40 pointer-events-auto"
        data-testid="calendar-tracker"
      >
        <button
          type="button"
          onClick={() => setOpen(true)}
          title={`${formatDate(active, date)} · ${time}`}
          className="chrome-frame chrome-btn flex items-stretch rounded-md border border-stone-600/60 bg-stone-900/70 hover:border-amber-500/60 backdrop-blur-sm shadow-lg overflow-hidden"
          data-testid="button-calendar-tracker"
        >
          {isMobile || week.length <= 1 ? (
            <span className="flex items-center gap-2 h-10 px-3 text-sm" data-testid="calendar-tracker-today">
              <CalendarDays className="h-4 w-4 text-amber-400 shrink-0" />
              <span className="font-medium text-amber-100">{formatDayAndMonth(active, date)}</span>
              <span className="text-stone-400">·</span>
              <span className="text-stone-300">{time}</span>
            </span>
          ) : (
            <>
              <span className="flex items-stretch">
                {week.map((day, i) => {
                  const isToday = absoluteDay(active, day) === today;
                  return (
                    <span
                      key={absoluteDay(active, day)}
                      className={`flex flex-col items-center justify-center px-2.5 py-1 min-w-[3.5rem] border-r border-stone-700/60 ${
                        isToday ? "bg-amber-600/25 text-amber-100" : "text-stone-400"
                      }`}
                      data-testid={isToday ? "calendar-day-today" : undefined}
                    >
                      <span className="text-[10px] uppercase tracking-wide truncate max-w-[4.5rem]">
                        {active.weekdays[i] ?? ""}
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
                <span className="text-[11px] text-stone-400 leading-tight">{time}</span>
              </span>
            </>
          )}
        </button>
        {calendars.length > 1 && (
          <div className="mt-0.5 text-center text-[10px] text-stone-500 truncate" data-testid="calendar-tracker-name">
            {active.name}
          </div>
        )}
      </div>

      {open && <CalendarPanel campaignId={campaignId} isGM={isGM} onClose={() => setOpen(false)} />}
    </>
  );
}
