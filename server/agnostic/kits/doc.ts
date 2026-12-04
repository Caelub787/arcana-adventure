// Build Agnostic sheet documents on the server, in the exact shape the editor
// (TipTap + y-prosemirror) stores them: one Y.XmlElement per node with its
// attributes, consecutive text in a Y.XmlText with marks as formatting.
// Used by starter kits to ship ready-made templates.
import * as Y from "yjs";

export interface DocNode {
  type: string;
  attrs?: Record<string, unknown>;
  content?: Array<DocNode | DocText>;
}
export interface DocText { text: string; marks?: Record<string, Record<string, unknown>> }

const isText = (n: DocNode | DocText): n is DocText => typeof (n as DocText).text === "string";

function fill(parent: Y.XmlFragment | Y.XmlElement, nodes: Array<DocNode | DocText>, at?: number) {
  let text: Y.XmlText | null = null;
  let pos = at ?? parent.length;
  for (const n of nodes) {
    if (isText(n)) {
      if (!n.text) continue;
      if (!text) { text = new Y.XmlText(); parent.insert(pos++, [text]); }
      text.insert(text.length, n.text, n.marks ?? {});
      continue;
    }
    text = null;
    const el = new Y.XmlElement(n.type);
    parent.insert(pos++, [el]);
    for (const [k, v] of Object.entries(n.attrs ?? {})) if (v !== null && v !== undefined) el.setAttribute(k, v as any);
    if (n.content?.length) fill(el, n.content);
  }
}

/** Append nodes to an existing element of a live document (kit upgrades). */
export function appendNodes(parent: Y.XmlFragment | Y.XmlElement, nodes: DocNode[]) { fill(parent, nodes); }
/** Insert nodes at a position in an existing element of a live document (kit upgrades). */
export function insertNodes(parent: Y.XmlFragment | Y.XmlElement, index: number, nodes: DocNode[]) { fill(parent, nodes, index); }

/**
 * A live Yjs element read back as the plain shape the DSL builds from.
 *
 * One list, in document order, with the words in it.
 *
 * This used to put the elements in `content` and the words in a `text` key
 * of its own, which the builder does not read: so anything rebuilt through
 * here came back with its elements and none of its words. A line reading
 * "QTY 1    WEIGHT 1 lb    VALUE 10    SELLS FOR 10    EQUIPPED [ ]" came
 * back as "111010" and a tick box, on every item and every item template in
 * the game. The words are half the line; they go back in order, where they
 * were.
 */
export function readNodeBack(el: Y.XmlElement): DocNode {
  const attrs: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(el.getAttributes() ?? {})) attrs[k] = v;
  const content: Array<DocNode | DocText> = [];
  for (const child of el.toArray()) {
    if (child instanceof Y.XmlElement) content.push(readNodeBack(child));
    else if (child instanceof Y.XmlText) {
      for (const d of child.toDelta() as any[]) {
        if (typeof d.insert === "string") content.push({ text: d.insert, ...(d.attributes ? { marks: d.attributes as any } : {}) });
      }
    }
  }
  return { type: el.nodeName, attrs, ...(content.length ? { content } : {}) };
}

/** A whole document (and its canvases) as the base64 Yjs state the server stores. */
export function buildDocState(nodes: DocNode[], canvases: Record<string, Record<string, unknown>[]> = {}): string {
  const doc = new Y.Doc();
  doc.transact(() => {
    fill(doc.getXmlFragment("default"), nodes);
    const root = doc.getMap<Y.Map<unknown>>("canvases");
    for (const [id, items] of Object.entries(canvases)) {
      const m = new Y.Map<unknown>();
      root.set(id, m);
      for (const it of items) m.set(String(it.id), it);
    }
  });
  const out = Buffer.from(Y.encodeStateAsUpdate(doc)).toString("base64");
  doc.destroy();
  return out;
}

// --------------------------------------------------------------------------- tiny vocabulary
export const t = (text: string, marks?: DocText["marks"]): DocText => ({ text, marks });
export const b = (text: string): DocText => t(text, { bold: {} });
export const i = (text: string): DocText => t(text, { italic: {} });
export const muted = (text: string): DocText => t(text, { textStyle: { color: "#a8a29e" } });
export const p = (...content: Array<DocNode | DocText | string>): DocNode => ({ type: "paragraph", content: content.map((c) => (typeof c === "string" ? t(c) : c)) });
export const pAlign = (align: "left" | "center" | "right", ...content: Array<DocNode | DocText | string>): DocNode => ({ ...p(...content), attrs: { textAlign: align } });
export const h = (level: 1 | 2 | 3, ...content: Array<DocNode | DocText | string>): DocNode => ({ type: "heading", attrs: { level }, content: content.map((c) => (typeof c === "string" ? t(c) : c)) });
export const hr = (): DocNode => ({ type: "horizontalRule" });
export const icon = (name: string, color = "#d4a24c", size = 16): DocNode => ({ type: "agIcon", attrs: { name, color, size } });
/** A "?" in the text that explains something on hover (or a tap on phones) — e.g. after a title. */
export const tip = (text: string, size = 14): DocNode => ({ type: "agTip", attrs: { text, size } });
/** A value inside the text. */
export const val = (ref: string, opts: { display?: string; label?: string; showLabel?: boolean; look?: Record<string, unknown> } = {}): DocNode =>
  ({ type: "agField", attrs: { ref, display: opts.display ?? "value", label: opts.label ?? "", showLabel: opts.showLabel ?? false, look: opts.look ?? {} } });
/** A value on its own line (bars, pips, dials, editable values…). */
export const block = (ref: string, opts: { maxRef?: string; display?: string; label?: string; showLabel?: boolean; look?: Record<string, unknown> } = {}): DocNode =>
  ({ type: "agFieldBlock", attrs: { ref, maxRef: opts.maxRef ?? "", display: opts.display ?? "value", label: opts.label ?? "", showLabel: opts.showLabel ?? true, color: "", look: opts.look ?? {} } });
/**
 * Is this node on a page the Summary line?
 *
 * Next to the two things that make one, because the question has been asked
 * somewhere else and got it wrong: an upgrade checked for "agField" when
 * `block()` makes an "agFieldBlock", decided no page had a summary, and put
 * a second one on every sheet and every template in the game. One sentence
 * printed twice on every item in the campaign, from one node name.
 */
export const isSummaryBlock = (nodeName: string, ref: unknown): boolean =>
  (nodeName === "agFieldBlock" || nodeName === "agField") && ref === "summary";

export const button = (actionId: string, label = "", look: Record<string, unknown> = {}): DocNode => ({ type: "agButton", attrs: { actionId, label, look } });
export const columns = (cols: DocNode[][], look: Record<string, unknown> = {}): DocNode =>
  ({ type: "agColumns", attrs: { look }, content: cols.map((c) => ({ type: "agColumn", content: c.length ? c : [p()] })) });
export const section = (regionId: string, look: Record<string, unknown>): DocNode => ({ type: "agRegion", attrs: { regionId, look } });
/**
 * A block that folds away.
 *
 * `open` is only what it does the first time somebody sees it: whether it is
 * shut after that is each viewer's own, remembered on their own device. So a
 * sheet can say "this starts folded" without deciding it for everyone.
 */
export const fold = (foldId: string, title: string, content: DocNode[], open = true, look: Record<string, unknown> = {}): DocNode =>
  ({ type: "agFold", attrs: { foldId, title, open, look }, content: content.length ? content : [p()] });

/**
 * A book: pages you turn between, two at a time when there is room.
 *
 * `mode: "scroll"` takes the pages away and leaves one long sheet, which is
 * what a scroll is.
 */
export const pages = (pagesId: string, list: Array<{ title?: string; content: DocNode[] }>, mode: "book" | "scroll" = "book", look: Record<string, unknown> = {}): DocNode =>
  ({ type: "agPages", attrs: { pagesId, mode, look }, content: list.map((pg) => ({ type: "agPage", attrs: { title: pg.title ?? "" }, content: pg.content.length ? pg.content : [p()] })) });

export const tabs = (tabsId: string, list: Array<{ title: string; icon?: string; content: DocNode[] }>, look: Record<string, unknown> = {}): DocNode =>
  ({ type: "agTabs", attrs: { tabsId, look }, content: list.map((tb) => ({ type: "agTab", attrs: { title: tb.title, icon: tb.icon ?? "", color: "" }, content: tb.content.length ? tb.content : [p()] })) });
export const links = (label: string, cols: unknown[], config: Record<string, unknown>, look: Record<string, unknown> = {}): DocNode =>
  ({ type: "agLinks", attrs: { label, columns: cols, config, look } });
/** A sheet's rolls (see the Rolls block): who rolls and pays, and the costs new rolls start with. */
export const rolls = (via: string, costs: string[], color = "", look: Record<string, unknown> = {}): DocNode => ({ type: "agRolls", attrs: { via, costs, color, look } });
/** Changes this sheet makes to the values of the sheet it's connected to by `via` (see the Effects block). */
export const effects = (via: string, condition = "", look: Record<string, unknown> = {}): DocNode => ({ type: "agEffects", attrs: { via, condition, look } });
export const canvas = (canvasId: string, width: number, height: number, look: Record<string, unknown> = {}): DocNode =>
  ({ type: "agCanvas", attrs: { canvasId, width, height, background: "", look } });
export const table = (rows: Array<Array<DocNode[]>>, header = true): DocNode => ({
  type: "table",
  content: rows.map((r, ri) => ({
    type: "tableRow",
    content: r.map((cell) => ({ type: header && ri === 0 ? "tableHeader" : "tableCell", attrs: { colspan: 1, rowspan: 1 }, content: cell.length ? cell : [p()] })),
  })),
});
