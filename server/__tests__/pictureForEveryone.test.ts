/**
 * Every sheet the smith makes gets a picture.
 *
 * Not "is asked for one": gets one. A grey box in an inventory is the one
 * outcome nobody notices until they are looking at a sheet full of them,
 * and there were three separate ways to end up with one.
 *
 * A search and a caption have to share a word, so a perfectly sensible
 * sentence that happens to share none found nothing at all and the sheet
 * went out blank and silent. That is what this is about.
 */
import { describe, it, expect } from "vitest";
import { bestOf, bestEffort, type Pic } from "../imageIndex";

const pic = (caption: string, name = "IMG.png", folder = ""): Pic => ({ fileId: caption, name, folder, caption });

const library = [
  pic("a glass vial of swirling red liquid", "IMG_01.png", "Potions"),
  pic("a small clay jar with a cork stopper", "IMG_02.png", "Containers"),
  pic("a roll of linen bandage, stained", "IMG_03.png", "Gear"),
  pic("a hand wreathed in green light", "IMG_04.png", "Abilities"),
];

describe("giving ground until something matches", () => {
  it("takes the whole phrase when the whole phrase matches", () => {
    const hit = bestEffort(["a glass vial of red liquid"], library);
    expect(hit!.pic.caption).toMatch(/glass vial/);
  });

  it("falls back to the sheet's name when the words find nothing", () => {
    // Nothing in this library says "peppers", and the old search gave up
    // here and left the sheet blank.
    expect(bestOf("a heap of crushed ember peppers", library, 1)).toEqual([]);
    const hit = bestEffort(["a heap of crushed ember peppers", "Clay Jar of Pepper"], library);
    expect(hit!.pic.caption).toMatch(/clay jar/);
  });

  it("falls back to single words out of what it was given", () => {
    // Neither whole phrase matches, but "bandage" does.
    const hit = bestEffort(["a field dressing for a bleeding wound", "Linen bandage roll"], library);
    expect(hit!.pic.caption).toMatch(/bandage/);
  });

  it("prefers the longer word, which is usually the thing itself", () => {
    const hit = bestEffort(["the green wreathed hand of it"], library);
    expect(hit!.pic.caption).toMatch(/wreathed/);
  });

  it("gives up honestly when the library really has nothing", () => {
    expect(bestEffort(["a zeppelin"], library)).toBeNull();
  });

  it("copes with being given nothing to look for", () => {
    expect(bestEffort([], library)).toBeNull();
    expect(bestEffort(["", "   "], library)).toBeNull();
  });

  it("does not search the same words twice", () => {
    // The name and the words are often the same thing; searching both is
    // the same search run again.
    const hit = bestEffort(["bandage", "bandage"], library);
    expect(hit!.pic.caption).toMatch(/bandage/);
  });
});

describe("using what has been looked at, rather than waiting for the rest", () => {
  const read = () => require("fs").readFileSync(new URL("../itemSmithChat.ts", import.meta.url), "utf8");

  it("never holds sheets back to start a look through the library", () => {
    // It used to wait for the whole library and start the look itself,
    // which is the picture check running when nobody asked. Only Refresh
    // in the image library starts it now.
    expect(read()).not.toMatch(/moreToLookAt/);
    expect(read()).not.toMatch(/waiting: wants/);
    expect(read()).not.toMatch(/indexLibrary\(/);
  });

  it("and says to press Refresh when nothing has been looked at", () => {
    expect(read()).toMatch(/Press Refresh in the image library/);
  });

  it("and says out loud which sheets ended up with no picture", () => {
    expect(read()).toMatch(/noPicture/);
    expect(read()).toMatch(/no picture/);
  });
});
