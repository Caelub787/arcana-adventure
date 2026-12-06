/**
 * A folder Drive refused is not a folder with nothing in it.
 *
 * The listing helper tries the API key, then the connected account, and
 * if both throw it returns an empty array. The walk then records that
 * folder as holding no pictures and carries on, so the library quietly
 * comes back smaller than it is.
 *
 * That is worse than it sounds. The short count becomes the total, the
 * pictures in that folder are never captioned, and the pass can reach
 * the end and declare itself finished having never seen most of the
 * library. Everything made after that goes out with no picture and
 * nothing ever tries again.
 *
 * This is the third time this exact shape has bitten: a read that
 * failed, swallowed, and mistaken for an answer. The empty Drive walk,
 * the empty caption read, and now one folder at a time. An empty answer
 * from a failed read is not data.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const drive = vi.hoisted(() => ({ refuse: new Set<string>(), tree: new Map<string, any[]>() }));

vi.mock("../googleDrive", () => ({
  IMAGE_LIBRARY_ROOT_FOLDER_ID: "root",
  libraryReachable: async () => true,
  thumbnailBase64: async () => null,
  getImageBase64: async () => "",
  listFolders: async (id: string) => {
    if (drive.refuse.has(id)) throw new Error("Drive said no");
    return drive.tree.get(`f:${id}`) ?? [];
  },
  listImages: async (id: string) => {
    if (drive.refuse.has(id)) throw new Error("Drive said no");
    return drive.tree.get(`i:${id}`) ?? [];
  },
}));
vi.mock("../db", () => ({ pool: { query: async () => ({ rows: [] }) } }));

import { walkLibrary, forgetCount } from "../imageIndex";

beforeEach(() => {
  drive.refuse.clear();
  drive.tree.clear();
  drive.tree.set("f:root", [{ id: "art", name: "Art" }, { id: "icons", name: "Icons" }]);
  drive.tree.set("i:art", [{ id: "a1", name: "a.png" }, { id: "a2", name: "b.png" }]);
  drive.tree.set("i:icons", [{ id: "i1", name: "c.png" }]);
  forgetCount();
});

describe("walking a library Drive is answering properly", () => {
  it("finds everything", async () => {
    expect(await walkLibrary()).toHaveLength(3);
  });
});

describe("walking one where a folder is refused", () => {
  it("does not come back short and pretend that is the library", async () => {
    // Quietly returning two of three is the failure: two becomes the
    // total, the third folder is never captioned, and the pass can
    // declare itself finished having never seen it.
    drive.refuse.add("icons");
    await expect(walkLibrary()).rejects.toThrow();
  });

  it("says which folder, so it is findable", async () => {
    drive.refuse.add("icons");
    await expect(walkLibrary()).rejects.toThrow(/Icons|icons/);
  });

  it("fails the same way when the refusal is at the top", async () => {
    drive.refuse.add("root");
    await expect(walkLibrary()).rejects.toThrow();
  });

  it("and a genuinely empty folder is still just empty", async () => {
    drive.tree.set("i:icons", []);
    expect(await walkLibrary()).toHaveLength(2);
  });
});
