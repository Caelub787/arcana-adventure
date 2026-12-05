/**
 * Looking at the picture library on the owner's own computer.
 *
 * Writing down what a picture shows needs a model that can see one, and
 * that was taken to mean the API. So a GM with every conversation running
 * free on their own machine woke up to ninety dollars of budget spent on
 * something they had never agreed to pay for.
 *
 * Claude Code can open an image file. So the server sends the bytes, the
 * computer writes them into a folder, Claude reads them, and the captions
 * come back. Nothing is spent. The API is now only ever used when the
 * owner has actually asked for it.
 */
import { describe, it, expect, vi } from "vitest";
import { pcLooker, lookerNow, PER_RUN, type Pic } from "../imageIndex";
import { atLeast, LOOKS_FROM } from "../itemSmithPc";

const pic = (id: string): Pic => ({ fileId: id, name: `${id}.png`, folder: "Gear", caption: "" });
const batch = (n: number) => Array.from({ length: n }, (_, i) => ({ pic: pic(`f${i}`), kind: "jpeg", data: "AAAA" }));

describe("handing the pictures to the computer", () => {
  it("sends them a few at a time rather than all at once", async () => {
    // One run of Claude Code reads the lot, so a hundred at once is a
    // hundred images in one conversation and a certain timeout.
    const look = vi.fn(async () => new Map<string, string>());
    await pcLooker({ look }).look(batch(20));
    expect(look).toHaveBeenCalledTimes(Math.ceil(20 / PER_RUN));
    expect(look.mock.calls[0][0]).toHaveLength(PER_RUN);
  });

  it("sends what it is and what it is called, and nothing else", async () => {
    const look = vi.fn(async () => new Map<string, string>());
    await pcLooker({ look }).look([{ pic: pic("abc"), kind: "jpeg", data: "QkJC" }]);
    expect(look.mock.calls[0][0][0]).toEqual({ id: "abc", kind: "jpeg", data: "QkJC", name: "abc.png", folder: "Gear" });
  });

  it("gathers up what came back from every run", async () => {
    let n = 0;
    const look = vi.fn(async (some: any[]) => new Map(some.map((p) => [p.id, `caption ${++n}`])));
    const said = await pcLooker({ look }).look(batch(PER_RUN + 3));
    expect(said.size).toBe(PER_RUN + 3);
  });

  it("carries on when one run fails, rather than losing the pass", async () => {
    let call = 0;
    const look = vi.fn(async (some: any[]) => {
      if (++call === 1) throw new Error("claude fell over");
      return new Map(some.map((p) => [p.id, "a spear"]));
    });
    const said = await pcLooker({ look }).look(batch(PER_RUN * 2));
    // The second run's worth survived; the first comes round again later.
    expect(said.size).toBe(PER_RUN);
  });

  it("costs nothing, which is the whole point", () => {
    expect(pcLooker({ look: async () => new Map() }).where).toBe("pc");
  });
});

describe("who gets asked", () => {
  const awake = (yes: boolean) => ({ pcAwake: () => yes, look: async () => new Map<string, string>() });

  it("is the computer whenever it is there", async () => {
    const out = await lookerNow(awake(true), {} as any, "pc");
    expect("looker" in out && out.looker.where).toBe("pc");
  });

  it("is the computer even when the owner prefers the API, if it is there", async () => {
    // Free and already paid for beats billed, every time.
    const out = await lookerNow(awake(true), {} as any, "api");
    expect("looker" in out && out.looker.where).toBe("pc");
  });

  it("is nobody when the computer is off and the API was not asked for", async () => {
    // The rule that matters: no spending without being asked.
    const out = await lookerNow(awake(false), {} as any, "pc");
    expect("why" in out).toBe(true);
    expect("why" in out && out.why).toMatch(/costs money/);
  });

  it("is the API when the owner has asked for the API", async () => {
    const out = await lookerNow(awake(false), {} as any, "api");
    expect("looker" in out && out.looker.where).toBe("api");
  });

  it("says the plain thing when there is no API either", async () => {
    const out = await lookerNow(awake(false), null, "pc");
    expect("why" in out && out.why).toMatch(/isn't connected/);
  });
});

describe("the agent on the computer", () => {
  const src = () => require("fs").readFileSync(new URL("../../tools/item-smith-agent/agent.mjs", import.meta.url), "utf8");

  it("knows how to look at pictures", () => {
    expect(src()).toMatch(/async function lookAt/);
    expect(src()).toMatch(/Array\.isArray\(job\.pictures\)/);
  });

  it("writes them down where Claude can read them, and clears up after", () => {
    expect(src()).toMatch(/rmSync\(shed, \{ recursive: true, force: true \}\)/);
    expect(src()).toMatch(/finally \{/);
  });

  it("names each file 1, 2, 3 and puts the real id back itself", () => {
    // It used to name them after the Drive id and ask Claude to repeat
    // it back. Forty random characters, eight at a time, forever: it
    // described every picture correctly and named none of them in a way
    // that could be matched, so nothing was ever saved.
    expect(src()).toMatch(/byNumber\.set\(n, id\)/);
    expect(src()).toMatch(/byNumber\.get\(/);
  });

  it("says which version it is, so an old copy is spotted", () => {
    // Not pinned to a number here: the number moves, and what matters is
    // that there is one and that it is new enough to do this job.
    // server/__tests__/agentUpdates.test.ts checks the server agrees.
    const v = /^const VERSION = "([^"]+)"/m.exec(src())?.[1];
    expect(v).toBeTruthy();
    expect(atLeast(v!, LOOKS_FROM)).toBe(true);
  });
});
