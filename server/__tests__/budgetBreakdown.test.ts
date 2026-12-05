/**
 * Where the month's money went.
 *
 * "The month's budget is spent" is not an answer when the conversations
 * were free. Two quite different things spend here, and only one of them
 * is a conversation: a turn against the API when the owner's computer is
 * off, and looking at the picture library, which needs a model that can
 * see a picture and so cannot run on that computer at all.
 *
 * Told as one number they were indistinguishable, which is how somebody
 * running everything on their own machine ends up staring at a spent
 * budget with no idea what spent it.
 */
import { describe, it, expect } from "vitest";
import { microUsdOf, ratesFor, knownModel, capMicroUsd, usd } from "../itemSmithBudget";

describe("what a caption costs", () => {
  const image = (tokens: number) => microUsdOf("claude-haiku-5-5", { input_tokens: tokens, output_tokens: 30 });

  it("is fractions of a penny on the small copy", () => {
    // A 512px copy is about 350 tokens of picture.
    expect(image(400) / 1_000_000).toBeLessThan(0.001);
  });

  it("is many times that on the whole file, which is why it is counted", () => {
    // A 3000px original is more like 12,000.
    expect(image(12_000)).toBeGreaterThan(image(400) * 10);
  });

  it("prices the caption model as the cheap one it is", () => {
    expect(knownModel("claude-haiku-5-5")).toBe(true);
    expect(ratesFor("claude-haiku-5-5").input).toBeLessThan(ratesFor("claude-opus-5-5").input);
  });

  it("prices a model nobody knows as the dearest, never the cheapest", () => {
    // A surprise should cost less than counted, not more.
    expect(ratesFor("claude-something-new").input).toBeGreaterThanOrEqual(ratesFor("claude-opus-5-5").input);
  });
});

describe("the cap", () => {
  it("is ninety dollars unless the owner says otherwise", () => {
    delete process.env.ITEM_SMITH_MONTHLY_USD;
    expect(capMicroUsd()).toBe(90_000_000);
  });

  it("moves when they set it", () => {
    process.env.ITEM_SMITH_MONTHLY_USD = "250";
    expect(capMicroUsd()).toBe(250_000_000);
    delete process.env.ITEM_SMITH_MONTHLY_USD;
  });

  it("ignores nonsense rather than running without one", () => {
    for (const bad of ["", "nope", "-5", "0"]) {
      process.env.ITEM_SMITH_MONTHLY_USD = bad;
      expect(capMicroUsd(), bad).toBe(90_000_000);
    }
    delete process.env.ITEM_SMITH_MONTHLY_USD;
  });

  it("reads as money", () => {
    expect(usd(90_000_000)).toBe("$90.00");
    expect(usd(4_321)).toBe("$0.00");
  });
});

describe("what the panel is told", () => {
  const read = (p: string) => require("fs").readFileSync(new URL(p, import.meta.url), "utf8");

  it("gets the spend split up by model", () => {
    expect(read("../routes.ts")).toMatch(/spendByModel\(b\.month\)/);
  });

  it("and says that nothing on the owner's own computer touches it", () => {
    // Including the pictures, now that those are looked at there too.
    const ui = read("../../client/src/agnostic/ItemSmith.tsx");
    expect(ui).toMatch(/Nothing on your own computer touches this/);
    expect(ui).toMatch(/looking at your pictures included/);
    expect(ui).toMatch(/ITEM_SMITH_MONTHLY_USD/);
  });
});
