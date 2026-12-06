/**
 * A failed read of the captions must never read as "nothing is done".
 *
 * The scan got most of the way through 8,476 pictures, a deploy landed,
 * and it started again from the beginning. The captions were all still
 * in the database. The query that reads them back failed once — a
 * connection dropped mid-deploy, the table briefly locked by the boot
 * schema guard, it does not matter which — and it answered with an empty
 * map instead of saying so.
 *
 * Empty means nothing has been looked at. So everything was "still to
 * do" and the whole library went round again, and the only sign of it
 * was one line in a log on the server.
 *
 * This is the same shape as the walk of Drive that came back empty and
 * was taken as an empty library. I fixed that one and left this one.
 * Both are a read failing quietly and being mistaken for an answer.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const db = vi.hoisted(() => ({ fail: false, rows: [] as any[] }));

vi.mock("../db", () => ({
  pool: {
    query: async () => {
      if (db.fail) throw new Error("connection terminated");
      return { rows: db.rows };
    },
  },
}));
vi.mock("../googleDrive", () => ({
  IMAGE_LIBRARY_ROOT_FOLDER_ID: "root",
  // A library with something in it, or the pass stops at the walk and
  // never reaches the question this is about.
  listImages: async (id: string) => (id === "root" ? [{ id: "a", name: "a.png", thumbnailLink: "t" }] : []),
  listFolders: async () => [],
  libraryReachable: async () => true,
  thumbnailBase64: async () => null,
  getImageBase64: async () => "",
}));

import { savedCaptions, indexState, forgetCount } from "../imageIndex";

beforeEach(() => { db.fail = false; db.rows = []; forgetCount(); });

describe("reading back what has been captioned", () => {
  it("gives them back when the database answers", async () => {
    db.rows = [{ file_id: "a", name: "a.png", folder: "x", caption: "a sword" }];
    expect((await savedCaptions()).size).toBe(1);
  });

  it("says it could not read rather than saying there are none", async () => {
    db.fail = true;
    await expect(savedCaptions()).rejects.toThrow();
  });
});

describe("a pass that cannot read them", () => {
  it("stops instead of starting the library over", async () => {
    const { indexLibrary } = await import("../imageIndex");
    db.fail = true;
    await indexLibrary({ where: "pc", chunk: 8, look: async () => new Map() });
    const s = indexState();
    expect(s.lastError ?? "").toMatch(/already been looked at|couldn't read/i);
    expect(s.complete).toBe(false);
  });

  it("and says nothing was looked at twice", async () => {
    expect(indexState().lastError ?? "").toMatch(/nothing was looked at again|again/i);
  });
});

describe("searching, where an empty answer is only unhelpful", () => {
  it("does not take the whole request down with it", async () => {
    const { lookFor } = await import("../imageIndex");
    db.fail = true;
    await expect(lookFor("sword")).resolves.toEqual([]);
  });
});
