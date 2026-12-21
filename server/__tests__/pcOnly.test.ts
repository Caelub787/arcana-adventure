/**
 * "On your PC" meaning on your PC.
 *
 * The switch used to be a preference with a safety net under it: on "my
 * own computer", a turn still went to the API when the computer was off,
 * when it failed halfway, or when it did not pick the job up in time. And
 * looking at the picture library went to the API always, because nothing
 * else could see an image.
 *
 * So somebody running everything free on their own machine ran up ninety
 * dollars they had never agreed to spend. A promise about where the money
 * goes that stops holding the moment something goes wrong is not a
 * promise, so now there is no combination of circumstances in which "my
 * own computer" reaches the API.
 */
import { describe, it, expect } from "vitest";
import { chooseBrain } from "../itemSmithPc";
import { lookerNow } from "../imageIndex";

const sleeping = { pcAwake: () => false, look: async () => new Map<string, string>() };
const awake = { pcAwake: () => true, look: async () => new Map<string, string>() };

describe("nothing reaches the API on 'my own computer'", () => {
  it("not for a turn, in any circumstance", () => {
    for (const pcOn of [true, false]) {
      for (const hasApi of [true, false]) {
        expect(chooseBrain("pc", pcOn, hasApi), `pcOn=${pcOn} hasApi=${hasApi}`).not.toBe("api");
      }
    }
  });

  it("not for looking at pictures, with the computer off and a key sitting there", async () => {
    const out = await lookerNow(sleeping, {} as any, "pc");
    expect("why" in out).toBe(true);
  });

  it("and the turn says why rather than going quiet", async () => {
    const chat = require("fs").readFileSync(new URL("../itemSmithChat.ts", import.meta.url), "utf8");
    expect(chat).toMatch(/computer only, so nothing is going to the API/);
    expect(chat).toMatch(/computer only, so nothing was sent to the API/);
  });

  it("not even after the computer fails halfway", () => {
    // The case that used to fall through, and the one that matters most:
    // a thing that works until it doesn't is the thing that bills you.
    const chat = require("fs").readFileSync(new URL("../itemSmithChat.ts", import.meta.url), "utf8");
    expect(chat).toMatch(/if \(prefer === "pc"\) \{\n\s+return \{\n\s+reply: `That didn't work on your computer/);
  });

  it("and the API client is not even handed to the picture code", () => {
    // Stronger than it was: the conversation never picks anybody to look
    // at pictures at all now, so the client has nowhere to go. Only
    // Refresh in the image library starts a look (see refreshOnly.test.ts).
    const chat = require("fs").readFileSync(new URL("../itemSmithChat.ts", import.meta.url), "utf8");
    expect(chat).not.toMatch(/lookerNow\(/);
    expect(chat).not.toMatch(/indexLibrary\(/);
  });
});

describe("what 'allow the API' still means", () => {
  it("the computer first whenever it is on, because free beats billed", async () => {
    expect(chooseBrain("api", true, true)).toBe("pc");
    const out = await lookerNow(awake, {} as any, "api");
    expect("looker" in out && out.looker.where).toBe("pc");
  });

  it("the API only when the computer cannot do it", async () => {
    expect(chooseBrain("api", false, true)).toBe("api");
    const out = await lookerNow(sleeping, {} as any, "api");
    expect("looker" in out && out.looker.where).toBe("api");
  });

  it("and nowhere at all when there is no key either", () => {
    expect(chooseBrain("api", false, false)).toBe(null);
  });
});

describe("the panel says which it is", () => {
  const ui = () => require("fs").readFileSync(new URL("../../client/src/agnostic/ItemSmith.tsx", import.meta.url), "utf8");

  it("says PC only on the pill, not just free", () => {
    expect(ui()).toMatch(/free, PC only/);
  });

  it("says what switching would cost before it is switched", () => {
    expect(ui()).toMatch(/That costs money/);
  });
});
