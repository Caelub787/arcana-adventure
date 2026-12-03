// Browse, search and create sheets in a scope. Used by the campaign's
// side panel, My Library and the Admin library.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import {
  AlertTriangle,
  Plus, Search, Folder, FolderOpen, FolderPlus, Blocks, Pin, PinOff, MapPin, Download, Library, ChevronRight, ChevronDown,
  Lock, Flame, Loader2, MoreVertical, ExternalLink, Share2, Pencil, Copy, Trash2, UserCheck, Wand2, HelpCircle,
} from "lucide-react";
import { createPortal } from "react-dom";
import { useDragScroll } from "@/lib/dragScroll";
import { AclEditor } from "./pickers";
import { assignedNoteOf } from "@shared/agnostic/types";
import { ItemSmithDialog, useItemSmith } from "./ItemSmith";
import type { AgAcl } from "@shared/agnostic/types";
import type { AgNote, AgScope } from "@shared/agnostic/types";
import { AG_BUILTIN_TYPES, agTypeLabel, agLibraryScope } from "@shared/agnostic/types";
import { systemLabel } from "@shared/systems";
import { canEditNoteHeader } from "@shared/agnostic/acl";
import {
  buildFolderTree, canMoveFolder, childFolder, cleanFolderName, countIn, folderName, inFolder, movedFolder,
  normalizeFolder, parentFolder, parseTabFolder, tabFolderKey, type FolderNode,
} from "@shared/agnostic/folders";
import { useToast } from "@/hooks/use-toast";
import { AgPanel, agConfirm } from "./float";
import { NotePicker } from "./pickers";
import { useAuth } from "@/lib/AuthContext";
import { useAg, AgScopeProvider } from "./hooks";
import { usePlayView } from "./viewMode";
import { Portrait } from "./widgets";
import { agClient } from "./client";
import { ComponentsManager } from "./ComponentsManager";
import { MenuAt, type MenuItem } from "./menu";
import { ImportExportDialog } from "./ImportExport";
import { GuideButton, openGuide, AgGuideHost } from "./AgGuide";

/**
 * The browser's tabs. A tab for each kind of thing a table keeps, and every
 * sheet lands on one of them — Items is the catch-all, so blueprints, recipes
 * and whatever kind a GM invents sit with the things. Inside a tab it's
 * folders: a folder you made and named says what's in it better than a row of
 * type chips did.
 */
type Tab = "characters" | "species" | "abilities" | "items" | "beasts" | "notes";
const TAB_TYPES: Record<string, string[]> = {
  // A wound is something a character has. It sat under Items because Items
  // is where anything unclaimed lands, which is a default, not a decision.
  characters: ["character", "npc", "skill", "wound"],
  // A species and the traits it hands out are one job, so they share a tab:
  // building a race means writing traits and giving them to it, and having
  // to cross the browser to do half of it made no sense.
  species: ["species", "trait"],
  // An ability and its aspects (its single uses) are one thing, kept together.
  abilities: ["ability", "aspect"],
  beasts: ["beast"],
  notes: ["note", "location"],
};
/** Folders that start shut on a browser that has never been told otherwise. */
const SHUT_AT_FIRST = "Skills";
const CONTENT_TABS: Array<[Tab, string]> = [
  ["characters", "Characters"], ["items", "Items"], ["abilities", "Abilities"], ["beasts", "Beasts"], ["species", "Species"], ["notes", "Notes"],
];
/** Which tab a kind of sheet sits on. Anything unclaimed is a thing, so: Items. */
export const agTabOfType = (type: string): Tab => (Object.keys(TAB_TYPES).find((k) => TAB_TYPES[k].includes(type)) as Tab) ?? "items";

/** One of the GM's building tools: an icon and the word for it, sharing the row evenly. */
function ToolButton({ onClick, icon, label, title, testId }: {
  onClick: () => void; icon: React.ReactNode; label: string; title: string; testId: string;
}) {
  return (
    <button type="button" onClick={onClick} title={title} data-testid={testId}
      className="h-7 flex-1 min-w-0 rounded bg-stone-800/80 text-stone-300 hover:text-amber-200 hover:bg-stone-800 inline-flex items-center justify-center gap-1 px-1.5 text-[11px]">
      {icon}<span className="truncate">{label}</span>
    </button>
  );
}

export interface BrowserOptions {
  /** Only these note types are offered (libraries: character/item/species). */
  types?: string[];
  onPlaceOnMap?: (noteId: string) => void;
  showTrackerPin?: boolean;
  /** Offer importing from My Library / Admin (campaigns). */
  importSources?: boolean;
  /** Only these tabs. One tab, and its row is hidden — there is nothing to choose. */
  tabs?: Tab[];
  /**
   * Show the GM's building tools (Smith, Guide, Parts, Import).
   *
   * Asked for rather than assumed, because this browser is also the Notes
   * panel, where a row of template tools has no business. It used to be
   * hidden there by accident — the tools lived inside the tabs' row, which
   * a one-tab browser hides — so moving them to a row of their own let them
   * out. Saying which panels want them is the honest version of that.
   */
  tools?: boolean;
}

/** An empty folder nobody has filled yet, remembered in this browser's own list. */
function useRememberedFolders(scopeKey: string): [string[], (next: string[]) => void] {
  const key = `ag-folders:${scopeKey}`;
  const [v, setV] = useState<string[]>(() => {
    try { const raw = JSON.parse(localStorage.getItem(key) || "[]"); return Array.isArray(raw) ? raw.filter((x) => typeof x === "string") : []; }
    catch { return []; }
  });
  return [v, (next) => { setV(next); try { localStorage.setItem(key, JSON.stringify(next)); } catch { /* private mode */ } }];
}

/**
 * Which folders this person has shut, remembered on their own machine.
 *
 * Shutting a folder is how someone says "not this, not now", and having to
 * say it again after every refresh — and after every change of side-panel
 * tab, since the browser is remade then — makes a tidy sidebar not worth
 * keeping tidy.
 *
 * Per person and per browser on purpose, not per campaign: whether a folder
 * is open is nobody else's business, and two people at the same table can
 * have the same folder open and shut at once without either of them being
 * wrong. Stored under the scope so two campaigns don't share one answer, and
 * under the tab so a "Skills" folder in Sheets and one in Notes are two
 * folders rather than one — which is what the rest of the browser already
 * assumes about folder paths.
 */
function useShutFolders(scopeKey: string, tab: string): [Set<string>, (path: string) => void] {
  const key = `ag-shut:${scopeKey}`;
  const [keys, setKeys] = useState<Set<string>>(() => {
    try {
      const stored = localStorage.getItem(key);
      // Nothing remembered yet: the Skills folder starts shut. It holds two
      // dozen sheets a GM edits now and then, and opening the panel into a
      // wall of them hides the characters, which is what the panel is for.
      if (stored === null) return new Set([tabFolderKey("characters", SHUT_AT_FIRST)]);
      const raw = JSON.parse(stored || "[]");
      return new Set(Array.isArray(raw) ? raw.filter((x: unknown) => typeof x === "string") : []);
    } catch { return new Set(); }
  });
  // Only this tab's, as bare paths, which is what the folder tree asks about.
  const shut = useMemo(() => {
    const out = new Set<string>();
    keys.forEach((k) => { const f = parseTabFolder(k); if (f?.tab === tab) out.add(f.path); });
    return out;
  }, [keys, tab]);
  const toggle = (path: string) => setKeys((was) => {
    const k = tabFolderKey(tab, path);
    const next = new Set(was);
    next.has(k) ? next.delete(k) : next.add(k);
    try { localStorage.setItem(key, JSON.stringify(Array.from(next))); } catch { /* private mode */ }
    return next;
  });
  return [shut, toggle];
}

export function AgNotesBrowser({ opts = {} }: { opts?: BrowserOptions }) {
  const { state, viewer, openNote, system, scope, request, key: scopeKey } = useAg();
  const { toast } = useToast();
  const play = usePlayView();
  const isGM = viewer.isGM;
  const allowed = opts.tabs;
  const [tabState, setTab] = useState<Tab>(allowed?.[0] ?? "characters");
  const [q, setQ] = useState("");
  const [creating, setCreating] = useState<null | { template: boolean; type?: string; folder: string }>(null);
  const [io, setIo] = useState(false);
  const [importing, setImporting] = useState(false);
  const [parts, setParts] = useState(false);
  const [naming, setNaming] = useState<null | { parent: string; path?: string }>(null);
  const [listMenu, setListMenu] = useState<null | { x: number; y: number }>(null);
  const [mine, setMine] = useRememberedFolders(scopeKey);

  const fail = (e: any) => toast({ title: "Couldn't do that", description: e?.message, variant: "destructive" });
  // A card on the player tracker is not a sheet you have — it never lists.
  const all = [...Array.from(state.notes.values())].filter((n) => !n.trackerOnly);
  const typeIds = useMemo(() => {
    const base = opts.types ?? AG_BUILTIN_TYPES.map((t) => t.id);
    return [...Array.from(new Set([...base, ...all.map((n) => n.type).filter((t) => !opts.types || opts.types.includes(t))]))];
  }, [all.length, opts.types]); // eslint-disable-line react-hooks/exhaustive-deps
  const typesOf = (t: Tab) => typeIds.filter((x) => agTabOfType(x) === t);
  // A tab that could never hold anything here isn't offered (My Library keeps no notes).
  // Describing an item: only for the account the server names.
  const smith0 = useItemSmith(viewer.userId);
  const smithOk = smith0.available;
  const [smith, setSmith] = useState(false);
  const tabs = CONTENT_TABS.filter(([t]) => (!allowed || allowed.includes(t)) && typesOf(t).length > 0);
  const tab: Tab = tabs.some(([t]) => t === tabState) ? tabState : tabs[0]?.[0] ?? "characters";
  const tabTypes = typesOf(tab);
  // After `tab`, because what is shut is remembered per tab. Still an
  // unconditional call, just a later one.
  const [shut, toggleShut] = useShutFolders(scopeKey, tab);
  /** Who may press New here: anyone on a tab of notes, the GM anywhere. */
  const mayCreate = isGM || tab === "notes";
  const search = q.trim().toLowerCase();
  // Templates sit with what they make, in whatever folder they're filed in;
  // they're the GM's building material, so players never see them at all.
  const list = all
    .filter((n) => tabTypes.includes(n.type))
    // One of a kind of creature, out on the table: it belongs to its token.
    // Leaving it out is the point — the only beast you can pick up is the
    // original, with its own stats, not a copy halfway through a fight.
    .filter((n) => !n.spawnedFrom)
    .filter((n) => isGM || !n.isTemplate)
    .filter((n) => !search || n.name.toLowerCase().includes(search))
    .sort((a, b) => Number(b.isTemplate) - Number(a.isTemplate) || a.name.localeCompare(b.name));

  // Folders live on the sheets, so the ones with anything in them need no list.
  // This is the rest: made, named, and still waiting for something.
  const empties = useMemo(() => {
    // An empty folder the GM made is the campaign's, but a player has no use
    // for one until something they can see is in it.
    const raw = Array.from(new Set([...(isGM ? state.settings?.folders ?? [] : []), ...mine]));
    return raw.map(parseTabFolder).filter((f): f is { tab: string; path: string } => !!f);
  }, [state.settings?.folders, mine, isGM]);
  const tree = useMemo(() => buildFolderTree(list, search ? [] : empties.filter((f) => f.tab === tab).map((f) => f.path)), [list, empties, tab, search]);

  const rememberFolders = async (next: Array<{ tab: string; path: string }>) => {
    const keys = Array.from(new Set(next.map((f) => tabFolderKey(f.tab, f.path))));
    // The GM's folders are the campaign's, so everyone gets them at once. A
    // player's own are their own, and live in their browser.
    if (scope.kind === "campaign" && isGM && state.settings) {
      try { await request({ op: "settings.update", settings: { ...state.settings, folders: keys } }); return; }
      catch (e) { fail(e); return; }
    }
    setMine(keys);
  };
  const addFolder = (parent: string, name: string) => {
    const clean = cleanFolderName(name);
    if (!clean) return;
    void rememberFolders([...empties, { tab, path: childFolder(parent, clean) }]);
  };
  const moveNote = (id: string, folder: string) => {
    const note = state.notes.get(id);
    if (!note || normalizeFolder(note.folder) === normalizeFolder(folder)) return;
    request({ op: "note.update", id, patch: { folder: folder || null } }).catch(fail);
  };
  /** Moving, renaming and deleting a folder are all one thing: its sheets get a new path. */
  const refolder = (from: string, to: string) => {
    for (const n of all) {
      if (!inFolder(n.folder ?? "", from) || !n.folder) continue;
      const next = movedFolder(n.folder, from, to);
      if (next !== normalizeFolder(n.folder)) request({ op: "note.update", id: n.id, patch: { folder: next || null } }).catch(fail);
    }
    const kept = empties.filter((f) => !(f.tab === tab && inFolder(f.path, from)));
    const moved = to ? empties.filter((f) => f.tab === tab && inFolder(f.path, from)).map((f) => ({ tab, path: movedFolder(f.path, from, to) })) : [];
    void rememberFolders([...kept, ...moved]);
  };
  const dropFolder = (from: string, parent: string) => { if (canMoveFolder(from, parent)) refolder(from, childFolder(parent, folderName(from))); };
  const renameFolder = (path: string, name: string) => {
    const clean = cleanFolderName(name);
    if (clean && clean !== folderName(path)) refolder(path, childFolder(parentFolder(path), clean));
  };
  const deleteFolder = async (path: string) => {
    const ok = await agConfirm(`Everything in “${folderName(path)}” moves up one level. Nothing is deleted.`, { title: "Remove this folder?", confirm: "Remove it" });
    if (ok) refolder(path, parentFolder(path));
  };
  /** Folders are tidying: the GM files anything, a player files what's theirs. */
  const mayFile = (note: AgNote) => canEditNoteHeader(note, viewer);
  const mayFolder = isGM || tab === "notes";
  const starterTypes = tabTypes.filter((t) => ["character", "npc", "item", "beast"].includes(t));

  // Dragging a sheet to a folder that is off the bottom of the list used to
  // be impossible: a drag takes the wheel and the trackbar with it. Holding
  // near an edge scrolls instead.
  const listRef = useRef<HTMLDivElement | null>(null);
  useDragScroll(listRef);

  const folderProps = {
    opts, onOpen: openNote, shut, toggle: toggleShut,
    moveNote, dropFolder, mayFile, mayFolder,
    onNewInside: (parent: string) => setNaming({ parent }),
    onRename: (path: string) => setNaming({ parent: parentFolder(path), path }),
    onDelete: deleteFolder,
    onNewHere: (folder: string) => setCreating({ template: false, folder, type: tabTypes.length === 1 ? tabTypes[0] : undefined }),
    mayCreate,
  };

  return (
    <div className="h-full flex flex-col text-stone-200" data-testid="ag-browser">
      {/* The tabs share the row evenly rather than each being as wide as its
          own word, so the strip reads as one control — and they have the row
          to themselves, so every one of them can be read. */}
      {tabs.length > 1 && (
        <div className="flex items-center gap-1 px-2 pt-2 shrink-0" data-testid="ag-browser-tabs">
          {tabs.map(([t, label]) => (
            <button key={t} type="button" onClick={() => setTab(t)} className={`h-8 px-1 rounded text-xs flex-1 min-w-0 truncate ${tab === t ? "bg-amber-600/90 text-white" : "bg-stone-800/80 text-stone-300"}`} data-testid={`ag-browser-tab-${t}`}>{label}</button>
          ))}
        </div>
      )}
      {/* The GM's building tools, on a row of their own.
          They used to share the tabs' row, which meant five tabs and four
          buttons fighting over a panel barely wide enough for the tabs
          alone — so the tabs read "Ch…", "Sp…", "Abi…" and the buttons were
          four unlabelled squares. A row each: the tabs get the width they
          need, and the tools say what they are.
          Shown to the GM in Player view too. They are ways into the panel,
          not ways to change a sheet, and a GM looking at the table as a
          player still wants to be able to reach the guide. */}
      {/* Drawn once the smith's answer is in, never before. Drawing three
          buttons and then four a moment later is a shuffle you can see, and
          the answer is remembered between loads so the wait is only ever on
          a browser that has not asked before. */}
      {isGM && opts.tools && smith0.settled && (
        <div className="flex items-center gap-1 px-2 pt-1.5 shrink-0" data-testid="ag-browser-tools">
          {smithOk && scope.kind === "campaign" && (
            <ToolButton onClick={() => setSmith(true)} icon={<Wand2 className="h-3.5 w-3.5" />} label="Smith"
              title="Item smith — describe what you want and have it made" testId="ag-item-smith-open" />
          )}
          <ToolButton onClick={() => openGuide("start")} icon={<HelpCircle className="h-3.5 w-3.5" />} label="Guide"
            title="How Agnostic works" testId="ag-guide-open-start" />
          <ToolButton onClick={() => setParts(true)} icon={<Blocks className="h-3.5 w-3.5" />} label="Parts"
            title="Components — the pieces sheets are built from" testId="ag-components" />
          <ToolButton onClick={() => setIo(true)} icon={<Download className="h-3.5 w-3.5" />} label="Import"
            title="Import / export templates" testId="ag-io" />
          <AgGuideHost primary={false} />
        </div>
      )}
      {smith && scope.kind === "campaign" && <ItemSmithDialog campaignId={scope.id} onClose={() => setSmith(false)} />}
      <div className="p-2 space-y-1.5 shrink-0">
        <div className="flex gap-1.5">
          <div className="relative flex-1">
            <Search className="h-3.5 w-3.5 absolute left-2 top-1/2 -translate-y-1/2 text-stone-500" />
            <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className="w-full h-9 pl-7 pr-2 rounded bg-stone-900 border border-stone-700 text-sm" data-testid="ag-browser-search" />
          </div>
          {mayFolder && <button type="button" onClick={() => setNaming({ parent: "" })} className="h-9 w-9 grid place-items-center rounded bg-stone-800 hover:bg-stone-700 text-stone-200" title="New folder" aria-label="New folder" data-testid="ag-new-folder"><FolderPlus className="h-4 w-4" /></button>}
          {mayCreate && <button type="button" onClick={() => setCreating({ template: false, folder: "", type: tabTypes.length === 1 ? tabTypes[0] : undefined })} className="h-9 px-3 rounded bg-amber-600 hover:bg-amber-500 text-white text-sm inline-flex items-center gap-1" data-testid="ag-new"><Plus className="h-4 w-4" /> New</button>}
        </div>
        {isGM && !play && opts.importSources && <button type="button" onClick={() => setImporting(true)} className="h-8 w-full rounded border border-dashed border-stone-700 text-xs text-stone-300 hover:border-amber-600 inline-flex items-center justify-center gap-1.5" data-testid="ag-import-from-library"><Library className="h-3.5 w-3.5" /> Bring sheets in</button>}
      </div>
      {/* Drop a sheet out here and it leaves whatever folder it was in, and
          right-click for the things you can make. */}
      <div ref={listRef} className="flex-1 min-h-0 overflow-y-auto px-2 pb-3" data-testid="ag-folder-root"
        onContextMenu={(e) => { if (!mayCreate && !mayFolder) return; e.preventDefault(); setListMenu({ x: e.clientX, y: e.clientY }); }}
        onDragOver={(e) => { if (dragKind(e)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; } }}
        onDrop={(e) => {
          const k = dragKind(e);
          if (!k) return;
          e.preventDefault();
          if (k === "note") moveNote(e.dataTransfer.getData(DND_NOTE), "");
          else dropFolder(e.dataTransfer.getData(DND_FOLDER), "");
        }}>
        <FolderRows node={tree} {...folderProps} />
        {!list.length && <div className="text-sm text-stone-500 p-3 text-center" data-testid="ag-browser-empty">{search ? "Nothing matches." : mayCreate ? "Nothing here yet — press New." : "Nothing has been shared with you yet."}</div>}
        {!all.length && isGM && <div className="text-center"><GuideButton label="New to Agnostic? Open the step-by-step guide" /></div>}
        {isGM && !play && !!starterTypes.length && !all.some((n) => n.isTemplate && tabTypes.includes(n.type)) && <StarterTemplates types={starterTypes} />}
        {isGM && !play && !opts.types && tab === "characters" && <StarterKits />}
      </div>
      {listMenu && (
        <MenuAt at={listMenu} testId="ag-list-menu" onClose={() => setListMenu(null)} items={[
          // Right-clicking the list makes what the list is for: on Items a new
          // item, on Characters a new character, and a folder to keep it in.
          ...(mayCreate ? [{
            icon: <Plus className="h-4 w-4" />,
            label: `New ${tabTypes.length === 1 ? agTypeLabel(tabTypes[0]).toLowerCase() : "sheet"}`,
            run: () => setCreating({ template: false, folder: "", type: tabTypes.length === 1 ? tabTypes[0] : undefined }),
            testId: "new",
          } as MenuItem] : []),
          ...(mayFolder ? [{ icon: <FolderPlus className="h-4 w-4" />, label: "New folder", run: () => setNaming({ parent: "" }), testId: "new-folder" } as MenuItem] : []),
          ...(isGM && !play && opts.importSources ? ["sep" as MenuItem,
            { icon: <Library className="h-4 w-4" />, label: "Bring sheets in", run: () => setImporting(true), testId: "import" } as MenuItem] : []),
        ]} />
      )}
      {creating && <CreateDialog template={creating.template} types={tabTypes} startType={creating.type} folder={creating.folder} onClose={() => setCreating(null)} />}
      {naming && <FolderDialog name={naming.path ? folderName(naming.path) : ""} parent={naming.parent}
        onSave={(name) => { naming.path ? renameFolder(naming.path, name) : addFolder(naming.parent, name); setNaming(null); }}
        onClose={() => setNaming(null)} />}
      {io && <ImportExportDialog onClose={() => setIo(false)} />}
      {parts && <AgPanel title="Components" onClose={() => setParts(false)} width={520} height={620} testId="ag-components-panel"><ComponentsManager /></AgPanel>}
      {importing && <ImportFromLibraryDialog onClose={() => setImporting(false)} />}
    </div>
  );
}

// What's being dragged over a folder: one sheet, or a folder and all of its own.
const DND_NOTE = "application/ag-note";
const DND_FOLDER = "application/ag-folder";
const dragKind = (e: React.DragEvent): "note" | "folder" | null => {
  const t = Array.from(e.dataTransfer.types ?? []);
  return t.includes(DND_NOTE) ? "note" : t.includes(DND_FOLDER) ? "folder" : null;
};

interface FolderProps {
  opts: BrowserOptions;
  onOpen: (id: string) => void;
  shut: Set<string>;
  toggle: (path: string) => void;
  moveNote: (id: string, folder: string) => void;
  dropFolder: (from: string, parent: string) => void;
  mayFile: (note: AgNote) => boolean;
  mayFolder: boolean;
  mayCreate: boolean;
  onNewInside: (parent: string) => void;
  onRename: (path: string) => void;
  onDelete: (path: string) => void;
  onNewHere: (folder: string) => void;
}

/** The folders of one folder, then its own sheets. */
function FolderRows({ node, ...p }: { node: FolderNode<AgNote> } & FolderProps) {
  return (
    <>
      {node.folders.map((f) => <FolderBlock key={f.path} node={f} {...p} />)}
      <div className="space-y-1">{node.items.map((n) => <NoteRow key={n.id} note={n} opts={p.opts} onOpen={p.onOpen} mayFile={p.mayFile(n)} />)}</div>
    </>
  );
}

function FolderBlock({ node, ...p }: { node: FolderNode<AgNote> } & FolderProps) {
  const [over, setOver] = useState(false);
  const [menu, setMenu] = useState<null | { x: number; y: number }>(null);
  const open = !p.shut.has(node.path);
  const count = countIn(node);
  const take = (e: React.DragEvent) => {
    const k = dragKind(e);
    if (!k) return;
    e.preventDefault();
    e.stopPropagation();
    setOver(false);
    if (k === "note") p.moveNote(e.dataTransfer.getData(DND_NOTE), node.path);
    else p.dropFolder(e.dataTransfer.getData(DND_FOLDER), node.path);
  };
  return (
    // Anywhere in the folder's block takes a drop, not just the row with its
    // name on it: aiming at a two-line strip is no fun.
    <div className={`rounded ${over ? "bg-amber-600/10 ring-1 ring-amber-500/70" : ""}`}
      onDragOver={(e) => { if (dragKind(e)) { e.preventDefault(); e.stopPropagation(); e.dataTransfer.dropEffect = "move"; setOver(true); } }}
      onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(false); }}
      onDrop={take}>
      <div className="flex items-center gap-1 rounded px-1 bg-stone-900/50"
        draggable={p.mayFolder}
        onDragStart={(e) => { e.dataTransfer.setData(DND_FOLDER, node.path); e.dataTransfer.effectAllowed = "move"; }}
        onContextMenu={(e) => { if (!p.mayFolder) return; e.preventDefault(); e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY }); }}
        data-testid={`ag-folder-${node.path}`}>
        <button type="button" onClick={() => p.toggle(node.path)} className="flex items-center gap-1 flex-1 min-w-0 text-[11px] uppercase tracking-wide text-stone-400 py-1">
          {open ? <ChevronDown className="h-3 w-3 shrink-0" /> : <ChevronRight className="h-3 w-3 shrink-0" />}
          {open ? <FolderOpen className="h-3 w-3 shrink-0 text-amber-500/80" /> : <Folder className="h-3 w-3 shrink-0 text-amber-500/80" />}
          <span className="truncate">{node.name}</span>
          <span className="ml-1 text-stone-600">{count}</span>
        </button>
        {p.mayFolder && (
          <button type="button" onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setMenu({ x: r.right, y: r.bottom }); }}
            className="h-6 w-6 grid place-items-center rounded text-stone-500 hover:text-stone-100 hover:bg-stone-800 shrink-0"
            title={`More for ${node.name}`} aria-label={`More for ${node.name}`} data-testid={`ag-folder-menu-${node.name}`}><MoreVertical className="h-3.5 w-3.5" /></button>
        )}
      </div>
      {menu && (
        <MenuAt at={menu} title={node.name} testId="ag-folder-actions" onClose={() => setMenu(null)} items={[
          ...(p.mayCreate ? [{ icon: <Plus className="h-4 w-4" />, label: "New sheet in here", run: () => p.onNewHere(node.path), testId: "new-sheet" } as MenuItem] : []),
          { icon: <FolderPlus className="h-4 w-4" />, label: "New folder in here", run: () => p.onNewInside(node.path), testId: "new-inside" },
          "sep",
          { icon: <Pencil className="h-4 w-4" />, label: "Rename…", run: () => p.onRename(node.path), testId: "rename" },
          // Nothing inside is deleted — it all moves up one level.
          { icon: <Trash2 className="h-4 w-4" />, label: "Remove folder", danger: true, run: () => p.onDelete(node.path), testId: "delete" },
        ]} />
      )}
      {open && <div className="pl-3 ml-3 border-l-2 border-amber-900/50 space-y-1"><FolderRows node={node} {...p} /></div>}
    </div>
  );
}

/** Making a folder, or renaming one. */
function FolderDialog({ name: start, parent, onSave, onClose }: { name: string; parent: string; onSave: (name: string) => void; onClose: () => void }) {
  const [name, setName] = useState(start);
  const save = () => { if (name.trim()) onSave(name.trim()); else onClose(); };
  return (
    <AgPanel title={start ? "Rename folder" : parent ? `New folder in ${folderName(parent)}` : "New folder"} onClose={onClose} width={340} height={180} testId="ag-folder-dialog"
      footer={<><button type="button" onClick={onClose} className="h-9 px-3 rounded text-sm text-stone-300 hover:bg-stone-800">Cancel</button><button type="button" onClick={save} className="h-9 px-4 rounded bg-amber-600 hover:bg-amber-500 text-white text-sm" data-testid="ag-folder-save">Save</button></>}>
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} placeholder="Weapons" className="w-full h-10 bg-stone-950 border border-stone-700 rounded px-2 text-stone-100" data-testid="ag-folder-name" />
      <div className="text-[11px] text-stone-500 mt-1.5">Drag sheets onto a folder to file them, and folders onto each other to nest them.</div>
    </AgPanel>
  );
}

function NoteRow({ note, opts, onOpen, mayFile }: { note: AgNote; opts: BrowserOptions; onOpen: (id: string) => void; mayFile?: boolean }) {
  const { state, viewer } = useAg();
  const template = note.templateId ? state.notes.get(note.templateId) : undefined;
  const pinned = !!state.settings?.tracker.pinned.includes(note.id);
  // Right-click the row, or press ⋯, for everything you can do with the sheet.
  const [menu, setMenu] = useState<null | { x: number; y: number }>(null);
  const press = useRef<ReturnType<typeof setTimeout> | null>(null);
  const longPressed = useRef(false);
  const cancelPress = () => { if (press.current) { clearTimeout(press.current); press.current = null; } };
  return (
    <div className="flex items-center gap-2 rounded-md border border-stone-800 bg-stone-900/70 hover:border-stone-600 px-1.5 py-1 group" draggable
      onDragStart={(e) => {
        // The map takes one of these; a folder in this list takes the other.
        e.dataTransfer.setData("application/character-id", `ag:${note.id}`);
        if (mayFile) e.dataTransfer.setData("application/ag-note", note.id);
        e.dataTransfer.effectAllowed = "copyMove";
      }}
      onContextMenu={(e) => { e.preventDefault(); e.stopPropagation(); setMenu({ x: e.clientX, y: e.clientY }); }}
      // Long-press on phones = right-click.
      onTouchStart={(e) => { cancelPress(); longPressed.current = false; const t = e.touches[0]; press.current = setTimeout(() => { longPressed.current = true; setMenu({ x: t.clientX, y: t.clientY }); }, 550); }}
      onTouchEnd={cancelPress} onTouchMove={cancelPress}
      data-testid={`ag-note-row-${note.name}`}>
      <button type="button" onClick={() => { if (longPressed.current) { longPressed.current = false; return; } onOpen(note.id); }} className="flex items-center gap-2 flex-1 min-w-0 text-left">
        <Portrait note={note} size={34} radius={6} />
        <span className="min-w-0">
          <span className="block text-sm text-stone-100 truncate">{note.name || "Untitled"}</span>
          <span className="block text-[10px] text-stone-500 truncate">{agTypeLabel(note.type)}{note.isTemplate ? ` template · v${note.templateMeta?.version ?? 1}` : ""}{template ? ` · ${template.name}` : ""}{viewer.isGM && note.ownerIds.length ? ` · ${note.ownerIds.map((id) => state.members.find((m) => m.userId === id)?.name ?? "?").join(", ")}` : ""}{note.copyOf ? copyWhere(state, note.id) : ""}</span>
        </span>
      </button>
      {note.isTemplate && <Lock className="h-3.5 w-3.5 text-stone-600" />}
      {pinned && opts.showTrackerPin && <Pin className="h-3.5 w-3.5 text-amber-400/80" aria-label="In the player tracker" />}
      <button type="button" onClick={(e) => { const r = (e.currentTarget as HTMLElement).getBoundingClientRect(); setMenu({ x: r.right, y: r.bottom }); }}
        className="h-8 w-8 grid place-items-center rounded text-stone-500 hover:text-stone-100 hover:bg-stone-800" title="More" aria-label={`More for ${note.name}`} data-testid={`ag-row-menu-${note.name}`}>
        <MoreVertical className="h-4 w-4" />
      </button>
      {menu && <NoteMenu note={note} opts={opts} at={menu} onOpen={onOpen} onClose={() => setMenu(null)} />}
    </div>
  );
}

/** Everything you can do with a sheet from the list: open, share, player tracker, map, rename, copy, delete. */
function NoteMenu({ note, opts, at, onOpen, onClose }: { note: AgNote; opts: BrowserOptions; at: { x: number; y: number }; onOpen: (id: string) => void; onClose: () => void }) {
  const { state, request, viewer, scope, system } = useAg();
  const { toast } = useToast();
  const { user } = useAuth() as any;
  const [panel, setPanel] = useState<null | "share" | "rename" | "assign">(null);
  const pinned = !!state.settings?.tracker.pinned.includes(note.id);
  const fail = (e: any) => toast({ title: "Couldn't do that", description: e.message, variant: "destructive" });
  const togglePin = () => {
    if (!state.settings) return;
    const t = state.settings.tracker;
    request({ op: "settings.update", settings: { ...state.settings, tracker: { ...t, pinned: pinned ? t.pinned.filter((x) => x !== note.id) : [...t.pinned, note.id] } } }).catch(fail);
  };
  const isGM = viewer.isGM;
  // A player picks up and puts down a sheet they can already change, without
  // waiting on the GM. Who else plays what is still the GM's to say, so they
  // get the full dialog below and a player gets this one line.
  const canPlay = !isGM && !note.isTemplate && scope.kind === "campaign" && note.ownerIds.includes(viewer.userId);
  const playingIt = assignedNoteOf(state.settings, viewer.userId) === note.id;
  type Item = MenuItem;
  const items: Item[] = [
    { icon: <ExternalLink className="h-4 w-4" />, label: "Open", run: () => onOpen(note.id), testId: "open" },
    ...(canPlay ? [{
      icon: <UserCheck className="h-4 w-4" />,
      label: playingIt ? "Stop playing this" : "Play this one",
      run: () => { void request({ op: "note.assign", noteId: playingIt ? null : note.id }).catch(fail); onClose(); },
      testId: "play",
    } as Item] : []),
    ...(isGM && !note.isTemplate && scope.kind === "campaign" ? [
      // Who plays it. The one people reach for most, so it sits near the top.
      { icon: <UserCheck className="h-4 w-4" />, label: "Assign to…", run: () => setPanel("assign"), testId: "assign" } as Item,
      { icon: <Share2 className="h-4 w-4" />, label: "Share with players…", run: () => setPanel("share"), testId: "share" } as Item,
    ] : []),
    ...(isGM && opts.showTrackerPin && !note.isTemplate ? [{ icon: pinned ? <PinOff className="h-4 w-4" /> : <Pin className="h-4 w-4" />, label: pinned ? "Remove from player tracker" : "Add to player tracker", run: togglePin, testId: "pin" } as Item] : []),
    ...(isGM && opts.onPlaceOnMap && !note.isTemplate ? [{ icon: <MapPin className="h-4 w-4" />, label: "Place on battlemap", run: () => opts.onPlaceOnMap!(note.id), testId: "place" } as Item] : []),
    ...(isGM ? ["sep" as Item,
      { icon: <Pencil className="h-4 w-4" />, label: "Rename…", run: () => setPanel("rename"), testId: "rename" } as Item,
      { icon: <Copy className="h-4 w-4" />, label: "Duplicate", run: () => request({ op: "note.duplicate", id: note.id }).then(() => toast({ title: "Duplicated" })).catch(fail), testId: "duplicate" } as Item,
      ...(scope.kind === "campaign" && user ? [{ icon: <Library className="h-4 w-4" />, label: "Save to My Library", run: () => agClient.request(agLibraryScope("library", user.id, system), { op: "note.copyFrom", sourceNoteId: note.id, sourceScope: scope }).then(() => toast({ title: "Saved to My Library" })).catch(fail), testId: "library" } as Item] : []),
      "sep" as Item,
      { icon: <Trash2 className="h-4 w-4" />, label: "Delete", danger: true, run: () => agConfirm(`Delete “${note.name}” for everyone? Its version history goes too.`, { title: "Delete this sheet?", confirm: "Delete" }).then((ok) => { if (ok) request({ op: "note.delete", id: note.id }).catch(fail); }), testId: "delete" } as Item,
    ] : []),
  ];
  if (panel === "share") return <ShareDialog note={note} onClose={onClose} />;
  if (panel === "assign") return <AssignDialog note={note} onClose={onClose} />;
  if (panel === "rename") return <RenameDialog note={note} onClose={onClose} />;
  return <MenuAt at={at} title={note.name || "Untitled"} items={items} keep={["share", "rename", "assign", "play"]} testId="ag-row-menu" onClose={onClose} />;
}

/** Who sees a sheet, who owns it — in one place, from the list. */
/**
 * Who plays this sheet, and who may change it.
 *
 * Two different things, and they used to be one. Playing a sheet is taking
 * its name and its face: its token is yours to move, and what you type shows
 * over its head. You do that with one sheet at a time, because you can only
 * be one person at the table — picking a second takes you off the first.
 *
 * Being able to change a sheet is not that. A GM runs three NPCs, a player
 * keeps a spare: edit access goes to as many as you like. Picking somebody to
 * play a sheet gives them edit access too, since you can hardly play what you
 * cannot touch — but taking them off it leaves that alone, in case it was
 * meant.
 */
function AssignDialog({ note: initial, onClose }: { note: AgNote; onClose: () => void }) {
  const { state, request, viewer } = useAg();
  const { toast } = useToast();
  const note = state.notes.get(initial.id) ?? initial;
  const fail = (e: any) => toast({ title: "Couldn't save", description: e?.message, variant: "destructive" });
  const set = (ownerIds: string[]) => request({ op: "note.update", id: note.id, patch: { ownerIds } }).catch(fail);
  const toggle = (id: string) => set(note.ownerIds.includes(id) ? note.ownerIds.filter((x) => x !== id) : [...note.ownerIds, id]);
  // Playing it. One sheet each, so this moves them rather than adding.
  const assign = (userId: string, on: boolean) =>
    request({ op: "note.assign", noteId: on ? note.id : null, userId }).catch(fail);
  const playing = (userId: string) => assignedNoteOf(state.settings, userId) === note.id;
  const mine = playing(viewer.userId);
  /** The sheet this person is on now, when it isn't this one. */
  const alreadyOn = (userId: string) => {
    const id = assignedNoteOf(state.settings, userId);
    return id && id !== note.id ? state.notes.get(id)?.name ?? null : null;
  };
  // Assigned, but hidden from everyone: they'd never find it.
  const hidden = note.acl.view === "gm" && note.ownerIds.some((id) => id !== viewer.userId);
  return (
    <AgPanel title={<span className="inline-flex items-center gap-1.5"><UserCheck className="h-4 w-4 text-amber-400" />Assign “{note.name || "Untitled"}”</span>}
      onClose={onClose} width={420} height={430} testId="ag-assign"
      footer={<button type="button" onClick={onClose} className="h-9 px-4 rounded bg-amber-600 hover:bg-amber-500 text-white text-sm" data-testid="ag-assign-done">Done</button>}>
      <div className="space-y-3 text-stone-200">
        <button type="button" onClick={() => assign(viewer.userId, !mine)}
          className={`w-full h-10 rounded-md border text-sm ${mine ? "border-amber-500 bg-amber-500/15 text-amber-200" : "border-stone-700 hover:border-amber-600"}`}
          data-testid="ag-assign-me">{mine ? "You're playing this — stop" : "Play this one"}</button>

        <div className="space-y-1.5">
          <div className="text-[11px] uppercase tracking-wide text-amber-400/90">Playing it</div>
          <div className="flex flex-wrap gap-1.5">
            {state.members.map((m) => {
              const on = playing(m.userId);
              const other = alreadyOn(m.userId);
              return (
                <button key={m.userId} type="button" onClick={() => assign(m.userId, !on)}
                  title={other ? `${m.name} is playing ${other} — this takes them off it` : undefined}
                  className={`h-8 px-2.5 rounded-full border text-xs ${on ? "border-amber-500 bg-amber-500/15 text-amber-200" : "border-stone-700 text-stone-300"}`}
                  data-testid={`ag-assign-${m.name}`}>{m.name}{m.role === "gm" ? " (GM)" : ""}</button>
              );
            })}
            {!state.members.length && <span className="text-xs text-stone-500">Nobody has joined yet.</span>}
          </div>
          <div className="text-[11px] text-stone-500 leading-snug">
            One sheet each: picking someone takes them off whatever they were playing. They move its token, press its buttons and carry its things, and what they say shows over its head.
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] uppercase tracking-wide text-amber-400/90">Can change it</div>
          <div className="flex flex-wrap gap-1.5">
            {state.members.map((m) => {
              const on = note.ownerIds.includes(m.userId);
              return (
                <button key={m.userId} type="button" onClick={() => toggle(m.userId)}
                  className={`h-8 px-2.5 rounded-full border text-xs ${on ? "border-sky-500 bg-sky-500/15 text-sky-200" : "border-stone-700 text-stone-300"}`}
                  data-testid={`ag-edit-${m.name}`}>{m.name}{m.role === "gm" ? " (GM)" : ""}</button>
              );
            })}
          </div>
          <div className="text-[11px] text-stone-500 leading-snug">
            As many sheets as you like. Whoever plays it gets this anyway.
          </div>
        </div>
        {hidden && (
          <div className="rounded-md border border-amber-800/60 bg-amber-950/30 p-2 space-y-1.5" data-testid="ag-assign-hidden">
            <div className="text-[11px] text-amber-200">Only you can see this sheet, so they won't find it.</div>
            <button type="button" onClick={() => request({ op: "note.update", id: note.id, patch: { acl: { ...note.acl, view: "owners" } as AgAcl } }).catch(fail)}
              className="h-8 px-2.5 rounded border border-amber-700 text-xs text-amber-200 hover:bg-amber-900/40" data-testid="ag-assign-show">Let them see it</button>
          </div>
        )}
      </div>
    </AgPanel>
  );
}

export function ShareDialog({ note: initial, onClose }: { note: AgNote; onClose: () => void }) {
  const { state, request } = useAg();
  const { toast } = useToast();
  const note = state.notes.get(initial.id) ?? initial;
  // Everyone at the table can be given a sheet — a GM plays characters too.
  const players = state.members;
  const update = (patch: any) => request({ op: "note.update", id: note.id, patch }).catch((e: any) => toast({ title: "Couldn't save", description: e.message, variant: "destructive" }));
  const everyone = note.acl.view === "everyone";
  const hidden = note.acl.view === "gm";
  const quick = (k: "everyone" | "gm") => update({ acl: { ...note.acl, view: k } as AgAcl, ...(k === "everyone" && note.bodyAcl.view === "gm" ? { bodyAcl: { ...note.bodyAcl, view: "inherit" } } : {}) });
  return (
    <AgPanel title={<span className="inline-flex items-center gap-1.5"><Share2 className="h-4 w-4 text-amber-400" />Share “{note.name || "Untitled"}”</span>} onClose={onClose} width={440} height={560} testId="ag-share">
      <div className="space-y-4 text-stone-200">
        <div className="flex flex-wrap gap-1.5">
          <button type="button" onClick={() => quick("everyone")} className={`h-9 px-3 rounded-md border text-sm ${everyone ? "border-amber-500 bg-amber-500/15 text-amber-200" : "border-stone-700 hover:border-amber-700"}`} data-testid="ag-share-everyone">Everyone in the campaign</button>
          <button type="button" onClick={() => quick("gm")} className={`h-9 px-3 rounded-md border text-sm ${hidden ? "border-amber-500 bg-amber-500/15 text-amber-200" : "border-stone-700 hover:border-amber-700"}`} data-testid="ag-share-gm">Only me (GM)</button>
        </div>
        <div className="space-y-1.5">
          <div className="text-[11px] text-stone-400">Who sees its name & portrait (or pick specific players)</div>
          <AclEditor acl={note.acl} allowInherit={false} onChange={(acl: AgAcl) => update({ acl })} editLabel="Rename" />
          <div className="text-[11px] text-stone-400 pt-1">Who sees the rest of the sheet</div>
          <AclEditor acl={note.bodyAcl} onChange={(bodyAcl: AgAcl) => update({ bodyAcl })} />
        </div>
        <div className="space-y-1.5">
          <div className="text-[11px] text-stone-400">Assigned to — who plays this sheet: moves its token, changes its values, uses its buttons, carries its things</div>
          <div className="flex flex-wrap gap-1.5">
            {players.map((m) => {
              const on = note.ownerIds.includes(m.userId);
              return <button key={m.userId} type="button" onClick={() => update({ ownerIds: on ? note.ownerIds.filter((x) => x !== m.userId) : [...note.ownerIds, m.userId] })}
                className={`h-8 px-2.5 rounded-full border text-xs ${on ? "border-amber-500 bg-amber-500/15 text-amber-200" : "border-stone-700 text-stone-300"}`} data-testid={`ag-share-owner-${m.name}`}>{m.name}{m.role === "gm" ? " (GM)" : ""}</button>;
            })}
            {!players.length && <span className="text-xs text-stone-500">Nobody has joined yet.</span>}
          </div>
        </div>
        <div className="text-[10px] text-stone-500">Values, sections and buttons on the sheet can still be hidden individually (their own settings).</div>
      </div>
    </AgPanel>
  );
}

function RenameDialog({ note, onClose }: { note: AgNote; onClose: () => void }) {
  const { request } = useAg();
  const { toast } = useToast();
  const [name, setName] = useState(note.name);
  const save = () => { if (name.trim() && name !== note.name) request({ op: "note.update", id: note.id, patch: { name: name.trim() } }).catch((e: any) => toast({ title: "Couldn't rename it", description: e.message, variant: "destructive" })); onClose(); };
  return (
    <AgPanel title="Rename" onClose={onClose} width={340} height={170} testId="ag-rename"
      footer={<><button type="button" onClick={onClose} className="h-9 px-3 rounded text-sm text-stone-300 hover:bg-stone-800">Cancel</button><button type="button" onClick={save} className="h-9 px-4 rounded bg-amber-600 hover:bg-amber-500 text-white text-sm" data-testid="ag-rename-save">Save</button></>}>
      <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && save()} className="w-full h-10 bg-stone-950 border border-stone-700 rounded px-2 text-stone-100" data-testid="ag-rename-input" />
    </AgPanel>
  );
}

function CreateDialog({ template: startTemplate, types, startType, folder, onClose }: { template: boolean; types: string[]; startType?: string; folder?: string; onClose: () => void }) {
  const { state, request, openNote, viewer } = useAg();
  const { toast } = useToast();
  const [name, setName] = useState("");
  const [template, setTemplate] = useState(startTemplate);
  const [type, setType] = useState(startType ?? types[0] ?? "character");
  const templates = [...Array.from(state.notes.values())].filter((n) => n.isTemplate && n.type === type);
  const [templateId, setTemplateId] = useState<string>("");
  const [owners, setOwners] = useState<string[]>([]);
  // Anyone at the table, the GM included: a sheet can be made already assigned.
  const players = state.members;
  const create = async () => {
    try {
      const res = await request<{ noteId: string }>({ op: "note.create", type, name: name.trim() || (template ? `${agTypeLabel(type)} template` : `New ${agTypeLabel(type)}`), isTemplate: template, templateId: template ? null : templateId || null, ownerIds: owners, folder: folder || null });
      onClose();
      openNote(res.noteId);
    } catch (e: any) { toast({ title: "Couldn't create it", description: e.message, variant: "destructive" }); }
  };
  return (
    <AgPanel title={template ? "New template" : "New sheet"} onClose={onClose} width={440} height={560} testId="ag-create"
      footer={<>
        <button type="button" onClick={onClose} className="h-9 px-3 rounded text-sm text-stone-300 hover:bg-stone-800">Cancel</button>
        <button type="button" onClick={create} className="h-9 px-4 rounded bg-amber-600 hover:bg-amber-500 text-white text-sm" data-testid="ag-create-submit">Create</button>
      </>}>
        <div className="space-y-3 text-stone-200">
          <input autoFocus value={name} onChange={(e) => setName(e.target.value)} onKeyDown={(e) => e.key === "Enter" && create()} placeholder="Name" className="w-full h-10 bg-stone-950 border border-stone-700 rounded px-2" data-testid="ag-create-name" />
          {folder && <div className="text-[11px] text-stone-400 inline-flex items-center gap-1.5"><FolderOpen className="h-3.5 w-3.5 text-amber-500/80" /> Goes in {folder}</div>}
          <div>
            <div className="text-[11px] text-stone-400 mb-1">Kind</div>
            <div className="flex flex-wrap gap-1">
              {types.map((t) => <button key={t} type="button" onClick={() => { setType(t); setTemplateId(""); }} className={`h-8 px-2.5 rounded-full border text-xs ${type === t ? "border-amber-500 text-amber-200 bg-amber-500/10" : "border-stone-700 text-stone-300"}`}>{agTypeLabel(t)}</button>)}
              <input placeholder="+ new kind" onBlur={(e) => { const v = e.target.value.trim().toLowerCase().replace(/[^a-z0-9_]+/g, "_"); if (v) setType(v); }} className="h-8 w-28 bg-stone-950 border border-stone-700 rounded-full px-2.5 text-xs" />
            </div>
          </div>
          {viewer.isGM && (
            <label className="flex items-start gap-2 rounded-lg border border-stone-800 bg-stone-900/60 p-2 cursor-pointer" data-testid="ag-create-as-template">
              <input type="checkbox" checked={template} onChange={(e) => setTemplate(e.target.checked)} className="mt-0.5 accent-amber-600" />
              <span className="min-w-0">
                <span className="block text-sm text-stone-200">Make this a template</span>
                <span className="block text-[11px] text-stone-500">A sheet others are built from: its values, layout and buttons are what every new one starts with. Only you can see it.</span>
              </span>
            </label>
          )}
          {!template && (
            <div>
              <div className="text-[11px] text-stone-400 mb-1">Template (locked once chosen)</div>
              <NotePicker value={templateId} onChange={setTemplateId} notes={templates} title={`${agTypeLabel(type)} templates`} noneLabel="Blank sheet" placeholder="Blank sheet" testId="ag-create-template" />
              {!templates.length && <div className="text-[10px] text-stone-500 mt-1">No {agTypeLabel(type)} templates yet — tick the box above to make one.</div>}
            </div>
          )}
          {!template && players.length > 0 && (
            <div>
              <div className="text-[11px] text-stone-400 mb-1">Assigned to</div>
              <div className="flex flex-wrap gap-1">{players.map((m) => <button key={m.userId} type="button" onClick={() => setOwners(owners.includes(m.userId) ? owners.filter((x) => x !== m.userId) : [...owners, m.userId])} className={`h-8 px-2.5 rounded-full border text-xs ${owners.includes(m.userId) ? "border-amber-500 text-amber-200" : "border-stone-700 text-stone-300"}`} data-testid={`ag-create-owner-${m.name}`}>{m.name}{m.role === "gm" ? " (GM)" : ""}</button>)}</div>
            </div>
          )}
        </div>
    </AgPanel>
  );
}

/** Copy sheets/templates from My Library or Admin into this campaign. */
/** Somewhere sheets can be brought in from. */
interface Source { kind: "admin" | "campaign"; id: string; system: string | null; name: string }

/**
 * Bringing sheets in from somewhere else.
 *
 * Any GM, from the admin library of any Agnostic system or from any campaign
 * they run themselves. Whole sections at a time or one sheet at a time, and
 * what each sheet holds comes with it — an ability without its aspects is a
 * title.
 *
 * Every one is a copy and nothing more. The two campaigns know nothing of
 * each other afterwards: no template link, no owners, no trace of where it
 * came from, and the connections are rebuilt only among the sheets that came
 * along, so nothing can end up pointing into another campaign.
 */
function ImportFromLibraryDialog({ onClose }: { onClose: () => void }) {
  const { scope, system } = useAg();
  const [sources, setSources] = useState<Source[] | null>(null);
  const [source, setSource] = useState<Source | null>(null);

  useEffect(() => {
    let live = true;
    fetch("/api/ag/import-sources", { credentials: "include" })
      .then((r) => (r.ok ? r.json() : { sources: [] }))
      .then((d) => {
        if (!live) return;
        // Not this campaign: there is nothing to bring in from yourself.
        const here = (d.sources ?? []).filter((x: Source) => !(x.kind === scope.kind && x.id === scope.id));
        setSources(here);
        setSource(here.find((x: Source) => x.kind === "admin" && x.system === system) ?? here[0] ?? null);
      })
      .catch(() => { if (live) setSources([]); });
    return () => { live = false; };
  }, [scope.kind, scope.id, system]);

  const mismatch = !!source && !!source.system && !!system && source.system !== system;
  const asScope = (x: Source): AgScope => (x.kind === "admin" ? agLibraryScope("admin", "", x.system ?? undefined) : { kind: "campaign", id: x.id });

  return (
    <AgPanel title="Bring sheets in" onClose={onClose} width={520} height={660} testId="ag-bring-in">
      {sources === null && <div className="p-3 text-sm text-stone-500">Looking…</div>}
      {sources !== null && !sources.length && (
        <div className="p-3 text-sm text-stone-500">Nowhere to bring anything in from yet — you'd need another campaign of your own.</div>
      )}
      {!!sources?.length && (
        <div className="space-y-2">
          <label className="block">
            <span className="mb-1 block text-[10px] uppercase tracking-wide text-amber-400/80">From</span>
            <select
              value={`${source?.kind}:${source?.id}:${source?.system ?? ""}`}
              onChange={(e) => setSource(sources.find((x) => `${x.kind}:${x.id}:${x.system ?? ""}` === e.target.value) ?? null)}
              className="h-9 w-full rounded border border-stone-700 bg-stone-900 px-2 text-sm text-stone-100"
              data-testid="ag-bring-in-source"
            >
              {sources.map((x) => (
                <option key={`${x.kind}:${x.id}:${x.system ?? ""}`} value={`${x.kind}:${x.id}:${x.system ?? ""}`}>{x.name}</option>
              ))}
            </select>
          </label>

          {mismatch && (
            <div className="flex items-start gap-1.5 rounded border border-amber-700/50 bg-amber-950/25 px-2 py-1.5 text-[11px] text-amber-200" data-testid="ag-bring-in-mismatch">
              <AlertTriangle className="mt-px h-3.5 w-3.5 shrink-0" />
              <span>
                That's a <b>{systemLabel(source!.system)}</b> campaign and this is <b>{systemLabel(system)}</b>. A sheet
                is a sheet, so it'll come across and work — but anything it leans on that only the other system has
                (a value, a roll's attribute) won't mean the same here. Worth a look once it's in.
              </span>
            </div>
          )}

          {source && (
            <AgScopeProvider key={`${source.kind}:${source.id}:${source.system}`} scope={asScope(source)}>
              <SourceList target={scope} source={asScope(source)} />
            </AgScopeProvider>
          )}
        </div>
      )}
    </AgPanel>
  );
}

/**
 * What is in the chosen place, and what to bring over.
 *
 * Sections first, because "all the item templates" is what somebody usually
 * means, and picking forty things one at a time to express it is a worse way
 * to say the same thing.
 */
function SourceList({ target, source }: { target: AgScope; source: AgScope }) {
  const { state } = useAg();
  const { toast } = useToast();
  const [done, setDone] = useState<Set<string>>(new Set());
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const [busy, setBusy] = useState(false);

  const all = Array.from(state.notes.values()).sort((a, b) => Number(b.isTemplate) - Number(a.isTemplate) || a.name.localeCompare(b.name));
  const sectionOf = (n: AgNote) => (n.isTemplate ? "Templates" : agTypeLabel(n.type));
  const kinds = Array.from(new Set(all.map(sectionOf)));
  const notes = all.filter((n) => (!kind || sectionOf(n) === kind) && (!q.trim() || n.name.toLowerCase().includes(q.trim().toLowerCase())));

  const bring = async (ids: string[], what: string) => {
    if (!ids.length || busy) return;
    setBusy(true);
    try {
      const r = await agClient.request<{ copied: number; extra: number; links: number }>(
        target, { op: "note.importFrom", sourceScope: source, noteIds: ids },
      );
      setDone(new Set([...Array.from(done), ...ids]));
      setPicked(new Set());
      toast({
        title: `Brought in ${what}`,
        description: r.extra > 0
          ? `${r.copied} sheets in all — ${r.extra} that these hold came along too. Copies: nothing is linked back.`
          : "Copies: nothing is linked back to where they came from.",
      });
    } catch (e: any) {
      toast({ title: "Couldn't bring that in", description: e.message, variant: "destructive" });
    } finally { setBusy(false); }
  };

  const toggle = (id: string) => {
    const next = new Set(picked);
    if (next.has(id)) next.delete(id); else next.add(id);
    setPicked(next);
  };

  return (
    <div className="space-y-2 py-1">
      <div className="relative">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-stone-500" />
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Search…" className="w-full h-9 pl-9 pr-2 rounded-md bg-stone-800 border border-stone-700 text-sm text-stone-100" data-testid="ag-bring-in-search" />
      </div>
      {kinds.length > 1 && (
        <div className="flex gap-1 overflow-x-auto no-scrollbar">
          {["", ...kinds].map((k) => <button key={k || "all"} type="button" onClick={() => setKind(k)} className={`h-7 px-2.5 rounded-full text-[11px] border shrink-0 ${kind === k ? "border-amber-500 text-amber-300 bg-amber-500/10" : "border-stone-700 text-stone-400"}`}>{k || "All"}</button>)}
        </div>
      )}

      <div className="flex items-center gap-1.5">
        <button
          type="button" disabled={busy || !notes.length}
          onClick={() => bring(notes.map((n) => n.id), kind ? `all of ${kind}` : "everything shown")}
          className="h-8 flex-1 rounded border border-dashed border-stone-700 text-[11px] text-stone-300 hover:border-amber-600 disabled:opacity-40"
          data-testid="ag-bring-in-section"
        >
          {busy ? "Bringing…" : `Bring in ${kind ? `all ${notes.length} of ${kind}` : `all ${notes.length} shown`}`}
        </button>
        {!!picked.size && (
          <button
            type="button" disabled={busy}
            onClick={() => bring(Array.from(picked), `${picked.size} sheet${picked.size === 1 ? "" : "s"}`)}
            className="h-8 shrink-0 rounded bg-amber-600 px-3 text-[11px] text-white hover:bg-amber-500 disabled:opacity-40"
            data-testid="ag-bring-in-picked"
          >
            Bring in {picked.size} picked
          </button>
        )}
      </div>

      <div className="text-[11px] text-stone-500">
        Each one is copied in, along with what it holds and the components it uses. The copy is yours to change, and
        nothing is linked back: editing it never touches where it came from.
      </div>

      {notes.map((n) => (
        <div key={n.id} className={`flex items-center gap-3 p-2.5 rounded-lg border ${picked.has(n.id) ? "border-amber-600 bg-amber-950/20" : "bg-stone-800 border-stone-700"}`}>
          <input
            type="checkbox" className="accent-amber-500" checked={picked.has(n.id)}
            onChange={() => toggle(n.id)} aria-label={`Pick ${n.name}`} data-testid={`ag-pick-${n.name}`}
          />
          <Portrait note={n} size={36} radius={6} />
          <span className="flex-1 min-w-0"><span className="block text-sm font-medium text-stone-100 truncate">{n.name}</span><span className="block text-xs text-stone-400">{agTypeLabel(n.type)}{n.isTemplate ? " template" : ""}{n.folder ? ` · ${n.folder}` : ""}</span></span>
          <button type="button" disabled={done.has(n.id) || busy} onClick={() => bring([n.id], n.name)} className="h-8 px-3 rounded bg-amber-600 hover:bg-amber-500 text-white text-xs inline-flex items-center gap-1 disabled:bg-emerald-800" data-testid={`ag-copy-${n.name}`}>{done.has(n.id) ? "Added" : <><Plus className="h-3.5 w-3.5" /> Add</>}</button>
        </div>
      ))}
      {!notes.length && <div className="text-sm text-stone-500 p-3 text-center">{q || kind ? "Nothing matches." : "Nothing there yet."}</div>}
    </div>
  );
}


/** Ready-made game systems built from Agnostic parts — fully editable once added. */
function StarterKits() {
  const { state, request } = useAg();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  if (Array.from(state.notes.values()).some((n) => n.isTemplate && n.name === "CA Character")) return null;
  const add = async () => {
    const ok = await agConfirm(
      "Adds the Cultivator's Adventure character sheet (Overview, Skills, Ability, Inventory, Traits), item templates (weapon, armor, consumable, rune, container, currency…), wounds and traits, a C.A. player tracker card, and an example character with gear to try it on. Everything is ordinary Agnostic content you can change.",
      { title: "Add Cultivator's Adventure?", confirm: "Add it", danger: false },
    );
    if (!ok) return;
    setBusy(true);
    try {
      const r = await request<{ templates: number; sheets: number }>({ op: "kit.apply", kit: "ca", examples: true });
      toast({ title: "Cultivator's Adventure added", description: `${r.templates} templates${r.sheets ? ` and an example character with ${r.sheets - 1} items, wounds and a trait` : ""}. Look in the “${"Cultivator's Adventure"}” folder.` });
    } catch (e: any) { toast({ title: "Couldn't add it", description: e.message, variant: "destructive" }); }
    finally { setBusy(false); }
  };
  return (
    <div className="mt-3 rounded-lg border border-stone-800 bg-stone-900/60 p-2.5 space-y-1.5" data-testid="ag-starter-kits">
      <div className="text-[10px] uppercase tracking-wide text-amber-400/90">Starter kits</div>
      <button type="button" disabled={busy} onClick={add} className="w-full flex items-center gap-3 p-2 rounded-lg bg-stone-800 border border-stone-700 hover:border-amber-700 text-left disabled:opacity-60" data-testid="ag-kit-ca">
        <span className="h-9 w-9 rounded bg-stone-900 border border-stone-700 grid place-items-center text-amber-400 shrink-0">{busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Flame className="h-4 w-4" />}</span>
        <span className="min-w-0"><span className="block text-sm text-stone-100">Cultivator's Adventure (C.A.)</span><span className="block text-[11px] text-stone-400">The C.A. sheet, inventory, items, wounds and traits — built in Agnostic so you can change any of it.</span></span>
      </button>
    </div>
  );
}

/** One click: a blank template for each kind, ready to be designed. */
function StarterTemplates({ types }: { types: string[] }) {
  const { request } = useAg();
  const { toast } = useToast();
  const [busy, setBusy] = useState(false);
  return (
    <div className="text-center">
      <button type="button" disabled={busy} onClick={async () => {
        setBusy(true);
        try { for (const t of types) await request({ op: "note.create", type: t, name: `${agTypeLabel(t)}`, isTemplate: true }); }
        catch (e: any) { toast({ title: "Couldn't create them", description: e.message, variant: "destructive" }); }
        finally { setBusy(false); }
      }} className="h-9 px-3 rounded bg-stone-800 hover:bg-stone-700 text-xs text-stone-200" data-testid="ag-starter-templates">
        Add blank templates: {types.map(agTypeLabel).join(", ")}
      </button>
    </div>
  );
}

/** Where someone's copy is now: " · on Aria" (what it's attached to), or " · on no one" (put away). */
function copyWhere(state: ReturnType<typeof useAg>["state"], noteId: string): string {
  const on = Array.from(state.links.values()).filter((l) => l.fromNoteId === noteId).map((l) => state.notes.get(l.toNoteId)?.name).filter(Boolean);
  return on.length ? ` · on ${on.join(", ")}` : " · on no one";
}
