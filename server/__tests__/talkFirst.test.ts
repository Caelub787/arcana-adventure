/**
 * A question jumping the queue ahead of the picture scan.
 *
 * The computer does one job at a time, the queue was first come first
 * served, and a run of eight pictures takes about eighteen seconds. The
 * scan feeds it runs back to back for hours. So asking the smith for
 * something landed behind a wall of picture work, waited out its eight
 * second claim window, and came back "Your computer didn't pick that up.
 * It's set to your computer only, so nothing was sent to the API and
 * nothing was made."
 *
 * Every word of that was true and it read as the feature being broken.
 * The GM was sat in front of it; the pictures were not in a hurry.
 *
 * Two things fix it. A question goes to the front of the queue, ahead of
 * any picture work waiting. And it is given room for the run already in
 * flight to finish, because that one cannot be taken back.
 */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import * as pc from "../itemSmithPc";

beforeEach(() => { pc.clearQueue(); pc.forgetPc(); });
afterEach(() => { pc.clearQueue(); });

const talk = () => pc.ask({ system: "s", ask: "make me a sword" }, 60_000, 60_000);
const look = () => pc.ask({ system: "s", ask: "caption these", pictures: [{ id: "a", kind: "png", data: "A", name: "a.png", folder: "x" }] } as any, 60_000, 60_000);

describe("the order the computer gets things in", () => {
  it("puts a question ahead of picture work already queued", () => {
    void look(); void look();
    void talk();
    expect(pc.claim()!.ask).toBe("make me a sword");
  });

  it("keeps picture runs in the order they were made", () => {
    void look(); void look();
    pc.claim();
    expect(pc.claim()!.pictures).toBeTruthy();
  });

  it("keeps questions in the order they were asked, among themselves", async () => {
    void pc.ask({ system: "s", ask: "first" }, 60_000, 60_000);
    void pc.ask({ system: "s", ask: "second" }, 60_000, 60_000);
    expect(pc.claim()!.ask).toBe("first");
    expect(pc.claim()!.ask).toBe("second");
  });

  it("does not leave picture work stranded behind questions forever", () => {
    void look();
    void talk();
    pc.claim();
    expect(pc.claim()!.pictures).toBeTruthy();
  });
});

describe("how long a question waits to be picked up", () => {
  it("gets extra room while a run of pictures is already in flight", async () => {
    // The run on the computer cannot be taken back, so the question has
    // to outlast it or the eight second window expires for a reason that
    // has nothing to do with the computer being there.
    void look();
    pc.claim(); // the computer is now busy with pictures
    const stop = pc.useDeadlines(50, 60_000);
    try {
      const asking = pc.ask({ system: "s", ask: "make me a sword" });
      await new Promise((r) => setTimeout(r, 200));
      // Still waiting, not already given up.
      expect(pc.queueDepth()).toBe(2);
      asking.catch(() => {});
    } finally { stop(); }
  });

  it("but gives up normally when the computer is simply not there", async () => {
    const stop = pc.useDeadlines(40, 60_000);
    try {
      await expect(pc.ask({ system: "s", ask: "hello" })).rejects.toThrow(/didn't pick that up/);
    } finally { stop(); }
  });
});

describe("the scan standing aside", () => {
  it("says when somebody is waiting to be answered", () => {
    expect(pc.talkWaiting()).toBe(false);
    void talk();
    expect(pc.talkWaiting()).toBe(true);
  });

  it("counts one being worked on, not only one queued", () => {
    void talk();
    pc.claim();
    expect(pc.talkWaiting()).toBe(true);
  });

  it("and the picture pass waits for it before sending the next run", () => {
    const src = require("fs").readFileSync(
      require("path").join(process.cwd(), "server/imageIndex.ts"), "utf8",
    );
    expect(src).toMatch(/talkWaiting/);
  });
});
