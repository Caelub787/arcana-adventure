/**
 * The ladder behind the ? by Rank is a promise about what ranking up does.
 * Every number in it has to be what the sheet's own formulas give at that
 * Pillar, or the table lies the moment someone reads it.
 */
import { describe, it, expect } from "vitest";
import { parseFormula, evaluate } from "@shared/agnostic/formula";

// The kit reaches the database through its import chain; a connection string
// gets past the guard in server/db.ts, and nothing here opens a connection.
process.env.DATABASE_URL ||= "postgres://unused/unused";
const { rankTooltip, RANK_FORMULAS, FOCUS_FORMULA, RANKS, PILLARS, RANK_HELP } = await import("./ca");

/** A formula's value with these values on the sheet. */
const calc = (src: string, values: Record<string, number>) =>
  Number(evaluate(parseFormula(src), { ref: (path) => values[path.join(".")] ?? 0 }).value);

/** The ladder as rows: rank name, Pillar number, and the row's cells. */
function rows() {
  const out: Array<{ rank: string; pillar: number; pool: string; usable: string; focus: string }> = [];
  let rank = "";
  for (const line of rankTooltip().split("\n")) {
    if (line.startsWith("## ")) { rank = line.slice(3).split(" · ")[0]; continue; }
    const m = /^Pillar (\d) \| ([^|]+) \| ([^|]+) \| ([^|]+)$/.exec(line.trim());
    if (m) out.push({ rank, pillar: Number(m[1]), pool: m[2].trim(), usable: m[3].trim(), focus: m[4].trim() });
  }
  return out;
}
const num = (s: string) => Number(s.replace(/[,+]/g, ""));

describe("the rank ladder tooltip", () => {
  const ladder = rows();

  it("has every rank and every Pillar", () => {
    expect(ladder).toHaveLength(RANKS.length * PILLARS);
  });

  it("matches the sheet's own formulas on every Pillar", () => {
    for (const row of ladder) {
      const pool = num(row.pool.split(" to ")[0]);
      const ri = calc(RANK_FORMULAS.rank_index, { energy_pool: pool });
      const top = row.pool.includes(" to ") ? num(row.pool.split(" to ")[1]) : null;
      // The whole range sits on this Pillar, and one more point is the next one.
      if (top !== null) {
        expect(calc(RANK_FORMULAS.rank_index, { energy_pool: top })).toBe(ri);
        expect(calc(RANK_FORMULAS.rank_index, { energy_pool: top + 1 })).toBe(ri + 1);
      }
      expect(`${row.rank} Pillar ${row.pillar}`).toBe(
        evaluate(parseFormula(RANK_FORMULAS.rank), { ref: (p) => ({ rank_index: ri } as Record<string, number>)[p.join(".")] ?? 0 }).value,
      );
      expect(num(row.usable)).toBe(calc(RANK_FORMULAS.usable_energy, { rank_index: ri }));
      expect(num(row.focus)).toBe(calc(FOCUS_FORMULA, { rank_index: ri }));
    }
  });

  it("gives each rank's Health, Lifespan and Absorption limit as the sheet works them out", () => {
    const text = rankTooltip();
    RANKS.forEach((r, i) => {
      const ri = i * PILLARS;
      const heading = text.split("\n").find((l) => l.startsWith(`## ${r.name} `))!;
      expect(heading).toContain(`Max Health ${calc(RANK_FORMULAS.hp_max, { rank_index: ri }).toLocaleString("en-US")}`);
      expect(heading).toContain(`Lifespan ${calc(RANK_FORMULAS.lifespan, { rank_index: ri }).toLocaleString("en-US")} yrs`);
      expect(heading).toContain(`Absorption limit ${calc(RANK_FORMULAS.absorption_limit, { rank_index: ri }).toLocaleString("en-US")}`);
    });
  });

  it("says what each rank up adds", () => {
    expect(rankTooltip()).toContain("Rank up at 100 Energy Pool: Max Health +50, Max Focus +1, Lifespan +100 yrs, Absorption limit +30.");
    expect(rankTooltip()).toContain("Rank up at 1,000 Energy Pool: Max Health +50, Max Focus +1, Lifespan +100 yrs.");
  });

  it("no longer promises skill or attribute points", () => {
    for (const text of [rankTooltip(), RANK_HELP]) {
      expect(text).not.toMatch(/skill points?|attribute points?/i);
    }
  });
});
