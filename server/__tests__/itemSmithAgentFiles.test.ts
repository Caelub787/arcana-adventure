/**
 * The two files the app hands over so somebody can run the smith on their own
 * computer.
 *
 * The thing worth pinning: the file really is where the server looks for it.
 * That path resolves the same in development and in production only because
 * `server/` and `dist/` both sit one level under the repository root, and if
 * anybody moves either, the download 500s in production and works fine on
 * every machine it was tested on.
 */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import { AGENT_PATH, agentSource, cleanOrigin, launcherFor, osFrom } from "../itemSmithAgentFiles";

describe("finding the agent to hand over", () => {
  it("is where the server looks for it", () => {
    expect(existsSync(AGENT_PATH), `${AGENT_PATH} should exist`).toBe(true);
  });

  it("looks for it one level up from the server, which is true of dist too", () => {
    // The whole reason the production download works. A path relative to the
    // repository root would be relative to wherever node was started.
    expect(AGENT_PATH.replace(/\\/g, "/")).toMatch(/\/tools\/item-smith-agent\/agent\.mjs$/);
  });
});

describe("writing this server's address into it", () => {
  it("puts the address in, so there is nothing to type", () => {
    const src = agentSource("https://arcana.example.com");
    expect(src).toContain('const BAKED_URL = "https://arcana.example.com";');
    expect(src).not.toContain('const BAKED_URL = "";');
  });

  it("keeps the port, for somebody running it against a local server", () => {
    expect(agentSource("http://localhost:5000")).toContain('"http://localhost:5000"');
  });

  it("throws away everything but the scheme and host", () => {
    // The origin comes off a request, so it could arrive with a path or a
    // query on it, and that would end up inside the downloaded program.
    expect(cleanOrigin("https://a.example.com/some/path?x=1#y")).toBe("https://a.example.com");
  });

  it("refuses to set anybody up over plain http", () => {
    // The secret goes over this. localhost is the one exception, for development.
    expect(() => cleanOrigin("http://arcana.example.com")).toThrow(/https/);
    expect(cleanOrigin("http://localhost:5000")).toBe("http://localhost:5000");
  });

  it("fails loudly if the line it writes into is ever renamed", () => {
    // Otherwise it would hand over a copy that asks for an address the person
    // was told they wouldn't need.
    const src = readFileSync(AGENT_PATH, "utf8");
    expect(src).toContain('const BAKED_URL = "";');
  });
});

describe("the bit that gets double-clicked", () => {
  it("gives Windows a batch file with Windows line endings", () => {
    // A batch file with bare newlines can be misread a line at a time.
    const f = launcherFor("windows");
    expect(f.name).toBe("Arcana AI.cmd");
    expect(f.body).toContain("\r\n");
    expect(f.body.split("\n").every((l) => l === "" || l.endsWith("\r"))).toBe(true);
  });

  it("hands straight over to the tested part, and does nothing else itself", () => {
    // Every line of a launcher is a line in a language with no test here, so
    // there is as little of it as possible.
    for (const os of ["windows", "mac", "linux"] as const) {
      expect(launcherFor(os).body).toContain("arcana-ai.mjs");
    }
  });

  it("says what to do when node isn't installed, rather than flashing and closing", () => {
    // Claude Code can be installed without node, so this is a real case and
    // the most likely way a first attempt fails.
    for (const os of ["windows", "mac", "linux"] as const) {
      expect(launcherFor(os).body).toContain("nodejs.org");
    }
    expect(launcherFor("windows").body).toContain("pause");
  });

  it("says what to do when the two files got separated", () => {
    for (const os of ["windows", "mac", "linux"] as const) {
      expect(launcherFor(os).body).toMatch(/same folder|not in this folder/i);
    }
  });

  it("names the mac one so a double-click can work at all", () => {
    expect(launcherFor("mac").name).toMatch(/\.command$/);
  });

  it("falls back to Windows for anything it can't place", () => {
    expect(osFrom("windows")).toBe("windows");
    expect(osFrom("mac")).toBe("mac");
    expect(osFrom("linux")).toBe("linux");
    for (const junk of [undefined, null, "", "haiku", 7, {}]) expect(osFrom(junk)).toBe("windows");
  });
});
