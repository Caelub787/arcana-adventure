/**
 * A sheet with no picture on it yet is not finished.
 *
 * Two things follow, and they are the same thing twice: don't show it, and
 * don't hand it over. A GM asked to approve something still being built is
 * being asked the wrong question, and an item that lands in somebody's bag
 * as a grey box is the half-done state leaking into the campaign.
 *
 * So it waits in Finishing, out of the review list, and moves to Waiting by
 * itself when the picture arrives. Everything that CHANGES a draft still
 * reaches it there, because it is every bit as much the smith's to tune or
 * bin as one in the list.
 */
import { describe, it, expect } from "vitest";
import {
  SMITH_ROOT, SMITH_WAITING, SMITH_WORKING,
  pendingFolderFor, approvedFolderFor, workingFolderFor,
  isPending, isWorking, isDraft, isSmithMade,
} from "@shared/agnostic/smithFolders";

const at = (folder: string) => ({ folder });

describe("where a sheet sits", () => {
  it("has a folder of its own for the unfinished ones", () => {
    expect(workingFolderFor("item")).toBe(`${SMITH_WORKING}/Items`);
    expect(workingFolderFor("item")).not.toBe(pendingFolderFor("item"));
  });

  it("keeps them all under the smith's own folder", () => {
    for (const f of [pendingFolderFor("item"), approvedFolderFor("item"), workingFolderFor("item")]) {
      expect(isSmithMade(at(f)), f).toBe(true);
      expect(f.startsWith(`${SMITH_ROOT}/`)).toBe(true);
    }
  });
});

describe("what counts as waiting for you", () => {
  it("is only the finished ones", () => {
    expect(isPending(at(pendingFolderFor("item")))).toBe(true);
    expect(isPending(at(workingFolderFor("item")))).toBe(false);
    expect(isPending(at(approvedFolderFor("item")))).toBe(false);
  });

  it("and an unfinished one is still a draft", () => {
    // Everything that changes a draft asks this one: tune it, rename it,
    // bin it. Only "show it to the GM" asks the narrower question.
    expect(isDraft(at(workingFolderFor("item")))).toBe(true);
    expect(isDraft(at(pendingFolderFor("item")))).toBe(true);
    expect(isDraft(at(approvedFolderFor("item")))).toBe(false);
  });

  it("knows an unfinished one when it sees it", () => {
    expect(isWorking(at(workingFolderFor("ability")))).toBe(true);
    expect(isWorking(at(pendingFolderFor("ability")))).toBe(false);
  });

  it("says no to a sheet that is nothing to do with the smith", () => {
    for (const check of [isPending, isWorking, isDraft, isSmithMade]) {
      expect(check(at("Gear/Weapons"))).toBe(false);
      expect(check({ folder: null })).toBe(false);
    }
  });

  it("is not fooled by a folder that merely starts the same", () => {
    expect(isPending(at(`${SMITH_WAITING}x/Items`))).toBe(false);
    expect(isWorking(at(`${SMITH_WORKING}x/Items`))).toBe(false);
  });
});

describe("the two halves agree", () => {
  const read = (p: string) => require("fs").readFileSync(new URL(p, import.meta.url), "utf8");

  it("the smith shows the finished ones and changes all of them", () => {
    const src = read("../itemSmithChat.ts");
    // The review list is the narrow question...
    expect(src).toMatch(/pendingOf[\s\S]{0,200}isPending\(n\)/);
    // ...and tune, revise, scrap and discard are the wide one. An isPending
    // guard on any of those strands a sheet the moment it is parked.
    expect(src).not.toMatch(/if \(!note \|\| !isPending\(note\)\) \{ failed/);
    expect(src).not.toMatch(/if \(!isPending\(note\)\) \{ failed/);
  });

  it("the browser reads the same rule from the same file", () => {
    const ui = read("../../client/src/agnostic/ItemSmith.tsx");
    expect(ui).toMatch(/from "@shared\/agnostic\/smithFolders"/);
    expect(ui).toMatch(/isPending\(n\)/);
  });
});
