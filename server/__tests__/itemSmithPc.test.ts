/**
 * Running the smith on the owner's own computer.
 *
 * Three things here are worth pinning down, because getting any of them wrong
 * is either a security hole or a spinner that never stops:
 *
 *   Which brain answers. The owner asked for the computer whenever the
 *   computer is on, from any device, with the API as the stand-in. A
 *   preference that could strand a question is worse than no preference.
 *
 *   That a silent computer is a failure, not a wait. Every way the computer
 *   can let the server down has to end in a rejection, because a rejection is
 *   what lets the app fall back to the API.
 *
 *   That the secret is compared properly and buys nothing but a job.
 */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import * as pc from "../itemSmithPc";
import { readFileSync } from "fs";

const SECRET = "a-secret-long-enough-to-be-real";

beforeEach(() => {
  pc.clearQueue();
  pc.forgetPc();
  delete process.env.ITEM_SMITH_AGENT_SECRET;
});
afterEach(() => { pc.clearQueue(); delete process.env.ITEM_SMITH_AGENT_SECRET; });

// --------------------------------------------------------------------------- the secret

describe("proving the computer is the owner's", () => {
  it("is switched off entirely when nobody set a secret", () => {
    expect(pc.agentSecret()).toBe(null);
    expect(pc.isAgent("")).toBe(false);
    expect(pc.isAgent("anything")).toBe(false);
  });

  it("refuses a short secret, because a short one reads as configured and isn't", () => {
    process.env.ITEM_SMITH_AGENT_SECRET = "hunter2";
    expect(pc.agentSecret()).toBe(null);
    expect(pc.isAgent("hunter2")).toBe(false);
  });

  it("accepts the secret and nothing else", () => {
    process.env.ITEM_SMITH_AGENT_SECRET = SECRET;
    expect(pc.isAgent(SECRET)).toBe(true);
    for (const wrong of ["", " ", SECRET + "x", SECRET.slice(0, -1), SECRET.toUpperCase(), null, undefined]) {
      expect(pc.isAgent(wrong as any)).toBe(false);
    }
  });

  it("doesn't trip over a prefix of the right length", () => {
    // A padded compare that ignored length would call this a match.
    process.env.ITEM_SMITH_AGENT_SECRET = SECRET;
    expect(pc.isAgent(SECRET + "\0")).toBe(false);
  });
});

// --------------------------------------------------------------------------- awake or not

describe("knowing whether the computer is there", () => {
  it("is not there until it says something", () => {
    expect(pc.pcAwake()).toBe(false);
    expect(pc.pcState().secondsSince).toBe(null);
  });

  it("is there the moment it speaks", () => {
    pc.seen("1.0");
    expect(pc.pcAwake()).toBe(true);
    expect(pc.pcState().version).toBe("1.0");
  });

  it("is gone again once it has been quiet long enough", () => {
    pc.seen();
    const later = Date.now() + pc.AWAKE_MS + 1;
    expect(pc.pcAwake(later)).toBe(false);
  });

  it("rides out a slow network inside the window", () => {
    pc.seen();
    expect(pc.pcAwake(Date.now() + pc.AWAKE_MS - 1000)).toBe(true);
  });
});

// --------------------------------------------------------------------------- which brain

describe("choosing which brain answers", () => {
  it("uses the computer whenever the computer is on", () => {
    // The point of the whole feature, and it must not depend on which device
    // the owner happens to be holding — the browser never talks to the
    // computer, so there is nothing device-specific to get wrong.
    expect(pc.chooseBrain("pc", true, true)).toBe("pc");
    expect(pc.chooseBrain("pc", true, false)).toBe("pc");
  });

  it("does NOT fall through to the API when the computer is off", () => {
    // It used to, on the reasoning that an answer from somewhere beats no
    // answer. That reasoning is wrong when the somewhere costs money: a
    // bill nobody agreed to is worse than a turn that waits, and somebody
    // who chose their own computer chose it for a reason.
    expect(pc.chooseBrain("pc", false, true)).toBe(null);
  });

  it("uses the computer even when the API is preferred, if there is no key", () => {
    // A preference must never be able to strand a question.
    expect(pc.chooseBrain("api", true, false)).toBe("pc");
  });

  it("uses the computer even when the API is preferred and there IS a key", () => {
    // Free and already paid for beats billed, every time.
    expect(pc.chooseBrain("api", true, true)).toBe("pc");
  });

  it("honours a deliberate switch to the API when the computer is off", () => {
    expect(pc.chooseBrain("api", false, true)).toBe("api");
  });

  it("is the only thing that can ever reach the API", () => {
    // The whole promise in one line: on "my own computer", there is no
    // combination of circumstances that answers "api".
    for (const pcOn of [true, false]) {
      for (const hasApi of [true, false]) {
        expect(pc.chooseBrain("pc", pcOn, hasApi), `pcOn=${pcOn} hasApi=${hasApi}`).not.toBe("api");
      }
    }
  });

  it("says there is nowhere to think when there is nowhere to think", () => {
    expect(pc.chooseBrain("pc", false, false)).toBe(null);
    expect(pc.chooseBrain("api", false, false)).toBe(null);
  });

  it("prefers the computer by default", () => {
    // "pc" is what an unset preference reads as, so this is the shipped rule.
    expect(pc.chooseBrain("pc", true, true)).toBe("pc");
  });
});

// --------------------------------------------------------------------------- the queue

describe("handing work to the computer and getting it back", () => {
  const ask = { system: "how the app works", ask: "make me a sword" };
  const answer = { reply: "done", make: [], change: [] };

  it("hands over the question and resolves with the answer", async () => {
    const turn = pc.ask(ask);
    const job = pc.claim()!;
    expect(job.system).toBe("how the app works");
    expect(job.ask).toBe("make me a sword");
    pc.finish(job.id, answer);
    await expect(turn).resolves.toEqual(answer);
  });

  it("gives nothing out when there is nothing to do", () => {
    expect(pc.claim()).toBe(null);
  });

  it("hands jobs out oldest first", async () => {
    const a = pc.ask({ system: "s", ask: "first" });
    const b = pc.ask({ system: "s", ask: "second" });
    expect(pc.claim()!.ask).toBe("first");
    expect(pc.claim()!.ask).toBe("second");
    a.catch(() => {}); b.catch(() => {});
  });

  it("hands one job to one computer only", async () => {
    const turn = pc.ask(ask);
    const first = pc.claim();
    expect(first).toBeTruthy();
    expect(pc.claim()).toBe(null);
    pc.finish(first!.id, answer);
    await turn;
  });

  it("gives up when nobody picks it up, so the app can use the API instead", async () => {
    // A heartbeat says the computer was there a moment ago. This is what
    // happens when it was there and then wasn't.
    const turn = pc.ask(ask, 10, 1000);
    await expect(turn).rejects.toThrow(/didn't pick that up/);
  });

  it("gives up when it is picked up and then goes quiet", async () => {
    const turn = pc.ask(ask, 1000, 10);
    pc.claim();
    await expect(turn).rejects.toThrow(/took too long/);
  });

  it("buys the longer window by picking the job up", async () => {
    // Claiming has to re-arm the clock, or a job that takes thirty seconds
    // dies at the twenty-second claim deadline.
    const turn = pc.ask(ask, 30, 400);
    await new Promise((r) => setTimeout(r, 10));
    const job = pc.claim()!;
    await new Promise((r) => setTimeout(r, 60));
    expect(pc.finish(job.id, answer)).toBe(true);
    await expect(turn).resolves.toEqual(answer);
  });

  it("rejects when the computer says it couldn't", async () => {
    const turn = pc.ask(ask);
    const job = pc.claim()!;
    pc.fail(job.id, "claude isn't logged in");
    await expect(turn).rejects.toThrow(/isn't logged in/);
  });

  it("ignores an answer to a job that already timed out", async () => {
    const turn = pc.ask(ask, 10, 10);
    await expect(turn).rejects.toThrow();
    expect(pc.finish("whatever", answer)).toBe(false);
    expect(pc.fail("whatever", "late")).toBe(false);
  });

  it("counts a claim and an answer as the computer being awake", () => {
    pc.forgetPc();
    pc.claim();
    expect(pc.pcAwake()).toBe(true);
  });

  it("reaches a waiting computer the instant a job is made", async () => {
    // The computer holds its request open; a job must wake it rather than
    // wait for its next poll.
    const asking = pc.claimWaiting(2000);
    await new Promise((r) => setTimeout(r, 10));
    const turn = pc.ask(ask);
    const job = await asking;
    expect(job?.ask).toBe("make me a sword");
    pc.finish(job!.id, answer);
    await turn;
  });

  it("lets a waiting computer go when there is still nothing to do", async () => {
    expect(await pc.claimWaiting(20)).toBe(null);
  });
});

// --------------------------------------------------------------------------- reading the answer

describe("reading what the computer said", () => {
  it("takes a well formed answer as it is", () => {
    const made = { template: "CA Weapon", type: "item", name: "Sword", values: [{ key: "w", value: "2" }], note: "n" };
    const out = pc.readAnswer({ reply: "here", make: [made], change: [] });
    expect(out!.reply).toBe("here");
    expect(out!.make[0]).toEqual(made);
  });

  it("takes a sheet with no type on it, rather than throwing the sheet away", () => {
    // The type is how the right template gets picked when two of them are
    // named alike, but an answer without one is still an answer: it falls
    // back to matching the name, which is what it always did.
    const out = pc.readAnswer({ reply: "here", make: [{ template: "CA Weapon", name: "Sword", values: [], note: "" }] });
    expect(out!.make[0].type).toBe("");
    expect(out!.make[0].name).toBe("Sword");
  });

  it("digs the answer out of a fence and a preamble", () => {
    const out = pc.readAnswer('Sure:\n```json\n{"reply":"ok","make":[],"change":[]}\n```');
    expect(out!.reply).toBe("ok");
  });

  it("takes a question with nothing to build, because asking is a real answer", () => {
    // Nothing forces the smith to build. A turn that just asks the GM
    // something is the whole reason the conversation works.
    const out = pc.readAnswer({ reply: "Which element?", make: [], change: [] });
    expect(out).toEqual({ reply: "Which element?", make: [], change: [], give: [], tune: [], picture: [], scrap: [], strip: [], captions: [] });
  });

  it("refuses an answer that says nothing and does nothing", () => {
    for (const empty of [{}, { reply: "" }, { reply: "", make: [], change: [] }, null, "", "no json", 7]) {
      expect(pc.readAnswer(empty)).toBe(null);
    }
  });

  it("drops a sheet with no template or no name rather than guessing", () => {
    const out = pc.readAnswer({ reply: "r", make: [{ template: "", name: "X" }, { template: "Weapon", name: "" }, { template: "Weapon", name: "Ok" }] });
    expect(out!.make.map((m) => m.name)).toEqual(["Ok"]);
  });

  it("drops a change with no id, which is the one thing it needs", () => {
    const out = pc.readAnswer({ reply: "r", change: [{ name: "X" }, { id: "p1", name: "Y" }] });
    expect(out!.change.map((c) => c.id)).toEqual(["p1"]);
  });

  it("turns everything into the string the field types expect", () => {
    // The server coerces by the field's own declared type, so a number here
    // must not arrive as a number and skip that.
    const out = pc.readAnswer({ reply: "r", make: [{ template: "T", name: "N", values: [{ key: "a", value: 2 }, { key: "b", value: true }] }] });
    expect(out!.make[0].values).toEqual([{ key: "a", value: "2" }, { key: "b", value: "true" }]);
  });

  it("throws away a value with no key, which has nowhere to go", () => {
    const out = pc.readAnswer({ reply: "r", make: [{ template: "T", name: "N", values: [{ value: "2" }, { key: "a", value: "1" }] }] });
    expect(out!.make[0].values).toEqual([{ key: "a", value: "1" }]);
  });

  it("survives junk where a list should be", () => {
    // This is text from a process the server doesn't run, so nothing about
    // its shape can be assumed.
    const out = pc.readAnswer({ reply: "r", make: "not a list", change: 7, give: "nope", tune: 1, picture: null });
    expect(out).toEqual({ reply: "r", make: [], change: [], give: [], tune: [], picture: [], scrap: [], strip: [], captions: [] });
  });

  it("caps how much one answer can ask for", () => {
    const many = Array.from({ length: 100 }, (_, i) => ({ template: "T", name: `N${i}` }));
    expect(pc.readAnswer({ reply: "r", make: many })!.make.length).toBe(25);
  });

  it("cuts a runaway reply down to size", () => {
    const out = pc.readAnswer({ reply: "x".repeat(50_000), make: [] });
    expect(out!.reply.length).toBe(8000);
  });
});

// --------------------------------------------------------------------------- the json scanner

describe("finding json in a block of text", () => {
  it("ignores braces inside strings", () => {
    expect(pc.jsonIn('{"a":"} {"}')).toEqual({ a: "} {" });
  });

  it("ignores an escaped quote", () => {
    expect(pc.jsonIn('{"a":"say \\"hi\\""}')).toEqual({ a: 'say "hi"' });
  });

  it("takes the first complete object and stops", () => {
    expect(pc.jsonIn('{"a":1} then {"b":2}')).toEqual({ a: 1 });
  });

  it("handles nesting", () => {
    expect(pc.jsonIn('{"a":{"b":{"c":1}}}')).toEqual({ a: { b: { c: 1 } } });
  });

  it("gives up on an object that never closes", () => {
    expect(pc.jsonIn('{"a":{"b":1}')).toBe(null);
  });
});

// --------------------------------------------------------------------------- how it is wired

describe("how the routes are wired", () => {
  const source = readFileSync(new URL("../routes.ts", import.meta.url), "utf8");
  // Just the two routes the computer uses, and the gate they share.
  const agentRoutes = source.slice(source.indexOf("const agentOnly"), source.indexOf('app.post("/api/ca/item-smith/chat"'));

  it("gates every route under /agent/, by the secret or by the session", () => {
    // Named one by one on purpose. A route added here without a gate would be
    // an unauthenticated write, and the way that happens is somebody adding
    // one and nobody noticing — so adding one fails this test until it is
    // listed and its gate is stated.
    const bySecret = [
      "/api/ca/item-smith/agent/claim",
      "/api/ca/item-smith/agent/answer",
      // The program fetching its own next version. Behind the secret and
      // not a session, because the program has the secret and has never
      // been signed in to anything.
      "/api/ca/item-smith/agent/script",
    ];
    const bySession = ["/api/ca/item-smith/agent/download"];
    const found = Array.from(source.matchAll(/app\.(get|post|put|delete)\("(\/api\/ca\/item-smith\/agent\/[^"]+)"/g));
    expect(found.map((m) => m[2]).sort()).toEqual([...bySecret, ...bySession].sort());

    for (const m of found) {
      const at = source.indexOf(m[0]);
      const head = source.slice(at, at + 500);
      if (bySecret.includes(m[2])) {
        expect(head, `${m[2]} should go through agentOnly`).toContain("agentOnly(req, res)");
        expect(source.slice(at, source.indexOf("\n", at)), `${m[2]} takes no session`).not.toContain("requireAuth");
      } else {
        // The two files somebody downloads. Handed over to the signed-in
        // owner and nobody else; the secret is not a way in here, because the
        // browser has never been told it.
        expect(source.slice(at, source.indexOf("\n", at)), `${m[2]} should require a session`).toContain("requireAuth");
        expect(head, `${m[2]} should be owner-only`).toContain("smithOwner(req)");
        expect(head, `${m[2]} must not accept the secret instead`).not.toContain("agentOnly");
      }
    }
  });

  it("never writes the secret into anything it hands over", () => {
    // The person already has the secret; the program asks them for it. A
    // download with it baked in would be the secret sitting in Downloads.
    const files = readFileSync(new URL("../itemSmithAgentFiles.ts", import.meta.url), "utf8");
    expect(files).not.toMatch(/agentSecret|ITEM_SMITH_AGENT_SECRET\s*[:=]/);
    const at = source.indexOf('app.get("/api/ca/item-smith/agent/download"');
    expect(source.slice(at, at + 1200)).not.toContain("agentSecret");
  });

  it("keeps the browser's own routes on the session, not the secret", () => {
    // The secret is for the computer. A browser never has it and never needs
    // it, so no session route may accept it as a way in.
    for (const path of ["/api/ca/item-smith/status", "/api/ca/item-smith/chat", "/api/ca/item-smith/approve", "/api/ca/item-smith/prefer"]) {
      const at = source.indexOf(`"${path}"`);
      expect(at, `${path} should exist`).toBeGreaterThan(-1);
      const line = source.slice(at, source.indexOf("\n", at));
      expect(line, `${path} should require a session`).toContain("requireAuth");
    }
    expect(agentRoutes).not.toContain("requireAuth");
    expect(agentRoutes).not.toContain("req.session");
  });

  it("answers an unknown secret with a flat not-found", () => {
    // Never "wrong secret", which would confirm the route exists.
    expect(agentRoutes).toMatch(/isAgent\(given\)\) \{ res\.status\(404\)/);
  });

  it("keeps the computer's polling out of the liveness net", () => {
    // The claim route is held open for half a minute and comes back forever.
    // Without this, every poll reads as a change nobody announced and sweeps
    // every query in every open tab, around the clock.
    expect(agentRoutes).toContain("markTold()");
  });

  it("never puts the secret in an answer", () => {
    // agentSecret() is a yes-or-no in the status route and nothing more.
    const smithRoutes = source.slice(source.indexOf('app.get("/api/ca/item-smith/status"'), source.indexOf('app.get("/api/google/auth-url"'));
    for (const leak of smithRoutes.matchAll(/agentSecret\(\)/g)) {
      const around = smithRoutes.slice(Math.max(0, (leak.index ?? 0) - 40), (leak.index ?? 0) + 20);
      expect(around, "agentSecret() should only ever be asked as a boolean").toMatch(/!!smithPc\.agentSecret\(\)/);
    }
  });
});

// --------------------------------------------------------------------------- how long to hold on

describe("how long the computer is left holding on", () => {
  it("answers at once when it asks for an immediate answer", () => {
    // The check that runs before anything is set up asks for this. Written as
    // `Number(raw) || 25_000` it came back as twenty-five seconds, because
    // zero is falsy, and every first run timed out against it.
    expect(pc.waitMsFrom(0)).toBe(0);
    expect(pc.waitMsFrom("0")).toBe(0);
  });

  it("holds the usual while when nothing is asked for", () => {
    for (const nothing of [undefined, null, "", "soon", {}, NaN]) {
      expect(pc.waitMsFrom(nothing)).toBe(pc.DEFAULT_WAIT_MS);
    }
  });

  it("takes what it is given, within reason", () => {
    expect(pc.waitMsFrom(5_000)).toBe(5_000);
    expect(pc.waitMsFrom(pc.MAX_WAIT_MS)).toBe(pc.MAX_WAIT_MS);
  });

  it("won't be held open forever, or for a negative while", () => {
    expect(pc.waitMsFrom(10 * 60_000)).toBe(pc.MAX_WAIT_MS);
    expect(pc.waitMsFrom(-5)).toBe(0);
  });

  it("stays under what a proxy will sit through", () => {
    // Longer than about a minute and the connection is cut from outside, which
    // reads to the computer as the server being down.
    expect(pc.MAX_WAIT_MS).toBeLessThan(60_000);
  });
});

// --------------------------------------------------------------------------- giving

describe("reading what to put on a sheet", () => {
  it("takes a gift with both ends named", () => {
    const out = pc.readAnswer({ reply: "done", give: [{ sheet: "Iron Sword", to: "Ragnar", qty: "2", note: "a sword" }] });
    expect(out!.give).toEqual([{ sheet: "Iron Sword", to: "Ragnar", qty: "2", note: "a sword" }]);
  });

  it("drops a gift missing either end, because it names no action", () => {
    const out = pc.readAnswer({ reply: "r", give: [{ sheet: "Sword" }, { to: "Ragnar" }, { sheet: "Bow", to: "Ragnar" }] });
    expect(out!.give.map((g) => g.sheet)).toEqual(["Bow"]);
  });

  it("defaults to one of something when no number is given", () => {
    expect(pc.readAnswer({ reply: "r", give: [{ sheet: "Sword", to: "Ragnar" }] })!.give[0].qty).toBe("1");
  });

  it("takes a gift on its own as a real answer, with nothing made", () => {
    // "Put the sword Ragnar already has onto Bren instead" makes nothing.
    expect(pc.readAnswer({ reply: "", give: [{ sheet: "Sword", to: "Bren" }] })).not.toBe(null);
  });

  it("caps how much one answer can hand out", () => {
    const many = Array.from({ length: 100 }, (_, i) => ({ sheet: `S${i}`, to: "Ragnar" }));
    expect(pc.readAnswer({ reply: "r", give: many })!.give.length).toBe(25);
  });
});
