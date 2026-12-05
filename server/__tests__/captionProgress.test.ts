/**
 * Writing captions down as they arrive, not at the end.
 *
 * A pass went 240 pictures at a time, and your computer takes those 8 at a
 * time, one run after another. Nothing was written down and the counter
 * did not move until all 240 came back, so the first half hour of a pass
 * reads "0 of 8,476" with a spinner and looks exactly like a thing that is
 * stuck. It was not stuck. It just had nothing to say for thirty runs.
 *
 * Worse than the look of it: a deploy or a crash in that window threw away
 * everything the computer had already done, because none of it had been
 * saved. On a library this size there is a deploy in most windows.
 *
 * So every run of 8 is written down the moment it comes back, and the
 * counter moves with it.
 */
import { describe, it, expect, vi } from "vitest";
import { pcLooker, PER_RUN } from "../imageIndex";

const shots = (n: number) =>
  Array.from({ length: n }, (_, i) => ({
    pic: { fileId: `f${i}`, name: `p${i}.png`, folder: "art" } as any,
    kind: "png",
    data: "AAAA",
  }));

/** A stand-in computer: answers each run with a caption per picture. */
function computer() {
  const runs: number[] = [];
  return {
    runs,
    async look(pictures: any[]) {
      runs.push(pictures.length);
      return new Map(pictures.map((p: any) => [p.id, `a ${p.name}`]));
    },
  };
}

describe("the computer looking at a pile of pictures", () => {
  it("hands back each run as it finishes, not all of them at the end", async () => {
    const pc = computer();
    const seen: number[] = [];
    const out = await pcLooker(pc).look(shots(24), async (said) => { seen.push(said.size); });
    // Three runs of eight, reported three times.
    expect(pc.runs).toEqual([PER_RUN, PER_RUN, PER_RUN]);
    expect(seen).toEqual([PER_RUN, PER_RUN, PER_RUN]);
    expect(out.size).toBe(24);
  });

  it("reports a run before the next one starts, so a crash keeps what is done", async () => {
    const order: string[] = [];
    const pc = {
      async look(pictures: any[]) {
        order.push("looked");
        return new Map(pictures.map((p: any) => [p.id, "a thing"]));
      },
    };
    await pcLooker(pc).look(shots(16), async () => { order.push("wrote"); });
    expect(order).toEqual(["looked", "wrote", "looked", "wrote"]);
  });

  it("carries on when one run fails, and still reports the others", async () => {
    let n = 0;
    const pc = {
      async look(pictures: any[]) {
        if (++n === 2) throw new Error("Claude wasn't having it");
        return new Map(pictures.map((p: any) => [p.id, "a thing"]));
      },
    };
    const seen: number[] = [];
    const out = await pcLooker(pc).look(shots(24), async (said) => { seen.push(said.size); });
    expect(seen).toEqual([PER_RUN, PER_RUN]);
    expect(out.size).toBe(16);
  });

  it("does not fall over when nobody is listening", async () => {
    const out = await pcLooker(computer()).look(shots(8));
    expect(out.size).toBe(8);
  });

  it("keeps going when writing one run down fails", async () => {
    // A hiccup saving run two is two pictures' worth of loss, not a pass
    // that stops with six thousand to go.
    const seen: number[] = [];
    let n = 0;
    const out = await pcLooker(computer()).look(shots(24), async (said) => {
      if (++n === 2) throw new Error("database said no");
      seen.push(said.size);
    });
    expect(seen).toEqual([PER_RUN, PER_RUN]);
    expect(out.size).toBe(24);
  });
});

describe("what captionSome does with it", () => {
  const src = require("fs").readFileSync(
    require("path").join(process.cwd(), "server/imageIndex.ts"), "utf8",
  );

  it("saves each run as it is handed over", () => {
    expect(src).toMatch(/looker\.look\(batch, /);
  });

  it("and does not save the same picture twice", () => {
    // It writes what streams in, then sweeps the batch for anything that
    // never got a caption. Without a record of what was written, the
    // sweep writes the whole batch again.
    expect(src).toMatch(/wrote\.has\(/);
  });
});
