/**
 * Walking the picture library without setting fire to Drive.
 *
 * It sat on "Counting: 0 found so far" for twenty minutes and then gave
 * up having scanned nothing. Two things did that, and they made each
 * other worse.
 *
 * The walk asked for six folders at a time — per folder. Six at the top,
 * thirty six a level down, two hundred and sixteen below that. A library
 * filed a few levels deep asks Drive for thousands of listings at once,
 * Drive rate limits it, and the listing code treats a refusal as "that
 * folder is empty". So the walk found nothing, which is also what an
 * empty library looks like, and it had no way to tell the difference.
 *
 * And the walk ran twice per pass: once to count what was left, once to
 * do the work. Two of the above, back to back.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const listings = vi.hoisted(() => ({
  images: new Map<string, any[]>(),
  folders: new Map<string, any[]>(),
  atOnce: 0,
  mostAtOnce: 0,
  calls: 0,
}));

vi.mock("../googleDrive", () => ({
  IMAGE_LIBRARY_ROOT_FOLDER_ID: "root",
  listImages: async (id: string) => {
    listings.calls++;
    listings.atOnce++;
    listings.mostAtOnce = Math.max(listings.mostAtOnce, listings.atOnce);
    await new Promise((r) => setTimeout(r, 2));
    listings.atOnce--;
    return listings.images.get(id) ?? [];
  },
  listFolders: async (id: string) => {
    listings.calls++;
    listings.atOnce++;
    listings.mostAtOnce = Math.max(listings.mostAtOnce, listings.atOnce);
    await new Promise((r) => setTimeout(r, 2));
    listings.atOnce--;
    return listings.folders.get(id) ?? [];
  },
  getImageBase64: async () => "",
  thumbnailBase64: async () => null,
  libraryReachable: async () => true,
}));

import { walkLibrary, WALK_AT_ONCE, forgetCount } from "../imageIndex";

/** A library filed four levels deep, six folders wide at every level. */
function deepLibrary() {
  listings.images.clear();
  listings.folders.clear();
  listings.atOnce = 0;
  listings.mostAtOnce = 0;
  listings.calls = 0;
  const build = (id: string, depth: number) => {
    if (depth >= 4) {
      listings.images.set(id, [{ id: `${id}_pic`, name: "a.png" }]);
      return;
    }
    const kids = Array.from({ length: 6 }, (_, i) => ({ id: `${id}.${i}`, name: `f${i}` }));
    listings.folders.set(id, kids);
    for (const k of kids) build(k.id, depth + 1);
  };
  build("root", 0);
}

beforeEach(() => { deepLibrary(); forgetCount(); });

describe("how hard it leans on Drive", () => {
  it("never asks for more at once than it is allowed to", async () => {
    await walkLibrary();
    // Six per folder, recursively, is thousands. One queue for the whole
    // walk is the number below, whatever shape the library is.
    expect(listings.mostAtOnce).toBeLessThanOrEqual(WALK_AT_ONCE);
  });

  it("still finds everything", async () => {
    const all = await walkLibrary();
    expect(all).toHaveLength(6 ** 4);
  });

  it("says how far it has got, including the folders", async () => {
    const seen: { pictures: number; folders: number }[] = [];
    await walkLibrary((p, f) => seen.push({ pictures: p, folders: f }));
    expect(seen.length).toBeGreaterThan(10);
    // The folder count climbs even while no pictures have turned up, which
    // is the difference between "working" and "hung".
    expect(seen[seen.length - 1].folders).toBeGreaterThan(seen[0].folders);
    expect(seen[seen.length - 1].pictures).toBe(6 ** 4);
  });
});

describe("a walk that comes back empty", () => {
  it("is not taken as an empty library", async () => {
    // Drive refusing every listing looks exactly like a library with
    // nothing in it. Calling that "all looked at" is the worst outcome:
    // every sheet made afterwards goes out with no picture and nothing
    // ever tries again.
    const { emptyIsSuspicious } = await import("../imageIndex");
    expect(emptyIsSuspicious(0, 8476)).toBe(true);
    expect(emptyIsSuspicious(0, null)).toBe(true);
    expect(emptyIsSuspicious(8476, 8476)).toBe(false);
    expect(emptyIsSuspicious(12, null)).toBe(false);
  });
});

describe("walking it twice for one pass", () => {
  it("does not", async () => {
    const { libraryNow } = await import("../imageIndex");
    await libraryNow();
    const after = listings.calls;
    await libraryNow();
    expect(listings.calls).toBe(after);
  });

  it("but does again once it is stale", async () => {
    const { libraryNow } = await import("../imageIndex");
    await libraryNow();
    const after = listings.calls;
    forgetCount();
    await libraryNow();
    expect(listings.calls).toBeGreaterThan(after);
  });
});

describe("a walk that found nothing, at boot", () => {
  it("is not reported as 'nothing left to do'", async () => {
    // keepLookingAtPictures stops when nothing is left. A walk Drive
    // refused also looks like nothing left, so the server went quiet, no
    // pass ran, and the panel had no count, no error and no button. The
    // count has to be able to say "I could not tell".
    const { notLookedAt, forgetCount } = await import("../imageIndex");
    listings.images.clear();
    listings.folders.clear();
    forgetCount();
    expect(await notLookedAt()).toBeNull();
  });

  it("says why, rather than nothing", async () => {
    const { indexState } = await import("../imageIndex");
    expect(indexState().lastError ?? "").toMatch(/didn't list|did not list/i);
  });

  it("because it has seen the library work once, and remembers", async () => {
    // This is the whole basis for not believing the zero. Before a good
    // walk has ever happened, zero is taken at face value, because a
    // genuinely empty library has to be allowed to be empty.
    const { walkedSomethingOnce, emptyIsSuspicious } = await import("../imageIndex");
    expect(walkedSomethingOnce()).toBe(true);
    expect(emptyIsSuspicious(0, null)).toBe(true);
    expect(emptyIsSuspicious(0, 0)).toBe(false);
  });
});

describe("the size the panel is told", () => {
  it("comes from the walk, even before a pass has run", async () => {
    const { libraryNow, indexState, forgetCount } = await import("../imageIndex");
    deepLibrary();
    forgetCount();
    await libraryNow();
    expect(indexState().total).toBe(6 ** 4);
  });
});
