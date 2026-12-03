/**
 * The battlemap a campaign starts with.
 *
 * One constant with two readers — what a new campaign gets, and what an old
 * one is moved to when the default changes — so the rule worth pinning is
 * that moving an old one never touches a picture somebody chose.
 */
import { describe, it, expect } from "vitest";
import { DEFAULT_BATTLEMAP, PAST_DEFAULT_BATTLEMAPS, onDefaultBattlemap } from "../battlemapDefaults";

describe("which scenes follow the default", () => {
  it("follows it when nobody has chosen a picture", () => {
    for (const past of PAST_DEFAULT_BATTLEMAPS) expect(onDefaultBattlemap(past), past).toBe(true);
  });

  it("leaves a picture somebody chose alone", () => {
    // The whole point. A campaign's own map is not the app's to replace.
    for (const mine of [
      "/attached_assets/Rocky-Coast-Gridded-26x39-MapPublic_1764299167293.jpg",
      "https://example.com/our-tavern.png",
      "/uploads/scene-backgrounds/abc.webp",
    ]) {
      expect(onDefaultBattlemap(mine), mine).toBe(false);
    }
  });

  it("forgives a stray space, since these came out of a database", () => {
    expect(onDefaultBattlemap(` ${DEFAULT_BATTLEMAP} `)).toBe(true);
  });

  it("counts an empty one as unchosen", () => {
    for (const nothing of ["", null, undefined]) expect(onDefaultBattlemap(nothing as any)).toBe(true);
  });
});

describe("the list of past defaults", () => {
  it("still has the one in use, so a boot that changes nothing changes nothing", () => {
    // The move is "anything on a past default goes to the current one". Drop
    // the current one out of the list and a campaign that already followed
    // the default stops being recognised as following it.
    expect(PAST_DEFAULT_BATTLEMAPS).toContain(DEFAULT_BATTLEMAP);
  });

  it("names real files under the assets folder", () => {
    for (const path of PAST_DEFAULT_BATTLEMAPS) {
      expect(path.startsWith("/attached_assets/"), path).toBe(true);
    }
  });

  it("has no duplicates, which would only ever be a copy-paste", () => {
    expect(new Set(PAST_DEFAULT_BATTLEMAPS).size).toBe(PAST_DEFAULT_BATTLEMAPS.length);
  });
});

describe("how it is wired", () => {
  it("is the one place the filename lives", async () => {
    const { readFileSync } = await import("fs");
    for (const file of ["../../client/src/pages/Campaign.tsx", "../../server/agnostic/provision.ts", "../../server/routes.ts"]) {
      const src = readFileSync(new URL(file, import.meta.url), "utf8");
      expect(src, file).toContain("DEFAULT_BATTLEMAP");
      // Not the filename typed out again next to it.
      expect(src.includes('backgroundImage: "/attached_assets/'), file).toBe(false);
    }
  });
});
