import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { stackTotals } from "./links";

const arrow = [
  { ref: "weight", label: "Wt", value: 0.1, suffix: "lbs" },
  { ref: "value", label: "Value", value: 2 },
  { ref: "sell_value", label: "Sells", value: 2 },
  { ref: "durability", label: "Dur", value: 100 },
  { ref: "total_weight", label: "Total", value: 2.4 },
];

describe("stackTotals: what a whole stack comes to", () => {
  it("24 arrows: weight, value and what they sell for, all of them", () => {
    expect(stackTotals(24, arrow).map((t) => `${t.label} ${t.text}${t.suffix ? " " + t.suffix : ""}`)).toEqual(["Wt 2.4 lbs", "Value 48", "Sells 48"]);
  });

  it("not durability, which doesn't add up, nor a total that already is one", () => {
    const refs = stackTotals(24, arrow).map((t) => t.ref);
    expect(refs).not.toContain("durability");
    expect(refs).not.toContain("total_weight");
  });

  it("nothing for a single one: it is its own total", () => {
    expect(stackTotals(1, arrow)).toEqual([]);
    expect(stackTotals(0, arrow)).toEqual([]);
  });

  it("no floating point crumbs (0.1 x 3 isn't 0.30000000000000004)", () => {
    expect(stackTotals(3, [{ ref: "weight", label: "Wt", value: 0.1 }])[0].text).toBe("0.3");
  });

  it("skips a value that isn't a number", () => {
    expect(stackTotals(5, [{ ref: "value", label: "Value", value: "" }, { ref: "price", label: "Price", value: "4" }]).map((t) => t.text)).toEqual(["20"]);
  });

  it("the item cards show the total and the each amount in the same spot, not on a second line", () => {
    const src = readFileSync(resolve(__dirname, "links.tsx"), "utf8");
    expect(src).toMatch(/data-testid=\{`ag-links-stack-\$\{c\.ref\}`\}/);
    expect(src).toMatch(/\{cell\(id, c, true, true\)\} each<\/span>/);
    expect(src).not.toMatch(/totalsLine|ag-links-totals-|>each:</);
  });
});
