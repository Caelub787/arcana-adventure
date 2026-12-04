/**
 * Nobody reloads the page to see fog.
 *
 * The failure here is silent, which is what makes it worth a test. Whoever
 * changes a wall sees the change immediately, because their own browser
 * made it; everyone else keeps the old fog and has no reason to think
 * anything is wrong, so it never gets reported, it just makes the map feel
 * unreliable.
 *
 * Two halves have to agree: the server announces something for every fog
 * change, and the overlay listens for everything the server announces. They
 * live in different files and have drifted apart twice, so this reads both
 * and compares them.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";

const routes = readFileSync(new URL("../../../../server/routes.ts", import.meta.url), "utf8");
const overlay = readFileSync(new URL("./FogOfWarOverlay.tsx", import.meta.url), "utf8");

/** Routes that change a scene's walls, doors, windows, lights or zones. */
const FOG_ROUTE = /app\.(post|put|delete)\("(\/api\/(?:scenes\/:\w+\/)?(?:walls|doors|windows|lights|vision-zones)[^"]*)"/g;

/** The body of one route handler, from its app.X( line to the next one. */
function bodies(): { path: string; verb: string; body: string }[] {
  const found: { path: string; verb: string; body: string }[] = [];
  const starts = [...routes.matchAll(/app\.(get|post|put|delete|patch)\("([^"]+)"/g)];
  for (let i = 0; i < starts.length; i++) {
    const m = starts[i];
    const from = m.index!;
    const to = i + 1 < starts.length ? starts[i + 1].index! : routes.length;
    found.push({ verb: m[1], path: m[2], body: routes.slice(from, to) });
  }
  return found;
}

const fogRoutes = bodies().filter(
  (r) => r.verb !== "get" && new RegExp(FOG_ROUTE.source).test(`app.${r.verb}("${r.path}"`),
);

/** Message types the overlay acts on. */
const listened = new Set(
  (/const FOG_MESSAGES = new Set\(\[([\s\S]*?)\]\)/.exec(overlay)?.[1] ?? "")
    .match(/'([^']+)'/g)?.map((s) => s.slice(1, -1)) ?? [],
);

describe("every fog change reaches everyone", () => {
  it("found the routes and the listener", () => {
    expect(fogRoutes.length).toBeGreaterThanOrEqual(20);
    expect(listened.size).toBeGreaterThanOrEqual(10);
  });

  it("announces something from every route that changes fog", () => {
    const silent = fogRoutes
      .filter((r) => !/broadcastToCampaign|announceGeometry/.test(r.body))
      .map((r) => `${r.verb.toUpperCase()} ${r.path}`);
    expect(silent, `\nThese change the map and tell nobody:\n${silent.join("\n")}`).toEqual([]);
  });

  it("listens for every message those routes send", () => {
    const sent = new Set<string>();
    for (const r of fogRoutes) {
      for (const m of r.body.matchAll(/type:\s*["'`]([a-z_]+)["'`]/g)) sent.add(m[1]);
      // announceGeometry takes the type as its second argument.
      for (const m of r.body.matchAll(/announceGeometry\([^,]+,\s*["']([a-z_]+)["']/g)) sent.add(m[1]);
    }
    const deaf = [...sent].filter((t) => !listened.has(t)).sort();
    expect(deaf, `\nThe server sends these and the overlay ignores them:\n${deaf.join("\n")}`).toEqual([]);
  });

  it("refreshes every query the fog is built from", () => {
    // A message that refreshes four of the five leaves one stale, and which
    // one depends on what changed, which is the hardest kind of bug to see.
    const queries = (/const FOG_QUERIES = \[([^\]]*)\]/.exec(overlay)?.[1] ?? "")
      .match(/'([^']+)'/g)?.map((s) => s.slice(1, -1)) ?? [];
    const used = [...overlay.matchAll(/queryKey: \['(scene-[a-z-]+)', sceneId\]/g)].map((m) => m[1]);
    for (const q of new Set(used)) {
      expect(queries, `${q} is read but never refreshed`).toContain(q);
    }
  });

  it("drops a message meant for a different scene", () => {
    // Several scenes can be loaded at once; refreshing on another one's
    // walls is wasted work on every client in the campaign.
    expect(overlay).toMatch(/msg\.sceneId && msg\.sceneId !== sceneId/);
  });

  it("stops listening when it goes away", () => {
    const at = overlay.indexOf("FOG_MESSAGES.has(msg.type)");
    expect(at).toBeGreaterThan(0);
    expect(overlay.slice(at, at + 600)).toContain("off?.()");
  });
});
