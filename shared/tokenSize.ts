/**
 * How many squares a creature takes up.
 *
 * One rule, in one place. There were three copies of it — the battlemap's,
 * the area-of-effect maths, and the server's collision check — and all three
 * said the same wrong thing: Large took one square, Huge took two. A Large
 * creature standing in a single square is the sort of thing that looks
 * merely untidy until two of them walk through each other.
 *
 *   Tiny, Small, Medium   1x1
 *   Large                 2x2   (4 squares)
 *   Huge                  3x3   (9 squares)
 *   Gargantuan            4x4   (16 squares)
 *
 * Gargantuan is not one of the sizes a C.A. sheet offers; it is here for the
 * older system, which does, and because a size bigger than Huge taking fewer
 * squares than Huge would be a trap waiting for whoever adds it.
 *
 * Read loosely on purpose: the value arrives from a sheet a person typed
 * into, from an older species row, or from nothing at all, so anything
 * unrecognised is one square rather than an error.
 */
export const TOKEN_SPANS: Record<string, number> = {
  tiny: 1,
  small: 1,
  medium: 1,
  large: 2,
  huge: 3,
  gargantuan: 4,
};

/** The width of a creature of this size, in squares. Unknown sizes are one. */
export function tokenGridSpan(size: string | null | undefined): number {
  return TOKEN_SPANS[String(size ?? "").trim().toLowerCase()] ?? 1;
}

/** How many squares it covers altogether — 4 for Large, 9 for Huge. */
export const tokenGridArea = (size: string | null | undefined) => tokenGridSpan(size) ** 2;
