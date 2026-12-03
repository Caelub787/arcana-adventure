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

/**
 * The Soundscape took the slot My Library gave up.
 *
 * It has now lived in three places in two days: a tab of its own at the top
 * of the table (which the calendar wanted), then Scene Settings (which only
 * the GM can open, and nobody looks in a scene panel for music), and now the
 * toolbar with the other panels. The thing worth pinning is that it is in
 * ONE of them, because the tempting fix each time was to add a door rather
 * than move one.
 */
describe("the Soundscape button", () => {
  it("is on the toolbar with the other panels", () => {
    expect(campaign).toContain('data-testid="button-panel-soundscape"');
  });

  it("has exactly one door", () => {
    expect((campaign.match(/setActiveSidePanel\('soundscape'\)/g) ?? []).length).toBe(2);
    expect(campaign).not.toContain('data-testid="button-open-soundscape"');
    expect(campaign).not.toContain('data-testid="button-scene-soundscape"');
  });

  it("opens in the side panel, not in a window over the table", () => {
    // A button on the side toolbar that opens a floating panel is the odd
    // one out next to Notes and Scenes, and leaves two things to close.
    expect(campaign).toContain("activeSidePanel === 'soundscape' && 'Soundscape'");
    expect(campaign).toContain("<SoundscapeControls");
    const soundscape = readFileSync(
      new URL("../components/game/SoundscapePanel.tsx", import.meta.url), "utf8");
    expect(soundscape).not.toContain("<FloatingPanel");
  });

  it("is there for players too, not just the GM", () => {
    // The GM wants the mixer; everyone else wants their own volume, and
    // Scene Settings is GM-only, which is what made that a bad home for it.
    const at = campaign.indexOf('data-testid="button-panel-soundscape"');
    expect(at).toBeGreaterThan(0);
    const guard = campaign.slice(Math.max(0, at - 1200), at);
    expect(guard).toContain("{!spectatorMode && (");
    expect(guard).not.toContain("role === 'gm'");
  });

  it("is no longer a tab floating over the table", () => {
    const soundscape = readFileSync(
      new URL("../components/game/SoundscapePanel.tsx", import.meta.url), "utf8");
    expect(soundscape).not.toContain('data-testid="button-soundscape-tab"');
    // The one thing that still interrupts: a browser plays nothing until
    // somebody touches the page, and silence needs explaining.
    expect(soundscape).toContain('data-testid="button-soundscape-unlock"');
  });
});
