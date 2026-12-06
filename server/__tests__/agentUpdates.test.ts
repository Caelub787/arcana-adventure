/**
 * The program on the computer keeping itself up to date.
 *
 * There was a trap with no way to see it from either end. "Start it" runs
 * the copy that is INSTALLED, and a freshly downloaded file only replaces
 * that one during setup. So somebody downloads the new version, presses
 * Start, is still running the old one, and the app keeps insisting they
 * are out of date. Which is true, and reads as a lie.
 *
 * Two ways out, because one of them has to work: a newer file that is
 * double-clicked replaces the installed one before starting it, and the
 * running copy updates itself from the server when it asks for work.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { AGENT_VERSION, LOOKS_FROM, atLeast } from "../itemSmithPc";

const agent = () => readFileSync(new URL("../../tools/item-smith-agent/agent.mjs", import.meta.url), "utf8");

describe("the version the server hands out", () => {
  it("is read from the program itself, not written down twice", () => {
    const inFile = /^const VERSION = "([^"]+)"/m.exec(agent())?.[1];
    expect(AGENT_VERSION).toBe(inFile);
  });

  it("is new enough to look at pictures, or the server is shipping a copy that can't", () => {
    expect(atLeast(AGENT_VERSION, LOOKS_FROM)).toBe(true);
  });

  it("goes out with every job it hands over", () => {
    // Through versionToOffer, which leaves a copy that can do the job
    // alone: an older one that updates itself may not come back, and a
    // computer that silently stops overnight is the worst outcome here.
    expect(readFileSync(new URL("../routes.ts", import.meta.url), "utf8"))
      .toMatch(/agentVersion: smithPc\.versionToOffer\(/);
  });

  it("is fetchable by the program, which has a secret and not a sign-in", () => {
    const routes = readFileSync(new URL("../routes.ts", import.meta.url), "utf8");
    expect(routes).toMatch(/item-smith\/agent\/script/);
    // Behind the shared secret, never behind a browser session.
    const at = routes.indexOf("item-smith/agent/script");
    expect(routes.slice(at, at + 200)).toMatch(/agentOnly\(req, res\)/);
  });
});

describe("the program updating itself", () => {
  it("checks before taking the job, not after", () => {
    // An old copy that takes picture work it has never heard of fails it
    // and reads as a broken computer.
    const src = agent();
    const check = src.indexOf("newerThan(agentVersion, VERSION)");
    const take = src.indexOf("if (job) await handle(cfg, job)");
    expect(check).toBeGreaterThan(0);
    expect(check).toBeLessThan(take);
  });

  it("will not overwrite itself with whatever came back", () => {
    // A login page, or an error page, must not become the program.
    expect(agent()).toMatch(/const VERSION = "\/\.test\(src\)|!\/const VERSION = "\/\.test\(src\)/);
    expect(agent()).toMatch(/src\.length < 10_000/);
  });

  it("stops afterwards, so the thing that restarts it starts the new one", () => {
    expect(agent()).toMatch(/if \(await updateSelf\(cfg, agentVersion\)\) return hold\(0\)/);
  });

  it("and a newer file that is double-clicked replaces the installed one", () => {
    expect(agent()).toMatch(/function freshenInstalled/);
    expect(agent()).toMatch(/freshenInstalled\(\);/);
  });
});

describe("comparing versions", () => {
  it("knows 1.10 is after 1.2, which text comparison gets backwards", () => {
    expect(atLeast("1.10", "1.2")).toBe(true);
    expect(atLeast("1.2", "1.10")).toBe(false);
  });
});
