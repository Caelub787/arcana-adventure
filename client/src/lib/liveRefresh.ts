/**
 * What the browser does when the server says something changed and didn't say
 * what.
 *
 * The server's side of this is server/liveness.ts: a route that changed
 * something and announced nothing precise sends `api_changed` with its path.
 * There is deliberately no table here mapping paths to query keys — a table
 * is a thing to keep up to date, and keeping it up to date is exactly the job
 * that was being forgotten. So this does the blunt, correct thing: it drops
 * every cached answer and asks again for the ones on screen.
 *
 * It is only ever the floor. Every busy path — tokens moving, dice, chat,
 * sheets — announces precisely and never reaches here, so this fires on
 * deliberate single acts: somebody adds a folder, edits initiative, puts
 * something in a shop. A sweep of the queries actually mounted is nothing
 * next to a reload, which is what the alternative was.
 *
 * Bursts are collapsed. Several changes landing together cost one sweep, not
 * one each.
 */

/**
 * One call per quiet window, however many times it is poked.
 *
 * The first poke starts the window and the sweep happens at the end of it, so
 * a burst of six costs one — and the sweep sees all six, rather than the
 * first and then five more sweeps.
 */
export function coalesce(sweep: () => void, waitMs = 300): () => void {
  let timer: ReturnType<typeof setTimeout> | null = null;
  return () => {
    if (timer !== null) return;
    timer = setTimeout(() => {
      timer = null;
      sweep();
    }, waitMs);
  };
}

/** Is this message the server's "something changed, go and look again"? */
export function isApiChanged(data: unknown): data is { type: "api_changed"; path: string; method: string } {
  return !!data && typeof data === "object" && (data as any).type === "api_changed";
}
