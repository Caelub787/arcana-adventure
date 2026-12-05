/**
 * What the item smith has spent this month, and the line it will not cross.
 *
 * The point of this file is a promise: the smith cannot run the API budget
 * dry, however much it is used. Not "shouldn't" — every call is priced from
 * the token counts the API itself reports, written down, and added up before
 * the next one is allowed to start. When the month's total reaches the cap,
 * the smith stops answering and says so, and nothing else in the app is
 * affected.
 *
 * Money is kept in millionths of a dollar as whole numbers. A month of
 * fractions of a cent added up as floating point drifts; integers don't, and
 * a micro-dollar is small enough that rounding each call costs nothing.
 *
 * The cap counts *spend*, not calls, so it holds whatever the smith is asked
 * to do: a hundred small questions and one enormous one are measured the
 * same way.
 */
/**
 * The pool is reached for when a query is about to run, not when this file
 * loads. The sums above it are pure arithmetic, and a module that insists on
 * a database connection to be imported cannot be tested without one.
 */
const poolOf = async () => (await import("./db")).pool;

/** Dollars per million tokens, per model. Cache reads are the cheap path the design leans on. */
interface Rates { input: number; output: number; cacheWrite: number; cacheRead: number }
const RATES: Record<string, Rates> = {
  // Writing to the cache costs more than ordinary input once (1.25x for the
  // five-minute cache, 2x for the hour), reading from it costs a twentieth.
  "claude-sonnet-5-5": { input: 2, output: 10, cacheWrite: 4, cacheRead: 0.1 },
  "claude-haiku-5-5": { input: 0.1, output: 0.5, cacheWrite: 0.2, cacheRead: 0.01 },
  "claude-opus-5-5": { input: 4, output: 20, cacheWrite: 8, cacheRead: 0.2 },
};
/** An unknown model is priced as the dearest one we know, so a surprise can only cost less than we counted. */
const DEAREST: Rates = { input: 4, output: 20, cacheWrite: 8, cacheRead: 0.2 };
export const ratesFor = (model: string): Rates => RATES[model] ?? DEAREST;
export const knownModel = (model: string) => model in RATES;

export interface Usage {
  input_tokens?: number | null;
  output_tokens?: number | null;
  cache_creation_input_tokens?: number | null;
  cache_read_input_tokens?: number | null;
}

/** What one call cost, in millionths of a dollar, rounded up so we never undercount. */
export function microUsdOf(model: string, u: Usage): number {
  const r = ratesFor(model);
  const n = (v: number | null | undefined) => Math.max(0, Math.round(Number(v ?? 0)));
  const dollars =
    (n(u.input_tokens) * r.input +
      n(u.output_tokens) * r.output +
      n(u.cache_creation_input_tokens) * r.cacheWrite +
      n(u.cache_read_input_tokens) * r.cacheRead) / 1_000_000;
  return Math.ceil(dollars * 1_000_000);
}

/** The cap, in millionths of a dollar. Set ITEM_SMITH_MONTHLY_USD to move it. */
export function capMicroUsd(): number {
  const raw = Number(process.env.ITEM_SMITH_MONTHLY_USD);
  const dollars = Number.isFinite(raw) && raw > 0 ? raw : 90;
  return Math.round(dollars * 1_000_000);
}

/** "2026-11" — UTC, so the month doesn't turn twice for someone travelling. */
export const monthKey = (at: Date = new Date()) =>
  `${at.getUTCFullYear()}-${String(at.getUTCMonth() + 1).padStart(2, "0")}`;

/** What this month has cost so far. */
export async function spentThisMonth(month = monthKey()): Promise<{ micro: number; known: boolean }> {
  try {
    const { rows } = await (await poolOf()).query(
      `SELECT COALESCE(SUM(micro_usd), 0)::bigint AS total FROM item_smith_spend WHERE month = $1`,
      [month],
    );
    return { micro: Number(rows[0]?.total ?? 0), known: true };
  } catch (e: any) {
    // Can't read the ledger: assume the worst rather than spend blind, but
    // say that is what this is. Reported as a real number it reads as "you
    // have spent your whole budget", which is a lie, and a lie that blocks
    // everything and sends somebody looking for money they never spent.
    console.error("Item smith: couldn't read the spend ledger:", e?.message || e);
    return { micro: capMicroUsd(), known: false };
  }
}

export interface Budget {
  /** Millionths of a dollar. */
  usedMicro: number;
  capMicro: number;
  month: string;
  /** False once the month's spend has reached the cap. */
  room: boolean;
  /**
   * Is `usedMicro` a real figure?
   *
   * False means the ledger could not be read and this is the cap standing
   * in for it, so that nothing spends blind. Worth telling apart: shown as
   * a plain number it says "you have spent ninety dollars", which is a
   * different thing from "I do not know what you have spent" and sends
   * somebody hunting for money that was never spent.
   */
  known: boolean;
}

export async function budget(): Promise<Budget> {
  const month = monthKey();
  const { micro: usedMicro, known } = await spentThisMonth(month);
  const capMicro = capMicroUsd();
  return { usedMicro, capMicro, month, room: usedMicro < capMicro, known };
}

/**
 * Write down what a call cost.
 *
 * Called after every request to the API, whether it ended well or not: one
 * that failed late still burned the tokens it had already read. A ledger
 * write that itself fails is logged and swallowed — losing one row is better
 * than failing the person's request, and every other row still counts.
 */
export async function record(model: string, u: Usage): Promise<number> {
  const micro = microUsdOf(model, u);
  const n = (v: number | null | undefined) => Math.max(0, Math.round(Number(v ?? 0)));
  try {
    await (await poolOf()).query(
      `INSERT INTO item_smith_spend (month, model, input_tokens, output_tokens, cache_write_tokens, cache_read_tokens, micro_usd)
       VALUES ($1, $2, $3, $4, $5, $6, $7)`,
      [monthKey(), model, n(u.input_tokens), n(u.output_tokens), n(u.cache_creation_input_tokens), n(u.cache_read_input_tokens), micro],
    );
  } catch (e: any) {
    console.error("Item smith: couldn't write to the spend ledger:", e?.message || e);
  }
  return micro;
}

/**
 * What the month went on, model by model.
 *
 * Because "the budget is spent" is not an answer when the conversations
 * were free. Two quite different things spend here: a turn against the
 * API when the owner's computer is off, and looking at the picture
 * library, which needs a model that can see and so cannot run on the
 * computer at all. One line each, so which it was is never a guess.
 */
export async function spendByModel(month = monthKey()): Promise<{ model: string; micro: number; calls: number }[]> {
  try {
    const { rows } = await (await poolOf()).query(
      `SELECT model, COALESCE(SUM(micro_usd), 0)::bigint AS micro, COUNT(*)::int AS calls
         FROM item_smith_spend WHERE month = $1 GROUP BY model ORDER BY micro DESC`,
      [month],
    );
    return rows.map((r: any) => ({ model: String(r.model), micro: Number(r.micro), calls: Number(r.calls) }));
  } catch (e: any) {
    console.error("Item smith: couldn't read the spend breakdown:", e?.message || e);
    return [];
  }
}

/** "$1.42" from millionths of a dollar. */
export const usd = (micro: number) => `$${(micro / 1_000_000).toFixed(2)}`;
