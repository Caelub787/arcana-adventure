// @vitest-environment jsdom
/**
 * The date has to move on everybody's screen the moment the GM moves it.
 *
 * Nobody refreshes a browser mid-session to find out what time it is. This
 * test drives the real hook with a real query client and a fake socket, so
 * "it invalidates the right key" is checked by the thing actually refetching
 * rather than by reading the code and believing it.
 */
import React from "react";
import { describe, it, expect, beforeEach, vi } from "vitest";
import { render, screen, waitFor, cleanup } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

/** A socket we can push messages through. */
const socket = vi.hoisted(() => {
  const handlers = new Set<(data: any) => void>();
  return {
    handlers,
    gameWs: {
      onMessage(handler: (data: any) => void) {
        handlers.add(handler);
        return () => handlers.delete(handler);
      },
    },
    emit(message: any) { Array.from(handlers).forEach((h) => h(message)); },
  };
});

vi.mock("@/lib/api", () => ({ gameWs: socket.gameWs }));

import { useCampaignCalendars } from "./campaignCalendar";
import { getQueryFn } from "./queryClient";
import { dateAtInstant, formatDate, gregorianCalendar, instantOf, rowFromCalendar, rowFromDate } from "@shared/calendar";

const earth = gregorianCalendar("cal1", "Earth Calendar");
const START = { year: 2026, month: 11, day: 2, hour: 9 };

/** What the server would say, with the clock wherever we put it. */
let clock: number | null = instantOf(earth, START);
let calls: string[] = [];

function serve(url: string) {
  calls.push(url);
  if (url.endsWith("/calendars")) {
    return [{
      id: "cal1",
      ...(rowFromCalendar(earth) as any),
      ...(rowFromDate(clock === null ? START : dateAtInstant(earth, clock)) as any),
    }];
  }
  if (/\/api\/campaigns\/[^/]+$/.test(url)) {
    return { id: "c1", activeCalendarId: "cal1", calendarInstant: clock };
  }
  return [];
}

function Probe() {
  const { active, date } = useCampaignCalendars("c1");
  return <div data-testid="out">{active && date ? formatDate(active, date) : "…"}</div>;
}

function mount() {
  // The same defaults the app runs with, including the default fetcher the
  // campaign query relies on. A test client without it would quietly leave
  // that query erroring and the hook falling back to the stored row, which
  // is a different code path from the one anybody uses.
  const qc = new QueryClient({
    defaultOptions: {
      queries: {
        queryFn: getQueryFn({ on401: "throw" }),
        retry: false,
        staleTime: Infinity,
        refetchOnWindowFocus: false,
        refetchInterval: false,
      },
    },
  });
  return render(
    <QueryClientProvider client={qc}>
      <Probe />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  cleanup();
  socket.handlers.clear();
  calls = [];
  clock = instantOf(earth, START);
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({
    ok: true,
    status: 200,
    json: async () => serve(String(url)),
    text: async () => JSON.stringify(serve(String(url))),
  })));
});

describe("the calendar, live", () => {
  it("shows the date the campaign is on", async () => {
    mount();
    await waitFor(() => expect(screen.getByTestId("out").textContent).toBe("3rd of December, 2026"));
  });

  it("listens to the socket while it's on screen", async () => {
    mount();
    await waitFor(() => expect(socket.handlers.size).toBeGreaterThan(0));
  });

  it("moves when the GM moves the clock, with nobody refreshing", async () => {
    mount();
    await waitFor(() => expect(screen.getByTestId("out").textContent).toBe("3rd of December, 2026"));

    // The GM steps the date on. The server broadcasts; this browser did not
    // ask for anything.
    clock = instantOf(earth, { ...START, day: 24 });
    socket.emit({ type: "calendar_clock_changed", campaignId: "c1", instant: clock });

    await waitFor(() => expect(screen.getByTestId("out").textContent).toBe("25th of December, 2026"));
  });

  it("moves when the calendar itself changes", async () => {
    mount();
    await waitFor(() => expect(screen.getByTestId("out").textContent).toBe("3rd of December, 2026"));
    clock = instantOf(earth, { ...START, month: 0, day: 0 });
    socket.emit({ type: "world_calendar_updated", campaignId: "c1" });
    await waitFor(() => expect(screen.getByTestId("out").textContent).toBe("1st of January, 2026"));
  });

  it("moves when the GM switches to another calendar", async () => {
    mount();
    await waitFor(() => expect(screen.getByTestId("out").textContent).toBe("3rd of December, 2026"));
    clock = instantOf(earth, { ...START, day: 0 });
    socket.emit({ type: "calendar_active_changed", campaignId: "c1", calendarId: "cal1" });
    await waitFor(() => expect(screen.getByTestId("out").textContent).toBe("1st of December, 2026"));
  });

  it("ignores traffic that has nothing to do with calendars", async () => {
    mount();
    await waitFor(() => expect(calls.length).toBeGreaterThan(0));
    const before = calls.length;
    // Tokens move constantly. Refetching the calendar on every one of them
    // would be a request per pixel.
    for (let i = 0; i < 20; i++) socket.emit({ type: "token_updated", token: { id: "t" } });
    await new Promise((r) => setTimeout(r, 30));
    expect(calls.length).toBe(before);
  });

  it("stops listening once it's gone", async () => {
    const view = mount();
    await waitFor(() => expect(socket.handlers.size).toBeGreaterThan(0));
    view.unmount();
    expect(socket.handlers.size).toBe(0);
  });
});
