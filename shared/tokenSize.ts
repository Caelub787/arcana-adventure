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

/**
 * Where a token stands once its creature changes size where it is (a
 * shapeshift): its middle stays on the same spot. A token's place is the
 * corner of its top left square, in map pixels, and it grows right and down
 * from there, so a person turning into a Huge bear would otherwise end up off
 * to one side of where they stood.
 *
 * It moves by whole squares (gridSize pixels each), so it stays lined up with
 * the grid whatever the grid's offset. One square into two can't be centred,
 * so the top left stays put there. And the way back is the same rule run the
 * other way, so shifting back lands on the very square the creature started
 * on (unless the map's edge got in the way: nothing stands off the map).
 */
export function respotForSize(
  x: number, y: number,
  fromSize: string | null | undefined, toSize: string | null | undefined,
  gridSize: number,
): { x: number; y: number } {
  const squares = Math.trunc((tokenGridSpan(toSize) - tokenGridSpan(fromSize)) / 2);
  const step = squares * (gridSize > 0 ? gridSize : 50);
  if (!step) return { x, y };
  return { x: Math.max(0, x - step), y: Math.max(0, y - step) };
}

/** How many squares it covers altogether — 4 for Large, 9 for Huge. */
export const tokenGridArea = (size: string | null | undefined) => tokenGridSpan(size) ** 2;

/** A creature's footprint on the grid, in whole cells. */
export interface Footprint { minCol: number; minRow: number; maxCol: number; maxRow: number }

export function footprintAt(col: number, row: number, size: string | null | undefined): Footprint {
  const span = tokenGridSpan(size);
  return { minCol: col, minRow: row, maxCol: col + span - 1, maxRow: row + span - 1 };
}

/**
 * The square of a creature's footprint nearest some other square.
 *
 * A big creature is measured from the part of it closest to where it is
 * going, not from its top-left corner. For a 1x1 that is the same square, so
 * nothing changes for most tokens; for a 3x3 it is the difference between
 * counting from the far corner and counting from the edge facing the move.
 *
 * Clamping each axis into the footprint's range gives that square directly:
 * inside the range means the creature is already level with the target on
 * that axis and the gap is zero there.
 */
export function nearestCellOf(f: Footprint, col: number, row: number): { col: number; row: number } {
  return {
    col: Math.min(Math.max(col, f.minCol), f.maxCol),
    row: Math.min(Math.max(row, f.minRow), f.maxRow),
  };
}
