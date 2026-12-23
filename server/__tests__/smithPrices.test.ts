import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// A firecracker came out at $1, an arrow at $2 each, and every small thing
// at 0.1 lb: the smith was never told it could use cents, and was told 0.1
// was as light as anything got.
const known = readFileSync(join(process.cwd(), "server/itemSmithKnowledge.ts"), "utf8");

describe("the smith prices and weighs small things honestly", () => {
  it("may use cents, and doesn't round a cheap thing up to a dollar", () => {
    expect(known).toMatch(/Cents are fine and often right/);
    expect(known).toMatch(/never rounded up to 1 or 2/);
  });

  it("prices one of a thing, bundles by the piece (a dozen arrows for about $8)", () => {
    expect(known).toMatch(/The value is for one of them/);
    expect(known).toMatch(/a dozen arrows for about \$8 is about 0\.65 an arrow/);
    expect(known).toMatch(/a firecracker, a match\s+a few cents to a quarter/);
  });

  it("weighs below a tenth of a pound when the thing is lighter than that", () => {
    expect(known).toMatch(/0\.1 is\s+not a floor/);
    expect(known).toMatch(/an arrow, a bolt\s+0\.05/);
    expect(known).not.toMatch(/a vial, a coin, a ring\s+0\.1/);
    expect(known).not.toMatch(/the box takes\s+0\.1 and up/);
  });
});
