/**
 * Whether this server can reach the picture library.
 *
 * There are two ways in: an API key against the publicly shared folder,
 * and the connected Google account. Everything in ./googleDrive falls back
 * from the first to the second, which is why the image browser lists
 * thousands of pictures on a deployment with no API key at all.
 *
 * The item smith asked only whether the key was set. On exactly those
 * deployments it decided there was no library, looked at nothing, and
 * every item, ability and aspect it made came out with no picture, while
 * the browser beside it showed the library working perfectly. Nothing in
 * the chain was broken. It was never started.
 */
import { describe, it, expect, vi, beforeEach } from "vitest";

const libraryReachable = vi.fn();
vi.mock("../googleDrive", () => ({
  IMAGE_LIBRARY_ROOT_FOLDER_ID: "root",
  listFolders: vi.fn(async () => []),
  listImages: vi.fn(async () => []),
  getImageBase64: vi.fn(),
  thumbnailBase64: vi.fn(),
  libraryReachable,
}));

beforeEach(() => {
  vi.resetModules();
  libraryReachable.mockReset();
  delete process.env.GOOGLE_API_KEY;
});

/** A fresh copy, since the answer is remembered per process. */
const fresh = async () => await import("../imageIndex");

describe("asking the library instead of the environment", () => {
  it("says yes when the connected account can reach it, with no API key", async () => {
    // The case that was broken, and the only one that mattered.
    libraryReachable.mockResolvedValue(true);
    const m = await fresh();
    expect(await m.libraryUsable()).toBe(true);
    expect(m.libraryReady()).toBe(true);
  });

  it("says no when it genuinely cannot be reached", async () => {
    libraryReachable.mockResolvedValue(false);
    const m = await fresh();
    expect(await m.libraryUsable()).toBe(false);
  });

  it("does not ask at all when there is an API key", async () => {
    process.env.GOOGLE_API_KEY = "k";
    const m = await fresh();
    expect(await m.libraryUsable()).toBe(true);
    expect(libraryReachable).not.toHaveBeenCalled();
  });

  it("asks once and remembers, rather than once per picture", async () => {
    libraryReachable.mockResolvedValue(true);
    const m = await fresh();
    await m.libraryUsable();
    await m.libraryUsable();
    await m.libraryUsable();
    expect(libraryReachable).toHaveBeenCalledTimes(1);
  });

  it("keeps asking while the answer is no, so it recovers on its own", async () => {
    // A deployment that comes up before its credentials do should not be
    // stuck saying "no library" until somebody restarts it.
    libraryReachable.mockResolvedValue(false);
    const m = await fresh();
    await m.libraryUsable();
    await m.libraryUsable();
    expect(libraryReachable).toHaveBeenCalledTimes(2);
  });

  it("counts nothing when it cannot reach the library", async () => {
    libraryReachable.mockResolvedValue(false);
    const m = await fresh();
    expect(await m.notLookedAt()).toBeNull();
  });
});

describe("what the smith and the panel do with it", () => {
  const read = (p: string) => require("fs").readFileSync(new URL(p, import.meta.url), "utf8");

  it("the smith asks the library, not the environment variable", () => {
    expect(read("../itemSmithChat.ts")).toMatch(/await imageIndex\.libraryUsable\(\)/);
  });

  it("the panel says so out loud when it cannot be reached", () => {
    // The state that made every sheet blank, and said nothing at all.
    expect(read("../../client/src/agnostic/ItemSmith.tsx")).toMatch(/can't reach your picture library/);
  });
});
