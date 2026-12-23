// The Agnostic player tracker. Unlike the fixed tracker other systems use,
// every card is a layout the GM designs (portrait, bars, values, buttons,
// last roll…), placed where the GM wants it. Values are the live ones, // change HP anywhere and every card updates instantly.
import { useKeybind } from "@/lib/keybinds";
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { bringFloatingPanelToFront } from "@/components/ui/floating-panel";
import { Settings2, Plus, Trash2, Copy, ArrowUp, ArrowDown, X, LayoutTemplate, Dices, ExternalLink, ChevronDown, ChevronUp, ChevronLeft, ChevronRight } from "lucide-react";
import { MenuAt, type MenuItem } from "./menu";

/** Dragging a card along the player tracker (the GM's running order). */
const DND_PINNED = "application/ag-pinned";
import type { AgNote } from "@shared/agnostic/types";
import type { AgCampaignSettings, AgTrackerCard } from "@shared/agnostic/types";
import { DEFAULT_TRACKER_CARD, agTypeLabel, assignedNoteOf } from "@shared/agnostic/types";
import { reorderPinned, nudgePinned } from "@shared/agnostic/tracker";
import { AgPanel, AgSelector, PickField } from "./float";
import { NotePicker, noteItems } from "./pickers";
import { useToast } from "@/hooks/use-toast";
import { useAg, useAgMaybe } from "./hooks";
import { usePlayView } from "./viewMode";
import { LayoutView } from "./widgets";
import { LayoutEditor } from "./LayoutEditor";
import { ColorInput, RefPicker } from "./pickers";
import { LookButton } from "./look";
import { GuideButton } from "./AgGuide";
import { setTrackerPinnedCharacterNames, setTrackerPinnedUsernames } from "@/components/game/RollNotification";
import type { AgTokenBar } from "@shared/agnostic/types";
import { Pull } from "./Pull";
import { useCardStripScroll } from "./cardStripScroll";
import { currentShortfall } from "@/lib/viewportShortfall";

/** A roll as the campaign's roll feed carries it (newest first). */
export interface RollFeedLike { id?: string; userId?: string; username?: string; characterName?: string; text?: string; label?: string; total?: number | null; ts?: number; timestamp?: number; dieType?: string; historical?: boolean; breakdown?: string }

/** How many cards fit without scrolling. A sixth is what the scrolling is for. */
const FIT_CARDS = 5;
/**
 * Never shrink a card past this, however little room there is: show the
 * whole cards that fit and scroll for the rest, with a marker saying how
 * many more there are. Half size was too small to read on an iPad.
 */
const MIN_FIT = 0.7;
/** The row under the cards: "N more" and the GM's design button, 32px high. */
const FOOTER = 32 + 8;
/** The gap between cards, matching the `gap-2` the row is laid out with. */
const CARD_GAP = 8;
/** The `p-0.5` around the row, which eats into the room the cards have. */
const CARD_PAD = 4;

/**
 * How much to shrink the cards so FIT_CARDS of them fit in `room`.
 *
 * 1 when they already fit, this only ever shrinks, it never grows them past
 * the size the GM picked. It stops at MIN_FIT, because a card nobody can read
 * is worse than a scrollbar.
 */
export function trackerFit(room: number, biggest: number, cards = FIT_CARDS): number {
  if (!(biggest > 0) || !(room > 0)) return 1;
  // The gaps between the cards are a fixed 8px, they don't shrink with the
  // cards, so they come off the top before the rest is divided up.
  const forCards = room - CARD_GAP * (cards - 1);
  if (forCards <= 0) return MIN_FIT;
  return Math.max(MIN_FIT, Math.min(1, forCards / (biggest * cards)));
}

/**
 * How big the cards are drawn: the size the GM picked, shrunk if that
 * doesn't leave room for FIT_CARDS of them.
 *
 * The GM's size is part of how big a card is. It used to be multiplied in
 * after the fit was worked out, so anything over 100% ran past the room
 * that had just been measured. A screen that hasn't been measured yet
 * (`measured` false) fits nothing; a real one with no room left gets the
 * smallest they go, not full size.
 */
export function trackerScale(gmScale: number, room: number, biggest: number, measured: boolean): number {
  return gmScale * trackerFit(measured ? Math.max(1, room) : 0, biggest * gmScale);
}

/**
 * How many whole cards to show before the rest scroll.
 *
 * All of them if they fit. If they don't, the row under them is needed for
 * the "N more" marker (the GM always has it, for the design button), and
 * however many whole cards fit above that are shown, never less than one.
 */
export function cardsShown(count: number, card: number, base: number, gmButton: boolean): number {
  if (!(card > 0) || !(base > 0)) return count;
  const fit = (room: number) => Math.max(1, Math.floor((room + CARD_GAP + 0.5) / (card + CARD_GAP)));
  const withRow = fit(base - FOOTER);
  if (gmButton) return Math.min(count, withRow);
  return fit(base) >= count ? count : Math.min(count, withRow);
}

/** The screen, and what the device keeps off it, as numbers we can do sums with. */
function useScreenBox() {
  const read = () => {
    if (typeof window === "undefined") return { h: 0, w: 0, t: 0, r: 0, b: 0, l: 0 };
    const s = getComputedStyle(document.documentElement);
    const px = (name: string) => parseFloat(s.getPropertyValue(name)) || 0;
    // The screen as it really is. An iOS 26 home screen app often opens a
    // status bar short and only gets its full height after a trip out and
    // back, so measuring the page as it was fitted four cards on opening and
    // five after (viewportShortfall.ts). Counting the missing strip back in,
    // with the home indicator as iOS reports it, gives the same room either
    // way. The bottom inset also never lets the last card past the bottom of
    // the page as it is, short or not, where it would be cut off.
    const short = currentShortfall();
    const h = window.innerHeight;
    const b = Math.max(px("--sa-b-env"), short - 12);
    return { h: h ? h + short : 0, w: window.innerWidth, t: px("--sa-t"), r: px("--sa-r"), b, l: px("--sa-l") };
  };
  const [box, setBox] = useState(read);
  useEffect(() => {
    // A 0 is iOS mid-relaunch saying "not yet", not a size: keep the last
    // real one. Taking it meant no room to measure, so the cards were never
    // shrunk to fit and the party ran off the bottom of an iPad.
    const on = () => {
      const next = read();
      if (!next.h || !next.w) return;
      setBox((was) => (was.h === next.h && was.w === next.w && was.t === next.t && was.r === next.r && was.b === next.b && was.l === next.l ? was : next));
    };
    // And look again once it has settled, not only when the browser says the
    // size changed: coming back to the app is when it gets it wrong, and no
    // resize event is promised to follow and put it right.
    const timers: number[] = [];
    const settle = () => {
      on();
      requestAnimationFrame(on);
      timers.push(window.setTimeout(on, 300), window.setTimeout(on, 1000));
    };
    const visible = () => { if (document.visibilityState === "visible") settle(); };
    window.addEventListener("resize", on);
    window.addEventListener("orientationchange", settle);
    window.addEventListener("pageshow", settle);
    document.addEventListener("visibilitychange", visible);
    const ro = typeof ResizeObserver === "function" ? new ResizeObserver(on) : null;
    ro?.observe(document.documentElement);
    settle();
    return () => {
      window.removeEventListener("resize", on);
      window.removeEventListener("orientationchange", settle);
      window.removeEventListener("pageshow", settle);
      document.removeEventListener("visibilitychange", visible);
      ro?.disconnect();
      timers.forEach((t) => window.clearTimeout(t));
    };
  }, []);
  return box;
}

export function cardFor(settings: AgCampaignSettings, noteId: string, type: string): AgTrackerCard {
  const t = settings.tracker;
  const id = t.cardByNote[noteId] ?? t.cardByType[type];
  return t.cards.find((c) => c.id === id) ?? t.cards[0] ?? DEFAULT_TRACKER_CARD;
}

/** Safe to mount before Agnostic has connected: renders nothing until then. */
export function AgTracker(props: { rollFeed?: RollFeedLike[]; isMobile?: boolean; leftOffset?: number; rightInset?: number }) {
  return useAgMaybe() ? <AgTrackerInner {...props} /> : null;
}

function AgTrackerInner({ rollFeed = [], isMobile, leftOffset, rightInset = 0 }: { rollFeed?: RollFeedLike[]; isMobile?: boolean; leftOffset?: number; rightInset?: number }) {
  const { state, openNote, viewer, system, request } = useAg();
  const [designing, setDesigning] = useState(false);
  // Bindable in Settings > Keyboard shortcuts (GM).
  useKeybind("panel.playerTracker", () => setDesigning((d: boolean) => !d), !!viewer.isGM);
  const [history, setHistory] = useState<string | null>(null);
  const box = useScreenBox();
  // How many cards are scrolled out of sight, each way, so the row under
  // them can say so. Read off the cards themselves after every render and
  // every scroll, so cards of different sizes are counted right.
  const stripRef = useRef<HTMLDivElement>(null);
  const [hidden, setHidden] = useState({ before: 0, after: 0 });
  // Wheel, trackpad and finger scrolling, a card at a time, never the map
  // (see cardStripScroll). One card and its gap is worked out further down.
  const cardStep = useRef(0);
  const placement = state.settings?.tracker.placement;
  const bindStrip = useCardStripScroll(stripRef, placement === "left" || placement === "right", cardStep);
  const measureHidden = () => {
    const el = stripRef.current;
    if (!el) return;
    const down = el.dataset.vertical === "1";
    const r = el.getBoundingClientRect();
    let before = 0, after = 0;
    el.querySelectorAll<HTMLElement>("[data-tracker-slot]").forEach((c) => {
      const b = c.getBoundingClientRect();
      if (down ? b.bottom > r.bottom + 1 : b.right > r.right + 1) after++;
      else if (down ? b.top < r.top - 1 : b.left < r.left - 1) before++;
    });
    setHidden((h) => (h.before === before && h.after === after ? h : { before, after }));
  };
  useEffect(measureHidden);
  const [menu, setMenu] = useState<null | { id: string; x: number; y: number }>(null);
  // CA Agnostic: the tracker card keeps a roll history button.
  const ca = system === "ca-agnostic";
  const play = usePlayView();
  const settings = state.settings;
  // CA Agnostic: a character on the tracker shows its rolls in its card's dice tray,
  // so the corner roll popups skip it.
  const pinnedNames = ca ? (settings?.tracker.pinned ?? []).map((id) => state.notes.get(id)?.name).filter(Boolean).join("\u0001") : "";
  // …and whoever is playing one of those sheets. Their card already shows
  // their rolls, so the corner popup is just the same thing twice.
  const pinnedUsers = ca
    ? state.members
        .filter((m) => { const a = assignedNoteOf(settings, m.userId); return !!a && (settings?.tracker.pinned ?? []).includes(a); })
        .map((m) => m.name)
        .join("\u0001")
    : "";
  useEffect(() => {
    setTrackerPinnedCharacterNames(pinnedNames ? pinnedNames.split("\u0001") : []);
    return () => setTrackerPinnedCharacterNames([]);
  }, [pinnedNames]);
  useEffect(() => {
    setTrackerPinnedUsernames(pinnedUsers ? pinnedUsers.split("\u0001") : []);
    return () => setTrackerPinnedUsernames([]);
  }, [pinnedUsers]);
  if (!settings) return null;
  const t = settings.tracker;
  const notes = t.pinned.map((id) => state.notes.get(id)).filter(Boolean) as NonNullable<ReturnType<typeof state.notes.get>>[];
  // A card's rolls: rolled as that sheet, or by a player who owns it (newest first).
  const rollsOf = (n: AgNote) => rollFeed.filter((r) => r.characterName === n.name || (!!r.userId && n.ownerIds.includes(r.userId)));
  const lastRollOf = (n: AgNote) => {
    const r = rollsOf(n)[0];
    return r ? { label: r.text || r.label || "Roll", total: Number(r.total ?? 0), ts: r.ts ?? r.timestamp ?? Date.now() } : null;
  };
  const tray = t.diceTray !== false;
  /** A click on a card: the sheet if it's yours to open, its rolls if it isn't. */
  const press = (n: AgNote) => { if (n.trackerOnly) setHistory(n.id); else openNote(n.id); };
  const savePinned = (pinned: string[]) =>
    settings && request({ op: "settings.update", settings: { ...settings, tracker: { ...t, pinned } } }).catch(() => { /* the GM sees it snap back */ });
  /** Dragged one card onto another: put it there, and shuffle the rest along. */
  const movePinnedBefore = (fromId: string, toId: string) => void savePinned(reorderPinned(t.pinned, fromId, toId));
  const nudge = (id: string, d: -1 | 1) => void savePinned(nudgePinned(t.pinned, id, d));
  // Rolls slide out from the card toward the middle of the screen.
  const trayFrom: TraySide = t.placement === "bottom" ? "above" : t.placement === "left" ? "right" : t.placement === "right" ? "left" : "below";
  const vertical = t.placement === "left" || t.placement === "right";
  // Whatever the device keeps for its status bar and home indicator. The row
  // of cards has to start below the one and stop above the other, and how tall
  // it may get is measured from where it actually starts, not a guess, which
  // is how it ended up hanging off the bottom of an iPad.
  // Down the left the tracker hangs off the real, measured bottom of the map's
  // button column, which is already a screen position and so already carries
  // the status bar. Everywhere else the distance is ours and has to clear it.
  // But the tracker is drawn inside the page's header, which itself starts
  // below the status bar (Campaign.tsx), so placing it at that screen
  // position means taking the status bar back off. It wasn't, so on an
  // iPad the cards started a status bar lower than measured and the last
  // one ran off the bottom.
  const left = t.placement === "left";
  const top = left ? (leftOffset ?? 240) : t.placement === "right" ? 72 : 56;
  const topCss = left ? `calc(${top}px - var(--sa-t))` : `calc(${top}px + var(--sa-t))`;
  // How tall it may get is measured from where it actually starts, so the last
  // card stops above the home indicator instead of hanging off the bottom.
  // In px from the same measure as the card count once there is one, so the
  // two can't disagree: the page's own 100dvh is the short one on an iOS 26
  // home screen app that has just opened, and would cut off the last card.
  const measuredTall = vertical && box.h > 0 ? box.h - top - (left ? 0 : box.t) - 16 - box.b : 0;
  const tall = measuredTall > 0 ? `${measuredTall}px` : `calc(100dvh - ${top}px${left ? "" : " - var(--sa-t)"} - 16px - var(--sa-b))`;
  const wide = "calc(100vw - 32px - var(--sa-l) - var(--sa-r))";
  // Room for five cards, whatever the screen. A phone used to get a flat 80%
  // and everything else full size, so the same party filled a cover screen
  // and overran the big one, you had to scroll on the larger screen, which
  // is backwards. Now the cards are sized to the room there actually is:
  // shrunk to fit when they have to be, never grown past what the GM set, and
  // past a point it stops shrinking and scrolls instead.
  // The GM's design button sits in a row under the cards and takes room
  // too, and so does the "N more" marker when they don't all fit.
  const gmButton = viewer.isGM && !play;
  const measured = vertical ? box.h > 0 : box.w > 0;
  const base = (vertical
    ? box.h - top - (left ? 0 : box.t) - 16 - box.b
    : box.w - 32 - box.l - box.r) - CARD_PAD;
  const biggest = notes.reduce((m, n) => {
    const l = cardFor(settings, n.id, n.type).layout;
    return Math.max(m, vertical ? l.height : l.width);
  }, 0);
  const scale = trackerScale(t.scale || 1, base - (gmButton ? FOOTER : 0), biggest, measured);
  const shown = cardsShown(notes.length, biggest * scale, base, gmButton);
  // Only whole cards: when they don't all fit, the strip is cut to the
  // cards that do, rather than half a card hanging off the bottom.
  const overflow = measured && shown < notes.length;
  const stripLimit = overflow ? shown * biggest * scale + (shown - 1) * CARD_GAP + CARD_PAD : null;
  // "N more" only when the sums say they don't all fit. Going by what had
  // scrolled out of sight instead, a card that ran a fraction of a pixel
  // past an exact fit brought the marker up, the marker took a card's worth
  // of room, and that kept the last card out of sight for good. Four cards
  // or five on the same screen came down to how the page happened to load.
  const before = overflow ? hidden.before : 0;
  const after = overflow ? hidden.after : 0;
  const step = biggest * scale + CARD_GAP;
  cardStep.current = step;
  const scrollStrip = (to: "next" | "start") => {
    const el = stripRef.current;
    if (!el) return;
    if (to === "start") el.scrollTo({ top: 0, left: 0, behavior: "smooth" });
    else el.scrollBy(vertical ? { top: step, behavior: "smooth" } : { left: step, behavior: "smooth" });
  };
  const pos: React.CSSProperties =
    t.placement === "top" ? { top: topCss, left: "50%", transform: "translateX(-50%)", maxWidth: wide }
    : t.placement === "bottom" ? { bottom: `calc(${isMobile ? 132 : 104}px + var(--sa-b))`, left: "50%", transform: "translateX(-50%)", maxWidth: wide }
    : left ? { left: "calc(16px + var(--sa-l))", top: topCss, maxHeight: tall }
    // On phones the map's tool buttons run down the right edge: sit beside them, not on them.
    // …and on a desktop it sits left of the open side panel, never under it.
    : { right: `calc(${(isMobile ? 64 : 16) + rightInset}px + var(--sa-r))`, top: topCss, maxHeight: tall, maxWidth: isMobile ? "calc(100vw - 132px - var(--sa-l) - var(--sa-r))" : undefined };
  if (!notes.length && !viewer.isGM) return null;
  return (
    <>
      {/* Furniture down one edge, when it is down an edge: something
          centred on the screen can centre itself in what is left instead
          (see lib/screenFurniture). */}
      <div
        className="absolute z-30 pointer-events-none"
        style={pos}
        data-testid="ag-tracker"
        data-edge={t.placement === "left" ? "left" : t.placement === "right" ? "right" : undefined}
      >
        <div className={`flex ${vertical ? "flex-col items-start" : "flex-row items-center"} gap-2`}
          style={{ maxHeight: pos.maxHeight, maxWidth: pos.maxWidth }}>
        {/* The strip catches the pointer itself, gaps and all: if only the
            cards did, a scroll over the gap between two went to the map. */}
        <div ref={bindStrip} onScroll={measureHidden} data-vertical={vertical ? "1" : "0"} data-testid="ag-tracker-strip"
          className={`flex ${vertical ? "flex-col overflow-y-auto" : "flex-row overflow-x-auto"} overscroll-contain pointer-events-auto gap-2 no-scrollbar p-0.5 min-h-0 min-w-0`}
          style={vertical
            ? { maxHeight: stripLimit != null ? `${stripLimit}px` : pos.maxHeight }
            : { maxWidth: stripLimit != null ? `${stripLimit}px` : pos.maxWidth }}>
          {notes.map((n) => {
            const card = cardFor(settings, n.id, n.type);
            return (
              <TrackerSlot key={n.id} note={n} rolls={rollsOf(n)} tray={tray} side={trayFrom} accent={card.layout.border} onHistory={ca ? () => setHistory(n.id) : undefined}>
                <div
                  role="button"
                  tabIndex={0}
                  // Cards hold live controls (bars, buttons); only a click on the card itself opens the sheet.
                  // A card you only have because it's pinned here opens its rolls instead, that much is the
                  // table's to read, the sheet isn't.
                  onClick={(e) => { if (!(e.target as HTMLElement).closest("button, input, select, a")) press(n); }}
                  onKeyDown={(e) => { if (e.key === "Enter") press(n); }}
                  // The GM puts them in the order they want: drag one onto another to move it.
                  draggable={viewer.isGM && !play}
                  onDragStart={(e) => { e.dataTransfer.setData(DND_PINNED, n.id); e.dataTransfer.effectAllowed = "move"; }}
                  onDragOver={(e) => { if (e.dataTransfer.types.includes(DND_PINNED)) { e.preventDefault(); e.dataTransfer.dropEffect = "move"; } }}
                  onDrop={(e) => { const from = e.dataTransfer.getData(DND_PINNED); if (from) { e.preventDefault(); movePinnedBefore(from, n.id); } }}
                  onContextMenu={viewer.isGM ? (e) => { e.preventDefault(); setMenu({ id: n.id, x: e.clientX, y: e.clientY }); } : undefined}
                  className="shrink-0 text-left rounded-[10px] shadow-lg hover:brightness-110 transition cursor-pointer"
                  style={{ width: card.layout.width * scale }}
                  data-testid={`ag-tracker-card-${n.name}`}
                >
                  <LayoutView layout={card.layout} opts={{ noteId: n.id, lastRoll: lastRollOf(n), noTips: true }} maxWidth={card.layout.width * scale} />
                </div>
              </TrackerSlot>
            );
          })}
        </div>
        {(gmButton || after > 0 || before > 0) && (
          <div className={`flex ${vertical ? "flex-row" : "flex-col"} items-center gap-2 shrink-0 pointer-events-auto`}>
            {/* Says there are more, and how many, and takes you to them.
                At the end of the list it takes you back to the top. */}
            {after > 0 ? (
              <button type="button" onClick={() => scrollStrip("next")}
                className="h-8 px-3 rounded-full bg-stone-900/90 border border-amber-500/80 text-amber-200 text-xs font-semibold inline-flex items-center gap-1 shadow-lg"
                title="Show the next card" data-testid="ag-tracker-more">
                {vertical ? <ChevronDown className="h-4 w-4" /> : <ChevronRight className="h-4 w-4" />}
                {after} more
              </button>
            ) : before > 0 ? (
              <button type="button" onClick={() => scrollStrip("start")}
                className="h-8 px-3 rounded-full bg-stone-900/90 border border-stone-600 text-stone-300 text-xs inline-flex items-center gap-1 shadow-lg"
                title="Back to the first card" data-testid="ag-tracker-back">
                {vertical ? <ChevronUp className="h-4 w-4" /> : <ChevronLeft className="h-4 w-4" />}
                Back to top
              </button>
            ) : null}
            {gmButton && (
              <button type="button" onClick={() => setDesigning(true)} className="shrink-0 h-8 w-8 grid place-items-center rounded-full bg-stone-900/80 border border-stone-700 text-stone-400 hover:text-amber-300" title="Design the player tracker" data-testid="ag-tracker-design"><Settings2 className="h-4 w-4" /></button>
            )}
          </div>
        )}
        </div>
      </div>
      {menu && (() => {
        const n = state.notes.get(menu.id);
        const first = t.pinned[0] === menu.id, last = t.pinned[t.pinned.length - 1] === menu.id;
        return (
          <MenuAt at={menu} title={n?.name || "Untitled"} testId="ag-tracker-menu" onClose={() => setMenu(null)} items={[
            { icon: <ExternalLink className="h-4 w-4" />, label: "Open the sheet", run: () => openNote(menu.id), testId: "open" },
            { icon: <Dices className="h-4 w-4" />, label: "Roll history", run: () => setHistory(menu.id), testId: "history" },
            "sep",
            ...(first ? [] : [{ icon: <ArrowUp className="h-4 w-4" />, label: "Move it earlier", run: () => nudge(menu.id, -1), testId: "earlier" } as MenuItem]),
            ...(last ? [] : [{ icon: <ArrowDown className="h-4 w-4" />, label: "Move it later", run: () => nudge(menu.id, 1), testId: "later" } as MenuItem]),
            { icon: <Settings2 className="h-4 w-4" />, label: "Design the player tracker…", run: () => setDesigning(true), testId: "design" },
            { icon: <X className="h-4 w-4" />, label: "Take it off the tracker", danger: true, run: () => void savePinned(t.pinned.filter((x) => x !== menu.id)), testId: "unpin" },
          ]} />
        );
      })()}
      {designing && <TrackerDesigner onClose={() => setDesigning(false)} />}
      {history && <RollHistory notes={notes} rollsOf={rollsOf} first={history} onClose={() => setHistory(null)} />}
    </>
  );
}

/** Every recent roll by the sheets on the player tracker, with its working; filter by sheet. */
function RollHistory({ notes, rollsOf, onClose, first }: { notes: AgNote[]; rollsOf: (n: AgNote) => RollFeedLike[]; onClose: () => void; first?: string | null }) {
  const [only, setOnly] = useState<string | null>(first ?? null);
  const rows = useMemo(() => {
    const seen = new Set<string>();
    const out: Array<{ r: RollFeedLike; who: AgNote }> = [];
    for (const n of notes) for (const r of rollsOf(n)) {
      const k = r.id ?? `${r.ts}-${r.total}-${r.text}`;
      if (seen.has(k)) continue;
      seen.add(k);
      out.push({ r, who: n });
    }
    return out.sort((a, b) => (b.r.ts ?? b.r.timestamp ?? 0) - (a.r.ts ?? a.r.timestamp ?? 0));
  }, [notes, rollsOf]);
  const shown = only ? rows.filter((x) => x.who.id === only) : rows;
  return (
    <AgPanel title={<span className="inline-flex items-center gap-1.5"><Dices className="h-4 w-4 text-amber-400" />Roll history</span>} onClose={onClose} width={420} height={520} testId="ag-roll-history">
      <div className="flex flex-wrap gap-1">
        <button type="button" onClick={() => setOnly(null)} className={`h-7 px-2.5 rounded-full border text-[11px] ${!only ? "border-amber-500 text-amber-200" : "border-stone-700 text-stone-400"}`}>Everyone</button>
        {notes.map((n) => <button key={n.id} type="button" onClick={() => setOnly(n.id)} className={`h-7 px-2.5 rounded-full border text-[11px] ${only === n.id ? "border-amber-500 text-amber-200" : "border-stone-700 text-stone-400"}`}>{n.name || "Untitled"}</button>)}
      </div>
      <div className="space-y-1.5">
        {shown.slice(0, 60).map(({ r, who }, i) => <RollRow key={(r.id ?? "") + i} r={r} who={only ? null : who.name} />)}
        {!shown.length && <div className="text-xs text-stone-500">No rolls yet.</div>}
      </div>
    </AgPanel>
  );
}

const timeOf = (r: RollFeedLike) => { const t = r.ts ?? r.timestamp; return t ? new Date(t).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }) : ""; };

/** One roll: what, by whom, its working and its total. */
function RollRow({ r, who, color = "#d4a24c" }: { r: RollFeedLike; who?: string | null; color?: string }) {
  return (
    <div className="rounded-md border border-stone-800 bg-stone-950/60 px-2 py-1.5" data-testid="ag-roll-row">
      <div className="flex items-center gap-2 text-xs">
        <span className="flex-1 min-w-0 truncate text-stone-200">{who && <span className="text-stone-500">{who} · </span>}{r.text || r.label || "Roll"}</span>
        <span className="text-[10px] text-stone-600 shrink-0">{timeOf(r)}</span>
        {r.total !== null && r.total !== undefined && <span className="font-mono font-bold text-sm shrink-0" style={{ color }}>{r.total}</span>}
      </div>
      {r.breakdown && <div className="mt-0.5 font-mono text-[10.5px] leading-snug text-stone-400 break-words" data-testid="ag-roll-working">{r.breakdown}</div>}
    </div>
  );
}

// --------------------------------------------------------------------------- dice tray
// The player tracker is where rolls land: each new roll slides out from its
// card, tumbles for a beat, settles on the total, then tucks away again.
// Hover the card to peek at the last one; click it for the recent rolls.
type TraySide = "below" | "above" | "left" | "right";
const TRAY_W = 150, TRAY_H = 62, REVEAL_MS = 3200;
/** Beside a card (tracker on the left / right) the tray is narrower. */
const TRAY_SIDE_W = 112;

/**
 * What the dice in a roll can show: "1d6" → 16, "2d6 + 3" → 212 (the dice,
 * before what's added). Read off the roll's working; falls back to its die type.
 */
export function tumbleRange(r: Pick<RollFeedLike, "breakdown" | "dieType" | "text">): [number, number] {
  const src = String(r.breakdown ?? "").split(/\s\((?:advantage|disadvantage)/)[0];
  let lo = 0, hi = 0;
  for (const m of Array.from(src.matchAll(/(\d+)d(\d+)(?:k[hl](\d+))?/g))) {
    const n = Number(m[3] ?? m[1]), sides = Number(m[2]);
    if (n > 0 && sides > 0) { lo += n; hi += n * sides; }
  }
  if (hi > 0) return [lo, hi];
  const faces = parseInt(String(r.dieType ?? "").replace(/^d/i, ""), 10);
  if (faces > 0) return [1, faces];
  const m = /(\d*)d(\d+)/.exec(String(r.text ?? ""));
  if (m) { const n = Number(m[1] || 1), sides = Number(m[2]); return [n, n * sides]; }
  return [1, 20];
}

function TrackerSlot({ note, rolls, tray, side, accent, children, onHistory }: { note: AgNote; rolls: RollFeedLike[]; tray: boolean; side: TraySide; accent?: string; children: React.ReactNode; onHistory?: () => void }) {
  const latest = rolls[0];
  const key = (r?: RollFeedLike) => (r ? r.id ?? `${r.ts}-${r.total}-${r.text ?? r.label}` : undefined);
  const lastSeen = useRef<string | undefined>(key(latest));
  const [shown, setShown] = useState(false);
  const [rolling, setRolling] = useState<number | null>(null);
  const [history, setHistory] = useState(false);
  const hover = useRef(false);
  const timers = useRef<Array<ReturnType<typeof setTimeout> | ReturnType<typeof setInterval>>>([]);
  const clear = () => { timers.current.forEach((x) => { clearTimeout(x as any); clearInterval(x as any); }); timers.current = []; };
  useEffect(() => () => clear(), []);
  useEffect(() => {
    const k = key(latest);
    if (!latest || k === lastSeen.current) return;
    lastSeen.current = k;
    if (latest.historical || !tray) return;
    clear();
    setShown(true);
    // Tumble only through numbers the dice could show (a d6 never flashes a 7), then settle on the real total.
    const [lo, hi] = tumbleRange(latest);
    const face = () => lo + Math.floor(Math.random() * (hi - lo + 1));
    if (latest.total !== null && latest.total !== undefined) {
      setRolling(face());
      timers.current.push(setInterval(() => setRolling(face()), 80));
      timers.current.push(setTimeout(() => { clear(); setRolling(null); timers.current.push(setTimeout(() => { if (!hover.current) setShown(false); }, REVEAL_MS - 1000)); }, 1000));
    } else {
      timers.current.push(setTimeout(() => { if (!hover.current) setShown(false); }, REVEAL_MS));
    }
  }, [key(latest)]); // eslint-disable-line react-hooks/exhaustive-deps
  const color = accent && /^#|^rgb/.test(accent) ? accent : "#d4a24c";
  const open = tray && !!latest && (shown || history);
  // Stacks like a floating panel: a tray that opens (or is pressed) comes above
  // the open sheets; pressing a sheet brings that sheet back above it.
  const trayKey = `ag-dice-tray:${note.id}`;
  const [trayZ, setTrayZ] = useState(40);
  useLayoutEffect(() => { if (open) setTrayZ(bringFloatingPanelToFront(trayKey, undefined, true)); }, [open, key(latest)]); // eslint-disable-line react-hooks/exhaustive-deps
  // The tray is drawn over everything, placed beside the card, so the
  // tracker's scrolling strip can never cut it off.
  const slotRef = useRef<HTMLDivElement>(null);
  const [rect, setRect] = useState<DOMRect | null>(null);
  useLayoutEffect(() => {
    if (!open) return;
    const measure = () => { if (slotRef.current) setRect(slotRef.current.getBoundingClientRect()); };
    measure();
    window.addEventListener("resize", measure);
    window.addEventListener("scroll", measure, true);
    return () => { window.removeEventListener("resize", measure); window.removeEventListener("scroll", measure, true); };
  }, [open]);
  const sideways = side === "left" || side === "right";
  const trayW = sideways ? TRAY_SIDE_W : TRAY_W;
  const GAP = 6;
  const trayPos: React.CSSProperties = !rect ? { left: -9999, top: -9999 }
    : side === "below" ? { left: rect.left + rect.width / 2, top: rect.bottom + GAP, transform: "translateX(-50%)" }
    : side === "above" ? { left: rect.left + rect.width / 2, top: rect.top - GAP, transform: "translate(-50%, -100%)" }
    : side === "right" ? { left: rect.right + GAP, top: rect.top + rect.height / 2, transform: "translateY(-50%)" }
    : { left: rect.left - GAP, top: rect.top + rect.height / 2, transform: "translate(-100%, -50%)" };
  const hidden = side === "below" ? "translateY(-12px)" : side === "above" ? "translateY(12px)" : side === "right" ? "translateX(-12px)" : "translateX(12px)";
  return (
    <div ref={slotRef} data-tracker-slot className="relative shrink-0 pointer-events-auto"
      onMouseEnter={() => { hover.current = true; if (latest) setShown(true); }}
      onMouseLeave={() => { hover.current = false; if (rolling === null) timers.current.push(setTimeout(() => setShown(false), 400)); }}>
      {children}
      {/* Roll history, inside the card's corner. */}
      {onHistory && (
        <button type="button" onClick={(e) => { e.stopPropagation(); onHistory(); }} className="absolute top-0.5 right-0.5 z-[2] h-4 w-4 grid place-items-center rounded bg-black/50 text-stone-400 hover:text-amber-300 hover:bg-black/80" title="Roll history" data-testid={`ag-tracker-history-${note.name}`}>
          <Dices className="h-3 w-3" />
        </button>
      )}
      {tray && latest && createPortal(
        <div className="fixed" style={{ ...trayPos, zIndex: trayZ, pointerEvents: open ? "auto" : "none" }} data-panel-key={trayKey}
          onPointerDown={() => setTrayZ(bringFloatingPanelToFront(trayKey))}
          onMouseEnter={() => { hover.current = true; }} onMouseLeave={() => { hover.current = false; if (rolling === null) timers.current.push(setTimeout(() => setShown(false), 400)); }}>
          <button type="button" onClick={(e) => { e.stopPropagation(); setHistory(true); }}
            className="rounded-lg border shadow-lg flex flex-col items-center justify-center px-1.5 py-1 transition-all duration-300 ease-out"
            style={{ width: trayW, minHeight: sideways ? TRAY_H - 6 : TRAY_H, background: "rgba(19,20,28,0.95)", borderColor: color, opacity: open ? 1 : 0, transform: open ? "none" : hidden, boxShadow: rolling !== null ? `0 0 12px 2px color-mix(in srgb, ${color} 55%, transparent)` : undefined }}
            title="Recent rolls" data-testid={`ag-dice-tray-${note.name}`}>
            <span className="text-[10px] text-stone-300 truncate max-w-full leading-tight">{latest.text || latest.label || "Roll"}</span>
            <span className={`text-xl font-bold leading-tight ${rolling !== null ? "animate-pulse" : ""}`} style={{ color }}>{rolling ?? latest.total ?? ""}</span>
          </button>
        </div>,
        document.body,
      )}
      {history && (
        <AgPanel title={<span className="inline-flex items-center gap-1.5"><Dices className="h-4 w-4 text-amber-400" />{note.name || "Sheet"}, recent rolls</span>} onClose={() => setHistory(false)} width={320} height={360} testId="ag-dice-history">
          <div className="space-y-1">
            {/* Roll history and chat are where a roll's working shows (not the tray or the popup). */}
            {rolls.slice(0, 30).map((r, i) => <RollRow key={key(r) ?? i} r={r} color={color} />)}
            {!rolls.length && <div className="text-xs text-stone-500">No rolls yet.</div>}
          </div>
        </AgPanel>
      )}
    </div>
  );
}

export function TrackerDesigner({ onClose }: { onClose: () => void }) {
  const { state, request } = useAg();
  const { toast } = useToast();
  const settings = state.settings!;
  const t = settings.tracker;
  const [cardId, setCardId] = useState(t.cards[0]?.id ?? "default");
  const card = t.cards.find((c) => c.id === cardId) ?? t.cards[0];
  const sheets = [...Array.from(state.notes.values())].filter((n) => !n.isTemplate);
  const [previewId, setPreviewId] = useState(t.pinned[0] ?? sheets[0]?.id ?? "");
  const [adding, setAdding] = useState(false);
  const types = useMemo(() => [...Array.from(new Set(sheets.map((n) => n.type)))], [sheets.length]); // eslint-disable-line react-hooks/exhaustive-deps

  const save = (next: AgCampaignSettings["tracker"]) =>
    request({ op: "settings.update", settings: { ...settings, tracker: next } }).catch((e) => toast({ title: "Couldn't save", description: e.message, variant: "destructive" }));
  const updateCard = (patch: Partial<AgTrackerCard>) => save({ ...t, cards: t.cards.map((c) => (c.id === card.id ? { ...c, ...patch } : c)) });
  const newCard = (from?: AgTrackerCard) => {
    const id = Math.random().toString(36).slice(2, 8);
    const c: AgTrackerCard = from ? { ...from, id, name: `${from.name} copy`, layout: JSON.parse(JSON.stringify(from.layout)) } : { id, name: "New card", layout: { width: 180, height: 76, background: "rgba(28,25,23,0.92)", border: "#57534e", radius: 10, items: [] } };
    save({ ...t, cards: [...t.cards, c] });
    setCardId(id);
  };
  const movePinned = (i: number, d: number) => {
    const p = [...t.pinned];
    const j = i + d;
    if (j < 0 || j >= p.length) return;
    [p[i], p[j]] = [p[j], p[i]];
    save({ ...t, pinned: p });
  };

  return (
    <AgPanel title={<span className="inline-flex items-center gap-1">Player tracker <GuideButton compact topic="tracker" /></span>} onClose={onClose} width={780} height={760} testId="ag-tracker-designer">
        <div className="space-y-4 text-stone-200 text-sm">
          <div className="flex flex-wrap items-center gap-3">
            <label className="inline-flex items-center gap-1.5 text-xs">Where
              <select value={t.placement} onChange={(e) => save({ ...t, placement: e.target.value as any })} className="h-8 bg-stone-950 border border-stone-700 rounded px-1" data-testid="ag-tracker-placement">
                <option value="top">Top</option><option value="left">Left</option><option value="right">Right</option><option value="bottom">Bottom</option>
              </select>
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs">Size
              <Pull label="Size" min={0.5} max={1.8} step={0.05} value={t.scale} onChange={(n) => save({ ...t, scale: n })} className="w-32" />
              <span className="w-8 text-stone-400">{Math.round(t.scale * 100)}%</span>
            </label>
            <label className="inline-flex items-center gap-1.5 text-xs" title="Each new roll slides out from its card for a moment, like a dice tray">
              <input type="checkbox" checked={t.diceTray !== false} onChange={(e) => save({ ...t, diceTray: e.target.checked })} data-testid="ag-tracker-dicetray" />
              Dice tray (show rolls as they land)
            </label>
          </div>

          <section className="space-y-1.5">
            <div className="text-xs uppercase tracking-wide text-amber-400/90">Shown in the player tracker</div>
            {t.pinned.map((id, i) => {
              const n = state.notes.get(id);
              return (
                <div key={id} className="flex items-center gap-2 rounded border border-stone-800 bg-stone-950/60 px-2 py-1">
                  <span className="flex-1 truncate">{n?.name ?? "(deleted)"}</span>
                  <div className="w-36"><PickField value={t.cardByNote[id] ?? ""} items={t.cards.map((c) => ({ id: c.id, name: c.name, icon: <LayoutTemplate className="h-4 w-4" />, sub: `${c.layout.items.length} items` }))} noneLabel="Card: by kind" placeholder="Card: by kind" title={`Card for ${n?.name ?? "this sheet"}`} onChange={(cid) => { const m = { ...t.cardByNote }; if (cid) m[id] = cid; else delete m[id]; save({ ...t, cardByNote: m }); }} /></div>
                  <button type="button" onClick={() => movePinned(i, -1)} className="h-7 w-7 grid place-items-center text-stone-400"><ArrowUp className="h-3.5 w-3.5" /></button>
                  <button type="button" onClick={() => movePinned(i, 1)} className="h-7 w-7 grid place-items-center text-stone-400"><ArrowDown className="h-3.5 w-3.5" /></button>
                  <button type="button" onClick={() => save({ ...t, pinned: t.pinned.filter((x) => x !== id) })} className="h-7 w-7 grid place-items-center text-stone-500 hover:text-red-400"><X className="h-3.5 w-3.5" /></button>
                </div>
              );
            })}
            <button type="button" onClick={() => setAdding(true)} className="h-8 px-2.5 rounded bg-stone-800 hover:bg-stone-700 text-xs inline-flex items-center gap-1" data-testid="ag-tracker-add"><Plus className="h-3.5 w-3.5" /> Add sheets…</button>
            {adding && <AgSelector title="Add to the player tracker" keepOpen items={noteItems(sheets.filter((n) => !t.pinned.includes(n.id)))} onPick={(id) => save({ ...t, pinned: [...t.pinned, id] })} onClose={() => setAdding(false)} hint="Click each sheet to add it; this window stays open." emptyText="Every sheet is already in the player tracker." testId="ag-tracker-add-selector" />}
          </section>

          <section className="space-y-1.5">
            <div className="text-xs uppercase tracking-wide text-amber-400/90">Card designs</div>
            <div className="flex flex-wrap gap-1">
              {t.cards.map((c) => <button key={c.id} type="button" onClick={() => setCardId(c.id)} className={`h-8 px-2.5 rounded text-xs ${c.id === card?.id ? "bg-amber-600 text-white" : "bg-stone-800 text-stone-300"}`}>{c.name}</button>)}
              <button type="button" onClick={() => newCard()} className="h-8 px-2 rounded bg-stone-800 text-xs inline-flex items-center gap-1"><Plus className="h-3.5 w-3.5" /> New</button>
            </div>
            {card && (
              <div className="space-y-2">
                <div className="flex flex-wrap items-center gap-1.5">
                  <input key={card.id} defaultValue={card.name} onBlur={(e) => e.target.value !== card.name && updateCard({ name: e.target.value })} className="h-8 w-40 bg-stone-950 border border-stone-700 rounded px-2 text-sm" />
                  <button type="button" onClick={() => newCard(card)} className="h-8 px-2 rounded bg-stone-800 text-xs inline-flex items-center gap-1"><Copy className="h-3.5 w-3.5" /> Duplicate</button>
                  {t.cards.length > 1 && <button type="button" onClick={() => { save({ ...t, cards: t.cards.filter((c) => c.id !== card.id) }); setCardId(t.cards[0].id); }} className="h-8 px-2 rounded text-xs text-red-300 hover:bg-red-950 inline-flex items-center gap-1"><Trash2 className="h-3.5 w-3.5" /> Delete</button>}
                  <span className="text-xs text-stone-400 ml-auto">Used for</span>
                  {types.map((ty) => {
                    const on = (t.cardByType[ty] ?? t.cards[0]?.id) === card.id;
                    return <button key={ty} type="button" onClick={() => save({ ...t, cardByType: { ...t.cardByType, [ty]: card.id } })} className={`h-7 px-2 rounded-full border text-[11px] ${on ? "border-amber-500 text-amber-200" : "border-stone-700 text-stone-400"}`}>{agTypeLabel(ty)}</button>;
                  })}
                </div>
                <div className="flex items-center gap-1.5 text-xs text-stone-400">Preview with
                  <div className="w-44"><NotePicker value={previewId} onChange={(id) => id && setPreviewId(id)} notes={sheets} title="Preview with which sheet?" /></div>
                </div>
                {!previewId && <div className="text-[11px] text-stone-500">No sheets yet, so values show as blank. You can still design the card.</div>}
                <LayoutEditor key={card.id} layout={card.layout} allowLastRoll opts={{ noteId: previewId, lastRoll: { label: "Attack", total: 17, ts: Date.now() } }} maxWidth={560}
                  onChange={(layout, final) => { if (final) updateCard({ layout }); }} />
                <div className="text-[10px] text-stone-500">Bars and values pick fields by key (e.g. <span className="font-mono">hp</span>), so one card works for every sheet that has them. Players only ever see values their permissions allow.</div>
              </div>
            )}
          </section>

          <TokenBarDefaults previewId={previewId} types={types} />
        </div>
    </AgPanel>
  );
}

/** Default battlemap bars per kind of sheet (a sheet can override in its Settings). */
function TokenBarDefaults({ previewId, types }: { previewId: string; types: string[] }) {
  const { state, request } = useAg();
  const settings = state.settings!;
  const kinds = [...Array.from(new Set([...types, ...Object.keys(settings.tokenBarsByType)]))];
  const save = (type: string, bars: AgTokenBar[]) =>
    request({ op: "settings.update", settings: { ...settings, tokenBarsByType: { ...settings.tokenBarsByType, [type]: bars } } });
  return (
    <section className="space-y-1.5">
      <div className="text-xs uppercase tracking-wide text-amber-400/90">Bars on battlemap tokens (by kind)</div>
      {kinds.map((ty) => {
        const bars = settings.tokenBarsByType[ty] ?? [];
        return (
          <div key={ty} className="rounded border border-stone-800 p-1.5 space-y-1">
            <div className="text-xs text-stone-300">{agTypeLabel(ty)}</div>
            {bars.map((b, i) => (
              <div key={b.id} className="flex flex-wrap items-center gap-1.5">
                {previewId ? <div className="w-32"><RefPicker noteId={previewId} value={b.value} onChange={(value) => save(ty, bars.map((x, j) => (j === i ? { ...x, value } : x)))} /></div>
                  : <input defaultValue={b.value} onBlur={(e) => save(ty, bars.map((x, j) => (j === i ? { ...x, value: e.target.value } : x)))} className="h-7 w-28 bg-stone-950 border border-stone-700 rounded px-1 text-xs" />}
                <span className="text-[11px] text-stone-500">of</span>
                {previewId ? <div className="w-32"><RefPicker noteId={previewId} value={b.max} placeholder="(no max)" onChange={(max) => save(ty, bars.map((x, j) => (j === i ? { ...x, max } : x)))} /></div>
                  : <input defaultValue={b.max ?? ""} onBlur={(e) => save(ty, bars.map((x, j) => (j === i ? { ...x, max: e.target.value || undefined } : x)))} className="h-7 w-28 bg-stone-950 border border-stone-700 rounded px-1 text-xs" />}
                <ColorInput value={b.color} onChange={(color) => save(ty, bars.map((x, j) => (j === i ? { ...x, color } : x)))} />
                <label className="text-[11px] inline-flex items-center gap-1"><input type="checkbox" className="accent-amber-500" checked={!!b.showNumbers} onChange={(e) => save(ty, bars.map((x, j) => (j === i ? { ...x, showNumbers: e.target.checked } : x)))} />numbers</label>
                <LookButton look={b.look} onChange={(look) => save(ty, bars.map((x, j) => (j === i ? { ...x, look } : x)))} kind="tokenBar" title="Bar look: thickness, width, colours, style" />
                <button type="button" onClick={() => save(ty, bars.filter((_, j) => j !== i))} className="h-7 w-7 grid place-items-center text-stone-500 hover:text-red-400"><X className="h-3.5 w-3.5" /></button>
              </div>
            ))}
            <button type="button" onClick={() => save(ty, [...bars, { id: Math.random().toString(36).slice(2, 8), value: "hp", max: "hp_max", color: "#16a34a" }])} className="h-7 px-2 rounded bg-stone-800 text-[11px] inline-flex items-center gap-1"><Plus className="h-3 w-3" /> Bar</button>
          </div>
        );
      })}
      <div className="text-[10px] text-stone-500">Any sheet placed on the map shows these bars, linked to its live values.</div>
    </section>
  );
}
