/**
 * The deployment with no API key at all.
 *
 * The owner runs this on their own computer through their subscription
 * and has deliberately set no ANTHROPIC_API_KEY. The smith is built for
 * that: the key and the computer are two ways of answering and neither
 * is required.
 *
 * The thing that carries the picture scan on after a restart did not get
 * the message. Its first line was "no API client, nothing to do here",
 * so on a computer-only deployment it bailed before doing anything, every
 * single time, and had never once run. The only thing that ever started a
 * pass was the owner pressing a button, which is exactly what the whole
 * thing was supposed to stop.
 *
 * An hour of a connected computer doing nothing is what that looks like
 * from the outside.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

// The background pass this used to check is gone: the scan only starts
// from Refresh in the image library now (see refreshOnly.test.ts). The
// same rule still holds there.
const routes = readFileSync(join(process.cwd(), "server/routes.ts"), "utf8");
const at = routes.indexOf('app.post("/api/ca/item-smith/images/catch-up"');
const pass = routes.slice(at, routes.indexOf("app.post(", at + 10));

describe("starting the scan without a key", () => {
  it("does not stop when there is no API client", () => {
    expect(pass).not.toMatch(/if \(!smith\?\.api\)/);
  });

  it("stops only when the smith is switched off altogether", () => {
    expect(pass).toMatch(/if \(!smith\) return/);
  });

  it("still hands the API along, for an owner who has asked for it", () => {
    // Null is a fine argument here: whoever does the looking works it out
    // from what is actually available.
    expect(pass).toMatch(/lookerNow\(smithPc, smith\.api, prefer\)/);
  });
});

describe("the chooser that decides who looks", () => {
  it("is happy with no API at all", async () => {
    const { lookerNow } = await import("../imageIndex");
    const pc = { pcAwake: () => true, canLook: () => true, look: async () => new Map() };
    const got = await lookerNow(pc, null, "pc");
    expect("looker" in got).toBe(true);
    expect("looker" in got && got.looker.where).toBe("pc");
  });

  it("and says something useful when the computer is away and there is no API", async () => {
    const { lookerNow } = await import("../imageIndex");
    const pc = { pcAwake: () => false, canLook: () => false, look: async () => new Map() };
    const got = await lookerNow(pc, null, "pc");
    expect("why" in got && got.why).toContain("isn't connected");
  });
});
