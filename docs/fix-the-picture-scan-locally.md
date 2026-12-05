# Hand this to Claude Code on your own PC

Open a terminal on the computer that runs the Arcana AI program, start
`claude`, and paste everything below the line. It can see the program and
the log; this session cannot, which is why four fixes in a row have been
educated guesses.

It does not need the website's code. Everything it needs is on your machine.

---

I run a program called the Arcana AI agent. It sits waiting for jobs from a
website, runs `claude -p` locally to do each one, and sends the answer back.
Conversation jobs work. Picture jobs do not: the website says "your computer
answered but said nothing about the pictures".

A picture job writes eight images into a folder and runs `claude -p` in that
folder with a prompt telling it to read each file with its Read tool and
answer with one JSON object of captions.

Please find out why that fails here, and fix it.

**Where things are.** The program and its log live in an application data folder, not in my
home directory. Find them:

- Windows: `dir "%LOCALAPPDATA%\Arcana AI"`
- Mac: `ls -la ~/Library/Application\ Support/Arcana\ AI`
- Linux: `ls -la ~/.local/share/arcana-ai`

The program is `arcana-ai.mjs`, the log is `log.txt`, the settings are
`config.json`. Read the last 100 lines of the log first — the newest version
prints the first 240 characters of whatever Claude actually replied, which is
usually the whole answer.

**Tell me these four things before changing anything:**

1. The version. `grep '^const VERSION' arcana-ai.mjs` — it must be 1.3 or
   newer. 1.2 ran Claude with no tools and one turn, which cannot work. If it
   is older, that alone is the bug; the program updates itself from the site
   within a minute of asking for work, so say so rather than patching it.
2. What `claude --version` prints.
3. What the log says the last picture job replied.
4. Whether `claude -p` can read an image at all on this machine. Test it
   directly, outside my program:

   ```
   mkdir -p /tmp/pictest && cd /tmp/pictest
   # put one real png or jpg in here first
   claude -p --output-format json --allowedTools "Read,Glob" --max-turns 20 \
     "Read every image file in this folder with your Read tool and say in one
      sentence what each shows. Answer with one JSON object:
      { \"captions\": [ { \"id\": \"filename without extension\", \"caption\": \"...\" } ] }"
   ```

   That one command is the whole question. If it works, my program is passing
   the wrong flags. If it fails, tell me exactly how it fails — a refusal, an
   unknown flag, a turn limit, a model that will not take images, or a login
   that is not a subscription login.

**Rules for any fix you make:**

- It must use my Claude subscription, never an API key. The program
  deliberately deletes `ANTHROPIC_API_KEY`, `ANTHROPIC_AUTH_TOKEN` and
  `ANTHROPIC_BASE_URL` from the environment before running `claude`. Do not
  undo that, and do not add a key anywhere.
- Change `arcana-ai.mjs` in place and restart the program (its menu has Stop
  and Start). Do not rewrite the protocol it speaks to the website.
- When it works, paste me the diff and the log line showing captions coming
  back, so the same fix can go into the website's copy of the program.
