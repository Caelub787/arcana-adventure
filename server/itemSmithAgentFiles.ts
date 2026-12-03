/**
 * Handing somebody the thing that runs on their own computer.
 *
 * The first version of this said: clone the repository on that machine, find
 * two files, write a JSON config with your server address and your secret in
 * it, open a terminal in that folder, run node. Five steps, each one a way to
 * get stuck, and four of them are things the server already knows or can do.
 *
 * So the server hands over the files instead, with its own address already
 * written in, and the program does the rest of it itself. What's left for a
 * person is: click two buttons, double-click one file, paste the secret.
 *
 * Nothing here is a credential. The address is the one in the browser's own
 * URL bar, and the secret is never written into anything that is downloaded —
 * the program asks for it, because the person has it and the browser should
 * never be handed it.
 */
import { readFileSync } from "node:fs";
import path from "node:path";

/**
 * Where the agent lives in the repository.
 *
 * Works out the same in development (from `server/`) and in production (from
 * `dist/`), because both sit one level under the repository root.
 */
export const AGENT_PATH = path.resolve(import.meta.dirname, "..", "tools", "item-smith-agent", "agent.mjs");

/** The line the agent reserves for its server's address. */
const BAKED = 'const BAKED_URL = "";';

/**
 * The agent, with this server's address written into it.
 *
 * One substitution rather than a template language, and it throws rather than
 * quietly handing over a copy that will ask for an address the person hasn't
 * got. A missing line means somebody renamed the constant.
 */
export function agentSource(origin: string): string {
  const src = readFileSync(AGENT_PATH, "utf8");
  if (!src.includes(BAKED)) throw new Error("the agent has no BAKED_URL line to write the address into");
  return src.replace(BAKED, `const BAKED_URL = ${JSON.stringify(cleanOrigin(origin))};`);
}

/** Just the scheme and host, with nothing of the request left on it. */
export function cleanOrigin(origin: string): string {
  const url = new URL(origin);
  if (url.protocol !== "https:" && url.hostname !== "localhost") {
    throw new Error("this only sets up over https");
  }
  return `${url.protocol}//${url.host}`;
}

export type Os = "windows" | "mac" | "linux";

export const osFrom = (raw: unknown): Os =>
  raw === "mac" ? "mac" : raw === "linux" ? "linux" : "windows";

/**
 * The bit that gets double-clicked.
 *
 * Deliberately almost empty: every line of it is a line in a language I
 * cannot run a test against, so all it does is find node, say something
 * useful when it can't, and hand over to the JavaScript next to it — which
 * is tested.
 */
export function launcherFor(os: Os): { name: string; body: string; type: string } {
  if (os === "windows") {
    return {
      name: "Arcana AI.cmd",
      type: "application/octet-stream",
      // Windows wants CRLF in a batch file; LF can make it misread a line.
      body: [
        "@echo off",
        "title Arcana AI",
        "cd /d \"%~dp0\"",
        "",
        "if not exist \"%~dp0arcana-ai.mjs\" (",
        "  echo.",
        "  echo   arcana-ai.mjs isn't in this folder.",
        "  echo.",
        "  echo   Both downloads have to be in the SAME folder. Move this file and",
        "  echo   arcana-ai.mjs into one folder, then double-click this again.",
        "  echo.",
        "  pause",
        "  exit /b 1",
        ")",
        "",
        "where node >nul 2>nul",
        "if errorlevel 1 (",
        "  echo.",
        "  echo   Node.js isn't installed on this computer, and this needs it.",
        "  echo.",
        "  echo   Get it from  https://nodejs.org  - the big green LTS button -",
        "  echo   install it, then double-click this file again.",
        "  echo.",
        "  pause",
        "  exit /b 1",
        ")",
        "",
        "node \"%~dp0arcana-ai.mjs\" %*",
        "",
      ].join("\r\n"),
    };
  }
  const name = os === "mac" ? "Arcana AI.command" : "arcana-ai.sh";
  return {
    name,
    type: "application/octet-stream",
    body: [
      "#!/bin/sh",
      '# Arcana item smith, on this computer.',
      '# A downloaded file loses permission to run, so the first time:',
      '#   chmod +x "$0"   (or: sh "$0")',
      'cd "$(dirname "$0")" || exit 1',
      "",
      'if [ ! -f ./arcana-ai.mjs ]; then',
      '  echo "" >&2',
      '  echo "  arcana-ai.mjs is not in this folder." >&2',
      '  echo "  Both downloads have to be in the same folder." >&2',
      '  echo "" >&2',
      "  exit 1",
      "fi",
      "",
      'if ! command -v node >/dev/null 2>&1; then',
      '  echo "" >&2',
      '  echo "  Node.js is not installed, and this needs it." >&2',
      '  echo "  Get it from https://nodejs.org, then run this again." >&2',
      '  echo "" >&2',
      "  exit 1",
      "fi",
      "",
      'exec node ./arcana-ai.mjs "$@"',
      "",
    ].join("\n"),
  };
}
