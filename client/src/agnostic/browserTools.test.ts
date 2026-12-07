/**
 * The Sheets panel's two rows.
 *
 * The tabs were sharing a row with four building tools in a panel barely
 * wide enough for the tabs alone, so they read "Ch…", "Sp…", "Abi…". These
 * pin the order the GM asked for and the tools being the GM's whatever view
 * they are in, the thing that had them hunting for the item smith.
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

  it("are asked for by the panel, so the Notes panel doesn't get them", () => {
    // They were hidden in Notes by accident: the tools lived inside the
    // tabs' row, which a one-tab browser hides. Moving them to a row of
    // their own let them out, so each panel now says whether it wants them.
    expect(source).toMatch(/\{isGM && opts\.tools &&/);
    const campaign = readFileSync(new URL("./AgCampaignPanel.tsx", import.meta.url), "utf8");
    const notes = readFileSync(new URL("./AgNotesPanel.tsx", import.meta.url), "utf8");
    const library = readFileSync(new URL("./AgLibrary.tsx", import.meta.url), "utf8");
    expect(campaign).toContain("tools: true");
    expect(library).toContain("tools: true");
    expect(notes).not.toContain("tools: true");
  });

  it("show for the GM whatever view they are in", () => {
    // They vanished in Player view, which is how a GM ended up hunting for
    // the item smith and concluding it had never shipped.
    // The guard is about who and which panel, never about which view.
    const guard = /\{isGM &&[^(]*\(\s*<div className="[^"]*" data-testid="ag-browser-tools"/.exec(source);
    expect(guard).toBeTruthy();
    expect(guard![0]).not.toContain("play");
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

  it("are drawn once, with the right number of buttons", () => {
    // Whether the smith button belongs here is an answer from the server, so
    // on a browser that has never asked there is a moment where it isn't
    // known yet. Drawing the row anyway and adding a button to it a beat
    // later shoves the others sideways, which is the jump the GM saw. So the
    // row waits for the answer instead of guessing at it.
    const guard = /\{isGM && opts\.tools &&[^(]*\(/.exec(source)![0];
    expect(guard).toContain("settled");
  });
});

describe("which tab a kind of sheet lives in", () => {
  it("keeps a character's own things with characters", () => {
    // A wound is something a character has. It sat under Items because Items
    // is where anything unclaimed lands, which is a default, not a decision.
    for (const type of ["character", "npc", "skill", "wound"]) {
      expect(agTabOfType(type), type).toBe("characters");
    }
  });

  it("keeps the crafting kinds with items, where a GM looks for them", () => {
    for (const type of ["item", "weapon_type", "blueprint", "recipe", "rune_recipe"]) {
      expect(agTabOfType(type), type).toBe("items");
    }
  });

  it("still puts anything it doesn't know somewhere rather than nowhere", () => {
    expect(agTabOfType("something_added_next_year")).toBe("items");
  });
});

describe("where a language sheet lives", () => {
  it("is the Characters tab", () => {
    // Beside the sheets that use them: a character picks the languages
    // it can read, and a key is only interesting next to one.
    expect(agTabOfType("language")).toBe("characters");
  });

  it("rather than falling through to Items, which is where anything unclaimed lands", () => {
    expect(agTabOfType("language")).not.toBe("items");
  });
});
