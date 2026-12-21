/**
 * Login said "Invalid input" whenever the server fell over, so a database
 * that could not be reached looked just like a typo, and the reset form
 * looked up the email exactly as typed while login cleaned it up first.
 */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { normalizeEmail, looksLikeDatabaseDown, sendAuthServerError } from "../authHelpers";

const routes = readFileSync(join(process.cwd(), "server/routes.ts"), "utf8");
const slice = (from: string, to: string) => routes.slice(routes.indexOf(from), routes.indexOf(to, routes.indexOf(from)));
const login = slice('app.post("/api/login"', 'app.post("/api/logout"');
const forgot = slice('app.post("/api/forgot-password"', 'app.post("/api/reset-password"');

function fakeRes() {
  const res: any = {};
  res.status = vi.fn(() => res);
  res.json = vi.fn(() => res);
  return res;
}

describe("normalizeEmail", () => {
  it("lowercases and trims the way sign up stores it", () => {
    expect(normalizeEmail("  Someone@Example.COM ")).toBe("someone@example.com");
  });
  it("gives nothing back for blanks and non strings", () => {
    expect(normalizeEmail("   ")).toBeNull();
    expect(normalizeEmail(undefined)).toBeNull();
    expect(normalizeEmail(42)).toBeNull();
  });
});

describe("telling a server problem apart from bad input", () => {
  it("spots a database that can't be reached", () => {
    expect(looksLikeDatabaseDown({ code: "ECONNREFUSED", message: "connect ECONNREFUSED" })).toBe(true);
    expect(looksLikeDatabaseDown(new Error("Your project has exceeded the compute time quota."))).toBe(true);
    expect(looksLikeDatabaseDown(new Error("Connection terminated unexpectedly"))).toBe(true);
    // Exactly what Neon sent on 2026-12-21 when the free plan ran out.
    expect(looksLikeDatabaseDown({ code: "53000", message: "Your account or project has exceeded the quota. Upgrade your plan to increase limits." })).toBe(true);
    expect(looksLikeDatabaseDown(new Error("column \"x\" does not exist"))).toBe(false);
  });

  it("answers 503 when the database is down and never says the input was wrong", () => {
    const res = fakeRes();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    sendAuthServerError(res, "LOGIN", new Error("Connection terminated unexpectedly"), "logging in");
    spy.mockRestore();
    expect(res.status).toHaveBeenCalledWith(503);
    const body = res.json.mock.calls[0][0];
    expect(body.error).toMatch(/database/i);
    expect(body.error).not.toMatch(/invalid input/i);
  });

  it("answers 500 for any other server error", () => {
    const res = fakeRes();
    const spy = vi.spyOn(console, "error").mockImplementation(() => {});
    sendAuthServerError(res, "LOGIN", new Error("boom"), "logging in");
    spy.mockRestore();
    expect(res.status).toHaveBeenCalledWith(500);
  });
});

describe("the routes use them", () => {
  it("login no longer calls a server crash invalid input", () => {
    expect(login).not.toMatch(/Invalid input/);
    expect(login).toMatch(/sendAuthServerError\(/);
    expect(login).toMatch(/normalizeEmail\(/);
  });

  it("forgot password cleans up the email before looking for the account", () => {
    expect(forgot).toMatch(/normalizeEmail\(req\.body\?\.email\)/);
    expect(forgot.indexOf("normalizeEmail(")).toBeLessThan(forgot.indexOf("getUserByEmail("));
    expect(forgot).toMatch(/sendAuthServerError\(/);
  });
});
