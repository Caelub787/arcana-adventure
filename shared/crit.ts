// Natural 1s and natural highs. A roll whose deciding die lands on 1 is a
// Crit Fail, and on its highest face a Crit Success, and the roll's message
// says so. The same words everywhere: the dice button, a sheet's buttons and
// the chat line each roll leaves.

export type Crit = "success" | "fail";

export const CRIT_TEXT: Record<Crit, string> = { success: "Crit Success", fail: "Crit Fail" };

/** What one die's natural result is (a die with a single face is never a crit). */
export function critOf(sides: number, natural: number): Crit | undefined {
  if (!(sides > 1)) return undefined;
  if (natural === 1) return "fail";
  if (natural === sides) return "success";
  return undefined;
}

/**
 * The deciding die of a roll: the only die of the biggest size in it. A d20
 * with a d4 added (1d20 + 1d4) is decided by the d20; 2d6 has no deciding
 * die, so it's never a crit.
 */
export function critOfDice(dice: ReadonlyArray<{ sides: number; value: number }>): Crit | undefined {
  if (!dice.length) return undefined;
  const top = Math.max(...dice.map((d) => d.sides));
  const deciding = dice.filter((d) => d.sides === top);
  return deciding.length === 1 ? critOf(top, deciding[0].value) : undefined;
}

/** " · Crit Success", or nothing: added to a roll's name. */
export const critSuffix = (crit: Crit | undefined | null) => (crit ? ` · ${CRIT_TEXT[crit]}` : "");
