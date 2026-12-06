/**
 * Getting the captions back onto the right pictures.
 *
 * The log settled this. From 12:56 onwards the computer said "Said what
 * 8 of them show" for forty minutes straight, every eighteen seconds,
 * and the panel sat on 0 of 8,476 and then gave up saying the computer
 * had said nothing about the pictures. Both were true. Claude described
 * all eight. The server could not work out which eight.
 *
 * The pictures were written to disk named after their Google Drive ids,
 * and Claude was asked to repeat the id back with each caption. A Drive
 * id is forty-odd random letters and digits of both cases. Asking any
 * model to transcribe eight of those exactly, every eighteen seconds,
 * forever, is a bet that loses.
 *
 * So the files are numbered 1 to 8 now, and the program on the computer
 * puts the real ids back before it sends anything. Claude only has to
 * echo "3". The server also stopped being fussy about case, for the ids
 * that do come back the long way round.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const agent = readFileSync(join(process.cwd(), "tools/item-smith-agent/agent.mjs"), "utf8");
const look = agent.slice(agent.indexOf("async function lookAt"), agent.indexOf("async function handle"));

describe("what the pictures are called on disk", () => {
  it("is a small number, not a forty character id", () => {
    expect(look).toMatch(/const shortName|byNumber/);
    // The id must not be what the file is named any more.
    expect(look).not.toMatch(/join\(shed, `\$\{id\}\./);
  });

  it("and the real id is put back before anything is sent", () => {
    expect(look).toMatch(/byNumber\.get\(/);
  });

  it("while still taking the real id if that is what comes back", () => {
    // Belt and braces: an answer that names the picture the long way
    // round is right, and throwing it away would be silly.
    expect(look).toMatch(/realIds\.has\(|byId\.has\(/);
  });
});

describe("the server matching them up", () => {
  const index = readFileSync(join(process.cwd(), "server/imageIndex.ts"), "utf8");

  it("does not fail over the case of a letter", () => {
    expect(index).toMatch(/toLowerCase\(\)/);
    expect(index).toMatch(/byId/);
  });
});

describe("the program fetching its own update", () => {
  it("asks the way the server listens", () => {
    // It sent x-arcana-agent and the server reads Authorization, so every
    // self-update got a 404 and said "carrying on with this one". That is
    // why updating by hand was still the only way.
    const update = agent.slice(agent.indexOf("async function updateSelf"), agent.indexOf("async function loop"));
    expect(update).toMatch(/authorization: `Bearer \$\{cfg\.secret\}`/);
  });

  it("and the server also takes the old way, so copies already out there can update", () => {
    const routes = readFileSync(join(process.cwd(), "server/routes.ts"), "utf8");
    const gate = routes.slice(routes.indexOf("const agentOnly"), routes.indexOf("const agentOnly") + 900);
    expect(gate).toMatch(/x-arcana-agent/);
  });
});

describe("the version", () => {
  it("went up, because 1.3 captions everything and saves none of it", () => {
    expect(/^const VERSION = "([^"]+)"/m.exec(agent)?.[1]).toBe("1.4");
  });

  it("but 1.3 is still sent picture work, since it can do it", () => {
    // Ruling it out would make every 1.3 out there update itself, and
    // 1.3 exits without starting its replacement. Its ids are matched
    // loosely instead, which costs nothing.
    const pc = readFileSync(join(process.cwd(), "server/itemSmithPc.ts"), "utf8");
    expect(/export const LOOKS_FROM = "([^"]+)"/.exec(pc)?.[1]).toBe("1.3");
  });
});
