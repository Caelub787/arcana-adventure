// @vitest-environment jsdom
/**
 * Letting go of a resize handle.
 *
 * It followed the pointer for ever: the release never reached the
 * listener, and the only way to stop it was to reload the page, which
 * makes a resizable panel worse than a fixed one.
 *
 * So the handle captures the pointer, listens on itself, and treats a
 * move with no button held as the release. That last one is the catch-all
 * and the reason this can't come back: whatever swallows a pointerup (a
 * capture somewhere else, a release over another window, a menu opening)
 * cannot also make the button look held.
 */
import React from "react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { render, screen, cleanup, fireEvent } from "@testing-library/react";
import { WaitingList } from "./ItemSmith";
import type { AgNote } from "@shared/agnostic/types";

afterEach(cleanup);

const three = ["a", "b", "c"].map((id) => ({ id, name: id, type: "item" } as AgNote));

function grip() {
  render(<WaitingList pending={three} onOpen={() => {}} onApprove={() => {}} onDiscard={() => {}} />);
  const el = screen.getByTestId("ag-smith-pending-grip");
  // jsdom has no pointer capture.
  (el as any).setPointerCapture = vi.fn();
  (el as any).releasePointerCapture = vi.fn();
  return el;
}

/** The scrolling part, whose height the drag changes. */
const panelHeight = () => {
  const box = screen.getByTestId("ag-smith-pending").querySelector("[style*='height']") as HTMLElement;
  return parseInt(box.style.height, 10);
};

const down = (el: Element, y: number) => fireEvent.pointerDown(el, { clientY: y, pointerId: 1, buttons: 1 });
const move = (el: Element, y: number, buttons = 1) => fireEvent.pointerMove(el, { clientY: y, pointerId: 1, buttons });
const up = (el: Element, y: number) => fireEvent.pointerUp(el, { clientY: y, pointerId: 1 });

describe("dragging the handle", () => {
  it("makes it taller as the pointer goes up", () => {
    const el = grip();
    const was = panelHeight();
    down(el, 400);
    move(el, 340);
    expect(panelHeight()).toBe(was + 60);
  });

  it("stops when the pointer is released", () => {
    const el = grip();
    down(el, 400);
    move(el, 340);
    const atRelease = panelHeight();
    up(el, 340);
    // Anything after this is somebody moving the mouse, not a drag.
    move(el, 100, 0);
    expect(panelHeight()).toBe(atRelease);
  });

  it("stops on a move with no button held, whatever ate the release", () => {
    // The actual bug: the pointerup never arrived. This is the catch-all.
    const el = grip();
    down(el, 400);
    move(el, 360);
    const atRelease = panelHeight();
    move(el, 200, 0);
    expect(panelHeight()).toBe(atRelease);
    move(el, 100, 1);
    expect(panelHeight()).toBe(atRelease);
  });

  it("stops when the pointer is cancelled", () => {
    const el = grip();
    down(el, 400);
    move(el, 360);
    const atRelease = panelHeight();
    fireEvent.pointerCancel(el, { pointerId: 1 });
    move(el, 100, 1);
    expect(panelHeight()).toBe(atRelease);
  });

  it("stops when the window loses focus mid-drag", () => {
    const el = grip();
    down(el, 400);
    move(el, 360);
    const atRelease = panelHeight();
    fireEvent.blur(window);
    move(el, 100, 1);
    expect(panelHeight()).toBe(atRelease);
  });

  it("stays between its limits", () => {
    const el = grip();
    down(el, 400);
    move(el, -5000);
    expect(panelHeight()).toBeLessThanOrEqual(460);
    move(el, 5000);
    expect(panelHeight()).toBeGreaterThanOrEqual(90);
  });
});
