import * as React from "react";
import { createPortal } from "react-dom";
import { X, GripHorizontal, Minus, Maximize2, Minimize2 } from "lucide-react";
import { cn } from "@/lib/utils";
import { useCompactPanelsEnabled, useCompactPanelScale } from "@/lib/panelScale";

// --- Shared stacking source of truth ----------------------------------------
// A single module-level counter guarantees that whenever ANY floating panel
// opens (or is interacted with) it can acquire a z-index strictly above every
// other currently-open panel, WITHOUT the call site having to wire anything
// up. Call sites may still pass `panelKey` / `zIndex` / `onBringToFront`; those
// keep working and feed into this same counter, so the two systems never drift.
let sharedZCounter = 10600;
const sharedZRegistry: Record<string, number> = {};

// --- Raising a panel from outside -------------------------------------------
// Pressing a sheet puts its open editor underneath, which is what should
// happen. Getting the editor back is the job of the control that opened it:
// pressing "health" again brings that editor forward rather than doing
// nothing because the panel is, as far as the sheet knows, already open.
// A panel keeps its z in a ref and re-applies it on every render, so one
// raised from outside has to be told, or it snaps back on its next render.
const zListeners: Record<string, Set<(z: number) => void>> = {};

function setPanelZ(panelKey: string, z: number) {
  sharedZRegistry[panelKey] = z;
  if (typeof document !== "undefined") {
    const safeKey =
      typeof CSS !== "undefined" && typeof CSS.escape === "function"
        ? CSS.escape(panelKey)
        : panelKey.replace(/"/g, '\\"');
    const el = document.querySelector(`[data-panel-key="${safeKey}"]`) as HTMLElement | null;
    if (el) el.style.zIndex = String(z);
  }
  zListeners[panelKey]?.forEach((fn) => fn(z));
}

export function subscribeFloatingPanelZ(panelKey: string | undefined, fn: (z: number) => void): () => void {
  if (!panelKey) return () => {};
  (zListeners[panelKey] ??= new Set()).add(fn);
  return () => { zListeners[panelKey]?.delete(fn); };
}

// Acquire the next-highest z-index and (optionally) record/apply it for a panel.
// `baseline` lets a panel that was given an explicit high zIndex (e.g. a
// quick-search panel at 20000) push the counter above that value so subsequent
// panels still open above it.
export function isFloatingPanelOnTop(panelKey?: string): boolean {
  return !!panelKey && sharedZRegistry[panelKey] === sharedZCounter;
}

// --- Shared "is anything fullscreen" source of truth ------------------------
// Any panel maximized via the fullscreen button (character sheets, item
// dialogs, etc.) covers everything below its z-index, INCLUDING the
// top-of-screen pinned-player roll tracker. Consumers elsewhere (e.g. a
// fallback roll notification) need to know this without each wiring up
// their own tracking - same module-level-counter-plus-subscribers shape as
// the z-index counter above.
let fullscreenPanelCount = 0;
const fullscreenListeners = new Set<() => void>();

/**
 * The uniform scale that lets a panel of `size` (opened `top` px below the
 * top edge) fit inside the current viewport - never above 1. Used by panels
 * that must keep an exact logical size on every device (e.g. a sheet opening
 * at its template's saved size): on a smaller screen the whole panel shrinks
 * evenly instead of being cropped or re-flowed into a different shape.
 */
export function viewportFitScale(size: { width: number; height: number }, top = 16): number {
  if (typeof window === "undefined" || !size.width || !size.height) return 1;
  const s = Math.min(1, (window.innerWidth - 16) / size.width, (window.innerHeight - top - 8) / size.height);
  return Math.max(0.35, s);
}

/**
 * Phones, either way up: every floating panel opens full-screen there. Width
 * alone missed a phone turned sideways (844 wide but only ~390 tall). Bigger,
 * squarer touch screens - an unfolded foldable, a tablet - keep floating panels.
 *
 * A size of 0 is not an answer. iOS drops a home-screen app that has been in
 * the background and relaunches it, and for a frame or two of that the
 * window reads 0 wide. This used to take that as "phone", and since it is
 * read the moment the app loads and nothing came along to correct it, an
 * iPad went on opening every sheet full-screen until the app was closed and
 * opened again. useIsMobile (hooks/use-mobile) had the same fix already.
 */
function readPhone(prev: boolean): boolean {
  if (typeof window === "undefined") return prev;
  // Nor is anything read while the app is out of sight. iPadOS resizes an
  // app it has sent to the background (for the app switcher's snapshot), and
  // a size taken then is what had sheets opening full screen every time the
  // app came back to the front.
  if (typeof document !== "undefined" && document.visibilityState === "hidden") return prev;
  const w = window.innerWidth, h = window.innerHeight;
  if (!w || !h) return prev;
  if (w < 768) return true;
  const touch = typeof window.matchMedia === "function" && window.matchMedia("(pointer: coarse)").matches;
  return touch && Math.min(w, h) < 600;
}

const phoneListeners = new Set<() => void>();
let phoneNow = readPhone(false);

export function isPhoneScreen(): boolean {
  return readPhone(phoneNow);
}

function recheck() {
  const next = readPhone(phoneNow);
  if (next === phoneNow) return;
  phoneNow = next;
  phoneListeners.forEach((l) => l());
}

if (typeof window !== "undefined") {
  // Look again once things have settled, not only when the browser says the
  // size changed: coming back to the app is exactly when it gets it wrong,
  // and no resize event is promised to follow and put it right.
  const settle = () => {
    recheck();
    requestAnimationFrame(recheck);
    window.setTimeout(recheck, 300);
    window.setTimeout(recheck, 1000);
  };
  window.addEventListener("resize", recheck);
  window.addEventListener("orientationchange", settle);
  window.addEventListener("pageshow", settle);
  window.addEventListener("focus", settle);
  document.addEventListener("visibilitychange", () => { if (document.visibilityState === "visible") settle(); });
  settle();
}

/** isPhoneScreen, kept current as the screen rotates or resizes. */
export function usePhoneScreen(): boolean {
  return React.useSyncExternalStore(
    // Looked at afresh whenever a window opens, so a sheet opened just
    // after coming back to the app goes by the screen as it is now.
    (l) => { phoneListeners.add(l); recheck(); return () => { phoneListeners.delete(l); }; },
    () => phoneNow,
    () => false,
  );
}

export function isAnyPanelFullscreen(): boolean {
  return fullscreenPanelCount > 0;
}

export function useAnyPanelFullscreen(): boolean {
  const [, forceUpdate] = React.useState(0);
  React.useEffect(() => {
    const listener = () => forceUpdate((n) => n + 1);
    fullscreenListeners.add(listener);
    return () => { fullscreenListeners.delete(listener); };
  }, []);
  return fullscreenPanelCount > 0;
}

export function bringFloatingPanelToFront(panelKey?: string, baseline?: number, force = false): number {
  // Already the topmost panel and nothing (baseline) demands a higher slot:
  // return the existing z instead of bumping the counter. This keeps repeated
  // clicks inside the focused panel from churning the shared counter (which
  // made every open Radix overlay's fixed z stale and caused visible
  // stacking flicker while editing). `force` (used on panel OPEN) always bumps
  // so a freshly opened panel is strictly above everything, never tied with a
  // stale registry slot.
  if (!force && panelKey && sharedZRegistry[panelKey] === sharedZCounter && (baseline ?? 0) <= sharedZCounter) {
    return sharedZCounter;
  }
  sharedZCounter = Math.max(sharedZCounter, baseline ?? 0) + 1;
  const z = sharedZCounter;
  if (panelKey) {
    setPanelZ(panelKey, z);
  }
  return z;
}

export function getFloatingPanelZ(panelKey?: string): number | undefined {
  return panelKey ? sharedZRegistry[panelKey] : undefined;
}

// Hook for non-FloatingPanel overlays (Radix dialogs, alert-dialogs, sheets,
// popovers, dropdown/context menus, selects, tooltips, hover-cards, menubars,
// etc.) to acquire a z-index from the SAME shared counter the moment they open.
// Floating panels bump that counter every time they're focused, so any fixed
// z-index can eventually be climbed past, making an overlay open BEHIND a
// panel. Drawing from the shared counter guarantees "whatever opens last sits
// on top of every currently-open floating panel".
//
// IMPORTANT: We use useLayoutEffect (not useState lazy-init) so the z-index is
// acquired at the moment the component actually mounts/becomes visible, not at
// the time it was first added to the React tree.  Radix unmounts and remounts
// overlay content when open→true, so useLayoutEffect fires at exactly the right
// moment.  Because useLayoutEffect runs synchronously before the browser paints,
// the re-render triggered by setZ completes before anything is drawn, no flash.
// This fixes overlays (e.g. the per-row delete-quantity AlertDialog) that are
// mounted long before the user opens them and would otherwise hold a stale,
// lower-than-current z-index.
export function useTopLayerZIndex(): number {
  const [z, setZ] = React.useState(0);
  React.useLayoutEffect(() => {
    setZ(bringFloatingPanelToFront());
  }, []);
  return z;
}

// Ref-callback variant for Radix popper content (Select/Popover/Dropdown/etc).
// The wrapper COMPONENT for these mounts as soon as its parent renders (the
// portal just renders null while closed), so a hook that acquires z at
// component mount grabs a slot BEFORE e.g. the containing dialog does, the
// popper then opens permanently BEHIND the dialog. This acquires z when the
// actual DOM node appears (each open), via the same once-per-node dataset
// guard the dialogs use, and composes the forwarded ref. An explicit zIndex
// set through the style prop wins (we skip if one is already present).
export function useTopLayerZRef<T extends HTMLElement>(
  forwardedRef: React.ForwardedRef<T>,
): (el: T | null) => void {
  return React.useCallback(
    (el: T | null) => {
      if (el && el.dataset.zAcquired !== "1") {
        el.dataset.zAcquired = "1";
        if (!el.style.zIndex) {
          el.style.zIndex = String(bringFloatingPanelToFront());
        }
      }
      if (typeof forwardedRef === "function") forwardedRef(el);
      else if (forwardedRef) forwardedRef.current = el;
    },
    [forwardedRef],
  );
}

// Wrapper <div> for hand-rolled (non-Radix) modal/confirmation overlays that
// would otherwise hardcode a z-index. It draws from the SAME shared counter the
// floating panels use, so it always opens above every currently-open panel.
// Mount it only when the overlay is open (the hook acquires its z on mount).
// Any z-* class passed via className is ignored in favor of the acquired value;
// pass positioning/background classes (e.g. "fixed inset-0 ... bg-black/70").
interface TopLayerOverlayProps extends React.HTMLAttributes<HTMLDivElement> {
  children: React.ReactNode;
}

export const TopLayerOverlay = React.forwardRef<HTMLDivElement, TopLayerOverlayProps>(
  function TopLayerOverlay({ children, style, ...props }, ref) {
    const z = useTopLayerZIndex();
    return (
      <div ref={ref} style={{ zIndex: z || undefined, ...style }} {...props}>
        {children}
      </div>
    );
  },
);

interface FloatingPanelProps {
  open: boolean;
  onClose: () => void;
  title?: React.ReactNode;
  /**
   * Fires on a double-click of the title text specifically (not the rest of
   * the header, which still double-click-minimizes as usual). Ignored while
   * the panel is minimized - a double-click there restores it instead, same
   * as anywhere else on the header.
   */
  onTitleDoubleClick?: () => void;
  children: React.ReactNode;
  defaultPosition?: { x: number; y: number };
  defaultSize?: { width: number; height: number };
  minWidth?: number;
  minHeight?: number;
  className?: string;
  zIndex?: number;
  onBringToFront?: () => void;
  panelKey?: string;
  /**
   * When true (desktop only), the panel sizes its height to fit its content
   * instead of stretching to the provided defaultSize.height. The bottom edge
   * then sits right after the content (so the bottom gap matches the content's
   * own padding). Auto-fitting stops once the user manually resizes the panel.
   */
  fitContent?: boolean;
  /**
   * Only relevant together with `fitContent`. The one-time fit-and-lock is
   * performed while this is true (e.g. while the designated tab is showing), so
   * the single locked size matches that tab. Defaults to true.
   */
  fitContentActive?: boolean;
  /**
   * Called once, right after the one-time fit-to-content measurement locks the
   * panel size (and just before the panel is revealed). Lets the caller react
   * to the lock, e.g. switch the displayed tab back after measuring a taller
   * one. Fires synchronously within the layout phase, so a state update here is
   * flushed before paint (no flash).
   */
  onFitLocked?: () => void;
  /**
   * Fires once, when a drag finishes, with the panel's new position. Lets a
   * caller persist "where I last put this" (e.g. per-character-sheet
   * localStorage) without the panel itself knowing anything about storage.
   * Not fired for the position shifts fitContent/clampPosition make on their
   * own (e.g. re-clamping after a resize) - only an actual user drag.
   */
  onPositionChange?: (pos: { x: number; y: number }) => void;
  /**
   * Fires once, when the user finishes resizing the panel, with its new size.
   * Lets a caller persist a size (e.g. a sheet template's default window size).
   */
  onSizeChange?: (size: { width: number; height: number }) => void;
  /**
   * When provided, the panel's width is imperatively kept in sync with this
   * value on every change (unless the user has manually resized the panel)
   * instead of only being read once from defaultSize at mount. Lets a caller
   * grow/shrink the panel - e.g. to dock a notes pane alongside its content -
   * without changing `key` and forcing a remount, which unmounts and
   * remounts the whole panel (a visible flash of it closing and reopening).
   */
  width?: number;
  /**
   * Disables the width-changing resize handles (e/w edges, and the
   * horizontal component of the corner handles - corners degrade to
   * vertical-only) while true. Height resize still works normally. For a
   * panel using `width` to dock a side pane on demand (see above): a manual
   * width resize permanently stops that sync (`width` is only ever applied
   * "unless the user has manually resized the panel"), so resizing before
   * the pane exists silently breaks the dock/undock sizing forever after -
   * pass true while the pane is closed, false once it's open, so a user can
   * only resize width at a point where doing so can't corrupt that sync.
   */
  lockWidthResize?: boolean;
  /**
   * Whether the panel shows resize handles at all. Defaults to true.
   * Character and item sheets pass false - since the notes-workspace
   * rework, resizing those has only caused layout issues (fitContent
   * fighting a manual size, content overflowing a shrunk panel), and
   * resizing is meant to stay available only on the notes panels.
   */
  resizable?: boolean;
  /**
   * Fires whenever the panel's own fullscreen state changes. Lets a caller
   * whose children size themselves against a fixed pixel width (fitContent's
   * "how wide do I want to be" hint, e.g. the character sheet's panel-width
   * wrapper) switch that wrapper to fill 100% while fullscreen instead of
   * staying pinned to its normal fixed width - otherwise the panel itself
   * grows to the full screen but its content doesn't, leaving a bare gap.
   */
  onFullscreenChange?: (isFullscreen: boolean) => void;
  /**
   * Keep `defaultSize` as the panel's exact logical size on every device and,
   * when it doesn't fit the screen (tablets, unfolded phones), scale the whole
   * panel down evenly to fit (see viewportFitScale) - so it looks exactly as it
   * does on a large monitor, just smaller. Re-fits when the viewport changes.
   */
  fitToViewport?: boolean;
}

export const FloatingPanel = React.memo(function FloatingPanel({
  open,
  onClose,
  title,
  onTitleDoubleClick,
  children,
  defaultPosition,
  defaultSize,
  minWidth = 400,
  minHeight = 400,
  className,
  zIndex = 10500,
  onBringToFront,
  panelKey,
  fitContent,
  fitContentActive,
  onFitLocked,
  width,
  lockWidthResize,
  resizable = true,
  onPositionChange,
  onSizeChange,
  onFullscreenChange,
  fitToViewport,
}: FloatingPanelProps) {
  const isMobile = usePhoneScreen();

  if (!open) return null;

  if (isMobile) {
    return (
      <MobileFloatingPanel
        onClose={onClose}
        title={title}
        onTitleDoubleClick={onTitleDoubleClick}
        className={className}
        zIndex={zIndex}
        panelKey={panelKey}
        onFullscreenChange={onFullscreenChange}
      >
        {children}
      </MobileFloatingPanel>
    );
  }

  return <DesktopFloatingPanel
    open={open}
    onClose={onClose}
    title={title}
    onTitleDoubleClick={onTitleDoubleClick}
    defaultPosition={defaultPosition}
    defaultSize={defaultSize}
    minWidth={minWidth}
    minHeight={minHeight}
    className={className}
    zIndex={zIndex}
    onBringToFront={onBringToFront}
    panelKey={panelKey}
    fitContent={fitContent}
    fitContentActive={fitContentActive}
    onFitLocked={onFitLocked}
    width={width}
    lockWidthResize={lockWidthResize}
    resizable={resizable}
    onPositionChange={onPositionChange}
    onSizeChange={onSizeChange}
    onFullscreenChange={onFullscreenChange}
    fitToViewport={fitToViewport}
  >
    {children}
  </DesktopFloatingPanel>;
});

// Mobile full-screen panel. On open (mount) it acquires the next-highest
// z-index from the SAME shared counter the desktop panels use, so a newly
// opened panel ALWAYS sits above every already-open panel, previously the
// mobile branch used only the static zIndex prop, which made new panels open
// BEHIND panels that had already been raised past that value.
const MobileFloatingPanel = React.memo(function MobileFloatingPanel({
  onClose,
  title,
  onTitleDoubleClick,
  children,
  className,
  zIndex = 10500,
  panelKey,
  onFullscreenChange,
}: {
  onClose: () => void;
  title?: React.ReactNode;
  onTitleDoubleClick?: () => void;
  children: React.ReactNode;
  className?: string;
  zIndex?: number;
  panelKey?: string;
  onFullscreenChange?: (isFullscreen: boolean) => void;
}) {
  const [z, setZ] = React.useState(() => Math.max(zIndex, 10500));
  React.useLayoutEffect(() => {
    setZ(bringFloatingPanelToFront(panelKey, Math.max(zIndex, 10500), true));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // This panel is ALWAYS full-screen (fixed inset-0, below) - there is no
  // toggle. A caller whose content sizes itself against a fixed pixel width
  // (see onFullscreenChange's doc comment) needs to know that up front, not
  // just when some fullscreen button is pressed that doesn't exist here.
  React.useEffect(() => {
    onFullscreenChange?.(true);
    return () => onFullscreenChange?.(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  // Portalled like the desktop panel: opened from inside a transformed or clipped parent (the hotbar,
  // a sheet's block), "fixed inset-0" would otherwise fill that parent instead of the screen.
  return createPortal(
    <div
      className={cn(
        "fixed inset-0 bg-stone-900 flex flex-col",
        className
      )}
      style={{
        zIndex: z,
        // Full screen means full screen: the compact-panels shrink is for desktop-style windows.
        paddingTop: "env(safe-area-inset-top)",
        paddingBottom: "env(safe-area-inset-bottom)",
        paddingLeft: "env(safe-area-inset-left)",
        paddingRight: "env(safe-area-inset-right)",
      }}
      data-testid="floating-panel"
      data-floating-panel
      data-panel-key={panelKey}
    >
      <div className="flex items-center justify-between bg-stone-800 border-b border-stone-700 px-4 py-3 [@media(max-height:500px)]:py-1 shrink-0">
        <div className="flex items-center gap-2 text-amber-500 font-display text-lg truncate min-w-0 pr-4">
          <span
            className="truncate"
            data-panel-title
            onDoubleClick={onTitleDoubleClick}
          >
            {title}
          </span>
        </div>
        <button
          onClick={onClose}
          className="p-2 rounded hover:bg-stone-700 transition-colors text-stone-400 hover:text-stone-200 shrink-0"
          data-testid="floating-panel-close"
        >
          <X className="h-6 w-6" />
        </button>
      </div>

      <div
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden overscroll-contain"
        data-panel-content
        style={{ WebkitOverflowScrolling: 'touch' } as React.CSSProperties}
      >
        {children}
      </div>
    </div>,
    document.body,
  );
});

const DesktopFloatingPanel = React.memo(function DesktopFloatingPanel({
  open,
  onClose,
  title,
  onTitleDoubleClick,
  children,
  defaultPosition,
  defaultSize,
  minWidth = 400,
  minHeight = 400,
  className,
  zIndex = 10500,
  onBringToFront,
  panelKey,
  fitContent,
  fitContentActive,
  onFitLocked,
  width,
  lockWidthResize,
  resizable = true,
  onPositionChange,
  onSizeChange,
  onFullscreenChange,
  fitToViewport,
}: FloatingPanelProps) {
  const panelRef = React.useRef<HTMLDivElement>(null);
  const contentElRef = React.useRef<HTMLDivElement>(null);
  const contentInnerRef = React.useRef<HTMLDivElement>(null);
  const userResizedRef = React.useRef(false);
  const fitLockedRef = React.useRef(false);
  // fitToContent used to lock on the very first successful measurement, which
  // often ran before async tab data (character queries, custom field/wound
  // lists, species lookups) had landed, producing a locked-in height that
  // didn't fit the fully-loaded sheet. Now every measurement (re)starts a
  // short "gone quiet" timer, and only the final one (after which nothing
  // else resized `inner` for a beat) actually locks the size.
  const fitSettleTimerRef = React.useRef<ReturnType<typeof setTimeout> | null>(null);

  const [, forceRender] = React.useState(0);
  const [isFullscreen, setIsFullscreen] = React.useState(false);
  const [isMinimized, setIsMinimized] = React.useState(false);

  // Per-device "compact floating panels" preference (see lib/panelScale) -
  // a plain visual scale-down, not a re-layout, so content keeps its exact
  // current format at a smaller size. Skipped while fullscreen, which is
  // its own explicit "fill the whole screen" request.
  const compactPanels = useCompactPanelsEnabled();
  const compactScale = useCompactPanelScale();

  const computedDefaultSize = React.useMemo(() => {
    if (defaultSize) return defaultSize;
    const height = typeof window !== "undefined" ? window.innerHeight * 0.8 : 600;
    return { width: 680, height };
  }, [defaultSize]);

  // fitToViewport: shrink evenly so the exact logical size fits this screen.
  // Fitted at open, and again whenever the viewport changes (rotation, fold).
  const [fitScale, setFitScale] = React.useState(() =>
    fitToViewport ? viewportFitScale(computedDefaultSize, defaultPosition?.y ?? 16) : 1);
  React.useEffect(() => {
    if (!fitToViewport) return;
    const onResize = () => setFitScale(viewportFitScale(sizeRef.current, defaultPosition?.y ?? 16));
    window.addEventListener("resize", onResize);
    return () => window.removeEventListener("resize", onResize);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [fitToViewport]);
  const scale = isFullscreen ? 1 : Math.min(compactPanels ? compactScale : 1, fitScale);

  const initialPos = React.useMemo(() => {
    if (defaultPosition) return { ...defaultPosition };
    const vw = typeof window !== "undefined" ? window.innerWidth : 1200;
    const vh = typeof window !== "undefined" ? window.innerHeight : 800;
    // Center against the panel's VISUAL (scaled) footprint, not its logical
    // size, so a shrunk panel doesn't look off-center by roughly half of
    // what got trimmed off.
    return {
      x: Math.max(20, (vw - computedDefaultSize.width * scale) / 2),
      y: Math.max(20, (vh - computedDefaultSize.height * scale) / 2),
    };
  }, [defaultPosition, computedDefaultSize, scale]);

  const posRef = React.useRef<{ x: number; y: number }>({ ...initialPos });
  const sizeRef = React.useRef({ ...computedDefaultSize });
  const isDraggingRef = React.useRef(false);
  const isResizingRef = React.useRef<string | null>(null);
  const dragStartRef = React.useRef({ x: 0, y: 0, posX: 0, posY: 0 });
  const resizeStartRef = React.useRef({ x: 0, y: 0, width: 0, height: 0, posX: 0, posY: 0 });
  const rafRef = React.useRef<number | null>(null);
  const savedPanelStateRef = React.useRef<{ position: { x: number; y: number }; size: { width: number; height: number } } | null>(null);
  const zIndexRef = React.useRef(zIndex);

  // Report this panel's fullscreen state into the shared registry so other UI
  // (e.g. a fallback roll notification) knows something is covering the screen.
  React.useEffect(() => {
    if (!isFullscreen) return;
    fullscreenPanelCount++;
    fullscreenListeners.forEach((l) => l());
    return () => {
      fullscreenPanelCount = Math.max(0, fullscreenPanelCount - 1);
      fullscreenListeners.forEach((l) => l());
    };
  }, [isFullscreen]);
  // For fitContent panels we render hidden until the one-time fit-to-content
  // has locked the size, so the user never sees the default size flash to the
  // fitted size. Panels that aren't waiting on a fit reveal immediately.
  const [fitRevealed, setFitRevealed] = React.useState(false);

  const applyZIndex = React.useCallback(() => {
    const el = panelRef.current;
    if (!el) return;
    const current = parseInt(el.style.zIndex || '0', 10);
    const target = isFullscreen ? Math.max(zIndexRef.current, 10500) : zIndexRef.current;
    if (current < target) {
      el.style.zIndex = String(target);
    }
  }, [isFullscreen]);

  // Acquire the next-highest z-index from the single shared counter and apply
  // it directly. This is what guarantees "rise to top" regardless of whether
  // the call site wired up panelKey / onBringToFront.
  const acquireTopZ = React.useCallback((force = false) => {
    const z = bringFloatingPanelToFront(panelKey, zIndexRef.current, force);
    zIndexRef.current = z;
    const el = panelRef.current;
    if (el) el.style.zIndex = String(isFullscreen ? Math.max(z, 10500) : z);
  }, [panelKey, isFullscreen]);

  // Raised by the control that opened it rather than by a press on the panel
  // itself: keep the ref in step, or the next re-render snaps it back down.
  React.useEffect(() => subscribeFloatingPanelZ(panelKey, (z) => {
    zIndexRef.current = z;
    const el = panelRef.current;
    if (el) el.style.zIndex = String(isFullscreen ? Math.max(z, 10500) : z);
  }), [panelKey, isFullscreen]);

  React.useLayoutEffect(() => {
    zIndexRef.current = Math.max(zIndexRef.current, zIndex);
    applyZIndex();
  }, [zIndex, applyZIndex]);

  // On open (mount), always rise above every other currently-open panel.
  // useLayoutEffect fires before the browser paints, preventing the one-frame
  // z-index mismatch that caused panels to briefly appear behind overlays.
  React.useLayoutEffect(() => {
    acquireTopZ(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const applyTransform = React.useCallback(() => {
    const el = panelRef.current;
    if (!el) return;
    // translate() runs in the parent's (unscaled) coordinate space, and
    // scale() is anchored at transform-origin 0 0 (the panel's own visual
    // top-left) - so appending the scale here doesn't shift where the panel
    // ends up, it only changes how big it renders from that same point.
    el.style.transform = `translate(${posRef.current.x}px, ${posRef.current.y}px) scale(${scale})`;
  }, [scale]);

  const applySize = React.useCallback(() => {
    const el = panelRef.current;
    if (!el) return;
    const s = sizeRef.current;
    el.style.width = `${s.width}px`;
    el.style.height = `${s.height}px`;
  }, []);

  const clampPosition = React.useCallback((x: number, y: number, width: number, _height: number) => {
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const minVisible = 100;
    return {
      x: Math.max(-width + minVisible, Math.min(vw - minVisible, x)),
      y: Math.max(0, Math.min(vh - 40, y)),
    };
  }, []);

  // Fit the panel's height to its content, then lock it once things go quiet
  // so the size never changes again after that (no per-tab resizing). The
  // fit only runs while `fitContentActive` is true (e.g. while the
  // designated tab is showing), so the single locked size matches that tab.
  // Ignored after a manual resize.
  //
  // Locking used to happen on the very first successful measurement, but
  // that measurement often lands before async tab content, character
  // queries, custom-field/wound lists, species lookups, has actually
  // rendered, producing a locked-in height that was too small for the fully
  // loaded sheet. Every measurement now (re)arms a short "gone quiet" timer;
  // only the one after which nothing resizes `inner` again for a beat
  // actually locks, so the fit reflects the settled content.
  const fitToContent = React.useCallback(() => {
    if (!fitContent || fitLockedRef.current || userResizedRef.current || isFullscreen || isMinimized) return;
    if (fitContentActive === false) return;
    const inner = contentInnerRef.current;
    const el = panelRef.current;
    if (!inner || !el) return;
    const sh = inner.scrollHeight;
    if (sh <= 0) return;
    const HEADER = 44; // non-minimized header height
    const EXTRA = 6;   // a few px of slack so content is never clipped
    const desired = HEADER + sh + 2 + EXTRA; // +2 for top/bottom borders
    const maxH = window.innerHeight - 24;
    const newH = Math.max(minHeight, Math.min(desired, maxH));
    sizeRef.current = { ...sizeRef.current, height: newH };
    applySize();
    const p = clampPosition(posRef.current.x, posRef.current.y, sizeRef.current.width, newH);
    posRef.current.x = p.x;
    posRef.current.y = p.y;
    applyTransform();

    if (fitSettleTimerRef.current) clearTimeout(fitSettleTimerRef.current);
    fitSettleTimerRef.current = setTimeout(() => {
      fitSettleTimerRef.current = null;
      fitLockedRef.current = true; // lock, never resize again
      onFitLocked?.(); // let caller react before reveal (e.g. switch tab back)
      setFitRevealed(true); // size is final; safe to show the panel
    }, 120);
  }, [fitContent, fitContentActive, isFullscreen, isMinimized, minHeight, applySize, applyTransform, clampPosition, onFitLocked]);

  // Whether this panel should stay hidden until the fit locks. Mirrors the
  // guards in fitToContent so panels that won't fit (no fitContent, inactive
  // tab, fullscreen/minimized, or already manually resized) reveal at once.
  const waitingForFit =
    !!fitContent && fitContentActive !== false && !isFullscreen && !isMinimized && !userResizedRef.current;

  // Reveal immediately when we are not waiting on a fit; otherwise keep a short
  // safety timer so the panel can never stay invisible if a measurement never
  // resolves (the common case reveals pre-paint via fitToContent's lock).
  // Longer than fitToContent's own 120ms settle delay so it doesn't fire
  // mid-settle and reveal a still-resizing panel. Opening a character sheet
  // from the hotbar was visibly held up by this pair of timers (350ms/900ms
  // originally) waiting out every async query's own resize before showing
  // anything at all - both are tuned down to the shortest delay that still
  // reliably beats a normal render/query-settle cycle.
  React.useEffect(() => {
    if (fitRevealed) return;
    if (!waitingForFit) {
      setFitRevealed(true);
      return;
    }
    const t = setTimeout(() => setFitRevealed(true), 400);
    return () => clearTimeout(t);
  }, [fitRevealed, waitingForFit]);

  React.useLayoutEffect(() => {
    if (!fitContent || fitLockedRef.current) return;
    const inner = contentInnerRef.current;
    if (!inner) return;
    fitToContent();
    if (fitLockedRef.current) return;
    const ro = new ResizeObserver(() => {
      fitToContent();
      if (fitLockedRef.current) ro.disconnect();
    });
    ro.observe(inner);
    return () => {
      ro.disconnect();
      if (fitSettleTimerRef.current) {
        clearTimeout(fitSettleTimerRef.current);
        fitSettleTimerRef.current = null;
      }
    };
  }, [fitContent, fitContentActive, fitToContent]);

  React.useLayoutEffect(() => {
    const el = panelRef.current;
    if (el && !el.style.zIndex) {
      el.style.zIndex = String(isFullscreen ? Math.max(zIndexRef.current, 10500) : zIndexRef.current);
    }
    applyTransform();
    applyZIndex();
  }, [isFullscreen, isMinimized, applyZIndex, applyTransform]);

  // Keep the panel's width in sync with the `width` prop, in place, instead
  // of only reading it once from defaultSize at mount - lets a caller grow
  // the panel (e.g. to dock a side pane) without remounting it. Skipped once
  // the user has manually dragged a resize handle, and while fullscreen
  // (which already forces the width to the viewport).
  React.useLayoutEffect(() => {
    if (width === undefined || userResizedRef.current || isFullscreen) return;
    if (sizeRef.current.width === width) return;
    sizeRef.current = { ...sizeRef.current, width };
    applySize();
    const p = clampPosition(posRef.current.x, posRef.current.y, sizeRef.current.width, sizeRef.current.height);
    posRef.current.x = p.x;
    posRef.current.y = p.y;
    applyTransform();
  }, [width, isFullscreen, applySize, applyTransform, clampPosition]);

  const handleDragStart = React.useCallback((e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-no-drag]')) return;
    e.preventDefault();
    isDraggingRef.current = true;
    dragStartRef.current = { x: e.clientX, y: e.clientY, posX: posRef.current.x, posY: posRef.current.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    const el = panelRef.current;
    if (el) {
      el.classList.add('cursor-grabbing');
      el.style.willChange = 'transform';
      const content = el.querySelector('[data-panel-content]') as HTMLElement;
      if (content) content.style.pointerEvents = 'none';
    }
  }, []);

  const handleDragMove = React.useCallback((e: React.PointerEvent) => {
    if (!isDraggingRef.current) return;
    const dx = e.clientX - dragStartRef.current.x;
    const dy = e.clientY - dragStartRef.current.y;
    const s = sizeRef.current;
    const newPos = clampPosition(
      dragStartRef.current.posX + dx,
      dragStartRef.current.posY + dy,
      s.width,
      s.height
    );
    posRef.current.x = newPos.x;
    posRef.current.y = newPos.y;
    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        applyTransform();
      });
    }
  }, [clampPosition, applyTransform]);

  const handleDragEnd = React.useCallback((e: React.PointerEvent) => {
    if (!isDraggingRef.current) return;
    isDraggingRef.current = false;
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch {}
    const el = panelRef.current;
    if (el) {
      el.classList.remove('cursor-grabbing');
      el.style.willChange = '';
      const content = el.querySelector('[data-panel-content]') as HTMLElement;
      if (content) content.style.pointerEvents = '';
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    applyTransform();
    onPositionChange?.({ ...posRef.current });
  }, [applyTransform, onPositionChange]);

  const handleResizeStart = React.useCallback((e: React.PointerEvent, direction: string) => {
    // Strip the width-changing components (e/w) while locked - a pure e/w
    // handle then does nothing at all, and a corner degrades to
    // vertical-only. See the `lockWidthResize` prop doc for why.
    const dir = lockWidthResize ? direction.replace(/[ew]/g, '') : direction;
    if (!dir) return;
    e.preventDefault();
    e.stopPropagation();
    userResizedRef.current = true;
    isResizingRef.current = dir;
    resizeStartRef.current = {
      x: e.clientX, y: e.clientY,
      width: sizeRef.current.width, height: sizeRef.current.height,
      posX: posRef.current.x, posY: posRef.current.y,
    };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
    const el = panelRef.current;
    if (el) {
      el.style.willChange = 'transform, width, height';
      const content = el.querySelector('[data-panel-content]') as HTMLElement;
      if (content) content.style.pointerEvents = 'none';
    }
  }, [lockWidthResize]);

  const handleResizeMove = React.useCallback((e: React.PointerEvent) => {
    const dir = isResizingRef.current;
    if (!dir) return;
    const dx = e.clientX - resizeStartRef.current.x;
    const dy = e.clientY - resizeStartRef.current.y;
    // Position deltas stay in raw screen px (translate runs unscaled - see
    // applyTransform), but width/height are the panel's LOGICAL (pre-scale)
    // size, so a screen-px drag has to be divided by scale for the visual
    // edge to track the cursor 1:1 instead of lagging behind it.
    const dxSize = dx / scale;
    const dySize = dy / scale;
    let newWidth = resizeStartRef.current.width;
    let newHeight = resizeStartRef.current.height;
    let newX = resizeStartRef.current.posX;
    let newY = resizeStartRef.current.posY;

    if (dir.includes('e')) newWidth = Math.max(minWidth, resizeStartRef.current.width + dxSize);
    if (dir.includes('w')) {
      const pw = resizeStartRef.current.width - dxSize;
      if (pw >= minWidth) { newWidth = pw; newX = resizeStartRef.current.posX + dx; }
    }
    if (dir.includes('s')) newHeight = Math.max(minHeight, resizeStartRef.current.height + dySize);
    if (dir.includes('n')) {
      const ph = resizeStartRef.current.height - dySize;
      if (ph >= minHeight) { newHeight = ph; newY = resizeStartRef.current.posY + dy; }
    }

    sizeRef.current = { width: newWidth, height: newHeight };
    const clamped = clampPosition(newX, newY, newWidth, newHeight);
    posRef.current.x = clamped.x;
    posRef.current.y = clamped.y;

    if (rafRef.current === null) {
      rafRef.current = requestAnimationFrame(() => {
        rafRef.current = null;
        applyTransform();
        applySize();
      });
    }
  }, [minWidth, minHeight, clampPosition, applyTransform, applySize, scale]);

  const handleResizeEnd = React.useCallback((e: React.PointerEvent) => {
    if (!isResizingRef.current) return;
    isResizingRef.current = null;
    try { (e.target as HTMLElement).releasePointerCapture(e.pointerId); } catch {}
    const el = panelRef.current;
    if (el) {
      el.style.willChange = '';
      const content = el.querySelector('[data-panel-content]') as HTMLElement;
      if (content) content.style.pointerEvents = '';
    }
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    applyTransform();
    applySize();
    onSizeChange?.({ width: sizeRef.current.width, height: sizeRef.current.height });
    setTimeout(() => forceRender((n) => n + 1), 50);
  }, [applyTransform, applySize, onSizeChange]);

  const toggleMinimize = React.useCallback(() => {
    setIsMinimized((prev) => !prev);
  }, []);

  const toggleFullscreen = React.useCallback(() => {
    setIsFullscreen((prev) => {
      if (prev) {
        if (savedPanelStateRef.current) {
          const sp = savedPanelStateRef.current;
          posRef.current.x = sp.position.x;
          posRef.current.y = sp.position.y;
          sizeRef.current = { ...sp.size };
        }
        onFullscreenChange?.(false);
        return false;
      } else {
        savedPanelStateRef.current = { position: { ...posRef.current }, size: { ...sizeRef.current } };
        posRef.current.x = 0; posRef.current.y = 0;
        sizeRef.current = { width: window.innerWidth, height: window.innerHeight };
        setIsMinimized(false);
        onFullscreenChange?.(true);
        return true;
      }
    });
  }, [onFullscreenChange]);

  // A single handler on the header (rather than a second one on the title
  // span relying on stopPropagation to keep it from also reaching this one)
  // - checks what was actually double-clicked. Editing the title takes over
  // only while expanded; minimized always restores, from the title or
  // anywhere else on the header, same as before.
  const handleDoubleClick = React.useCallback((e: React.MouseEvent) => {
    const hitTitle = (e.target as HTMLElement).closest('[data-panel-title]');
    if (hitTitle && onTitleDoubleClick && !isMinimized) {
      onTitleDoubleClick();
      return;
    }
    toggleMinimize();
  }, [toggleMinimize, onTitleDoubleClick, isMinimized]);

  React.useEffect(() => {
    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    };
  }, []);

  // NOTE: no stopPropagation here, swallowing pointerdown broke Radix's
  // document-level outside-press detection, so open dropdowns/popovers never
  // dismissed when clicking into a panel and were left z-fighting with it
  // (visible as random flicker/glitches while editing). Instead we tag the
  // native event so an ANCESTOR panel (portals bubble through the React tree)
  // doesn't also raise itself above the panel the user actually clicked.
  const handleBringToFront = React.useCallback((e: React.PointerEvent | React.MouseEvent) => {
    // Only raise for genuine presses on THIS panel's own surface. Events from
    // portaled overlays declared in our children (Radix dialogs, selects,
    // popovers, nested panels) bubble here through the React tree even though
    // their DOM lives elsewhere, raising on those made the panel leapfrog
    // ABOVE its own open dialog/dropdown ("everything opens behind the panel").
    const el = panelRef.current;
    if (!el || !el.contains(e.target as Node)) return;
    const native = e.nativeEvent as any;
    if (native.__floatingPanelHandled) return;
    native.__floatingPanelHandled = true;
    acquireTopZ();
    onBringToFront?.();
  }, [acquireTopZ, onBringToFront]);

  if (!open) return null;

  const resizeHandleBase = "absolute bg-transparent hover:bg-amber-500/30 transition-colors";
  const cornerSize = 12;
  const edgeThickness = 6;
  /**
   * The left and right edges are thinner than the top and bottom.
   *
   * A scrollbar lives just inside the right edge and is about a dozen pixels
   * wide, so a six-pixel grab strip over it meant reaching for the scrollbar
   * and starting a resize instead, every time, because the scrollbar is
   * where your hand goes. Three pixels is enough to find deliberately and
   * thin enough that the scrollbar wins by default.
   *
   * The corner takes up the slack: bigger than the others, and marked, so
   * resizing is still something you can do without aiming.
   */
  const sideThickness = 3;
  const grabCorner = 20;
  const headerHeight = isMinimized ? 28 : 44;
  const minimizedMaxWidth = 120;
  const s = sizeRef.current;
  const hidePreFit = waitingForFit && !fitRevealed;

  const panelContent = (
    <>
      <div
        ref={panelRef}
        className={cn(
          "fixed bg-stone-900 border border-stone-700 rounded-lg shadow-2xl flex flex-col overflow-hidden",
          className
        )}
        style={{
          left: 0,
          top: 0,
          width: isMinimized ? minimizedMaxWidth : (isFullscreen ? window.innerWidth : s.width),
          height: isMinimized ? headerHeight : (isFullscreen ? window.innerHeight : s.height),
          backfaceVisibility: 'hidden' as const,
          visibility: hidePreFit ? 'hidden' : undefined,
          transformOrigin: '0 0',
        }}
        data-testid="floating-panel"
        data-floating-panel
        data-panel-key={panelKey}
        onPointerDown={handleBringToFront}
        onClick={(e) => e.stopPropagation()}
        onPointerUp={(e) => e.stopPropagation()}
      >
      <div
        className={cn(
          "flex items-center justify-between bg-stone-800 border-b border-stone-700 cursor-grab select-none shrink-0",
          isMinimized ? "px-1.5 py-0.5 gap-0.5" : "px-4 py-2",
        )}
        onPointerDown={handleDragStart}
        onPointerMove={handleDragMove}
        onPointerUp={handleDragEnd}
        onPointerCancel={handleDragEnd}
        onDoubleClick={handleDoubleClick}
        data-testid="floating-panel-header"
        style={{ touchAction: 'none' }}
      >
        <div className={cn(
          "flex items-center text-amber-500 font-display truncate min-w-0",
          isMinimized ? "gap-0.5 text-xs pr-0.5" : "gap-2 text-lg pr-4"
        )}>
          {!isMinimized && <GripHorizontal className="h-4 w-4 text-stone-500 shrink-0" />}
          <span className="truncate" data-panel-title>
            {title}
          </span>
        </div>
        <div className={cn("flex items-center shrink-0", isMinimized ? "gap-0" : "gap-1")}>
          <button
            onClick={toggleMinimize}
            className={cn(
              "rounded hover:bg-stone-700 transition-colors text-stone-400 hover:text-stone-200",
              isMinimized ? "p-0" : "p-1"
            )}
            data-no-drag
            data-testid="floating-panel-minimize"
            title={isMinimized ? "Restore" : "Minimize"}
          >
            <Minus className={isMinimized ? "h-3 w-3" : "h-5 w-5"} />
          </button>
          {!isMinimized && (
            <button
              onClick={toggleFullscreen}
              className="p-1 rounded hover:bg-stone-700 transition-colors text-stone-400 hover:text-stone-200"
              data-no-drag
              data-testid="floating-panel-fullscreen"
              title={isFullscreen ? "Exit Fullscreen" : "Fullscreen"}
            >
              {isFullscreen ? (
                <Minimize2 className="h-5 w-5" />
              ) : (
                <Maximize2 className="h-5 w-5" />
              )}
            </button>
          )}
          <button
            onClick={onClose}
            className={cn(
              "rounded hover:bg-stone-700 transition-colors text-stone-400 hover:text-stone-200",
              isMinimized ? "p-0" : "p-1"
            )}
            data-no-drag
            data-testid="floating-panel-close"
          >
            <X className={isMinimized ? "h-3 w-3" : "h-5 w-5"} />
          </button>
        </div>
      </div>

      <div
        ref={contentElRef}
        /* min-h-0 is load-bearing: a flex child defaults to min-height:auto,
           which refuses to shrink below its content. Without it this box grew
           past the panel's fixed height instead of scrolling, the panel's own
           overflow-hidden chopped the overflow off, and its overflow-y-auto
           never fired because the box was never actually constrained. You got
           a panel with the bottom of its content missing and no scrollbar to
           go and find it, until a window resize forced a fresh layout and it
           briefly came right. */
        className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden"
        data-panel-content
        style={{ display: isMinimized ? 'none' : '' }}
      >
        {/* fitContent wraps children in a measuring div so we can read their
            natural height: while still measuring (before the fit locks) it
            stays a plain unbounded block so scrollHeight reflects the TRUE
            content height. Once locked, it switches to a real h-full flex
            column: children that implement their own pinned-header +
            scrollable-body layout (flex-1 min-h-0 overflow-y-auto, like the
            character sheet's tabs) only work with a bounded ancestor, until
            now they had none, so nothing below the header ever actually
            became scrollable and this outer wrapper's own overflow-y-auto
            scrolled the whole panel (header included) as one block instead.
            Content that doesn't care about being a flex-column is unaffected
            (fitToContent already sized the panel to match it exactly). */}
        {fitContent ? (
          <div ref={contentInnerRef} className={fitRevealed ? "flex flex-col h-full" : undefined}>{children}</div>
        ) : children}
      </div>

      {!isMinimized && resizable && (
        <>
          <div
            className={`${resizeHandleBase} top-0 cursor-n-resize`}
            style={{ height: edgeThickness, left: cornerSize, right: cornerSize, top: 0, touchAction: 'none' }}
            onPointerDown={(e) => handleResizeStart(e, 'n')}
            onPointerMove={handleResizeMove}
            onPointerUp={handleResizeEnd}
            onPointerCancel={handleResizeEnd}
          />
          <div
            className={`${resizeHandleBase} bottom-0 cursor-s-resize`}
            style={{ height: edgeThickness, left: cornerSize, right: grabCorner, bottom: 0, touchAction: 'none' }}
            onPointerDown={(e) => handleResizeStart(e, 's')}
            onPointerMove={handleResizeMove}
            onPointerUp={handleResizeEnd}
            onPointerCancel={handleResizeEnd}
          />
          <div
            className={lockWidthResize ? "absolute left-0 cursor-default" : `${resizeHandleBase} left-0 cursor-w-resize`}
            style={{ width: sideThickness, top: cornerSize, bottom: grabCorner, left: 0, touchAction: 'none' }}
            onPointerDown={(e) => handleResizeStart(e, 'w')}
            onPointerMove={handleResizeMove}
            onPointerUp={handleResizeEnd}
            onPointerCancel={handleResizeEnd}
          />
          <div
            className={lockWidthResize ? "absolute right-0 cursor-default" : `${resizeHandleBase} right-0 cursor-e-resize`}
            style={{ width: sideThickness, top: cornerSize, bottom: grabCorner, right: 0, touchAction: 'none' }}
            onPointerDown={(e) => handleResizeStart(e, 'e')}
            onPointerMove={handleResizeMove}
            onPointerUp={handleResizeEnd}
            onPointerCancel={handleResizeEnd}
          />
          <div
            className={`${resizeHandleBase} top-0 left-0 cursor-nw-resize`}
            style={{ width: cornerSize, height: cornerSize, touchAction: 'none' }}
            onPointerDown={(e) => handleResizeStart(e, 'nw')}
            onPointerMove={handleResizeMove}
            onPointerUp={handleResizeEnd}
            onPointerCancel={handleResizeEnd}
          />
          <div
            className={`${resizeHandleBase} top-0 right-0 cursor-ne-resize`}
            style={{ width: cornerSize, height: cornerSize, touchAction: 'none' }}
            onPointerDown={(e) => handleResizeStart(e, 'ne')}
            onPointerMove={handleResizeMove}
            onPointerUp={handleResizeEnd}
            onPointerCancel={handleResizeEnd}
          />
          <div
            className={`${resizeHandleBase} bottom-0 left-0 cursor-sw-resize`}
            style={{ width: cornerSize, height: cornerSize, touchAction: 'none' }}
            onPointerDown={(e) => handleResizeStart(e, 'sw')}
            onPointerMove={handleResizeMove}
            onPointerUp={handleResizeEnd}
            onPointerCancel={handleResizeEnd}
          />
          {/* The one you aim for: bigger than the rest, and marked, because
              the side edges are now too thin to find by accident. */}
          <div
            className={`${resizeHandleBase} bottom-0 right-0 cursor-se-resize flex items-end justify-end p-[3px]`}
            style={{ width: grabCorner, height: grabCorner, touchAction: 'none' }}
            onPointerDown={(e) => handleResizeStart(e, 'se')}
            onPointerMove={handleResizeMove}
            onPointerUp={handleResizeEnd}
            onPointerCancel={handleResizeEnd}
          >
            <svg width="9" height="9" viewBox="0 0 9 9" aria-hidden="true" className="pointer-events-none opacity-40">
              <path d="M8 1 L1 8 M8 4.5 L4.5 8 M8 8 L8 8" stroke="currentColor" strokeWidth="1.2" strokeLinecap="round" fill="none" />
            </svg>
          </div>
        </>
      )}
    </div>
    </>
  );

  return createPortal(panelContent, document.body);
});
