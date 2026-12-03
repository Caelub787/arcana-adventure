/**
 * My Library must not appear in an Agnostic system. Anywhere.
 *
 * This has been reported three times, and each time a different surface was
 * the one still showing it: the home card, the /library route, the mode
 * tabs, and finally the cube on the campaign toolbar. The page itself was
 * taken out long before the button that led to it was, which is the whole
 * reason it kept coming back. So: pin every remaining entry point.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";

const campaign = readFileSync(new URL("./Campaign.tsx", import.meta.url), "utf8");
const tutorial = readFileSync(
  new URL("../components/tutorial/tutorialSteps.ts", import.meta.url), "utf8");

describe("the My Library button on the campaign toolbar", () => {
  it("is still only rendered in one place", () => {
    expect((campaign.match(/button-panel-my-library/g) ?? []).length).toBe(1);
  });

  it("is hidden in Agnostic systems", () => {
    // The guard sits on the block that wraps the button, a little above it.
    const at = campaign.indexOf('data-testid="button-panel-my-library"');
    expect(at).toBeGreaterThan(0);
    const guard = campaign.slice(Math.max(0, at - 1200), at);
    expect(guard).toContain("!spectatorMode && !isAgnostic");
  });
});

describe("the My Library part of the tutorial", () => {
  it("is skipped rather than pointing at a button that isn't there", () => {
    expect(tutorial).toMatch(/if \(ctx\.isAgnostic\) return null;/);
    expect(tutorial).toMatch(/buildMyLibrarySection\(ctx\)/);
  });

  it("drops out of the replay list too", () => {
    expect(tutorial).toMatch(/id: "my-library", label: "My Library", notAgnostic: true/);
  });
});
