/**
 * How long before the first picture is actually done.
 *
 * Ten minutes on "0 of 8,476" with the spinner turning. Nothing was
 * broken this time: it was fetching. The pass took 240 pictures, pulled
 * every one of them down from Drive before asking the computer about a
 * single one, and any picture Drive had no small copy of was downloaded
 * whole. Only when all 240 were in memory did the first run of eight go
 * out, and only when that came back did the number move.
 *
 * So the first sign of life was two hundred and forty downloads away,
 * and on the way there it held all of them in memory at once.
 *
 * Fetch eight, look at eight, write eight, move on. The first caption
 * lands in seconds, a crash costs eight, and memory stays flat.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const drive = vi.hoisted(() => ({ fetched: [] as string[], slow: 0 }));

vi.mock("../googleDrive", () => ({
  IMAGE_LIBRARY_ROOT_FOLDER_ID: "root",
  listImages: async () => [],
  listFolders: async () => [],
  libraryReachable: async () => true,
  thumbnailBase64: async (thumb: string) => {
    drive.fetched.push(thumb);
    if (drive.slow) await new Promise((r) => setTimeout(r, drive.slow));
    return "data:image/png;base64,AAAA";
  },
  getImageBase64: async () => "data:image/png;base64,AAAA",
}));

vi.mock("../db", () => ({ pool: { query: async () => ({ rows: [] }) } }));

import { captionSome, PER_RUN, type Looker, type Pic } from "../imageIndex";

const pics = (n: number): Pic[] =>
  Array.from({ length: n }, (_, i) => ({
    fileId: `f${i}`, name: `p${i}.png`, folder: "art", caption: "", thumb: `t${i}`,
  }));

/** Notes what it was handed, and when, relative to the fetching. */
function watcher(where: "pc" | "api" = "pc"): Looker & { handed: number[]; fetchedWhenFirstAsked: number } {
  const w: any = {
    where,
    // The same as the real one: the computer takes eight at a time.
    chunk: where === "pc" ? PER_RUN : 12,
    handed: [],
    fetchedWhenFirstAsked: -1,
    async look(batch: any[], onSome?: any) {
      if (w.fetchedWhenFirstAsked < 0) w.fetchedWhenFirstAsked = drive.fetched.length;
      w.handed.push(batch.length);
      const said = new Map(batch.map((b: any) => [b.pic.fileId, `a ${b.pic.name}`]));
      await onSome?.(said);
      return said;
    },
  };
  return w;
}

beforeEach(() => { drive.fetched = []; drive.slow = 0; });

describe("the first run of eight", () => {
  it("goes out after eight downloads, not after two hundred and forty", async () => {
    const look = watcher();
    await captionSome(look, pics(240));
    expect(look.fetchedWhenFirstAsked).toBeLessThanOrEqual(PER_RUN);
  });

  it("so the count moves almost straight away", async () => {
    const seen: number[] = [];
    await captionSome(watcher(), pics(240), (k) => seen.push(k));
    expect(seen[0]).toBeLessThanOrEqual(PER_RUN);
  });
});

describe("what it holds in memory", () => {
  it("is one run's worth, not the whole batch", async () => {
    const look = watcher();
    await captionSome(look, pics(240));
    // Every handover is one run. 240 pictures of base64 at once is a
    // spike this box does not have room for.
    expect(Math.max(...look.handed)).toBeLessThanOrEqual(PER_RUN);
  });

  it("and it still gets through all of them", async () => {
    const look = watcher();
    const out = await captionSome(look, pics(240));
    expect(out.done).toBe(240);
    expect(look.handed.reduce((a, b) => a + b, 0)).toBe(240);
  });
});

describe("a last part-run", () => {
  it("is not left behind", async () => {
    const look = watcher();
    const out = await captionSome(look, pics(PER_RUN * 2 + 3));
    expect(out.done).toBe(PER_RUN * 2 + 3);
    expect(look.handed[look.handed.length - 1]).toBe(3);
  });
});

describe("runs that come back with nothing", () => {
  const deaf = (): any => ({
    where: "pc", chunk: PER_RUN, tries: 0,
    async look(batch: any[]) { (deaf as any).n = ((deaf as any).n ?? 0) + 1; return new Map(); },
  });

  it("stop it after a few, rather than after two hundred and forty", async () => {
    // Thirty dead runs is twenty minutes of a spinner next to a zero.
    // Three is under a minute, and then it says what is wrong.
    const look = deaf();
    let asked = 0;
    look.look = async () => { asked++; return new Map(); };
    const out = await captionSome(look, pics(240));
    expect(asked).toBeLessThanOrEqual(3);
    expect(out.done).toBe(0);
    expect(out.why).toBeTruthy();
  });

  it("but a run that works resets the patience", async () => {
    const look: any = { where: "pc", chunk: PER_RUN };
    let n = 0;
    look.look = async (batch: any[]) => {
      n++;
      // Nothing, nothing, then one that works, then nothing again.
      if (n === 3) return new Map(batch.map((b: any) => [b.pic.fileId, "a thing"]));
      return new Map();
    };
    const out = await captionSome(look, pics(240));
    expect(n).toBeGreaterThan(3);
    expect(out.done).toBe(PER_RUN);
  });
});
