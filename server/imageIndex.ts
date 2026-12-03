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
import { IMAGE_LIBRARY_ROOT_FOLDER_ID, listFolders, listImages, getImageBase64 } from "./googleDrive";
import * as ledger from "./itemSmithBudget";

const poolOf = async () => (await import("./db")).pool;

/** Cheap and quite good enough to say what a picture is of. */
export const CAPTION_MODEL = process.env.ITEM_SMITH_CAPTION_MODEL || "claude-haiku-5-5";
/** How many to look at in one go, so a long job is a series of short ones. */
export const BATCH = 12;

export interface Pic {
  fileId: string;
  name: string;
  /** Which folder of the library it is in — itself a strong hint. */
  folder: string;
  /** One sentence on what it shows. Empty until it has been looked at. */
  caption: string;
}

// --- walking the library ---------------------------------------------------------

/** Is the library set up at all? */
export const libraryReady = () => !!process.env.GOOGLE_API_KEY;

/**
 * Every picture in the library, with the folder it sits in.
 *
 * Walked a folder at a time rather than searched, because a search needs
 * something to search for and the whole point is that the names say little.
 */
export async function walkLibrary(): Promise<Pic[]> {
  const out: Pic[] = [];
  const seen = new Set<string>();
  const walk = async (id: string, path: string, depth: number): Promise<void> => {
    if (depth > 6 || seen.has(id)) return;
    seen.add(id);
    const [images, folders] = await Promise.all([listImages(id), listFolders(id)]);
    for (const f of images) out.push({ fileId: f.id, name: f.name, folder: path, caption: "" });
    for (const sub of folders) await walk(sub.id, path ? `${path}/${sub.name}` : sub.name, depth + 1);
  };
  await walk(IMAGE_LIBRARY_ROOT_FOLDER_ID, "", 0);
  return out;
}

// --- what has been looked at -----------------------------------------------------

export async function savedCaptions(): Promise<Map<string, Pic>> {
  const out = new Map<string, Pic>();
  try {
    const { rows } = await (await poolOf()).query(
      `SELECT file_id, name, folder, caption FROM ag_image_index WHERE caption <> ''`,
    );
    for (const r of rows) out.set(r.file_id, { fileId: r.file_id, name: r.name, folder: r.folder, caption: r.caption });
  } catch (e: any) {
    console.error("Image index: couldn't read it:", e?.message || e);
  }
  return out;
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

Name the thing plainly first — "a spear", "a leather bracer", "a glass vial of red liquid" — then two or three words on its look: material, colour, style. Then any other words somebody might search for it by.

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
export async function captionSome(client: Anthropic, todo: Pic[]): Promise<{ done: number; failed: number }> {
  let done = 0, failed = 0;
  for (const pic of todo) {
    try {
      const raw = await getImageBase64(pic.fileId);
      const img = mediaOf(raw);
      if (!img) { failed++; continue; }
      const res = await client.messages.create({
        model: CAPTION_MODEL,
        max_tokens: 150,
        messages: [{
          role: "user",
          content: [
            { type: "image", source: { type: "base64", media_type: img.media, data: img.data } },
            { type: "text", text: `${CAPTION_ASK}\n\nIts filename is "${pic.name}" and it is filed under "${pic.folder || "the top level"}", which may or may not be a clue.` },
          ],
        }],
      });
      await ledger.record(CAPTION_MODEL, res.usage);
      const caption = tidyCaption(res.content.filter((b) => b.type === "text").map((b: any) => b.text).join(" "));
      if (!caption) { failed++; continue; }
      await remember({ ...pic, caption });
      done++;
    } catch (e: any) {
      console.error(`Image index: couldn't look at ${pic.name}:`, e?.message || e);
      failed++;
    }
  }
  return { done, failed };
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
export function bestOf(want: string, pics: Iterable<Pic>, limit = 5): { pic: Pic; score: number }[] {
  const scored = Array.from(pics)
    .map((pic) => ({ pic, score: score(want, pic) }))
    .filter((s) => s.score > 0);
  scored.sort((a, b) => b.score - a.score || a.pic.name.localeCompare(b.pic.name));
  return scored.slice(0, limit);
}

/** Search what has been looked at. */
export async function lookFor(want: string, limit = 5): Promise<{ pic: Pic; score: number }[]> {
  return bestOf(want, (await savedCaptions()).values(), limit);
}

// --- how far along ---------------------------------------------------------------

export interface IndexState {
  ready: boolean;
  /** Pictures in the library. Null when it hasn't been looked at yet. */
  total: number | null;
  indexed: number;
  /** True while a pass is running. */
  working: boolean;
  lastError: string | null;
}

let state: IndexState = { ready: false, total: null, indexed: 0, working: false, lastError: null };
let pass: Promise<void> | null = null;

export function indexState(): IndexState {
  return { ...state, ready: libraryReady() };
}

/**
 * Look at everything in the library that hasn't been looked at yet.
 *
 * One pass at a time however many times it is asked for, and it writes each
 * caption down as it goes — so stopping, restarting or failing halfway keeps
 * everything already done.
 */
export function indexLibrary(client: Anthropic): Promise<void> {
  if (pass) return pass;
  pass = (async () => {
    state = { ...state, working: true, lastError: null };
    try {
      const all = await walkLibrary();
      const have = await savedCaptions();
      state = { ...state, total: all.length, indexed: all.filter((p) => have.has(p.fileId)).length };
      const todo = all.filter((p) => !have.has(p.fileId));
      for (let i = 0; i < todo.length; i += BATCH) {
        const { done } = await captionSome(client, todo.slice(i, i + BATCH));
        state = { ...state, indexed: state.indexed + done };
        // The month's cap is the API's cap, and this spends against it.
        if (!(await ledger.budget()).room) { state = { ...state, lastError: "the month's budget ran out partway" }; break; }
      }
    } catch (e: any) {
      console.error("Image index: the pass failed:", e?.message || e);
      state = { ...state, lastError: String(e?.message || e).slice(0, 200) };
    } finally {
      state = { ...state, working: false };
      pass = null;
    }
  })();
  return pass;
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
  return saveAgImage(Buffer.from(img.data, "base64"));
}
