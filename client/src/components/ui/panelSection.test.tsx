// @vitest-environment jsdom
/**
 * A folded group of controls in a side panel.
 *
 * The two things that matter: shut, it still says what's inside, so you
 * aren't opening every fold to find the one you want; and it remembers how
 * you left it, because which groups you care about depends on how you run a
 * game, not on which one we thought to open by default.
 */
import { describe, it, expect, beforeEach } from "vitest";
import { render, screen, fireEvent, cleanup } from "@testing-library/react";
import { PanelSection } from "./panel-section";

beforeEach(() => { window.localStorage.clear(); cleanup(); });

const grid = (defaultOpen = false) => (
  <PanelSection id="grid" title="Grid" summary="Square, 50px" defaultOpen={defaultOpen} testId="s">
    <button>Calibrate</button>
  </PanelSection>
);

describe("a panel section", () => {
  it("shows the gist of what's inside while it's shut", () => {
    render(grid(false));
    expect(screen.queryByText("Calibrate")).toBeNull();
    expect(screen.getByTestId("s-summary").textContent).toBe("Square, 50px");
  });

  it("drops the summary once it's open, where the real thing is", () => {
    render(grid(true));
    expect(screen.getByText("Calibrate")).toBeTruthy();
    expect(screen.queryByTestId("s-summary")).toBeNull();
  });

  it("opens and shuts on the header", () => {
    render(grid(false));
    fireEvent.click(screen.getByTestId("s-toggle"));
    expect(screen.getByText("Calibrate")).toBeTruthy();
    fireEvent.click(screen.getByTestId("s-toggle"));
    expect(screen.queryByText("Calibrate")).toBeNull();
  });

  it("remembers how you left it", () => {
    render(grid(false));
    fireEvent.click(screen.getByTestId("s-toggle"));
    cleanup();
    render(grid(false));
    expect(screen.getByText("Calibrate")).toBeTruthy();
  });

  it("remembers a section you shut, not just one you opened", () => {
    render(grid(true));
    fireEvent.click(screen.getByTestId("s-toggle"));
    cleanup();
    render(grid(true));
    expect(screen.queryByText("Calibrate")).toBeNull();
  });

  it("still works where the browser won't store anything", () => {
    const boom = () => { throw new Error("no site data"); };
    const original = Object.getOwnPropertyDescriptor(window, "localStorage")!;
    Object.defineProperty(window, "localStorage", {
      configurable: true,
      value: { getItem: boom, setItem: boom },
    });
    try {
      render(grid(true));
      expect(screen.getByText("Calibrate")).toBeTruthy();
      fireEvent.click(screen.getByTestId("s-toggle"));
      expect(screen.queryByText("Calibrate")).toBeNull();
    } finally {
      Object.defineProperty(window, "localStorage", original);
    }
  });
});
