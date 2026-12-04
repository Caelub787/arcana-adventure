export interface BlockingSegment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  type: 'wall' | 'door' | 'window';
}

export interface VisionPolygon {
  tokenX: number;
  tokenY: number;
  radius: number;
  points: { x: number; y: number }[];
}

interface RayIntersection {
  x: number;
  y: number;
  dist: number;
  angle: number;
}

export function getBlockingSegments(
  walls: Array<{ x1: number; y1: number; x2: number; y2: number; wallType: string; oneWayDirection?: string | null }>,
  doors: Array<{ x1: number; y1: number; x2: number; y2: number; isOpen: boolean; blocksVisionWhenClosed: boolean }>,
  windows: Array<{ x1: number; y1: number; x2: number; y2: number; shutterClosed: boolean }>
): BlockingSegment[] {
  const segments: BlockingSegment[] = [];

  for (const wall of walls) {
    if (wall.wallType === 'transparent' || wall.wallType === 'invisible') continue;
    segments.push({
      x1: wall.x1,
      y1: wall.y1,
      x2: wall.x2,
      y2: wall.y2,
      type: 'wall',
    });
  }

  for (const door of doors) {
    if (!door.isOpen && door.blocksVisionWhenClosed) {
      segments.push({
        x1: door.x1,
        y1: door.y1,
        x2: door.x2,
        y2: door.y2,
        type: 'door',
      });
    }
  }

  for (const win of windows) {
    if (win.shutterClosed) {
      segments.push({
        x1: win.x1,
        y1: win.y1,
        x2: win.x2,
        y2: win.y2,
        type: 'window',
      });
    }
  }

  return segments;
}

function lineSegmentIntersection(
  rx1: number, ry1: number, rx2: number, ry2: number,
  sx1: number, sy1: number, sx2: number, sy2: number
): { x: number; y: number; t: number; u: number } | null {
  const dx = rx2 - rx1;
  const dy = ry2 - ry1;
  const ex = sx2 - sx1;
  const ey = sy2 - sy1;

  const denom = dx * ey - dy * ex;
  if (Math.abs(denom) < 1e-10) return null;

  const t = ((sx1 - rx1) * ey - (sy1 - ry1) * ex) / denom;
  const u = ((sx1 - rx1) * dy - (sy1 - ry1) * dx) / denom;

  if (t < 0 || u < 0 || u > 1) return null;

  return {
    x: rx1 + t * dx,
    y: ry1 + t * dy,
    t,
    u,
  };
}

/**
 * How near a wall's end a hit has to be before it counts as hitting the end
 * rather than the wall. In map pixels, deliberately.
 *
 * It used to be a fraction of the wall's length, which meant a 20 pixel wall
 * and a 2000 pixel wall disagreed about what "the end" was by two orders of
 * magnitude: corners held on some walls and leaked on others depending on
 * how long somebody happened to draw them.
 */
const ENDPOINT_WORLD_MARGIN = 0.5;

/**
 * How close two wall ends have to be to count as the same corner.
 *
 * Walls drawn by hand rarely land on exactly the same coordinate. A gap of
 * a pixel is not a doorway, and treating it as one lets sight leak out of a
 * sealed room; treating a real pixel-wide gap as shut costs nobody anything.
 */
const CORNER_TOLERANCE = 2;

interface PreparedSegment extends BlockingSegment {
  /** Another wall ends here too, so this end is a corner and must stop sight. */
  cornerAtStart: boolean;
  cornerAtEnd: boolean;
  /** ENDPOINT_WORLD_MARGIN as a fraction of this wall's own length. */
  endMargin: number;
}

/**
 * Work out which wall ends are corners, once per set of walls.
 *
 * Done with a grid of buckets and a real distance test rather than by
 * rounding coordinates to a key: rounding puts a boundary somewhere, and two
 * ends either side of it (2.4 and 2.6, say) would be read as a gap in a wall
 * that is plainly joined on screen.
 */
function prepareSegments(segments: BlockingSegment[]): PreparedSegment[] {
  const ends: { x: number; y: number; seg: number; start: boolean }[] = [];
  for (let i = 0; i < segments.length; i++) {
    ends.push({ x: segments[i].x1, y: segments[i].y1, seg: i, start: true });
    ends.push({ x: segments[i].x2, y: segments[i].y2, seg: i, start: false });
  }

  const cell = (v: number) => Math.floor(v / CORNER_TOLERANCE);
  const buckets = new Map<string, typeof ends>();
  for (const e of ends) {
    const key = `${cell(e.x)},${cell(e.y)}`;
    const list = buckets.get(key);
    if (list) list.push(e);
    else buckets.set(key, [e]);
  }

  const prepared: PreparedSegment[] = segments.map((seg) => ({
    ...seg,
    cornerAtStart: false,
    cornerAtEnd: false,
    endMargin: Math.min(0.5, ENDPOINT_WORLD_MARGIN / Math.max(1e-6, Math.hypot(seg.x2 - seg.x1, seg.y2 - seg.y1))),
  }));

  const near = CORNER_TOLERANCE * CORNER_TOLERANCE;
  for (const e of ends) {
    const cx = cell(e.x), cy = cell(e.y);
    let joined = false;
    for (let gx = cx - 1; gx <= cx + 1 && !joined; gx++) {
      for (let gy = cy - 1; gy <= cy + 1 && !joined; gy++) {
        for (const other of buckets.get(`${gx},${gy}`) ?? []) {
          // A wall's own two ends meeting would only mean somebody drew a
          // wall of no length; that is not a corner.
          if (other.seg === e.seg) continue;
          const dx = other.x - e.x, dy = other.y - e.y;
          if (dx * dx + dy * dy <= near) { joined = true; break; }
        }
      }
    }
    if (!joined) continue;
    if (e.start) prepared[e.seg].cornerAtStart = true;
    else prepared[e.seg].cornerAtEnd = true;
  }

  return prepared;
}

/**
 * Preparing is the same work for every token on the map, and the overlay
 * hands the same array to all of them, so it is done once per array.
 */
const preparedCache = new WeakMap<BlockingSegment[], PreparedSegment[]>();
function prepared(segments: BlockingSegment[]): PreparedSegment[] {
  const hit = preparedCache.get(segments);
  if (hit) return hit;
  const made = prepareSegments(segments);
  preparedCache.set(segments, made);
  return made;
}

/**
 * Does a hit this close to the end of a wall stop the ray?
 *
 * At a corner, always: two walls meeting leave no gap, and a ray aimed
 * exactly at the join used to slip between them because each wall assumed
 * the other would stop it. That is the leak that let a token in a sealed
 * room see the floor outside, as one thin wedge poking out of the corner.
 *
 * At a free end, never: the ray only grazes the very tip, and stopping it
 * there hangs a hairline shadow off the end of every wall.
 */
function endStopsRay(seg: PreparedSegment, u: number): boolean {
  return u < 0.5 ? seg.cornerAtStart : seg.cornerAtEnd;
}

/** Closest approach of a point to a segment, for throwing far walls away. */
function distToSegment(px: number, py: number, seg: BlockingSegment): number {
  const dx = seg.x2 - seg.x1;
  const dy = seg.y2 - seg.y1;
  const lenSq = dx * dx + dy * dy;
  if (lenSq < 1e-12) return Math.hypot(px - seg.x1, py - seg.y1);
  let t = ((px - seg.x1) * dx + (py - seg.y1) * dy) / lenSq;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (seg.x1 + t * dx), py - (seg.y1 + t * dy));
}

/**
 * The walls a token at this spot could possibly be stopped by.
 *
 * Every ray used to be tested against every wall on the map, so a big
 * dungeon cost hundreds of thousands of intersection tests per token per
 * move. A wall further away than the token can see cannot be hit by any of
 * its rays, and checking that once per wall beats checking it once per ray.
 */
function withinReach(segs: PreparedSegment[], x: number, y: number, radius: number): PreparedSegment[] {
  if (segs.length < 16) return segs;
  return segs.filter((s) => distToSegment(x, y, s) <= radius);
}

function castRay(
  originX: number,
  originY: number,
  angle: number,
  visionRadius: number,
  segments: PreparedSegment[]
): RayIntersection {
  const farX = originX + Math.cos(angle) * visionRadius;
  const farY = originY + Math.sin(angle) * visionRadius;

  let closestDist = visionRadius;
  let closestX = farX;
  let closestY = farY;

  for (const seg of segments) {
    const hit = lineSegmentIntersection(
      originX, originY, farX, farY,
      seg.x1, seg.y1, seg.x2, seg.y2
    );
    if (!hit || hit.t <= 1e-6) continue;
    if ((hit.u < seg.endMargin || hit.u > 1 - seg.endMargin) && !endStopsRay(seg, hit.u)) continue;

    const dist = hit.t * visionRadius;
    if (dist < closestDist) {
      closestDist = dist;
      closestX = hit.x;
      closestY = hit.y;
    }
  }

  return { x: closestX, y: closestY, dist: closestDist, angle };
}

function normalizeAngle(a: number): number {
  while (a > Math.PI) a -= 2 * Math.PI;
  while (a < -Math.PI) a += 2 * Math.PI;
  return a;
}

export function calculateVisionPolygon(
  tokenX: number,
  tokenY: number,
  visionRadius: number,
  blockingSegments: BlockingSegment[],
  fineDetail = false
): VisionPolygon {
  if (visionRadius <= 0) {
    return { tokenX, tokenY, radius: visionRadius, points: [] };
  }

  const reachable = withinReach(prepared(blockingSegments), tokenX, tokenY, visionRadius);

  const angles: number[] = [];
  const EPSILON = 0.001;

  // Three rays at every wall end: one either side to get round it, and one
  // straight at it so the shape has a real vertex there instead of a chord
  // cutting the corner off.
  for (const seg of reachable) {
    const a1 = Math.atan2(seg.y1 - tokenY, seg.x1 - tokenX);
    const a2 = Math.atan2(seg.y2 - tokenY, seg.x2 - tokenX);
    angles.push(a1 - EPSILON, a1, a1 + EPSILON);
    angles.push(a2 - EPSILON, a2, a2 + EPSILON);
  }

  const STEP = fineDetail ? Math.PI / 180 : Math.PI / 90;
  for (let a = -Math.PI; a < Math.PI; a += STEP) {
    angles.push(a);
  }

  /*
   * Cast each direction once.
   *
   * Every wall contributes three rays per end, and at a corner two walls
   * share that end, so the same direction was being traced twice. Sorting
   * first and dropping the repeats is far cheaper than tracing them: in a
   * room grid, where nearly every corner is shared, it is most of a half.
   */
  angles.sort((a, b) => a - b);
  const rayResults: RayIntersection[] = [];
  let lastCast = -Infinity;
  for (const angle of angles) {
    if (angle - lastCast <= 1e-9) continue;
    lastCast = angle;
    rayResults.push(castRay(tokenX, tokenY, angle, visionRadius, reachable));
  }

  const uniqueResults: RayIntersection[] = [];
  let lastAngle = -Infinity;
  for (const r of rayResults) {
    if (r.angle - lastAngle > 1e-6) {
      uniqueResults.push(r);
      lastAngle = r.angle;
    } else if (uniqueResults.length > 0) {
      const prev = uniqueResults[uniqueResults.length - 1];
      if (r.dist < prev.dist) {
        uniqueResults[uniqueResults.length - 1] = r;
      }
    }
  }

  return {
    tokenX,
    tokenY,
    radius: visionRadius,
    points: uniqueResults.map(r => ({ x: r.x, y: r.y })),
  };
}

function pointInPolygon(px: number, py: number, poly: { x: number; y: number }[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const yi = poly[i].y, yj = poly[j].y;
    if ((yi > py) !== (yj > py) &&
        px < (poly[j].x - poly[i].x) * (py - yi) / (yj - yi) + poly[i].x) {
      inside = !inside;
    }
  }
  return inside;
}

function clipSegmentToPolygon(
  ax: number, ay: number, bx: number, by: number,
  poly: { x: number; y: number }[]
): { x: number; y: number }[] {
  const intersections: { x: number; y: number; t: number }[] = [];
  for (let i = 0; i < poly.length; i++) {
    const j = (i + 1) % poly.length;
    const hit = lineSegmentIntersection(
      ax, ay, bx, by,
      poly[i].x, poly[i].y, poly[j].x, poly[j].y
    );
    if (hit && hit.t > 1e-6 && hit.t < 1 - 1e-6) {
      intersections.push({ x: hit.x, y: hit.y, t: hit.t });
    }
  }
  intersections.sort((a, b) => a.t - b.t);
  return intersections;
}

export function calculateVisionInLight(
  tokenX: number,
  tokenY: number,
  lightX: number,
  lightY: number,
  lightRadius: number,
  blockingSegments: BlockingSegment[],
  precomputedLightPoly?: VisionPolygon
): VisionPolygon {
  if (lightRadius <= 0) {
    return { tokenX, tokenY, radius: lightRadius, points: [] };
  }

  const lightPoly = precomputedLightPoly || calculateVisionPolygon(lightX, lightY, lightRadius, blockingSegments);
  if (lightPoly.points.length < 3) {
    return { tokenX, tokenY, radius: lightRadius, points: [] };
  }

  const lp = lightPoly.points;

  const distToLight = Math.hypot(lightX - tokenX, lightY - tokenY);
  const insideLight = distToLight <= lightRadius;
  const maxReach = distToLight + lightRadius + 50;

  const lightAngle = Math.atan2(lightY - tokenY, lightX - tokenX);
  const angularSpan = insideLight
    ? Math.PI
    : Math.asin(Math.min(1, lightRadius / Math.max(1, distToLight)));

  // Light and sight follow the same rule about corners now. They used to
  // each keep their own idea of which wall ends were joined, and disagreed.
  const reachable = withinReach(prepared(blockingSegments), tokenX, tokenY, maxReach);

  const angles: number[] = [];
  const EPSILON = 0.001;

  for (const seg of blockingSegments) {
    const a1 = Math.atan2(seg.y1 - tokenY, seg.x1 - tokenX);
    const a2 = Math.atan2(seg.y2 - tokenY, seg.x2 - tokenX);
    for (const a of [a1, a2]) {
      if (insideLight) {
        angles.push(a - EPSILON, a, a + EPSILON);
      } else {
        const diff = normalizeAngle(a - lightAngle);
        if (Math.abs(diff) <= angularSpan + 0.5) {
          angles.push(a - EPSILON, a, a + EPSILON);
        }
      }
    }
  }

  for (let i = 0; i < lp.length; i++) {
    const a = Math.atan2(lp[i].y - tokenY, lp[i].x - tokenX);
    if (insideLight) {
      angles.push(a - EPSILON, a, a + EPSILON);
    } else {
      const diff = normalizeAngle(a - lightAngle);
      if (Math.abs(diff) <= angularSpan + 0.5) {
        angles.push(a - EPSILON, a, a + EPSILON);
      }
    }
  }

  if (!insideLight && distToLight > lightRadius) {
    const tangentAngle = Math.asin(Math.min(1, lightRadius / distToLight));
    angles.push(
      lightAngle - tangentAngle - EPSILON,
      lightAngle - tangentAngle,
      lightAngle - tangentAngle + EPSILON,
      lightAngle + tangentAngle - EPSILON,
      lightAngle + tangentAngle,
      lightAngle + tangentAngle + EPSILON
    );
  }

  const STEP = insideLight ? Math.PI / 90 : Math.min(Math.PI / 90, angularSpan / 30);
  const sweepStart = insideLight ? -Math.PI : lightAngle - angularSpan - STEP * 2;
  const sweepEnd = insideLight ? Math.PI : lightAngle + angularSpan + STEP * 2;
  for (let a = sweepStart; a <= sweepEnd; a += STEP) {
    angles.push(a);
  }

  const tokenInsideLight = pointInPolygon(tokenX, tokenY, lp);
  const rayResults: RayIntersection[] = [];

  for (const angle of angles) {
    const ray = castRay(tokenX, tokenY, angle, maxReach, reachable);
    const wallDist = ray.dist;

    const cosA = Math.cos(angle);
    const sinA = Math.sin(angle);
    const extDist = wallDist + 4;
    const extX = tokenX + cosA * extDist;
    const extY = tokenY + sinA * extDist;
    const crossings = clipSegmentToPolygon(tokenX, tokenY, extX, extY, lp);

    let bestX = 0, bestY = 0, bestDist = -1;

    if (crossings.length === 0) {
      if (tokenInsideLight) {
        bestX = ray.x;
        bestY = ray.y;
        bestDist = wallDist;
      }
    } else {
      let inside = tokenInsideLight;
      let lastEntryDist = -1;
      let lastEntryX = 0, lastEntryY = 0;

      for (const c of crossings) {
        const cDist = Math.hypot(c.x - tokenX, c.y - tokenY);
        if (!inside) {
          lastEntryX = c.x;
          lastEntryY = c.y;
          lastEntryDist = cDist;
        }
        if (inside && cDist <= wallDist + 1) {
          if (cDist > bestDist) {
            bestX = c.x;
            bestY = c.y;
            bestDist = cDist;
          }
        }
        inside = !inside;
      }

      if (inside && wallDist > bestDist) {
        bestX = ray.x;
        bestY = ray.y;
        bestDist = wallDist;
      }

      if (bestDist <= 0 && lastEntryDist > 0 && lastEntryDist <= wallDist + 1) {
        bestX = lastEntryX;
        bestY = lastEntryY;
        bestDist = lastEntryDist;
      }
    }

    if (bestDist > 0) {
      rayResults.push({ x: bestX, y: bestY, dist: bestDist, angle });
    }
  }

  if (rayResults.length === 0) {
    return { tokenX, tokenY, radius: lightRadius, points: [] };
  }

  rayResults.sort((a, b) => a.angle - b.angle);

  const uniqueResults: RayIntersection[] = [];
  let lastAngle = -Infinity;
  for (const r of rayResults) {
    if (r.angle - lastAngle > 1e-6) {
      uniqueResults.push(r);
      lastAngle = r.angle;
    } else if (uniqueResults.length > 0) {
      const prev = uniqueResults[uniqueResults.length - 1];
      if (r.dist > prev.dist) {
        uniqueResults[uniqueResults.length - 1] = r;
      }
    }
  }

  return {
    tokenX,
    tokenY,
    radius: lightRadius,
    points: uniqueResults.map(r => ({ x: r.x, y: r.y })),
  };
}

/**
 * Can one spot see another? The same rules as a ray in the sweep, so the
 * answer never disagrees with the shape drawn on screen.
 */
export function isPointVisible(
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  blockingSegments: BlockingSegment[]
): boolean {
  const reach = Math.hypot(toX - fromX, toY - fromY);
  for (const seg of withinReach(prepared(blockingSegments), fromX, fromY, reach)) {
    const hit = lineSegmentIntersection(
      fromX, fromY, toX, toY,
      seg.x1, seg.y1, seg.x2, seg.y2
    );
    if (!hit || hit.t <= 1e-6 || hit.t >= 1) continue;
    if ((hit.u < seg.endMargin || hit.u > 1 - seg.endMargin) && !endStopsRay(seg, hit.u)) continue;
    return false;
  }
  return true;
}
