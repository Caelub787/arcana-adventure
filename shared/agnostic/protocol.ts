// Agnostic realtime protocol (JSON over the /ws/agnostic websocket).
// Every mutation is an `op`; the server applies it, then pushes the resulting
// entity changes to every connected viewer that is allowed to see them.
import type {
  AgAcl, AgAction, AgActionOptions, AgActionResult, AgActionStep, AgRollMods, AgCampaignSettings, AgComponentDef, AgExportBundle, AgField,
  AgFieldOptions, AgFieldType, AgLayout, AgLink, AgModifier, AgNote, AgRegion, AgScope, AgTokenBar, AgValue, AgVersionMeta,
} from "./types";
import type { Mold, RunePlacement } from "./crafting";

export interface AgMember { userId: string; name: string; role: string }

export type AgOp =
  | { op: "note.create"; type: string; name: string; templateId?: string | null; isTemplate?: boolean; folder?: string | null; portrait?: string | null; ownerIds?: string[] }
  | { op: "note.update"; id: string; patch: Partial<Pick<AgNote, "name" | "portrait" | "folder" | "sortOrder" | "ownerIds" | "acl" | "bodyAcl" | "tokenBars" | "type" | "templateMeta" | "windowSize">> }
  | { op: "note.delete"; id: string }
  | { op: "note.duplicate"; id: string }
  /**
   * One of a kind of creature, put on the table: a copy of the sheet that
   * stands on its own, so it can be wounded and killed without touching the
   * sheet it came from or any of its fellows. It goes when its token does.
   */
  | { op: "note.spawn"; id: string; name?: string }
  /**
   * Become another form of the same creature (see shapeshift.ts): the share of
   * each pool carries over, whoever played the old form plays the new one, and
   * its token, its place in the fight and its card on the tracker all change
   * with it.
   */
  | { op: "note.shift"; fromId: string; toId: string }
  | { op: "note.copyFrom"; sourceNoteId: string; sourceScope: AgScope; asTemplate?: boolean }
  /**
   * Bring sheets in from the admin library or another campaign of your own.
   * `withRelated` false takes only what was named; left alone it brings what
   * each sheet holds — an ability's aspects, a species' traits.
   */
  | { op: "note.importFrom"; sourceScope: AgScope; noteIds: string[]; withRelated?: boolean }
  | { op: "note.switchTemplate"; id: string; templateId: string | null }
  /** Add a new sheet (from a template) connected to a host sheet — an item into an inventory. */
  | { op: "note.createLinked"; hostNoteId: string; templateId?: string | null; type?: string; name?: string; label: string; reverseLabel: string }
  /** Take a connected sheet out of a table: disconnect it, or delete it. */
  | { op: "note.removeLinked"; hostNoteId: string; noteId: string; mode: "disconnect" | "delete" }
  /**
   * Put an existing sheet onto another (dragged from the sidebar onto a character):
   * connected the way the host's list for that kind of sheet adds them (an item into
   * the inventory, an ability into the abilities, an aspect into an ability).
   * fromNoteId: it was dragged off that sheet — it moves (off that one, onto this one).
   */
  | { op: "note.attach"; hostNoteId: string; noteId: string; label?: string; reverseLabel?: string; fromNoteId?: string; /** How many (lists that give copies of items with a "qty"). */ qty?: number }
  /** Templates this viewer may add from (players only see ones the GM allowed). */
  | { op: "note.creatableTemplates"; types?: string[] }
  /** Add a ready-made starter kit (templates, and optionally example sheets) to this scope. */
  | { op: "kit.apply"; kit: "ca"; examples?: boolean }
  | { op: "field.create"; noteId: string; label: string; key?: string; type: AgFieldType; value?: AgValue; formula?: string | null; options?: AgFieldOptions; acl?: AgAcl }
  | { op: "field.update"; id: string; patch: Partial<Pick<AgField, "label" | "key" | "type" | "formula" | "options" | "acl" | "sortOrder">> }
  | { op: "field.set"; id: string; value: AgValue }
  | { op: "field.adjust"; id: string; delta: number }
  | { op: "field.delete"; id: string }
  /**
   * Put a skill on a sheet (or take one off): the number itself, the bonus it
   * works out to with its attribute, and the button that rolls it. Whoever owns
   * the sheet can do it, not only the GM — it's their character's skill.
   */
  | { op: "skill.add"; noteId: string; key?: string; name: string; parent: string; about?: string; min?: number; max?: number }
  | { op: "skill.remove"; noteId: string; key: string }
  | { op: "region.create"; noteId: string; inline: boolean; acl?: AgAcl; label?: string | null }
  | { op: "region.update"; id: string; patch: Partial<Pick<AgRegion, "acl" | "label">> }
  | { op: "region.delete"; id: string }
  | { op: "link.create"; fromNoteId: string; toNoteId: string; label: string; reverseLabel: string; acl?: AgAcl }
  | { op: "link.update"; id: string; patch: Partial<Pick<AgLink, "label" | "reverseLabel" | "acl">> }
  | { op: "link.delete"; id: string }
  | { op: "modifier.upsert"; modifier: Omit<AgModifier, "id"> & { id?: string } }
  | { op: "modifier.delete"; id: string }
  | { op: "action.upsert"; action: { id?: string; noteId: string; name: string; steps: AgActionStep[]; acl?: AgAcl; color?: string | null; options?: AgActionOptions } }
  | { op: "action.delete"; id: string }
  | { op: "action.run"; id: string; targetNoteIds?: string[]; choices?: Record<string, string>; mods?: AgRollMods }
  | { op: "action.prepare"; id: string; targetNoteIds?: string[] }
  | { op: "settings.update"; settings: AgCampaignSettings }
  // The Table. Separate ops rather than settings.update because that one is
  // the GM's alone, and spending a token is the player's to do.
  /** Light one fate slot, or put it out. Any of them, in any order. */
  | { op: "table.fate"; slot: number; lit: boolean }
  // Tokens belong to the player, so they stay with them across a change of
  // character rather than being left behind on the old sheet.
  | { op: "table.give"; userId: string; tokenId: string }
  | { op: "table.use"; userId: string; tokenId: string }
  | { op: "table.notes"; text: string }
  /** Play this sheet (or, with noteId null, stop playing whatever you were). */
  | { op: "note.assign"; noteId: string | null; userId?: string }
  | { op: "component.upsert"; component: { id?: string; name: string; params: string[]; layout: AgLayout } }
  | { op: "component.delete"; id: string }
  | { op: "template.saveVersion"; id: string; label?: string | null }
  | { op: "template.apply"; templateId: string; noteIds: string[]; mode: "fields" | "full"; removeMissing: boolean }
  | { op: "version.list"; noteId: string }
  | { op: "version.create"; noteId: string; label?: string | null }
  | { op: "version.restore"; versionId: string }
  | { op: "export"; templateIds: string[]; componentIds: string[]; includeGmText: boolean; includeTracker: boolean }
  | { op: "import"; bundle: AgExportBundle }
  | { op: "eval"; noteId: string; expr: string }
  // Crafting (see shared/agnostic/crafting.ts and server/agnostic/crafting.ts)
  | { op: "craft.session"; characterId: string; /** The station item it is worked at. */ stationId?: string | null; kind: "forge" | "alchemy" | "rune"; fresh?: boolean }
  | { op: "craft.close"; sessionId: string }
  | { op: "craft.forgePart"; characterId: string; /** The station item it is worked at. */ stationId?: string | null; blueprintId: string; partKey: string; materialId: string; shape: number; heat: number; portrait?: string | null; /** The part as hammered and ground (packed fine cells), for the weapon's picture. */ metal?: string | null }
  | { op: "craft.forgeWeapon"; characterId: string; /** The station item it is worked at. */ stationId?: string | null; blueprintId: string; partIds: Record<string, string>; portrait?: string | null; name?: string }
  | { op: "craft.forgeQuick"; characterId: string; /** The station item it is worked at. */ stationId?: string | null; blueprintId: string; materials: Record<string, string>; /** The tool in hand: its points count on the roll. */ toolId?: string | null; portrait?: string | null; name?: string }
  | { op: "craft.brew"; characterId: string; /** The station item it is worked at. */ stationId?: string | null; recipeId: string; mode: "quick" | "game"; accuracy?: number }
  | { op: "craft.experiment"; characterId: string; /** The station item it is worked at. */ stationId?: string | null; ingredients: Array<{ itemId: string; qty: number }>; log: string[]; steps: string[] }
  | { op: "craft.resolveExperiment"; experimentId: string; outputId: string | null }
  | { op: "craft.makeScroll"; defId: string; characterId?: string | null }
  | { op: "craft.forgeMold"; characterId: string; /** The station item it is worked at. */ stationId?: string | null; materialId: string; toolId?: string | null; mold: Mold; /** What the smith calls what they made. */ name?: string; mode: "quick" | "game"; /** How close the worked metal came to the mold, 0 to 100 (the played forge). */ shape?: number; metal?: string | null; portrait?: string | null }
  | { op: "craft.rune"; characterId: string; /** The station item it is worked at. */ stationId?: string | null; runeId?: string | null; targetId: string; inkId?: string | null; toolId?: string | null; mode: "quick" | "game" | "freehand"; accuracy?: number; guide?: boolean; strokes?: number[][][]; /** The ink each stroke was drawn with, for a rune drawn in parts. */ strokeInks?: Array<string | null>; placement?: RunePlacement; portrait?: string | null };

export type AgOpResult =
  | { noteId: string }
  | { versionId: string }
  | { versions: AgVersionMeta[] }
  | { result: AgActionResult; noteName: string; rollerName?: string; initiative?: { name: string; total: number } }
  | { bundle: AgExportBundle }
  | { value: AgValue | AgValue[]; error?: string }
  | { ok: true }
  | Record<string, unknown>;

/** Action as sent to viewers: steps only for those who may design. */
/** Players get a button without its steps; `asks` says it starts with a "choose" (so the client asks first). */
export type AgActionView = Omit<AgAction, "steps"> & { steps: AgActionStep[] | null; asks?: boolean };

export type AgClientMsg =
  | { t: "scope.sub"; scope: AgScope }
  | { t: "scope.unsub"; scope: AgScope }
  | { t: "doc.sub"; scope: AgScope; doc: string }
  | { t: "doc.unsub"; doc: string }
  | { t: "doc.update"; doc: string; u: string }
  | { t: "doc.awareness"; doc: string; u: string }
  | { t: "op"; scope: AgScope; rid: number; body: AgOp }
  | { t: "ping" };

export type AgServerMsg =
  | {
      t: "scope.snapshot"; scope: string; isGM: boolean; userId: string; members: AgMember[];
      notes: AgNote[]; fields: AgField[]; regions: AgRegion[]; links: AgLink[]; modifiers: AgModifier[];
      actions: AgActionView[]; components: AgComponentDef[]; settings: AgCampaignSettings | null;
    }
  | { t: "scope.denied"; scope: string; reason: string }
  /**
   * Who is at the table, after somebody joined or left or changed role.
   *
   * The list used to arrive only with the opening snapshot, so a player who
   * joined mid-session did not exist as far as an already-open browser was
   * concerned: the GM could not hand them a sheet or set a permission until
   * they reloaded the page.
   */
  | { t: "scope.members"; scope: string; members: AgMember[] }
  | { t: "upsert"; scope: string; kind: "note"; item: AgNote }
  | { t: "upsert"; scope: string; kind: "field"; item: AgField }
  | { t: "upsert"; scope: string; kind: "region"; item: AgRegion }
  | { t: "upsert"; scope: string; kind: "link"; item: AgLink }
  | { t: "upsert"; scope: string; kind: "modifier"; item: AgModifier }
  | { t: "upsert"; scope: string; kind: "action"; item: AgActionView }
  | { t: "upsert"; scope: string; kind: "component"; item: AgComponentDef }
  | { t: "remove"; scope: string; kind: AgEntityKind; id: string }
  /** Everything one change touched, in one message (applied together, rendered once). */
  | { t: "batch"; scope: string; items: Array<{ kind: AgEntityKind; item?: unknown; id?: string }>; settings?: AgCampaignSettings }
  | { t: "settings"; scope: string; settings: AgCampaignSettings }
  | { t: "doc.sync"; doc: string; u: string; readOnly: boolean }
  | { t: "doc.update"; doc: string; u: string }
  | { t: "doc.awareness"; doc: string; u: string }
  | { t: "doc.revoked"; doc: string }
  | { t: "doc.mode"; doc: string; readOnly: boolean }
  | { t: "doc.denied"; doc: string; reason: string }
  | { t: "op.ack"; rid: number; ok: true; result?: AgOpResult }
  | { t: "op.ack"; rid: number; ok: false; error: string }
  | { t: "pong" };

export type AgEntityKind = "note" | "field" | "region" | "link" | "modifier" | "action" | "component";

export type { AgTokenBar };
