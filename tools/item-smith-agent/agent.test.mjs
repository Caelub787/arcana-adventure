/**
 * The loop that runs on the owner's computer, end to end.
 *
 * This is the one piece of the feature that runs somewhere I cannot see, on a
 * machine with a different operating system and whichever version of Claude
 * Code happens to be installed. So it is tested against a stand-in server and
 * a stand-in `claude`: the loop, the parsing, the fallback when a flag isn't
 * recognised, and the "tell the server it failed" path that lets the app fall
 * back to the API instead of leaving somebody watching a spinner.
 */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, writeFileSync, chmodSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { textOfRun, jsonIn } from "./agent.mjs";

const HERE = dirname(fileURLToPath(import.meta.url));
const SECRET = "a-secret-long-enough-to-be-real-0001";

// --- a stand-in server ----------------------------------------------------------

let server, port, handed, answers, claims;

const body = (req) => new Promise((res) => { let b = ""; req.on("data", (d) => { b += d; }); req.on("end", () => res(b ? JSON.parse(b) : {})); });

beforeAll(async () => {
  handed = [];
  answers = [];
  claims = 0;
  server = createServer(async (req, res) => {
    const auth = req.headers.authorization || "";
    if (auth !== `Bearer ${SECRET}`) { res.writeHead(404).end("{}"); return; }
    const b = await body(req);
    res.setHeader("content-type", "application/json");
    if (req.url === "/api/ca/item-smith/agent/claim") {
      claims++;
      // The preflight asks with waitMs 0 and must get nothing back.
      const job = b.waitMs === 0 ? null : handed.shift() ?? null;
      res.end(JSON.stringify({ job }));
      return;
    }
    if (req.url === "/api/ca/item-smith/agent/answer") {
      answers.push(b);
      res.end(JSON.stringify({ taken: true }));
      return;
    }
    res.writeHead(404).end("{}");
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  port = server.address().port;
});

afterAll(() => new Promise((r) => server.close(r)));

// --- a stand-in claude ----------------------------------------------------------

/**
 * A fake `claude` that behaves how the real one documents itself: answers
 * `--version` and `auth status`, reads the prompt from stdin, and prints a
 * `--output-format json` envelope with the text under `result`.
 */
function fakeClaude(dir, { reply = "{\"reply\":\"here you go\",\"make\":[],\"change\":[]}", rejectFlag = null, exitCode = 0, wrap = true } = {}) {
  const js = join(dir, "fake-claude.mjs");
  writeFileSync(js, `
import { readFileSync } from "node:fs";
const args = process.argv.slice(2);
if (args[0] === "--version") { console.log("2.1.400 (fake)"); process.exit(0); }
if (args[0] === "auth" && args[1] === "status") { console.log(JSON.stringify({ authMethod: "claude.ai" })); process.exit(0); }
const bad = ${JSON.stringify(rejectFlag)};
if (bad && args.includes(bad)) { console.error("error: unknown option '" + bad + "'"); process.exit(2); }
// Proves the system prompt arrived as a file, and that the ask arrived on stdin.
const sys = readFileSync("system.txt", "utf8");
let ask = ""; try { ask = readFileSync(0, "utf8"); } catch {}
if (!sys.includes("KNOWLEDGE-MARKER")) { console.error("no system prompt"); process.exit(3); }
if (!ask.includes("ASK-MARKER")) { console.error("no prompt on stdin"); process.exit(4); }
if (process.env.ANTHROPIC_API_KEY) { console.error("an api key reached the child"); process.exit(5); }
const out = ${JSON.stringify(reply)};
console.log(${wrap} ? JSON.stringify({ type: "result", subtype: "success", is_error: false, result: out, session_id: "s1", total_cost_usd: 0 }) : out);
process.exit(${exitCode});
`, "utf8");
  const sh = join(dir, "claude");
  writeFileSync(sh, `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`, "utf8");
  chmodSync(sh, 0o755);
  return sh;
}

/** Run the real agent once against the stand-ins. */
function runAgent(dir, claudeBin, extra = []) {
  writeFileSync(join(dir, "config.json"), JSON.stringify({
    url: `http://localhost:${port}`, secret: SECRET, claudeBin, thinkMs: 20_000,
  }), "utf8");
  // config.json has to sit next to the agent, so the agent is copied in.
  const agent = join(dir, "agent.mjs");
  writeFileSync(agent, require$(join(HERE, "agent.mjs")), "utf8");
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [agent, "--once", ...extra], { cwd: dir });
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("close", (code) => resolve({ code, out, err }));
  });
}
import { readFileSync } from "node:fs";
const require$ = (p) => readFileSync(p, "utf8");

const job = (id) => ({ id, system: "KNOWLEDGE-MARKER: how the app works", ask: "ASK-MARKER: make me a sword" });

// --- the tests ------------------------------------------------------------------

describe("reading what the CLI said", () => {
  it("takes the text out of the json envelope", () => {
    expect(textOfRun(JSON.stringify({ type: "result", result: "hello" }))).toBe("hello");
  });

  it("falls back to the raw output when there is no envelope", () => {
    // An older CLI, or plain --output-format text.
    expect(textOfRun("just the words")).toBe("just the words");
  });

  it("keeps an answer that arrived without an envelope round it", () => {
    const bare = '{"reply":"hi","make":[]}';
    expect(jsonIn(textOfRun(bare))).toEqual({ reply: "hi", make: [] });
  });

  it("finds the json inside a fence and a preamble", () => {
    const messy = 'Sure, here you go:\n```json\n{"reply":"done","make":[]}\n```\nhope that helps';
    expect(jsonIn(messy)).toEqual({ reply: "done", make: [] });
  });

  it("isn't fooled by a brace inside a string", () => {
    expect(jsonIn('{"reply":"use { and } carefully","make":[]}')).toEqual({ reply: "use { and } carefully", make: [] });
  });

  it("says nothing rather than guessing at broken json", () => {
    for (const bad of ["", "no json here", "{ not json", "{]"]) expect(jsonIn(bad)).toBe(null);
  });
});

describe("one turn, end to end", () => {
  it("takes a job, runs claude, and posts the answer back", async () => {
    const dir = mkdtempSync(join(tmpdir(), "smith-"));
    try {
      const bin = fakeClaude(dir, { reply: '{"reply":"made it","make":[{"template":"Weapon","name":"Sword","values":[{"key":"damage_bonus","value":"2"}],"note":"a sword"}],"change":[]}' });
      handed.push(job("j1"));
      const r = await runAgent(dir, bin);
      expect(r.code, r.err).toBe(0);
      const sent = answers.find((a) => a.id === "j1");
      expect(sent).toBeTruthy();
      expect(sent.answer.reply).toBe("made it");
      expect(sent.answer.make[0].name).toBe("Sword");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 30_000);

  it("tells the server it failed, so the app can fall back to the API", async () => {
    // The whole reason this reports a failure instead of going quiet: a
    // silent computer leaves somebody watching a spinner forever.
    const dir = mkdtempSync(join(tmpdir(), "smith-"));
    try {
      const bin = fakeClaude(dir, { reply: "I'd rather not answer in JSON thanks" });
      handed.push(job("j2"));
      const r = await runAgent(dir, bin);
      expect(r.code, r.err).toBe(0);
      const sent = answers.find((a) => a.id === "j2");
      expect(sent.error).toBeTruthy();
      expect(sent.answer).toBeUndefined();
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 30_000);

  it("tries again without the optional flags when the CLI doesn't know one", async () => {
    // His Claude Code may be older than the flags I'd like to pass. Dropping
    // them and retrying beats telling him to upgrade.
    const dir = mkdtempSync(join(tmpdir(), "smith-"));
    try {
      const bin = fakeClaude(dir, { rejectFlag: "--strict-mcp-config" });
      handed.push(job("j3"));
      const r = await runAgent(dir, bin);
      expect(r.code, r.err).toBe(0);
      expect(r.out).toContain("optional flags");
      expect(answers.find((a) => a.id === "j3").answer.reply).toBe("here you go");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 30_000);
});

describe("refusing to start when something is wrong", () => {
  const start = (dir, args) => new Promise((resolve) => {
    const agent = join(dir, "agent.mjs");
    writeFileSync(agent, require$(join(HERE, "agent.mjs")), "utf8");
    const child = spawn(process.execPath, [agent, "--check", ...args], { cwd: dir, env: { ...process.env, ARCANA_URL: "", ITEM_SMITH_AGENT_SECRET: "" } });
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("close", (code) => resolve({ code, out, err }));
  });

  it("says what is missing rather than failing obscurely later", async () => {
    const dir = mkdtempSync(join(tmpdir(), "smith-"));
    try {
      const r = await start(dir, []);
      expect(r.code).toBe(1);
      expect(r.err).toContain("config.json");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 20_000);

  it("refuses a plain http address, so the secret can't go out in the clear", async () => {
    const dir = mkdtempSync(join(tmpdir(), "smith-"));
    try {
      writeFileSync(join(dir, "config.json"), JSON.stringify({ url: "http://example.com", secret: SECRET }), "utf8");
      const r = await start(dir, []);
      expect(r.code).toBe(1);
      expect(r.err).toContain("https://");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 20_000);

  it("says plainly when claude isn't installed", async () => {
    const dir = mkdtempSync(join(tmpdir(), "smith-"));
    try {
      writeFileSync(join(dir, "config.json"), JSON.stringify({ url: `http://localhost:${port}`, secret: SECRET, claudeBin: join(dir, "not-here") }), "utf8");
      const r = await start(dir, []);
      expect(r.code).toBe(1);
      expect(r.err).toMatch(/Install Claude Code/);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 20_000);

  it("says plainly when claude isn't logged in", async () => {
    const dir = mkdtempSync(join(tmpdir(), "smith-"));
    try {
      const js = join(dir, "no-login.mjs");
      writeFileSync(js, `const a = process.argv.slice(2);
if (a[0] === "--version") { console.log("2.1.400"); process.exit(0); }
console.log(JSON.stringify({ authMethod: "none" })); process.exit(1);`, "utf8");
      const sh = join(dir, "claude");
      writeFileSync(sh, `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`, "utf8");
      chmodSync(sh, 0o755);
      writeFileSync(join(dir, "config.json"), JSON.stringify({ url: `http://localhost:${port}`, secret: SECRET, claudeBin: sh }), "utf8");
      const r = await start(dir, []);
      expect(r.code).toBe(1);
      expect(r.err).toContain("auth login");
    } finally { rmSync(dir, { recursive: true, force: true }); }
  }, 20_000);
});
