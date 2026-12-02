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

/** Where a new one waits: "Item Smith/Waiting/Items". */
export const pendingFolderFor = (type: string) => childFolder(SMITH_WAITING, agTypeLabel(type) + "s");
/** Where an approved one sits until it is filed: "Item Smith/Approved/Items". */
export const approvedFolderFor = (type: string) => childFolder(SMITH_APPROVED, agTypeLabel(type) + "s");

/** Is this sheet still waiting to be looked at? */
export const isPending = (n: { folder?: string | null }) => inFolder(n.folder ?? "", SMITH_WAITING);
/** Anything the smith made, waiting or approved — until it is moved out. */
export const isSmithMade = (n: { folder?: string | null }) => inFolder(n.folder ?? "", SMITH_ROOT);
