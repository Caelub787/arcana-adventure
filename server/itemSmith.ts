/**
 * The item smith: describing things in a conversation and having them made.
 *
 * This is the one place in the app that talks to the Claude API.
 *
 * Who can use it
 * --------------
 * Nobody, unless the deployment says otherwise. The feature needs
 * ITEM_SMITH_OWNER_EMAIL set in the server's own environment, plus at least
 * one way of answering: ANTHROPIC_API_KEY, or ITEM_SMITH_AGENT_SECRET for
 * the owner's own computer (see ./itemSmithPc). With the owner unnamed, or
 * with no way to answer, every route behaves as though the feature does not
 * exist. When it is set up, the only person who gets through is the one
 * whose account email matches ITEM_SMITH_OWNER_EMAIL.
 *
 * That check reads the email off the user row for the id in the *server's*
 * session — never off anything the browser sent. A browser cannot ask to be
 * somebody else, because it is never asked who it is.
 *
 * The key lives in the server environment and is read here. It is never
 * returned to a client, never written into a response, never logged, and
 * never put on a sheet. A caller sends a description and gets back sheets;
 * nothing of the credential travels with it. The same goes for the computer's
 * shared secret: a browser is never told it and never needs it, because a
 * browser never talks to the computer.
 *
 * What it costs
 * -------------
 * Two things keep this inside a budget rather than hoping:
 *
 *   The cache. Everything the smith knows — how the app works, this
 *   campaign's templates, what it already holds — is several thousand tokens
 *   and identical on every request, so it is sent as cached blocks and read
 *   back at a twentieth of the price. That is the difference between a
 *   conversation costing pennies and costing pounds.
 *
 *   The ledger. Every call's real token usage is priced and written down,
 *   and the month's total is checked before the next call starts. At the cap
 *   the smith stops. See ./itemSmithBudget.
 *
 * How a turn works
 * ----------------
 * The model is given two tools and left to choose. If the request is clear
 * it calls `draft` and the sheets are made. If something it cannot guess is
 * missing it just replies, and the reply is a question. Nothing about the
 * conversation forces it down either path, which is why it can do both.
 */
import Anthropic from "@anthropic-ai/sdk";
import { agentSecret } from "./itemSmithPc";

/** Sonnet: sharp enough to fill a template correctly, a fifth the price of Opus. */
export const MODEL_FOR_SMITH = process.env.ITEM_SMITH_MODEL || "claude-sonnet-5-5";
/** How hard it thinks. Medium suits multi-step tool use; "low" is cheaper and blunter. */
export const EFFORT_FOR_SMITH = (process.env.ITEM_SMITH_EFFORT || "medium") as "low" | "medium" | "high";
/** Room for a reply plus a handful of sheets in one tool call. */
export const MAX_TOKENS = 4000;
/**
 * How many times round the make-a-tool-call loop in one turn.
 *
 * A bound rather than a guess: without it a confused model can call tools
 * back and forth until the budget notices, and the budget is the last line
 * of defence, not the first.
 *
 * Six because a single reasonable request can now be make, tune, picture,
 * give and then say so — five — and a turn that runs out of rounds halfway
 * through a list of sheets is worse than one that costs a round more.
 */
export const MAX_STEPS = 6;

export interface Smith {
  /** The account allowed to use it, lower-cased. */
  ownerEmail: string;
  /**
   * The API client, or null when the deployment has no key at all and the
   * smith runs only on the owner's own computer. A deployment can be set up
   * either way round, or both: both is the point, since one is the other's
   * stand-in.
   */
  api: Anthropic | null;
}

/**
 * The smith, or null when the deployment has not set it up.
 *
 * Built per call rather than kept in a module variable, so changing the
 * environment takes effect on the next restart without a stale client
 * holding an old key.
 */
export function itemSmith(): Smith | null {
  const apiKey = (process.env.ANTHROPIC_API_KEY || "").trim();
  const ownerEmail = (process.env.ITEM_SMITH_OWNER_EMAIL || "").trim();
  if (!ownerEmail) return null;
  // Either way of answering will do, and neither is required: a key, or the
  // owner's own computer polling for work. With neither there is nothing
  // behind the feature, so it stays switched off.
  if (!apiKey && !agentSecret()) return null;
  return { ownerEmail: ownerEmail.toLowerCase(), api: apiKey ? new Anthropic({ apiKey }) : null };
}

/** Is this the account the deployment named? Compared on the server's own record. */
export function isSmithOwner(smith: Smith, email: string | null | undefined): boolean {
  return !!email && email.trim().toLowerCase() === smith.ownerEmail;
}

// Where it all lands. Shared with the browser, which reads the same folders
// back off a sheet to decide what is waiting — see shared/agnostic/smithFolders.
export {
  SMITH_ROOT, SMITH_WAITING, SMITH_APPROVED,
  pendingFolderFor, approvedFolderFor, workingFolderFor, isPending, isWorking, isDraft, isSmithMade,
} from "@shared/agnostic/smithFolders";

/**
 * The two things the smith can do.
 *
 * Values are a list of key/value pairs rather than an object with arbitrary
 * keys, for two reasons: a strict schema cannot describe a free-form map, and
 * taking every value as a string lets the server coerce each one using the
 * type the field actually declares, instead of trusting the model to know
 * that "5" and 5 are different.
 */
const VALUE_LIST = {
  type: "array" as const,
  description: "The values to set, by key. Only keys the chosen template lists.",
  items: {
    type: "object" as const,
    properties: {
      key: { type: "string" as const, description: "The value's key, e.g. damage_bonus" },
      value: { type: "string" as const, description: "What to set it to, written out. Numbers as digits, tick boxes as true/false." },
    },
    required: ["key", "value"],
    additionalProperties: false,
  },
};

export const SMITH_TOOLS: Anthropic.Tool[] = [
  {
    name: "draft",
    description:
      "Make one or more sheets and put them in the GM's review folder. Use this once you know what to make, " +
      "put every sheet the GM asked for in a single call, not one call each. Nothing is final: the GM approves, " +
      "edits or discards each one afterwards.",
    input_schema: {
      type: "object",
      properties: {
        sheets: {
          type: "array",
          description: "Every sheet to make in this turn.",
          items: {
            type: "object",
            properties: {
              template: { type: "string", description: "The exact name of a template from this campaign." },
              name: { type: "string", description: "What the sheet is called." },
              type: {
                type: "string",
                description:
                  "What KIND of sheet this is, exactly as the template list spells it: \"item\", \"weapon_type\", " +
                  "\"ability\", \"ability_aspect\", \"species\", \"trait\". A weapon somebody swings is an \"item\"; " +
                  "\"weapon_type\" is the kind of weapon, which is a separate sheet. If this and the template " +
                  "disagree, this wins, so say what you are actually making.",
              },
              values: VALUE_LIST,
              note: { type: "string", description: "One short line for the GM on what you made and why." },
            },
            required: ["template", "type", "name", "values", "note"],
            additionalProperties: false,
          },
        },
      },
      required: ["sheets"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "tune",
    description:
      "Change a roll on any sheet, waiting for review or already in play: its die, how many dice, its flat bonus, " +
      "and what it costs to use. This is how a weapon gets the right damage die and an ability aspect gets the right " +
      "energy cost: those live on the roll, not among the sheet's values, so setting a value cannot reach them. " +
      "Only the parts you name are changed. A change to the copy on a character also changes the item it was copied " +
      "from; set every_copy for every copy. On a sheet you are making this turn, do it BEFORE giving it, so the copy " +
      "handed over has it.",
    input_schema: {
      type: "object",
      properties: {
        rolls: {
          type: "array",
          description: "Every roll to change in this turn.",
          items: {
            type: "object",
            properties: {
              sheet: { type: "string", description: "The sheet, by its exact name or its id." },
              on: { type: "string", description: "Whose: the character (or other sheet) it is on, when the GM means one person's copy, \"the bow Candace has\". \"\" when they mean the item itself." },
              every_copy: { type: "boolean", description: "true to change every copy of it people are carrying too, \"all the players' daggers\". false changes the sheet named and the item it was copied from." },
              roll: { type: "string", description: "Which roll, by the name on the button, \"Damage\", \"Attack\", \"Use\"." },
              die: { type: "string", description: "Die size as digits: \"6\" for a d6, \"20\" for a d20. Empty to leave it." },
              count: { type: "string", description: "How many dice, as digits. Empty to leave it." },
              bonus: { type: "string", description: "A flat bonus: digits, or the key of a value on this sheet. Empty to leave it." },
              costs: {
                type: "array",
                description: "What using it costs. Replaces whatever it cost before. [] for free.",
                items: {
                  type: "object",
                  properties: {
                    key: { type: "string", description: "What is spent, e.g. energy or focus." },
                    amount: { type: "string", description: "How much, as digits." },
                  },
                  required: ["key", "amount"],
                  additionalProperties: false,
                },
              },
              note: { type: "string", description: "One short line for the GM on what you changed." },
            },
            required: ["sheet", "on", "every_copy", "roll", "die", "count", "bonus", "costs", "note"],
            additionalProperties: false,
          },
        },
      },
      required: ["rolls"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "picture",
    description:
      "Find a picture in the GM's image library and put it on a sheet. Say what you want a picture OF, in plain " +
      "words: \"a steel spear\", \"a glass vial of red liquid\": never a filename: the files are not reliably " +
      "named and you have not seen them. Every picture has been looked at and described, and your words are " +
      "matched against those descriptions. Use it whenever the GM asks for pictures.",
    input_schema: {
      type: "object",
      properties: {
        pictures: {
          type: "array",
          description: "Every sheet to find a picture for in this turn.",
          items: {
            type: "object",
            properties: {
              sheet: { type: "string", description: "The sheet, by its exact name or its id." },
              looking_for: { type: "string", description: "What the picture should be of, in a few plain words." },
              note: { type: "string", description: "One short line for the GM." },
            },
            required: ["sheet", "looking_for", "note"],
            additionalProperties: false,
          },
        },
      },
      required: ["pictures"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "give",
    description:
      "Put a sheet onto another sheet: an item into a character's inventory, an ability onto a character, a trait " +
      "onto a species. Use this when the GM asks for something to be added to, given to, or put on a sheet, " +
      "including a sheet you have only just made. Say which sheet and which sheet it goes on, by name; where " +
      "exactly it lands is worked out from the receiving sheet's own lists, so you do not choose that. " +
      "Unlike draft and revise, this changes the campaign itself.",
    input_schema: {
      type: "object",
      properties: {
        gifts: {
          type: "array",
          description: "Everything to hand over in this turn.",
          items: {
            type: "object",
            properties: {
              sheet: { type: "string", description: "The sheet to give, by its exact name or its id." },
              to: { type: "string", description: "The sheet it goes onto, by its exact name or its id." },
              qty: { type: "string", description: "How many, as digits. \"1\" unless the GM said otherwise." },
              note: { type: "string", description: "One short line for the GM on what you did." },
            },
            required: ["sheet", "to", "qty", "note"],
            additionalProperties: false,
          },
        },
      },
      required: ["gifts"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "revise",
    description:
      "Change sheets, waiting for review or already in play, when the GM asks for an edit rather than something new. " +
      "Only the values you give are touched; the rest of the sheet is left as it is. A change to the copy on a " +
      "character also changes the item it was copied from; set every_copy for every copy.",
    input_schema: {
      type: "object",
      properties: {
        sheets: {
          type: "array",
          items: {
            type: "object",
            properties: {
              id: { type: "string", description: "The sheet, by its exact name or its id." },
              on: { type: "string", description: "Whose: the character (or other sheet) it is on, when the GM means one person's copy, \"the bow Candace has\". \"\" when they mean the item itself." },
              every_copy: { type: "boolean", description: "true to change every copy of it people are carrying too, \"all the players' daggers\". false changes the sheet named and the item it was copied from." },
              name: { type: "string", description: "A new name, or the current one to leave it." },
              values: VALUE_LIST,
              note: { type: "string", description: "One short line on what you changed." },
            },
            required: ["id", "on", "every_copy", "name", "values", "note"],
            additionalProperties: false,
          },
        },
      },
      required: ["sheets"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "strip",
    description:
      "Take a button off a sheet, when the template brought one the thing shouldn't have or the GM asks. " +
      "A potion that silences footsteps comes off the healing consumable template with Heal HP and Heal a wound on it; " +
      "those come off. Only buttons, and only ones that are wrong for what the thing is. On a sheet in play, only when the GM asked.",
    input_schema: {
      type: "object",
      properties: {
        buttons: {
          type: "array",
          items: {
            type: "object",
            properties: {
              sheet: { type: "string", description: "The exact name (or id) of the sheet." },
              on: { type: "string", description: "Whose: the character (or other sheet) it is on, when the GM means one person's copy, \"the bow Candace has\". \"\" when they mean the item itself." },
              every_copy: { type: "boolean", description: "true to change every copy of it people are carrying too, \"all the players' daggers\". false changes the sheet named and the item it was copied from." },
              button: { type: "string", description: "The button's name as the template lists it: \"Heal HP\", \"Attack\"." },
              note: { type: "string", description: "One short line on why it came off." },
            },
            required: ["sheet", "on", "every_copy", "button", "note"],
            additionalProperties: false,
          },
        },
      },
      required: ["buttons"],
      additionalProperties: false,
    },
    strict: true,
  },
  {
    name: "scrap",
    description:
      "Throw away sheets waiting in the review folder, when the GM says one of them is wrong and should go. " +
      "Only ever reaches sheets still waiting; nothing approved and nothing the GM made can be touched. " +
      "It cannot be undone, so only scrap what the GM asked you to, and make the replacement in the same turn " +
      "if they asked for one.",
    input_schema: {
      type: "object",
      properties: {
        sheets: {
          type: "array",
          items: {
            type: "object",
            properties: {
              sheet: { type: "string", description: "The exact name (or id) of a sheet that is waiting for review." },
              note: { type: "string", description: "One short line on why it went." },
            },
            required: ["sheet", "note"],
            additionalProperties: false,
          },
        },
      },
      required: ["sheets"],
      additionalProperties: false,
    },
    strict: true,
  },
];

/** A value as the model wrote it, turned into what the field's type wants. */
export function coerce(raw: string, type: string): number | string | boolean | null {
  const s = String(raw ?? "").trim();
  if (type === "number") {
    const n = Number(s.replace(/[^0-9.\-]/g, ""));
    return Number.isFinite(n) ? n : 0;
  }
  if (type === "boolean") return /^(true|yes|on|1|equipped)$/i.test(s);
  return s;
}

/** The text of a reply, with the tool calls left out. */
export function textOf(content: Anthropic.ContentBlock[]): string {
  return content.filter((b): b is Anthropic.TextBlock => b.type === "text").map((b) => b.text).join("").trim();
}

/** The tool calls in a reply. */
export function toolUsesOf(content: Anthropic.ContentBlock[]): Anthropic.ToolUseBlock[] {
  return content.filter((b): b is Anthropic.ToolUseBlock => b.type === "tool_use");
}
