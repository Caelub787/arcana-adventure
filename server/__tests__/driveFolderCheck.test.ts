/**
 * What the app says when a folder isn't in the image library.
 *
 * The case that cost an afternoon: two folders in Drive with the same name,
 * one inside the library and one next to it. Every visible thing matched, so
 * adding a folder to the wrong twin looked exactly like adding it to the
 * right one. The verdict has to say "you have two of these" out loud,
 * because nothing else anywhere does.
 */
import { describe, it, expect } from "vitest";
import { outsideVerdict, folderIdFrom } from "../googleDrive";

describe("the verdict for a folder outside the library", () => {
  it("says there are two, and which one is the real one", () => {
    const said = outsideVerdict("6000FantasyIcons", "AA Icons", {
      id: "1J5bhfz", name: "6000FantasyIcons",
    });
    expect(said).toContain("two with the same name");
    expect(said).toContain("AA Icons");
    // No raw URL in the words: the link is a link, so it can be clicked.
    expect(said).not.toContain("http");
  });

  it("names the library folder so you know what to drag it into", () => {
    const said = outsideVerdict("Maps", "AA Icons", null);
    expect(said).toContain('"Maps"');
    expect(said).toContain('"AA Icons"');
    expect(said).toContain("Drag it");
  });

  it("still reads properly when Drive won't tell us the names", () => {
    const said = outsideVerdict(null, null, null);
    expect(said).toContain("the image library folder");
    expect(said).not.toContain("null");
    expect(said).not.toContain('""');
  });
});

describe("reading a folder id out of what you pasted", () => {
  it("takes the id out of the link you'd actually copy", () => {
    expect(folderIdFrom("https://drive.google.com/drive/folders/1ogb9t9EtS0a5HiQ0Y9i8veK_1AR3Lcqu?usp=sharing"))
      .toBe("1ogb9t9EtS0a5HiQ0Y9i8veK_1AR3Lcqu");
  });

  it("copes with the /u/1/ link you get from a second account", () => {
    expect(folderIdFrom("https://drive.google.com/drive/u/1/folders/1MAdVTaRIO4r2ZsQU5AxEyQgb9iH_na6D"))
      .toBe("1MAdVTaRIO4r2ZsQU5AxEyQgb9iH_na6D");
  });

  it("takes a bare id as-is", () => {
    expect(folderIdFrom("  1MAdVTaRIO4r2ZsQU5AxEyQgb9iH_na6D  ")).toBe("1MAdVTaRIO4r2ZsQU5AxEyQgb9iH_na6D");
  });
});
