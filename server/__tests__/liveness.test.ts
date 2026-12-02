/**
 * The rule that makes a route live whether or not anybody remembered to.
 *
 * About a hundred and fifty routes changed something and told nobody, so the
 * only person who saw the change was whoever made it. Rather than a list of
 * which routes must announce themselves — a list that is the thing being
 * forgotten — a request that changed something and said nothing precise says
 * so on the way out. These pin the three parts of that: which requests count,
 * that a route doing its own announcement is left alone, and that a burst
 * costs one message.
 */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "fs";
import { liveness, markTold } from "../liveness";

/** A request and response pair close enough to Express for the middleware. */
function call(
  live: ReturnType<typeof liveness>,
  method: string,
  path: string,
  handler: () => void = () => {},
  status = 200,
) {
  const req: any = { method, path, baseUrl: "" };
  const finishers: (() => void)[] = [];
  const res: any = { statusCode: status, on: (ev: string, fn: () => void) => { if (ev === "finish") finishers.push(fn); } };
  live.middleware(req, res, () => {
    handler();
  });
  for (const f of finishers) f();
}

const spying = () => {
  const said: { path: string; method: string }[] = [];
  const live = liveness((path, method) => said.push({ path, method }), () => Date.now());
  return { said, live };
};

describe("which requests say anything", () => {
  it("says nothing for a read", () => {
    const { said, live } = spying();
    call(live, "GET", "/api/maps/1");
    call(live, "HEAD", "/api/maps/1");
    expect(said).toEqual([]);
  });

  it("says so for every way of changing something", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const { said, live } = spying();
      call(live, method, "/api/maps/1/layers");
      expect(said).toEqual([{ path: "/api/maps/1/layers", method }]);
    }
  });

  it("says nothing when the request was refused or broke", () => {
    // Nothing changed, so there is nothing to go and re-read.
    for (const status of [400, 401, 403, 404, 409, 500]) {
      const { said, live } = spying();
      call(live, "POST", "/api/maps/1/layers", () => {}, status);
      expect(said).toEqual([]);
    }
  });

  it("carries the path, so a browser knows what changed", () => {
    const { said, live } = spying();
    call(live, "DELETE", "/api/campaigns/abc/folders/xyz");
    expect(said[0].path).toBe("/api/campaigns/abc/folders/xyz");
  });
});

describe("leaving a route that announces itself alone", () => {
  it("says nothing when the route broadcast something precise", () => {
    // The whole point: a route with a real broadcast must not also get the
    // blunt one, or every token move would sweep every query in the app.
    const { said, live } = spying();
    call(live, "PATCH", "/api/tokens/1", () => markTold());
    expect(said).toEqual([]);
  });

  it("still says so when the broadcast happened in a different request", () => {
    // Two requests in flight at once must not cover for each other.
    const { said, live } = spying();
    call(live, "POST", "/api/a", () => markTold());
    call(live, "POST", "/api/b");
    expect(said.map((s) => s.path)).toEqual(["/api/b"]);
  });

  it("survives a broadcast marked after an await", () => {
    // Routes are async; the mark has to find its way back to the request it
    // came from however deep into the handler it happens.
    const { said, live } = spying();
    const req: any = { method: "POST", path: "/api/slow", baseUrl: "" };
    const finishers: (() => void)[] = [];
    const res: any = { statusCode: 200, on: (ev: string, fn: () => void) => { if (ev === "finish") finishers.push(fn); } };
    let done: Promise<void>;
    live.middleware(req, res, () => {
      done = (async () => { await Promise.resolve(); await Promise.resolve(); markTold(); })();
    });
    return done!.then(() => {
      for (const f of finishers) f();
      expect(said).toEqual([]);
    });
  });

  it("does nothing at all when marked outside a request", () => {
    // A broadcast from a background sweep or a websocket message, not a
    // route. It must not throw.
    expect(() => markTold()).not.toThrow();
  });
});

describe("a burst", () => {
  it("costs one message, not one each", () => {
    const said: string[] = [];
    let now = 1000;
    const live = liveness((path) => said.push(path), () => now);
    for (let i = 0; i < 10; i++) call(live, "PUT", "/api/worlds/w/canvas-nodes");
    expect(said.length).toBe(1);
  });

  it("says so again once the burst is over", () => {
    const said: string[] = [];
    let now = 1000;
    const live = liveness((path) => said.push(path), () => now);
    call(live, "PUT", "/api/worlds/w/canvas-nodes");
    now += 5000;
    call(live, "PUT", "/api/worlds/w/canvas-nodes");
    expect(said.length).toBe(2);
  });

  it("doesn't let one busy path silence a different one", () => {
    const said: string[] = [];
    let now = 1000;
    const live = liveness((path) => said.push(path), () => now);
    call(live, "PUT", "/api/worlds/w/canvas-nodes");
    call(live, "POST", "/api/campaigns/c/folders");
    expect(said.sort()).toEqual(["/api/campaigns/c/folders", "/api/worlds/w/canvas-nodes"]);
  });

  it("doesn't grow its memory of paths without bound", () => {
    const said: string[] = [];
    let now = 1000;
    const live = liveness((path) => said.push(path), () => now);
    for (let i = 0; i < 1200; i++) { now += 1000; call(live, "POST", `/api/thing/${i}`); }
    expect(said.length).toBe(1200);
  });
});

describe("a route that blows up", () => {
  it("doesn't take the response down with it", () => {
    const live = liveness(() => { throw new Error("socket went away"); });
    const err = vi.spyOn(console, "error").mockImplementation(() => {});
    expect(() => call(live, "POST", "/api/anything")).not.toThrow();
    err.mockRestore();
  });
});

// --------------------------------------------------------------------------- wiring

describe("how it is wired into the routes", () => {
  const source = readFileSync(new URL("../routes.ts", import.meta.url), "utf8");

  it("is installed across the whole api, not route by route", () => {
    // Route by route is the thing that was being forgotten.
    expect(source).toMatch(/app\.use\(['"]\/api['"], live\.middleware\)/);
  });

  it("has every broadcast helper mark the request", () => {
    // A helper that forgets to mark means its route gets the blunt sweep as
    // well as its own precise message — wasteful, and on a hot path, bad.
    for (const helper of [
      "broadcastToCampaign", "broadcastToAllClients", "broadcastToWorld",
      "broadcastToWorldExcept", "sendToUser", "broadcastToAuthorizedUsers",
    ]) {
      const at = source.indexOf(`function ${helper}(`);
      expect(at, `${helper} should exist`).toBeGreaterThan(-1);
      const body = source.slice(at, at + 600);
      expect(body, `${helper} should call markTold()`).toContain("markTold()");
    }
  });

  it("has the sheet layer mark its own fan-out", () => {
    // Sheets, items and the rest tell every open browser themselves, over
    // their own socket, so an HTTP route that changes one is already live.
    const store = readFileSync(new URL("../agnostic/store.ts", import.meta.url), "utf8");
    expect(store).toContain("markTold()");
  });
});
