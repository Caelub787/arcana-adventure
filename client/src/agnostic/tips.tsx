// Tooltips: a small "?" beside a value or insert. Hover it (or tap it on a
// phone) for an explanation in a little pop-up that scrolls when it's long.
//
// Written as plain text with a few conveniences:
//   ## Heading                a heading line
//   A | B | C                 consecutive lines with "|" become a table
//                             (the first one is the header row)
//   - item                    a bullet
//   **bold**                  bold
//   a blank line              a gap
// A table row whose first cell is the value's current text is highlighted
// (e.g. your current rank in a rank ladder), and scrolled to. The heading
// above a table counts as part of its rows' names: "Pillar 3" under
// "## Awakened" is the row for Awakened Pillar 3.
import React, { useEffect, useLayoutEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { HelpCircle } from "lucide-react";

function inline(text: string): React.ReactNode[] {
  return text.split(/(\*\*[^*]+\*\*)/g).filter(Boolean).map((part, i) =>
    part.startsWith("**") && part.endsWith("**") ? <b key={i} className="text-stone-100">{part.slice(2, -2)}</b> : <React.Fragment key={i}>{part}</React.Fragment>);
}

export function TipContent({ text, current }: { text: string; current?: string | null }) {
  const lines = text.replace(/\r/g, "").split("\n");
  const out: React.ReactNode[] = [];
  let i = 0;
  const here = (current ?? "").trim().toLowerCase();
  // The title of the last heading, for rows named under it.
  let section = "";
  const isCurrent = (cell: string | undefined) => {
    const c = (cell ?? "").trim().toLowerCase();
    if (!here || !c) return false;
    return c === here || (!!section && (`${section} ${c}` === here || `${section} pillar ${c}` === here));
  };
  // A long ladder opens on the row you're on, not at the top.
  const nowRef = useRef<HTMLTableRowElement | null>(null);
  useEffect(() => {
    const row = nowRef.current;
    const box = row?.closest("[role=tooltip]") as HTMLElement | null;
    if (!row || !box) return;
    const id = requestAnimationFrame(() => {
      const at = row.getBoundingClientRect().top - box.getBoundingClientRect().top + box.scrollTop;
      box.scrollTop = Math.max(0, at - box.clientHeight / 2);
    });
    return () => cancelAnimationFrame(id);
  }, [here, text]);
  while (i < lines.length) {
    const line = lines[i];
    if (line.includes("|")) {
      const rows: string[][] = [];
      while (i < lines.length && lines[i].includes("|")) {
        rows.push(lines[i].split("|").map((c) => c.trim()));
        i++;
      }
      const [head, ...body] = rows;
      out.push(
        <table key={`t${i}`} className="w-full text-xs my-1">
          <thead><tr className="text-stone-500 text-left">{head.map((c, k) => <th key={k} className={`font-medium pb-0.5 ${k ? "text-right" : ""}`}>{inline(c)}</th>)}</tr></thead>
          <tbody>
            {body.map((r, ri) => {
              const isHere = isCurrent(r[0]);
              return (
                <tr key={ri} ref={isHere ? nowRef : undefined} className={isHere ? "text-amber-300 font-semibold" : "text-stone-300"}>
                  {r.map((c, k) => <td key={k} className={`py-0.5 ${k ? "text-right tabular-nums" : ""}`}>{inline(c)}{isHere && k === 0 && <span className="ml-1 text-[10px] text-amber-500">now</span>}</td>)}
                </tr>
              );
            })}
          </tbody>
        </table>,
      );
      continue;
    }
    if (line.startsWith("## ") || line.startsWith("# ")) {
      const t = line.replace(/^#+\s*/, "");
      const [title, ...rest] = t.split(" · ");
      section = title.replace(/\*\*/g, "").trim().toLowerCase();
      out.push(
        <div key={i} className="flex flex-wrap items-baseline justify-between gap-x-3 border-b border-stone-700 pb-0.5 mt-2 first:mt-0">
          <span className="text-sm font-bold text-stone-100">{inline(title)}</span>
          {rest.length > 0 && <span className="flex gap-3 text-[11px] text-stone-400">{rest.map((r, k) => <span key={k}>{inline(r)}</span>)}</span>}
        </div>,
      );
    } else if (/^\s*[-•]\s+/.test(line)) {
      out.push(<div key={i} className="flex gap-1.5 text-xs text-stone-300"><span className="text-amber-500">•</span><span>{inline(line.replace(/^\s*[-•]\s+/, ""))}</span></div>);
    } else if (!line.trim()) {
      out.push(<div key={i} className="h-1.5" />);
    } else {
      out.push(<p key={i} className="text-xs text-stone-300 leading-relaxed">{inline(line)}</p>);
    }
    i++;
  }
  return <div className="space-y-0.5">{out}</div>;
}

/**
 * A pop-up anchored to an element: shows on hover (mouse), stays while the
 * pointer is over it, and pins open on a tap (phones) until a tap elsewhere.
 * Shared by the "?" tooltips and anything else that wants the same behaviour
 * (e.g. a connected sheet's icon showing its rolls).
 */
export function useAnchoredPopup(relayoutKey?: unknown) {
  const [open, setOpen] = useState(false);
  const [pinned, setPinned] = useState(false);
  const anchorRef = useRef<HTMLElement | null>(null);
  const popRef = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  // Last press inside the pop-up's React tree, including panels it opened (a roll's options), which are portalled elsewhere.
  const insideAt = useRef(0);
  const [pos, setPos] = useState<{ left: number; top: number; maxH: number } | null>(null);

  const show = () => { if (hideTimer.current) clearTimeout(hideTimer.current); setOpen(true); };
  const hideSoon = () => { if (pinned) return; if (hideTimer.current) clearTimeout(hideTimer.current); hideTimer.current = setTimeout(() => setOpen(false), 180); };
  const pin = () => { setPinned(true); setOpen(true); };
  const close = () => { setOpen(false); setPinned(false); };

  // Place it beside the anchor and keep it on screen; it scrolls inside if it's long.
  useLayoutEffect(() => {
    if (!open || !anchorRef.current) return;
    const r = anchorRef.current.getBoundingClientRect();
    const w = Math.min(360, window.innerWidth - 16);
    const left = Math.max(8, Math.min(window.innerWidth - w - 8, r.left + r.width / 2 - w / 2));
    const below = window.innerHeight - r.bottom - 12;
    const above = r.top - 12;
    const useBelow = below >= 200 || below >= above;
    const maxH = Math.max(120, Math.min(420, useBelow ? below : above));
    const h = Math.min(maxH, popRef.current?.scrollHeight ?? maxH);
    setPos({ left, top: useBelow ? r.bottom + 6 : r.top - 6 - h, maxH });
  }, [open, relayoutKey]);

  // Tapped open (phones): a tap anywhere else closes it.
  useEffect(() => {
    if (!open || !pinned) return;
    const onDown = (e: PointerEvent) => {
      if (anchorRef.current?.contains(e.target as Node) || popRef.current?.contains(e.target as Node)) return;
      // React hears the press after this listener; let it say whether it was ours first.
      setTimeout(() => { if (Date.now() - insideAt.current > 400) close(); }, 0);
    };
    document.addEventListener("pointerdown", onDown, true);
    return () => document.removeEventListener("pointerdown", onDown, true);
  }, [open, pinned]);
  useEffect(() => () => { if (hideTimer.current) clearTimeout(hideTimer.current); }, []);

  const portal = (content: React.ReactNode, testId = "ag-tip-popup") => open ? createPortal(
    <div ref={popRef} role="tooltip" onMouseEnter={show} onMouseLeave={hideSoon}
      // Using something in it (a roll, its options) keeps it open until a press elsewhere.
      onPointerDownCapture={() => { insideAt.current = Date.now(); setPinned(true); }}
      className="fixed z-[30000] w-[min(360px,calc(100vw-16px))] overflow-y-auto overscroll-contain rounded-lg border border-stone-700 bg-stone-900/98 shadow-2xl p-3 text-left"
      style={{ left: pos?.left ?? -9999, top: pos?.top ?? -9999, maxHeight: pos?.maxH ?? 420 }}
      data-testid={testId}>
      {content}
    </div>,
    document.body,
  ) : null;
  return { open, pinned, show, hideSoon, pin, close, anchorRef, portal };
}

/** The "?" and its pop-up. */
export function TipIcon({ text, current, size = 14, className = "" }: { text?: string | null; current?: string | null; size?: number; className?: string }) {
  const pop = useAnchoredPopup(text);
  if (!text?.trim()) return null;
  return (
    <>
      <span ref={pop.anchorRef as React.RefObject<HTMLSpanElement>} role="button" tabIndex={0} aria-label="More about this" contentEditable={false}
        className={`inline-grid place-items-center align-middle shrink-0 cursor-help text-stone-500 hover:text-amber-300 ${pop.open ? "text-amber-300" : ""} ${className}`}
        onMouseEnter={pop.show} onMouseLeave={pop.hideSoon}
        onClick={(e) => { e.stopPropagation(); e.preventDefault(); if (pop.pinned) pop.close(); else pop.pin(); }}
        onDoubleClick={(e) => e.stopPropagation()}
        onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); if (pop.open) pop.close(); else pop.pin(); } if (e.key === "Escape") pop.close(); }}
        data-testid="ag-tip">
        <HelpCircle style={{ width: size, height: size }} />
      </span>
      {pop.portal(<TipContent text={text} current={current} />)}
    </>
  );
}
