#!/usr/bin/env node
/**
 * The item smith, thinking on your own computer.
 *
 * What this is
 * ------------
 * A small loop. It asks your Arcana server "anything for me?", and when there
 * is, it hands the question to the `claude` command you are already logged
 * into, then posts the answer back. That is the whole program.
 *
 * It only ever makes outbound requests. Nothing listens, no port is opened,
 * and your router never needs touching — which is the point: an inbound hole
 * into your house is a far worse thing to own than a few cents of tokens.
 *
 * It never touches your campaign either. It is handed a block of text and
 * asked what it thinks; the server builds every sheet itself, from a real
 * template, into the review folder. So the worst a bad answer can do is put a
 * wrong sheet in Waiting, which is what Waiting is for.
 *
 * Setting it up
 * -------------
 * See README.md next to this file. Two things in a config file, one command to
 * run, and you're done.
 *
 * Why it strips two environment variables
 * ---------------------------------------
 * `claude -p` uses ANTHROPIC_API_KEY whenever one is set, in preference to
 * your subscription login. That is the opposite of what this program is for,
 * so both key variables are removed from the command's environment before it
 * runs. If you have a key set for something else on this machine, it stays
 * set for everything else; it just doesn't reach here.
 */
import { spawn } from "node:child_process";
import { readFileSync, writeFileSync, mkdirSync, existsSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";

const HERE = dirname(fileURLToPath(import.meta.url));
const WORK = join(HERE, ".work");
const VERSION = "1.0";

// --- what to talk to ------------------------------------------------------------

/**
 * Settings, from the config file next to this script or from the environment.
 *
 * The file is the documented way because a secret on a command line shows up
 * in the list of running processes, where anything on the machine can read it.
 */
function settings() {
  let file = {};
  const path = join(HERE, "config.json");
  if (existsSync(path)) {
    try { file = JSON.parse(readFileSync(path, "utf8")); }
    catch (e) { die(`config.json isn't valid JSON: ${e.message}`); }
  }
  const url = String(file.url || process.env.ARCANA_URL || "").trim().replace(/\/+$/, "");
  const secret = String(file.secret || process.env.ITEM_SMITH_AGENT_SECRET || "").trim();
  if (!url) die("No server address. Put {\"url\": \"https://your-app.onrender.com\", \"secret\": \"...\"} in config.json next to this file.");
  if (!/^https:\/\//i.test(url) && !/^http:\/\/localhost/i.test(url)) {
    die(`The address must start with https:// (got "${url}"). Plain http would send your secret in the clear.`);
  }
  if (!secret) die("No secret. Put the same value you set for ITEM_SMITH_AGENT_SECRET on the server into config.json.");
  return {
    url, secret,
    claudeBin: String(file.claudeBin || process.env.CLAUDE_BIN || "claude"),
    model: String(file.model || process.env.ITEM_SMITH_PC_MODEL || "").trim(),
    /** How long one question may take before it is given up on. Under the server's own limit. */
    thinkMs: Number(file.thinkMs) > 0 ? Number(file.thinkMs) : 180_000,
  };
}

const die = (msg) => { console.error(`\n  ${msg}\n`); process.exit(1); };
const now = () => new Date().toLocaleTimeString();
const say = (msg) => console.log(`  ${now()}  ${msg}`);

// --- running claude -------------------------------------------------------------

/**
 * One argument, safe to hand to the Windows shell.
 *
 * Windows needs `shell: true` to run `claude.cmd` at all, and a shell means
 * quoting is this program's job. Everything else runs the command directly,
 * where it isn't.
 */
const win = process.platform === "win32";
const quoted = (arg) => `"${String(arg).replace(/"/g, '""')}"`;

/** Flags that aren't on every version of the CLI, dropped if it says it doesn't know one. */
const NICE_TO_HAVE = ["--tools", "", "--disallowedTools", "mcp__*", "--strict-mcp-config", "--max-turns", "1"];

function runClaude(cfg, system, ask, { minimal = false } = {}) {
  mkdirSync(WORK, { recursive: true });
  // Written as a file and passed by a relative name: the knowledge block is
  // thousands of words (too long for a command line on Windows) and a
  // relative name sidesteps every question about spaces in the path.
  writeFileSync(join(WORK, "system.txt"), system, "utf8");

  const args = ["-p", "--output-format", "json", "--system-prompt-file", "system.txt"];
  if (!minimal) args.push(...NICE_TO_HAVE);
  if (cfg.model) args.push("--model", cfg.model);

  // The two variables that would make `claude -p` bill an API key instead of
  // using the login. Everything else on the machine is left alone.
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  delete env.ANTHROPIC_BASE_URL;

  const child = win
    ? spawn([cfg.claudeBin, ...args].map(quoted).join(" "), { cwd: WORK, env, shell: true })
    : spawn(cfg.claudeBin, args, { cwd: WORK, env });

  return new Promise((resolve) => {
    let out = "", err = "", killed = false;
    const timer = setTimeout(() => { killed = true; child.kill("SIGTERM"); }, cfg.thinkMs);
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("error", (e) => { clearTimeout(timer); resolve({ ok: false, err: `couldn't start ${cfg.claudeBin}: ${e.message}`, out, code: null }); });
    child.on("close", (code) => {
      clearTimeout(timer);
      if (killed) return resolve({ ok: false, err: `gave up after ${Math.round(cfg.thinkMs / 1000)}s`, out, code });
      resolve({ ok: code === 0, err: err.trim(), out, code });
    });
    child.stdin.on("error", () => {});
    child.stdin.end(ask, "utf8");
  });
}

/** Does this failure look like "I don't know that flag"? */
const unknownFlag = (err) => /unknown (option|argument|flag)|unrecognized|did you mean/i.test(String(err));

/**
 * What the CLI said, dug out of whatever it wrapped it in.
 *
 * `--output-format json` prints an envelope with the text under `result`, but
 * a failure inside the run is printed as the result too, and an older version
 * may not wrap it at all. So: try the envelope, fall back to the raw output,
 * and let the caller work out whether what's inside is an answer.
 */
export function textOfRun(stdout) {
  const raw = String(stdout ?? "").trim();
  if (!raw) return "";
  try {
    const env = JSON.parse(raw);
    if (env && typeof env === "object") {
      if (typeof env.result === "string") return env.result;
      // Already the answer itself rather than an envelope around one.
      if (typeof env.reply === "string" || Array.isArray(env.make)) return raw;
    }
  } catch { /* not JSON: the plain text output */ }
  return raw;
}

/** The first balanced JSON object in a block of text, fences and preamble and all. */
export function jsonIn(text) {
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

// --- talking to the server ------------------------------------------------------

async function post(cfg, path, body, timeoutMs) {
  const stop = AbortSignal.timeout(timeoutMs);
  const res = await fetch(`${cfg.url}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${cfg.secret}` },
    body: JSON.stringify(body),
    signal: stop,
  });
  if (res.status === 404) throw new Error("the server says no (check the secret matches, and that ITEM_SMITH_AGENT_SECRET is set there)");
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  return res.json();
}

// --- preflight ------------------------------------------------------------------

function runPlain(bin, args) {
  const child = win
    ? spawn([bin, ...args].map(quoted).join(" "), { shell: true })
    : spawn(bin, args);
  return new Promise((resolve) => {
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("error", (e) => resolve({ code: null, out, err: e.message }));
    child.on("close", (code) => resolve({ code, out: out.trim(), err: err.trim() }));
  });
}

async function check(cfg) {
  console.log("");
  const v = await runPlain(cfg.claudeBin, ["--version"]);
  if (v.code !== 0) die(`Can't run "${cfg.claudeBin}". Install Claude Code first, or set "claudeBin" in config.json to its full path.\n  (${v.err || v.out})`);
  say(`Claude Code: ${v.out.split("\n")[0]}`);

  const a = await runPlain(cfg.claudeBin, ["auth", "status"]);
  const method = (jsonIn(a.out) || {}).authMethod || "";
  if (a.code !== 0) {
    die(`Claude Code isn't logged in on this machine. Run:\n\n      ${cfg.claudeBin} auth login\n\n  then start this again.`);
  }
  if (method === "api_key" || method === "api_key_helper") {
    say(`WARNING: Claude Code here is using an API key (${method}), not your subscription.`);
    say("         That means this will bill tokens. Unset ANTHROPIC_API_KEY to use the login.");
  } else {
    say(`Signed in as: ${method || "a stored login"}`);
  }

  try {
    await post(cfg, "/api/ca/item-smith/agent/claim", { waitMs: 0, version: VERSION }, 20_000);
    say(`Reached ${cfg.url}`);
  } catch (e) {
    die(`Couldn't reach your server: ${e.message}`);
  }
  console.log("");
}

// --- the loop -------------------------------------------------------------------

async function handle(cfg, job) {
  say(`Thinking...`);
  const started = Date.now();
  let run = await runClaude(cfg, job.system, job.ask);
  if (!run.ok && unknownFlag(run.err)) {
    say("Your Claude Code doesn't know one of the optional flags; trying again without them.");
    run = await runClaude(cfg, job.system, job.ask, { minimal: true });
  }

  const text = textOfRun(run.out);
  const answer = jsonIn(text);
  const secs = Math.round((Date.now() - started) / 1000);

  if (answer && (typeof answer.reply === "string" || Array.isArray(answer.make))) {
    const made = Array.isArray(answer.make) ? answer.make.length : 0;
    say(`Answered in ${secs}s${made ? ` (${made} sheet${made === 1 ? "" : "s"})` : ""}`);
    await post(cfg, "/api/ca/item-smith/agent/answer", { id: job.id, answer, version: VERSION }, 30_000);
    return;
  }

  // Nothing usable. Say why on the server side too, so the app can fall back
  // to the API rather than leaving somebody watching a spinner.
  const why = run.err || (text ? `couldn't read the answer: ${text.slice(0, 200)}` : "said nothing");
  say(`Couldn't answer (${secs}s): ${why}`);
  await post(cfg, "/api/ca/item-smith/agent/answer", { id: job.id, error: why, version: VERSION }, 30_000);
}

async function main() {
  const cfg = settings();
  const once = process.argv.includes("--once");
  const checkOnly = process.argv.includes("--check");

  console.log(`\n  Arcana item smith, running on this computer.`);
  await check(cfg);
  if (checkOnly) { say("All good. Start it for real without --check."); return; }
  say(`Waiting for work. Leave this window open. Ctrl+C to stop.`);

  let quietFor = 0;
  for (;;) {
    try {
      const { job } = await post(cfg, "/api/ca/item-smith/agent/claim", { waitMs: 25_000, version: VERSION }, 40_000);
      quietFor = 0;
      if (job) await handle(cfg, job);
      if (once && job) return say("Done (--once).");
    } catch (e) {
      // A dropped connection or a sleeping server. Back off gently rather
      // than hammering, and say so once rather than every two seconds.
      quietFor++;
      if (quietFor === 1 || quietFor % 10 === 0) say(`Can't reach the server (${e.message}). Still trying.`);
      await new Promise((r) => setTimeout(r, Math.min(2000 * quietFor, 30_000)));
    }
  }
}

// Importable for its two parsers without starting the loop.
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  main().catch((e) => die(e?.stack || String(e)));
}
