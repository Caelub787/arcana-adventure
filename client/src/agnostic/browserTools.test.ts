/**
 * The Sheets panel's two rows.
 *
 * The tabs were sharing a row with four building tools in a panel barely
 * wide enough for the tabs alone, so they read "Ch…", "Sp…", "Abi…". These
 * pin the order the GM asked for and the tools being the GM's whatever view
 * they are in — the thing that had them hunting for the item smith.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { agTabOfType } from "./AgNotesBrowser";

const source = readFileSync(new URL("./AgNotesBrowser.tsx", import.meta.url), "utf8");

describe("the tabs", () => {
  it("are in the order asked for", () => {
    const row = /const CONTENT_TABS[\s\S]*?\];/.exec(source)![0];
    const order = Array.from(row.matchAll(/\["(\w+)",/g)).map((m) => m[1]);
    expect(order).toEqual(["characters", "items", "abilities", "beasts", "species", "notes"]);
  });

  it("still put every kind of sheet somewhere", () => {
    expect(agTabOfType("character")).toBe("characters");
    expect(agTabOfType("species")).toBe("species");
    expect(agTabOfType("trait")).toBe("species");
    expect(agTabOfType("ability")).toBe("abilities");
    expect(agTabOfType("beast")).toBe("beasts");
    expect(agTabOfType("item")).toBe("items");
    // Anything unclaimed is a thing, so: Items.
    expect(agTabOfType("whatever_a_gm_invented")).toBe("items");
  });

  it("have the row to themselves", () => {
    const row = /data-testid="ag-browser-tabs"[\s\S]*?\n        <\/div>/.exec(source)![0];
    expect(row).not.toContain("ToolButton");
  });
});

describe("the GM's tools", () => {
  const row = /data-testid="ag-browser-tools"[\s\S]*?\n        <\/div>/.exec(source)![0];

  it("are a row of their own, below the tabs", () => {
    expect(source.indexOf('data-testid="ag-browser-tabs"')).toBeLessThan(source.indexOf('data-testid="ag-browser-tools"'));
  });

  it("show for the GM whatever view they are in", () => {
    // They vanished in Player view, which is how a GM ended up hunting for
    // the item smith and concluding it had never shipped.
    const guard = /\{isGM && \(\s*<div className="[^"]*" data-testid="ag-browser-tools"/.exec(source);
    expect(guard).toBeTruthy();
    expect(row).not.toContain("!play");
  });

  it("say what each one is, rather than being four unlabelled squares", () => {
    for (const label of ["Smith", "Guide", "Parts", "Import"]) {
      expect(row).toContain(`label="${label}"`);
    }
  });

  it("keep the item smith to the account the server allows", () => {
    expect(row).toContain("smithOk &&");
  });
});
