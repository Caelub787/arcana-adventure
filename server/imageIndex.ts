/**
 * Knowing what the pictures in the image library actually show.
 *
 * The problem this solves is a plain one: the files are not reliably named.
 * "IMG_2831.png" is a perfectly good picture of a spear and a perfectly
 * useless name, so anything that picks a picture by matching words against
 * filenames will pick wrong, confidently, forever. The only way to pick by
 * what a picture shows is for something to have looked at it.
 *
 * So each picture is looked at once, a sentence is written about it, and the
 * sentence is kept. Once, not per request: the library does not change much,
 * a caption costs a fraction of a penny, and a hundred requests against a
 * captioned library cost nothing at all. After that, finding a picture is
 * matching words against a sentence that describes the picture, which is a
 * plain text problem.
 *
 * Captioning is the only part that needs a model. Everything after it — the
 * searching, the scoring, the choosing — is arithmetic, and so is the same on
 * the owner's own computer as on the API.
 */
import type Anthropic from "@anthropic-ai/sdk";
import { IMAGE_LIBRARY_ROOT_FOLDER_ID, listFolders, listImages, getImageBase64, thumbnailBase64, libraryReachable } from "./googleDrive";
import * as ledger from "./itemSmithBudget";

const poolOf = async () => (await import("./db")).pool;

/** Cheap and quite good enough to say what a picture is of. */
export const CAPTION_MODEL = process.env.ITEM_SMITH_CAPTION_MODEL || "claude-haiku-5-5";
/**
 * How many to get through between looks at the budget.
 *
 * Not a batch of work any more — the work runs AT_ONCE wide and pulls from
 * one list — but the point at which the month's spend is checked again.
 */
export const BATCH = 240;

/**
 * How many pictures to look at at once.
 *
 * One at a time was the first version and it is unusable at this size: a
 * library of eight thousand went at about one a minute, which is five days.
 * Nearly all of that was waiting — for Drive to hand over a file, then for
 * the model to look at it — and waiting is the thing that parallelises. At
 * this width the same library is a couple of hours, and the captions are
 * written down one at a time as they arrive, so stopping halfway keeps
 * everything done so far.
 */
export const AT_ONCE = Math.max(1, Math.min(32, Number(process.env.ITEM_SMITH_CAPTION_AT_ONCE) || 12));

/** How wide a copy to look at. Big enough to tell a spear from a staff. */
const LOOK_WIDTH = 512;

export interface Pic {
  fileId: string;
  name: string;
  /** Which folder of the library it is in — itself a strong hint. */
  folder: string;
  /** One sentence on what it shows. Empty until it has been looked at. */
  caption: string;
  /**
   * Drive's own small copy, handed over with the listing. Only used while
   * captioning, and never stored: it is a link that expires.
   */
  thumb?: string;
}

// --- walking the library ---------------------------------------------------------

/**
 * Is the library set up at all?
 *
 * The API key is one of the two ways in and not the one that has to be
 * there: everything in ./googleDrive falls back to the connected account,
 * which is why the image browser works on a deployment with no key. Asking
 * the key alone meant the smith decided there was no library, looked at
 * nothing, and made every sheet blank while the browser listed thousands.
 *
 * Kept as a plain flag for the places that cannot wait (the state the panel
 * polls), set by the asking version below.
 */
let reachedLibrary = !!process.env.GOOGLE_API_KEY;
export const libraryReady = () => reachedLibrary;

/** The real question, asked of the library itself and remembered. */
export async function libraryUsable(): Promise<boolean> {
  if (reachedLibrary) return true;
  reachedLibrary = await libraryReachable();
  return reachedLibrary;
}

/**
 * How many listings Drive is asked for at once, for the whole walk.
 *
 * It used to be six per folder, which is not a limit at all: six at the
 * top, thirty six a level down, two hundred and sixteen below that. A
 * library filed a few levels deep asked for thousands at once, Drive
 * rate limited it, and a refused listing reads as an empty folder. The
 * walk then "found" nothing, for twenty minutes.
 *
 * Requests, not folders: Drive counts requests.
 */
export const WALK_AT_ONCE = 8;

/** One queue for a whole job, however deeply the work nests. */
class Queue {
  private running = 0;
  private waiting: (() => void)[] = [];
  constructor(private readonly width: number) {}
  async run<T>(job: () => Promise<T>): Promise<T> {
    if (this.running >= this.width) await new Promise<void>((go) => this.waiting.push(go));
    this.running++;
    try {
      return await job();
    } finally {
      this.running--;
      this.waiting.shift()?.();
    }
  }
}

/**
 * Every picture in the library, with the folder it sits in.
 *
 * Walked a folder at a time rather than searched, because a search needs
 * something to search for and the whole point is that the names say little.
 *
 * `onSoFar` gets the pictures found and the folders opened. Both, because
 * a big library is mostly folders: the picture count can sit at zero for
 * a while quite legitimately, and a folder count that is climbing is how
 * you tell that from a walk that has died.
 */
export async function walkLibrary(onSoFar?: (pictures: number, folders: number) => void): Promise<Pic[]> {
  const out: Pic[] = [];
  const seen = new Set<string>();
  const queue = new Queue(WALK_AT_ONCE);
  let opened = 0;
  const walk = async (id: string, path: string, depth: number): Promise<void> => {
    if (depth > 6 || seen.has(id)) return;
    seen.add(id);
    // Each listing takes its own slot, so the number above is the number
    // of requests Drive sees at once, which is the thing Drive counts.
    let images: Awaited<ReturnType<typeof listImages>>;
    let folders: Awaited<ReturnType<typeof listFolders>>;
    try {
      [images, folders] = await Promise.all([
        queue.run(() => listImages(id)),
        queue.run(() => listFolders(id)),
      ]);
    } catch (e: any) {
      // Named, so a folder Drive keeps refusing can be found and fixed
      // rather than guessed at. Thrown rather than skipped: a folder
      // nobody could read is not a folder with nothing in it, and
      // treating it as empty makes the whole library quietly smaller.
      throw new Error(`couldn't read the folder "${path || "the top level"}": ${e?.message || e}`);
    }
    for (const f of images) out.push({ fileId: f.id, name: f.name, folder: path, caption: "", thumb: f.thumbnailLink });
    opened++;
    onSoFar?.(out.length, opened);
    // Sisters together rather than one after another, but through the one
    // queue above, so the depth of the library cannot multiply the load.
    await Promise.all(folders.map((sub) => walk(sub.id, path ? `${path}/${sub.name}` : sub.name, depth + 1)));
  };
  await walk(IMAGE_LIBRARY_ROOT_FOLDER_ID, "", 0);
  return out;
}

/**
 * Does a walk that found nothing mean the library is empty?
 *
 * Almost never. Drive refusing every listing, an expired token, a folder
 * id that has been moved: all of them come back as zero pictures, and
 * zero pictures is also what "all looked at" is built on. Believing it
 * once marks the library complete, and then every sheet goes out with no
 * picture and nothing ever tries again.
 *
 * So zero is only taken at face value when zero is all this has ever
 * seen, and even then nothing is marked complete off the back of it.
 */
export function emptyIsSuspicious(found: number, knownBefore: number | null): boolean {
  if (found > 0) return false;
  return knownBefore === null || knownBefore > 0;
}

/**
 * Run a job over a list, a few at a time.
 *
 * A fixed set of workers pulling off one shared list, rather than slicing
 * into batches: a batch is only as fast as its slowest member, and with
 * pictures that vary from 40KB to 9MB that difference is most of the time.
 */
export async function inParallel<T>(items: T[], width: number, job: (item: T) => Promise<void>): Promise<void> {
  let next = 0;
  const worker = async () => {
    for (;;) {
      const i = next++;
      if (i >= items.length) return;
      await job(items[i]);
    }
  };
  await Promise.all(Array.from({ length: Math.max(1, Math.min(width, items.length)) }, worker));
}

// --- what has been looked at -----------------------------------------------------

/**
 * What has already been looked at. Throws rather than answering "none".
 *
 * This used to swallow the error and hand back an empty map. Empty means
 * nothing has ever been captioned, so a pass took the whole library as
 * still to do and started 8,476 pictures again from the beginning, with
 * every caption still sitting in the table untouched. One dropped
 * connection during a deploy was all it took, and the only sign of it
 * was a line in a log on the server.
 *
 * Callers that only want to search can catch this; the pass must not.
 */
export async function savedCaptions(): Promise<Map<string, Pic>> {
  const out = new Map<string, Pic>();
  const { rows } = await (await poolOf()).query(
    `SELECT file_id, name, folder, caption FROM ag_image_index WHERE caption <> ''`,
  );
  for (const r of rows) out.set(r.file_id, { fileId: r.file_id, name: r.name, folder: r.folder, caption: r.caption });
  return out;
}

/**
 * How many captions are saved, asked of the database directly.
 *
 * Nothing to do with a pass, a walk, or anything held in this process:
 * one count, straight off the table. It is on screen so that "your
 * captions are still there" is something you can read for yourself
 * rather than something I keep telling you.
 */
export async function savedCount(): Promise<number | null> {
  try {
    const { rows } = await (await poolOf()).query(
      `SELECT count(*)::int AS n FROM ag_image_index WHERE caption <> ''`,
    );
    return Number(rows[0]?.n ?? 0);
  } catch (e: any) {
    console.error("Image index: couldn't count the captions:", e?.message || e);
    return null;
  }
}

/** The same, for searching, where coming back with nothing is only unhelpful. */
export async function savedCaptionsOrNone(): Promise<Map<string, Pic>> {
  try {
    return await savedCaptions();
  } catch (e: any) {
    console.error("Image index: couldn't read the captions:", e?.message || e);
    return new Map();
  }
}

async function remember(pic: Pic): Promise<void> {
  await (await poolOf()).query(
    `INSERT INTO ag_image_index (file_id, name, folder, caption, indexed_at) VALUES ($1, $2, $3, $4, now())
     ON CONFLICT (file_id) DO UPDATE SET name = EXCLUDED.name, folder = EXCLUDED.folder, caption = EXCLUDED.caption, indexed_at = now()`,
    [pic.fileId, pic.name.slice(0, 300), pic.folder.slice(0, 300), pic.caption.slice(0, 600)],
  );
}

// --- looking at one --------------------------------------------------------------

const CAPTION_ASK = `Say in one short sentence what this picture shows, for someone searching a tabletop RPG art library.

Name the thing plainly first, "a spear", "a leather bracer", "a glass vial of red liquid": then two or three words on its look: material, colour, style. Then any other words somebody might search for it by.

No preamble, no "this image shows", no markdown. One sentence, under 30 words. If it is not of anything in particular, say what it looks like anyway.`;

/** The media type out of a data URL, or null if it isn't one we can send. */
export function mediaOf(dataUrl: string): { media: "image/jpeg" | "image/png" | "image/gif" | "image/webp"; data: string } | null {
  const m = /^data:(image\/(?:jpeg|png|gif|webp));base64,(.+)$/i.exec(String(dataUrl ?? ""));
  if (!m) return null;
  return { media: m[1].toLowerCase() as any, data: m[2] };
}

/** Tidy a model's sentence into something worth keeping. */
export function tidyCaption(raw: string): string {
  return String(raw ?? "")
    .replace(/^\s*(this (image|picture)( shows| is of)?|the image shows|it shows|depicts)\s*:?\s*/i, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 400);
}

/**
 * Look at some pictures and write down what they show.
 *
 * A batch at a time so this is a series of short jobs rather than one that
 * runs for an hour, and so a failure costs one batch. Each is written down as
 * it is done: stopping halfway keeps everything done so far.
 */
/**
 * Whoever should be doing the looking right now.
 *
 * The computer first, always, because the subscription is already paid
 * for and the API is not. The API only when the owner has actually asked
 * for it: this spent ninety dollars of somebody's budget without being
 * asked, and the honest answer to that is not a smaller number, it is
 * not spending it. With the computer off and the API not asked for,
 * nothing happens and the caller is told why.
 */
export async function lookerNow(
  pc: {
    pcAwake(): boolean;
    canLook?(): boolean;
    look(pictures: any[], answerMs?: number): Promise<Map<string, string>>;
  },
  api: Anthropic | null,
  prefer: "pc" | "api",
): Promise<{ looker: Looker } | { why: string }> {
  const awake = pc.pcAwake();
  // Connected, but an older copy of the program that only ever answered
  // questions. Sending it pictures gets a failure back and reads as a
  // broken computer rather than one that wants updating.
  const tooOld = awake && pc.canLook ? !pc.canLook() : false;
  if (awake && !tooOld) return { looker: pcLooker(pc) };
  if (prefer === "api" && api) return { looker: apiLooker(api) };
  if (tooOld) {
    return { why: "The Arcana AI program on your computer is an older one that can't look at pictures. Open the item smith, press \"set up this computer\" and run the launcher again." };
  }
  if (api) return { why: "Your computer isn't connected, and looking at pictures on the API costs money, so it waits. Switch the smith to the API if you'd rather pay for it." };
  return { why: "Your computer isn't connected, so there's nothing to look at your pictures with." };
}

/**
 * Who does the looking.
 *
 * The owner's own computer, through the subscription already paid for, or
 * the API. It was the API and only the API, which meant a GM running
 * every conversation free on their own machine still woke up to a spent
 * budget they had never agreed to. Looking at a picture needs a model
 * that can see one, and Claude Code can open an image file, so there was
 * never a good reason for it to be the API.
 */
export type Shot = { pic: Pic; kind: string; data: string };

/**
 * Told about part of the answer, before the rest of it exists.
 *
 * The point is that the caller writes those down straight away. A pass
 * that saves nothing until the whole handover is finished loses the lot
 * to a deploy, and shows a counter that has not moved in half an hour.
 */
export type SomeSaid = (said: Map<string, string>) => Promise<void> | void;

export type Looker = {
  where: "pc" | "api";
  /**
   * How many to fetch and hand over in one go.
   *
   * Small on purpose. This is also how soon the first caption can be
   * written, how much a crash costs, and how much sits in memory while
   * it works — all the same number.
   */
  chunk?: number;
  /** Hand over some pictures, get back what they show, by file id. */
  look(batch: Shot[], onSome?: SomeSaid): Promise<Map<string, string>>;
};

/** Tell the caller, and never let their problem become the pass's problem. */
async function tell(onSome: SomeSaid | undefined, said: Map<string, string>): Promise<void> {
  if (!onSome || !said.size) return;
  try {
    await onSome(said);
  } catch (e: any) {
    console.error("Image index: couldn't write a run down:", e?.message || e);
  }
}

/**
 * How many pictures to hand the computer at once.
 *
 * One run of Claude Code reads them all, so this is how many images are
 * in one conversation: small enough to be quick and to lose little when
 * one goes wrong, big enough that the overhead of starting a run is
 * spread over something.
 */
export const PER_RUN = 8;

/** The computer, through the subscription. Costs nothing and is the default. */
export function pcLooker(pc: {
  look(pictures: any[], answerMs?: number): Promise<Map<string, string>>;
  /** Is somebody sat waiting on an answer? Then this can wait. */
  talkWaiting?(): boolean;
}): Looker {
  return {
    where: "pc",
    // The computer takes eight at a time, so there is nothing to gain
    // from fetching more than eight before handing them over.
    chunk: PER_RUN,
    async look(batch, onSome) {
      const out = new Map<string, string>();
      let went: any = null;
      // A few at a time, in order. One at a time overall, because the
      // computer runs one job at a time anyway and queueing a hundred
      // behind each other only makes the first one time out.
      for (let i = 0; i < batch.length; i += PER_RUN) {
        // Between runs, so "pause" means seconds. A batch of 240 is half
        // an hour on the computer, and a pause you wait half an hour for
        // is not a pause.
        if (state.paused) break;
        // Somebody is waiting on an answer. The computer does one job at
        // a time, so queueing another run now is eighteen more seconds
        // they sit looking at a spinner. The scan has hours; they do not.
        for (let held = 0; pc.talkWaiting?.() && held < 120; held++) {
          await new Promise((r) => setTimeout(r, 500));
        }
        if (state.paused) break;
        const some = batch.slice(i, i + PER_RUN);
        try {
          const said = await pc.look(some.map(({ pic, kind, data }) => ({
            id: pic.fileId, kind, data, name: pic.name, folder: pic.folder,
          })));
          for (const [id, caption] of Array.from(said)) out.set(id, caption);
          // Handed over now rather than at the end of all 240, so eight
          // pictures is the most a deploy can throw away and the count on
          // screen moves every run instead of every half hour.
          await tell(onSome, said);
        } catch (e: any) {
          // One run that failed is eight pictures without captions, not a
          // pass that stops: they come round again next time.
          console.error("Image index: the computer couldn't look at a batch:", e?.message || e);
          went = e;
        }
      }
      // Nothing at all came back, so the reason is the whole story. It
      // used to be logged here and thrown away, and what reached the
      // screen was "your computer answered but said nothing about the
      // pictures" — true, and no use to anybody: a refusal, a missing
      // tool, a turn limit and a malformed answer all look like that.
      if (!out.size && went) throw went;
      return out;
    },
  };
}

/** The API. Only ever used when the owner has asked for it. */
export function apiLooker(client: Anthropic): Looker {
  return {
    where: "api",
    chunk: AT_ONCE,
    async look(batch, onSome) {
      const out = new Map<string, string>();
      await inParallel(batch, AT_ONCE, async ({ pic, kind, data }) => {
        const res = await client.messages.create({
          model: CAPTION_MODEL,
          max_tokens: 150,
          messages: [{
            role: "user",
            content: [
              { type: "image", source: { type: "base64", media_type: `image/${kind}` as any, data } },
              { type: "text", text: `${CAPTION_ASK}\n\nIts filename is "${pic.name}" and it is filed under "${pic.folder || "the top level"}", which may or may not be a clue.` },
            ],
          }],
        });
        await ledger.record(CAPTION_MODEL, res.usage);
        const caption = tidyCaption(res.content.filter((b) => b.type === "text").map((b: any) => b.text).join(" "));
        if (!caption) return;
        out.set(pic.fileId, caption);
        await tell(onSome, new Map([[pic.fileId, caption]]));
      });
      return out;
    },
  };
}

export async function captionSome(
  looker: Looker, todo: Pic[], onOne?: (done: number) => void,
): Promise<{ done: number; failed: number; fullSized: number; noFetch: number; noCaption: number; why: string | null }> {
  let done = 0, failed = 0, fullSized = 0, noFetch = 0, noCaption = 0;
  let why: string | null = null;
  const blame = (what: string) => { if (!why) why = what.slice(0, 200); };

  /** Get one picture small enough to hand over, or say why not. */
  const fetchOne = async (pic: Pic, into: Shot[]) => {
    try {
      const small = await thumbnailBase64(pic.thumb, LOOK_WIDTH);
      if (!small) fullSized++;
      const raw = small ?? (await getImageBase64(pic.fileId));
      const img = mediaOf(raw);
      if (!img) { failed++; noFetch++; blame(`${pic.name} isn't a picture this can read`); return; }
      into.push({ pic, kind: img.media.replace("image/", ""), data: img.data });
    } catch (e: any) {
      console.error(`Image index: couldn't fetch ${pic.name}:`, e?.message || e);
      failed++; noFetch++;
      blame(`couldn't get the pictures from Drive: ${e?.message || e}`);
    }
  };

  /**
   * One run's worth at a time, fetched and looked at and written down,
   * then the next.
   *
   * It used to fetch the whole lot — two hundred and forty pictures,
   * whole-size for any Drive had no small copy of — before asking about
   * a single one. So the first sign that anything was happening was two
   * hundred and forty downloads away, which on a big library is ten
   * minutes of a spinner next to a zero, and all of it sat in memory at
   * once on the way there.
   */
  const run = looker.chunk ?? AT_ONCE;

  /**
   * Dead runs in a row before it stops and says so.
   *
   * Getting nowhere is a fault, not something to be patient about, and
   * in runs of eight a whole batch is thirty of them: twenty minutes of
   * a spinner beside a zero, which is the thing that has wasted the most
   * time here. Three is under a minute. One that works resets it.
   */
  const GIVE_UP_AFTER = 3;
  let deadRuns = 0;

  for (let i = 0; i < todo.length; i += run) {
    // Stopping on purpose takes effect here, not in twenty minutes.
    if (state.paused) break;
    const some = todo.slice(i, i + run);
    const batch: Shot[] = [];
    await inParallel(some, Math.min(AT_ONCE, run), (pic) => fetchOne(pic, batch));
    if (!batch.length) continue;

    // Looked up without regard for case. An id that came back with one
    // letter in the wrong case is still that picture, and throwing the
    // caption away over it means doing the whole thing again for nothing.
    // Matched loosely on purpose. 1.3 names each picture by its forty
    // character Drive id and asks Claude to repeat it back; 1.4 numbers
    // them 1 to 8. Either is fine, and so is one that comes back with
    // its extension still on, or a letter in the wrong case. A caption
    // thrown away over that is eighteen seconds of the computer's work
    // binned for a reason nobody would defend.
    const loose = (id: string) => String(id).trim().replace(/\.[a-z0-9]{1,5}$/i, "").toLowerCase();
    const byId = new Map(batch.map((b) => [loose(b.pic.fileId), b.pic]));
    const wrote = new Set<string>();
    const keep = async (said: Map<string, string>) => {
      for (const [id, raw] of Array.from(said)) {
        const pic = byId.get(loose(id));
        if (!pic || wrote.has(pic.fileId)) continue;
        const shot = { pic };
        const caption = tidyCaption(raw);
        if (!caption) continue;
        try {
          await remember({ ...shot.pic, caption, thumb: undefined } as Pic);
          wrote.add(shot.pic.fileId);
          done++;
          onOne?.(done);
        } catch (e: any) {
          console.error(`Image index: couldn't write down ${shot.pic.name}:`, e?.message || e);
          failed++;
          blame(`couldn't write the captions down: ${e?.message || e}`);
        }
      }
    };

    let said: Map<string, string>;
    try {
      said = await looker.look(batch, keep);
    } catch (e: any) {
      console.error("Image index: the looker couldn't answer:", e?.message || e);
      blame(looker.where === "pc"
        ? `your computer couldn't look at them: ${e?.message || e}`
        : `the API couldn't look at them: ${e?.message || e}`);
      failed += batch.length - wrote.size;
      noCaption += batch.length - wrote.size;
      deadRuns = wrote.size ? 0 : deadRuns + 1;
      if (deadRuns >= GIVE_UP_AFTER) break;
      continue;
    }

    // A looker that only answers at the end, and then the ones nothing
    // was said about at all.
    await keep(said);
    for (const { pic } of batch) {
      if (wrote.has(pic.fileId)) continue;
      failed++; noCaption++;
      blame(looker.where === "pc"
        ? "your computer answered but said nothing about the pictures"
        : "the model answered but said nothing about the pictures");
    }

    deadRuns = wrote.size ? 0 : deadRuns + 1;
    if (deadRuns >= GIVE_UP_AFTER) break;
  }
  return { done, failed, fullSized, noFetch, noCaption, why };
}

// --- finding one -----------------------------------------------------------------

/** Words nobody searches by. */
const NOISE = new Set([
  "a", "an", "the", "of", "for", "with", "and", "or", "in", "on", "at", "to", "it", "its",
  "is", "are", "that", "this", "some", "any", "picture", "image", "icon", "art", "png", "jpg", "jpeg", "webp",
]);

/** The words in a bit of text, singular, lowercase, worth matching on. */
export function words(text: string): string[] {
  return String(text ?? "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, " ")
    .split(" ")
    .filter((w) => w.length > 2 && !NOISE.has(w))
    // "spears" and "spear" are the same search.
    .map((w) => (w.length > 4 && w.endsWith("s") && !w.endsWith("ss") ? w.slice(0, -1) : w));
}

/**
 * How well a picture answers "I'm looking for ...".
 *
 * The caption counts for most, because somebody looked at the picture to
 * write it. The folder counts next: a library sorted into Weapons and
 * Potions is already half a description. The filename counts least, because
 * it is the thing that cannot be trusted — but a file actually called
 * "spear.png" should still win, so it is not nothing.
 */
export function score(want: string, pic: Pic): number {
  const asked = new Set(words(want));
  if (!asked.size) return 0;
  const weigh = (text: string, each: number) => {
    let n = 0;
    for (const w of Array.from(new Set(words(text)))) if (asked.has(w)) n += each;
    return n;
  };
  return weigh(pic.caption, 3) + weigh(pic.folder, 2) + weigh(pic.name, 1);
}

/** The best few for what was asked, best first. Nothing scoring zero. */
export function bestOf(want: string, pics: Iterable<Pic>, limit = 5, skip?: Set<string>): { pic: Pic; score: number }[] {
  const scored = Array.from(pics)
    .filter((pic) => !skip?.has(pic.fileId))
    .map((pic) => ({ pic, score: score(want, pic) }))
    .filter((s) => s.score > 0);
  scored.sort((a, b) => b.score - a.score || a.pic.name.localeCompare(b.pic.name));
  return scored.slice(0, limit);
}

/**
 * The same search, giving ground until something matches.
 *
 * A caption and a request have to share a word, so one sentence that
 * happens to share none finds nothing at all and the sheet goes out as a
 * grey box. "A small clay jar of crushed ember peppers" finds nothing if
 * no caption says peppers; "jar" finds a jar.
 *
 * So: the whole phrase, then each word in it on its own, longest first,
 * because the longest word is usually the noun. Something matching
 * loosely beats nothing, and the GM can change a picture in two clicks.
 */
/**
 * The best picture for some words, with the option of ruling some out.
 *
 * `skip` is what makes "give me a different one" mean anything. The
 * search is the same every time, so without it the answer to that is
 * the picture the sheet already has, saved over the top of itself,
 * which looks exactly like nothing happening.
 */
export function bestEffort(wants: string[], pics: Iterable<Pic>, skip?: Set<string>): { pic: Pic; score: number } | null {
  const all = skip?.size ? Array.from(pics).filter((p) => !skip.has(p.fileId)) : Array.from(pics);
  const tried = new Set<string>();
  const queue: string[] = [];
  for (const want of wants) {
    const text = String(want ?? "").trim();
    if (text) queue.push(text);
  }
  // Then the words themselves, longest first.
  const loose = Array.from(new Set(queue.flatMap((w) => words(w)))).sort((a, b) => b.length - a.length);
  for (const phrase of [...queue, ...loose]) {
    const key = phrase.toLowerCase();
    if (tried.has(key)) continue;
    tried.add(key);
    const hit = bestOf(phrase, all, 1)[0];
    if (hit && skip?.has(hit.pic.fileId)) continue;
    if (hit) return hit;
  }
  return null;
}

/** Search what has been looked at. */
export async function lookFor(want: string, limit = 5): Promise<{ pic: Pic; score: number }[]> {
  return bestOf(want, (await savedCaptionsOrNone()).values(), limit);
}

// --- how fast, and how much longer ------------------------------------------------

/** Enough runs to mean something. Below this it is one sample and a guess. */
const ENOUGH = 3;
/** Only the recent past counts: a computer that wakes up should be believed. */
const REMEMBER_FOR = 15 * 60_000;

/**
 * How fast it is getting through them, and therefore how much longer.
 *
 * Measured rather than assumed, because the answer depends entirely on the
 * computer: how quickly Claude reads eight pictures there, how fast the
 * connection is, whether somebody is also playing a game on it. A number
 * worked out from a constant would be wrong for everybody.
 *
 * Two things it deliberately does not do. It does not count time while
 * paused, or stopping overnight teaches it that it does one picture an
 * hour and the answer becomes "about a year". And it only looks at the
 * last quarter of an hour, so a bad patch early on stops mattering once
 * it is going properly.
 */
export class Pace {
  private marks: { at: number; n: number }[] = [];
  private since: number | null = null;
  constructor(private readonly clock: () => number = Date.now) {}

  /** Some pictures just got finished. */
  did(n: number): void {
    const at = this.clock();
    if (this.since === null) this.since = at;
    this.marks.push({ at, n });
    const from = at - REMEMBER_FOR;
    while (this.marks.length > 1 && this.marks[0].at < from) this.marks.shift();
  }

  /** Paused. The clock stops with it. */
  stopped(): void { this.marks = []; this.since = null; }
  /** Going again. Nothing is held against it for the time it was off. */
  started(): void { this.marks = []; this.since = null; }
  /** A new pass: the old pace is about a different pile of pictures. */
  reset(): void { this.stopped(); }

  /** Pictures a minute, or null while it is too early to say. */
  perMinute(): number | null {
    if (this.marks.length < ENOUGH || this.since === null) return null;
    const spent = this.marks[this.marks.length - 1].at - this.since;
    if (spent <= 0) return null;
    const done = this.marks.reduce((t, m) => t + m.n, 0);
    return (done / spent) * 60_000;
  }

  /** Milliseconds until the last one, or null while it is too early to say. */
  leftMs(left: number): number | null {
    const rate = this.perMinute();
    if (!rate || left <= 0) return null;
    return (left / rate) * 60_000;
  }
}

/** Said in words. Shared with the panel so both say the same thing. */
export { etaWords } from "@shared/agnostic/howLongLeft";

// --- how far along ---------------------------------------------------------------

export interface IndexState {
  ready: boolean;
  /**
   * Has a pass ever got to the end with everything looked at?
   *
   * Not the same as "some captions exist". A library a quarter looked at
   * answers most searches with nothing at all, and a sheet with no picture
   * goes out looking finished. So anything that wants a picture waits for
   * this rather than for the first caption.
   */
  complete: boolean;
  /** Pictures in the library. Null when it hasn't been looked at yet. */
  total: number | null;
  indexed: number;
  /** True while a pass is running. */
  working: boolean;
  lastError: string | null;
  /**
   * What went wrong with the pictures themselves, as it happens.
   *
   * A pass that runs for an hour and reports "0 of 8,476" with no error
   * is the worst possible thing to be shown: it looks like patience is
   * the answer when something is broken. These say which half broke, and
   * the first reason in plain words, so a pass that is achieving nothing
   * says so instead of spinning.
   */
  couldNotFetch: number;
  couldNotCaption: number;
  why: string | null;
  /**
   * Walking Drive to see what is in there.
   *
   * A few hundred folder listings, minutes long on a big library, and
   * nothing to show for it. Said out loud rather than left as a silence
   * that looks like a hang.
   */
  counting: boolean;
  /** Pictures found so far while counting. */
  found: number;
  /**
   * Folders opened so far while counting.
   *
   * A big library is mostly folders, so the picture count can legitimately
   * sit at zero for a while. A folder count that is climbing is how you
   * tell that from a walk that has died.
   */
  folders: number;
  /**
   * Stopped on purpose by the owner, and still stopped after a restart.
   *
   * The computer gets turned off at night. Without this the only way to
   * stop is to turn it off mid-run, which loses that run and leaves the
   * server asking a computer that is not there.
   */
  paused: boolean;
  /**
   * Why no pass is running, when one should be.
   *
   * The computer being asleep is the usual answer, and it used to go to
   * the server log only. The panel said "it carries on by itself" while
   * nothing was carrying on, which is worse than saying nothing at all.
   */
  whyNotStarting: string | null;
  /** Pictures a minute, measured. Null until there is enough to say. */
  perMinute: number | null;
  /** How much longer, in milliseconds. Null until there is enough to say. */
  etaMs: number | null;
}

let state: IndexState = {
  ready: false, complete: false, total: null, indexed: 0, working: false, lastError: null,
  couldNotFetch: 0, couldNotCaption: 0, why: null,
  counting: false, found: 0, folders: 0, paused: false, whyNotStarting: null, perMinute: null, etaMs: null,
};
let pass: Promise<void> | null = null;
const pace = new Pace();

export function indexState(): IndexState {
  const left = state.total === null ? 0 : Math.max(0, state.total - state.indexed);
  return {
    ...state,
    ready: libraryReady(),
    perMinute: state.working ? pace.perMinute() : null,
    etaMs: state.working ? pace.leftMs(left) : null,
  };
}

/**
 * Wait for whatever is running to stop.
 *
 * Pausing lets the pass wind down rather than killing it, which takes as
 * long as the run of eight it is on. Pressing play inside that window used
 * to be handed the dying pass, which then ended, leaving nothing running
 * and a play button that had visibly done nothing.
 */
export async function whenIdle(): Promise<void> {
  for (let i = 0; i < 60 && pass; i++) {
    await pass.catch(() => {});
    if (!pass) return;
    await new Promise((r) => setTimeout(r, 250));
  }
}

/**
 * Say why no pass is running, or null to say one just started.
 *
 * Called by whatever tried to start one, so the reason reaches the panel
 * instead of only the server log.
 */
export function notStarting(why: string | null): void {
  state = { ...state, whyNotStarting: why };
}

/** Is a pass meant to be running? Read once at boot, then kept here. */
export function isPaused(): boolean { return state.paused; }

/**
 * Stop, or start again.
 *
 * Stopping does not throw anything away: every run of eight is already
 * written down, so starting again picks up exactly where it stopped. It
 * takes effect between runs, which on the computer is seconds rather than
 * the half hour a batch of 240 takes.
 */
export function setPaused(on: boolean): void {
  if (state.paused === on) return;
  state = { ...state, paused: on };
  if (on) pace.stopped();
  else pace.started();
}

/**
 * How many pictures have never been looked at.
 *
 * The only way to know what is in Drive is to walk it, which is a few
 * hundred listings and no model spend, so the answer is kept for a while
 * rather than worked out per request. Null when it cannot tell: the
 * library is not set up, or Drive would not answer.
 *
 * This is what makes the button unnecessary. Something that wants a
 * picture asks this first, and a library that is half looked at is a
 * library that will hand back the best of the half it has seen, which is
 * confidently wrong rather than slow.
 */
let counted: { at: number; all: Pic[] } | null = null;
let counting: Promise<Pic[]> | null = null;
const COUNT_GOOD_FOR = 10 * 60_000;

/**
 * What is in the library, walked at most once in a while.
 *
 * Every pass used to walk it twice: once to ask how many were left, then
 * again to do the work. On a library this size that is two lots of a few
 * hundred Drive listings before a single picture gets looked at, and the
 * second one is the twenty minutes of "Counting" with nothing to show.
 *
 * Also shared while it is happening, so two things asking at once get one
 * walk between them rather than one each.
 */
/** Has a walk ever come back with pictures in it? */
let everSawPictures = false;
export function walkedSomethingOnce(): boolean { return everSawPictures; }

/** Was the last walk one that came back with nothing it should have had? */
let lastWalkEmpty = false;

export async function libraryNow(onSoFar?: (pictures: number, folders: number) => void): Promise<Pic[]> {
  const now = Date.now();
  if (counted && now - counted.at <= COUNT_GOOD_FOR) return counted.all;
  if (counting) return counting;
  counting = (async () => {
    try {
      const all = await walkLibrary(onSoFar);
      // A walk that came back with nothing, where something was known
      // before, is Drive saying no rather than a library being emptied.
      // Keeping the old answer beats replacing it with a wrong one.
      lastWalkEmpty = emptyIsSuspicious(all.length, everSawPictures ? (counted?.all.length ?? 1) : null);
      if (lastWalkEmpty) {
        state = { ...state, lastError: "Drive didn't list anything in the picture library." };
        return counted?.all ?? [];
      }
      if (all.length) everSawPictures = true;
      counted = { at: Date.now(), all };
      state = { ...state, total: all.length };
      return all;
    } finally {
      counting = null;
    }
  })();
  return counting;
}

/**
 * How many pictures have never been looked at, or null if it cannot tell.
 *
 * Null matters as much as the number. Everything that decides whether to
 * start a pass stops when there is nothing left, and a walk Drive refused
 * also counts zero. That is how the server went quiet with no pass
 * running, no count, no error and nothing on screen to press.
 */
export async function notLookedAt(): Promise<number | null> {
  if (!(await libraryUsable())) return null;
  try {
    const all = await libraryNow();
    if (lastWalkEmpty) return null;
    const have = await savedCaptions();
    return Math.max(0, all.length - have.size);
  } catch (e: any) {
    console.error("Image index: couldn't count the library:", e?.message || e);
    return null;
  }
}

/**
 * Is there library left to look at?
 *
 * `left` comes from the library and the captions already written down.
 * `complete` is a flag in this process's memory, which every redeploy
 * sets back to false however much has been looked at, so it is only
 * the answer when the count could not be had at all — a walk that
 * fails gives nothing rather than zero, and reading nothing as "all
 * done" would let a half looked at library through.
 *
 * Getting this the wrong way round is what had the smith telling the
 * GM their library was not looked at yet, on the line directly below
 * one saying 8,476 pictures, all looked at.
 */
export function moreToLookAt(left: number | null, complete: boolean): boolean {
  return left === null ? !complete : left > 0;
}

/** The count is stale the moment a pass adds to it. For tests, too. */
export function forgetCount(): void { counted = null; counting = null; lastWalkEmpty = false; }

/**
 * Look at everything in the library that hasn't been looked at yet.
 *
 * One pass at a time however many times it is asked for, and it writes each
 * caption down as it goes — so stopping, restarting or failing halfway keeps
 * everything already done.
 */
export function indexLibrary(looker: Looker): Promise<void> {
  if (pass) return pass;
  if (state.paused) return Promise.resolve();
  pass = (async () => {
    pace.reset();
    state = { ...state, working: true, lastError: null, counting: true, found: 0, folders: 0 };
    try {
      // Counting is minutes of silence on a big library, so it says what it
      // has found as it goes — and the same walk the count used, rather
      // than a second one straight after it.
      const knownBefore = state.total;
      const all = await libraryNow((pictures, folders) => {
        state = { ...state, found: pictures, folders };
      });
      if (emptyIsSuspicious(all.length, knownBefore)) {
        state = { ...state, counting: false, lastError: "Drive didn't list anything in the picture library. Nothing was marked as done." };
        return;
      }
      let have: Map<string, Pic>;
      try {
        have = await savedCaptions();
      } catch (e: any) {
        // Never "so none of them are done". That reads the whole library
        // as still to do and starts it over with every caption still in
        // the table.
        state = {
          ...state, counting: false,
          lastError: `Couldn't read what has already been looked at, so nothing was looked at again (${String(e?.message || e).slice(0, 120)}).`,
        };
        return;
      }
      const already = all.filter((p) => have.has(p.fileId)).length;
      state = { ...state, counting: false, total: all.length, indexed: already, couldNotFetch: 0, couldNotCaption: 0, why: null };
      // Only what has never been looked at. The captions live in the
      // database, so a second pass costs nothing for everything already
      // done: a library that grew by ten pictures is ten pictures of work,
      // not eight thousand.
      const todo = all.filter((p) => !have.has(p.fileId));
      // A fresh walk, so what we knew about being finished is out of date.
      state = { ...state, complete: todo.length === 0 };
      let done = 0, big = 0;
      const startedAt = looker.where === "api" ? (await ledger.budget()).usedMicro : 0;
      for (let i = 0; i < todo.length; i += BATCH) {
        if (state.paused) break;
        const from = already + done;
        let last = 0;
        const { done: n, fullSized, noFetch, noCaption, why } = await captionSome(looker, todo.slice(i, i + BATCH), (k) => {
          state = { ...state, indexed: from + k };
          pace.did(k - last);
          last = k;
        });
        done += n;
        big += fullSized;
        state = {
          ...state,
          couldNotFetch: state.couldNotFetch + noFetch,
          couldNotCaption: state.couldNotCaption + noCaption,
          why: state.why ?? why,
        };
        // Getting nowhere is not patience, it is a fault. Stop and say so
        // rather than grinding through eight thousand of the same failure.
        if (n === 0 && (noFetch || noCaption)) {
          state = { ...state, lastError: state.why ?? "nothing could be looked at" };
          break;
        }
        state = { ...state, indexed: already + done };
        // The month's cap is the API's cap, and this spends against it, so
        // it is checked between runs rather than only at the start.
        // Only the API spends. On the computer there is nothing to cap.
        if (looker.where === "api" && !(await ledger.budget()).room) {
          state = { ...state, lastError: "the month's API budget ran out partway" };
          break;
        }
      }
      // Got to the end of the list with nothing left and nothing wrong.
      // Stopping on purpose is neither: there is more to do, and nothing
      // went wrong, so it is left as it is for next time.
      if (!state.lastError && !state.paused) state = { ...state, complete: true };
      if (done) {
        const spent = looker.where === "api" ? (await ledger.budget()).usedMicro - startedAt : 0;
        console.log(
          `[images] looked at ${done} picture(s) on the ${looker.where === "pc" ? "owner's computer, for nothing" : `API, for ${ledger.usd(spent)}`}` +
          `${big ? `; ${big} had no small copy and were read whole, which costs about thirty times as much each` : ""}`,
        );
      }
    } catch (e: any) {
      console.error("Image index: the pass failed:", e?.message || e);
      state = { ...state, lastError: String(e?.message || e).slice(0, 200) };
    } finally {
      state = { ...state, working: false, counting: false };
      pass = null;
    }
  })();
  return pass;
}

/**
 * Which library file a saved picture came from, if it came from one.
 *
 * This is how "give me a different picture" knows which one to leave
 * out. The portrait on a sheet is a URL to a stored copy, not the
 * library file, so without asking there is no way back to it.
 */
export async function sourceOfPicture(url: string): Promise<string | null> {
  const id = String(url ?? "").split("/").pop() ?? "";
  if (!id) return null;
  try {
    const { pictureSource } = await import("./agnostic/images");
    return await pictureSource(id);
  } catch (e: any) {
    console.error("Image index: couldn't tell where a picture came from:", e?.message || e);
    return null;
  }
}

/** Library pictures already tried on a sheet. Never throws. */
export async function triedOn(noteId: string): Promise<Set<string>> {
  try {
    const { picturesTried } = await import("./agnostic/images");
    return new Set(await picturesTried(noteId));
  } catch (e: any) {
    console.error("Image index: couldn't read a sheet's picture history:", e?.message || e);
    return new Set();
  }
}

/** Note one down, so the next ask moves on. Never throws. */
export async function noteTried(noteId: string, source: string): Promise<void> {
  try {
    const { rememberPicture } = await import("./agnostic/images");
    await rememberPicture(noteId, source);
  } catch (e: any) {
    console.error("Image index: couldn't record a picture:", e?.message || e);
  }
}

/** Back to the start, for a sheet that has been through the lot. */
export async function startOver(noteId: string): Promise<void> {
  try {
    const { forgetPictures } = await import("./agnostic/images");
    await forgetPictures(noteId);
  } catch (e: any) {
    console.error("Image index: couldn't clear a picture history:", e?.message || e);
  }
}

/**
 * A library picture, saved here so a sheet can point at it.
 *
 * Copied rather than linked, the same as picking one by hand: a sheet that
 * pointed at Drive would go blank the day somebody tidied a folder.
 */
export async function saveFor(fileId: string): Promise<string> {
  const raw = await getImageBase64(fileId);
  const img = mediaOf(raw);
  if (!img) throw new Error("that file isn't a picture this can use");
  const { saveAgImage } = await import("./agnostic/images");
  // The library file it came from goes on the saved picture. Without
  // this nothing ever recorded a source, so "give me a different one"
  // had nothing to rule out, scored the same library the same way,
  // and handed back the picture the sheet already had.
  return saveAgImage(Buffer.from(img.data, "base64"), fileId);
}
