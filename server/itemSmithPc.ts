/**
 * Running the item smith on the owner's own computer instead of the API.
 *
 * The idea in one line: the machine that already pays for Claude Code does
 * the thinking, and the API key is what happens when that machine is off.
 *
 * Which way round, and why it is this way round
 * ---------------------------------------------
 * The server cannot reach a computer sitting behind a home router, and it has
 * no business trying: an inbound hole in somebody's house is a far worse
 * thing to own than a few cents of tokens. So the computer asks the server
 * for work rather than the server asking the computer for answers. It polls,
 * it holds the connection open for a few seconds, and when a job appears it
 * takes it, runs it through the `claude` command it is already logged into,
 * and posts the answer back. Outbound only. Nothing to forward, nothing
 * listening, nothing to leave open by mistake.
 *
 * That also settles the phone question without a second mechanism: the
 * browser never talks to the computer at all. It asks the server, as it
 * always did, and the server decides. So the laptop, the phone and a tab at
 * somebody else's house all use the computer when the computer is awake.
 *
 * What the computer is trusted with
 * ---------------------------------
 * Almost nothing, deliberately. It is handed a block of text and asked what
 * it thinks; it hands back text and a list of sheets to make. It never
 * touches the database. Every sheet is still built by the server, from a
 * template the server looked up, into the review folder the server chose, by
 * the same code the API path uses. So the worst a confused — or tampered
 * with — answer can do is make a wrong sheet in Waiting, which is exactly
 * what the review folder is for.
 *
 * Who the computer is
 * -------------------
 * One shared secret, set in the server's environment and on the computer,
 * and never sent to a browser. It authorises taking work off the queue and
 * nothing else: there is no route it opens that reads a campaign, a user, or
 * anything but the jobs the owner's own conversation put there. And since
 * the only account that can start a conversation is the one named in
 * ITEM_SMITH_OWNER_EMAIL, the queue only ever holds that account's work.
 * Someone who stole the secret could read what the owner is asking the smith
 * to build and answer it badly. They could not become the owner, read the
 * campaign, or reach any other account.
 */
import { randomUUID, timingSafeEqual } from "node:crypto";

/** The secret the computer proves itself with, or null when nobody set one up. */
export function agentSecret(): string | null {
  const raw = (process.env.ITEM_SMITH_AGENT_SECRET || "").trim();
  // A short secret is worse than none, because it reads as configured.
  return raw.length >= 24 ? raw : null;
}

/** Is this the secret? Compared in constant time, so a wrong guess tells you nothing. */
export function isAgent(given: string | null | undefined): boolean {
  const want = agentSecret();
  if (!want || !given) return false;
  const a = Buffer.from(String(given));
  const b = Buffer.from(want);
  // timingSafeEqual throws on a length mismatch, which would itself leak the
  // length, so pad both sides to the same size first.
  const n = Math.max(a.length, b.length);
  const pa = Buffer.alloc(n), pb = Buffer.alloc(n);
  a.copy(pa); b.copy(pb);
  return timingSafeEqual(pa, pb) && a.length === b.length;
}

// --- is the computer awake? ------------------------------------------------------

/**
 * How long after its last word the computer is still considered awake.
 *
 * It polls every few seconds, so a gap this long means it has gone: the lid
 * is shut, the power is out, the process was killed. Generous enough to ride
 * out a slow network, short enough that a closed laptop doesn't make the
 * next question hang.
 */
export const AWAKE_MS = 45_000;

let lastSeen = 0;
let lastVersion = "";

/** The computer just spoke. */
export function seen(version?: string): void {
  lastSeen = Date.now();
  if (version) lastVersion = String(version).slice(0, 80);
}

/** Is the owner's computer there right now? */
export function pcAwake(now = Date.now()): boolean {
  return lastSeen > 0 && now - lastSeen < AWAKE_MS;
}

export function pcState(now = Date.now()): {
  awake: boolean; secondsSince: number | null; version: string | null; canLook: boolean;
} {
  return {
    awake: pcAwake(now),
    secondsSince: lastSeen ? Math.round((now - lastSeen) / 1000) : null,
    version: lastVersion || null,
    canLook: canLook(),
  };
}

/**
 * The first version of the program that can look at a picture.
 *
 * Before this one it only answered questions, so a copy from before then
 * is sent nothing about pictures: it would take the job, make nothing of
 * it, and report a failure, which reads as "my computer is broken" rather
 * than "my computer needs updating".
 *
 * 1.2 could receive the job but ran Claude with no tools and one turn,
 * having just told it to read each picture with its Read tool. So it
 * could not open a single file and failed all eight, every time.
 *
 * 1.3 can, so this is 1.3. Its one doubt — that it names pictures by
 * their Drive id and asks Claude to repeat that back — was never
 * actually shown to fail: every answer it sent was thrown away at the
 * door by a different bug before anything could match or not match. The
 * server matches those ids loosely now, which covers it either way.
 */
export const LOOKS_FROM = "1.3";

/**
 * The version of the program this server is handing out.
 *
 * Read from the file itself, so there is one place it is written down and
 * no chance of the server believing in a version it does not have.
 */
/**
 * The version to tell a computer about, which is not always the newest.
 *
 * An update is only offered to a copy that cannot do the job. 1.4
 * replaces itself and starts the new copy before it exits; 1.3 just
 * exits, and if it was started from the menu nothing is watching it, so
 * it never comes back. Telling a working computer to update itself
 * overnight is how somebody wakes up to one that is not connected, with
 * no idea why and nine hours gone.
 *
 * A copy that works is left alone. The newer one is still there to
 * download by hand whenever it suits.
 */
export function versionToOffer(theirs: string): string {
  const have = String(theirs || "");
  if (have && atLeast(have, LOOKS_FROM)) return have;
  return AGENT_VERSION;
}

export const AGENT_VERSION = (() => {
  try {
    const { readFileSync } = require("node:fs") as typeof import("node:fs");
    const path = require("node:path") as typeof import("node:path");
    const file = path.resolve(__dirname, "..", "tools", "item-smith-agent", "agent.mjs");
    return /^const VERSION = "([^"]+)"/m.exec(readFileSync(file, "utf8"))?.[1] ?? LOOKS_FROM;
  } catch {
    return LOOKS_FROM;
  }
})();

/** Does the computer that is connected know how to look at pictures? */
export function canLook(): boolean {
  if (!pcAwake()) return false;
  return atLeast(lastVersion, LOOKS_FROM);
}

/** "1.10" is after "1.2", so this compares numbers rather than text. */
export function atLeast(have: string, want: string): boolean {
  const parts = (v: string) => String(v || "0").split(".").map((n) => Number(n.replace(/[^0-9]/g, "")) || 0);
  const a = parts(have), b = parts(want);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0, y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return true;
}

/** For tests. */
export function forgetPc(): void { lastSeen = 0; lastVersion = ""; }

// --- which brain answers ---------------------------------------------------------

export type Brain = "pc" | "api";

/**
 * Where a question should go.
 *
 * The switch means what it says, both ways round, and that is the point
 * of it. On "pc" nothing ever reaches the API: not a turn, not a
 * caption, not a retry after the computer failed halfway. With the
 * computer asleep the answer is nobody, and the person is told their
 * computer is asleep.
 *
 * It used to fall through to the API, on the reasoning that an answer
 * from somewhere beats no answer. That reasoning is wrong when the
 * somewhere costs money: a bill nobody agreed to is worse than a turn
 * that waits, and the person who chose "my own computer" chose it for a
 * reason. Spending their money is theirs to ask for, and the switch is
 * how they ask.
 */
export function chooseBrain(prefer: Brain, pcOn: boolean, hasApi: boolean): Brain | null {
  if (prefer === "pc") return pcOn ? "pc" : null;
  // "api" still prefers the computer when it is there, because free beats
  // billed even when somebody has said they do not mind paying.
  if (pcOn) return "pc";
  return hasApi ? "api" : null;
}

// --- the queue -------------------------------------------------------------------

/** What the computer is asked. Two halves so the big static part can be a file, not an argument. */
export interface PcAsk {
  /** Everything the smith knows: the app, then this campaign. Becomes the system prompt. */
  system: string;
  /** The conversation and what the GM just said. Becomes the prompt. */
  ask: string;
  /**
   * Pictures to look at, for a job that is about looking rather than
   * building.
   *
   * Writing down what a picture shows needs a model that can see one, and
   * for a long while that meant the API, so looking at a library spent
   * real money while every conversation beside it was free. It does not
   * have to: Claude Code can open an image file. So the server hands the
   * bytes over, the computer writes them down, looks at them with the
   * subscription that is already paid for, and hands back the sentences.
   *
   * Small copies, a few tens of kilobytes each, never the originals.
   */
  pictures?: PcPicture[];
}

export interface PcPicture {
  /** Drive's id for it, which is what the caption is filed under. */
  id: string;
  /** jpeg, png, gif or webp: what to call the file written on the computer. */
  kind: string;
  /** The picture itself, base64, with no data: prefix. */
  data: string;
  /** Its filename and folder, which are a hint and nothing more. */
  name: string;
  folder: string;
}

/** What the computer hands back when it has been looking at pictures. */
export interface PcCaptions {
  captions: { id: string; caption: string }[];
}

/** What the computer hands back. The shapes match the API path's three tools exactly. */
export interface PcAnswer {
  reply: string;
  make: { template: string; type: string; name: string; values: { key: string; value: string }[]; note: string }[];
  /** Changes to sheets, waiting or in play. `on`: whose copy is meant. `every_copy`: every copy people carry too. */
  change: { id: string; on: string; every_copy: boolean; name: string; values: { key: string; value: string }[]; note: string }[];
  /** Sheets to put onto other sheets. The one thing that changes the campaign itself. */
  give: { sheet: string; to: string; qty: string; note: string }[];
  /** Rolls to change on any sheet: the die, how many, the bonus, the cost. */
  tune: { sheet: string; on: string; every_copy: boolean; roll: string; die: string; count: string; bonus: string; costs: { key: string; amount: string }[]; note: string }[];
  /** Pictures to find in the library and put on sheets. */
  picture: { sheet: string; looking_for: string; note: string }[];
  /** Sheets still waiting for review to throw away, when the GM says one is wrong. */
  scrap: { sheet: string; note: string }[];
  /** Buttons to take off a sheet that came with ones it shouldn't have. */
  strip: { sheet: string; on: string; every_copy: boolean; button: string; note: string }[];
  /**
   * What the pictures in a picture job show.
   *
   * This was missing, and it is the whole reason the library never got
   * captioned. A picture answer came back as nothing but captions, went
   * through the parser below looking for a reply and sheets and rolls,
   * matched none of them, and was failed as unreadable. Every fix before
   * this one was upstream of a door that was shut.
   */
  captions?: { id: string; caption: string }[];
}

interface Job {
  id: string;
  ask: PcAsk;
  /**
   * Somebody waiting for an answer, or the picture scan grinding away.
   *
   * The computer does one job at a time and the scan feeds it runs back
   * to back for hours, so without this a question lands behind a wall of
   * picture work and times out. One of these has a person sat in front
   * of it and the other does not.
   */
  kind: "talk" | "look";
  claimedAt: number | null;
  settle(err: Error | null, answer?: PcAnswer | PcCaptions): void;
  /** Re-arms the clock: being picked up buys the longer window, being ignored does not. */
  onClaim(): void;
}

/**
 * How long a job waits to be picked up before the server gives up on the
 * computer and uses the API instead.
 *
 * Short on purpose. The computer doesn't poll, it sits in claimWaiting with
 * the request held open, so a job reaches a connected computer in the time of
 * one network hop. Anything longer than that means it isn't listening: the
 * heartbeat said it was there a moment ago and since then the lid shut. So
 * this is a few seconds of benefit of the doubt, not a real wait — the person
 * is sitting watching a text box, and the API is right there.
 */
export const CLAIM_MS = 8_000;
/** How long the computer gets to think once it has taken a job. */
export const ANSWER_MS = 240_000;

let limits = { claimMs: CLAIM_MS, answerMs: ANSWER_MS };
/** The longest the computer may be left holding one request open. */
export const MAX_WAIT_MS = 55_000;
/** What it gets when it doesn't say. */
export const DEFAULT_WAIT_MS = 25_000;

/**
 * How long to hold this computer's request open, from what it asked for.
 *
 * A function with a test rather than one expression inline, because the
 * obvious inline version is `Number(raw) || DEFAULT`, and zero is falsy — so
 * the one caller that asks for an immediate answer, the check that runs
 * before anything is set up, is held for twenty-five seconds and times out.
 * Which is to say: every first run failed, on the one line nothing covered.
 */
export function waitMsFrom(raw: unknown): number {
  // Nothing said at all. Checked before Number(), which reads null and the
  // empty string as zero — the same trap one step along.
  if (raw === null || raw === undefined || raw === "") return DEFAULT_WAIT_MS;
  const n = Number(raw);
  if (!Number.isFinite(n)) return DEFAULT_WAIT_MS;
  return Math.min(Math.max(n, 0), MAX_WAIT_MS);
}

/** For tests, so a test of the giving-up path doesn't take eight seconds. */
export function useDeadlines(claimMs: number, answerMs: number): () => void {
  const was = limits;
  limits = { claimMs, answerMs };
  return () => { limits = was; };
}

const waiting: Job[] = [];
const working = new Map<string, Job>();
/** Computers sat waiting for something to do, so a job reaches one at once. */
const idle = new Set<() => void>();
const pokeIdle = () => { const all = Array.from(idle); idle.clear(); for (const f of all) f(); };

/** For tests. */
export function clearQueue(): void {
  for (const j of waiting.concat(Array.from(working.values()))) j.settle(new Error("cleared"));
  waiting.length = 0;
  working.clear();
  pokeIdle();
}

export const queueDepth = () => waiting.length + working.size;

/** Is somebody waiting on an answer, or having one worked on right now? */
export function talkWaiting(): boolean {
  return waiting.some((j) => j.kind === "talk")
    || Array.from(working.values()).some((j) => j.kind === "talk");
}

/** Is the computer part way through a run of pictures it cannot be taken off? */
const lookInFlight = () => Array.from(working.values()).some((j) => j.kind === "look");

/**
 * Room for a run of pictures to finish before a question gives up.
 *
 * A run is about eighteen seconds and cannot be called back, so without
 * this the question's claim window expires for a reason that has nothing
 * to do with whether the computer is there.
 */
const LOOK_GRACE_MS = 45_000;

/**
 * Put a question to the computer and wait for the answer.
 *
 * Rejects rather than hangs on every way this can go wrong — nobody picks it
 * up, it picks it up and dies, it answers with nonsense — because a rejection
 * is what lets the caller fall back to the API. A question that hangs is a
 * question nobody answers.
 */
export function ask(a: PcAsk, claimMs = limits.claimMs, answerMs = limits.answerMs): Promise<any> {
  return new Promise<any>((resolve, reject) => {
    const id = randomUUID();
    const kind: "talk" | "look" = a.pictures?.length ? "look" : "talk";
    let timer: ReturnType<typeof setTimeout>;
    let done = false;
    const job: Job = {
      id, ask: a, kind, claimedAt: null,
      onClaim() {
        clearTimeout(timer);
        timer = setTimeout(() => job.settle(new Error("Your computer took too long")), answerMs);
      },
      settle(err, answer) {
        if (done) return;
        done = true;
        clearTimeout(timer);
        const at = waiting.indexOf(job);
        if (at >= 0) waiting.splice(at, 1);
        working.delete(id);
        if (err) reject(err); else resolve(answer!);
      },
    };
    // Waiting out the run that is already on the computer is not the same
    // as the computer being away.
    const grace = kind === "talk" && lookInFlight() ? LOOK_GRACE_MS : 0;
    timer = setTimeout(() => job.settle(new Error("Your computer didn't pick that up")), claimMs + grace);
    // A question goes in front of the picture work, behind any question
    // already asked. The scan is in no hurry and the person is.
    if (kind === "talk") {
      const firstLook = waiting.findIndex((j) => j.kind === "look");
      if (firstLook >= 0) waiting.splice(firstLook, 0, job);
      else waiting.push(job);
    } else {
      waiting.push(job);
    }
    pokeIdle();
  });
}

/**
 * The computer asks for work and waits a while rather than asking again in a
 * second's time.
 *
 * Holding the request open costs the server nothing and saves the computer
 * from polling in a tight loop, and it means a job reaches it the instant it
 * is made instead of whenever the next poll happens to land. The wait itself
 * is the heartbeat: a computer sat here asking is a computer that is awake.
 */
export async function claimWaiting(ms: number): Promise<ReturnType<typeof claim>> {
  const now = claim();
  if (now) return now;
  await new Promise<void>((resolve) => {
    let wake: () => void;
    const timer = setTimeout(() => { idle.delete(wake); resolve(); }, Math.max(0, ms));
    wake = () => { clearTimeout(timer); resolve(); };
    idle.add(wake);
  });
  return claim();
}

/** The computer takes the oldest job, if there is one. */
export function claim(): { id: string; system: string; ask: string; pictures?: PcPicture[] } | null {
  seen();
  const job = waiting.shift();
  if (!job) return null;
  job.claimedAt = Date.now();
  working.set(job.id, job);
  job.onClaim();
  return {
    id: job.id, system: job.ask.system, ask: job.ask.ask,
    ...(job.ask.pictures?.length ? { pictures: job.ask.pictures } : {}),
  };
}

/** The computer has an answer. Unknown ids are ignored: the job has already timed out. */
export function finish(id: string, answer: PcAnswer | PcCaptions): boolean {
  seen();
  const job = working.get(id);
  if (!job) return false;
  job.settle(null, answer);
  return true;
}

/** The computer couldn't do it. */
export function fail(id: string, why: string): boolean {
  seen();
  const job = working.get(id);
  if (!job) return false;
  job.settle(new Error(String(why || "Your computer couldn't answer that").slice(0, 300)));
  return true;
}

// --- reading what the computer said ----------------------------------------------

/**
 * The JSON object in a block of text, however it was wrapped.
 *
 * Models fence their JSON, or say "here you go:" first, and a parse that
 * insists on neither is a parse that throws away a perfectly good answer.
 * Scans for the first balanced `{...}`, ignoring braces inside strings.
 */
export function jsonIn(text: string): unknown {
  const s = String(text ?? "");
  const start = s.indexOf("{");
  if (start < 0) return null;
  let depth = 0, inStr = false, esc = false;
  for (let i = start; i < s.length; i++) {
    const c = s[i];
    if (esc) { esc = false; continue; }
    if (c === "\\") { esc = true; continue; }
    if (c === '"') { inStr = !inStr; continue; }
    if (inStr) continue;
    if (c === "{") depth++;
    else if (c === "}" && --depth === 0) {
      try { return JSON.parse(s.slice(start, i + 1)); } catch { return null; }
    }
  }
  return null;
}

const pairs = (v: unknown): { key: string; value: string }[] => {
  if (!Array.isArray(v)) return [];
  return v
    .filter((p) => p && typeof p === "object")
    .map((p: any) => ({ key: String(p.key ?? ""), value: String(p.value ?? "") }))
    .filter((p) => p.key);
};

/**
 * An answer from the computer, made safe to act on.
 *
 * Everything is cut to shape here rather than trusted, because this is the
 * one place in the app where the text came from a process the server does not
 * run. Anything the shape doesn't allow is dropped; the sheets that survive
 * are still built by the server from a real template, so a bad answer costs a
 * wrong sheet in Waiting and nothing more.
 */
export function readAnswer(raw: unknown): PcAnswer | null {
  const o = (raw && typeof raw === "object" ? raw : jsonIn(String(raw ?? ""))) as any;
  if (!o || typeof o !== "object") return null;
  const make = (Array.isArray(o.make) ? o.make : [])
    .filter((s: any) => s && typeof s === "object")
    .slice(0, 25)
    .map((s: any) => ({
      template: String(s.template ?? "").slice(0, 200),
      name: String(s.name ?? "").slice(0, 200),
      values: pairs(s.values).slice(0, 100),
      note: String(s.note ?? "").slice(0, 300),
      // What it says it is making. The template name is the unreliable
      // half of the pair, so this is the one that decides.
      type: String(s.type ?? "").slice(0, 60),
    }))
    .filter((s: any) => s.template && s.name);
  // Whose copy is meant, and whether every copy is: on a change, a tune and a strip alike.
  const whose = (x: any) => ({
    on: String(x.on ?? "").slice(0, 200),
    every_copy: x.every_copy === true || /^(true|yes)$/i.test(String(x.every_copy ?? "").trim()),
  });
  const change = (Array.isArray(o.change) ? o.change : [])
    .filter((s: any) => s && typeof s === "object")
    .slice(0, 25)
    .map((s: any) => ({
      id: String(s.id ?? "").slice(0, 200),
      ...whose(s),
      name: String(s.name ?? "").slice(0, 200),
      values: pairs(s.values).slice(0, 100),
      note: String(s.note ?? "").slice(0, 300),
    }))
    .filter((s: any) => s.id);
  const give = (Array.isArray(o.give) ? o.give : [])
    .filter((g: any) => g && typeof g === "object")
    .slice(0, 25)
    .map((g: any) => ({
      sheet: String(g.sheet ?? "").slice(0, 200),
      to: String(g.to ?? "").slice(0, 200),
      qty: String(g.qty ?? "1").slice(0, 10),
      note: String(g.note ?? "").slice(0, 300),
    }))
    // Both halves or nothing: a gift missing either end names no action at all.
    .filter((g: any) => g.sheet && g.to);
  const tune = (Array.isArray(o.tune) ? o.tune : [])
    .filter((t: any) => t && typeof t === "object")
    .slice(0, 25)
    .map((t: any) => ({
      sheet: String(t.sheet ?? "").slice(0, 200),
      ...whose(t),
      roll: String(t.roll ?? "").slice(0, 80),
      die: String(t.die ?? "").slice(0, 10),
      count: String(t.count ?? "").slice(0, 10),
      bonus: String(t.bonus ?? "").slice(0, 60),
      costs: (Array.isArray(t.costs) ? t.costs : [])
        .filter((c: any) => c && typeof c === "object")
        .slice(0, 8)
        .map((c: any) => ({ key: String(c.key ?? "").slice(0, 60), amount: String(c.amount ?? "").slice(0, 10) })),
      note: String(t.note ?? "").slice(0, 300),
    }))
    // Both halves or nothing: a tuning without a sheet and a roll names nothing.
    .filter((t: any) => t.sheet && t.roll);
  const picture = (Array.isArray(o.picture) ? o.picture : [])
    .filter((w: any) => w && typeof w === "object")
    .slice(0, 25)
    .map((w: any) => ({
      sheet: String(w.sheet ?? "").slice(0, 200),
      looking_for: String(w.looking_for ?? "").slice(0, 200),
      note: String(w.note ?? "").slice(0, 300),
    }))
    // Both halves or nothing: a sheet with nothing to look for names no search.
    .filter((w: any) => w.sheet && w.looking_for);
  const scrap = (Array.isArray(o.scrap) ? o.scrap : [])
    .filter((x: any) => x && typeof x === "object")
    .slice(0, 50)
    .map((x: any) => ({
      sheet: String(x.sheet ?? "").slice(0, 200),
      note: String(x.note ?? "").slice(0, 300),
    }))
    // Nothing named is nothing to throw away, and guessing is the one thing
    // that must not happen here.
    .filter((x: any) => x.sheet);
  const strip = (Array.isArray(o.strip) ? o.strip : [])
    .filter((x: any) => x && typeof x === "object")
    .slice(0, 25)
    .map((x: any) => ({
      sheet: String(x.sheet ?? "").slice(0, 200),
      ...whose(x),
      button: String(x.button ?? "").slice(0, 80),
      note: String(x.note ?? "").slice(0, 300),
    }))
    // Both halves or nothing: a sheet with no button named takes nothing off.
    .filter((x: any) => x.sheet && x.button);
  // What the pictures show, for a picture job. A whole answer on its own:
  // nothing else comes back with it and nothing else needs to.
  const captions = (Array.isArray(o.captions) ? o.captions : [])
    .filter((c: any) => c && typeof c === "object")
    .slice(0, 64)
    .map((c: any) => ({
      id: String(c.id ?? "").slice(0, 200),
      caption: String(c.caption ?? "").slice(0, 600),
    }))
    .filter((c: any) => c.id && c.caption);
  const reply = String(o.reply ?? "").slice(0, 8000);
  // A reply with nothing in it and nothing to do is not an answer.
  if (!reply && !make.length && !change.length && !give.length && !tune.length
      && !picture.length && !scrap.length && !strip.length && !captions.length) return null;
  return { reply, make, change, give, tune, picture, scrap, strip, captions };
}

/**
 * Ask the computer what some pictures show.
 *
 * The same queue as everything else, so it needs no second way in and no
 * second thing to be connected. Longer to answer than a conversation,
 * because it is a dozen pictures rather than one question, and it is
 * allowed to come back with fewer than it was given: a picture the model
 * would not describe is one picture without a caption, not a failed pass.
 */
export async function look(pictures: PcPicture[], answerMs = 180_000): Promise<Map<string, string>> {
  const out = new Map<string, string>();
  if (!pictures.length) return out;
  const answer = await ask({ system: LOOK_SYSTEM, ask: LOOK_ASK, pictures }, limits.claimMs, answerMs);
  const list = Array.isArray(answer?.captions) ? answer.captions : [];
  for (const c of list) {
    const id = String(c?.id ?? "").trim();
    const caption = String(c?.caption ?? "").trim();
    if (id && caption) out.set(id, caption.slice(0, 400));
  }
  return out;
}

/** What the computer is told it is doing when it is looking rather than building. */
export const LOOK_SYSTEM = `You write one short sentence saying what a picture shows, for somebody searching a tabletop RPG art library.

Name the thing plainly first ("a spear", "a leather bracer", "a glass vial of red liquid"), then two or three words on its look: material, colour, style. Then any other words somebody might search for it by.

No preamble, no "this image shows", no markdown. One sentence each, under 30 words. If it is not of anything in particular, say what it looks like anyway.`;

export const LOOK_ASK = `Look at every picture in this folder and say what each one shows.

Read each file with your Read tool. The filename before the extension is the picture's id.

Answer with ONE JSON object and nothing else, no markdown fence:

{ "captions": [ { "id": "the filename without its extension", "caption": "one sentence" } ] }

One entry per picture you managed to look at. Leave out any you could not.`;

// --- the owner's preference ------------------------------------------------------

const poolOf = async () => (await import("./db")).pool;

/** Which brain the owner would rather use. Stored once per owner, not per campaign. */
export async function preferred(ownerEmail: string): Promise<Brain> {
  try {
    const { rows } = await (await poolOf()).query(
      `SELECT prefer FROM item_smith_prefs WHERE owner_email = $1`, [ownerEmail.toLowerCase()],
    );
    return rows[0]?.prefer === "api" ? "api" : "pc";
  } catch (e: any) {
    console.error("Item smith: couldn't read the brain preference:", e?.message || e);
    return "pc";
  }
}

/**
 * Has the owner stopped the picture scan?
 *
 * Kept with the brain preference because it is the same kind of fact: it
 * is about the owner's computer, not about a campaign, and there is one
 * owner.
 */
export async function scanPaused(ownerEmail: string): Promise<boolean> {
  try {
    const { rows } = await (await poolOf()).query(
      `SELECT scan_paused FROM item_smith_prefs WHERE owner_email = $1`, [ownerEmail.toLowerCase()],
    );
    return rows[0]?.scan_paused === true;
  } catch (e: any) {
    console.error("Item smith: couldn't read whether scanning is paused:", e?.message || e);
    return false;
  }
}

export async function setScanPaused(ownerEmail: string, on: boolean): Promise<void> {
  await (await poolOf()).query(
    `INSERT INTO item_smith_prefs (owner_email, prefer, scan_paused, updated_at) VALUES ($1, 'pc', $2, now())
     ON CONFLICT (owner_email) DO UPDATE SET scan_paused = EXCLUDED.scan_paused, updated_at = now()`,
    [ownerEmail.toLowerCase(), !!on],
  );
}

export async function setPreferred(ownerEmail: string, prefer: Brain): Promise<void> {
  await (await poolOf()).query(
    `INSERT INTO item_smith_prefs (owner_email, prefer, updated_at) VALUES ($1, $2, now())
     ON CONFLICT (owner_email) DO UPDATE SET prefer = EXCLUDED.prefer, updated_at = now()`,
    [ownerEmail.toLowerCase(), prefer === "api" ? "api" : "pc"],
  );
}
