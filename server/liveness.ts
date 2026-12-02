/**
 * The safety net under "nothing in this app needs a refresh".
 *
 * Most routes that change something already tell everyone: they call one of
 * the broadcast helpers and the browsers that care update on the spot. The
 * trouble is that doing it per route means remembering to, four hundred and
 * forty-two times, and forgetting is silent — the person who made the change
 * sees it (their own mutation refetches its own query) and nobody else does
 * until they reload. That is the bug, and it had collected about a hundred
 * and fifty routes' worth of it.
 *
 * So instead of a list of which routes must announce themselves, there is one
 * rule: a request that changed something and told nobody says so on the way
 * out. "Told nobody" is not a judgement anyone has to keep up to date — the
 * broadcast helpers mark the request as they run, so a route that does its
 * own precise announcement is left alone, and a route that doesn't gets the
 * blunt one. Add a route tomorrow and it is live without anybody thinking
 * about it; give it a precise broadcast later and the blunt one stops by
 * itself.
 *
 * The blunt one carries the path and nothing else. The browser reads it as
 * "something changed, what you are looking at may be out of date", throws
 * away its cached answers and asks again for the ones on screen. It is more
 * work than a precise message and that is the whole point of it being the
 * floor rather than the ceiling: correct everywhere, cheap nowhere, and never
 * the thing that fires on a hot path, because hot paths all have precise
 * broadcasts already.
 */
import { AsyncLocalStorage } from "node:async_hooks";
import type { RequestHandler } from "express";

/** Methods that can leave the app in a different state than they found it. */
const MUTATES = new Set(["POST", "PUT", "PATCH", "DELETE"]);

interface Turn {
  /** Set by any broadcast helper that runs inside this request. */
  told: boolean;
}

const turns = new AsyncLocalStorage<Turn>();

/**
 * "This request has already told whoever needed telling."
 *
 * Called from the broadcast helpers themselves rather than from routes, so
 * it cannot fall out of step with which routes broadcast.
 */
export function markTold(): void {
  const turn = turns.getStore();
  if (turn) turn.told = true;
}

/** For tests: was anything announced during `fn`? */
export function askingWhetherTold<T>(fn: () => T): { told: boolean; result: T } {
  const turn: Turn = { told: false };
  const result = turns.run(turn, fn);
  return { told: turn.told, result };
}

/**
 * How long one path may wait before saying the same thing twice.
 *
 * A route called in a burst (a handful of saves as somebody lets go of a
 * drag) should cost one sweep, not six.
 */
const QUIET_MS = 400;

export interface Live {
  middleware: RequestHandler;
  /** For tests: forget what has been said lately. */
  reset(): void;
}

/**
 * The middleware, and the announcement it makes.
 *
 * `announce` is called with the path of a request that changed something,
 * succeeded, and told nobody itself.
 */
export function liveness(announce: (path: string, method: string) => void, now = () => Date.now()): Live {
  const lastSaid = new Map<string, number>();

  const middleware: RequestHandler = (req, res, next) => {
    if (!MUTATES.has(req.method)) return next();
    const turn: Turn = { told: false };
    turns.run(turn, () => {
      res.on("finish", () => {
        if (turn.told) return;
        // A refused or failed request changed nothing worth re-reading.
        if (res.statusCode < 200 || res.statusCode >= 300) return;
        const path = req.baseUrl ? req.baseUrl + req.path : req.path;
        const at = now();
        const said = lastSaid.get(path);
        if (said !== undefined && at - said < QUIET_MS) return;
        lastSaid.set(path, at);
        // Keep the map from growing for the lifetime of the process.
        if (lastSaid.size > 500) {
          for (const [k, t] of Array.from(lastSaid)) if (at - t > QUIET_MS) lastSaid.delete(k);
        }
        try { announce(path, req.method); } catch (e) { console.error("[liveness] couldn't announce a change", e); }
      });
      next();
    });
  };

  return { middleware, reset: () => lastSaid.clear() };
}
