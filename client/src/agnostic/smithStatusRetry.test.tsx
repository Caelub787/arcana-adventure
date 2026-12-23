// @vitest-environment jsdom
/**
 * The Smith button that vanished after the database outage.
 *
 * The page asks the server once whether this account is the item smith's
 * owner. When that one question failed (asked before the login had landed,
 * or while the database was down) the failure was kept as a "no" for the
 * life of the page and saved as one, so the button stayed gone after
 * logging back in until the app was closed and opened again.
 */
import { describe, it, expect, afterEach, beforeEach, vi } from "vitest";
import { renderHook, waitFor, cleanup } from "@testing-library/react";
import { useItemSmith, resetItemSmithStatus } from "./ItemSmith";

const answer = (status: number, body: any = {}) =>
  Promise.resolve({ ok: status >= 200 && status < 300, status, json: () => Promise.resolve(body) } as Response);

beforeEach(() => { resetItemSmithStatus(); localStorage.clear(); });
afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

describe("a failed check is not a no", () => {
  it("asks again on the next look after a 503, and shows the button once it says yes", async () => {
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => answer(503, { error: "Can't reach the database right now" }))
      .mockImplementation(() => answer(200, { available: true }));
    vi.stubGlobal("fetch", fetchMock);

    const first = renderHook(() => useItemSmith("u1"));
    await waitFor(() => expect(first.result.current.settled).toBe(true));
    expect(first.result.current.available).toBe(false);
    first.unmount();

    const second = renderHook(() => useItemSmith("u1"));
    await waitFor(() => expect(second.result.current.available).toBe(true));
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("never writes a failure down as the account's answer", async () => {
    vi.stubGlobal("fetch", vi.fn(() => answer(500)));
    const h = renderHook(() => useItemSmith("u1"));
    await waitFor(() => expect(h.result.current.settled).toBe(true));
    expect(localStorage.getItem("ag-smith:u1")).toBeNull();
  });

  it("keeps showing the last real yes while the server is having trouble", async () => {
    localStorage.setItem("ag-smith:u1", JSON.stringify({ available: true }));
    vi.stubGlobal("fetch", vi.fn(() => answer(503)));
    const h = renderHook(() => useItemSmith("u1"));
    expect(h.result.current.available).toBe(true);
    await new Promise((r) => setTimeout(r, 20));
    expect(h.result.current.available).toBe(true);
  });

  it("asks afresh once somebody has logged in, rather than reusing the logged out answer", async () => {
    const fetchMock = vi.fn()
      .mockImplementationOnce(() => answer(401, { message: "Not authenticated" }))
      .mockImplementation(() => answer(200, { available: true }));
    vi.stubGlobal("fetch", fetchMock);
    const h = renderHook(({ id }) => useItemSmith(id), { initialProps: { id: "" } });
    await waitFor(() => expect(h.result.current.settled).toBe(true));
    expect(h.result.current.available).toBe(false);
    h.rerender({ id: "u1" });
    await waitFor(() => expect(h.result.current.available).toBe(true));
  });

  it("still believes a real no", async () => {
    const fetchMock = vi.fn(() => answer(200, { available: false }));
    vi.stubGlobal("fetch", fetchMock);
    const h = renderHook(() => useItemSmith("u2"));
    await waitFor(() => expect(h.result.current.settled).toBe(true));
    expect(h.result.current.available).toBe(false);
    expect(JSON.parse(localStorage.getItem("ag-smith:u2")!)).toEqual({ available: false });
    h.unmount();
    renderHook(() => useItemSmith("u2"));
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });
});
