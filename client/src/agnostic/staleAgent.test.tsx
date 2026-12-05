// @vitest-environment jsdom
/**
 * The dead end you reach when the program on your computer is out of date.
 *
 * Everything lined up to leave somebody stuck: the warning says the copy
 * on the computer is too old, the warning is one line and truncates so
 * you cannot read the end of it, and the page with the download on it is
 * only reachable when the computer is NOT connected. So the one person
 * who needs the download is the one person who cannot get to it.
 *
 * Worse, the copy that is out of date is out of date because it is from
 * before self-updating existed, so waiting does nothing either.
 *
 * So: the warning wraps, it carries the download itself, and the setup
 * page stays reachable whether or not the computer has answered.
 */
import React from "react";
import { describe, it, expect, afterEach } from "vitest";
import { render, screen, cleanup, within } from "@testing-library/react";
import { PictureLine } from "./ItemSmith";

afterEach(cleanup);

const pics = { ready: true, working: false, indexed: 0, total: 8426, lastError: null, why: null } as any;

const stale = (running: string | null = "1.1") =>
  render(<PictureLine pics={pics} onIndex={() => {}} onFill={() => {}} filling={false} stale running={running} />);

describe("when the computer is running an old copy", () => {
  it("says which version, so 'I just updated it' can be checked", () => {
    stale("1.1");
    expect(screen.getByTestId("ag-smith-pictures").textContent).toContain("1.1");
  });

  it("can be read to the end", () => {
    // One line with truncate on it cuts the sentence off mid-word and there
    // is nothing to press to see the rest.
    stale();
    const words = screen.getByTestId("ag-smith-pictures").querySelector("[data-testid='ag-smith-picture-says']")!;
    expect(words.className).not.toContain("truncate");
  });

  it("hands over the download right there", () => {
    stale();
    const link = screen.getByTestId("ag-smith-get-agent") as HTMLAnchorElement;
    expect(link.getAttribute("href")).toContain("/api/ca/item-smith/agent/download");
    expect(link.getAttribute("href")).toContain("what=agent");
    expect(link.hasAttribute("download")).toBe(true);
  });

  it("and does not offer it when the copy is current", () => {
    render(<PictureLine pics={pics} onIndex={() => {}} onFill={() => {}} filling={false} />);
    expect(screen.queryByTestId("ag-smith-get-agent")).toBeNull();
  });

  it("keeps the line to one row when nothing is wrong", () => {
    // The wrapping is for the long warning. An ordinary count sitting on
    // two rows would push the conversation about for no reason.
    render(<PictureLine pics={pics} onIndex={() => {}} onFill={() => {}} filling={false} />);
    expect(screen.getByTestId("ag-smith-picture-says").className).toContain("truncate");
  });
});

describe("getting back to the setup page", () => {
  const src = require("fs").readFileSync(
    require("path").join(process.cwd(), "client/src/agnostic/ItemSmith.tsx"), "utf8",
  );

  it("is offered whether or not the computer has answered", () => {
    // It used to be `pcSetUp && !pc.awake`, i.e. only while it is asleep,
    // which is exactly when you do not need the download.
    const at = src.indexOf("ag-smith-setup-open");
    const near = src.slice(Math.max(0, at - 400), at);
    expect(near).not.toContain("!brain.pc.awake");
    expect(near).toContain("brain?.pcSetUp");
  });
});

describe("before anything has been counted", () => {
  it("does not claim the library is finished", () => {
    // total null read as zero, and zero of zero is "all looked at", so a
    // library of 8,476 pictures announced itself as 0 pictures, all done.
    const none = { ...pics, total: null, indexed: 0 } as any;
    render(<PictureLine pics={none} onIndex={() => {}} onFill={() => {}} filling={false} />);
    expect(screen.getByTestId("ag-smith-picture-says").textContent).not.toContain("all looked at");
  });

  it("says a real library is finished, though", () => {
    render(<PictureLine pics={{ ...pics, total: 8476, indexed: 8476 } as any} onIndex={() => {}} onFill={() => {}} filling={false} />);
    expect(screen.getByTestId("ag-smith-picture-says").textContent).toContain("all looked at");
  });
});
