/**
 * One Summary per sheet.
 *
 * Every item, species, trait and kind of weapon in the game ended up
 * printing its own sentence twice, templates included, so every sheet made
 * from one since has said it twice too. The cause was a single node name: a
 * step that put a Summary on everything checked for an "agField" to decide
 * whether a page already had one, and the thing that makes a Summary makes
 * an "agFieldBlock". It found nothing anywhere and added a second to every
 * page it looked at.
 *
 * So the question "is this node the Summary?" is answered in one place,
 * next to the two things that make one, and this holds it to that.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { block, val, isSummaryBlock } from "../agnostic/kits/doc";

describe("spotting the Summary on a page", () => {
  it("recognises what block() actually makes", () => {
    // The whole bug, in one line: this was false.
    const node = block("summary", { display: "value", showLabel: false }) as any;
    expect(isSummaryBlock(node.type, node.attrs.ref)).toBe(true);
  });

  it("recognises one written inline as well", () => {
    const node = val("summary") as any;
    expect(isSummaryBlock(node.type, node.attrs.ref)).toBe(true);
  });

  it("is not fooled by another value in the same shape", () => {
    const node = block("weight") as any;
    expect(isSummaryBlock(node.type, node.attrs.ref)).toBe(false);
  });

  it("is not fooled by something else named summary", () => {
    expect(isSummaryBlock("paragraph", "summary")).toBe(false);
    expect(isSummaryBlock("agLinks", "summary")).toBe(false);
  });
});

describe("the step that adds one", () => {
  const upgrade = readFileSync(new URL("../agnostic/kits/upgrade.ts", import.meta.url), "utf8");

  it("asks the shared question rather than naming a node itself", () => {
    // Spelling the node name into the check is exactly how this went wrong.
    expect(upgrade).toContain("isSummaryBlock(e.nodeName, e.getAttribute(\"ref\"))");
    expect(upgrade).not.toMatch(/nodeName === "agField" && e\.getAttribute\("ref"\) === "summary"/);
  });

  it("and there is a step that clears up the ones already doubled", () => {
    // Fixing the check stops it happening again; it does not take the
    // second Summary off the sheets that already have one.
    expect(upgrade).toMatch(/async function upgrade70/);
    expect(upgrade).toMatch(/if \(level < 70\) await upgrade70\(store\)/);
    // The level only has to be past this step, not pinned to it: later
    // steps move it on, and pinning the number here would fail every one
    // of them for no reason.
    const level = Number(/export const CA_KIT_LEVEL = (\d+)/.exec(upgrade)?.[1]);
    expect(level).toBeGreaterThanOrEqual(70);
  });
});
