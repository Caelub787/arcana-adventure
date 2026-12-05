/**
 * Letting the program on the computer actually open the pictures.
 *
 * The job tells Claude, in as many words, "Read each file with your Read
 * tool". The program then ran Claude with `--tools ""`, which is no tools
 * at all, and `--max-turns 1`, which is not enough turns to use one even
 * if it had it.
 *
 * So the picture job could never work. Not slowly, not sometimes: never.
 * Claude was handed a folder of images, denied the means to open any of
 * them, and asked to describe them in one turn. What came back was
 * guessed from filenames or unreadable, which is exactly what the log
 * showed and exactly why the library stayed at zero.
 *
 * Those flags are right for a conversation, which is text in and text
 * out and should touch nothing on the machine. They are fatal for this.
 * So the picture job gets its own, and they are the narrowest set that
 * can do the work: read files, in this one folder, nothing else.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

const agent = readFileSync(join(process.cwd(), "tools/item-smith-agent/agent.mjs"), "utf8");
const looking = agent.slice(agent.indexOf("const TO_SEE"), agent.indexOf("const TO_SEE") + 700);

describe("the flags a picture job runs with", () => {
  it("let it read files", () => {
    expect(looking).toMatch(/--allowedTools/);
    expect(looking).toMatch(/Read/);
  });

  it("do not hand it the empty tool list that conversations use", () => {
    expect(looking).not.toMatch(/"--tools", ""/);
  });

  it("give it turns enough to open a picture and then answer", () => {
    const turns = /--max-turns", "(\d+)"/.exec(looking);
    expect(turns).toBeTruthy();
    expect(Number(turns![1])).toBeGreaterThan(8);
  });

  it("still keep it off anything that is not reading a file", () => {
    // Reading a folder of pictures is all it is for. No writing, no
    // running commands, no reaching anything else on the machine.
    expect(looking).toMatch(/--disallowedTools/);
    expect(looking).toMatch(/--strict-mcp-config/);
    expect(looking).not.toMatch(/\bBash\b|\bWrite\b|\bEdit\b/);
  });
});

describe("a picture job that hits an unknown flag", () => {
  it("tries again without the optional ones, the way a conversation does", () => {
    // Conversations recovered from this and pictures did not, so on a
    // Claude Code that did not know a flag, questions worked and the
    // library silently never scanned.
    const look = agent.slice(agent.indexOf("async function lookAt"), agent.indexOf("async function handle"));
    expect(look).toMatch(/unknownFlag\(/);
    expect(look).toMatch(/minimal: true/);
  });
});

describe("the conversation path", () => {
  it("still gets no tools, because it is text in and text out", () => {
    expect(agent).toMatch(/const NICE_TO_HAVE = \["--tools", ""/);
  });
});

describe("the version", () => {
  it("went up, so every computer picks this up on its own", () => {
    // Not pinned to a number: it moves. server/__tests__/captionIdsMatch
    // pins the current one, and this only asks that it is new enough.
    const v = /^const VERSION = "([^"]+)"/m.exec(agent)?.[1];
    expect(v).toBeTruthy();
    expect(Number(v!.split(".")[1])).toBeGreaterThanOrEqual(3);
  });
});

describe("the copies that cannot do this", () => {
  const pcSrc = readFileSync(join(process.cwd(), "server/itemSmithPc.ts"), "utf8");

  it("are not sent picture work they will fail every time", () => {
    // 1.2 takes a picture job and cannot open a single file, so it fails
    // all eight, hands back nothing, and the pass concludes the pictures
    // are unreadable. Better to call it too old and let it update.
    const from = /export const LOOKS_FROM = "([^"]+)"/.exec(pcSrc)?.[1];
    expect(Number(from!.split(".")[1])).toBeGreaterThanOrEqual(3);
  });

  it("are told to update, and then do, because the check runs before the job", () => {
    const agentSrc = readFileSync(join(process.cwd(), "tools/item-smith-agent/agent.mjs"), "utf8");
    const check = agentSrc.indexOf("newerThan(agentVersion, VERSION)");
    expect(check).toBeLessThan(agentSrc.indexOf("if (job) await handle(cfg, job)"));
  });
});

describe("coming back after updating itself", () => {
  const agentSrc = readFileSync(join(process.cwd(), "tools/item-smith-agent/agent.mjs"), "utf8");
  const update = agentSrc.slice(agentSrc.indexOf("async function updateSelf"), agentSrc.indexOf("async function loop"));

  it("starts the new one itself when nothing else will", () => {
    // Started from the menu there is no supervisor, so "Updated.
    // Restarting." was a lie and the program just stopped for good.
    expect(update).toMatch(/autostartInstalled\(\)/);
    expect(update).toMatch(/spawn\(/);
  });

  it("leaves it to the supervisor when there is one", () => {
    // The login runner already restarts it every fifteen seconds. Two
    // would be one too many.
    expect(update).toMatch(/if \(autostartInstalled\(\)\)/);
  });
});
