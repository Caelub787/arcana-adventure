// @vitest-environment jsdom
/**
 * The slider that does not throw the page across the screen.
 *
 * Every one of these is something that actually went wrong: a press
 * three pixels above the line picking up the window behind it, a drag
 * that smeared a ghost of the panel about, and a range so long that
 * the exact number wanted sat between two pixels.
 */
import React, { useState } from "react";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { describe, it, expect, vi, afterEach } from "vitest";
import { Pull } from "./Pull";

/** A press at a fraction along the row, as the browser reports it. */
function pressAt(row: HTMLElement, fraction: number, opts: Record<string, unknown> = {}) {
  const r = row.getBoundingClientRect();
  const PAD = 8;
  const x = r.left + PAD + (r.width - PAD * 2) * fraction;
  fireEvent.pointerDown(row, { clientX: x, clientY: r.top + r.height / 2, buttons: 1, pointerId: 1, ...opts });
  return x;
}

/** jsdom gives every element a zero sized box, so say how big the row is. */
function sized(row: HTMLElement, width = 200, left = 0) {
  row.getBoundingClientRect = () => ({
    left, right: left + width, top: 0, bottom: 28, width, height: 28, x: left, y: 0, toJSON: () => ({}),
  }) as DOMRect;
}

function Harness({ min = 0, max = 100, step = 1, start = 0, onPick }: {
  min?: number; max?: number; step?: number; start?: number; onPick?: (n: number) => void;
}) {
  const [v, setV] = useState(start);
  return (
    <Pull
      min={min} max={max} step={step} value={v}
      onChange={(n) => { setV(n); onPick?.(n); }}
      testId="pull"
      label="A thing"
    />
  );
}

describe("Pull", () => {
  afterEach(cleanup);

  it("gives the whole row to the press, not a hairline through the middle", () => {
    render(<Harness />);
    const row = screen.getByTestId("pull-row");
    // Nearly thirty pixels tall, and the real control fills all of it.
    expect(row.className).toMatch(/h-7/);
    expect(screen.getByTestId("pull").className).toMatch(/h-full/);
    expect(screen.getByTestId("pull").className).toMatch(/w-full/);
  });

  it("takes the value from where along the row you pressed, not how high up", () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    const row = screen.getByTestId("pull-row");
    sized(row);
    // Well above the line through the middle: on the old slider this
    // missed entirely and the press went to whatever was behind it.
    fireEvent.pointerDown(row, { clientX: 8 + (200 - 16) * 0.25, clientY: 1, buttons: 1, pointerId: 1 });
    expect(onPick).toHaveBeenCalledWith(25);
  });

  it("keeps following the pointer once it has it, even off the end", () => {
    const onPick = vi.fn();
    render(<Harness onPick={onPick} />);
    const row = screen.getByTestId("pull-row");
    sized(row);
    pressAt(row, 0.5);
    fireEvent.pointerMove(row, { clientX: 5000, clientY: -400, buttons: 1, pointerId: 1 });
    expect(onPick).toHaveBeenLastCalledWith(100);
    fireEvent.pointerMove(row, { clientX: -5000, clientY: 900, buttons: 1, pointerId: 1 });
    expect(onPick).toHaveBeenLastCalledWith(0);
  });

  it("holding shift crawls, so the last bit is reachable", () => {
    const onPick = vi.fn();
    render(<Harness start={50} onPick={onPick} />);
    const row = screen.getByTestId("pull-row");
    sized(row);
    // Shift on the press itself must not jump the value first.
    const x = pressAt(row, 0.9, { shiftKey: true });
    expect(onPick).not.toHaveBeenCalled();
    // A quarter of the row, at a fifth of the speed: five, not twenty five.
    fireEvent.pointerMove(row, { clientX: x + (200 - 16) * 0.25, clientY: 14, buttons: 1, pointerId: 1, shiftKey: true });
    expect(onPick).toHaveBeenLastCalledWith(55);
  });

  it("never lets the press be read as dragging the page", () => {
    render(<Harness />);
    const row = screen.getByTestId("pull-row");
    sized(row);
    expect(row.getAttribute("draggable")).toBe("false");
    expect(row.className).toMatch(/touch-none/);
    expect(row.className).toMatch(/select-none/);

    // While it is being pulled, nothing anywhere may start a drag.
    pressAt(row, 0.5);
    const drag = new Event("dragstart", { bubbles: true, cancelable: true });
    document.body.dispatchEvent(drag);
    expect(drag.defaultPrevented).toBe(true);

    // And it stops listening the moment the press ends.
    fireEvent.pointerUp(row, { clientX: 100, clientY: 14, pointerId: 1 });
    const after = new Event("dragstart", { bubbles: true, cancelable: true });
    document.body.dispatchEvent(after);
    expect(after.defaultPrevented).toBe(false);
  });

  it("does not let the press reach whatever is underneath it", () => {
    const behind = vi.fn();
    render(
      <div onPointerDown={behind} onMouseDown={behind} onTouchStart={behind}>
        <Harness />
      </div>,
    );
    const row = screen.getByTestId("pull-row");
    sized(row);
    pressAt(row, 0.5);
    fireEvent.mouseDown(row, { clientX: 100, clientY: 14 });
    expect(behind).not.toHaveBeenCalled();
  });

  it("rounds to the step without leaving a trail of decimals", () => {
    const onPick = vi.fn();
    render(<Harness min={0} max={1} step={0.05} start={0.5} onPick={onPick} />);
    const row = screen.getByTestId("pull-row");
    sized(row);
    pressAt(row, 0.333);
    const got = onPick.mock.calls[0][0];
    expect(got).toBe(0.35);
    expect(String(got).length).toBeLessThan(6);
  });

  it("still works from the keyboard", () => {
    const onPick = vi.fn();
    render(<Harness start={40} onPick={onPick} />);
    const input = screen.getByTestId("pull") as HTMLInputElement;
    fireEvent.change(input, { target: { value: "41" } });
    expect(onPick).toHaveBeenCalledWith(41);
    expect(input.getAttribute("aria-label")).toBe("A thing");
  });

  it("a disabled one ignores the press", () => {
    const onChange = vi.fn();
    render(<Pull min={0} max={10} value={5} onChange={onChange} disabled testId="off" />);
    const row = screen.getByTestId("off-row");
    sized(row);
    pressAt(row, 0.8);
    expect(onChange).not.toHaveBeenCalled();
  });

  it("the thumb sits where the value says, right to the ends", () => {
    const { rerender } = render(<Pull min={0} max={100} value={0} onChange={vi.fn()} testId="t" />);
    const thumb = () => screen.getByTestId("t-row").querySelectorAll("span")[2] as HTMLElement;
    expect(thumb().style.left.replace(/\s+/g, "")).toContain("8px+0*");
    rerender(<Pull min={0} max={100} value={100} onChange={vi.fn()} testId="t" />);
    expect(thumb().style.left.replace(/\s+/g, "")).toContain("8px+1*");
  });
});
