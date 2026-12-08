/**
 * Equipped things go to the top of an inventory.
 *
 * An inventory is mostly things nobody is holding. The three that are,
 * are the three the sheet is about, and hunting for a sword among
 * forty herbs to see whether it is on is not reading a character
 * sheet.
 *
 * The sort itself, pulled out of the table so it can be checked
 * without standing up a whole campaign.
 */
import { describe, it, expect } from "vitest";

/** The same rule the connections table uses. */
function order(
  ids: string[],
  { equipped, name, hasEquipColumn, sortBy = "name", desc = false }:
  { equipped: Set<string>; name: Record<string, string>; hasEquipColumn: boolean; sortBy?: string; desc?: boolean },
): string[] {
  const equipFirst = hasEquipColumn && sortBy !== "equipped";
  return ids.slice().sort((a, b) => {
    if (equipFirst) {
      const on = (equipped.has(b) ? 1 : 0) - (equipped.has(a) ? 1 : 0);
      if (on) return on;
    }
    const x = (name[a] ?? "").toLowerCase(), y = (name[b] ?? "").toLowerCase();
    const r = x < y ? -1 : x > y ? 1 : 0;
    return desc ? -r : r;
  });
}

const name = { sword: "Sword", herbs: "Herbs", rope: "Rope", boots: "Boots" };
const all = ["sword", "herbs", "rope", "boots"];

describe("an inventory with an Equip column", () => {
  it("puts what is worn or wielded first", () => {
    const out = order(all, { equipped: new Set(["sword", "boots"]), name, hasEquipColumn: true });
    expect(out.slice(0, 2)).toEqual(["boots", "sword"]);
  });

  it("and keeps each half in its own order", () => {
    const out = order(all, { equipped: new Set(["sword", "boots"]), name, hasEquipColumn: true });
    expect(out).toEqual(["boots", "sword", "herbs", "rope"]);
  });

  it("changes nothing when none of it is equipped", () => {
    const out = order(all, { equipped: new Set(), name, hasEquipColumn: true });
    expect(out).toEqual(["boots", "herbs", "rope", "sword"]);
  });
});

describe("every other list", () => {
  it("is left alone, because it has no Equip column", () => {
    // Abilities, traits, wounds. Floating things to the top of those
    // on a value that is not even shown would be a mystery.
    const out = order(all, { equipped: new Set(["sword"]), name, hasEquipColumn: false });
    expect(out).toEqual(["boots", "herbs", "rope", "sword"]);
  });
});

describe("sorting by Equip on purpose", () => {
  it("still turns round when the arrow is pressed", () => {
    // Floating them as well would leave the ascending and descending
    // arrow doing nothing at all.
    const up = order(all, { equipped: new Set(["sword"]), name, hasEquipColumn: true, sortBy: "equipped" });
    const down = order(all, { equipped: new Set(["sword"]), name, hasEquipColumn: true, sortBy: "equipped", desc: true });
    expect(up).not.toEqual(down);
  });
});

describe("the table itself", () => {
  it("uses that rule, on the Equip column and no other", async () => {
    const src = (await import("fs")).readFileSync(
      (await import("path")).join(process.cwd(), "client/src/agnostic/links.tsx"), "utf8");
    expect(src).toMatch(/const EQUIPPED = "equipped"/);
    expect(src).toMatch(/c\.ref === EQUIPPED && c\.display === "toggle"/);
    expect(src).toMatch(/const equipFirst = hasEquip && sort !== EQUIPPED/);
  });
});
