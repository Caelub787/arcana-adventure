/**
 * Small pieces shared by the login and password reset routes.
 *
 * Login used to answer "Invalid input" for anything that went wrong on the
 * server, so a database that was down looked exactly like a typo. And the
 * reset form used the email exactly as typed, while login and sign up
 * lowercase and trim it, so a capital letter or the space a phone keyboard
 * adds after a suggestion found no account and quietly sent nothing.
 */
import type { Response } from "express";

/** Emails are stored lowercased and trimmed (see /api/register). */
export function normalizeEmail(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const email = raw.trim().toLowerCase();
  return email.length > 0 ? email : null;
}

/** Looks like the database could not be reached at all, not a bad query. */
export function looksLikeDatabaseDown(err: unknown): boolean {
  const e = err as { code?: unknown; message?: unknown } | null;
  const code = typeof e?.code === "string" ? e.code : "";
  const message = typeof e?.message === "string" ? e.message : String(err ?? "");
  if (/^(ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EAI_AGAIN|57P01|57P03|53000|53300|08\d{3})$/.test(code)) return true;
  return /quota|compute time|endpoint.*(disabled|suspended)|connection (terminated|refused|timeout)|timeout exceeded when trying to connect|too many connections|getaddrinfo|websocket/i.test(message);
}

/**
 * Answer a request that failed on our side, so nobody is told their input
 * was wrong when it was not. The full error goes to the server log.
 */
export function sendAuthServerError(res: Response, where: string, err: unknown, action: string): void {
  const dbDown = looksLikeDatabaseDown(err);
  console.error(`[${where}] ${dbDown ? "Database unreachable" : "Server error"}:`, err);
  if (dbDown) {
    res.status(503).json({ error: `Can't reach the database right now, so ${action} isn't working. It's a problem on our end. Try again in a few minutes.` });
  } else {
    res.status(500).json({ error: `Something went wrong on our end, so ${action} didn't work. Try again in a minute.` });
  }
}
