/**
 * Asking for a different picture, and getting a different picture.
 *
 * "The spear image has three spears in it, can we replace it with a
 * different one?" The smith said it had, and the sheet kept the same
 * picture. Both true: the search is given the same words and the
 * library has not changed, so it hands back the same best match, which
 * is then saved over the top of itself.
 *
 * Nothing knew which library picture a sheet was already using, so
 * nothing could rule it out. Every saved picture now records the file
 * it came from, which also means the same picture is stored once
 * rather than once per sheet.
 *
 * And a copy somebody is carrying has to follow. An item handed to a
 * character is a copy, so changing the original left the player
 * looking at the old picture, which is the one they actually see.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";
import { bestEffort, bestOf, moreToLookAt, type Pic } from "../imageIndex";

const pic = (fileId: string, caption: string): Pic => ({ fileId, name: fileId, folder: "art", caption });

const library = [
  pic("three-spears", "three spears standing in a rack, iron and wood"),
  pic("one-spear", "a spear with an iron head and a wooden shaft"),
  pic("a-sword", "a sword, steel, plain"),
];

describe("searching for a picture", () => {
  it("gives a match, as it always did", () => {
    expect(bestEffort(["a spear"], library)?.pic.fileId).toMatch(/spear/);
  });

  it("gives the same one every time, which is the whole problem", () => {
    // Same words, same library, same answer. Asking for "a different
    // one" without saying which to avoid can only return this again.
    const first = bestEffort(["a spear"], library)!.pic.fileId;
    expect(bestEffort(["a spear"], library)!.pic.fileId).toBe(first);
  });

  it("can be told to leave one out, and then gives the other", () => {
    const first = bestEffort(["a spear"], library)!.pic.fileId;
    const other = bestEffort(["a spear"], library, new Set([first]));
    expect(other?.pic.fileId).not.toBe(first);
    expect(other?.pic.fileId).toMatch(/spear/);
  });

  it("and says there is nothing left when the only match is ruled out", () => {
    expect(bestEffort(["sword"], library, new Set(["a-sword"]))).toBeNull();
  });

  it("which the ranked search honours too", () => {
    const ranked = bestOf("spear", library, 5, new Set(["three-spears"]));
    expect(ranked.map((r) => r.pic.fileId)).not.toContain("three-spears");
  });
});

describe("remembering where a saved picture came from", () => {
  const images = readFileSync(join(process.cwd(), "server/agnostic/images.ts"), "utf8");
  const schema = readFileSync(join(process.cwd(), "shared/agnostic-schema.ts"), "utf8");

  it("is a column on the pictures table, declared so a deploy keeps it", () => {
    // Learned the hard way: a column the schema does not know about is
    // a column the next deploy drops.
    expect(schema).toMatch(/source: text\("source"\)/);
  });

  it("is written down when a library picture is saved", () => {
    expect(images).toMatch(/saveAgImage\(buffer: Buffer, source\?/);
  });

  it("and the same library picture is stored once, not once per sheet", () => {
    expect(images).toMatch(/already|existing/i);
  });
});

describe("the copies somebody is carrying", () => {
  const chat = readFileSync(join(process.cwd(), "server/itemSmithChat.ts"), "utf8");

  it("get the new picture too", () => {
    // An item handed to a character is a copy. Changing the original
    // leaves the player looking at the old one, which is the only one
    // they ever see.
    expect(chat).toMatch(/copiesOf/);
  });

  it("and the reply says how many went with it", () => {
    expect(chat).toMatch(/and .*cop(y|ies)/i);
  });
});

describe("what the smith is told about it", () => {
  const known = readFileSync(join(process.cwd(), "server/itemSmithKnowledge.ts"), "utf8");

  it("knows asking again gets a different picture", () => {
    expect(known).toMatch(/never the same again/i);
  });

  it("knows the copies follow, so it does not promise to chase them", () => {
    expect(known).toMatch(/copy somebody is\s+carrying/i);
  });

  it("and knows to say when the library has nothing else", () => {
    // Quietly leaving the old picture is what made this look broken.
    expect(known).toMatch(/nothing else in the library/i);
  });
});

describe("saving a picture when the column is not there yet", () => {
  const images = readFileSync(join(process.cwd(), "server/agnostic/images.ts"), "utf8");

  it("still saves the picture", () => {
    // A deploy that skipped the schema step would otherwise break every
    // upload in the app rather than just this one feature.
    expect(images).toMatch(/saving without its source/);
  });

  it("and the column is added at boot as well as by the deploy", () => {
    // The agnostic tables have their own boot guard, which has its own
    // test checking it declares every column the schema uses. That test
    // caught this one being missing.
    const guard = readFileSync(join(process.cwd(), "shared/agnostic-schema.ts"), "utf8");
    expect(guard).toMatch(/ALTER TABLE IF EXISTS agnostic_images ADD COLUMN IF NOT EXISTS source/);
  });
});

describe("the one bug that made all of the above pointless", () => {
  const index = readFileSync(join(process.cwd(), "server/imageIndex.ts"), "utf8");

  it("saving a library picture passes on which file it was", () => {
    // Everything above worked and nothing changed, because the one
    // place that actually saves a library picture called saveAgImage
    // with no source. So no row ever had one, so nothing could be
    // ruled out, so the search handed back the same picture every
    // time and saved it over itself under a brand new id: a different
    // address, the identical picture, and a sheet that looked
    // untouched.
    const saveFor = index.slice(index.indexOf("export async function saveFor"));
    expect(saveFor).toMatch(/saveAgImage\(Buffer\.from\(img\.data, "base64"\), fileId\)/);
  });
});

describe("asking a third and fourth time", () => {
  const chat = readFileSync(join(process.cwd(), "server/itemSmithChat.ts"), "utf8");
  const images = readFileSync(join(process.cwd(), "server/agnostic/images.ts"), "utf8");
  const schema = readFileSync(join(process.cwd(), "shared/schema.ts"), "utf8");
  const guard = readFileSync(join(process.cwd(), "shared/agnostic-schema.ts"), "utf8");

  it("keeps a trail rather than only the picture that is on there now", () => {
    // Knowing only the current one makes the answer flip between the
    // best two for ever: rule out A, get B; rule out B, get A.
    expect(images).toMatch(/export async function picturesTried/);
    expect(images).toMatch(/export async function rememberPicture/);
    expect(chat).toMatch(/imageIndex\.triedOn\(root\.id\)/);
    expect(chat).toMatch(/imageIndex\.noteTried\(root\.id, best\.pic\.fileId\)/);
  });

  it("and that trail is a declared table, so a deploy keeps it", () => {
    expect(schema).toMatch(/pgTable\("ag_picture_picks"/);
    expect(guard).toMatch(/CREATE TABLE IF NOT EXISTS ag_picture_picks/);
  });

  it("comes back round rather than saying there are none left", () => {
    expect(chat).toMatch(/imageIndex\.startOver\(root\.id\)/);
  });

  it("and a sheet whose history nothing recorded still changes on the first ask", () => {
    // Every picture put on before this existed has no trail at all.
    // The search is the same every time, so the picture it has is
    // whatever comes back first: skipping the top answer is the only
    // thing that can make that first ask do anything.
    expect(chat).toMatch(/const blind = !!note\.portrait && tried\.size === 0/);
  });
});

describe("asking about the copy on somebody's character", () => {
  const chat = readFileSync(join(process.cwd(), "server/itemSmithChat.ts"), "utf8");

  it("changes the item, not just that one copy", () => {
    // Otherwise the same question comes back tomorrow about the next
    // player holding one.
    expect(chat).toMatch(/const root = \(note\.copyOf \? store\.notes\.get\(note\.copyOf\) : null\) \?\? note/);
    expect(chat).toMatch(/const family = \[root, \.\.\.copiesOfDraft\(store, root\.id\)\]/);
  });
});

describe("whether the library still needs looking at", () => {
  it("believes the count, not a flag that a redeploy wipes", () => {
    // The flag lives in this process's memory. Every deploy set it back
    // to false, so the smith held sheets back and announced that the
    // library was not looked at yet, directly under a line reading
    // "8,476 pictures, all looked at". Both were reading different
    // things; only one of them was true.
    expect(moreToLookAt(0, false)).toBe(false);
    expect(moreToLookAt(0, true)).toBe(false);
  });

  it("and says yes while there really are some left", () => {
    expect(moreToLookAt(1, true)).toBe(true);
    expect(moreToLookAt(4000, false)).toBe(true);
  });

  it("falls back to the flag when the library cannot be counted", () => {
    // A walk that fails gives nothing back rather than zero. Reading
    // that as "all done" would let a half looked at library through and
    // put grey boxes in somebody's bag.
    expect(moreToLookAt(null, false)).toBe(true);
    expect(moreToLookAt(null, true)).toBe(false);
  });

  it("is what the smith actually asks", () => {
    const chat = readFileSync(join(process.cwd(), "server/itemSmithChat.ts"), "utf8");
    expect(chat).toMatch(/imageIndex\.moreToLookAt\(left, state\.complete\)/);
  });

  it("and when it does hold sheets back it says how many are left", () => {
    const chat = readFileSync(join(process.cwd(), "server/itemSmithChat.ts"), "utf8");
    expect(chat).toMatch(/leftToDo \? ` \(\$\{leftToDo\.toLocaleString\(\)\} to go\)`/);
  });
});
