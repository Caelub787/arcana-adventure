/**
 * "All of it on my subscription, none of it on the API."
 *
 * Said in capitals, more than once, and it is a promise about money, so
 * it is checked here rather than hoped for. There are exactly two places
 * in the smith that can spend API money, and both have to be unreachable
 * when the owner has chosen their own computer: the conversation that
 * makes things, and the looking at pictures.
 *
 * The one that mattered most is the pictures, because that one used to run
 * on its own in the background with nobody watching it. It only runs on
 * Refresh now, but the rule about who pays for it is the same.
 */
import { describe, it, expect, vi } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { lookerNow, apiLooker } from "../imageIndex";
import { chooseBrain } from "../itemSmithPc";

const anApi = { messages: { create: vi.fn() } } as any;
const connected = { pcAwake: () => true, canLook: () => true, look: async () => new Map() };
const away = { pcAwake: () => false, canLook: () => false, look: async () => new Map() };

describe("who looks at the pictures", () => {
  it("is the computer when it is there", async () => {
    const got = await lookerNow(connected, anApi, "pc");
    expect("looker" in got && got.looker.where).toBe("pc");
  });

  it("is nobody when it is not there, never the API", async () => {
    // The whole point. Falling back here is a bill the owner did not agree
    // to, arriving overnight, for work they never saw start.
    const got = await lookerNow(away, anApi, "pc");
    expect("why" in got).toBe(true);
    expect(anApi.messages.create).not.toHaveBeenCalled();
  });

  it("is nobody when the computer is there but too old to look", async () => {
    const old = { pcAwake: () => true, canLook: () => false, look: async () => new Map() };
    const got = await lookerNow(old, anApi, "pc");
    expect("why" in got).toBe(true);
  });

  it("is the API only when the owner has actually chosen it", async () => {
    const got = await lookerNow(away, anApi, "api");
    expect("looker" in got && got.looker.where).toBe("api");
  });
});

describe("who answers a question", () => {
  it("is the computer, or nobody", () => {
    expect(chooseBrain("pc", true, true)).toBe("pc");
    expect(chooseBrain("pc", false, true)).toBeNull();
    expect(chooseBrain("pc", false, false)).toBeNull();
  });
});

describe("the two places that can spend money", () => {
  const index = readFileSync(join(process.cwd(), "server/imageIndex.ts"), "utf8");
  const chat = readFileSync(join(process.cwd(), "server/itemSmithChat.ts"), "utf8");
  const app = readFileSync(join(process.cwd(), "server/app.ts"), "utf8");

  it("are still only two", () => {
    // If a third appears, it needs its own gate and its own line here.
    const spends = (s: string) => (s.match(/\.messages\.create\(/g) ?? []).length;
    expect(spends(index) + spends(chat)).toBe(2);
    expect(spends(readFileSync(join(process.cwd(), "server/routes.ts"), "utf8"))).toBe(0);
    expect(spends(app)).toBe(0);
  });

  it("the picture one is only built behind the owner's choice", () => {
    expect(index).toMatch(/if \(prefer === "api" && api\) return \{ looker: apiLooker\(api\) \}/);
    // And the only thing that builds it is that line.
    expect((index.match(/apiLooker\(/g) ?? []).length).toBe(2); // the call, and the definition
  });

  it("the conversation one falls to nobody rather than to the API", () => {
    const whoAnswers = readFileSync(join(process.cwd(), "server/itemSmithPc.ts"), "utf8");
    expect(whoAnswers).toMatch(/if \(prefer === "pc"\) return pcOn \? "pc" : null/);
  });

  it("and a failure on the computer is not a reason to spend either", () => {
    // "Your own computer" is a promise about where the money goes, and a
    // promise that quietly stops holding when something goes wrong is not
    // one.
    expect(chat).toMatch(/Not even after a failure/);
  });
});

describe("the scan Refresh starts", () => {
  // There is no background pass any more: Refresh in the image library is
  // what starts the scan. It still has to ask the same chooser.
  const routes = readFileSync(join(process.cwd(), "server/routes.ts"), "utf8");
  const at = routes.indexOf('app.post("/api/ca/item-smith/images/catch-up"');
  const pass = routes.slice(at, routes.indexOf("app.post(", at + 10));

  it("asks the same chooser as everything else", () => {
    expect(pass).toMatch(/lookerNow\(smithPc, smith\.api, prefer\)/);
  });

  it("reads the owner's choice rather than assuming one", () => {
    expect(pass).toMatch(/smithPc\.preferred\(smith\.ownerEmail\)/);
  });

  it("and defaults to the computer if it cannot read it", () => {
    expect(pass).toMatch(/catch\(\(\) => "pc" as const\)/);
  });
});
