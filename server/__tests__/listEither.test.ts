/**
 * Asking Drive two ways, and which answers are facts.
 *
 * Its own file because server/__tests__/partialWalk.test.ts mocks the
 * whole Drive module, and this is a test of the real thing.
 */
import { describe, it, expect } from "vitest";

/**
 * The helper underneath, on its own.
 *
 * Two ways of asking Drive. Which of the four outcomes is a fact about
 * the folder and which is an absence of information is the entire
 * question, and getting it wrong is what shrank the library.
 */
import { listEither } from "../googleDrive";

describe("asking Drive two ways", () => {
  const rows = [{ id: "a" }];
  const boom = () => { throw new Error("Drive said no"); };

  it("takes the first answer when there is one", async () => {
    expect(await listEither(async () => rows, async () => [], "x")).toEqual(rows);
  });

  it("falls back when the first way answers with nothing", async () => {
    expect(await listEither(async () => [], async () => rows, "x")).toEqual(rows);
  });

  it("believes an empty answer from something that answered", async () => {
    // Both ways say the folder is empty. It is empty.
    expect(await listEither(async () => [], async () => [], "x")).toEqual([]);
  });

  it("keeps the empty answer when only the fallback broke", async () => {
    // The key answered, so "empty" is a fact; the second attempt failing
    // tells us nothing new.
    expect(await listEither(async () => [], async () => boom(), "x")).toEqual([]);
  });

  it("throws when neither way answered at all", async () => {
    // The one that mattered. This returned [] and the walk recorded a
    // folder with nothing in it.
    await expect(listEither(async () => boom(), async () => boom(), "Icons")).rejects.toThrow(/Icons/);
  });

  it("and when there is no fallback to try", async () => {
    await expect(listEither(async () => boom(), null, "Icons")).rejects.toThrow(/Icons/);
  });
});
