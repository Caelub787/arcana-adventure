/**
 * Describing an item and having it made.
 *
 * This is the one place in the app that talks to the Claude API, and it is
 * deliberately narrow.
 *
 * Who can use it
 * --------------
 * Nobody, unless the deployment says otherwise. The feature needs BOTH
 * ANTHROPIC_API_KEY and ITEM_SMITH_OWNER_EMAIL set in the server's own
 * environment; with either missing every route below behaves as though it
 * does not exist. When they are set, the only person who gets through is the
 * one whose account email matches ITEM_SMITH_OWNER_EMAIL.
 *
 * That check reads the email off the user row for the id in the *server's*
 * session — never off anything the browser sent. A browser cannot ask to be
 * somebody else, because it is never asked who it is.
 *
 * The key
 * -------
 * Lives in the server environment and is read here. It is never returned to
 * a client, never written to a response, never logged, and never put in a
 * field on a sheet. A caller sends a description and gets back a suggestion;
 * nothing of the credential travels with it.
 */
import Anthropic from "@anthropic-ai/sdk";

/** Sonnet is quick and cheap enough to use freely; set the env to change it. */
export const MODEL_FOR_SMITH = process.env.ITEM_SMITH_MODEL || "claude-sonnet-5-5";

export interface Smith {
  /** The account allowed to use it, lower-cased. */
  ownerEmail: string;
  client: Anthropic;
}

/**
 * The smith, or null when the deployment has not set it up.
 *
 * Built per call rather than kept in a module variable so that changing the
 * environment takes effect on the next restart without a stale client
 * holding an old key.
 */
export function itemSmith(): Smith | null {
  const apiKey = process.env.ANTHROPIC_API_KEY;
  const ownerEmail = process.env.ITEM_SMITH_OWNER_EMAIL;
  if (!apiKey || !ownerEmail) return null;
  return { ownerEmail: ownerEmail.trim().toLowerCase(), client: new Anthropic({ apiKey }) };
}

/** Is this the account the deployment named? Compared on the server's own record. */
export function isSmithOwner(smith: Smith, email: string | null | undefined): boolean {
  return !!email && email.trim().toLowerCase() === smith.ownerEmail;
}
