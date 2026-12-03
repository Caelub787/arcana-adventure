/**
 * Finding a picture by what it shows rather than what it is called.
 *
 * The whole feature rests on one claim: that a sentence written after looking
 * at a picture beats a filename. So these are mostly about the scoring, with
 * the badly named files that made it necessary used as the examples.
 */
import { describe, it, expect } from "vitest";
import { words, score, bestOf, tidyCaption, mediaOf, type Pic } from "../imageIndex";

const pic = (name: string, folder: string, caption: string): Pic => ({ fileId: name, name, folder, caption });

/** A library like a real one: half of it named usefully, half of it not. */
const LIBRARY: Pic[] = [
  pic("IMG_2831.png", "Weapons/Polearms", "a steel spear with a long wooden shaft and a leaf-shaped head"),
  pic("IMG_2832.png", "Weapons/Blades", "a short iron dagger with a leather-wrapped grip"),
  pic("boomerang.png", "Weapons/Thrown", "a curved wooden boomerang, carved with simple markings"),
  pic("Screenshot 2024-11-02.png", "Potions", "a round glass bottle of bright red liquid, stoppered with cork"),
  pic("vial_empty.png", "Potions", "an empty glass vial with a cork stopper"),
  pic("asset_0041.webp", "Armor", "a pair of brown leather bracers with brass buckles"),
  pic("rope.jpg", "Misc", "a coiled length of thick hemp rope"),
  pic("DSC_0192.jpg", "Misc", "a stack of folded white cloth bandages"),
  pic("book1.png", "Misc", "a small leather-bound journal with a ribbon marker"),
];

describe("the words worth matching on", () => {
  it("drops the ones nobody searches by", () => {
    expect(words("a picture of the spear")).toEqual(["spear"]);
  });

  it("treats a plural as the thing itself", () => {
    expect(words("bracers")).toEqual(["bracer"]);
    expect(words("spears and daggers")).toEqual(["spear", "dagger"]);
  });

  it("doesn't mangle a word that just ends in s", () => {
    expect(words("glass")).toEqual(["glass"]);
  });

  it("ignores file extensions, which match everything and mean nothing", () => {
    expect(words("IMG_2831.png")).toEqual(["img", "2831"]);
  });
});

describe("picking the right picture", () => {
  const best = (want: string) => bestOf(want, LIBRARY, 1)[0]?.pic.fileId;

  it("finds a thing whose filename says nothing at all", () => {
    // This is the case the whole feature exists for.
    expect(best("a steel spear")).toBe("IMG_2831.png");
    expect(best("a dagger")).toBe("IMG_2832.png");
    expect(best("leather bracers")).toBe("asset_0041.webp");
  });

  it("tells two badly named files of the same kind apart", () => {
    // Both are IMG_283x.png in Weapons. Only the caption separates them.
    expect(best("a long polearm with a leaf shaped head")).toBe("IMG_2831.png");
    expect(best("a small blade with a wrapped grip")).toBe("IMG_2832.png");
  });

  it("tells a full bottle from an empty one", () => {
    expect(best("an empty glass vial")).toBe("vial_empty.png");
    expect(best("a bottle of red liquid")).toBe("Screenshot 2024-11-02.png");
  });

  it("still lets a usefully named file win", () => {
    // The name counts for least, not for nothing.
    expect(best("a boomerang")).toBe("boomerang.png");
    expect(best("rope")).toBe("rope.jpg");
  });

  it("uses the folder as the hint it is", () => {
    // A library sorted into folders is already half a description.
    const twoWeapons = [pic("a.png", "Weapons", "a long thin thing"), pic("b.png", "Potions", "a long thin thing")];
    expect(bestOf("a weapon", twoWeapons, 1)[0].pic.fileId).toBe("a.png");
  });

  it("leans on the caption over the folder and the name", () => {
    // Somebody looked at the picture to write the caption. Nobody looked at
    // the picture to name the file.
    const confusing = [
      pic("spear.png", "Weapons", "a coil of rope"),
      pic("IMG_01.png", "Misc", "a steel spear with a wooden shaft"),
    ];
    expect(bestOf("a spear", confusing, 1)[0].pic.fileId).toBe("IMG_01.png");
  });

  it("says nothing rather than offering something unrelated", () => {
    // A wrong picture on a sheet is worse than no picture: nobody checks a
    // field that already looks filled in.
    expect(bestOf("a spaceship", LIBRARY, 1)).toEqual([]);
    expect(bestOf("", LIBRARY, 1)).toEqual([]);
  });

  it("offers them best first", () => {
    const some = bestOf("a glass bottle of liquid", LIBRARY, 3);
    expect(some.length).toBeGreaterThan(1);
    for (let i = 1; i < some.length; i++) expect(some[i - 1].score).toBeGreaterThanOrEqual(some[i].score);
  });

  it("gives the same answer every time, so a sheet doesn't change picture on a whim", () => {
    const twice = [bestOf("a dagger", LIBRARY, 3), bestOf("a dagger", LIBRARY, 3)];
    expect(twice[0].map((s) => s.pic.fileId)).toEqual(twice[1].map((s) => s.pic.fileId));
  });

  it("can't match on something that has never been looked at", () => {
    // An unlooked-at picture has no caption, so only its name and folder can
    // speak for it — which is the state the whole feature is trying to leave.
    const unseen = [pic("IMG_9999.png", "", "")];
    expect(bestOf("a spear", unseen, 1)).toEqual([]);
  });
});

describe("tidying up what the model wrote", () => {
  it("drops the preamble it was told not to write", () => {
    for (const said of [
      "This image shows a steel spear.",
      "The image shows: a steel spear.",
      "It shows a steel spear.",
      "Depicts a steel spear.",
    ]) {
      expect(tidyCaption(said).toLowerCase()).toBe("a steel spear.");
    }
  });

  it("flattens it to one line", () => {
    expect(tidyCaption("a spear\n\nwith a  shaft")).toBe("a spear with a shaft");
  });

  it("won't keep an essay", () => {
    expect(tidyCaption("x".repeat(900)).length).toBe(400);
  });

  it("gives back nothing for nothing", () => {
    for (const nothing of ["", "   ", null as any, undefined as any]) expect(tidyCaption(nothing)).toBe("");
  });
});

describe("what can be sent to be looked at", () => {
  it("takes the kinds a model can see", () => {
    for (const kind of ["jpeg", "png", "gif", "webp"]) {
      expect(mediaOf(`data:image/${kind};base64,AAAA`)?.media).toBe(`image/${kind}`);
    }
  });

  it("keeps the bytes and drops the wrapper", () => {
    expect(mediaOf("data:image/png;base64,SGVsbG8=")?.data).toBe("SGVsbG8=");
  });

  it("refuses anything else rather than sending it and failing", () => {
    for (const no of ["", "not a url", "data:image/svg+xml;base64,AAAA", "data:text/plain;base64,AAAA", "https://example.com/a.png"]) {
      expect(mediaOf(no)).toBe(null);
    }
  });
});
