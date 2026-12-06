/**
 * Changing a sheet that is already in play.
 *
 * The smith could only edit its own drafts: things still sitting in the
 * review list. Anything the GM had approved was out of reach, so "put a
 * better picture on the Featherstep Tonic" worked (pictures never had
 * that restriction) while "and make it worth 150" did not, which is a
 * strange pair of answers to the same sentence.
 *
 * The restriction was there so a conversation could not quietly rewrite
 * the campaign. That is still worth something, so an approved sheet is
 * not edited silently: the reply says that one was already in play.
 *
 * Throwing a sheet away is a different risk and stays drafts only.
 */
import { describe, it, expect, vi } from "vitest";
vi.mock("../agnostic/snapshot", () => ({ createFromSnapshot: vi.fn(), copyNotes: vi.fn(), takeSnapshot: vi.fn() }));
import { readFileSync } from "fs";
import { join } from "path";
import { pendingFolderFor, approvedFolderFor } from "@shared/agnostic/smithFolders";

const chat = readFileSync(join(process.cwd(), "server/itemSmithChat.ts"), "utf8");
const runChange = chat.slice(chat.indexOf("const sheets = Array.isArray(input?.sheets)"), chat.indexOf("const sheets = Array.isArray(input?.sheets)") + 1400);

describe("editing a sheet the GM has approved", () => {
  it("is allowed now", () => {
    expect(runChange).not.toMatch(/if \(!note \|\| !isDraft\(note\)\) \{ failed\.push\(`Nothing waiting with the id/);
  });

  it("can be asked for by name, not only by id", () => {
    // Nobody types a uuid at a chat box, and the smith only has ids for
    // things it made in that same conversation.
    expect(runChange).toMatch(/findSheet\(store, /);
  });

  it("says so when it changed something already in play", () => {
    expect(runChange).toMatch(/already approved|in play/i);
  });

  it("still refuses a template", () => {
    // findSheet never returns one, which is the thing keeping a
    // conversation from rewriting what every future sheet is built from.
    expect(chat).toMatch(/const real = Array\.from\(store\.notes\.values\(\)\)\.filter\(\(n\) => !n\.isTemplate\)/);
  });
});

describe("throwing a sheet away", () => {
  it("is still only ever a draft", () => {
    const scrap = chat.slice(chat.indexOf("async function runScrap"), chat.indexOf("async function runScrap") + 900);
    expect(scrap).toMatch(/isDraft\(note\)/);
  });
});

describe("what the smith is told about it", () => {
  const known = readFileSync(join(process.cwd(), "server/itemSmithKnowledge.ts"), "utf8");

  it("knows it can edit things already in play", () => {
    expect(known).toMatch(/already approved|already in play/i);
  });
});

describe("what a value is worth", () => {
  const known = readFileSync(join(process.cwd(), "server/itemSmithKnowledge.ts"), "utf8");

  it("is a dollar, and it says so", () => {
    expect(known).toMatch(/1 value is \$1|one value is one US dollar|\$1 USD/i);
  });

  it("gives the anchors it was asked for", () => {
    expect(known).toMatch(/health potion/i);
    expect(known).toMatch(/100/);
    expect(known).toMatch(/500/);
  });

  it("tells it to price against what the thing would cost for real", () => {
    expect(known).toMatch(/real life|in real life|really cost/i);
  });
});

describe("what a thing weighs", () => {
  const known = readFileSync(join(process.cwd(), "server/itemSmithKnowledge.ts"), "utf8");
  const ca = readFileSync(join(process.cwd(), "server/agnostic/kits/ca.ts"), "utf8");

  it("is pounds, and real ones", () => {
    expect(known).toMatch(/weight is in pounds/i);
    expect(known).toMatch(/really weigh/i);
  });

  it("is allowed to be a fraction of one", () => {
    expect(known).toMatch(/0\.1/);
    // And the box actually takes a fraction, or the advice is a lie.
    expect(ca).toMatch(/num\("weight", "Weight".*step: 0\.1/s);
  });

  it("says why it matters, so it is not just a number to fill in", () => {
    expect(known).toMatch(/carry capacity/i);
  });
});
