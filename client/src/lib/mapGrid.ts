/**
 * Turning a point on the screen into a square on the battlemap.
 *
 * Two steps that have to be done the same way everywhere, and were not.
 *
 * The map sits inside a very large scrolling world whose origin is offset by
 * MAP_OFFSET, and it is panned and zoomed, so a point on the screen has to
 * be put back into world coordinates before anything can be said about which
 * square it is in.
 *
 * Then it has to be snapped, and this is where it went wrong. A token is
 * drawn as a gridSize box anchored at its TOP-LEFT corner, so to land in the
 * square under the pointer that corner must be the top-left of that square —
 * which is a floor, not a round. Rounding snaps to the nearest grid LINE, so
 * a point anywhere past a square's own midpoint snaps to the next square
 * over: wrong about half the time on each axis, and so right only about a
 * quarter of the time. "Rarely goes where I dropped it" is exactly what that
 * looks like.
 *
 * Click-to-place was fixed for this. Drag-and-drop, twenty lines away in the
 * same file, kept its own copy and kept the bug — which is why the rule
 * lives here now instead of being written out wherever it is needed.
 */

/** The container offset the world is drawn at (matches the CSS). */
export const MAP_OFFSET = 9000;

export interface View {
  pan: { x: number; y: number };
  zoom: number;
}

/** A point measured from the map container's top-left, as world coordinates. */
export function screenToWorld(screenX: number, screenY: number, view: View): { x: number; y: number } {
  return {
    x: ((screenX + MAP_OFFSET - view.pan.x) / view.zoom) - MAP_OFFSET,
    y: ((screenY + MAP_OFFSET - view.pan.y) / view.zoom) - MAP_OFFSET,
  };
}

/**
 * Where to put a token so it lands under the point.
 *
 * With the grid on, the answer is the top-left corner of the square the
 * point is in — the floor. With the grid off there is no square to land in,
 * so the token is centred on the point instead, which is what a person
 * dropping something on a gridless map means by "there".
 */
export function snapToCell(
  world: { x: number; y: number },
  gridSize: number,
  gridEnabled: boolean,
): { x: number; y: number } {
  if (!gridEnabled || !(gridSize > 0)) {
    return { x: world.x - gridSize / 2, y: world.y - gridSize / 2 };
  }
  return {
    x: Math.floor(world.x / gridSize) * gridSize,
    y: Math.floor(world.y / gridSize) * gridSize,
  };
}

/** The whole journey: a point on the screen to where a token should sit. */
export function screenToCell(
  screenX: number, screenY: number, view: View, gridSize: number, gridEnabled: boolean,
): { x: number; y: number } {
  return snapToCell(screenToWorld(screenX, screenY, view), gridSize, gridEnabled);
}

/** Which square a world point is in, as whole numbers. */
export function cellOf(world: { x: number; y: number }, gridSize: number): { col: number; row: number } {
  return { col: Math.floor(world.x / gridSize), row: Math.floor(world.y / gridSize) };
}
