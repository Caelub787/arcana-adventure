/**
 * The blunt half of "nothing needs a refresh".
 *
 * A route that changes something and tells nobody precisely now says so on
 * the way out, and this is what the browser does about it. The thing worth
 * pinning is that a burst costs one sweep: without that, dropping a handful
 * of saves at once would mean a handful of full refetches.
 */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { coalesce, isApiChanged } from "./liveRefresh";

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe("collapsing a burst", () => {
  it("sweeps once for one change", () => {
    const sweep = vi.fn();
    const poke = coalesce(sweep, 300);
    poke();
    expect(sweep).not.toHaveBeenCalled();
    vi.advanceTimersByTime(300);
    expect(sweep).toHaveBeenCalledTimes(1);
  });

  it("sweeps once for twenty changes landing together", () => {
    const sweep = vi.fn();
    const poke = coalesce(sweep, 300);
    for (let i = 0; i < 20; i++) poke();
    vi.advanceTimersByTime(300);
    expect(sweep).toHaveBeenCalledTimes(1);
  });

  it("sweeps again for a change after the window", () => {
    // Otherwise the second thing you do in a session never shows up.
    const sweep = vi.fn();
    const poke = coalesce(sweep, 300);
    poke();
    vi.advanceTimersByTime(300);
    poke();
    vi.advanceTimersByTime(300);
    expect(sweep).toHaveBeenCalledTimes(2);
  });

  it("sweeps after the burst, not at the start of it", () => {
    // The sweep has to see every change in the burst. Firing on the first one
    // and swallowing the rest is how you end up stale by one.
    const sweep = vi.fn();
    const poke = coalesce(sweep, 300);
    poke();
    vi.advanceTimersByTime(299);
    poke();
    expect(sweep).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(sweep).toHaveBeenCalledTimes(1);
  });
});

describe("reading the message", () => {
  it("knows the server's change notice", () => {
    expect(isApiChanged({ type: "api_changed", path: "/api/maps/1/layers", method: "POST" })).toBe(true);
  });

  it("ignores everything else on the socket", () => {
    for (const other of [
      { type: "token_moved" }, { type: "site_update" }, {}, null, undefined, "api_changed", 7,
    ]) {
      expect(isApiChanged(other)).toBe(false);
    }
  });
});
