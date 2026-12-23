import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";

// Value is whole US dollars, rounded (the GM's call). An arrow came out at
// $2 each when a dozen go for about $8, and every small thing at 0.1 lb:
// the smith was told 0.1 was as light as anything got.
const known = readFileSync(join(process.cwd(), "server/itemSmithKnowledge.ts"), "utf8");

describe("the smith prices in whole dollars and weighs small things honestly", () => {
  it("prices in whole US dollars, rounded, with nothing cheaper than 1", () => {
    expect(known).toMatch(/1 value is \$1 USD/);
    expect(known).toMatch(/Values are whole dollars:\*\* round\s+to the nearest dollar, no cents/);
    expect(known).toMatch(/less than a dollar is 1\./);
    expect(known).not.toMatch(/Cents are fine/);
    expect(known).not.toMatch(/0\.65|0\.25/);
  });

  it("prices one of a thing, bundles by the piece (a dozen arrows for about $8 is 1 each, not 2)", () => {
    expect(known).toMatch(/The value is for one of them/);
    expect(known).toMatch(/a dozen arrows for about \$8 is under a dollar an arrow, so 1, not\s+2/);
    expect(known).toMatch(/an arrow, a bolt\s+1 each/);
  });

  it("weighs below a tenth of a pound when the thing is lighter than that", () => {
    expect(known).toMatch(/0\.1 is\s+not a floor/);
    expect(known).toMatch(/an arrow, a bolt\s+0\.05/);
    expect(known).not.toMatch(/a vial, a coin, a ring\s+0\.1/);
    expect(known).not.toMatch(/the box takes\s+0\.1 and up/);
  });
});
