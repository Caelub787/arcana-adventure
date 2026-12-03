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
import { mkdtempSync, writeFileSync, chmodSync, rmSync, mkdirSync, existsSync, readFileSync as read } from "node:fs";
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

/**
 * A sandbox that stands in for the whole machine.
 *
 * The agent installs itself into the operating system's own folders and
 * writes to the one that starts things at log in, so a test of it has to put
 * both somewhere it can look at afterwards and throw away.
 */
function machine() {
  const dir = mkdtempSync(join(tmpdir(), "smith-"));
  const env = {
    ...process.env,
    XDG_DATA_HOME: join(dir, "data"),
    XDG_CONFIG_HOME: join(dir, "config"),
    HOME: dir,
    ARCANA_URL: "", ITEM_SMITH_AGENT_SECRET: "",
  };
  // Where the agent will decide it lives, on this platform.
  const installed = join(dir, "data", "arcana-ai");
  return { dir, env, installed, agent: join(dir, "agent.mjs") };
}

/** Put the agent on the fake machine, already set up. */
function alreadySetUp(m, claudeBin) {
  mkdirSync(m.installed, { recursive: true });
  writeFileSync(join(m.installed, "config.json"), JSON.stringify({
    url: `http://localhost:${port}`, secret: SECRET, claudeBin, thinkMs: 20_000,
  }), "utf8");
  writeFileSync(m.agent, require$(join(HERE, "agent.mjs")), "utf8");
  writeFileSync(join(m.installed, "arcana-ai.mjs"), require$(join(HERE, "agent.mjs")), "utf8");
}

function run(m, args, { input = "" } = {}) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [m.agent, ...args], { cwd: m.dir, env: m.env });
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("close", (code) => resolve({ code, out, err }));
    child.stdin.end(input);
  });
}

/** Run the real agent once against the stand-ins. */
function runAgent(dir, claudeBin, extra = []) {
  const m = { dir, env: { ...process.env, XDG_DATA_HOME: join(dir, "data"), XDG_CONFIG_HOME: join(dir, "config"), HOME: dir }, installed: join(dir, "data", "arcana-ai"), agent: join(dir, "agent.mjs") };
  alreadySetUp(m, claudeBin);
  return run(m, ["--once", ...extra]);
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

describe("the one double-click that sets it all up", () => {
  /**
   * A claude that only answers the two checks, which is all setup needs.
   *
   * Pointed at through CLAUDE_BIN rather than the PATH, because this machine
   * has a real `claude` on it and the checks would find that instead.
   */
  const checkableClaude = (m, { how = "claude.ai", loggedIn = true } = {}) => {
    const dir = m.dir;
    const js = join(dir, "check-claude.mjs");
    writeFileSync(js, `const a = process.argv.slice(2);
if (a[0] === "--version") { console.log("2.1.400 (fake)"); process.exit(0); }
console.log(JSON.stringify({ authMethod: ${JSON.stringify(how)} })); process.exit(${loggedIn ? 0 : 1});`, "utf8");
    const sh = join(dir, "claude");
    writeFileSync(sh, `#!/bin/sh\nexec "${process.execPath}" "${js}" "$@"\n`, "utf8");
    chmodSync(sh, 0o755);
    m.env.CLAUDE_BIN = sh;
    return sh;
  };

  /** Stop whatever the setup left running, so a test doesn't leak a process. */
  const cleanUp = (m) => {
    try {
      const pid = Number(read(join(m.installed, "running.pid"), "utf8").trim());
      if (pid) process.kill(pid);
    } catch { /* nothing running */ }
    rmSync(m.dir, { recursive: true, force: true });
  };

  it("asks for one thing only, when the app wrote the address in for you", async () => {
    // The claim the app makes to the person: paste the secret, that's it. The
    // address is written into the download by the server, so there is nothing
    // else to type and nothing else to get wrong.
    const m = machine();
    try {
      const baked = require$(join(HERE, "agent.mjs"))
        .replace('const BAKED_URL = "";', `const BAKED_URL = "http://localhost:${port}";`);
      writeFileSync(m.agent, baked, "utf8");
      checkableClaude(m);
      // One line of input: the secret. Nothing else.
      const r = await run(m, ["--setup"], { input: `${SECRET}\n` });
      expect(r.code, r.err).toBe(0);
      expect(r.out).not.toMatch(/Arcana address/);
      expect(r.out).toContain(`Your Arcana: http://localhost:${port}`);
      expect(JSON.parse(read(join(m.installed, "config.json"), "utf8")).url).toBe(`http://localhost:${port}`);
      expect(r.out).toMatch(/Running now/);
    } finally { cleanUp(m); }
  }, 40_000);

  it("installs itself, saves the settings, sets itself to start at log in, and runs", async () => {
    // The whole point of the rewrite. Everything a person used to have to do
    // by hand — a folder, a config file, an autostart entry, starting it —
    // happens here, from one secret pasted in.
    const m = machine();
    try {
      writeFileSync(m.agent, require$(join(HERE, "agent.mjs")), "utf8");
      const bin = checkableClaude(m);
      // Address, then secret, then Enter to close. The repo copy has no
      // address baked in, so it asks for both.
      const r = await run(m, ["--setup"], { input: `http://localhost:${port}\n${SECRET}\n\n` });

      expect(r.code, r.err).toBe(0);
      // Copied itself out of wherever it was downloaded to.
      expect(existsSync(join(m.installed, "arcana-ai.mjs"))).toBe(true);
      // Wrote its own settings, with the address and secret it was given.
      const cfg = JSON.parse(read(join(m.installed, "config.json"), "utf8"));
      expect(cfg.url).toBe(`http://localhost:${port}`);
      expect(cfg.secret).toBe(SECRET);
      // Asked the operating system to start it at log in.
      const unit = join(m.dir, "config", "systemd", "user", "arcana-item-smith.service");
      expect(existsSync(unit), "should have written a startup entry").toBe(true);
      expect(read(unit, "utf8")).toContain("--service");
      expect(read(unit, "utf8")).toContain("Restart=always");
      // And started, right now, without being asked twice.
      const pid = Number(read(join(m.installed, "running.pid"), "utf8").trim());
      expect(pid).toBeGreaterThan(0);
      expect(() => process.kill(pid, 0)).not.toThrow();
      expect(r.out).toMatch(/Running now/);
      // And left a way back to the menu in the folder it installed into,
      // because the line above it says the downloads can be deleted.
      const panel = join(m.installed, "arcana-ai.sh");
      expect(existsSync(panel), "should leave a control panel behind").toBe(true);
      expect(read(panel, "utf8")).toContain(join(m.installed, "arcana-ai.mjs"));
      expect(r.out).toContain(panel);
      void bin;
    } finally { cleanUp(m); }
  }, 40_000);

  it("changes nothing at all when a check fails", async () => {
    // Half-installed is the worst outcome: it looks set up and never works.
    const m = machine();
    try {
      writeFileSync(m.agent, require$(join(HERE, "agent.mjs")), "utf8");
      checkableClaude(m, { loggedIn: false });
      const r = await run(m, ["--setup"], { input: `http://localhost:${port}\n${SECRET}\n\n` });
      expect(r.code).toBe(1);
      expect(r.err).toMatch(/Nothing was changed/);
      expect(existsSync(join(m.installed, "config.json"))).toBe(false);
      expect(existsSync(join(m.dir, "config", "systemd", "user", "arcana-item-smith.service"))).toBe(false);
    } finally { cleanUp(m); }
  }, 40_000);

  it("refuses a plain http address, so the secret can't go out in the clear", async () => {
    const m = machine();
    try {
      writeFileSync(m.agent, require$(join(HERE, "agent.mjs")), "utf8");
      const r = await run(m, ["--setup"], { input: `http://example.com\n${SECRET}\n\n` });
      expect(r.code).toBe(1);
      expect(r.err).toContain("https://");
    } finally { cleanUp(m); }
  }, 20_000);

  it("says plainly when claude isn't installed, rather than half-working", async () => {
    const m = machine();
    try {
      writeFileSync(m.agent, require$(join(HERE, "agent.mjs")), "utf8");
      // No claude on this fake machine at all.
      m.env.CLAUDE_BIN = join(m.dir, "there-is-no-claude-here");
      const r = await run(m, ["--setup"], { input: `http://localhost:${port}\n${SECRET}\n\n` });
      expect(r.out).toMatch(/XX {2}Claude Code/);
      expect(r.out).toMatch(/Install Claude Code/);
      expect(r.code).toBe(1);
    } finally { cleanUp(m); }
  }, 20_000);

  it("warns when claude would bill an API key instead of the subscription", async () => {
    // The one way this can silently cost money, so it gets said out loud.
    const m = machine();
    try {
      writeFileSync(m.agent, require$(join(HERE, "agent.mjs")), "utf8");
      checkableClaude(m, { how: "api_key" });
      const r = await run(m, ["--setup"], { input: `http://localhost:${port}\n${SECRET}\n\n` });
      expect(r.out).toMatch(/not your subscription/);
      expect(r.out).toMatch(/bills tokens/);
    } finally { cleanUp(m); }
  }, 40_000);

  it("offers to stop, start or remove it the second time it is run", async () => {
    const m = machine();
    try {
      alreadySetUp(m, checkableClaude(m));
      const r = await run(m, [], { input: "6\n\n" });
      expect(r.code, r.err).toBe(0);
      expect(r.out).toMatch(/already set up/);
      expect(r.out).toMatch(/Remove it from this computer/);
    } finally { cleanUp(m); }
  }, 20_000);

  it("takes itself off the computer when asked, and says the API takes over", async () => {
    const m = machine();
    try {
      alreadySetUp(m, checkableClaude(m));
      mkdirSync(join(m.dir, "config", "systemd", "user"), { recursive: true });
      writeFileSync(join(m.dir, "config", "systemd", "user", "arcana-item-smith.service"), "x", "utf8");
      const r = await run(m, ["5"], { input: "5\n\n" });
      expect(existsSync(join(m.dir, "config", "systemd", "user", "arcana-item-smith.service"))).toBe(false);
      expect(existsSync(join(m.installed, "config.json"))).toBe(false);
      expect(r.out).toMatch(/use the API/);
    } finally { cleanUp(m); }
  }, 20_000);

  it("says it isn't set up rather than running with nothing", async () => {
    const m = machine();
    try {
      writeFileSync(m.agent, require$(join(HERE, "agent.mjs")), "utf8");
      const r = await run(m, ["--check"], { input: "\n" });
      expect(r.code).toBe(1);
      expect(r.err).toMatch(/Not set up/);
    } finally { cleanUp(m); }
  }, 20_000);
});
