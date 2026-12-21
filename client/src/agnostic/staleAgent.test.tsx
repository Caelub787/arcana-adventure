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

/**
 * The line while eight thousand pictures are being looked at.
 *
 * This is hours of work, which is fine, but only if the line says where
 * it is and when it will be done. A number that has not moved in ten
 * minutes is indistinguishable from a crash, and that has now been the
 * complaint three separate times.
 */
describe("while it is working through them", () => {
  const working = {
    ready: true, working: true, indexed: 1248, total: 8476, lastError: null, why: null,
    counting: false, found: 0, paused: false, perMinute: 48, etaMs: 2.6 * 3600_000,
  } as any;

  const line = (p: any) => {
    render(<PictureLine pics={p} onIndex={() => {}} onFill={() => {}} filling={false} onPause={() => {}} />);
    return screen.getByTestId("ag-smith-pictures").textContent ?? "";
  };

  it("says exactly how many are left and how many are done", () => {
    // Counted down. "1,248 of 8,476" reads as a library about to be
    // scanned from scratch, which is the one thing it must never say.
    const t = line(working);
    expect(t).toContain("7,228");
    expect(t).toContain("1,248");
  });

  it("says how much longer", () => {
    expect(line(working)).toContain("about 3 hours");
  });

  it("does not invent a time it has not measured yet", () => {
    expect(line({ ...working, etaMs: null })).not.toContain("about");
  });

  it("can be stopped", () => {
    render(<PictureLine pics={working} onIndex={() => {}} onFill={() => {}} filling={false} onPause={() => {}} />);
    expect(screen.getByTestId("ag-smith-pause")).toBeTruthy();
  });

  it("says what it found while it is still counting", () => {
    expect(line({ ...working, counting: true, found: 3200, total: null })).toContain("3,200");
  });

  it("and how many folders it has opened, so nothing found still looks alive", () => {
    // A big library is mostly folders. "0 found" on its own is what a
    // dead walk looks like too, and that is how twenty minutes got wasted.
    const t = line({ ...working, counting: true, found: 0, folders: 142, total: null });
    expect(t).toContain("142 folders");
  });
});

describe("when it has been stopped", () => {
  const paused = {
    ready: true, working: false, indexed: 1248, total: 8476, lastError: null, why: null,
    counting: false, found: 0, paused: true, perMinute: null, etaMs: null,
  } as any;

  const shown = (on: () => void = () => {}) => {
    render(<PictureLine pics={paused} onIndex={() => {}} onFill={() => {}} filling={false} onPause={on} />);
    return screen.getByTestId("ag-smith-pictures").textContent ?? "";
  };

  it("says it is stopped and where it got to", () => {
    const t = shown();
    expect(t.toLowerCase()).toContain("paused");
    expect(t).toContain("1,248 of 8,476");
  });

  it("promises that starting again does not start over", () => {
    expect(shown().toLowerCase()).toContain("carries on");
  });

  it("offers play, not pause", () => {
    shown();
    expect(screen.getByTestId("ag-smith-resume")).toBeTruthy();
    expect(screen.queryByTestId("ag-smith-pause")).toBeNull();
  });

  it("does not offer to fill in missing pictures while it is half done", () => {
    // That button hands out the best of what has been looked at so far,
    // which on a quarter-scanned library is confidently wrong.
    shown();
    expect(screen.queryByTestId("ag-smith-fill-pictures")).toBeNull();
  });
});

/**
 * The line must never be a dead end.
 *
 * Nothing running, nothing counted, no error: the line said "Counting
 * what's in your picture library" and offered no button, because every
 * button was gated on knowing how many were left. So it read as a thing
 * that was working when it was a thing that had quietly given up, and
 * there was nothing to press either way. That is twice now.
 */
describe("when nothing is running and nothing is known", () => {
  const idle = {
    ready: true, working: false, indexed: 0, total: null, lastError: null, why: null,
    counting: false, found: 0, folders: 0, paused: false, perMinute: null, etaMs: null,
  } as any;

  const show = (p: any = idle) =>
    render(<PictureLine pics={p} onIndex={() => {}} onFill={() => {}} filling={false} onPause={() => {}} />);

  it("does not claim to be counting when it is not", () => {
    show();
    expect(screen.getByTestId("ag-smith-picture-says").textContent).not.toContain("Counting");
  });

  it("offers something to press", () => {
    show();
    expect(screen.getByTestId("ag-smith-index-pictures")).toBeTruthy();
  });

  it("offers it when half the library is still to do, too", () => {
    show({ ...idle, total: 8476, indexed: 1248 });
    expect(screen.getByTestId("ag-smith-index-pictures")).toBeTruthy();
  });

  it("but not while it is already working", () => {
    show({ ...idle, working: true, total: 8476, indexed: 1248 });
    expect(screen.queryByTestId("ag-smith-index-pictures")).toBeNull();
  });

  it("and not when it is paused, where the play button is the thing to press", () => {
    show({ ...idle, paused: true, total: 8476, indexed: 1248 });
    expect(screen.queryByTestId("ag-smith-index-pictures")).toBeNull();
    expect(screen.getByTestId("ag-smith-resume")).toBeTruthy();
  });

  it("and not when there is genuinely nothing left to do", () => {
    show({ ...idle, total: 8476, indexed: 8476 });
    expect(screen.queryByTestId("ag-smith-index-pictures")).toBeNull();
  });

  it("can be paused even before the count is known", () => {
    // Otherwise the one state with no information is also the one state
    // with no controls.
    show();
    expect(screen.getByTestId("ag-smith-pause")).toBeTruthy();
  });
});

/**
 * The sentence that lied for an hour.
 *
 * "8,476 of 8,476 pictures still to look at. It carries on by itself."
 * with nothing running and nothing about to. The computer was asleep
 * when the server made its one attempt, so there was nothing to do the
 * looking, and that reason went to a log nobody can read.
 */
describe("when it is not running and will not start", () => {
  const stalled = {
    ready: true, working: false, indexed: 0, total: 8476, lastError: null, why: null,
    counting: false, found: 0, folders: 0, paused: false, perMinute: null, etaMs: null,
    whyNotStarting: "Your computer isn't connected, so there's nothing to look at your pictures with.",
  } as any;

  const words = (p: any = stalled) => {
    render(<PictureLine pics={p} onIndex={() => {}} onFill={() => {}} filling={false} onPause={() => {}} />);
    return screen.getByTestId("ag-smith-picture-says").textContent ?? "";
  };

  it("says why, instead of promising it carries on", () => {
    const t = words();
    expect(t).toContain("isn't connected");
    expect(t).not.toContain("carries on by itself");
  });

  it("still says how many are waiting", () => {
    expect(words()).toContain("8,476");
  });

  it("and says Refresh is what starts it, since nothing else does", () => {
    const t = words();
    expect(t).toContain("Press Refresh in the image library");
    expect(t.toLowerCase()).not.toContain("keeps checking");
  });

  it("goes back to the plain sentence once there is no reason", () => {
    const t = words({ ...stalled, whyNotStarting: null });
    expect(t).toContain("Press Refresh in the image library to look at them");
    expect(t).not.toContain("carries on by itself");
  });

  it("does not nag while a pass is actually running", () => {
    const t = words({ ...stalled, working: true, whyNotStarting: "something stale" });
    expect(t).toContain("still to look at");
    expect(t).not.toContain("nothing is looking right now");
  });
});

describe("a line that is telling you something is wrong", () => {
  const long = "your computer couldn't look at them: its answer wasn't the JSON that was asked for. It said: \"I don't have access to a Read tool in this conversation\" (version 1.2)";

  const says = (p: any) => {
    render(<PictureLine pics={p} onIndex={() => {}} onFill={() => {}} filling={false} onPause={() => {}} />);
    return screen.getByTestId("ag-smith-picture-says");
  };

  const base = {
    ready: true, working: false, indexed: 0, total: 8476, why: null,
    counting: false, found: 0, folders: 0, paused: false, whyNotStarting: null,
    perMinute: null, etaMs: null,
  } as any;

  it("can be read to the end when it has stopped", () => {
    expect(says({ ...base, lastError: long }).className).not.toContain("truncate");
  });

  it("can be read to the end while it is still going but getting nowhere", () => {
    expect(says({ ...base, working: true, lastError: null, why: long }).className).not.toContain("truncate");
  });

  it("and the reason is actually in it, not cut off", () => {
    expect(says({ ...base, lastError: long }).textContent).toContain("version 1.2");
  });

  it("but an ordinary count still stays on one line", () => {
    expect(says({ ...base, indexed: 1248, lastError: null }).className).toContain("truncate");
  });
});

/**
 * Saying what the number means.
 *
 * "Looking at your pictures: 1,704 of 8,476" after a refresh reads as
 * "about to look at 8,476 pictures", which is the one thing the GM was
 * promised would never happen again. It was in fact 1,704 already done
 * and 6,772 to go, carrying on exactly where it left off, but nothing
 * on the line said so.
 */
describe("a scan that is carrying on", () => {
  const going = {
    ready: true, working: true, indexed: 1704, total: 8476, lastError: null, why: null,
    counting: false, found: 0, folders: 0, paused: false, whyNotStarting: null,
    perMinute: 12, etaMs: 10 * 3600_000,
  } as any;

  const words = (p: any = going) => {
    render(<PictureLine pics={p} onIndex={() => {}} onFill={() => {}} filling={false} onPause={() => {}} />);
    return screen.getByTestId("ag-smith-picture-says").textContent ?? "";
  };

  it("leads with how many are left, not with the whole library", () => {
    expect(words()).toContain("6,772");
  });

  it("says how many captions are saved", () => {
    expect(words()).toMatch(/1,704 captions saved/i);
  });

  it("promises it is not starting over", () => {
    expect(words().toLowerCase()).toContain("never looked at twice");
  });

  it("still says how long is left", () => {
    expect(words()).toContain("about 10 hours");
  });
});

/**
 * A number the GM can check without taking my word for it.
 *
 * "Your captions are still there, nothing was lost" is a claim, and
 * after a scan restarted itself it is a claim worth nothing. This is the
 * count straight off the database table, so it reads the same after a
 * deploy as before one, and anybody can watch it.
 */
describe("captions saved", () => {
  const base = {
    ready: true, working: true, indexed: 1704, total: 8476, lastError: null, why: null,
    counting: false, found: 0, folders: 0, paused: false, whyNotStarting: null,
    perMinute: 12, etaMs: null,
  } as any;

  const words = (p: any) => {
    render(<PictureLine pics={p} onIndex={() => {}} onFill={() => {}} filling={false} onPause={() => {}} />);
    return screen.getByTestId("ag-smith-picture-says").textContent ?? "";
  };

  it("is shown while it works", () => {
    expect(words({ ...base, saved: 1704 })).toContain("1,704 captions saved");
  });

  it("is shown while it is stopped too, which is when it matters", () => {
    expect(words({ ...base, working: false, saved: 1704 })).toContain("1,704 captions saved");
  });

  it("falls back to the running count when the database did not answer", () => {
    expect(words({ ...base, saved: null })).toContain("1,704");
  });
});
