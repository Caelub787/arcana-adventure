/**
 * No em dashes in anything a person reads.
 *
 * A dash dropped into the middle of a sentence is the thing that makes an
 * interface read as machine-written, and this app had a few hundred of them
 * across tooltips, placeholders and help text. They are gone; this keeps
 * them gone, because they come back one tooltip at a time.
 *
 * Comments are checked too. Not because anybody reads them, but because a
 * rule with an exception in it is a rule somebody has to think about, and
 * "no em dashes in here" is easier to keep than "no em dashes except where
 * it does not matter".
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync } from "fs";
import { join } from "path";

const DASH = /[—–]/;
const ROOT = new URL(".", import.meta.url).pathname;

/**
 * The one place a dash is still a dash: a character class that strips
 * trailing separators off a roll line. That is code, not writing.
 */
const ALLOWED = new Set(["lib/rollLine.ts"]);

function walk(dir: string, out: string[] = []): string[] {
  for (const name of readdirSync(dir)) {
    if (name === "node_modules") continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) walk(p, out);
    else if (/\.tsx?$/.test(p)) out.push(p);
  }
  return out;
}

describe("the writing in the interface", () => {
  const files = walk(ROOT);

  it("finds something to check", () => {
    expect(files.length).toBeGreaterThan(100);
  });

  it("has no em or en dashes at all", () => {
    const found: string[] = [];
    for (const file of files) {
      const rel = file.slice(ROOT.length);
      if (ALLOWED.has(rel) || rel.endsWith("noDashes.test.ts")) continue;
      readFileSync(file, "utf8").split("\n").forEach((line, i) => {
        if (DASH.test(line)) found.push(`${rel}:${i + 1}: ${line.trim().slice(0, 100)}`);
      });
    }
    expect(found, `\n${found.join("\n")}`).toEqual([]);
  });
});
