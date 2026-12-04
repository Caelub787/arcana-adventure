/**
 * Looking at eight thousand pictures.
 *
 * The first version did them one at a time, downloading each full-size file
 * from Drive and sending the lot to the model. On a real library that was
 * about one picture a minute: twenty minutes got through twenty-three of
 * eight thousand four hundred, which is five days.
 *
 * Almost all of that was waiting, and waiting is what parallelises. Two
 * changes: look at a small copy rather than the original, and look at a lot
 * of them at once. The captions are still written down one at a time as
 * they arrive, so a pass that is stopped or killed keeps what it had.
 */
import { describe, it, expect } from "vitest";
import { inParallel, AT_ONCE } from "../imageIndex";

describe("doing a lot of them at once", () => {
  it("runs more than one", () => {
    expect(AT_ONCE).toBeGreaterThan(1);
  });

  it("gets through all of them", async () => {
    const seen: number[] = [];
    await inParallel([1, 2, 3, 4, 5, 6, 7], 3, async (n) => { seen.push(n); });
    expect(seen.sort((a, b) => a - b)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it("keeps the right number in the air", async () => {
    let now = 0, most = 0;
    await inParallel(Array.from({ length: 40 }, (_, i) => i), 5, async () => {
      most = Math.max(most, ++now);
      await new Promise((r) => setTimeout(r, 1));
      now--;
    });
    expect(most).toBe(5);
  });

  it("does not stall behind one slow one", async () => {
    // The thing a fixed batch gets wrong: a batch is as slow as its slowest
    // member, and these range from 40KB to 9MB.
    const order: string[] = [];
    const items = [{ id: "slow", ms: 30 }, { id: "a", ms: 1 }, { id: "b", ms: 1 }, { id: "c", ms: 1 }];
    await inParallel(items, 2, async (it) => {
      await new Promise((r) => setTimeout(r, it.ms));
      order.push(it.id);
    });
    // The quick ones all finished while the slow one was still going.
    expect(order[order.length - 1]).toBe("slow");
  });

  it("copes with an empty list and with fewer than the width", async () => {
    await expect(inParallel([], 8, async () => {})).resolves.toBeUndefined();
    const seen: number[] = [];
    await inParallel([1], 8, async (n) => { seen.push(n); });
    expect(seen).toEqual([1]);
  });

  it("lets one failure out rather than losing the rest silently", async () => {
    // captionSome catches per picture; this is the plumbing, and plumbing
    // that swallows errors is how a pass "finishes" having done nothing.
    await expect(inParallel([1, 2], 2, async (n) => { if (n === 1) throw new Error("no"); }))
      .rejects.toThrow("no");
  });
});
