/**
 * Where everything the item smith makes lives.
 *
 * Shared, because both ends need the same answer: the server files a draft
 * here, and the browser decides what is "waiting for you" by reading the
 * folder back off the sheet. Two copies of these strings is two chances for
 * the panel to go quietly empty, which is exactly what happened once.
 *
 * Under "Waiting" until it is approved, then under "Approved" — still the
 * smith's folder either way. It is not filed into the campaign proper on
 * approval, because where a thing belongs is a decision, and making it
 * silently on somebody's behalf is how a sheet ends up somewhere nobody
 * meant to put it. Approving says "this is good"; moving it says "this is
 * where it goes", and they are not the same act.
 *
 * A kind each underneath, so the browser shows Items, Recipes and the rest
 * as their own folders without anybody arranging it — a folder is only a
 * path written on the sheet.
 */
import { agTypeLabel } from "./types";
import { childFolder, inFolder } from "./folders";

export const SMITH_ROOT = "Item Smith";
export const SMITH_WAITING = childFolder(SMITH_ROOT, "Waiting");
export const SMITH_APPROVED = childFolder(SMITH_ROOT, "Approved");
/**
 * Made, but not finished.
 *
 * A sheet whose picture has not arrived yet. Nobody should be asked to
 * approve a thing that is still being built, and it should not land in
 * somebody's inventory as a grey box either, so it sits here until the
 * last piece is on and then moves to Waiting by itself.
 */
export const SMITH_WORKING = childFolder(SMITH_ROOT, "Finishing");

/** Where a new one waits: "Item Smith/Waiting/Items". */
export const pendingFolderFor = (type: string) => childFolder(SMITH_WAITING, agTypeLabel(type) + "s");
/** Where an approved one sits until it is filed: "Item Smith/Approved/Items". */
export const approvedFolderFor = (type: string) => childFolder(SMITH_APPROVED, agTypeLabel(type) + "s");
/** Where one still being finished sits: "Item Smith/Finishing/Items". */
export const workingFolderFor = (type: string) => childFolder(SMITH_WORKING, agTypeLabel(type) + "s");

/** Is this sheet finished, and waiting to be looked at? */
export const isPending = (n: { folder?: string | null }) => inFolder(n.folder ?? "", SMITH_WAITING);
/** Is it still being finished — waiting on its picture? */
export const isWorking = (n: { folder?: string | null }) => inFolder(n.folder ?? "", SMITH_WORKING);
/**
 * A draft of the smith's: finished and waiting, or still being finished.
 *
 * What everything that CHANGES a draft asks, because a sheet that is having
 * its picture put on is every bit as much the smith's to edit, tune or bin
 * as one sitting in the review list. Only "show it to the GM" asks the
 * narrower question.
 */
export const isDraft = (n: { folder?: string | null }) => isPending(n) || isWorking(n);
/** Anything the smith made, waiting or approved — until it is moved out. */
export const isSmithMade = (n: { folder?: string | null }) => inFolder(n.folder ?? "", SMITH_ROOT);
