/**
 * Every table the server makes by hand has to be in the Drizzle schema.
 *
 * This is the one that cost the most. The build runs
 *
 *     drizzle-kit push --force
 *
 * on every single deploy, which makes the database match
 * shared/schema.ts and DROPS anything that is not in it. Four tables
 * were created by raw SQL at boot and never declared, so every deploy
 * emptied them:
 *
 *   ag_image_index     the picture captions. A scan that ran for nine
 *                      hours went back to zero, and the next deploy
 *                      undid whatever the one after it managed. From
 *                      the outside: "it restarts the entire scan the
 *                      second a new deploy happens", which is exactly
 *                      what it did.
 *   item_smith_spend   the month's spend, back to nothing each time.
 *   item_smith_prefs   which brain, and whether the scan was paused.
 *   custom_fields      blocks somebody added to a sheet by hand.
 *
 * It looked like a bug in the scan for two days. It was a bug in the
 * build, and no amount of care inside the scan could have fixed it.
 *
 * So: a table made at boot and left out of the schema fails here.
 */
import { describe, it, expect } from "vitest";
import { readFileSync } from "fs";
import { join } from "path";

// Two more are created in routes.ts. Both happen to be declared, but the
// check has to look everywhere or the next one put somewhere else slips
// through exactly the way these four did.
const app = ["server/app.ts", "server/routes.ts"]
  .map((f) => readFileSync(join(process.cwd(), f), "utf8"))
  .join("\n");
const schema = readFileSync(join(process.cwd(), "shared/schema.ts"), "utf8");
const render = readFileSync(join(process.cwd(), "render.yaml"), "utf8");

/** Every table server/app.ts creates by hand at boot. */
// Digits included, or "v3_action_token_types" reads as a table called "v".
const madeByHand = Array.from(app.matchAll(/CREATE TABLE IF NOT EXISTS ([a-z0-9_]+)/g)).map((m) => m[1]);

describe("the build", () => {
  it("still makes the database match the schema, which is why this matters", () => {
    // If this ever stops being true the test below is no longer the
    // thing keeping those tables alive, and this comment is a lie.
    expect(render).toMatch(/drizzle-kit push|db:push/);
  });
});

describe("tables the server creates at boot", () => {
  it("are all declared in the schema, or the next deploy drops them", () => {
    const missing = madeByHand.filter((t) => !schema.includes(`pgTable("${t}"`));
    expect(missing, `created by hand and not in shared/schema.ts: ${missing.join(", ")}`).toEqual([]);
  });

  it("includes the four that were being wiped", () => {
    // Named so that deleting one of them from the schema fails loudly
    // rather than quietly going back to losing data on every deploy.
    for (const t of ["ag_image_index", "item_smith_spend", "item_smith_prefs", "custom_fields"]) {
      expect(madeByHand, `${t} should still be created at boot`).toContain(t);
      expect(schema, `${t} is missing from the schema`).toContain(`pgTable("${t}"`);
    }
  });

  it("and there are enough of them for this to be worth checking", () => {
    expect(madeByHand.length).toBeGreaterThan(10);
  });

  it("including the ones made somewhere other than app.ts", () => {
    // The next table made by hand will be put wherever suits whoever is
    // writing it, not where the last one went.
    expect(madeByHand).toContain("character_action_tokens");
  });
});

describe("the captions table in particular", () => {
  it("keeps every column the code writes to", () => {
    // push alters a table whose columns do not match, so a column left
    // out here is a column dropped on the next deploy.
    const at = schema.indexOf('pgTable("ag_image_index"');
    const decl = schema.slice(at, at + 600);
    for (const col of ["file_id", "name", "folder", "caption", "indexed_at"]) {
      expect(decl, `ag_image_index.${col}`).toContain(`"${col}"`);
    }
  });

  it("and the column the pause lives in, which a deploy also forgot", () => {
    const at = schema.indexOf('pgTable("item_smith_prefs"');
    expect(schema.slice(at, at + 500)).toContain('"scan_paused"');
  });
});
