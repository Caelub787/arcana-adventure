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
 * How you are meant to meet it
 * ----------------------------
 * Downloaded from the app and double-clicked. On the first run it asks for
 * one thing — the secret — and does the rest itself: copies itself somewhere
 * permanent, writes its own settings, sets itself to start when you log in,
 * and starts. Double-click it again later and it offers to stop, restart or
 * remove itself.
 *
 * That is deliberate. Every step this program can do for somebody is a step
 * they can't get wrong, and "edit this JSON file, then open a terminal in
 * that folder" is three chances to get something wrong before anything works
 * at all.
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
import {
  readFileSync, writeFileSync, mkdirSync, existsSync, copyFileSync, unlinkSync,
  statSync, openSync, closeSync, chmodSync, rmSync,
} from "node:fs";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { homedir } from "node:os";
import { createInterface } from "node:readline";

const SELF = fileURLToPath(import.meta.url);
const HERE = dirname(SELF);
const VERSION = "1.4";

/**
 * Your server's address, written in by the app when you downloaded this.
 *
 * So there is nothing to type. A copy taken from the repository instead has
 * this empty and asks for the address as well as the secret.
 */
const BAKED_URL = "";

const win = process.platform === "win32";
const mac = process.platform === "darwin";

// --- where it lives once it is set up -------------------------------------------

/**
 * The folder it installs itself into.
 *
 * It copies itself out of Downloads on purpose: a program that starts with
 * your computer should not live somewhere people empty out, and "don't delete
 * that folder" is a worse instruction than not needing one.
 */
function homeFolder() {
  if (win) return join(process.env.LOCALAPPDATA || join(homedir(), "AppData", "Local"), "Arcana AI");
  if (mac) return join(homedir(), "Library", "Application Support", "Arcana AI");
  return join(process.env.XDG_DATA_HOME || join(homedir(), ".local", "share"), "arcana-ai");
}

const HOME = homeFolder();
const installedScript = () => join(HOME, "arcana-ai.mjs");
const configPath = (folder) => join(folder, "config.json");
const logPath = () => join(HOME, "log.txt");
/** True when this copy is the installed one rather than the downloaded one. */
const isInstalled = () => resolve(SELF) === resolve(installedScript());

// --- saying things --------------------------------------------------------------

const say = (msg = "") => console.log(msg ? `  ${msg}` : "");
const stamp = () => `  ${new Date().toLocaleTimeString()}  `;
const log = (msg) => console.log(`${stamp()}${msg}`);
const die = (msg) => { console.error(`\n  ${msg}\n`); void hold(1); };

/**
 * Asking questions, one at a time, whether somebody is typing or piping.
 *
 * Not readline's own `question`, and not one interface per question. Readline
 * hands over each line as it arrives rather than keeping it for a question
 * asked later, and when the input is a pipe the whole lot arrives before the
 * second question is asked — so the second answer is dropped on the floor,
 * the interface closes, and the program quietly stops halfway through setting
 * itself up with no error at all. Lines are queued here instead, so an answer
 * that arrived early is still there when it is wanted.
 */
const typed = [];
let waitingFor = null;
let noMore = false;

function listen() {
  const rl = createInterface({ input: process.stdin });
  rl.on("line", (line) => {
    if (waitingFor) { const give = waitingFor; waitingFor = null; give(line); }
    else typed.push(line);
  });
  rl.on("close", () => {
    noMore = true;
    if (waitingFor) { const give = waitingFor; waitingFor = null; give(null); }
  });
  return rl;
}
let listening = null;
const listenOnce = () => (listening ??= listen());

function prompt(question) {
  listenOnce();
  process.stdout.write(`  ${question} `);
  if (typed.length) return Promise.resolve(String(typed.shift()).trim());
  if (noMore) return Promise.resolve("");
  return new Promise((res) => { waitingFor = (line) => res(line === null ? "" : String(line).trim()); });
}

/**
 * Stop, but let somebody read the screen first.
 *
 * A window opened by double-clicking closes the instant the program ends, so
 * without this every error message is a window that flashes and vanishes.
 * Nothing to wait for when there is nobody there to press a key.
 */
async function hold(code) {
  if (!process.argv.includes("--service") && !noMore) {
    say("Press Enter to close.");
    await prompt("");
  }
  process.exit(code);
}

// --- settings -------------------------------------------------------------------

/** What it needs to work, from its own folder. Null when it hasn't been set up. */
function settingsIn(folder) {
  const path = configPath(folder);
  if (!existsSync(path)) return null;
  let file;
  try { file = JSON.parse(readFileSync(path, "utf8")); }
  catch { return null; }
  const url = String(file.url || BAKED_URL || process.env.ARCANA_URL || "").trim().replace(/\/+$/, "");
  const secret = String(file.secret || process.env.ITEM_SMITH_AGENT_SECRET || "").trim();
  if (!url || !secret) return null;
  return {
    url, secret,
    claudeBin: String(file.claudeBin || process.env.CLAUDE_BIN || "claude"),
    model: String(file.model || process.env.ITEM_SMITH_PC_MODEL || "").trim(),
    thinkMs: Number(file.thinkMs) > 0 ? Number(file.thinkMs) : 180_000,
  };
}

const httpsOk = (url) => /^https:\/\//i.test(url) || /^http:\/\/localhost/i.test(url);

// --- running claude -------------------------------------------------------------

/**
 * One argument, safe to hand to the Windows shell.
 *
 * Windows needs `shell: true` to run `claude.cmd` at all, and a shell means
 * quoting is this program's job. Everything else runs the command directly,
 * where it isn't.
 */
const quoted = (arg) => `"${String(arg).replace(/"/g, '""')}"`;

/** Flags that aren't on every version of the CLI, dropped if it says it doesn't know one. */
const NICE_TO_HAVE = ["--tools", "", "--disallowedTools", "mcp__*", "--strict-mcp-config", "--max-turns", "1"];

/**
 * The flags a picture job needs instead.
 *
 * A conversation is text in and text out, so it gets no tools and one
 * turn, and that is right. A picture job is the opposite: it is handed a
 * folder of images and told, in as many words, to read each one. With no
 * tools it has nothing to read them with, and with one turn it could not
 * use a tool and then answer even if it had one. So that job could never
 * work, and what came back was guessed from the filenames.
 *
 * This is the narrowest set that can do the work. Reading files in the
 * one folder it was started in, and nothing else: no writing, no running
 * commands, nothing of the machine beyond the pictures it was given.
 */
const TO_SEE = [
  "--allowedTools", "Read,Glob",
  "--disallowedTools", "mcp__*",
  "--strict-mcp-config",
  // One to open each picture, plus room to answer. A run is eight.
  "--max-turns", "20",
];

function runClaude(cfg, system, ask, { minimal = false, cwd = null, seeing = false } = {}) {
  const work = cwd ?? join(HOME, ".work");
  mkdirSync(work, { recursive: true });
  // Written as a file and passed by a relative name: the knowledge block is
  // thousands of words (too long for a command line on Windows) and a
  // relative name sidesteps every question about spaces in the path.
  writeFileSync(join(work, "system.txt"), system, "utf8");

  const args = ["-p", "--output-format", "json", "--system-prompt-file", "system.txt"];
  if (!minimal) args.push(...(seeing ? TO_SEE : NICE_TO_HAVE));
  if (cfg.model) args.push("--model", cfg.model);

  // The two variables that would make `claude -p` bill an API key instead of
  // using the login. Everything else on the machine is left alone.
  const env = { ...process.env };
  delete env.ANTHROPIC_API_KEY;
  delete env.ANTHROPIC_AUTH_TOKEN;
  delete env.ANTHROPIC_BASE_URL;

  const child = win
    ? spawn([cfg.claudeBin, ...args].map(quoted).join(" "), { cwd: work, env, shell: true, windowsHide: true })
    : spawn(cfg.claudeBin, args, { cwd: work, env });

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
  const res = await fetch(`${cfg.url}${path}`, {
    method: "POST",
    headers: { "content-type": "application/json", authorization: `Bearer ${cfg.secret}` },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(timeoutMs),
  });
  if (res.status === 404) throw new Error("the server says no — check the secret matches the one in Render, and that Render finished redeploying");
  if (!res.ok) throw new Error(`the server answered ${res.status}`);
  return res.json();
}

// --- running other programs -----------------------------------------------------

function runPlain(bin, args) {
  const child = win
    ? spawn([bin, ...args].map(quoted).join(" "), { shell: true, windowsHide: true })
    : spawn(bin, args);
  return new Promise((resolve) => {
    let out = "", err = "";
    child.stdout.on("data", (d) => { out += d; });
    child.stderr.on("data", (d) => { err += d; });
    child.on("error", (e) => resolve({ code: null, out, err: e.message }));
    child.on("close", (code) => resolve({ code, out: out.trim(), err: err.trim() }));
  });
}

// --- the checks -----------------------------------------------------------------

/** Each thing that has to be true, and what to do when it isn't. */
async function checks(cfg) {
  const found = [];

  const v = await runPlain(cfg.claudeBin, ["--version"]);
  if (v.code !== 0) {
    found.push({ ok: false, what: "Claude Code", why: `can't run "${cfg.claudeBin}" on this computer`,
      fix: 'Install Claude Code, or add "claudeBin": "C:\\\\full\\\\path\\\\to\\\\claude.cmd" to config.json.' });
  } else {
    found.push({ ok: true, what: "Claude Code", why: v.out.split("\n")[0] });
    const a = await runPlain(cfg.claudeBin, ["auth", "status"]);
    const how = (jsonIn(a.out) || {}).authMethod || "";
    if (a.code !== 0) {
      found.push({ ok: false, what: "Signed in", why: "Claude Code isn't signed in here",
        fix: `Run this, then try again:   ${cfg.claudeBin} auth login` });
    } else if (how === "api_key" || how === "api_key_helper") {
      found.push({ ok: true, warn: true, what: "Signed in", why: `with an API key (${how}), not your subscription`,
        fix: "That bills tokens. Unset ANTHROPIC_API_KEY on this computer to use your plan instead." });
    } else {
      found.push({ ok: true, what: "Signed in", why: how === "claude.ai" ? "with your Claude subscription" : how || "with a stored login" });
    }
  }

  try {
    await post(cfg, "/api/ca/item-smith/agent/claim", { waitMs: 0, version: VERSION }, 20_000);
    found.push({ ok: true, what: "Your server", why: cfg.url });
  } catch (e) {
    found.push({ ok: false, what: "Your server", why: e.message, fix: "Check the address and the secret." });
  }
  return found;
}

function showChecks(found) {
  for (const c of found) {
    say(`${c.ok ? (c.warn ? "!" : "OK") : "XX"}  ${c.what}: ${c.why}`);
    if (c.fix && (!c.ok || c.warn)) say(`      ${c.fix}`);
  }
  return found.every((c) => c.ok);
}

// --- starting with the computer -------------------------------------------------

/**
 * Where the operating system keeps "run this when I log in".
 *
 * All three are a file in a folder, which is why this is done by writing one
 * rather than by shelling out to a tool that might not be there.
 */
function autostart() {
  if (win) {
    const dir = join(process.env.APPDATA || join(homedir(), "AppData", "Roaming"),
      "Microsoft", "Windows", "Start Menu", "Programs", "Startup");
    return { kind: "windows", dir, path: join(dir, "Arcana AI.vbs") };
  }
  if (mac) {
    const dir = join(homedir(), "Library", "LaunchAgents");
    return { kind: "mac", dir, path: join(dir, "com.arcana.item-smith.plist") };
  }
  const dir = join(process.env.XDG_CONFIG_HOME || join(homedir(), ".config"), "systemd", "user");
  return { kind: "linux", dir, path: join(dir, "arcana-item-smith.service") };
}

export const autostartInstalled = () => existsSync(autostart().path);

/**
 * The little script Windows runs at login.
 *
 * A .vbs rather than a shortcut, because writing a .lnk by hand needs a
 * library and this needs none; and it is the only way to start something with
 * no window at all, which is the point — nobody wants a black box sat on their
 * desktop for the rest of the day.
 *
 * It calls a .cmd rather than node directly so the loop and the log
 * redirection live in a file that is easy to read and easy to fix by hand.
 */
function writeWindowsAutostart() {
  const runner = join(HOME, "run-hidden.cmd");
  writeFileSync(runner,
    "@echo off\r\n" +
    "rem Started by \"Arcana AI.vbs\" in your Startup folder. Restarts itself if it ever stops.\r\n" +
    "cd /d \"%~dp0\"\r\n" +
    ":loop\r\n" +
    `"${process.execPath}" "${installedScript()}" --service >> "${logPath()}" 2>&1\r\n` +
    "timeout /t 15 /nobreak >nul\r\n" +
    "goto loop\r\n", "utf8");
  const a = autostart();
  mkdirSync(a.dir, { recursive: true });
  // In VBScript a doubled quote is an escaped quote, so this passes the path
  // as one quoted argument and spaces in it are fine. The 0 is "no window".
  writeFileSync(a.path, `CreateObject("WScript.Shell").Run """${runner}""", 0, False\r\n`, "utf8");
  return a.path;
}

function writeMacAutostart() {
  const a = autostart();
  mkdirSync(a.dir, { recursive: true });
  writeFileSync(a.path, `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>Label</key><string>com.arcana.item-smith</string>
  <key>ProgramArguments</key>
  <array>
    <string>${process.execPath}</string>
    <string>${installedScript()}</string>
    <string>--service</string>
  </array>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>StandardOutPath</key><string>${logPath()}</string>
  <key>StandardErrorPath</key><string>${logPath()}</string>
</dict>
</plist>
`, "utf8");
  return a.path;
}

function writeLinuxAutostart() {
  const a = autostart();
  mkdirSync(a.dir, { recursive: true });
  writeFileSync(a.path, `[Unit]
Description=Arcana item smith, thinking on this computer

[Service]
ExecStart=${process.execPath} ${installedScript()} --service
Restart=always
RestartSec=15

[Install]
WantedBy=default.target
`, "utf8");
  return a.path;
}

async function installAutostart() {
  const a = autostart();
  if (a.kind === "windows") return writeWindowsAutostart();
  if (a.kind === "mac") {
    writeMacAutostart();
    // Unloaded first so a second setup replaces the old one rather than
    // failing with "already loaded".
    await runPlain("launchctl", ["unload", a.path]);
    const r = await runPlain("launchctl", ["load", "-w", a.path]);
    if (r.code !== 0) say(`(couldn't register it with launchctl: ${r.err || r.out})`);
    return a.path;
  }
  writeLinuxAutostart();
  await runPlain("systemctl", ["--user", "daemon-reload"]);
  const r = await runPlain("systemctl", ["--user", "enable", "--now", "arcana-item-smith.service"]);
  if (r.code !== 0) say(`(couldn't register it with systemd: ${r.err || r.out})`);
  return a.path;
}

async function removeAutostart() {
  const a = autostart();
  if (a.kind === "mac" && existsSync(a.path)) await runPlain("launchctl", ["unload", "-w", a.path]);
  if (a.kind === "linux" && existsSync(a.path)) await runPlain("systemctl", ["--user", "disable", "--now", "arcana-item-smith.service"]);
  if (existsSync(a.path)) unlinkSync(a.path);
  if (a.kind === "linux") await runPlain("systemctl", ["--user", "daemon-reload"]);
}

// --- starting and stopping it now ------------------------------------------------

const pidPath = () => join(HOME, "running.pid");

export function alive(pid) {
  if (!pid) return false;
  // Signal 0 asks the question without sending anything.
  try { process.kill(pid, 0); return true; } catch { return false; }
}

function runningPid() {
  try {
    const pid = Number(readFileSync(pidPath(), "utf8").trim());
    return alive(pid) ? pid : 0;
  } catch { return 0; }
}

/**
 * If the copy being double-clicked is newer than the installed one, it
 * becomes the installed one.
 *
 * Reads the version out of the file rather than importing it, because
 * importing it would run it.
 */
function freshenInstalled() {
  try {
    if (isInstalled()) return;
    const to = installedScript();
    if (!existsSync(to)) { copyFileSync(SELF, to); return; }
    const theirs = /^const VERSION = "([^"]+)"/m.exec(readFileSync(to, "utf8"))?.[1] ?? "0";
    if (!newerThan(VERSION, theirs)) return;
    copyFileSync(SELF, to);
    say(`Updated the installed copy to ${VERSION} (it was ${theirs}).`);
  } catch (e) {
    say(`Couldn't update the installed copy: ${e.message}`);
  }
}

/** Start the loop in the background, with no window, writing to the log. */
function startNow() {
  mkdirSync(HOME, { recursive: true });
  // Start runs the INSTALLED copy, so a newer one sitting in Downloads
  // that somebody has just double-clicked has to go in first. Without
  // this, "download the new one and press Start" starts the old one, and
  // nothing anywhere says so.
  freshenInstalled();
  trimLog();
  const fd = openSync(logPath(), "a");
  const child = spawn(process.execPath, [installedScript(), "--service"], {
    cwd: HOME, detached: true, windowsHide: true, stdio: ["ignore", fd, fd],
  });
  child.unref();
  closeSync(fd);
  writeFileSync(pidPath(), String(child.pid), "utf8");
  return child.pid;
}

function stopNow() {
  const pid = runningPid();
  if (!pid) return false;
  try { process.kill(pid); } catch { /* already gone */ }
  try { unlinkSync(pidPath()); } catch { /* nothing to remove */ }
  return true;
}

/** Keep the log from growing forever on a machine that is never turned off. */
function trimLog() {
  try {
    if (statSync(logPath()).size > 1_000_000) {
      const text = readFileSync(logPath(), "utf8");
      writeFileSync(logPath(), text.slice(-200_000), "utf8");
    }
  } catch { /* no log yet */ }
}

// --- the first run --------------------------------------------------------------

async function firstRun() {
  say();
  say("Arcana item smith — setting up this computer.");
  say();
  say("This asks you one thing, then does the rest itself: it copies itself");
  say("somewhere permanent, starts, and sets itself to start when you log in.");
  say();

  let url = BAKED_URL;
  if (!url) {
    url = (await prompt("Your Arcana address (https://...):")).replace(/\/+$/, "");
    if (!httpsOk(url)) return die("That needs to start with https://. Plain http would send your secret in the clear.");
  } else {
    say(`Your Arcana: ${url}`);
  }

  const secret = await prompt("Paste the secret you put in Render:");
  if (!secret) return die("Nothing pasted, so nothing to do. Run it again when you have the secret.");

  // CLAUDE_BIN is honoured here too, for a machine where `claude` isn't on
  // the PATH this program inherits.
  const cfg = { url, secret, claudeBin: String(process.env.CLAUDE_BIN || "claude"), model: "", thinkMs: 180_000 };
  say();
  say("Checking...");
  say();
  if (!showChecks(await checks(cfg))) {
    say();
    return die("Fix whichever line says XX above, then double-click this again. Nothing was changed.");
  }

  say();
  mkdirSync(HOME, { recursive: true });
  if (!isInstalled()) copyFileSync(SELF, installedScript());
  say(`Program version: ${VERSION}`);
  writeFileSync(configPath(HOME), JSON.stringify(
    cfg.claudeBin === "claude" ? { url, secret } : { url, secret, claudeBin: cfg.claudeBin },
    null, 2), "utf8");
  say(`Installed to: ${HOME}`);

  const where = await installAutostart();
  say(`Starts when you log in: ${where}`);

  stopNow();
  const pid = startNow();
  say(`Running now (process ${pid}). No window — it's in the background.`);
  say();
  say("Open the item smith in Arcana and the bottom left should say \"On your PC\"");
  say("in green within a few seconds.");
  say();
  const panel = writeControlPanel();
  say("You can delete the two files you downloaded. This is set up now.");
  say();
  say("To stop it, start it, check it or remove it later, double-click:");
  say(`  ${panel}`);
  say("(right-click it and Send to > Desktop if you want that handy)");
  hold(0);
}

/**
 * A second copy of the launcher, left in the install folder.
 *
 * Because the last line of setup says the downloads can be deleted, and the
 * downloaded launcher was also the only way back to the menu. Deleting what
 * you were told you could delete should not take the off switch with it.
 */
function writeControlPanel() {
  const script = installedScript();
  if (win) {
    const path = join(HOME, "Arcana AI.cmd");
    writeFileSync(path,
      "@echo off\r\n" +
      "title Arcana AI\r\n" +
      "cd /d \"%~dp0\"\r\n" +
      `"${process.execPath}" "${script}" %*\r\n`, "utf8");
    return path;
  }
  const path = join(HOME, mac ? "Arcana AI.command" : "arcana-ai.sh");
  writeFileSync(path, `#!/bin/sh\ncd "$(dirname "$0")" || exit 1\nexec "${process.execPath}" "${script}" "$@"\n`, "utf8");
  try { chmodSync(path, 0o755); } catch { /* whatever the filesystem allows */ }
  return path;
}

// --- running it again later ------------------------------------------------------

async function menu() {
  const cfg = settingsIn(HOME);
  const pid = runningPid();
  say();
  say("Arcana item smith — already set up on this computer.");
  say();
  say(`Installed:    ${HOME}`);
  say(`This window:  ${win ? "Arcana AI.cmd" : mac ? "Arcana AI.command" : "arcana-ai.sh"} in that folder`);
  say(`Your Arcana:  ${cfg?.url ?? "(unreadable — choose 4 to set it up again)"}`);
  say(`Right now:    ${pid ? `running (process ${pid})` : "not running"}`);
  say(`At log in:    ${autostartInstalled() ? "yes, starts automatically" : "no"}`);
  say();
  say("  1  Start it");
  say("  2  Stop it");
  say("  3  Check everything, and show the last of the log");
  say("  4  Set it up again (new secret or address)");
  say("  5  Remove it from this computer");
  say("  6  Nothing, close this");
  say();
  const pick = await prompt("Which? (1-6)");
  say();

  if (pick === "1") {
    if (!cfg) return die("It isn't set up properly. Choose 4 instead.");
    stopNow();
    say(`Started (process ${startNow()}).`);
    return hold(0);
  }
  if (pick === "2") {
    say(stopNow() ? "Stopped. It'll start again when you next log in, unless you remove it." : "It wasn't running.");
    return hold(0);
  }
  if (pick === "3") {
    if (!cfg) return die("It isn't set up properly. Choose 4 instead.");
    showChecks(await checks(cfg));
    say();
    say("The last of the log:");
    try { for (const line of readFileSync(logPath(), "utf8").trim().split("\n").slice(-15)) say(`  ${line}`); }
    catch { say("  (nothing in it yet)"); }
    return hold(0);
  }
  if (pick === "4") return firstRun();
  if (pick === "5") {
    stopNow();
    await removeAutostart();
    try { unlinkSync(configPath(HOME)); } catch { /* already gone */ }
    say("Removed. It won't start again.");
    say(`The folder is still at ${HOME} if you want the log; it's safe to delete.`);
    say("Arcana will use the API from now on.");
    return hold(0);
  }
  hold(0);
}

// --- the loop -------------------------------------------------------------------

/**
 * Look at some pictures and say what each one shows.
 *
 * This is here so that looking at a picture library costs nothing. It
 * needs a model that can see a picture, which for a while meant the API,
 * so a library of eight thousand ran up a real bill while every
 * conversation beside it was free on this machine. Claude Code can open
 * an image file, so the server sends the bytes, they are written into a
 * folder here, and Claude is asked to read them.
 *
 * The folder is emptied first and emptied after: these are somebody's
 * pictures and there is no reason to keep them lying about.
 */
async function lookAt(cfg, job) {
  const shed = join(HOME, ".work", "pictures");
  rmSync(shed, { recursive: true, force: true });
  mkdirSync(shed, { recursive: true });
  // 1, 2, 3 on disk, and the real ids kept here.
  //
  // They used to be named after their Google Drive id, which is forty odd
  // random letters of both cases, and Claude was asked to repeat it back
  // with each caption. It described all eight every time and got the ids
  // slightly wrong, so nothing could be matched up and nothing was saved:
  // forty minutes of "Said what 8 of them show" next to a panel reading
  // 0 of 8,476. Echoing "3" is a thing a model cannot get wrong.
  const byNumber = new Map();
  const realIds = new Set();
  let wrote = 0;
  try {
    for (const p of job.pictures) {
      const kind = /^(jpeg|png|gif|webp)$/.test(String(p.kind)) ? p.kind : "png";
      const id = String(p.id ?? "");
      if (!id || typeof p.data !== "string") continue;
      const n = String(wrote + 1);
      writeFileSync(join(shed, `${n}.${kind === "jpeg" ? "jpg" : kind}`), Buffer.from(p.data, "base64"));
      byNumber.set(n, id);
      realIds.add(id);
      wrote++;
    }
    if (!wrote) return { error: "none of those pictures could be written down" };

    let run = await runClaude(cfg, job.system, job.ask, { cwd: shed, seeing: true });
    if (!run.ok && unknownFlag(run.err)) {
      // Conversations already recovered from this and pictures did not,
      // so on a Claude Code that did not know a flag, questions worked
      // and the library silently never scanned.
      log("Your Claude Code doesn't know one of the optional flags; trying again without them.");
      run = await runClaude(cfg, job.system, job.ask, { cwd: shed, minimal: true });
    }
    const answer = jsonIn(textOfRun(run.out));
    if (answer && Array.isArray(answer.captions) && answer.captions.length) {
      // Put the real ids back. An answer that names a picture the long
      // way round is right too, so that is taken as it comes.
      const captions = [];
      for (const c of answer.captions) {
        const said = String(c?.id ?? "").trim().replace(/\.[a-z0-9]+$/i, "");
        const id = byNumber.get(said) ?? (realIds.has(said) ? said : null);
        if (id && c?.caption) captions.push({ id, caption: String(c.caption) });
      }
      if (captions.length) return { answer: { captions } };
      return { error: `it described ${answer.captions.length} picture(s) but named none of them in a way that matches (version ${VERSION})` };
    }

    // Say what came back, not just that nothing did.
    //
    // "Your computer answered but said nothing about the pictures" was
    // true and completely useless: it could be a refusal, a missing
    // tool, a turn limit, or an answer in the wrong shape, and from the
    // other end of the internet there is no way to tell them apart. So
    // the first line of whatever Claude actually said comes back with
    // it, which is usually the whole diagnosis.
    const said = String(textOfRun(run.out) ?? "").replace(/\s+/g, " ").trim();
    const why = run.err
      || (answer ? "it answered in the right shape but with no captions in it" : "its answer wasn't the JSON that was asked for");
    return { error: `${why}${said ? `. It said: "${said.slice(0, 240)}"` : ". It said nothing at all."} (version ${VERSION})` };
  } finally {
    rmSync(shed, { recursive: true, force: true });
  }
}

async function handle(cfg, job) {
  if (Array.isArray(job.pictures) && job.pictures.length) {
    const started = Date.now();
    log(`Looking at ${job.pictures.length} picture(s)...`);
    const out = await lookAt(cfg, job);
    const secs = Math.round((Date.now() - started) / 1000);
    if (out.answer) {
      log(`Said what ${out.answer.captions.length} of them show (${secs}s)`);
      await post(cfg, "/api/ca/item-smith/agent/answer", { id: job.id, answer: out.answer, version: VERSION }, 30_000);
    } else {
      log(`Couldn't look at those (${secs}s): ${out.error}`);
      await post(cfg, "/api/ca/item-smith/agent/answer", { id: job.id, error: out.error, version: VERSION }, 30_000);
    }
    return;
  }

  log("Thinking...");
  const started = Date.now();
  let run = await runClaude(cfg, job.system, job.ask);
  if (!run.ok && unknownFlag(run.err)) {
    log("Your Claude Code doesn't know one of the optional flags; trying again without them.");
    run = await runClaude(cfg, job.system, job.ask, { minimal: true });
  }

  const text = textOfRun(run.out);
  const answer = jsonIn(text);
  const secs = Math.round((Date.now() - started) / 1000);

  if (answer && (typeof answer.reply === "string" || Array.isArray(answer.make))) {
    const made = Array.isArray(answer.make) ? answer.make.length : 0;
    log(`Answered in ${secs}s${made ? ` (${made} sheet${made === 1 ? "" : "s"})` : ""}`);
    await post(cfg, "/api/ca/item-smith/agent/answer", { id: job.id, answer, version: VERSION }, 30_000);
    return;
  }

  // Nothing usable. Say why on the server side too, so the app can fall back
  // to the API rather than leaving somebody watching a spinner.
  const why = run.err || (text ? `couldn't read the answer: ${text.slice(0, 200)}` : "said nothing");
  log(`Couldn't answer (${secs}s): ${why}`);
  await post(cfg, "/api/ca/item-smith/agent/answer", { id: job.id, error: why, version: VERSION }, 30_000);
}

/**
 * "1.10" is after "1.2", so versions are compared as numbers.
 */
export function newerThan(have, want) {
  const parts = (v) => String(v || "0").split(".").map((n) => Number(String(n).replace(/[^0-9]/g, "")) || 0);
  const a = parts(have), b = parts(want);
  for (let i = 0; i < Math.max(a.length, b.length); i++) {
    const x = a[i] ?? 0, y = b[i] ?? 0;
    if (x !== y) return x > y;
  }
  return false;
}

/**
 * Keep itself up to date, so nobody has to do it by hand.
 *
 * Downloading a new copy and pressing Start did not work, and could not
 * be seen to not work from either end: Start runs the copy that is
 * installed, and a freshly downloaded file is only copied over that one
 * during setup. So somebody updates, starts it, and is still running the
 * old one while the app insists it is out of date.
 *
 * The server says which version it is handing out every time work is
 * asked for. An older copy fetches the new one, writes it over the
 * installed one and stops; the keep-alive that starts it at log in puts
 * it straight back, now new.
 */
async function updateSelf(cfg, theirs) {
  log(`A newer version is out (${theirs}, this is ${VERSION}). Updating.`);
  // The same way everything else asks. It used to send its own header,
  // which the server does not read, so every self-update got a 404 and
  // said "carrying on with this one" — which is why updating by hand was
  // still the only way it ever happened.
  const res = await fetch(`${cfg.url}/api/ca/item-smith/agent/script`, {
    headers: { authorization: `Bearer ${cfg.secret}` },
  });
  if (!res.ok) { log(`Couldn't fetch it (${res.status}). Carrying on with this one.`); return false; }
  const src = await res.text();
  // A sanity check before overwriting the thing that is running: it must
  // look like the program, or a login page would replace it.
  if (!/const VERSION = "/.test(src) || src.length < 10_000) {
    log("What came back doesn't look like the program. Carrying on with this one.");
    return false;
  }
  const to = installedScript();
  writeFileSync(`${to}.new`, src, "utf8");
  copyFileSync(`${to}.new`, to);
  unlinkSync(`${to}.new`);

  // "Restarting" has to be true. Started from the menu there is nothing
  // watching this process, so stopping was the end of it: the program
  // updated itself and then never came back, and from the outside that
  // is a computer that has stopped answering for no reason.
  if (autostartInstalled()) {
    // The login runner starts it again within fifteen seconds. Two of
    // them would be one too many.
    log("Updated. The login runner will start the new one.");
    return true;
  }
  try {
    const fd = openSync(logPath(), "a");
    const child = spawn(process.execPath, [to, "--service"], {
      cwd: HOME, detached: true, windowsHide: true, stdio: ["ignore", fd, fd],
    });
    child.unref();
    closeSync(fd);
    writeFileSync(pidPath(), String(child.pid), "utf8");
    log("Updated. The new one is running.");
  } catch (e) {
    log(`Updated, but couldn't start the new one (${e.message}). Start it again from the menu.`);
  }
  return true;
}

async function loop(cfg, { once = false } = {}) {
  log(`Connected to ${cfg.url}. Waiting for work.`);
  let quietFor = 0;
  for (;;) {
    try {
      const { job, agentVersion } = await post(cfg, "/api/ca/item-smith/agent/claim", { waitMs: 25_000, version: VERSION }, 40_000);
      quietFor = 0;
      // Before taking the job, not after: an old copy taking picture work
      // it has never heard of fails it and looks like a broken computer.
      if (agentVersion && newerThan(agentVersion, VERSION)) {
        try {
          if (await updateSelf(cfg, agentVersion)) return hold(0);
        } catch (e) {
          log(`Couldn't update (${e.message}). Carrying on with this one.`);
        }
      }
      if (job) await handle(cfg, job);
      if (once && job) return log("Done (--once).");
    } catch (e) {
      // A dropped connection or a sleeping server. Back off gently rather
      // than hammering, and say so once rather than every two seconds.
      quietFor++;
      if (quietFor === 1 || quietFor % 10 === 0) log(`Can't reach the server (${e.message}). Still trying.`);
      await new Promise((r) => setTimeout(r, Math.min(2000 * quietFor, 30_000)));
    }
  }
}

// --- which of those to do -------------------------------------------------------

async function main() {
  const arg = (name) => process.argv.includes(name);

  // Started by the operating system at log in. No prompts, no window, and the
  // log is wherever it was pointed.
  if (arg("--service")) {
    const cfg = settingsIn(HOME) ?? settingsIn(HERE);
    if (!cfg) { console.error(`${stamp()}Not set up (no config.json in ${HOME}).`); process.exit(1); }
    trimLog();
    return loop(cfg);
  }

  if (arg("--check")) {
    const cfg = settingsIn(HOME) ?? settingsIn(HERE);
    if (!cfg) return die(`Not set up yet. Double-click this with no options and it'll ask.`);
    say();
    const ok = showChecks(await checks(cfg));
    return hold(ok ? 0 : 1);
  }

  if (arg("--once")) {
    const cfg = settingsIn(HOME) ?? settingsIn(HERE);
    if (!cfg) return die("Not set up yet.");
    return loop(cfg, { once: true });
  }

  if (arg("--setup")) return firstRun();
  if (arg("--uninstall")) { stopNow(); await removeAutostart(); say("Removed."); return hold(0); }

  // Double-clicked: set it up, or offer what to do with it.
  return settingsIn(HOME) ? menu() : firstRun();
}

// Importable for its parsers without starting anything.
if (process.argv[1] && resolve(SELF) === resolve(process.argv[1])) {
  main().catch((e) => die(e?.stack || String(e)));
}
