/**
 * Not breaking a working computer overnight.
 *
 * 1.4 replaces itself and starts the new copy before it exits. 1.3 just
 * exits, and if it was started from the menu there is nothing watching
 * it, so it never comes back. The GM leaves it running overnight, the
 * server tells it there is a newer version, and they wake up to a
 * computer that is not connected and no idea why.
 *
 * So an update is only ever offered to a copy that cannot do the job
 * anyway. A copy that works is left alone, whatever newer thing exists,
 * and can be downloaded by hand whenever it suits.
 *
 * 1.3 can do the job. Its one doubt — that it names pictures by their
 * Drive id and asks Claude to repeat it back — was never actually shown
 * to fail: every answer it ever sent was thrown away at the door by a
 * different bug. The server matches those ids loosely now, which costs
 * nothing and covers it either way.
 */
import { describe, it, expect } from "vitest";
import { AGENT_VERSION, LOOKS_FROM, atLeast, versionToOffer } from "../itemSmithPc";

describe("which version the server offers", () => {
  it("leaves a copy that works alone, even when a newer one exists", () => {
    expect(atLeast("1.3", LOOKS_FROM)).toBe(true);
    expect(versionToOffer("1.3")).toBe("1.3");
  });

  it("offers the new one to a copy that cannot do the job", () => {
    expect(versionToOffer("1.2")).toBe(AGENT_VERSION);
    expect(versionToOffer("1.1")).toBe(AGENT_VERSION);
  });

  it("offers it when the computer did not say what it is", () => {
    expect(versionToOffer("")).toBe(AGENT_VERSION);
  });

  it("never offers a copy older than the one asking", () => {
    expect(versionToOffer("9.9")).toBe("9.9");
  });

  it("and the route uses it rather than always naming the newest", () => {
    const routes = require("fs").readFileSync(
      require("path").join(process.cwd(), "server/routes.ts"), "utf8",
    );
    expect(routes).toMatch(/versionToOffer\(/);
    expect(routes).not.toMatch(/agentVersion: smithPc\.AGENT_VERSION/);
  });
});

describe("the version that is good enough", () => {
  it("is 1.3, the first that can open a picture at all", () => {
    expect(LOOKS_FROM).toBe("1.3");
  });
});

describe("matching a caption back to its picture", () => {
  const index = require("fs").readFileSync(
    require("path").join(process.cwd(), "server/imageIndex.ts"), "utf8",
  );

  it("ignores the case of a letter", () => {
    expect(index).toMatch(/toLowerCase\(\)/);
  });

  it("ignores an extension left on the end", () => {
    expect(index).toMatch(/replace\(\/\\\.\[a-z0-9\]\{1,5\}\$\/i, ""\)/);
  });

  it("which covers both the way 1.3 names them and the way 1.4 does", () => {
    // Eighteen seconds of the computer's work is not worth binning over
    // a capital letter or a ".png".
    expect(index).toMatch(/const loose = \(id: string\)/);
  });
});
