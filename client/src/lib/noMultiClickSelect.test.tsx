// @vitest-environment jsdom
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { installNoMultiClickSelect } from "./noMultiClickSelect";

let undo: (() => void) | null = null;
afterEach(() => { undo?.(); undo = null; document.body.innerHTML = ""; });

const press = (el: Element, detail: number) => {
  const e = new MouseEvent("mousedown", { bubbles: true, cancelable: true, detail, button: 0 });
  el.dispatchEvent(e);
  return e.defaultPrevented;
};

describe("pressing fast doesn't highlight the text around it", () => {
  it("a second and third press on a button select nothing", () => {
    undo = installNoMultiClickSelect();
    document.body.innerHTML = `<div>Arrow <button id="b"><svg id="i"></svg></button> Value 2</div>`;
    const b = document.getElementById("b")!;
    expect(press(b, 1)).toBe(false);
    expect(press(b, 2)).toBe(true);
    expect(press(b, 3)).toBe(true);
    // The icon inside the button counts as the button.
    expect(press(document.getElementById("i")!, 2)).toBe(true);
  });

  it("nor on a value that opens on a double-click", () => {
    undo = installNoMultiClickSelect();
    document.body.innerHTML = `<span data-dblclick-edit><span id="v">150</span></span>`;
    expect(press(document.getElementById("v")!, 2)).toBe(true);
  });

  it("but text you type in, and plain text, select as usual", () => {
    undo = installNoMultiClickSelect();
    document.body.innerHTML = `<button><input id="in"></button><p id="p">Some words</p><textarea id="t"></textarea>`;
    expect(press(document.getElementById("in")!, 2)).toBe(false);
    expect(press(document.getElementById("t")!, 2)).toBe(false);
    expect(press(document.getElementById("p")!, 2)).toBe(false);
  });

  it("the double-click itself still happens", () => {
    undo = installNoMultiClickSelect();
    document.body.innerHTML = `<button id="b">x</button>`;
    let fired = 0;
    const b = document.getElementById("b")!;
    b.addEventListener("dblclick", () => fired++);
    press(b, 2);
    b.dispatchEvent(new MouseEvent("dblclick", { bubbles: true, detail: 2 }));
    expect(fired).toBe(1);
  });

  it("is wired in from the start, with button labels unselectable", () => {
    expect(readFileSync(resolve(__dirname, "../main.tsx"), "utf8")).toMatch(/installNoMultiClickSelect\(\);/);
    expect(readFileSync(resolve(__dirname, "../index.css"), "utf8")).toMatch(/button \{\s*-webkit-user-select: none;\s*user-select: none;/);
    expect(readFileSync(resolve(__dirname, "../agnostic/widgets.tsx"), "utf8")).toMatch(/data-dblclick-edit\s/);
  });
});
