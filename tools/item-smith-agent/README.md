# Running the item smith on your own PC

This makes your PC do the item smith's thinking, using the Claude Code you're
already signed into there. The API key becomes the backup for when your PC is
off.

It works from any device. Your phone doesn't talk to your PC: it asks the
server, and the server asks your PC. So if your PC is on, your phone uses it.

## What you need

- Claude Code installed on the PC and signed in.
- Node 18 or newer. If Claude Code works, you have this.
- The PC left on, with this running in a window.

## Step 1 — make a secret

Any long random string. In PowerShell:

```powershell
-join ((48..57) + (97..122) | Get-Random -Count 48 | % {[char]$_})
```

Or on Mac/Linux:

```bash
openssl rand -hex 24
```

Copy it. You'll paste it in two places and nowhere else. Don't put it in chat,
don't put it in a file in the repo.

## Step 2 — set it on the server

In Render, open the Arcana service, go to **Environment**, and add:

| Key | Value |
| --- | --- |
| `ITEM_SMITH_AGENT_SECRET` | the secret from step 1 |

Save. Render redeploys on its own.

Two things worth knowing:

- `ANTHROPIC_API_KEY` can stay exactly as it is. That's the backup now.
- You can also delete it if you'd rather have no API path at all. The smith
  still works, it just has nothing to fall back on when the PC is off.

## Step 3 — get the agent onto your PC

If you have the repo cloned on that PC, it's already there, in
`tools/item-smith-agent`. Pull first.

If not, make a folder anywhere (say `C:\arcana-smith`) and copy two files into
it from the repo: `agent.mjs` and this README.

## Step 4 — point it at your server

In that same folder, make a file called **`config.json`**:

```json
{
  "url": "https://your-app.onrender.com",
  "secret": "the secret from step 1"
}
```

Use your real Render URL — the one you open the app at. It must be `https`.

## Step 5 — check it

Open a terminal in that folder and run:

```
node agent.mjs --check
```

It tells you four things: that it can run `claude`, that `claude` is signed in
and with what, and that it can reach your server. If any of those is wrong it
says which and what to do. Nothing else happens with `--check`.

If it says Claude Code is using an API key rather than your subscription,
that's `ANTHROPIC_API_KEY` set on your PC. Unset it for that terminal and run
again, or it'll bill tokens instead of using your plan.

## Step 6 — run it

```
node agent.mjs
```

That's it. Leave the window open. It prints a line whenever it does something.

Open the item smith in the app and the bottom left of the panel now says **On
your PC**, in green, with "free" next to it. Ask it for something and watch
the line appear in the terminal.

Close the window and the panel goes back to saying **On the API** within about
a minute.

## Keeping it running without a window

Optional, and only worth it once you're happy it works.

**Windows, the simple way.** Make a file `smith.cmd` in the folder:

```
@echo off
cd /d "%~dp0"
node agent.mjs
```

Press `Win+R`, type `shell:startup`, and put a shortcut to `smith.cmd` in the
folder that opens. It starts when you log in.

**Windows, no window at all.** Install `pm2` once (`npm i -g pm2`), then:

```
pm2 start agent.mjs --name arcana-smith
pm2 save
pm2 startup
```

**Mac.** Same `pm2` commands work.

## The switch in the app

The pill at the bottom left of the item smith panel is a button. Clicking it
switches which one is preferred, and it only does anything when both are set
up. It's your switch, not the campaign's, so it reads the same everywhere you
sign in.

You don't need to touch it for the normal case. "Your PC when it's on, the API
when it isn't" is what it does by default, and even when it's set to prefer the
API it'll still use your PC rather than fail if there's no key.

## When your PC is off

The app notices within about 45 seconds and uses the API. If your PC drops out
mid question, the server waits a few seconds and then asks the API instead, and
the answer says so in small amber text underneath. You never get a spinner that
doesn't end.

## What your PC is trusted with

Worth being clear about, because this is the part that matters.

The agent only ever makes outbound requests. Nothing listens on your PC, no
port is opened, your router is never touched.

Your PC never touches the campaign. It's handed a block of text and asked what
it thinks; it answers with text and a list of sheets. The server builds every
sheet itself, from a real template, into the review folder. So the worst a bad
or tampered-with answer can do is put a wrong sheet in Waiting, which is what
Waiting is for.

The secret buys exactly one thing: taking a job off the queue and answering it.
There's no route it opens that can read a campaign, a sheet or an account. And
the queue only ever holds your own questions, because your account is the only
one that can ask any. Someone who stole the secret could read what you're
asking the smith to build and answer it badly. They could not sign in as you,
read your campaign, or reach anyone else's.

## When something's wrong

**"The server says no."** The secret doesn't match. Check for a stray space at
either end, and that Render finished redeploying after you saved it.

**"Can't run claude."** Either it isn't installed, or it isn't on the PATH that
this terminal sees. Find it (`where claude` on Windows, `which claude`
elsewhere) and add `"claudeBin": "C:\\full\\path\\to\\claude.cmd"` to
`config.json`.

**"Claude Code isn't logged in."** Run `claude auth login` in that terminal.

**The panel still says On the API.** The agent window has to be open and
showing "Waiting for work". If it is, give it a minute. If it still doesn't,
run `node agent.mjs --check` and read what it says.

**It answers, but says it couldn't read the answer.** The model replied with
something other than the JSON it was asked for. It's handled: the API picks the
question up. If it happens every time, add `"model": "claude-opus-5-5"` to
`config.json` and try again.

## All the settings

Only `url` and `secret` are needed.

| Key | What it does |
| --- | --- |
| `url` | Your Arcana server. Must be https. |
| `secret` | Same value as `ITEM_SMITH_AGENT_SECRET` on the server. |
| `claudeBin` | Full path to `claude`, if it isn't on your PATH. |
| `model` | A model to pass to `claude`. Leave it out to use your default. |
| `thinkMs` | How long one question may take, in milliseconds. 180000 by default. |

Each one can also be an environment variable instead: `ARCANA_URL`,
`ITEM_SMITH_AGENT_SECRET`, `CLAUDE_BIN`, `ITEM_SMITH_PC_MODEL`.

Flags: `--check` runs the checks and stops. `--once` handles one question and
stops, which is handy for testing.
