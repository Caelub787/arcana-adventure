/**
 * The picture check runs when the owner presses Refresh, and never else.
 *
 * It used to start itself a minute after every boot and then come round
 * every five minutes for as long as the server was up, and the item smith
 * started it too whenever the library wasn't all looked at. Every round
 * read the database, Neon never got five quiet minutes to go to sleep in,
 * the free plan ran out on 2026-12-21 and every login went down with it.
 * The owner had already asked for it to happen only on Refresh in the
 * image library. This holds it there.
 */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "fs";
import { join } from "path";

const read = (f: string) => readFileSync(join(process.cwd(), f), "utf8");
const app = read("server/app.ts");
const routes = read("server/routes.ts");
const chat = read("server/itemSmithChat.ts");
const index = read("server/imageIndex.ts");
const catchUp = routes.slice(
  routes.indexOf('app.post("/api/ca/item-smith/images/catch-up"'),
  routes.indexOf("app.post(", routes.indexOf('app.post("/api/ca/item-smith/images/catch-up"') + 10),
);

/** Every server file that is not a test. */
function serverFiles(dir = "server"): string[] {
  return readdirSync(join(process.cwd(), dir), { withFileTypes: true }).flatMap((e) => {
    const p = `${dir}/${e.name}`;
    if (e.isDirectory()) return e.name === "__tests__" ? [] : serverFiles(p);
    return /\.ts$/.test(e.name) && !/\.test\.ts$/.test(e.name) ? [p] : [];
  });
}

describe("nothing starts it on its own", () => {
  it("not at boot, and not on a timer", () => {
    expect(app).not.toMatch(/keepLookingAtPictures/);
    expect(app).not.toMatch(/UPKEEP_EVERY/);
    expect(app).not.toMatch(/async function onePass/);
  });

  it("not from the item smith's conversation", () => {
    expect(chat).not.toMatch(/indexLibrary\(/);
    expect(chat).not.toMatch(/waiting: wants/);
  });

  it("only ever from a route somebody pressed a button for", () => {
    // indexLibrary is what starts a look. Outside imageIndex itself it may
    // only be called from routes.ts, and there only from the owner's own
    // buttons: Refresh (catch-up), "Get on with it" (index) and "Carry on"
    // (pause with paused: false).
    for (const f of serverFiles()) {
      if (f === "server/imageIndex.ts" || f === "server/routes.ts") continue;
      expect(read(f), f).not.toMatch(/indexLibrary\(/);
    }
    const calls = routes.split("\n").filter((l) => /indexLibrary\(/.test(l));
    expect(calls.length).toBe(3);
  });
});

describe("Refresh in the image library", () => {
  it("is what starts it", () => {
    expect(catchUp).toMatch(/void imageIndex\.indexLibrary\(who\.looker\)/);
    expect(read("client/src/components/ImageBrowser.tsx")).toMatch(/\/api\/ca\/item-smith\/images\/catch-up/);
  });

  it("lifts an old pause, since pressing it is the owner saying go", () => {
    expect(catchUp).toMatch(/imageIndex\.setPaused\(false\)/);
    expect(catchUp).toMatch(/setScanPaused\(smith\.ownerEmail, false\)/);
  });

  it("tells the owner why when it can't start, rather than doing nothing quietly", () => {
    expect(catchUp).toMatch(/started: false, why: who\.why/);
    expect(read("client/src/components/ImageBrowser.tsx")).toMatch(/d\?\.why/);
  });

  it("says nothing at all to anybody who isn't the owner", () => {
    expect(catchUp).toMatch(/if \(!smith\) return res\.json\(\{ started: false \}\)/);
  });
});

describe("saying why nothing is happening", () => {
  it("is written down where the panel can read it", () => {
    expect(index).toMatch(/notStarting/);
    expect(index).toMatch(/whyNotStarting: string \| null/);
  });

  it("is set when Refresh finds nothing to do the looking", () => {
    expect(catchUp).toMatch(/imageIndex\.notStarting\(who\.why\)/);
  });

  it("and cleared the moment one starts", () => {
    expect(catchUp).toMatch(/imageIndex\.notStarting\(null\)/);
  });
});

describe("the other timers that kept the database awake", () => {
  it("clear out old logins once a day, not every 15 minutes", () => {
    expect(app).toMatch(/pruneSessionInterval: 24 \* 60 \* 60\b/);
    expect(app).not.toMatch(/pruneSessionInterval: 900/);
  });

  it("clear out old spectator links once a day, not every hour", () => {
    expect(routes).toMatch(/setInterval\(sweepExpiredSpectatorTokens, 24 \* 60 \* 60 \* 1000\)/);
  });
});
