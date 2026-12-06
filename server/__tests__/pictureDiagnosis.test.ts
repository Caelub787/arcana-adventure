/**
 * A pass that is getting nowhere saying so.
 *
 * "Looking at your pictures: 0 of 8,476" with a spinner, for an hour, is
 * the worst thing a screen can say. It looks exactly like patience being
 * the answer, so nobody goes looking for the fault, and the fault is the
 * only reason the number is zero.
 *
 * Two of those sat here for hours. The spend ledger failing to read was
 * reported as "you have spent your whole budget", which is a different
 * statement from "I don't know what you've spent" and sent somebody
 * hunting for ninety dollars nobody had spent. And an older copy of the
 * program on the owner's computer was sent picture jobs it had never
 * heard of, failed them, and read as a broken computer.
 */
import { describe, it, expect } from "vitest";
import { atLeast, LOOKS_FROM } from "../itemSmithPc";
import { lookerNow } from "../imageIndex";

describe("knowing whether the computer can look at pictures", () => {
  const pc = (awake: boolean, canLook: boolean) => ({
    pcAwake: () => awake, canLook: () => canLook,
    look: async () => new Map<string, string>(),
  });

  it("uses it when it is new enough", async () => {
    const out = await lookerNow(pc(true, true), null, "pc");
    expect("looker" in out && out.looker.where).toBe("pc");
  });

  it("says to update it rather than sending it work it cannot do", async () => {
    const out = await lookerNow(pc(true, false), null, "pc");
    expect("why" in out && out.why).toMatch(/older one that can't look at pictures/);
  });

  it("says that even when a key is sitting there, on 'my own computer'", async () => {
    const out = await lookerNow(pc(true, false), {} as any, "pc");
    expect("why" in out && out.why).toMatch(/older one/);
  });

  it("falls to the API for an old copy only when the API was asked for", async () => {
    const out = await lookerNow(pc(true, false), {} as any, "api");
    expect("looker" in out && out.looker.where).toBe("api");
  });

  it("still knows the difference between old and not connected", async () => {
    const out = await lookerNow(pc(false, false), null, "pc");
    expect("why" in out && out.why).toMatch(/isn't connected/);
  });
});

describe("comparing versions like numbers, not like words", () => {
  it("knows 1.4 is enough", () => {
    expect(atLeast("1.4", LOOKS_FROM)).toBe(true);
    expect(atLeast("1.3", LOOKS_FROM)).toBe(true);
    expect(atLeast("1.5", LOOKS_FROM)).toBe(true);
    expect(atLeast("1.10", LOOKS_FROM)).toBe(true);
  });

  it("knows the earlier ones are not", () => {
    // 1.2 ran Claude with no tools and one turn, so it could not open a
    // picture at all. 1.3 can, and is allowed.
    expect(atLeast("1.3", LOOKS_FROM)).toBe(true);
    expect(atLeast("1.2", LOOKS_FROM)).toBe(false);
    expect(atLeast("1.1", LOOKS_FROM)).toBe(false);
    expect(atLeast("0.9", LOOKS_FROM)).toBe(false);
  });

  it("knows 1.10 comes after 1.2, which text comparison gets backwards", () => {
    expect(atLeast("1.10", "1.2")).toBe(true);
    expect(atLeast("2.0", "1.9")).toBe(true);
  });

  it("treats nothing at all as too old", () => {
    expect(atLeast("", LOOKS_FROM)).toBe(false);
  });
});

describe("the spend ledger telling the truth about itself", () => {
  const read = (p: string) => require("fs").readFileSync(new URL(p, import.meta.url), "utf8");

  it("says when the figure is a stand-in rather than a figure", () => {
    expect(read("../itemSmithBudget.ts")).toMatch(/known: false/);
    expect(read("../itemSmithBudget.ts")).toMatch(/micro: capMicroUsd\(\), known: false/);
  });

  it("and the panel does not call it spending", () => {
    expect(read("../../client/src/agnostic/ItemSmith.tsx"))
      .toMatch(/Nothing has necessarily been spent/);
  });
});

describe("a pass that achieves nothing", () => {
  const src = () => require("fs").readFileSync(new URL("../imageIndex.ts", import.meta.url), "utf8");

  it("keeps why it failed, not only how many failed", () => {
    expect(src()).toMatch(/couldNotFetch/);
    expect(src()).toMatch(/couldNotCaption/);
    expect(src()).toMatch(/const blame =/);
  });

  it("tells apart the two halves it could fail in", () => {
    expect(src()).toMatch(/couldn't get the pictures from Drive/);
    expect(src()).toMatch(/couldn't look at them/);
  });

  it("stops rather than grinding through thousands of the same failure", () => {
    expect(src()).toMatch(/if \(n === 0 && \(noFetch \|\| noCaption\)\)/);
  });
});
