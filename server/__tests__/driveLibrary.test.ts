/**
 * Finding a folder somebody added to the image library.
 *
 * Two defects met here. Listings asked for one page of a hundred and stopped,
 * so a folder with more in it quietly showed a hundred things and no sign
 * there were more. And listing only ever used the public API key, which can
 * read only what is broadly shared — while downloading had always fallen back
 * to the connected account. So a folder added and not shared was invisible,
 * even though its pictures would have loaded fine if you could have found
 * them.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { folderIdFrom } from "../googleDrive";

describe("reading a folder link", () => {
  it("takes the id out of a Drive link", () => {
    expect(folderIdFrom("https://drive.google.com/drive/u/1/folders/1ogb9t9EtS0a5HiQ0Y9i8veK_1AR3Lcqu"))
      .toBe("1ogb9t9EtS0a5HiQ0Y9i8veK_1AR3Lcqu");
  });

  it("copes with the link as it comes off the clipboard", () => {
    for (const raw of [
      "  https://drive.google.com/drive/folders/1ABCdefGHIjklMNO?usp=sharing  ",
      "https://drive.google.com/open?id=1ABCdefGHIjklMNO",
      "https://drive.google.com/drive/u/0/folders/1ABCdefGHIjklMNO",
    ]) {
      expect(folderIdFrom(raw), raw).toBe("1ABCdefGHIjklMNO");
    }
  });

  it("takes a bare id as a bare id", () => {
    expect(folderIdFrom("1ABCdefGHIjklMNO")).toBe("1ABCdefGHIjklMNO");
  });

  it("gives nothing back for nothing", () => {
    for (const nothing of ["", "   ", null, undefined]) expect(folderIdFrom(nothing as any)).toBe("");
  });
});

describe("how the library is listed", () => {
  const source = readFileSync(new URL("../googleDrive.ts", import.meta.url), "utf8");

  it("reads every page, not just the first hundred", () => {
    // A folder with more than a page in it showed a hundred things and no
    // sign there were more, which is the worst kind of missing: it looks
    // like the whole answer.
    expect(source).toContain("nextPageToken");
    const walk = source.slice(source.indexOf("async function everyPage"), source.indexOf("async function listTwice"));
    expect(walk).toContain("do {");
    expect(walk).toMatch(/while \(pageToken/);
  });

  it("stops rather than paging forever", () => {
    const walk = source.slice(source.indexOf("async function everyPage"), source.indexOf("async function listTwice"));
    expect(walk).toMatch(/out\.length < cap/);
  });

  it("asks again as the connected account when the key sees nothing", () => {
    // Empty rather than failed is the trigger: the key does not error on a
    // folder it cannot see, it returns nothing, which looks exactly like an
    // empty folder until you look again with better eyes.
    const twice = source.slice(source.indexOf("export async function listEither"), source.indexOf("export async function listFolders"));
    expect(twice).toContain("getGoogleDriveClient()");
    expect(twice).toMatch(/if \(answered && first\.length\) return first;/);
  });

  it("but only believes an empty answer from something that answered", () => {
    // Both ways failing used to come back as an empty folder, so one
    // refusal made the whole library quietly smaller: the short count
    // became the total and those pictures were never captioned.
    // server/__tests__/listEither.test.ts drives all four cases.
    const either = source.slice(source.indexOf("export async function listEither"), source.indexOf("async function listTwice"));
    expect(either).toMatch(/throw new Error\(`couldn't list \$\{what\}/);
  });

  it("still only ever offers the library, whichever eyes found it", () => {
    // The connected account can see far more than the library. The same
    // guard the download path uses keeps the rest of it out of reach.
    const twice = source.slice(source.indexOf("async function listTwice"), source.indexOf("export async function listFolders"));
    expect(twice).toContain("isUnderLibraryRoot");
  });

  it("uses the fallback for both folders and pictures", () => {
    for (const fn of ["export async function listFolders", "export async function listImages"]) {
      const body = source.slice(source.indexOf(fn), source.indexOf(fn) + 700);
      expect(body, fn).toContain("listTwice(");
    }
  });
});

describe("saying why a folder isn't showing", () => {
  const source = readFileSync(new URL("../googleDrive.ts", import.meta.url), "utf8");
  // The wording lives in outsideVerdict now, just above the check itself.
  const check = source.slice(source.indexOf("export function outsideVerdict"));

  it("tells the four causes apart rather than saying 'not found'", () => {
    // Wrong link, not shared, not in the library, empty to the account that
    // reads it. They look identical from the app and need quite different
    // fixes.
    expect(check).toMatch(/Nothing on this server can see that folder/);
    expect(check).toMatch(/so the app never looks in it/);
    expect(check).toMatch(/looks empty to it/);
    expect(check).toMatch(/connected account rather than the public key/);
  });

  it("says what to do, not just what is wrong", () => {
    expect(check).toMatch(/Drag it into/);
    expect(check).toMatch(/two with the same name/);
    expect(check).toMatch(/share them the same way as the folder/i);
  });
});
