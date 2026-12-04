// @vitest-environment jsdom
/**
 * The item smith's review list.
 *
 * A long answer comes back and about two thirds of it is right. The old
 * list had one button on it, Approve all, so the GM's only moves were "take
 * the lot" or "click twenty-five times". The point of this is picking some,
 * dealing with those, and dealing with the rest in one more press.
 *
 * Discarding is not undoable, so the all-of-them button asks first. That is
 * tested here because it is the one place a misclick costs real work.
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { WaitingList } from "./ItemSmith";
import type { AgNote } from "@shared/agnostic/types";

afterEach(cleanup);

const sheet = (id: string, name = id, type = "item") => ({ id, name, type } as AgNote);
const three = [sheet("a", "Spear"), sheet("b", "Dagger"), sheet("c", "Rope")];

function show(pending = three) {
  const onApprove = vi.fn();
  const onDiscard = vi.fn();
  const onOpen = vi.fn();
  const r = render(<WaitingList pending={pending} onOpen={onOpen} onApprove={onApprove} onDiscard={onDiscard} />);
  return { onApprove, onDiscard, onOpen, rerender: (next: AgNote[]) =>
    r.rerender(<WaitingList pending={next} onOpen={onOpen} onApprove={onApprove} onDiscard={onDiscard} />) };
}

const pick = (id: string) => fireEvent.click(screen.getByTestId(`ag-smith-pick-${id}`));

describe("nothing picked", () => {
  it("shows them all with a count", () => {
    show();
    expect(screen.getByTestId("ag-smith-pending-fold").textContent).toContain("Waiting for you (3)");
    expect(screen.getByText("Spear")).toBeTruthy();
  });

  it("approves the lot in one press", () => {
    const { onApprove } = show();
    fireEvent.click(screen.getByTestId("ag-smith-approve-all"));
    expect(onApprove).toHaveBeenCalledWith(["a", "b", "c"]);
  });

  it("shows nothing at all when nothing is waiting", () => {
    show([]);
    expect(screen.queryByTestId("ag-smith-pending")).toBeNull();
  });
});

describe("throwing everything away", () => {
  it("asks before it does it", () => {
    const { onDiscard } = show();
    fireEvent.click(screen.getByTestId("ag-smith-discard-all"));
    expect(onDiscard).not.toHaveBeenCalled();
    expect(screen.getByTestId("ag-smith-discard-all").textContent).toContain("Sure?");
  });

  it("does it on the second press", () => {
    const { onDiscard } = show();
    fireEvent.click(screen.getByTestId("ag-smith-discard-all"));
    fireEvent.click(screen.getByTestId("ag-smith-discard-all"));
    expect(onDiscard).toHaveBeenCalledWith(["a", "b", "c"]);
  });
});

describe("picking some", () => {
  it("offers to approve or discard just those", () => {
    const { onApprove } = show();
    pick("a");
    pick("c");
    expect(screen.getByTestId("ag-smith-approve-picked").textContent).toContain("Approve 2");
    fireEvent.click(screen.getByTestId("ag-smith-approve-picked"));
    expect(onApprove).toHaveBeenCalledWith(["a", "c"]);
  });

  it("discards just those", () => {
    const { onDiscard } = show();
    pick("b");
    fireEvent.click(screen.getByTestId("ag-smith-discard-picked"));
    expect(onDiscard).toHaveBeenCalledWith(["b"]);
  });

  it("then deals with the rest in one more press", () => {
    // The move after "these three are wrong": approve everything else.
    const { onApprove } = show();
    pick("b");
    fireEvent.click(screen.getByTestId("ag-smith-approve-rest"));
    expect(onApprove).toHaveBeenCalledWith(["a", "c"]);
  });

  it("hides the all-of-them buttons while some are picked", () => {
    show();
    pick("a");
    expect(screen.queryByTestId("ag-smith-approve-all")).toBeNull();
    expect(screen.queryByTestId("ag-smith-discard-all")).toBeNull();
  });

  it("unticks one that is ticked again", () => {
    show();
    pick("a");
    pick("a");
    expect(screen.queryByTestId("ag-smith-approve-picked")).toBeNull();
  });

  it("clears the lot", () => {
    show();
    pick("a");
    fireEvent.click(screen.getByTestId("ag-smith-pick-none"));
    expect(screen.queryByTestId("ag-smith-approve-picked")).toBeNull();
  });

  it("forgets one that has gone from somewhere else", () => {
    // Approved in the Sheets panel while this was open. A count that counts
    // sheets that no longer exist is worse than no count.
    const { rerender } = show();
    pick("a");
    pick("b");
    rerender([sheet("b", "Dagger"), sheet("c", "Rope")]);
    expect(screen.getByTestId("ag-smith-approve-picked").textContent).toContain("Approve 1");
  });
});

describe("folding it away", () => {
  it("hides the sheets and keeps the count", () => {
    show();
    fireEvent.click(screen.getByTestId("ag-smith-pending-fold"));
    expect(screen.queryByText("Spear")).toBeNull();
    expect(screen.getByTestId("ag-smith-pending-fold").textContent).toContain("(3)");
  });

  it("takes the resize grip away with them", () => {
    show();
    expect(screen.getByTestId("ag-smith-pending-grip")).toBeTruthy();
    fireEvent.click(screen.getByTestId("ag-smith-pending-fold"));
    expect(screen.queryByTestId("ag-smith-pending-grip")).toBeNull();
  });

  it("and opens again", () => {
    show();
    fireEvent.click(screen.getByTestId("ag-smith-pending-fold"));
    fireEvent.click(screen.getByTestId("ag-smith-pending-fold"));
    expect(screen.getByText("Spear")).toBeTruthy();
  });
});

describe("the ones still being finished", () => {
  it("are counted but not listed", () => {
    // A thing still being built is not a thing to approve, so it is not in
    // the list. It is never invisible either: the pass that finishes them
    // lives in the server's memory, and a deploy halfway through it would
    // otherwise leave them nowhere at all.
    render(<WaitingList pending={three} finishing={4} onOpen={() => {}} onApprove={() => {}} onDiscard={() => {}} />);
    expect(screen.getByTestId("ag-smith-pending-fold").textContent).toContain("Waiting for you (3)");
    expect(screen.getByTestId("ag-smith-finishing").textContent).toContain("4 more finishing");
  });

  it("say nothing when there are none", () => {
    show();
    expect(screen.queryByTestId("ag-smith-finishing")).toBeNull();
  });

  it("show the panel even when nothing is ready yet", () => {
    render(<WaitingList pending={[]} finishing={2} onOpen={() => {}} onApprove={() => {}} onDiscard={() => {}} />);
    expect(screen.getByTestId("ag-smith-finishing")).toBeTruthy();
  });

  it("can be let out by hand if the server lost track of them", () => {
    const onShow = vi.fn();
    render(<WaitingList pending={three} finishing={2} onOpen={() => {}} onApprove={() => {}} onDiscard={() => {}} onShowFinishing={onShow} />);
    fireEvent.click(screen.getByTestId("ag-smith-show-finishing"));
    expect(onShow).toHaveBeenCalled();
  });

  it("hide with everything else when it is folded away", () => {
    render(<WaitingList pending={three} finishing={2} onOpen={() => {}} onApprove={() => {}} onDiscard={() => {}} />);
    fireEvent.click(screen.getByTestId("ag-smith-pending-fold"));
    expect(screen.queryByTestId("ag-smith-finishing")).toBeNull();
  });
});
