// @vitest-environment jsdom
/**
 * A shortcut for the Item Smith, for the one account that has it.
 *
 * Two things had to be true at once. The shortcut has to work from
 * anywhere on the page, not only while the notes browser happens to be
 * open, because a shortcut you have to navigate to first is not one. And
 * it must not appear in everybody's Settings: nobody else can open the
 * smith, so a row offering them a key for it is a row about a thing that
 * will never happen.
 */
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, act } from "@testing-library/react";
import { KEYBIND_ACTIONS } from "@/lib/keybinds";
import { smithIsOpen, openSmith, closeSmith, toggleSmith, useSmithOpen } from "./smithOpen";
import { ItemSmithHost } from "./ItemSmith";

afterEach(cleanup);

describe("the action itself", () => {
  const action = KEYBIND_ACTIONS.find((a) => a.id === "panel.itemSmith");

  it("exists, and sits with the other panels", () => {
    expect(action).toBeTruthy();
    expect(action!.group).toBe("Panels");
  });

  it("is only shown to the account that can use it", () => {
    expect(action!.smithOnly).toBe(true);
  });

  it("comes with no key out of the box", () => {
    // Everything in Panels is unbound by default and picked by hand, and
    // taking a key off somebody is worse than not offering one.
    expect(action!.defaults).toEqual([]);
  });

  it("is not marked GM only, which is a different question", () => {
    // The smith is one account, named by the server. A GM of another
    // campaign is not that account.
    expect(action!.gmOnly).toBeFalsy();
  });
});

describe("the Settings list", () => {
  const panel = require("fs").readFileSync(
    require("path").join(process.cwd(), "client/src/components/KeybindsPanel.tsx"), "utf8",
  );

  it("leaves it out unless this account has the smith", () => {
    expect(panel).toMatch(/a\.smithOnly/);
    expect(panel).toMatch(/canSmith/);
  });
});

describe("where the smith is open or shut", () => {
  it("is one answer for the whole page, not one per panel", () => {
    // The button lives in the notes browser and the shortcut has to work
    // with that browser shut, so neither of them can own the state.
    act(() => { closeSmith(); });
    expect(smithIsOpen()).toBe(false);
    act(() => { openSmith(); });
    expect(smithIsOpen()).toBe(true);
    act(() => { toggleSmith(); });
    expect(smithIsOpen()).toBe(false);
  });

  it("tells whoever is listening", () => {
    const Watcher = () => <span data-testid="w">{useSmithOpen() ? "open" : "shut"}</span>;
    act(() => { closeSmith(); });
    render(<Watcher />);
    expect(screen.getByTestId("w").textContent).toBe("shut");
    act(() => { openSmith(); });
    expect(screen.getByTestId("w").textContent).toBe("open");
    act(() => { closeSmith(); });
  });
});

describe("the thing that renders it", () => {
  const root = require("fs").readFileSync(
    require("path").join(process.cwd(), "client/src/agnostic/AgRoot.tsx"), "utf8",
  );
  const smith = require("fs").readFileSync(
    require("path").join(process.cwd(), "client/src/agnostic/ItemSmith.tsx"), "utf8",
  );

  it("is mounted for the whole campaign, beside the other hosts", () => {
    expect(root).toMatch(/<ItemSmithHost campaignId=/);
  });

  it("listens for the shortcut itself", () => {
    expect(smith).toMatch(/useKeybind\("panel\.itemSmith"/);
  });

  it("and only while this account actually has the smith", () => {
    const host = smith.slice(smith.indexOf("export function ItemSmithHost"));
    expect(host).toMatch(/available/);
  });
});

/**
 * The host must survive a page that is not ready yet.
 *
 * A campaign mounts Agnostic non-blocking, which means the provider
 * serves no context at all until the store has loaded. useAg throws
 * there by design. Every other host beside this one uses useAgMaybe;
 * this one did not, and took the whole campaign page down with
 * "useAg outside AgScopeProvider" on every load.
 */
describe("before the campaign has finished loading", () => {
  const smith = require("fs").readFileSync(
    require("path").join(process.cwd(), "client/src/agnostic/ItemSmith.tsx"), "utf8",
  );
  const host = smith.slice(smith.indexOf("export function ItemSmithHost"));

  it("asks for the context in the way that is allowed to come back empty", () => {
    expect(host).toMatch(/useAgMaybe\(\)/);
    expect(host).not.toMatch(/=\s*useAg\(\)/);
  });

  it("renders nothing rather than throwing when it is not there yet", () => {
    expect(host).toMatch(/if \(!ag \|\|/);
  });

  it("renders nothing at all when there is no context", () => {
    act(() => { openSmith(); });
    // No provider anywhere above it: the exact shape that crashed.
    expect(() => render(<ItemSmithHost campaignId="c1" />)).not.toThrow();
    act(() => { closeSmith(); });
  });
});
