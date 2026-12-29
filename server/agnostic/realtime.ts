// /ws/agnostic — the live channel for everything Agnostic.
//
// Data (notes, fields, links…) is pushed as entity upserts/removes, computed
// PER CONNECTION from the shared ACL rules: a player is never sent a value,
// a region's text, or even a hidden note's name they aren't allowed to see.
// Sheet documents are Yjs docs synced over the same socket; writes are
// accepted only from connections allowed to edit that doc.
//
// When permissions change (owners, ACLs, a template switch…), every affected
// connection is re-evaluated immediately: newly-visible things are sent,
// newly-hidden things are removed, open docs are revoked or made read-only.
import type { IncomingMessage } from "http";
import type { Socket } from "net";
import { WebSocketServer, WebSocket } from "ws";
import * as Y from "yjs";
import type { AgScope, AgViewer, AgNote, AgField, AgAction, AgTrackerCard } from "@shared/agnostic/types";
import { parseDocName, scopeKey } from "@shared/agnostic/types";
import {
  canViewNote, canViewField, canViewRegion, canEditRegion, canViewBody, canEditBody, canViewLink, canSeeAction, mayPlayNote,
} from "@shared/agnostic/acl";
import type { AgClientMsg, AgServerMsg, AgActionView, AgEntityKind } from "@shared/agnostic/protocol";
import { getStore, peekStore, sweepStores, type ChangeSet, type ScopeStore } from "./store";
import { cardForNote, trackerRefs } from "@shared/agnostic/tracker";
import { asHolder, asPlayable, shiftIndexOf, shiftWorld } from "./shift";
import { SHIFT_KEY, SHIFT_GROUP_KEY, SHIFT_SHARE_KEY } from "@shared/agnostic/shapeshift";
import { resolveScopeAccess, resolveScopeAccessCached, scopeMembers } from "./access";
import { runOp, OpError, type HostHooks } from "./ops";
import * as docs from "./docs";
import { recordVersion } from "./snapshot";
import { flushOnShutdown } from "./writeQueue";

type Kind = AgEntityKind;

interface ScopeSub {
  scope: AgScope;
  viewer: AgViewer;
  store: ScopeStore;
  /** What this connection currently holds, per entity kind (so we know what to remove). */
  sent: Record<Kind, Set<string>>;
  /** Values this connection holds as a tracker card's only (trackerFieldView), not as the whole field. */
  cardOnly: Set<string>;
  off: () => void;
}

interface DocSub {
  name: string;
  scopeKey: string;
  noteId: string;
  regionId: string | null;
  readOnly: boolean;
  off: () => void;
}

interface Conn {
  ws: WebSocket;
  userId: string;
  scopes: Map<string, ScopeSub>;
  /** Scope subscriptions still being set up (doc subscriptions wait for them). */
  scopeReady: Map<string, Promise<unknown>>;
  docs: Map<string, DocSub>;
  alive: boolean;
}

const conns = new Set<Conn>();
let wss: WebSocketServer | null = null;
let sessionMiddleware: any = null;
let host: HostHooks = { deleteTokensForNote: async () => {} };
/**
 * The host's own hooks, for code that changes sheets outside a websocket
 * message — the item smith, acting on the GM's behalf. Exposed so that path
 * runs the same ops with the same side effects (tokens on the map keeping up
 * with the sheets they stand for) rather than a second, quieter copy of them.
 */
export const agHost = (): HostHooks => host;

const emptySent = (): Record<Kind, Set<string>> => ({
  note: new Set(), field: new Set(), region: new Set(), link: new Set(), modifier: new Set(), action: new Set(), component: new Set(),
});

function send(c: Conn, msg: AgServerMsg) {
  if (c.ws.readyState === WebSocket.OPEN) c.ws.send(JSON.stringify(msg));
}

// --- visibility per viewer -------------------------------------------------------
function fieldView(f: AgField, viewer: AgViewer): AgField {
  // Formulas can name hidden sheets/fields; players only get the result.
  return viewer.isGM || f.type === "dice" ? f : { ...f, formula: null };
}
function actionView(a: AgAction, viewer: AgViewer): AgActionView {
  return { ...a, steps: viewer.isGM ? a.steps : null, asks: a.steps.some((st) => st.type === "choose") };
}

/**
 * A sheet pinned to the player tracker is the table's to watch: everyone gets
 * its card — the name, the portrait and the values the card shows — even
 * without the run of the sheet. That is all they get. The sheet itself stays
 * shut (`trackerOnly` tells the screen to keep it shut), nothing is editable,
 * and a value the card doesn't show is never sent.
 */
function trackerCard(store: ScopeStore, noteId: string): AgTrackerCard | null {
  if (store.scope.kind !== "campaign" || !store.settings) return null;
  const note = store.notes.get(noteId);
  if (!note || note.isTemplate || !store.settings.tracker.pinned.includes(noteId)) return null;
  return cardForNote(store.settings, noteId, note.type);
}

function trackerNoteView(store: ScopeStore, note: AgNote): AgNote | null {
  if (!trackerCard(store, note.id)) return null;
  return {
    ...note,
    // Only what a card is made of. The page, its links and its settings aren't
    // theirs to see, so the body stays GM-only and nothing here is editable.
    userIds: [],
    acl: { view: "everyone", edit: "gm" },
    bodyAcl: { view: "gm", edit: "gm" },
    tokenBars: note.tokenBars,
    trackerOnly: true,
  };
}

function trackerFieldView(store: ScopeStore, f: AgField, note: AgNote): AgField | null {
  const card = trackerCard(store, note.id);
  if (!card || !trackerRefs(card, (id) => store.components.get(id)).includes(f.key)) return null;
  return { ...f, formula: null, acl: { view: "everyone", edit: "gm" } };
}

function visible(store: ScopeStore, kind: Kind, id: string, viewer: AgViewer): unknown | null {
  // Every sheet is weighed as the person playing it sees it: whoever plays one
  // form of a shapeshifted creature plays them all (see shift.ts). The sheet
  // itself is sent as it really is — this only decides who gets it.
  const seen = (id: string) => asPlayable(store, store.notes.get(id));
  switch (kind) {
    case "note": {
      const n = store.notes.get(id);
      if (!n) return null;
      // Which creature it's a shape of: the ability that says so may be one
      // this person can't see, so the sheet carries the answer. A tracker card
      // carries it too: a token shows the creature's bars whichever shape it's in.
      const ix = shiftIndexOf(store);
      const g = ix.group.get(n.id);
      const shift = g ? { shiftGroup: g, ...(ix.shared.has(n.id) ? { shiftShared: true } : {}) } : null;
      if (!canViewNote(seen(id)!, viewer)) {
        if (viewer.isGM) return null;
        const card = trackerNoteView(store, n);
        return card && shift ? { ...card, ...shift } : card;
      }
      return shift ? { ...n, ...shift } : n;
    }
    case "field": {
      const f = store.fields.get(id); const n = f && seen(f.noteId);
      if (!f || !n) return null;
      if (canViewField(f, n, viewer)) return fieldView(f, viewer);
      return viewer.isGM ? null : trackerFieldView(store, f, store.notes.get(f.noteId)!);
    }
    case "region": {
      const r = store.regions.get(id); const n = r && seen(r.noteId);
      return r && n && canViewRegion(r, n, viewer) ? r : null;
    }
    case "link": {
      const l = store.links.get(id);
      return l && canViewLink(l, seen(l.fromNoteId), seen(l.toNoteId), viewer) ? l : null;
    }
    // A sheet's effects (a wound's −2 Athletics) are seen by whoever can see the sheet.
    case "modifier": { const m = store.modifiers.get(id); const n = m && seen(m.noteId); return m && n && (viewer.isGM || canViewNote(n, viewer)) ? m : null; }
    case "action": {
      const a = store.actions.get(id); const n = a && seen(a.noteId);
      return a && n && canSeeAction(a, n, viewer) ? actionView(a, viewer) : null;
    }
    case "component": return store.components.get(id) ?? null;
  }
}

/** True when this person only gets the value as part of a tracker card (trackerFieldView). */
function cardOnlyField(store: ScopeStore, id: string, viewer: AgViewer): boolean {
  if (viewer.isGM) return false;
  const f = store.fields.get(id);
  const n = f && asPlayable(store, store.notes.get(f.noteId));
  return !!f && !!n && !canViewField(f, n, viewer);
}
function noteSent(sub: ScopeSub, kind: Kind, id: string) {
  sub.sent[kind].add(id);
  if (kind !== "field") return;
  if (cardOnlyField(sub.store, id, sub.viewer)) sub.cardOnly.add(id); else sub.cardOnly.delete(id);
}

type BatchItem = { kind: Kind; item?: unknown; id?: string };
/** What `id` now is for this viewer: an upsert, a removal, or nothing to say. */
function entityChange(sub: ScopeSub, kind: Kind, id: string): BatchItem | null {
  const item = visible(sub.store, kind, id, sub.viewer);
  if (item) {
    noteSent(sub, kind, id);
    return { kind, item };
  }
  if (sub.sent[kind].has(id)) {
    sub.sent[kind].delete(id);
    sub.cardOnly.delete(id);
    return { kind, id };
  }
  return null;
}

/**
 * The same for something that didn't change itself, only the permissions of
 * the sheet it's on (a shift moves the owners of both shapes and of
 * everything they carry). All that needs saying is what this person can now
 * see, or no longer can: sending every value of every shape again, unchanged,
 * is what made shifting slow on a phone.
 */
function entityRecheck(sub: ScopeSub, kind: Kind, id: string): BatchItem | null {
  if (kind !== "note" && kind !== "component" && sub.sent[kind].has(id)) {
    const item = visible(sub.store, kind, id, sub.viewer);
    // Still seen, and seen the same way (a whole field, or just a card's value): nothing new.
    if (item && (kind !== "field" || sub.cardOnly.has(id) === cardOnlyField(sub.store, id, sub.viewer))) return null;
  }
  return entityChange(sub, kind, id);
}

/**
 * Shapeshifting moves permission about: whoever plays one form of a creature
 * plays all of them. So when a shapeshifting ability is switched on, given a
 * different number or handed to somebody else — and whenever a form's owners
 * change — every form of that creature is weighed again, for everybody.
 */
function expandShift(store: ScopeStore, cs: ChangeSet) {
  const ix = shiftIndexOf(store);
  const w = shiftWorld(store);
  const forms = new Set<string>();
  const addSheet = (id: string) => {
    forms.add(id);
    const g = ix.group.get(id);
    if (g) for (const f of ix.forms.get(g) ?? []) forms.add(f);
  };
  /** Whoever holds this ability — through any ability it sits inside. */
  const addAbility = (abilityId: string) => {
    const seen = new Set([abilityId]);
    let level = [abilityId];
    for (let d = 0; d < 4 && level.length; d++) {
      const next: string[] = [];
      for (const id of level) for (const up of w.linked(id, "holder")) {
        if (seen.has(up)) continue;
        seen.add(up); addSheet(up); next.push(up);
      }
      level = next;
    }
  };
  let unlinked = false;
  for (const id of Array.from(cs.fields)) {
    const f = store.fields.get(id);
    if (f && (f.key === SHIFT_KEY || f.key === SHIFT_GROUP_KEY || f.key === SHIFT_SHARE_KEY)) addAbility(f.noteId);
  }
  for (const id of Array.from(cs.links)) {
    const l = store.links.get(id);
    // Gone: there is no telling what it joined, so every creature is re-weighed.
    if (!l) { unlinked = true; continue; }
    if (store.notes.get(l.fromNoteId)?.type === "ability") addAbility(l.fromNoteId);
    if (store.notes.get(l.toNoteId)?.type === "ability") addAbility(l.toNoteId);
  }
  for (const id of Array.from(cs.aclNotes)) if (ix.group.has(id)) addSheet(id);
  if (unlinked) for (const list of Array.from(ix.forms.values())) for (const id of list) forms.add(id);
  for (const id of Array.from(forms)) { cs.notes.add(id); cs.aclNotes.add(id); }
}

/** Expand a ChangeSet so permission changes re-evaluate everything beneath them. */
function expand(store: ScopeStore, cs: ChangeSet) {
  expandShift(store, cs);
  for (const noteId of Array.from(cs.aclNotes)) {
    cs.notes.add(noteId);
    store.fieldsOf(noteId).forEach((f) => cs.fields.add(f.id));
    store.regionsOf(noteId).forEach((r) => cs.regions.add(r.id));
    store.actionsOf(noteId).forEach((a) => cs.actions.add(a.id));
    store.linksOf(noteId).forEach((l) => cs.links.add(l.id));
    store.modifiersOf(noteId).forEach((m) => cs.modifiers.add(m.id));
  }
  // A link's visibility depends on both ends.
  for (const noteId of Array.from(cs.notes)) store.linksOf(noteId).forEach((l) => cs.links.add(l.id));
}

function fanOut(store: ScopeStore, cs: ChangeSet) {
  // What actually changed, before permission changes add everything beneath them.
  const changed: Partial<Record<Kind, Set<string>>> = {
    field: new Set(cs.fields), region: new Set(cs.regions), link: new Set(cs.links),
    modifier: new Set(cs.modifiers), action: new Set(cs.actions),
  };
  expand(store, cs);
  for (const c of Array.from(conns)) {
    const sub = c.scopes.get(store.key);
    if (!sub) continue;
    // One message per change: the client applies it all at once and renders once.
    // Removed notes are removed before their children are re-evaluated.
    const items: BatchItem[] = [];
    const add = (kind: Kind, ids: Set<string>) => {
      const own = changed[kind];
      for (const id of Array.from(ids)) {
        const ch = !own || own.has(id) ? entityChange(sub, kind, id) : entityRecheck(sub, kind, id);
        if (ch) items.push(ch);
      }
    };
    add("note", cs.notes); add("field", cs.fields); add("region", cs.regions); add("link", cs.links);
    add("modifier", cs.modifiers); add("action", cs.actions); add("component", cs.components);
    const settings = cs.settings && store.settings ? store.settings : undefined;
    if (items.length || settings) send(c, { t: "batch", scope: store.key, items, ...(settings ? { settings } : {}) } as AgServerMsg);
    // Open documents whose permissions may have moved.
    if (cs.aclNotes.size || cs.regions.size || cs.notes.size) recheckDocs(c, store, cs);
  }
}

function docAccess(store: ScopeStore, viewer: AgViewer, name: string): { ok: boolean; readOnly: boolean; noteId: string; regionId: string | null } {
  const p = parseDocName(name);
  if (!p) return { ok: false, readOnly: true, noteId: "", regionId: null };
  if (p.kind === "note") {
    const real = store.notes.get(p.id);
    const n = asHolder(store, real);
    if (!real || !n || real.docEpoch !== p.epoch || !canViewBody(n, viewer)) return { ok: false, readOnly: true, noteId: p.id, regionId: null };
    return { ok: true, readOnly: !canEditBody(n, viewer), noteId: real.id, regionId: null };
  }
  const r = store.regions.get(p.id);
  const n = r && asHolder(store, store.notes.get(r.noteId));
  if (!r || !n || n.docEpoch !== p.epoch || !canViewRegion(r, n, viewer)) return { ok: false, readOnly: true, noteId: r?.noteId ?? "", regionId: p.id };
  return { ok: true, readOnly: !canEditRegion(r, n, viewer), noteId: n.id, regionId: r.id };
}

function recheckDocs(c: Conn, store: ScopeStore, cs: ChangeSet) {
  const sub = c.scopes.get(store.key);
  if (!sub) return;
  for (const d of [...Array.from(c.docs.values())]) {
    if (d.scopeKey !== store.key) continue;
    if (!cs.aclNotes.has(d.noteId) && !cs.notes.has(d.noteId) && !(d.regionId && cs.regions.has(d.regionId))) continue;
    const a = docAccess(store, sub.viewer, d.name);
    if (!a.ok) {
      d.off();
      c.docs.delete(d.name);
      docs.unsubscribe(d.name, c);
      send(c, { t: "doc.revoked", doc: d.name });
    } else if (a.readOnly !== d.readOnly) {
      d.readOnly = a.readOnly;
      send(c, { t: "doc.mode", doc: d.name, readOnly: a.readOnly });
    }
  }
}

// --- message handling ------------------------------------------------------------
async function subscribeScope(c: Conn, scope: AgScope) {
  const key = scopeKey(scope);
  const viewer = await resolveScopeAccessCached(c.userId, scope);
  if (!viewer) { send(c, { t: "scope.denied", scope: key, reason: "You don't have access to this." }); return; }
  const [store, members] = await Promise.all([getStore(scope), scopeMembers(scope)]);
  c.scopes.get(key)?.off();
  // Fan-out is one listener per store (ensureFanout), not one per connection.
  const sub: ScopeSub = { scope, viewer, store, sent: emptySent(), cardOnly: new Set(), off: () => {} };
  c.scopes.set(key, sub);
  ensureFanout(store);
  const pick = <T,>(kind: Kind, ids: Iterable<string>) => {
    const out: T[] = [];
    for (const id of Array.from(ids)) { const v = visible(store, kind, id, viewer); if (v) { noteSent(sub, kind, id); out.push(v as T); } }
    return out;
  };
  send(c, {
    t: "scope.snapshot", scope: key, isGM: viewer.isGM, userId: c.userId,
    members,
    notes: pick("note", store.notes.keys()),
    fields: pick("field", store.fields.keys()),
    regions: pick("region", store.regions.keys()),
    links: pick("link", store.links.keys()),
    modifiers: pick("modifier", store.modifiers.keys()),
    actions: pick("action", store.actions.keys()),
    components: pick("component", store.components.keys()),
    settings: store.settings,
  });
}

const fanoutAttached = new WeakSet<ScopeStore>();
function ensureFanout(store: ScopeStore) {
  if (fanoutAttached.has(store)) return;
  fanoutAttached.add(store);
  store.onChange((cs) => fanOut(store, cs));
}

async function subscribeDoc(c: Conn, scope: AgScope, name: string) {
  const key = scopeKey(scope);
  await c.scopeReady.get(key);
  const sub = c.scopes.get(key);
  if (!sub) { send(c, { t: "doc.denied", doc: name, reason: "Not subscribed" }); return; }
  const a = docAccess(sub.store, sub.viewer, name);
  if (!a.ok) { send(c, { t: "doc.denied", doc: name, reason: "You can't see this" }); return; }
  if (c.docs.has(name)) return;
  const entry = await docs.getDoc(name, a.noteId);
  docs.subscribe(entry, c);
  const off = docs.addListener(entry, (update, origin) => {
    if (origin === c) return;
    send(c, { t: "doc.update", doc: name, u: docs.toB64(update) });
  });
  c.docs.set(name, { name, scopeKey: key, noteId: a.noteId, regionId: a.regionId, readOnly: a.readOnly, off });
  send(c, { t: "doc.sync", doc: name, u: docs.toB64(Y.encodeStateAsUpdate(entry.doc)), readOnly: a.readOnly });
}

async function applyDocUpdate(c: Conn, name: string, u: string) {
  const d = c.docs.get(name);
  if (!d) return;
  const sub = c.scopes.get(d.scopeKey);
  // Re-check on every write: permissions can change between keystrokes.
  const a = sub ? docAccess(sub.store, sub.viewer, name) : null;
  if (!a?.ok || a.readOnly) {
    send(c, { t: "doc.denied", doc: name, reason: "You can't edit this" });
    return;
  }
  const entry = await docs.getDoc(name, d.noteId);
  try {
    Y.applyUpdate(entry.doc, docs.fromB64(u), c);
    if (sub) maybeAutoVersion(sub.store, d.noteId, c.userId);
  } catch (e) {
    send(c, { t: "doc.denied", doc: name, reason: "Bad update" });
  }
}

// Version history keeps itself: while a sheet is being edited, a snapshot is
// taken at most every AUTO_VERSION_MS, so older states survive long after the
// editor's own undo history is gone.
const AUTO_VERSION_MS = 10 * 60_000;
const lastAuto = new Map<string, number>();
function maybeAutoVersion(store: ScopeStore, noteId: string, userId: string) {
  const now = Date.now();
  const prev = lastAuto.get(noteId) ?? 0;
  if (now - prev < AUTO_VERSION_MS) return;
  lastAuto.set(noteId, now);
  if (!prev) return; // first edit since load: the baseline is whatever is stored
  setTimeout(() => {
    if (!store.notes.has(noteId)) return;
    recordVersion(store, noteId, "autosave", null, userId).catch((e) => console.warn("[agnostic] autosave version failed", e.message));
  }, 2000);
}

function relayAwareness(c: Conn, name: string, u: string) {
  if (!c.docs.has(name)) return;
  for (const other of Array.from(conns)) {
    if (other !== c && other.docs.has(name)) send(other, { t: "doc.awareness", doc: name, u });
  }
}

async function handle(c: Conn, msg: AgClientMsg) {
  switch (msg.t) {
    case "ping": send(c, { t: "pong" }); return;
    case "scope.sub": {
      const p = subscribeScope(c, msg.scope);
      const key = scopeKey(msg.scope);
      c.scopeReady.set(key, p.catch(() => undefined));
      try { await p; } finally { if (c.scopeReady.get(key)) c.scopeReady.delete(key); }
      return;
    }
    case "scope.unsub": {
      const key = scopeKey(msg.scope);
      c.scopes.get(key)?.off();
      c.scopes.delete(key);
      for (const d of [...Array.from(c.docs.values())]) if (d.scopeKey === key) closeDoc(c, d.name);
      return;
    }
    case "doc.sub": return subscribeDoc(c, msg.scope, msg.doc);
    case "doc.unsub": closeDoc(c, msg.doc); return;
    case "doc.update": return applyDocUpdate(c, msg.doc, msg.u);
    case "doc.awareness": relayAwareness(c, msg.doc, msg.u); return;
    case "op": {
      const key = scopeKey(msg.scope);
      let sub = c.scopes.get(key);
      if (!sub) {
        await subscribeScope(c, msg.scope);
        sub = c.scopes.get(key);
      }
      if (!sub) { send(c, { t: "op.ack", rid: msg.rid, ok: false, error: "You don't have access to this." }); return; }
      // Membership/role can change mid-session (kicked, promoted): re-check on every write.
      const fresh = await resolveScopeAccessCached(c.userId, msg.scope);
      if (!fresh) {
        send(c, { t: "op.ack", rid: msg.rid, ok: false, error: "You no longer have access to this." });
        sub.off();
        c.scopes.delete(key);
        for (const d of [...Array.from(c.docs.values())]) if (d.scopeKey === key) { closeDoc(c, d.name); send(c, { t: "doc.revoked", doc: d.name }); }
        send(c, { t: "scope.denied", scope: key, reason: "You no longer have access to this." });
        return;
      }
      if (fresh.isGM !== sub.viewer.isGM) {
        // Role changed: start over with what the new role may see.
        await subscribeScope(c, msg.scope);
        sub = c.scopes.get(key)!;
      }
      try {
        const result = await runOp({ store: sub.store, viewer: sub.viewer, host }, msg.body);
        const touched = (msg.body as any).id && (msg.body.op === "field.set" || msg.body.op === "field.adjust") ? sub.store.fields.get((msg.body as any).id)?.noteId : null;
        if (touched) maybeAutoVersion(sub.store, touched, c.userId);
        send(c, { t: "op.ack", rid: msg.rid, ok: true, result });
      } catch (e) {
        const error = e instanceof OpError ? e.message : "Something went wrong";
        if (!(e instanceof OpError)) console.error("[agnostic] op failed", msg.body?.op, e);
        send(c, { t: "op.ack", rid: msg.rid, ok: false, error });
      }
      return;
    }
  }
}

async function openDocs(c: Conn, list: Array<{ scope: AgScope; doc: string }>) {
  try {
    // One database round trip for every document not already in memory.
    const want: Array<{ name: string; noteId: string }> = [];
    for (const { scope, doc } of list) {
      const key = scopeKey(scope);
      await c.scopeReady.get(key);
      const sub = c.scopes.get(key);
      if (!sub) continue;
      const a = docAccess(sub.store, sub.viewer, doc);
      if (a.ok) want.push({ name: doc, noteId: a.noteId });
    }
    await docs.preload(want).catch((e) => console.warn("[agnostic] preload failed", (e as Error).message));
  } catch { /* each doc still loads on its own below */ }
  await Promise.all(list.map(({ scope, doc }) => subscribeDoc(c, scope, doc).catch((e) => console.error("[agnostic] doc.sub", e))));
}

function closeDoc(c: Conn, name: string) {
  const d = c.docs.get(name);
  if (!d) return;
  d.off();
  c.docs.delete(name);
  docs.unsubscribe(name, c);
}

// --- server wiring ---------------------------------------------------------------
export function initAgnosticRealtime(session: any, hooks: HostHooks) {
  sessionMiddleware = session;
  host = hooks;
  // Restarts and deploys finish saving what's queued (documents included) first.
  flushOnShutdown(async () => docs.flushAll());
  wss = new WebSocketServer({ noServer: true, maxPayload: 8 * 1024 * 1024 });
  wss.on("connection", (ws: WebSocket, req: IncomingMessage) => {
    const userId = (req as any).session?.userId as string;
    const c: Conn = { ws, userId, scopes: new Map(), scopeReady: new Map(), docs: new Map(), alive: true };
    conns.add(c);
    // Messages from one connection are handled strictly in order.
    // Opening documents doesn't wait in that line: a sheet's documents load
    // side by side (and in one batch), and a slow load never holds up a change.
    let chain: Promise<unknown> = Promise.resolve();
    // Opening/closing documents has its own line, so a close never overtakes its open.
    let docChain: Promise<unknown> = Promise.resolve();
    let docBatch: Array<{ scope: AgScope; doc: string }> = [];
    ws.on("message", (data) => {
      let msg: AgClientMsg;
      try { msg = JSON.parse(data.toString()); } catch { return; }
      if (msg.t === "doc.sub") {
        if (!docBatch.length) setTimeout(() => { const b = docBatch; docBatch = []; docChain = docChain.then(() => openDocs(c, b)).catch(() => undefined); }, 4);
        docBatch.push({ scope: msg.scope, doc: msg.doc });
        return;
      }
      if (msg.t === "doc.unsub") {
        const name = msg.doc;
        docChain = docChain.then(() => closeDoc(c, name)).catch(() => undefined);
        return;
      }
      chain = chain.then(() => handle(c, msg)).catch((e) => console.error("[agnostic] ws handler", e));
    });
    ws.on("pong", () => { c.alive = true; });
    ws.on("close", () => {
      conns.delete(c);
      for (const s of Array.from(c.scopes.values())) s.off();
      for (const name of [...Array.from(c.docs.keys())]) closeDoc(c, name);
    });
  });
  const heartbeat = setInterval(() => {
    for (const c of Array.from(conns)) {
      if (!c.alive) { c.ws.terminate(); continue; }
      c.alive = false;
      try { c.ws.ping(); } catch {}
    }
    sweepStores((key) => [...Array.from(conns)].some((c) => c.scopes.has(key)));
  }, 30_000);
  wss.on("close", () => clearInterval(heartbeat));
}

export function handleAgnosticUpgrade(req: IncomingMessage, socket: Socket, head: Buffer) {
  if (!wss || !sessionMiddleware) { socket.destroy(); return; }
  // Same-origin only: a cross-site page must not ride the user's cookie.
  const origin = req.headers.origin;
  if (origin) {
    let originHost = "";
    try { originHost = new URL(origin).host; } catch {}
    const hostHeader = String(req.headers["x-forwarded-host"] || req.headers.host || "");
    if (!originHost || originHost !== hostHeader.split(",")[0].trim()) {
      socket.write("HTTP/1.1 403 Forbidden\r\n\r\n");
      socket.destroy();
      return;
    }
  }
  const mockRes = { getHeader: () => {}, setHeader: () => {}, end: () => {} };
  sessionMiddleware(req, mockRes, () => {
    const userId = (req as any).session?.userId;
    if (!userId) {
      socket.write("HTTP/1.1 401 Unauthorized\r\n\r\n");
      socket.destroy();
      return;
    }
    wss!.handleUpgrade(req, socket, head, (ws) => wss!.emit("connection", ws, req));
  });
}

/** Server-side reads for other routes (e.g. the battlemap token list). */
/**
 * Tell everyone looking at this campaign that the people at the table
 * changed.
 *
 * Called when somebody joins, leaves or changes role. Without it the member
 * list is whatever it was when each browser opened the page, and handing a
 * sheet to somebody who joined ten minutes ago means asking them to reload.
 */
export async function pushScopeMembers(campaignId: string): Promise<void> {
  const scope: AgScope = { kind: "campaign", id: campaignId };
  const key = scopeKey(scope);
  // Nobody is looking: no work, and no query against the database for it.
  const watching = Array.from(conns).filter((c) => c.scopes.has(key));
  if (!watching.length) return;
  let members;
  try {
    members = await scopeMembers(scope);
  } catch (err) {
    console.error("[agnostic] couldn't read the member list:", err);
    return;
  }
  for (const c of watching) send(c, { t: "scope.members", scope: key, members });
}

export async function noteForViewer(scope: AgScope, noteId: string, userId: string): Promise<AgNote | null> {
  const viewer = await resolveScopeAccess(userId, scope);
  if (!viewer) return null;
  const store = peekStore(scope) ?? (await getStore(scope));
  const n = store.notes.get(noteId);
  return n && canViewNote(asPlayable(store, n)!, viewer) ? n : null;
}


/**
 * A sheet that only existed because a token did. A beast put on the table gets
 * a copy of its sheet so it can be wounded on its own; when its token goes, the
 * copy goes with it, or a campaign fills up with the dead.
 *
 * Does nothing for an ordinary sheet, so the token routes can call it for every
 * token they remove without knowing which is which.
 */
/**
 * May this person move the token this sheet stands behind?
 *
 * Whoever the sheet is assigned to: its owners, and anyone it has been lent to
 * (a player holding someone else's item). The GM is never asked — they move
 * everything. A sheet nobody is assigned to is the GM's to move, as it always
 * was for a monster.
 */
export async function mayControlAgnosticToken(campaignId: string, noteId: string | null | undefined, userId: string): Promise<boolean> {
  if (!noteId || !userId) return false;
  const scope: AgScope = { kind: "campaign", id: campaignId };
  const store = peekStore(scope) ?? (await getStore(scope));
  const note = store.notes.get(noteId);
  return !!note && mayPlayNote(note, userId);
}

export async function removeSpawnedNote(campaignId: string, noteId: string | null | undefined): Promise<boolean> {
  if (!noteId) return false;
  const scope: AgScope = { kind: "campaign", id: campaignId };
  const store = peekStore(scope) ?? (await getStore(scope));
  const note = store.notes.get(noteId);
  if (!note) return false;
  // Newer ones say so on the note itself; the first beasts said so in a field.
  const spawned = !!note.spawnedFrom
    || Array.from(store.fieldsByNote.get(noteId)?.values() ?? []).some((f) => f.key === "spawned_from" && !!f.value);
  if (!spawned) return false;
  await store.run((cs) => store.removeNote(noteId, cs));
  return true;
}
