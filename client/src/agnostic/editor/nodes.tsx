// Custom document nodes for Agnostic sheets. Every node is a *reference*:
// values live in the data layer, restricted text lives in its own region doc.
// The document only says where things go.
import React, { createContext, useContext, useEffect, useMemo, useState } from "react";
import { Node, Extension, mergeAttributes } from "@tiptap/core";
import { Plugin, PluginKey } from "@tiptap/pm/state";
import type { Node as PMNode } from "@tiptap/pm/model";
import { ySyncPluginKey } from "@tiptap/y-tiptap";
import { NodeViewWrapper, NodeViewContent, ReactNodeViewRenderer, type NodeViewProps } from "@tiptap/react";
import * as Y from "yjs";
import { Settings2, GripVertical, Trash2, Lock, EyeOff, LayoutGrid, Check, Plus, Minus, ArrowUp, ArrowDown, ChevronRight, ChevronLeft } from "lucide-react";
import { Fragment } from "@tiptap/pm/model";
import type { AgLayout, AgLayoutItem, AgLook } from "@shared/agnostic/types";
import { regionDocName } from "@shared/agnostic/types";
import { describeAudience } from "@shared/agnostic/acl";
import { useAg, useAgMaybe, useMemberName, connectionLabels } from "../hooks";
import { FieldDisplay, ActionButton, ChartWidget, LinksTable, NoteChip, ComponentView, LayoutView } from "../widgets";
import { LayoutEditor, RefList } from "../LayoutEditor";
import { RefPicker, AclEditor, ComponentPicker } from "../pickers";
import { AgPanel, agConfirm } from "../float";
import { AgIcon, IconGrid } from "../icons";
import { LinksConfigEditor } from "../links";
import { RollsBlock } from "../rolls";
import { EffectsBlock } from "../effects";
import { ActionPicker } from "../ActionEditor";
import { CANVAS_ORIGIN } from "../client";
import { BlockFrame, LookEditor, TooltipEditor, type LookKind } from "../look";
import { TipIcon, TipContent } from "../tips";
import { CraftStation, CraftBench, ExperimentControls } from "../craft/CraftHost";
import { CraftDefBlock } from "../craft/CraftDefEditor";
import { ShiftBlock } from "../Shapeshift";
import { SkillsBlock } from "../skills";
import { FateBlock, TokensBlock } from "../AgTable";
import { mergeLook } from "../lookUtil";
import { LanguageKey } from "../language/LanguageKey";
import { Glyph } from "../language/GlyphPad";
import { readMap, readTraces } from "@shared/agnostic/glyphs";
import { PassageView, directionOf } from "../language/PassageView";
import type { AgWritten } from "../language/passage";
import { tokensOn } from "@shared/agnostic/language";
import { pagesAcross, pagesShown, turnTo, showLeaves } from "./pageTurn";
// Circular by design: regions contain editors that contain regions.
import { AgEditor } from "./AgEditor";
import { Pull } from "../Pull";

/** The Y.Doc and note an editor instance is bound to (regions get their own). */
export interface AgDocCtx { doc: Y.Doc; noteId: string; undo?: () => void; redo?: () => void }
export const AgDocContext = createContext<AgDocCtx | null>(null);
const useDocCtx = () => useContext(AgDocContext);

const stopInside = ({ event }: { event: Event }) => {
  const t = event.target as HTMLElement | null;
  // Let ProseMirror handle dragging the node by its handle; everything else inside stays local.
  if (t?.closest?.("[data-drag-handle]")) return false;
  return true;
};

/** Look stored on a node: the `look` attribute, with older attributes (colour) as a fallback. */
function nodeLook(attrs: any): AgLook {
  return mergeLook({ color: attrs.color || undefined }, attrs.look && typeof attrs.look === "object" ? attrs.look : undefined);
}
function lookUpdater(p: NodeViewProps) {
  return (patch: Partial<AgLook>) => {
    const next: Record<string, unknown> = { ...(p.node.attrs.look ?? {}), ...patch };
    for (const k of Object.keys(next)) if (next[k] === undefined) delete next[k];
    p.updateAttributes({ look: next });
  };
}

interface FrameSpec { look: AgLook; onLook: (patch: Partial<AgLook>) => void; height?: { value: number; min: number; max: number } }

function Shell({ selected, editable, children, tools, label, className = "", inline, frame }: {
  selected: boolean; editable: boolean; children: React.ReactNode | ((live: Partial<AgLook> | null) => React.ReactNode); tools?: React.ReactNode; label?: string; className?: string; inline?: boolean;
  /** Blocks: width / align / background + drag-to-resize. */
  frame?: FrameSpec;
}) {
  const body = typeof children === "function" ? children(null) : children;
  if (inline) return <NodeViewWrapper as="span" className={`ag-inline ${selected ? "ring-1 ring-amber-400 rounded" : ""} ${className}`}>{body}{editable && <span className={`ag-inline-tools ${selected ? "" : "ag-touch-only"}`}>{tools}</span>}</NodeViewWrapper>;
  return (
    <NodeViewWrapper className={`ag-node-wrap group relative my-1.5 ${className}`}>
      {editable && (
        <div className={`ag-node-tools absolute -left-1 -top-2.5 z-10 flex items-center gap-0.5 rounded bg-stone-900/95 border border-stone-700 px-0.5 shadow ${selected ? "opacity-100" : "opacity-0"} transition-opacity`} contentEditable={false}>
          <span data-drag-handle draggable className="h-6 w-5 grid place-items-center cursor-grab text-stone-400" title="Drag to move"><GripVertical className="h-3.5 w-3.5" /></span>
          {label && <span className="text-[10px] text-stone-400 px-0.5">{label}</span>}
          {tools}
        </div>
      )}
      <div className={`${editable ? "ag-node-body" : ""} ${selected ? "ring-1 ring-amber-400/70 rounded" : ""}`}>
        {frame ? <BlockFrame look={frame.look} onLook={frame.onLook} editable={editable} height={frame.height} testId={`ag-block-${label ?? "block"}`}>{children}</BlockFrame> : body}
      </div>
    </NodeViewWrapper>
  );
}

function ToolButton({ onClick, title, children, danger }: { onClick: () => void; title: string; children: React.ReactNode; danger?: boolean }) {
  return <button type="button" onClick={onClick} title={title} className={`h-6 w-6 grid place-items-center rounded ${danger ? "text-red-300 hover:bg-red-950" : "text-stone-300 hover:bg-stone-800"}`}>{children}</button>;
}

function ConfigPopover({ children, defaultOpen, look, title = "Settings" }: {
  children?: React.ReactNode; defaultOpen?: boolean;
  /** Adds a "Look" tab: size, colours, text, style. */
  look?: { value: AgLook; onChange: (l: AgLook) => void; kind: LookKind };
  title?: string;
}) {
  const [open, setOpen] = useState(!!defaultOpen);
  const [tab, setTab] = useState<"data" | "look">(children ? "data" : "look");
  return (
    <>
      <button type="button" onClick={() => setOpen(!open)} className={`h-6 w-6 grid place-items-center rounded hover:bg-stone-800 ${open ? "text-amber-300" : "text-stone-300"}`} title="Settings & look" data-testid="ag-node-config"><Settings2 className="h-3.5 w-3.5" /></button>
      {open && (
        <AgPanel title={title} onClose={() => setOpen(false)} width={360} height={560} padded={false} testId="ag-node-panel">
          {look && children && (
            <div className="flex gap-1 sticky top-0 px-3 pt-3 pb-2 bg-stone-900 z-10 border-b border-stone-800">
              <button type="button" onClick={() => setTab("data")} className={`h-8 px-3 rounded text-xs ${tab === "data" ? "bg-amber-600 text-white" : "bg-stone-800 text-stone-300"}`}>Settings</button>
              <button type="button" onClick={() => setTab("look")} className={`h-8 px-3 rounded text-xs ${tab === "look" ? "bg-amber-600 text-white" : "bg-stone-800 text-stone-300"}`} data-testid="ag-node-look-tab">Look & size</button>
            </div>
          )}
          <div className="p-3 space-y-2">
            {tab === "data" && children}
            {tab === "look" && look && <LookEditor look={look.value} onChange={look.onChange} kind={look.kind} />}
          </div>
        </AgPanel>
      )}
    </>
  );
}

/** Which look panel a value uses, by how it's shown. */
export function lookKindFor(display: string, inline: boolean): LookKind {
  if (inline) return "inlineValue";
  return (["bar", "pips", "dial", "value", "input", "badge", "label"].includes(display) ? display : "value") as LookKind;
}

/** How tall a value block is, for the bottom drag handle (bars / pips / dials). */
function fieldHeight(display: string, look: AgLook): FrameSpec["height"] {
  if (display === "bar") return look.direction === "up" ? { value: look.height ?? 120, min: 20, max: 800 } : { value: look.height ?? 14, min: 4, max: 200 };
  if (display === "pips") return { value: look.height ?? 14, min: 6, max: 64 };
  if (display === "dial") return { value: look.height ?? 56, min: 24, max: 400 };
  return undefined;
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
  <div className="flex items-center gap-1.5"><span className="text-[11px] text-stone-400 w-16 shrink-0">{label}</span><div className="flex-1 min-w-0">{children}</div></div>
);

const DISPLAYS: Array<[string, string]> = [["value", "Value"], ["input", "Editable"], ["bar", "Resource bar"], ["pips", "Pips"], ["dial", "Dial"], ["badge", "Badge"]];

// --------------------------------------------------------------------------- field (inline + block)
export function FieldConfig({ attrs, update, noteId, block }: { attrs: any; update: (a: any) => void; noteId: string; block: boolean }) {
  return (
    <>
      <Row label="Value"><RefPicker noteId={noteId} value={attrs.ref} onChange={(ref) => update({ ref })} /></Row>
      {block && <Row label="Max"><RefPicker noteId={noteId} value={attrs.maxRef ?? ""} placeholder="(none)" onChange={(maxRef) => update({ maxRef })} /></Row>}
      <Row label="Show as">
        <select value={attrs.display} onChange={(e) => update({ display: e.target.value })} className="h-7 w-full bg-stone-900 border border-stone-700 rounded text-xs px-1">
          {DISPLAYS.filter(([d]) => block || ["value", "input", "badge"].includes(d)).map(([v, t]) => <option key={v} value={v}>{t}</option>)}
        </select>
      </Row>
      <Row label="Label">
        <div className="flex items-center gap-1">
          <input value={attrs.label ?? ""} placeholder="(field name)" onChange={(e) => update({ label: e.target.value })} className="h-7 flex-1 min-w-0 bg-stone-900 border border-stone-700 rounded px-1.5 text-xs" />
          <label className="text-xs inline-flex items-center gap-1"><input type="checkbox" className="accent-amber-500" checked={attrs.showLabel !== false} onChange={(e) => update({ showLabel: e.target.checked })} />show</label>
        </div>
      </Row>
      <div className="text-[10px] text-stone-500">Size, colours and style are under “Look & size”. Who can see / change the value is set on the value itself (Values tab).</div>
    </>
  );
}

function FieldInlineView(p: NodeViewProps) {
  const ctx = useDocCtx();
  if (!ctx) return <NodeViewWrapper as="span" />;
  const a = p.node.attrs;
  const look = nodeLook(a);
  return (
    <Shell inline selected={p.selected} editable={p.editor.isEditable} tools={<span contentEditable={false}><ConfigPopover title="Value in the text" look={{ value: a.look ?? {}, onChange: (l) => p.updateAttributes({ look: l }), kind: "inlineValue" }}><FieldConfig attrs={a} update={p.updateAttributes} noteId={ctx.noteId} block={false} /></ConfigPopover></span>}>
      <span contentEditable={false} className="align-baseline">{a.ref ? <FieldDisplay noteId={ctx.noteId} refPath={a.ref} display={a.display} label={a.label || undefined} showLabel={a.showLabel !== false} look={look} /> : <span className="text-xs text-stone-500">[value]</span>}</span>
    </Shell>
  );
}

function FieldBlockView(p: NodeViewProps) {
  const ctx = useDocCtx();
  if (!ctx) return <NodeViewWrapper />;
  const a = p.node.attrs;
  const look = nodeLook(a);
  return (
    <Shell
      selected={p.selected} editable={p.editor.isEditable} label="value"
      frame={{ look, onLook: lookUpdater(p), height: fieldHeight(a.display, look) }}
      tools={<><ConfigPopover title={a.display === "bar" ? "Resource bar" : "Value block"} look={{ value: look, onChange: (l) => p.updateAttributes({ look: l, color: "" }), kind: lookKindFor(a.display, false) }}><FieldConfig attrs={a} update={p.updateAttributes} noteId={ctx.noteId} block /></ConfigPopover><ToolButton title="Remove" danger onClick={() => onPurpose(p.deleteNode)}><Trash2 className="h-3.5 w-3.5" /></ToolButton></>}
    >
      {(live) => <div contentEditable={false} className="py-0.5">{a.ref ? <FieldDisplay blockTip noteId={ctx.noteId} refPath={a.ref} maxRef={a.maxRef || undefined} display={a.display} label={a.label || undefined} showLabel={a.showLabel !== false} look={live?.height ? { ...look, height: live.height } : look} /> : <span className="text-xs text-stone-500">Choose a value (⚙)</span>}</div>}
    </Shell>
  );
}

export const AgField = Node.create({
  name: "agField", group: "inline", inline: true, atom: true, selectable: true, draggable: true,
  addAttributes: () => ({ ref: { default: "" }, display: { default: "value" }, label: { default: "" }, showLabel: { default: true }, look: { default: {} } }),
  parseHTML: () => [{ tag: "span[data-ag-field]" }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { "data-ag-field": "" })],
  addNodeView: () => ReactNodeViewRenderer(FieldInlineView, { stopEvent: stopInside, as: "span" }),
});

export const AgFieldBlock = Node.create({
  name: "agFieldBlock", group: "block", atom: true, selectable: true, draggable: true,
  addAttributes: () => ({ ref: { default: "" }, maxRef: { default: "" }, display: { default: "value" }, label: { default: "" }, showLabel: { default: true }, color: { default: "" }, look: { default: {} } }),
  parseHTML: () => [{ tag: "div[data-ag-field-block]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-field-block": "" })],
  addNodeView: () => ReactNodeViewRenderer(FieldBlockView, { stopEvent: stopInside }),
});

// --------------------------------------------------------------------------- regions (permission-scoped text)
function useRegion(regionId: string) {
  const { state, realViewer, previewUserId } = useAg();
  const region = state.regions.get(regionId);
  const note = region ? state.notes.get(region.noteId) : undefined;
  return { region, note, gmView: realViewer.isGM && !previewUserId };
}

function RegionAcl({ regionId }: { regionId: string }) {
  const { state, request } = useAg();
  const r = state.regions.get(regionId);
  if (!r) return null;
  return <AclEditor acl={r.acl} onChange={(acl) => request({ op: "region.update", id: regionId, patch: { acl } })} />;
}

function RegionBadge({ regionId }: { regionId: string }) {
  const { state } = useAg();
  const name = useMemberName();
  const r = state.regions.get(regionId);
  if (!r || (r.acl.view === "inherit" && r.acl.edit === "inherit")) return null;
  return <span className="text-[10px] text-violet-300 inline-flex items-center gap-0.5"><EyeOff className="h-3 w-3" />{describeAudience(r.acl.view, name)}</span>;
}

function RegionBlockView(p: NodeViewProps) {
  const regionId = p.node.attrs.regionId as string;
  const { region, note, gmView } = useRegion(regionId);
  const editable = p.editor.isEditable;
  // Not allowed to see it → the block simply isn't there for this viewer.
  if (!region || !note) {
    return <NodeViewWrapper>{gmView && editable ? <div contentEditable={false} className="text-xs text-stone-500 italic my-1">[deleted section]</div> : null}</NodeViewWrapper>;
  }
  const restricted = region.acl.view !== "inherit";
  const look = nodeLook(p.node.attrs);
  return (
    <Shell selected={p.selected} editable={editable && gmView} label={region.label || "section"} frame={{ look, onLook: lookUpdater(p) }} tools={<>
      <ConfigPopover title={region.label || "Hidden section"} look={{ value: look, onChange: (l) => p.updateAttributes({ look: l }), kind: "section" }}>
        <div className="text-xs text-stone-300">Who can see and edit this section</div>
        <RegionAcl regionId={regionId} />
        <RegionLabel regionId={regionId} />
      </ConfigPopover>
      <ToolButton title="Remove section" danger onClick={() => onPurpose(p.deleteNode)}><Trash2 className="h-3.5 w-3.5" /></ToolButton>
    </>}>
      <div contentEditable={false} className={`rounded px-2 py-1 ${restricted && gmView ? "border border-dashed border-violet-700/70 bg-violet-950/20" : ""}`} data-testid={`ag-region-${regionId}`}>
        {gmView && restricted && <div className="mb-0.5"><RegionBadge regionId={regionId} /></div>}
        <AgEditor docName={regionDocName(regionId, note.docEpoch)} noteId={note.id} nested />
      </div>
    </Shell>
  );
}

function RegionLabel({ regionId }: { regionId: string }) {
  const { state, request } = useAg();
  const r = state.regions.get(regionId);
  const [v, setV] = useState(r?.label ?? "");
  return <input value={v} onChange={(e) => setV(e.target.value)} onBlur={() => request({ op: "region.update", id: regionId, patch: { label: v || null } })} placeholder="Section name (optional)" className="h-7 w-full bg-stone-900 border border-stone-700 rounded px-1.5 text-xs" />;
}

function SecretInlineView(p: NodeViewProps) {
  const [aclOpen, setAclOpen] = useState(false);
  const regionId = p.node.attrs.regionId as string;
  const { region, note, gmView } = useRegion(regionId);
  if (!region || !note) return <NodeViewWrapper as="span" />;
  return (
    <NodeViewWrapper as="span" className={`ag-secret inline-block align-baseline ${gmView ? "rounded border border-dashed border-violet-600/80 bg-violet-950/30 px-0.5" : ""} ${p.selected ? "ring-1 ring-amber-400" : ""}`} data-testid={`ag-secret-${regionId}`}>
      {gmView && p.editor.isEditable && (
        <span contentEditable={false} className="inline-flex align-middle mr-0.5">
          <button type="button" onClick={() => setAclOpen(!aclOpen)} className="text-violet-300" title="Who can see these words" data-testid="ag-secret-lock"><Lock className="h-3 w-3" /></button>
          {aclOpen && (
            <AgPanel title="Secret words" onClose={() => setAclOpen(false)} width={340} height={260} testId="ag-secret-panel">
              <div className="text-xs text-stone-300">Who can see / edit these words</div>
              <RegionAcl regionId={regionId} />
              <button type="button" onClick={() => { setAclOpen(false); onPurpose(p.deleteNode); }} className="h-8 px-2.5 rounded text-xs text-red-300 hover:bg-red-950">Remove the secret words</button>
            </AgPanel>
          )}
        </span>
      )}
      <span contentEditable={false} className="inline-block align-baseline min-w-[1ch]"><AgEditor docName={regionDocName(regionId, note.docEpoch)} noteId={note.id} nested inline /></span>
    </NodeViewWrapper>
  );
}

export const AgRegion = Node.create({
  name: "agRegion", group: "block", atom: true, selectable: true, draggable: true,
  addAttributes: () => ({ regionId: { default: "" }, look: { default: {} } }),
  parseHTML: () => [{ tag: "div[data-ag-region]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-region": "" })],
  addNodeView: () => ReactNodeViewRenderer(RegionBlockView, { stopEvent: stopInside, ignoreMutation: () => true }),
});

export const AgSecret = Node.create({
  name: "agSecret", group: "inline", inline: true, atom: true, selectable: true,
  addAttributes: () => ({ regionId: { default: "" } }),
  parseHTML: () => [{ tag: "span[data-ag-secret]" }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { "data-ag-secret": "" })],
  addNodeView: () => ReactNodeViewRenderer(SecretInlineView, { stopEvent: () => true, ignoreMutation: () => true, as: "span" }),
});

// --------------------------------------------------------------------------- columns
function ColumnsView(p: NodeViewProps) {
  const n = p.node.childCount;
  const editable = p.editor.isEditable;
  const look = nodeLook(p.node.attrs);
  const ratio = (look.ratio ?? "").split(":").map(Number).filter((x) => x > 0);
  const template = ratio.length ? Array.from({ length: n }, (_, i) => `minmax(0, ${ratio[i] ?? 1}fr)`).join(" ") : undefined;
  const addColumn = () => {
    const pos = p.getPos();
    if (typeof pos !== "number" || n >= 4) return;
    p.editor.chain().insertContentAt(pos + p.node.nodeSize - 1, { type: "agColumn", content: [{ type: "paragraph" }] }).run();
  };
  const removeColumn = () => {
    const pos = p.getPos();
    if (typeof pos !== "number" || n <= 2) return;
    const last = p.node.lastChild!;
    const end = pos + p.node.nodeSize - 1;
    const go = () => onPurpose(() => { p.editor.chain().deleteRange({ from: end - last.nodeSize, to: end }).run(); });
    if (!last.textContent.trim()) go();
    else agConfirm("What's written in it goes too (Ctrl+Z brings it back).", { title: "Remove the last column?", confirm: "Remove" }).then((ok) => { if (ok) go(); });
  };
  return (
    <NodeViewWrapper className="ag-columns-wrap ag-node-wrap group relative my-1.5">
      {editable && (
        <div contentEditable={false} className="ag-node-tools absolute -left-1 -top-2.5 z-10 flex items-center gap-0.5 rounded bg-stone-900/95 border border-stone-700 px-0.5 opacity-0 transition-opacity">
          <span data-drag-handle draggable className="h-6 w-5 grid place-items-center cursor-grab text-stone-400"><GripVertical className="h-3.5 w-3.5" /></span>
          <span className="text-[10px] text-stone-400 px-0.5">{n} columns</span>
          <ToolButton title="One column fewer" onClick={removeColumn}><Minus className="h-3.5 w-3.5" /></ToolButton>
          <ToolButton title="One more column" onClick={addColumn}><Plus className="h-3.5 w-3.5" /></ToolButton>
          <ConfigPopover title="Columns" look={{ value: look, onChange: (l) => p.updateAttributes({ look: l }), kind: "columns" }} />
          <ToolButton title="Remove columns" danger onClick={() => onPurpose(p.deleteNode)}><Trash2 className="h-3.5 w-3.5" /></ToolButton>
        </div>
      )}
      {/* Boxed: the frame goes round each column instead of the whole row. */}
      <div style={{
        width: look.width ? `${look.width}%` : undefined, marginLeft: look.align && look.align !== "left" ? "auto" : undefined, marginRight: look.align === "center" ? "auto" : undefined,
        ...(look.boxed ? {} : { background: look.bg, border: look.outline ? `1px solid ${look.outline}` : undefined, borderRadius: look.bg || look.outline ? (look.radius ?? 6) : undefined, padding: look.padding }),
      }}>
        <NodeViewContent className={`ag-columns ${look.boxed ? "ag-columns-boxed" : ""}`} style={{
          ["--ag-cols" as any]: n, ["--ag-cols-tpl" as any]: template, ["--ag-gap" as any]: look.gap !== undefined ? `${look.gap}px` : undefined,
          ...(look.boxed ? { ["--ag-box-bg" as any]: look.bg ?? "rgba(28,25,23,0.8)", ["--ag-box-border" as any]: look.outline ?? "#44403c", ["--ag-box-radius" as any]: `${look.radius ?? 8}px`, ["--ag-box-pad" as any]: `${look.padding ?? 10}px` } : {}),
        }} />
      </div>
    </NodeViewWrapper>
  );
}

export const AgColumns = Node.create({
  name: "agColumns", group: "block", content: "agColumn{2,4}", draggable: true, isolating: true,
  addAttributes: () => ({ look: { default: {} } }),
  parseHTML: () => [{ tag: "div[data-ag-columns]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-columns": "" }), 0],
  addNodeView: () => ReactNodeViewRenderer(ColumnsView),
});
export const AgColumn = Node.create({
  name: "agColumn", content: "block+", isolating: true,
  parseHTML: () => [{ tag: "div[data-ag-column]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-column": "", class: "ag-column" }), 0],
});

// --------------------------------------------------------------------------- canvas
function canvasItems(doc: Y.Doc, canvasId: string): Y.Map<AgLayoutItem> | undefined {
  return doc.getMap<Y.Map<AgLayoutItem>>("canvases").get(canvasId);
}

function useCanvas(doc: Y.Doc, canvasId: string) {
  const [items, setItems] = useState<AgLayoutItem[]>(() => Array.from(canvasItems(doc, canvasId)?.values() ?? []));
  useEffect(() => {
    const root = doc.getMap<Y.Map<AgLayoutItem>>("canvases");
    const read = () => setItems(Array.from(canvasItems(doc, canvasId)?.values() ?? []));
    read();
    root.observeDeep(read);
    return () => root.unobserveDeep(read);
  }, [doc, canvasId]);
  return items;
}

function writeCanvas(doc: Y.Doc, canvasId: string, next: AgLayoutItem[]) {
  doc.transact(() => {
    const root = doc.getMap<Y.Map<AgLayoutItem>>("canvases");
    let m = root.get(canvasId);
    if (!m) { m = new Y.Map<AgLayoutItem>(); root.set(canvasId, m); }
    const keep = new Set(next.map((i) => i.id));
    for (const k of Array.from(m.keys())) if (!keep.has(k)) m.delete(k);
    for (const it of next) {
      const prev = m.get(it.id);
      if (!prev || JSON.stringify(prev) !== JSON.stringify(it)) m.set(it.id, it);
    }
  }, CANVAS_ORIGIN);
}

function CanvasView(p: NodeViewProps) {
  const ctx = useDocCtx();
  const ag = useAgMaybe();
  const [designing, setDesigning] = useState(false);
  const a = p.node.attrs;
  const fallbackDoc = useMemo(() => new Y.Doc(), []);
  const items = useCanvas(ctx?.doc ?? fallbackDoc, a.canvasId);
  if (!ctx || !ag) return <NodeViewWrapper />;
  const layout: AgLayout = { width: a.width, height: a.height, background: a.background || undefined, radius: 8, items };
  const editable = p.editor.isEditable;
  const createRegion = async () => {
    const res = await ag.request<{ regionId: string }>({ op: "region.create", noteId: ctx.noteId, inline: false, acl: { view: "inherit", edit: "inherit" } });
    return res.regionId;
  };
  const renderRegion = (regionId: string) => {
    const r = ag.state.regions.get(regionId);
    const note = r ? ag.state.notes.get(r.noteId) : undefined;
    return r && note ? <AgEditor docName={regionDocName(regionId, note.docEpoch)} noteId={note.id} nested /> : null;
  };
  const look = nodeLook(a);
  return (
    <Shell selected={p.selected} editable={editable} label="canvas" frame={designing ? undefined : { look, onLook: lookUpdater(p) }} tools={<>
      <ToolButton title={designing ? "Done arranging" : "Arrange"} onClick={() => setDesigning(!designing)}>{designing ? <Check className="h-3.5 w-3.5 text-emerald-400" /> : <LayoutGrid className="h-3.5 w-3.5" />}</ToolButton>
      <ConfigPopover title="Canvas" look={{ value: look, onChange: (l) => p.updateAttributes({ look: l }), kind: "canvas" }} />
      <ToolButton title="Remove canvas" danger onClick={() => onPurpose(p.deleteNode)}><Trash2 className="h-3.5 w-3.5" /></ToolButton>
    </>}>
      {/* Tapping a box (an attribute, say) is a press, not picking out words:
          pressing one picked out every name in the canvas. */}
      <div contentEditable={false} className={`w-full ${designing && editable ? "pt-6" : "select-none"}`} style={designing && editable ? undefined : { WebkitTouchCallout: "none" } as React.CSSProperties} data-testid="ag-canvas">
        {designing && editable ? (
          <LayoutEditor
            layout={layout}
            liveDrag
            onUndo={ctx.undo}
            onRedo={ctx.redo}
            allowRichText
            createRegion={createRegion}
            opts={{ noteId: ctx.noteId, renderRegion }}
            onChange={(next) => {
              writeCanvas(ctx.doc, a.canvasId, next.items);
              if (next.width !== a.width || next.height !== a.height || (next.background ?? "") !== (a.background ?? "")) p.updateAttributes({ width: next.width, height: next.height, background: next.background ?? "" });
            }}
          />
        ) : (
          <div onDoubleClick={() => editable && setDesigning(true)}>
            <LayoutView layout={layout} opts={{ noteId: ctx.noteId, renderRegion }} maxScale={look.width ? 8 : 1.5} />
          </div>
        )}
      </div>
    </Shell>
  );
}

export const AgCanvas = Node.create({
  name: "agCanvas", group: "block", atom: true, selectable: true, draggable: true,
  addAttributes: () => ({ canvasId: { default: "" }, width: { default: 600 }, height: { default: 260 }, background: { default: "" }, look: { default: {} } }),
  parseHTML: () => [{ tag: "div[data-ag-canvas]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-canvas": "" })],
  addNodeView: () => ReactNodeViewRenderer(CanvasView, { stopEvent: stopInside, ignoreMutation: () => true }),
});

// --------------------------------------------------------------------------- buttons, charts, links, components
function ButtonView(p: NodeViewProps) {
  const ctx = useDocCtx();
  if (!ctx) return <NodeViewWrapper as="span" />;
  const a = p.node.attrs;
  const look = nodeLook(a);
  return (
    <Shell inline selected={p.selected} editable={p.editor.isEditable} tools={<span contentEditable={false}><ConfigPopover title="Button" look={{ value: look, onChange: (l) => p.updateAttributes({ look: l }), kind: "button" }}>
      <Row label="Does"><ActionPicker noteId={ctx.noteId} value={a.actionId} onChange={(actionId) => p.updateAttributes({ actionId })} /></Row>
      <Row label="Text"><input value={a.label ?? ""} placeholder="(action name)" onChange={(e) => p.updateAttributes({ label: e.target.value })} className="h-7 w-full bg-stone-900 border border-stone-700 rounded px-1.5 text-xs" /></Row>
    </ConfigPopover></span>}>
      <span contentEditable={false} className="inline-block align-middle my-0.5">{a.actionId ? <ActionButton actionId={a.actionId} label={a.label || undefined} look={look} /> : <span className="text-xs text-stone-500 px-1">[button: pick an action ⚙]</span>}</span>
    </Shell>
  );
}

export const AgButton = Node.create({
  name: "agButton", group: "inline", inline: true, atom: true, selectable: true, draggable: true,
  addAttributes: () => ({ actionId: { default: "" }, label: { default: "" }, look: { default: {} } }),
  parseHTML: () => [{ tag: "span[data-ag-button]" }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { "data-ag-button": "" })],
  addNodeView: () => ReactNodeViewRenderer(ButtonView, { stopEvent: stopInside, as: "span" }),
});

function ChartView(p: NodeViewProps) {
  const ctx = useDocCtx();
  if (!ctx) return <NodeViewWrapper />;
  const a = p.node.attrs;
  const refs: string[] = Array.isArray(a.refs) ? a.refs : [];
  const look = nodeLook(a);
  const height = look.height ?? a.height ?? 220;
  return (
    <Shell selected={p.selected} editable={p.editor.isEditable} label="chart" frame={{ look, onLook: lookUpdater(p), height: { value: height, min: 80, max: 900 } }} tools={<>
      <ConfigPopover title="Chart" look={{ value: look, onChange: (l) => p.updateAttributes({ look: l }), kind: "chart" }}>
        <Row label="Type"><select value={a.chart} onChange={(e) => p.updateAttributes({ chart: e.target.value })} className="h-7 w-full bg-stone-900 border border-stone-700 rounded text-xs px-1"><option value="radar">Radar</option><option value="bar">Bars</option><option value="line">Line</option><option value="pie">Pie</option></select></Row>
        <RefList noteId={ctx.noteId} refs={refs} onChange={(r) => p.updateAttributes({ refs: r })} />
        <Row label="Scale max"><RefPicker noteId={ctx.noteId} value={a.maxRef} placeholder="(auto)" onChange={(maxRef) => p.updateAttributes({ maxRef })} /></Row>
      </ConfigPopover>
      <ToolButton title="Remove" danger onClick={() => onPurpose(p.deleteNode)}><Trash2 className="h-3.5 w-3.5" /></ToolButton>
    </>}>
      {(live) => <div contentEditable={false}><ChartWidget noteId={ctx.noteId} chart={a.chart} refs={refs} maxRef={a.maxRef || undefined} height={live?.height ?? height} look={look} /></div>}
    </Shell>
  );
}

export const AgChart = Node.create({
  name: "agChart", group: "block", atom: true, selectable: true, draggable: true,
  addAttributes: () => ({ chart: { default: "radar" }, refs: { default: [] }, maxRef: { default: "" }, height: { default: 220 }, look: { default: {} } }),
  parseHTML: () => [{ tag: "div[data-ag-chart]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-chart": "" })],
  addNodeView: () => ReactNodeViewRenderer(ChartView, { stopEvent: stopInside }),
});

function LinksView(p: NodeViewProps) {
  const ctx = useDocCtx();
  const ag = useAgMaybe();
  if (!ctx || !ag) return <NodeViewWrapper />;
  const a = p.node.attrs;
  const cols = Array.isArray(a.columns) ? a.columns : [];
  const config = a.config && typeof a.config === "object" ? a.config : {};
  const look = nodeLook(a);
  return (
    <Shell selected={p.selected} editable={p.editor.isEditable} label="connections" frame={{ look, onLook: lookUpdater(p), height: { value: look.height ?? 0, min: 60, max: 1200 } }} tools={<>
      <ConfigPopover title={config.layout === "cards" ? "Inventory / item cards" : config.layout === "icons" ? "Connections as icons" : "Connections table"} look={{ value: look, onChange: (l) => p.updateAttributes({ look: l }), kind: "links" }}>
        <LinksConfigEditor noteId={ctx.noteId} value={{ label: a.label, columns: cols, config }} onChange={(v) => p.updateAttributes({ label: v.label, columns: v.columns, config: v.config ?? {} })} />
      </ConfigPopover>
      <ToolButton title="Remove" danger onClick={() => onPurpose(p.deleteNode)}><Trash2 className="h-3.5 w-3.5" /></ToolButton>
    </>}>
      {(live) => <div contentEditable={false}><LinksTable noteId={ctx.noteId} label={a.label} columns={cols} config={config} look={live?.height ? { ...look, height: live.height } : look} /></div>}
    </Shell>
  );
}

export const AgLinks = Node.create({
  name: "agLinks", group: "block", atom: true, selectable: true, draggable: true,
  addAttributes: () => ({ label: { default: "" }, columns: { default: [] }, config: { default: {} }, look: { default: {} } }),
  parseHTML: () => [{ tag: "div[data-ag-links]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-links": "" })],
  addNodeView: () => ReactNodeViewRenderer(LinksView, { stopEvent: stopInside }),
});

/** Settings of a Rolls block: who rolls and pays, and what new rolls can cost. */
export function RollsConfig({ noteId, attrs, update }: { noteId: string; attrs: any; update: (a: any) => void }) {
  const ag = useAgMaybe();
  const labels = ag ? connectionLabels(ag.state, noteId) : [];
  const costs: string[] = Array.isArray(attrs.costs) ? attrs.costs : [];
  const [cost, setCost] = useState("");
  return (
    <div className="space-y-2">
      <Row label="Who rolls">
        <input list="ag-rolls-via" value={attrs.via ?? ""} placeholder="(this sheet)" onChange={(e) => update({ via: e.target.value.toLowerCase().replace(/[^a-z0-9_.*+]/g, "") })} className="h-7 w-full bg-stone-900 border border-stone-700 rounded px-1.5 text-xs font-mono" data-testid="ag-rolls-via" />
        <datalist id="ag-rolls-via">{labels.map((l) => <option key={l} value={l} />)}{["holder", "owner", "ability.holder*"].filter((l) => !labels.includes(l)).map((l) => <option key={l} value={l} />)}</datalist>
      </Row>
      <div className="text-[10px] text-stone-500">The connection to the sheet that rolls and pays, e.g. <span className="font-mono">holder</span> on an ability, <span className="font-mono">owner</span> on an item, or a path through sheets: <span className="font-mono">ability.holder*</span> on an aspect (its ability's holder: <span className="font-mono">*</span> follows holder up as far as it goes, so an ability inside an ability still reaches the character). Empty: this sheet rolls.</div>
      <Row label="Costs">
        <div className="flex flex-wrap items-center gap-1">
          {costs.map((c) => <span key={c} className="inline-flex items-center gap-1 h-6 px-1.5 rounded bg-stone-800 text-[11px] font-mono">{c}<button type="button" onClick={() => update({ costs: costs.filter((x) => x !== c) })} className="text-stone-500 hover:text-red-400">×</button></span>)}
          <input value={cost} onChange={(e) => setCost(e.target.value.toLowerCase().replace(/[^a-z0-9_]/g, ""))} onKeyDown={(e) => { if (e.key === "Enter" && cost) { update({ costs: [...costs.filter((x) => x !== cost), cost] }); setCost(""); } }} placeholder="energy ⏎" className="h-6 w-20 bg-stone-900 border border-stone-700 rounded px-1 text-[11px] font-mono" />
        </div>
      </Row>
      <div className="text-[10px] text-stone-500">Values on that sheet every new roll starts with a cost box for (e.g. energy, focus).</div>
      <Row label="Colour"><input type="color" value={attrs.color || "#9f1239"} onChange={(e) => update({ color: e.target.value })} className="h-7 w-12 bg-transparent" /></Row>
    </div>
  );
}

function RollsView(p: NodeViewProps) {
  const ctx = useDocCtx();
  const ag = useAgMaybe();
  if (!ctx || !ag) return <NodeViewWrapper />;
  const a = p.node.attrs;
  const look = nodeLook(a);
  return (
    <Shell selected={p.selected} editable={p.editor.isEditable} label="rolls" frame={{ look, onLook: lookUpdater(p) }} tools={<>
      <ConfigPopover title="Rolls" look={{ value: look, onChange: (l) => p.updateAttributes({ look: l }), kind: "links" }}>
        <RollsConfig noteId={ctx.noteId} attrs={a} update={(x) => p.updateAttributes(x)} />
      </ConfigPopover>
      <ToolButton title="Remove" danger onClick={() => onPurpose(p.deleteNode)}><Trash2 className="h-3.5 w-3.5" /></ToolButton>
    </>}>
      <div contentEditable={false}><RollsBlock noteId={ctx.noteId} attrs={{ via: a.via ?? "", costs: Array.isArray(a.costs) ? a.costs : [], color: a.color || undefined }} /></div>
    </Shell>
  );
}

export const AgRolls = Node.create({
  name: "agRolls", group: "block", atom: true, selectable: true, draggable: true,
  addAttributes: () => ({ via: { default: "" }, costs: { default: [] }, color: { default: "" }, look: { default: {} } }),
  parseHTML: () => [{ tag: "div[data-ag-rolls]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-rolls": "" })],
  addNodeView: () => ReactNodeViewRenderer(RollsView, { stopEvent: stopInside }),
});

function EffectsView(p: NodeViewProps) {
  const ctx = useDocCtx();
  const ag = useAgMaybe();
  if (!ctx || !ag) return <NodeViewWrapper />;
  const a = p.node.attrs;
  const look = nodeLook(a);
  const labels = connectionLabels(ag.state, ctx.noteId);
  return (
    <Shell selected={p.selected} editable={p.editor.isEditable} label="effects" frame={{ look, onLook: lookUpdater(p) }} tools={<>
      <ConfigPopover title="Effects" look={{ value: look, onChange: (l) => p.updateAttributes({ look: l }), kind: "links" }}>
        <Row label="Changes">
          <input list="ag-effects-via" value={a.via ?? ""} placeholder="(this sheet)" onChange={(e) => p.updateAttributes({ via: e.target.value.toLowerCase().replace(/[^a-z0-9_.*+]/g, "") })} className="h-7 w-full bg-stone-900 border border-stone-700 rounded px-1.5 text-xs font-mono" data-testid="ag-effects-via" />
          <datalist id="ag-effects-via">{labels.map((l) => <option key={l} value={l} />)}{["bearer", "holder", "owner", "ability.holder*"].filter((l) => !labels.includes(l)).map((l) => <option key={l} value={l} />)}</datalist>
        </Row>
        <div className="text-[10px] text-stone-500">The connection to the sheet whose values change, <span className="font-mono">bearer</span> on a wound, <span className="font-mono">owner</span> on an item, <span className="font-mono">holder</span> on a trait, or a path: <span className="font-mono">ability.holder*</span> on an aspect. Empty: this sheet.</div>
        <Row label="Only while"><input value={a.condition ?? ""} placeholder="(always)" onChange={(e) => p.updateAttributes({ condition: e.target.value })} className="h-7 w-full bg-stone-900 border border-stone-700 rounded px-1.5 text-xs font-mono" /></Row>
        <div className="text-[10px] text-stone-500">New effects start with this condition, e.g. <span className="font-mono">equipped</span> for gear.</div>
      </ConfigPopover>
      <ToolButton title="Remove" danger onClick={() => onPurpose(p.deleteNode)}><Trash2 className="h-3.5 w-3.5" /></ToolButton>
    </>}>
      <div contentEditable={false}><EffectsBlock noteId={ctx.noteId} attrs={{ via: a.via ?? "", condition: a.condition ?? "" }} /></div>
    </Shell>
  );
}

export const AgEffects = Node.create({
  name: "agEffects", group: "block", atom: true, selectable: true, draggable: true,
  addAttributes: () => ({ via: { default: "" }, condition: { default: "" }, look: { default: {} } }),
  parseHTML: () => [{ tag: "div[data-ag-effects]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-effects": "" })],
  addNodeView: () => ReactNodeViewRenderer(EffectsView, { stopEvent: stopInside }),
});

function NoteLinkView(p: NodeViewProps) {
  return (
    <NodeViewWrapper as="span" className={p.selected ? "ring-1 ring-amber-400 rounded-full" : ""}>
      <span contentEditable={false}><NoteChip noteId={p.node.attrs.noteId} /></span>
    </NodeViewWrapper>
  );
}

export const AgNoteLink = Node.create({
  name: "agNoteLink", group: "inline", inline: true, atom: true, selectable: true, draggable: true,
  addAttributes: () => ({ noteId: { default: "" } }),
  parseHTML: () => [{ tag: "span[data-ag-note]" }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { "data-ag-note": "" })],
  addNodeView: () => ReactNodeViewRenderer(NoteLinkView, { stopEvent: stopInside, as: "span" }),
});

function ComponentNodeView(p: NodeViewProps) {
  const ctx = useDocCtx();
  const ag = useAgMaybe();
  if (!ctx || !ag) return <NodeViewWrapper />;
  const a = p.node.attrs;
  const comp = ag.state.components.get(a.componentId);
  const bindings: Record<string, string> = a.bindings && typeof a.bindings === "object" ? a.bindings : {};
  const look = nodeLook(a);
  return (
    <Shell selected={p.selected} editable={p.editor.isEditable} label={comp?.name ?? "component"} frame={{ look, onLook: lookUpdater(p) }} tools={<>
      <ConfigPopover title={comp ? `Component: ${comp.name}` : "Component"} look={{ value: look, onChange: (l) => p.updateAttributes({ look: l }), kind: "component" }}>
        <Row label="Component">
          <ComponentPicker value={a.componentId} onChange={(componentId) => p.updateAttributes({ componentId, bindings: {} })} />
        </Row>
        {(comp?.params ?? []).map((param) => (
          <Row key={param} label={`$${param}`}><RefPicker noteId={ctx.noteId} value={bindings[param]} placeholder={`(this sheet's ${param})`} onChange={(ref) => p.updateAttributes({ bindings: { ...bindings, [param]: ref } })} /></Row>
        ))}
        {!ag.state.components.size && <div className="text-xs text-stone-500">Make components first: the Components button at the top of Sheets.</div>}
      </ConfigPopover>
      <ToolButton title="Remove" danger onClick={() => onPurpose(p.deleteNode)}><Trash2 className="h-3.5 w-3.5" /></ToolButton>
    </>}>
      <div contentEditable={false}>{comp ? <ComponentView componentId={comp.id} noteId={ctx.noteId} bindings={bindings} maxScale={look.width ? 8 : 1.5} /> : <span className="text-xs text-stone-500">Choose a component (⚙)</span>}</div>
    </Shell>
  );
}

export const AgComponent = Node.create({
  name: "agComponent", group: "block", atom: true, selectable: true, draggable: true,
  addAttributes: () => ({ componentId: { default: "" }, bindings: { default: {} }, look: { default: {} } }),
  parseHTML: () => [{ tag: "div[data-ag-component]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-component": "" })],
  addNodeView: () => ReactNodeViewRenderer(ComponentNodeView, { stopEvent: stopInside }),
});

// --------------------------------------------------------------------------- icons (inline)
function IconView(p: NodeViewProps) {
  const a = p.node.attrs;
  const [open, setOpen] = useState(false);
  const editable = p.editor.isEditable;
  return (
    <NodeViewWrapper as="span" className={`inline-flex align-middle ${p.selected ? "ring-1 ring-amber-400 rounded" : ""}`}>
      <span contentEditable={false} className={`inline-flex ${editable ? "cursor-pointer" : ""}`} onClick={() => editable && setOpen(true)} title={editable ? "Click to change the icon" : undefined}>
        <AgIcon name={a.name} size={a.size || 16} color={a.color || "#d4a24c"} />
      </span>
      {open && (
        <AgPanel title="Icon" onClose={() => setOpen(false)} width={340} height={480}>
          <div className="flex items-center gap-2 text-xs">
            <span className="text-stone-400">Colour</span><input type="color" value={a.color || "#d4a24c"} onChange={(e) => p.updateAttributes({ color: e.target.value })} className="h-7 w-9 bg-transparent" />
            <span className="text-stone-400">Size</span><Pull label="Icon size" min={10} max={64} step={1} value={a.size || 16} onChange={(n) => p.updateAttributes({ size: n })} className="flex-1" />
            <button type="button" onClick={() => { setOpen(false); onPurpose(p.deleteNode); }} className="h-7 px-2 rounded text-red-300 hover:bg-red-950">Remove</button>
          </div>
          <IconGrid value={a.name} onPick={(name) => p.updateAttributes({ name })} />
        </AgPanel>
      )}
    </NodeViewWrapper>
  );
}

export const AgIconNode = Node.create({
  name: "agIcon", group: "inline", inline: true, atom: true, selectable: true, draggable: true,
  addAttributes: () => ({ name: { default: "Star" }, color: { default: "" }, size: { default: 16 } }),
  parseHTML: () => [{ tag: "span[data-ag-icon]" }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { "data-ag-icon": "" })],
  addNodeView: () => ReactNodeViewRenderer(IconView, { stopEvent: () => true, as: "span" }),
});

// --------------------------------------------------------------------------- crafting
// A character's crafting (Blacksmithing, Alchemy, Rune Making, opening each
// craft's live tool), a recipe's setup, and an experiment's GM controls.
function CraftStationView(p: NodeViewProps) {
  const ctx = useDocCtx();
  if (!ctx) return <NodeViewWrapper />;
  const kinds = Array.isArray(p.node.attrs.kinds) && p.node.attrs.kinds.length ? p.node.attrs.kinds : undefined;
  return (
    <Shell selected={p.selected} editable={p.editor.isEditable} label="crafting" tools={<ToolButton title="Remove" danger onClick={() => onPurpose(p.deleteNode)}><Trash2 className="h-3.5 w-3.5" /></ToolButton>}>
      <div contentEditable={false}><CraftStation noteId={ctx.noteId} kinds={kinds} /></div>
    </Shell>
  );
}
export const AgCraftStation = Node.create({
  name: "agCraftStation", group: "block", atom: true, selectable: true, draggable: true,
  addAttributes: () => ({ kinds: { default: [] } }),
  parseHTML: () => [{ tag: "div[data-ag-craft-station]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-craft-station": "" })],
  addNodeView: () => ReactNodeViewRenderer(CraftStationView, { stopEvent: stopInside }),
});
// A station item's craft, open right on its sheet (a forge's sheet is the forge).
function CraftBenchView(p: NodeViewProps) {
  const ctx = useDocCtx();
  if (!ctx) return <NodeViewWrapper />;
  return (
    <Shell selected={p.selected} editable={p.editor.isEditable} label="crafting bench" tools={<ToolButton title="Remove" danger onClick={() => onPurpose(p.deleteNode)}><Trash2 className="h-3.5 w-3.5" /></ToolButton>}>
      <div contentEditable={false}><CraftBench noteId={ctx.noteId} /></div>
    </Shell>
  );
}
export const AgCraftBench = Node.create({
  name: "agCraftBench", group: "block", atom: true, selectable: true, draggable: true,
  parseHTML: () => [{ tag: "div[data-ag-craft-bench]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-craft-bench": "" })],
  addNodeView: () => ReactNodeViewRenderer(CraftBenchView, { stopEvent: stopInside }),
});
function CraftDefView(p: NodeViewProps) {
  const ctx = useDocCtx();
  if (!ctx) return <NodeViewWrapper />;
  return (
    <Shell selected={p.selected} editable={p.editor.isEditable} label="recipe setup" tools={<ToolButton title="Remove" danger onClick={() => onPurpose(p.deleteNode)}><Trash2 className="h-3.5 w-3.5" /></ToolButton>}>
      <div contentEditable={false}><CraftDefBlock noteId={ctx.noteId} /></div>
    </Shell>
  );
}
export const AgCraftDef = Node.create({
  name: "agCraftDef", group: "block", atom: true, selectable: true, draggable: true,
  parseHTML: () => [{ tag: "div[data-ag-craft-def]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-craft-def": "" })],
  addNodeView: () => ReactNodeViewRenderer(CraftDefView, { stopEvent: stopInside }),
});
// One creature, several sheets: the shapes it can take, and the button that
// takes it there (see Shapeshift.tsx).
function ShiftView(p: NodeViewProps) {
  const ctx = useDocCtx();
  if (!ctx) return <NodeViewWrapper />;
  return (
    <Shell selected={p.selected} editable={p.editor.isEditable} label="shapeshifting" tools={<ToolButton title="Remove" danger onClick={() => onPurpose(p.deleteNode)}><Trash2 className="h-3.5 w-3.5" /></ToolButton>}>
      <div contentEditable={false}><ShiftBlock noteId={ctx.noteId} /></div>
    </Shell>
  );
}
// Every skill the sheet has: name, what it's for, its bonus and a Roll button,
// with an Add button for new ones (see skills.tsx).
function SkillsView(p: NodeViewProps) {
  const ctx = useDocCtx();
  if (!ctx) return <NodeViewWrapper />;
  return (
    <Shell selected={p.selected} editable={p.editor.isEditable} label="skills" tools={<ToolButton title="Remove" danger onClick={() => onPurpose(p.deleteNode)}><Trash2 className="h-3.5 w-3.5" /></ToolButton>}>
      <div contentEditable={false}><SkillsBlock noteId={ctx.noteId} /></div>
    </Shell>
  );
}
export const AgSkills = Node.create({
  name: "agSkills", group: "block", atom: true, selectable: true, draggable: true,
  parseHTML: () => [{ tag: "div[data-ag-skills]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-skills": "" })],
  addNodeView: () => ReactNodeViewRenderer(SkillsView, { stopEvent: stopInside }),
});

// The Table's two live blocks. They are on an ordinary sheet, so the GM moves
// them about and writes round them like anything else; only what has to be
// live is a component.
function FateView() {
  const ctx = useDocCtx();
  if (!ctx) return <NodeViewWrapper />;
  return <NodeViewWrapper className="my-2"><div contentEditable={false}><FateBlock /></div></NodeViewWrapper>;
}
export const AgFate = Node.create({
  name: "agFate", group: "block", atom: true, selectable: true, draggable: true,
  parseHTML: () => [{ tag: "div[data-ag-fate]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-fate": "" })],
  addNodeView: () => ReactNodeViewRenderer(FateView, { stopEvent: stopInside }),
});

function TokensView() {
  const ctx = useDocCtx();
  if (!ctx) return <NodeViewWrapper />;
  return <NodeViewWrapper className="my-2"><div contentEditable={false}><TokensBlock /></div></NodeViewWrapper>;
}
export const AgTokens = Node.create({
  name: "agTokens", group: "block", atom: true, selectable: true, draggable: true,
  parseHTML: () => [{ tag: "div[data-ag-tokens]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-tokens": "" })],
  addNodeView: () => ReactNodeViewRenderer(TokensView, { stopEvent: stopInside }),
});

export const AgShift = Node.create({
  name: "agShift", group: "block", atom: true, selectable: true, draggable: true,
  parseHTML: () => [{ tag: "div[data-ag-shift]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-shift": "" })],
  addNodeView: () => ReactNodeViewRenderer(ShiftView, { stopEvent: stopInside }),
});

function CraftExperimentView(p: NodeViewProps) {
  const ctx = useDocCtx();
  if (!ctx) return <NodeViewWrapper />;
  return <NodeViewWrapper className="my-2"><div contentEditable={false}><ExperimentControls experimentId={ctx.noteId} compact /></div></NodeViewWrapper>;
}
export const AgCraftExperiment = Node.create({
  name: "agCraftExperiment", group: "block", atom: true, selectable: true,
  parseHTML: () => [{ tag: "div[data-ag-craft-experiment]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-craft-experiment": "" })],
  addNodeView: () => ReactNodeViewRenderer(CraftExperimentView, { stopEvent: stopInside }),
});

// --------------------------------------------------------------------------- tooltip (inline)
// A "?" placed in the text, after a title, say, that explains it on hover
// (or a tap on phones), so help text doesn't have to sit on the page.
function TipView(p: NodeViewProps) {
  const a = p.node.attrs;
  const [open, setOpen] = useState(false);
  const editable = p.editor.isEditable;
  const text = String(a.text ?? "");
  return (
    <NodeViewWrapper as="span" className={`inline-flex align-middle ${p.selected ? "ring-1 ring-amber-400 rounded-full" : ""}`} data-testid="ag-tip-node">
      <span contentEditable={false} className="inline-flex"
        onClickCapture={editable ? (e) => { e.stopPropagation(); e.preventDefault(); setOpen(true); } : undefined}
        title={editable ? "Click to change this tooltip" : undefined}>
        {text.trim() ? <TipIcon text={text} size={a.size || 14} className={editable ? "ring-1 ring-dashed ring-amber-700/60 rounded-full" : ""} />
          : editable ? <span className="inline-grid place-items-center h-4 w-4 rounded-full border border-dashed border-amber-600 text-[10px] text-amber-400 cursor-pointer">?</span> : null}
      </span>
      {open && (
        <AgPanel title="Tooltip" onClose={() => setOpen(false)} width={360} height={380} testId="ag-tip-editor">
          <TooltipEditor value={text} onChange={(t) => p.updateAttributes({ text: t })} hint="What this explains: shown behind the ? on hover (or a tap on phones)" />
          <div className="flex items-center gap-2 text-xs">
            <span className="text-stone-400">Size</span><Pull label="Tooltip size" min={10} max={28} step={1} value={a.size || 14} onChange={(n) => p.updateAttributes({ size: n })} className="flex-1" />
            <button type="button" onClick={() => { setOpen(false); onPurpose(p.deleteNode); }} className="h-7 px-2 rounded text-red-300 hover:bg-red-950">Remove</button>
          </div>
          {text.trim() && <div className="rounded border border-stone-800 bg-stone-950/60 p-2"><div className="text-[10px] uppercase tracking-wide text-stone-500 mb-1">Preview</div><TipContent text={text} /></div>}
        </AgPanel>
      )}
    </NodeViewWrapper>
  );
}

export const AgTipNode = Node.create({
  name: "agTip", group: "inline", inline: true, atom: true, selectable: true, draggable: true,
  addAttributes: () => ({ text: { default: "" }, size: { default: 14 } }),
  parseHTML: () => [{ tag: "span[data-ag-tip]" }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { "data-ag-tip": "" })],
  addNodeView: () => ReactNodeViewRenderer(TipView, { stopEvent: () => true, as: "span" }),
});

// --------------------------------------------------------------------------- tabs
// Which tab is open, which page of a book you are on, whether a section is
// folded away: each viewer's own, remembered on this device, while the
// content itself is shared. Three blocks want exactly this, so it is one
// store rather than three copies of it.
const viewState = new Map<string, number>();
const viewListeners = new Set<() => void>();
const viewKey = (kind: string, noteId: string, id: string) => `ag-${kind}:${noteId}:${id}`;
function getView(kind: string, noteId: string, id: string, fallback = 0): number {
  const k = viewKey(kind, noteId, id);
  if (!viewState.has(k)) {
    let v = fallback;
    try { const raw = localStorage.getItem(k); if (raw !== null) v = Number(raw) || 0; } catch { /* storage blocked */ }
    viewState.set(k, v);
  }
  return viewState.get(k)!;
}
function setView(kind: string, noteId: string, id: string, v: number) {
  const k = viewKey(kind, noteId, id);
  viewState.set(k, v);
  try { localStorage.setItem(k, String(v)); } catch { /* storage blocked */ }
  viewListeners.forEach((l) => l());
}
function useView(kind: string, noteId: string, id: string, fallback = 0): number {
  const [, force] = useState(0);
  useEffect(() => { const l = () => force((n) => n + 1); viewListeners.add(l); return () => { viewListeners.delete(l); }; }, []);
  return getView(kind, noteId, id, fallback);
}

const getActiveTab = (noteId: string, tabsId: string) => getView("tab", noteId, tabsId);
const setActiveTab = (noteId: string, tabsId: string, i: number) => setView("tab", noteId, tabsId, i);
const useActiveTab = (noteId: string, tabsId: string) => useView("tab", noteId, tabsId);

function TabsView(p: NodeViewProps) {
  const ctx = useDocCtx();
  const a = p.node.attrs;
  const tabsId: string = a.tabsId || "t";
  const noteId = ctx?.noteId ?? "";
  const active = Math.min(useActiveTab(noteId, tabsId), Math.max(0, p.node.childCount - 1));
  const editable = p.editor.isEditable;
  const look = nodeLook(a);
  const [editing, setEditing] = useState(false);
  const tabs = Array.from({ length: p.node.childCount }, (_, i) => p.node.child(i));
  const accent = look.color ?? "#d4a24c";
  return (
    <NodeViewWrapper className="ag-node-wrap group relative my-2 ag-tabs" data-testid="ag-tabs">
      {editable && (
        <div contentEditable={false} className="ag-node-tools absolute -left-1 -top-2.5 z-10 flex items-center gap-0.5 rounded bg-stone-900/95 border border-stone-700 px-0.5 opacity-0 transition-opacity">
          <span data-drag-handle draggable className="h-6 w-5 grid place-items-center cursor-grab text-stone-400"><GripVertical className="h-3.5 w-3.5" /></span>
          <span className="text-[10px] text-stone-400 px-0.5">tabs</span>
          <ToolButton title="Edit tabs (names, icons, order)" onClick={() => setEditing(true)}><Settings2 className="h-3.5 w-3.5" /></ToolButton>
          <ToolButton title="Remove the tabs (and everything in them)" danger onClick={() => agConfirm("Everything inside every tab goes too (Ctrl+Z brings it back).", { title: "Remove these tabs?", confirm: "Remove" }).then((ok) => ok && onPurpose(p.deleteNode))}><Trash2 className="h-3.5 w-3.5" /></ToolButton>
        </div>
      )}
      <div contentEditable={false} className="flex gap-1 p-1.5 rounded-xl border overflow-x-auto no-scrollbar" style={{ borderColor: look.outline ?? `color-mix(in srgb, ${accent} 35%, transparent)`, background: look.bg ?? "rgba(12,10,9,0.8)" }} data-testid="ag-tab-strip">
        {tabs.map((t, i) => (
          <button key={i} type="button" onClick={() => setActiveTab(noteId, tabsId, i)}
            className={`flex-1 min-w-[64px] flex flex-col items-center justify-center gap-0.5 rounded-lg border px-2 py-1.5 text-[11px] sm:text-xs font-medium transition-colors ${i === active ? "text-stone-100" : "border-transparent text-stone-400 hover:text-stone-200 hover:bg-stone-800/60"}`}
            style={i === active ? { borderColor: accent, background: `color-mix(in srgb, ${accent} 12%, transparent)`, color: look.textColor } : undefined}
            data-testid={`ag-tab-button-${t.attrs.title}`}>
            {t.attrs.icon ? <AgIcon name={t.attrs.icon} size={16} color={t.attrs.color || (i === active ? accent : undefined)} /> : null}
            <span className="truncate max-w-full">{t.attrs.title || `Tab ${i + 1}`}</span>
          </button>
        ))}
      </div>
      <NodeViewContent className="ag-tabs-body pt-2" />
      {editing && <TabsEditor p={p} onClose={() => setEditing(false)} />}
    </NodeViewWrapper>
  );
}

function TabsEditor({ p, onClose }: { p: NodeViewProps; onClose: () => void }) {
  const tabs = Array.from({ length: p.node.childCount }, (_, i) => p.node.child(i));
  const [iconFor, setIconFor] = useState<number | null>(null);
  const childPos = (i: number) => { let pos = (p.getPos() as number) + 1; for (let k = 0; k < i; k++) pos += p.node.child(k).nodeSize; return pos; };
  const setTab = (i: number, attrs: Record<string, any>) => p.editor.view.dispatch(p.editor.state.tr.setNodeMarkup(childPos(i), undefined, { ...p.node.child(i).attrs, ...attrs }));
  const reorder = (from: number, to: number) => {
    if (to < 0 || to >= tabs.length) return;
    const list = [...tabs];
    const [moved] = list.splice(from, 1);
    list.splice(to, 0, moved);
    const start = (p.getPos() as number) + 1;
    p.editor.view.dispatch(p.editor.state.tr.replaceWith(start, start + p.node.content.size, Fragment.from(list)));
  };
  const add = () => {
    const end = (p.getPos() as number) + p.node.nodeSize - 1;
    p.editor.chain().insertContentAt(end, { type: "agTab", attrs: { title: `Tab ${tabs.length + 1}` }, content: [{ type: "paragraph" }] }).run();
  };
  const remove = (i: number) => {
    if (tabs.length <= 1) return;
    const go = () => { const from = childPos(i); onPurpose(() => p.editor.view.dispatch(p.editor.state.tr.delete(from, from + p.node.child(i).nodeSize))); };
    if (!tabs[i].textContent.trim() && tabs[i].childCount <= 1) go();
    else agConfirm(`Everything in “${tabs[i].attrs.title}” goes too (Ctrl+Z brings it back).`, { title: "Remove this tab?", confirm: "Remove" }).then((ok) => ok && go());
  };
  const look = nodeLook(p.node.attrs);
  return (
    <AgPanel title="Tabs" onClose={onClose} width={380} height={560} testId="ag-tabs-editor">
      <div className="space-y-1.5">
        {tabs.map((t, i) => (
          <div key={i} className="flex items-center gap-1.5 rounded-lg bg-stone-800 border border-stone-700 p-1.5">
            <button type="button" onClick={() => setIconFor(i)} className="h-8 w-8 grid place-items-center rounded border border-stone-700 bg-stone-900 shrink-0" title="Icon">{t.attrs.icon ? <AgIcon name={t.attrs.icon} size={16} color="#d4a24c" /> : <span className="text-[10px] text-stone-500">icon</span>}</button>
            <input defaultValue={t.attrs.title} onBlur={(e) => e.target.value !== t.attrs.title && setTab(i, { title: e.target.value || `Tab ${i + 1}` })} className="h-8 flex-1 min-w-0 bg-stone-900 border border-stone-700 rounded px-2 text-sm" data-testid={`ag-tab-title-${i}`} />
            <ToolButton title="Move left" onClick={() => reorder(i, i - 1)}><ArrowUp className="h-3.5 w-3.5" /></ToolButton>
            <ToolButton title="Move right" onClick={() => reorder(i, i + 1)}><ArrowDown className="h-3.5 w-3.5" /></ToolButton>
            <ToolButton title="Remove tab" danger onClick={() => remove(i)}><Trash2 className="h-3.5 w-3.5" /></ToolButton>
          </div>
        ))}
        <button type="button" onClick={add} className="h-9 w-full rounded-lg border border-dashed border-stone-700 text-xs text-stone-300 hover:border-amber-600 inline-flex items-center justify-center gap-1" data-testid="ag-tab-add"><Plus className="h-3.5 w-3.5" /> Add a tab</button>
      </div>
      <div className="border-t border-stone-800 pt-2">
        <div className="text-[10px] uppercase tracking-wide text-amber-400/80 mb-1">Look</div>
        <LookEditor look={look} onChange={(l) => p.updateAttributes({ look: l })} kind="tabs" />
      </div>
      {iconFor !== null && (
        <AgPanel title={`Icon for “${tabs[iconFor]?.attrs.title ?? ""}”`} onClose={() => setIconFor(null)} width={340} height={420}>
          <button type="button" onClick={() => { setTab(iconFor, { icon: "" }); setIconFor(null); }} className="h-8 px-2 rounded text-xs text-stone-300 hover:bg-stone-800">No icon</button>
          <IconGrid value={tabs[iconFor]?.attrs.icon} onPick={(name) => { setTab(iconFor, { icon: name }); setIconFor(null); }} />
        </AgPanel>
      )}
    </AgPanel>
  );
}

function TabView(p: NodeViewProps) {
  const ctx = useDocCtx();
  const pos = typeof p.getPos === "function" ? p.getPos() : undefined;
  let index = 0, tabsId = "t";
  if (typeof pos === "number") {
    const $pos = p.editor.state.doc.resolve(pos);
    index = $pos.index();
    tabsId = $pos.parent.attrs.tabsId || "t";
  }
  const active = useActiveTab(ctx?.noteId ?? "", tabsId);
  const shown = Math.min(active, Math.max(0, ((typeof pos === "number" ? p.editor.state.doc.resolve(pos).parent.childCount : 1)) - 1)) === index;
  // The Skills tab is all things to press: attributes, skills, Roll buttons.
  // On a phone or tablet a press there, or a long press, picked out the words
  // around it instead (the heading, the picks line, the whole tab at once), so
  // nothing in it can be picked out. Elsewhere, and for a GM writing the page
  // with a mouse, text stays as it was.
  const title = String(p.node.attrs.title ?? "");
  const touch = typeof window !== "undefined" && !!window.matchMedia?.("(pointer: coarse)").matches;
  const noPick = /^skills?$/i.test(title.trim()) && (touch || !p.editor.isEditable);
  // A GM's page can be written in, and writable text is always pickable, so on
  // a touch screen the Skills tab is left out of the writing there too.
  const frozen = noPick && touch && p.editor.isEditable;
  return (
    <NodeViewWrapper data-ag-tab="" className={noPick ? "select-none" : undefined}
      style={{ ...(shown ? {} : { display: "none" }), ...(noPick ? { WebkitTouchCallout: "none" } : {}) } as React.CSSProperties}>
      <NodeViewContent {...(frozen ? { contentEditable: false } : {})} />
    </NodeViewWrapper>
  );
}

export const AgTabs = Node.create({
  name: "agTabs", group: "block", content: "agTab+", draggable: true, isolating: true,
  addAttributes: () => ({ tabsId: { default: "" }, look: { default: {} } }),
  parseHTML: () => [{ tag: "div[data-ag-tabs]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-tabs": "" }), 0],
  addNodeView: () => ReactNodeViewRenderer(TabsView),
});
export const AgTab = Node.create({
  name: "agTab", content: "block+", isolating: true, defining: true,
  addAttributes: () => ({ title: { default: "Tab" }, icon: { default: "" }, color: { default: "" } }),
  parseHTML: () => [{ tag: "div[data-ag-tab]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-tab": "" }), 0],
  addNodeView: () => ReactNodeViewRenderer(TabView),
});

// --------------------------------------------------------------------------- a section that folds away

/**
 * A block that can be folded shut.
 *
 * An item sheet opens with a slab of bookkeeping, quantity, weight, value,
 * durability, that matters when you are pricing something and is in the way
 * every other time. On a book it is in the way always: you opened it to read
 * the page.
 *
 * Whether it is shut is each viewer's own and remembered on this device. The
 * `open` attribute is only what it does the first time somebody sees it, so a
 * GM can say "shut by default on books" without deciding it for everyone
 * forever.
 */
function FoldView(p: NodeViewProps) {
  const ctx = useDocCtx();
  const a = p.node.attrs;
  const foldId: string = a.foldId || "f";
  const noteId = ctx?.noteId ?? "";
  // 1 open, 0 shut, a number, because that is what the store keeps.
  const open = useView("fold", noteId, foldId, a.open === false ? 0 : 1) === 1;
  const editable = p.editor.isEditable;
  const look = nodeLook(a);

  return (
    <NodeViewWrapper data-ag-fold="">
      <BlockFrame look={look} onLook={(l) => p.updateAttributes({ look: { ...look, ...l } })} editable={editable}>
        <div className="rounded-lg border border-stone-800 bg-stone-900/40">
          <div className="flex items-center gap-1.5 px-2 py-1">
            <button
              type="button"
              onClick={() => setView("fold", noteId, foldId, open ? 0 : 1)}
              className="flex min-w-0 flex-1 items-center gap-1.5 text-left text-[12px] font-semibold text-stone-300 hover:text-amber-200"
              title={open ? "Fold this away" : "Open this"}
              data-testid="ag-fold-toggle"
            >
              <ChevronRight className={`h-3.5 w-3.5 shrink-0 transition-transform ${open ? "rotate-90" : ""}`} />
              <span className="truncate">{a.title || "Section"}</span>
            </button>
            {editable && (
              <input
                defaultValue={a.title ?? ""}
                onBlur={(e) => e.target.value !== a.title && p.updateAttributes({ title: e.target.value })}
                placeholder="Title"
                className="h-6 w-28 shrink-0 rounded border border-stone-700 bg-stone-950 px-1.5 text-[11px] text-stone-200"
                data-testid="ag-fold-title"
              />
            )}
            {editable && (
              <label className="shrink-0 text-[10px] text-stone-500 inline-flex items-center gap-1" title="Whether it starts open for somebody seeing this sheet for the first time">
                <input
                  type="checkbox" className="accent-amber-500"
                  checked={a.open !== false}
                  onChange={(e) => p.updateAttributes({ open: e.target.checked })}
                  data-testid="ag-fold-default-open"
                />
                open by default
              </label>
            )}
          </div>
          {/* Hidden rather than unmounted: the editor keeps one document, and
              a node that stops existing when it is folded away is a node the
              editor would happily let somebody delete by folding it. */}
          <div className="px-2 pb-1.5" style={open ? undefined : { display: "none" }}>
            <NodeViewContent />
          </div>
        </div>
      </BlockFrame>
    </NodeViewWrapper>
  );
}

export const AgFold = Node.create({
  name: "agFold", group: "block", content: "block+", draggable: true, isolating: true,
  addAttributes: () => ({ foldId: { default: "" }, title: { default: "" }, open: { default: true }, look: { default: {} } }),
  parseHTML: () => [{ tag: "div[data-ag-fold]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-fold": "" }), 0],
  addNodeView: () => ReactNodeViewRenderer(FoldView),
});

// --------------------------------------------------------------------------- a book of pages

function PagesView(p: NodeViewProps) {
  const ctx = useDocCtx();
  const a = p.node.attrs;
  const pagesId: string = a.pagesId || "p";
  const noteId = ctx?.noteId ?? "";
  const total = p.node.childCount;
  const at = Math.min(useView("page", noteId, pagesId, 0), Math.max(0, total - 1));
  const editable = p.editor.isEditable;
  const look = nodeLook(a);

  // Measured rather than guessed from the viewport: a sheet lives in a window
  // somebody has resized, and what matters is how wide THIS is.
  const boxRef = React.useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);
  useEffect(() => {
    const el = boxRef.current;
    if (!el || typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver(([e]) => setWidth(e.contentRect.width));
    ro.observe(el);
    setWidth(el.getBoundingClientRect().width);
    return () => ro.disconnect();
  }, []);

  const mode: string = a.mode === "scroll" ? "scroll" : "book";
  const across = pagesAcross(width, mode);
  const shown = pagesShown(at, across, total);
  const turn = (by: number) => setView("page", noteId, pagesId, turnTo(at, by, across, total));

  /**
   * Which leaves are on show, done to the DOM rather than through React.
   *
   * This used to hand the answer down a React context and the pages read
   * it. They never got it: each node view is rendered into its own root
   * through the editor's portals, not inside its parent's tree, so a
   * context from the book never reached a page. Every page read "no book
   * here", every page showed itself, and turning the page changed the
   * number at the top and nothing else. The whole feature was a label.
   *
   * The pages are this element's own children in document order, so
   * which is which is not a guess.
   */
  const leavesRef = React.useRef<HTMLDivElement | null>(null);
  const openAt = shown.join(",");
  useEffect(() => {
    const host = leavesRef.current;
    if (!host) return;
    const show = () => {
      const mine = host.closest("[data-ag-pages]");
      const leaves = Array.from(host.querySelectorAll<HTMLElement>("[data-ag-page]"))
        .filter((el) => el.parentElement?.closest("[data-ag-pages]") === mine);
      showLeaves(leaves, shown, mode);
    };
    show();
    // ProseMirror rebuilds this list whenever a page is added, torn out or
    // moved, and a rebuilt element has none of what was set on it. Watching
    // for that is cheaper and surer than guessing which edits do it.
    if (typeof MutationObserver === "undefined") return;
    const watch = new MutationObserver(show);
    watch.observe(host, { childList: true, subtree: true });
    return () => watch.disconnect();
  }, [openAt, mode, total, width, across]);

  const addPage = () => {
    const end = (p.getPos() as number) + p.node.nodeSize - 1;
    p.editor.chain().insertContentAt(end, { type: "agPage", attrs: { title: "" }, content: [{ type: "paragraph" }] }).run();
    setView("page", noteId, pagesId, total);
  };
  const removePage = () => {
    if (total <= 1) return;
    const i = Math.min(at, total - 1);
    const child = p.node.child(i);
    const from = (p.getPos() as number) + 1 + Array.from({ length: i }, (_, k) => p.node.child(k).nodeSize).reduce((x, y) => x + y, 0);
    const go = () => {
      onPurpose(() => p.editor.view.dispatch(p.editor.state.tr.delete(from, from + child.nodeSize)));
      setView("page", noteId, pagesId, Math.max(0, i - 1));
    };
    if (!child.textContent.trim()) go();
    else agConfirm("What is written on it goes too (Ctrl+Z brings it back).", { title: `Tear out page ${i + 1}?`, confirm: "Tear it out" }).then((ok) => ok && go());
  };

  return (
    <NodeViewWrapper data-ag-pages="">
      <BlockFrame look={look} onLook={(l) => p.updateAttributes({ look: { ...look, ...l } })} editable={editable}>
        <div ref={boxRef}>
          {mode === "book" && total > 1 && (
            <div className="mb-1 flex items-center gap-1.5" data-testid="ag-pages-bar">
              <button
                type="button" onClick={() => turn(-1)} disabled={shown[0] === 0}
                className="h-7 w-7 grid place-items-center rounded border border-stone-700 bg-stone-900 text-stone-300 hover:border-stone-500 disabled:opacity-25"
                title="Back" data-testid="ag-page-back"
              ><ChevronLeft className="h-4 w-4" /></button>
              <div className="flex-1 text-center text-[11px] text-stone-500" data-testid="ag-page-where">
                {shown.length === 2 ? `Pages ${shown[0] + 1} to ${shown[1] + 1} of ${total}` : `Page ${(shown[0] ?? 0) + 1} of ${total}`}
              </div>
              <button
                type="button" onClick={() => turn(1)} disabled={(shown[shown.length - 1] ?? 0) >= total - 1}
                className="h-7 w-7 grid place-items-center rounded border border-stone-700 bg-stone-900 text-stone-300 hover:border-stone-500 disabled:opacity-25"
                title="Forward" data-testid="ag-page-next"
              ><ChevronRight className="h-4 w-4" /></button>
            </div>
          )}
          <div ref={leavesRef} className={across === 2 ? "flex gap-3 [&>*]:min-w-0 [&>*]:flex-1" : undefined}>
            <NodeViewContent />
          </div>
          {editable && (
            <div className="mt-1 flex items-center gap-1.5">
              <button type="button" onClick={addPage} className="h-7 rounded border border-dashed border-stone-700 px-2 text-[11px] text-stone-300 hover:border-amber-600 inline-flex items-center gap-1" data-testid="ag-page-add">
                <Plus className="h-3 w-3" /> Add a page
              </button>
              {total > 1 && (
                <button type="button" onClick={removePage} className="h-7 rounded border border-stone-800 px-2 text-[11px] text-stone-400 hover:border-red-800 hover:text-red-300 inline-flex items-center gap-1" data-testid="ag-page-remove">
                  <Trash2 className="h-3 w-3" /> Tear this one out
                </button>
              )}
              <label className="ml-auto text-[10px] text-stone-500 inline-flex items-center gap-1" title="A scroll has no pages: everything on one long sheet.">
                <input
                  type="checkbox" className="accent-amber-500"
                  checked={mode === "scroll"}
                  onChange={(e) => p.updateAttributes({ mode: e.target.checked ? "scroll" : "book" })}
                  data-testid="ag-pages-scroll"
                />
                scroll
              </label>
            </div>
          )}
        </div>
      </BlockFrame>
    </NodeViewWrapper>
  );
}

/**
 * One leaf of a book.
 *
 * It works out which leaf it is, and what kind of book it is in, from the
 * document rather than from its parent's React tree: a node view is
 * rendered into its own root through the editor's portals, so nothing a
 * parent node view puts in a context ever reaches it.
 *
 * It also says, plainly, that writing here is writing on the page. The
 * edge of a page was a thin line the same colour as everything else, so
 * there was no telling where the page stopped and the sheet started
 * again, which matters most at the exact moment you are typing.
 */
function PageView(p: NodeViewProps) {
  const pos = typeof p.getPos === "function" ? p.getPos() : undefined;
  const a = p.node.attrs;

  // Re-read on every transaction: the cursor moving is a transaction, and
  // whether the cursor is on this page is the whole point of the ring.
  const [, tick] = useState(0);
  useEffect(() => {
    const again = () => tick((n) => n + 1);
    p.editor.on("transaction", again);
    return () => { p.editor.off("transaction", again); };
  }, [p.editor]);

  let index = 0;
  let total = 1;
  let book = true;
  if (typeof pos === "number") {
    const $at = p.editor.state.doc.resolve(pos);
    index = $at.index();
    const parent = $at.parent;
    if (parent?.type.name === "agPages") {
      total = parent.childCount;
      book = parent.attrs.mode !== "scroll";
    }
  }

  // Is the cursor on this leaf? Not "is this node selected": somebody
  // typing has a text cursor inside it.
  const here = typeof pos === "number"
    && p.editor.state.selection.from > pos
    && p.editor.state.selection.from < pos + p.node.nodeSize;
  const writing = here && p.editor.isEditable;

  return (
    <NodeViewWrapper data-ag-page="" data-testid="ag-page">
      <div
        className={book
          ? `relative rounded-lg border px-3.5 pt-2.5 pb-6 min-h-[8rem] transition-colors ${
              writing ? "border-amber-600/70 bg-stone-950/70 shadow-[0_0_0_1px_rgba(217,119,6,0.25)]" : "border-stone-700 bg-stone-950/40"
            }`
          : undefined}
        data-page-writing={writing ? "" : undefined}
      >
        {a.title ? <div className="mb-1 text-[11px] uppercase tracking-wide text-amber-400/70">{a.title}</div> : null}
        <NodeViewContent />
        {book && (
          <div className="absolute inset-x-3.5 bottom-1.5 flex items-center justify-between text-[10px]">
            <span className={writing ? "text-amber-500/80" : "text-transparent"} data-testid="ag-page-writing">
              writing on this page
            </span>
            <span className="text-stone-600" data-testid="ag-page-number">{index + 1} / {total}</span>
          </div>
        )}
      </div>
    </NodeViewWrapper>
  );
}

export const AgPages = Node.create({
  name: "agPages", group: "block", content: "agPage+", draggable: true, isolating: true,
  addAttributes: () => ({ pagesId: { default: "" }, mode: { default: "book" }, look: { default: {} } }),
  parseHTML: () => [{ tag: "div[data-ag-pages]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-pages": "" }), 0],
  addNodeView: () => ReactNodeViewRenderer(PagesView),
});
export const AgPage = Node.create({
  name: "agPage", content: "block+", isolating: true, defining: true,
  addAttributes: () => ({ title: { default: "" } }),
  parseHTML: () => [{ tag: "div[data-ag-page]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-page": "" }), 0],
  addNodeView: () => ReactNodeViewRenderer(PageView),
});

/**
 * The key on a language sheet: every piece of English, and the symbol
 * drawn for it.
 *
 * Its own block rather than two text fields, because the two halves have
 * to be written together or they drift: a shape with no letter against
 * it is a symbol nobody can read, and a letter with no shape is a gap
 * that writes in plain English without saying why.
 *
 * It reads and writes the fields named in its attributes, so a GM who
 * rearranges the sheet cannot accidentally separate them.
 */
function LanguageKeyView(p: NodeViewProps) {
  const ctx = useDocCtx();
  const { state, request, viewer } = useAg();
  if (!ctx) return <NodeViewWrapper />;
  const fields = state.fields;
  const noteFields = Array.from(fields.values()).filter((f) => f.noteId === ctx.noteId);
  const shapeField = noteFields.find((f) => f.key === "glyph_shapes");
  const keyField = noteFields.find((f) => f.key === "glyph_key");
  const shapes = readMap(shapeField?.value);
  const glyphKey = readMap(keyField?.value);
  const onField = noteFields.find((f) => f.key === "glyph_on");
  const on = tokensOn(onField?.value);
  const traceField = noteFields.find((f) => f.key === "glyph_trace");
  const opacityField = noteFields.find((f) => f.key === "trace_opacity");
  const traces = readTraces(traceField?.value);
  const traceOpacity = Math.max(0.05, Math.min(1, (Number(opacityField?.value) || 35) / 100));
  const setField = (id: string | undefined, value: unknown) => {
    if (id) void request({ op: "field.set", id, value: value as any });
  };
  // No key field in the state at all means the server withheld it: this
  // viewer does not know the language. They see the shapes and nothing
  // that says which letter is which, which is the whole point.
  const knowsIt = !!keyField;
  const mayEdit = p.editor.isEditable && viewer.isGM;

  const save = (next: { shapes: typeof shapes; glyphKey: typeof glyphKey }) => {
    if (shapeField) void request({ op: "field.set", id: shapeField.id, value: JSON.stringify(next.shapes) });
    if (keyField) void request({ op: "field.set", id: keyField.id, value: JSON.stringify(next.glyphKey) });
  };

  return (
    <NodeViewWrapper
      // Belt and braces with the block below: anything dragged in here
      // is a control being used, never the block being moved.
      draggable={false}
      onDragStart={(e: React.DragEvent) => { e.preventDefault(); e.stopPropagation(); }}
    >
      {knowsIt && !mayEdit && viewer.isGM && (
        // Player view is remembered per device, so a GM can be building
        // on a desktop and locked out on a phone without anything
        // saying so. Drawing simply does nothing, which reads as the
        // pad being broken on mobile.
        <div contentEditable={false} className="mb-2 rounded border border-stone-800 bg-stone-900/60 px-2 py-1 text-[11px] text-stone-400" data-testid="ag-language-locked-view">
          The page is locked on this device, so there is nothing to draw with. Switch to GM view to draw.
        </div>
      )}
      {knowsIt ? (
        <LanguageKey
          shapes={shapes} glyphKey={glyphKey} on={on}
          onChange={save}
          onToggle={(next) => setField(onField?.id, JSON.stringify(next))}
          traces={traces}
          traceOpacity={traceOpacity}
          onTraces={(next) => setField(traceField?.id, JSON.stringify(next))}
          onTraceOpacity={(o) => setField(opacityField?.id, Math.round(o * 100))}
          readOnly={!mayEdit}
        />
      ) : (
        <div contentEditable={false} className="rounded border border-stone-800 bg-stone-950/60 p-3 text-xs text-stone-400" data-testid="ag-language-key-hidden">
          <p className="text-stone-300">You cannot read this language.</p>
          <p className="mt-1">
            The symbols are here, but which letter each one stands for is not,
            and it is not in this page for anybody to find. Give your character
            this language and the key appears, with nothing to reload.
          </p>
          <div className="mt-2 flex flex-wrap gap-1.5">
            {Object.values(shapes).slice(0, 24).map((strokes, i) => (
              <Glyph key={i} strokes={strokes} size={22} color="#a8a29e" />
            ))}
          </div>
        </div>
      )}
    </NodeViewWrapper>
  );
}

export const AgLanguageKey = Node.create({
  name: "agLanguageKey", group: "block", atom: true, selectable: true, draggable: true,
  addAttributes: () => ({ ref: { default: "glyph_shapes" } }),
  parseHTML: () => [{ tag: "div[data-ag-language-key]" }],
  renderHTML: ({ HTMLAttributes }) => ["div", mergeAttributes(HTMLAttributes, { "data-ag-language-key": "" })],
  addNodeView: () => ReactNodeViewRenderer(LanguageKeyView, { stopEvent: stopInside, ignoreMutation: () => true }),
});

/**
 * A passage written in a fantasy language.
 *
 * Holds symbol names and nothing else. The English is not in the page
 * at all, so there is nothing for the developer tools to find, and
 * whether it can be read comes down to whether the server sent this
 * viewer the language's key.
 */
function PassageNodeView(p: NodeViewProps) {
  const { state } = useAg();
  const langId = String(p.node.attrs.lang ?? "");
  const written = Array.isArray(p.node.attrs.parts) ? (p.node.attrs.parts as AgWritten[]) : [];
  const note = state.notes.get(langId);
  const fields = Array.from(state.fields.values()).filter((f) => f.noteId === langId);
  const shapes = readMap(fields.find((f) => f.key === "glyph_shapes")?.value);
  const keyField = fields.find((f) => f.key === "glyph_key");
  // No key field means the server withheld it: this viewer's characters
  // do not know the language. It arrives on the live channel the moment
  // one of them does, and this re-renders with no reload.
  const glyphKey = keyField ? readMap(keyField.value) : null;
  const direction = directionOf(fields.find((f) => f.key === "direction")?.value);

  if (!note) {
    return (
      <NodeViewWrapper as="span">
        <span contentEditable={false} className="text-xs italic text-stone-500" data-testid="ag-passage-gone">
          (written in a language this campaign no longer has)
        </span>
      </NodeViewWrapper>
    );
  }
  return (
    <NodeViewWrapper as="span">
      <span contentEditable={false}>
        <PassageView
          written={written}
          shapes={shapes}
          glyphKey={glyphKey}
          direction={direction}
          languageName={note.name}
        />
      </span>
    </NodeViewWrapper>
  );
}

export const AgPassage = Node.create({
  name: "agPassage", group: "inline", inline: true, atom: true, selectable: true, draggable: true,
  addAttributes: () => ({ lang: { default: "" }, parts: { default: [] } }),
  parseHTML: () => [{ tag: "span[data-ag-passage]" }],
  renderHTML: ({ HTMLAttributes }) => ["span", mergeAttributes(HTMLAttributes, { "data-ag-passage": "" })],
  addNodeView: () => ReactNodeViewRenderer(PassageNodeView, { stopEvent: stopInside, ignoreMutation: () => true, as: "span" }),
});

/**
 * The Skills table only leaves a page through its own bin (or a tab's, or
 * anything else's that holds it). A key press can't take it: it is the last
 * thing on the Skills tab, right under the picks line, so one Delete too many
 * at the end of that line, or a selection that ran into it, took the whole
 * table and nobody saw it go. Changes from the shared document (someone
 * else's edit, Ctrl+Z) always go through.
 */
let removingOnPurpose = false;
function onPurpose(fn: () => void) {
  removingOnPurpose = true;
  try { fn(); } finally { removingOnPurpose = false; }
}
const KEEP = new Set(["agSkills"]);
const kept = (doc: PMNode) => { let n = 0; doc.descendants((c) => { if (KEEP.has(c.type.name)) n++; }); return n; };
export const KeepSkills = Extension.create({
  name: "agKeepSkills",
  addProseMirrorPlugins: () => [new Plugin({
    key: new PluginKey("agKeepSkills"),
    filterTransaction: (tr, state) => {
      if (!tr.docChanged || removingOnPurpose || tr.getMeta(ySyncPluginKey)) return true;
      // Typing only adds; only a step that takes something away can take the table.
      const takes = tr.steps.some((st) => { let any = false; st.getMap().forEach((a, b) => { if (b > a) any = true; }); return any; });
      return !takes || kept(tr.doc) >= kept(state.doc);
    },
  })],
});

export const AG_NODES = [AgTabs, AgTab, AgFold, AgPages, AgPage, AgFate, AgTokens, AgIconNode, AgTipNode, AgCraftStation, AgCraftBench, AgCraftDef, AgCraftExperiment, AgShift, AgSkills, AgField, AgFieldBlock, AgRegion, AgSecret, AgColumns, AgColumn, AgCanvas, AgButton, AgChart, AgLinks, AgRolls, AgEffects, AgNoteLink, AgComponent, AgLanguageKey, AgPassage, KeepSkills];

