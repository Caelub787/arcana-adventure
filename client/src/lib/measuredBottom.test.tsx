// @vitest-environment jsdom
/**
 * The side panel rode up over the buttons that open it on an iPad.
 *
 * It started a guessed 64px below the status bar. It now starts just under
 * where the buttons really end, measured, so whatever moves the buttons
 * (a status bar, a second row) moves the panel with them.
 */
import React from "react";
import { describe, it, expect, afterEach, vi } from "vitest";
import { render, cleanup, act } from "@testing-library/react";
import { useMeasuredBottom } from "./measuredBottom";

afterEach(() => { cleanup(); vi.restoreAllMocks(); });

function Probe({ onBottom }: { onBottom: (b: number | null) => void }) {
  const [ref, bottom] = useMeasuredBottom<HTMLDivElement>();
  onBottom(bottom);
  return <div ref={ref} data-testid="row" />;
}

const rectAt = (bottom: number, height = 40) =>
  ({ top: bottom - height, bottom, height, left: 0, right: 0, width: 300, x: 0, y: bottom - height, toJSON() {} }) as DOMRect;

describe("useMeasuredBottom", () => {
  it("reports where the row really ends", () => {
    vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rectAt(80));
    let seen: number | null = null;
    render(<Probe onBottom={(b) => { seen = b; }} />);
    expect(seen).toBe(80);
  });

  it("follows it when the screen changes", () => {
    const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rectAt(80));
    let seen: number | null = null;
    render(<Probe onBottom={(b) => { seen = b; }} />);
    spy.mockReturnValue(rectAt(104));
    act(() => { window.dispatchEvent(new Event("resize")); });
    expect(seen).toBe(104);
  });

  it("ignores a 0 high reading rather than putting the panel at the top", () => {
    const spy = vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockReturnValue(rectAt(80));
    let seen: number | null = null;
    render(<Probe onBottom={(b) => { seen = b; }} />);
    spy.mockReturnValue(rectAt(0, 0));
    act(() => { window.dispatchEvent(new Event("resize")); });
    expect(seen).toBe(80);
  });
});

describe("the side panel", () => {
  const page = require("fs").readFileSync(require("path").join(process.cwd(), "client/src/pages/Campaign.tsx"), "utf8");

  it("measures the panel buttons", () => {
    expect(page).toMatch(/ref=\{panelTabsRef\}\s+className=\{`absolute pointer-events-auto flex gap-2/);
  });

  it("and starts 8px under them on anything bigger than a phone", () => {
    expect(page).toMatch(/top: isMobile \? 'var\(--sa-t\)' : panelTabsBottom != null \? `\$\{panelTabsBottom \+ 8\}px`/);
  });
});
