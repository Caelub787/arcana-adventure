# Running the item smith on your own computer

This makes your own computer do the item smith's thinking, using the Claude
Code you're already signed into there. The API key becomes the backup for when
that computer is off.

It works from any device. Your phone doesn't talk to your computer: it asks the
server, and the server asks your computer. So if the computer is on, your phone
uses it.

It does the picture library too. Saying what a picture shows needs a model
that can look at one, so that used to go to the API and cost real money
while every conversation beside it was free. It doesn't any more: the
server sends the pictures down, this looks at them with the subscription
you already pay for, and nothing is spent. With the computer off it waits
rather than reaching for the API, unless you have switched the smith to
the API yourself.

**You do not need this file.** The app walks you through it: open the item
smith, click **set up this computer** at the bottom, and follow the five steps.
This is the same thing written down, plus the parts that only matter when
something goes wrong.

## Once, on the server

In Render, open the Arcana service, go to **Environment**, and add:

| Key | Value |
| --- | --- |
| `ITEM_SMITH_AGENT_SECRET` | any long random string (48 characters or so) |

Save. Render redeploys itself. Keep a copy of the string: you paste it into
your computer once and never again.

`ANTHROPIC_API_KEY` can stay exactly as it is — that's the backup now. You can
delete it if you'd rather have no API path at all; the smith still works, it
just has nothing to fall back on when the computer is off.

## Then, on the computer

In the app: item smith → **set up this computer** → two download buttons →
double-click the launcher → paste the secret.

The launcher is `Arcana AI.cmd` on Windows, `Arcana AI.command` on a Mac. Both
downloads have to end up in the same folder; Downloads is fine, or your Desktop
if you'd like the launcher there afterwards as an on/off switch.

Windows will say it protected your PC, because the file came from the internet.
Click **More info**, then **Run anyway**.

On a Mac or Linux a downloaded file isn't allowed to run until you say so, so
open Terminal and run `sh ~/Downloads/'Arcana AI.command'` instead of
double-clicking.

That's everything. It then does the rest itself:

- copies itself to a permanent folder, so you can empty Downloads
- writes its own settings, including your server's address
- sets itself to start whenever you log in
- starts, with no window

It needs Node.js. If Claude Code was installed with npm you already have it;
if not, the launcher says so and points you at nodejs.org.

## Afterwards

Setup leaves a copy of the launcher in the folder it installed into, so
deleting your downloads doesn't take the off switch with it. Right-click it
and **Send to → Desktop** if you want it handy.

Double-click either copy any time and it offers to:

1. start it
2. stop it
3. check everything and show the last of the log
4. set it up again, with a new secret or address
5. take it off the computer entirely

You never have to use it for the normal case.

**It starts when you log in, not when the computer powers on.** So after a
shutdown: turn the computer on, sign in to Windows, and it's running. If you
have more than one Windows account, it starts under the one you set it up on.

## Where it puts itself

| | |
| --- | --- |
| Windows | `%LOCALAPPDATA%\Arcana AI` |
| Mac | `~/Library/Application Support/Arcana AI` |
| Linux | `~/.local/share/arcana-ai` |

The log is `log.txt` in that folder, trimmed when it gets past a megabyte.

What starts it at log in:

| | |
| --- | --- |
| Windows | `Arcana AI.vbs` in your Startup folder (`Win+R`, then `shell:startup`) |
| Mac | `~/Library/LaunchAgents/com.arcana.item-smith.plist` |
| Linux | a systemd user service, `arcana-item-smith` |

On Windows it restarts itself if it ever stops. On a Mac and on Linux the
operating system does that.

## The switch in the app

The pill at the bottom left of the item smith panel says which one is
answering: **On your PC** in green, or **On the API**. It's a button, and
clicking it switches which one is preferred — but only when both are set up.

You don't need to touch it. "Your computer when it's on, the API when it isn't"
is what it does by default, and even when it's set to prefer the API it'll
still use your computer rather than fail if there's no key.

## When the computer is off

The app notices within about 45 seconds and uses the API. If the computer drops
out mid question, the server waits a few seconds and asks the API instead, and
the answer says so in small amber text underneath. You never get a spinner that
doesn't end.

A question answered on your own computer costs nothing and isn't written to the
API ledger, so the monthly cap doesn't apply to it.

## What the computer is trusted with

Worth being clear about, because this is the part that matters.

It only ever makes outbound requests. Nothing listens on your computer, no port
is opened, your router is never touched.

It never touches your campaign. It's handed a block of text and asked what it
thinks; it answers with text and a list of sheets. The server builds every
sheet itself, from a real template, into the review folder. So the worst a bad
or tampered-with answer can do is put a wrong sheet in Waiting, which is what
Waiting is for.

The secret buys exactly one thing: taking a job off the queue and answering it.
There's no route it opens that can read a campaign, a sheet or an account. And
the queue only ever holds your own questions, because your account is the only
one that can ask any. Someone who stole the secret could read what you're
asking the smith to build and answer it badly. They could not sign in as you,
read your campaign, or reach anyone else's.

It also removes `ANTHROPIC_API_KEY` and `ANTHROPIC_AUTH_TOKEN` from what it
hands to `claude`. `claude -p` prefers an API key over your subscription login
whenever one is set, which is the opposite of the point. If you have a key set
on that machine for something else, it stays set for everything else.

## When something's wrong

Option **3** in the menu checks all of it and shows the end of the log. Start
there. Otherwise:

**"The server says no."** The secret doesn't match. Check for a stray space at
either end, and that Render finished redeploying after you saved it.

**"Can't run claude."** Either it isn't installed, or it isn't on the PATH this
program sees. Find it (`where claude` on Windows, `which claude` elsewhere) and
add `"claudeBin": "C:\\full\\path\\to\\claude.cmd"` to `config.json` in the
folder above.

**"Claude Code isn't signed in."** Run `claude auth login` on that computer.

**It warns about an API key.** `ANTHROPIC_API_KEY` is set on that computer, so
Claude Code bills tokens instead of using your plan. Unset it.

**The panel still says On the API.** Double-click the launcher and pick 3.

**It answers, but the app says it couldn't read the answer.** The model replied
with something other than the JSON it was asked for. It's handled — the API
picks the question up — but if it happens every time, add
`"model": "claude-opus-5-5"` to `config.json` and restart it with option 1.

## Every setting

Only `url` and `secret` are needed, and setup writes both.

| Key | What it does |
| --- | --- |
| `url` | Your Arcana server. Must be https. |
| `secret` | Same value as `ITEM_SMITH_AGENT_SECRET` on the server. |
| `claudeBin` | Full path to `claude`, if it isn't on the PATH. |
| `model` | A model to pass to `claude`. Leave it out to use your default. |
| `thinkMs` | How long one question may take, in milliseconds. 180000 by default. |

Each can be an environment variable instead: `ARCANA_URL`,
`ITEM_SMITH_AGENT_SECRET`, `CLAUDE_BIN`, `ITEM_SMITH_PC_MODEL`.

Flags, if you ever run it from a terminal: `--setup` forces the first-run
questions, `--check` runs the checks and stops, `--once` handles one question
and stops, `--service` is the mode the operating system starts it in, and
`--uninstall` takes it off.
