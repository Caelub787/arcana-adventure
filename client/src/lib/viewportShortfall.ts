/**
 * The iOS 26 home screen app that opens a status bar short.
 *
 * Added to the home screen, the app draws under the status bar
 * (black-translucent, viewport-fit=cover). Since iOS 26 it often opens with
 * the page one status bar shorter than the screen: everything pinned to the
 * bottom (hotbar, chat, the tracker's last card) sits that much higher, and
 * the tracker, sizing itself from the room there is, fits one card fewer.
 * Leave the app and come back and iOS sizes it properly, so the same screen
 * showed four cards one minute and five the next (WebKit bug 301108).
 *
 * What it's short by is the screen's height less the page's, in the one case
 * where that is the bug and nothing else: a home screen app on an iPhone or
 * iPad, drawn under the status bar, as wide as the screen (not Split View,
 * Slide Over or a Stage Manager window), and short by no more than the
 * status bar. Anything else is a real size and is left alone.
 */

type Win = Pick<Window, "innerWidth" | "innerHeight"> & {
  screen: Pick<Screen, "width" | "height">;
  navigator: Pick<Navigator, "maxTouchPoints" | "userAgent"> & { standalone?: boolean };
  matchMedia?: (q: string) => { matches: boolean };
};

/** True in an app opened from the home screen of an iPhone or iPad. */
export function isIosHomeScreenApp(win: Win): boolean {
  if (win.navigator.standalone === true) return true;
  // iPads call themselves Macs; the touch screen gives them away.
  const ios = /iPhone|iPad|iPod/.test(win.navigator.userAgent) || (/Macintosh/.test(win.navigator.userAgent) && win.navigator.maxTouchPoints > 1);
  return ios && !!win.matchMedia?.("(display-mode: standalone)").matches;
}

/**
 * How many px short of the real bottom of the screen the page stops, 0 when
 * it doesn't. `statusBar` is the top safe area inset, which is the status
 * bar the page is drawn under (0 when it isn't, and then there's no bug).
 */
export function viewportShortfall(win: Win, statusBar: number): number {
  if (!(statusBar > 0) || !isIosHomeScreenApp(win)) return 0;
  const { innerWidth: w, innerHeight: h } = win;
  if (!(w > 0) || !(h > 0)) return 0;
  // The screen's sides in the way it's being held (iOS gives them upright).
  const long = Math.max(win.screen.width, win.screen.height);
  const narrow = Math.min(win.screen.width, win.screen.height);
  const landscape = w > h;
  const screenW = landscape ? long : narrow;
  const screenH = landscape ? narrow : long;
  if (Math.abs(w - screenW) > 1) return 0;
  const short = Math.round(screenH - h);
  return short > 0 && short <= statusBar + 8 ? short : 0;
}

/** The safe area insets as iOS reports them (index.css), in px. */
export function deviceInsets(): { top: number; bottom: number } {
  const s = getComputedStyle(document.documentElement);
  const px = (name: string) => parseFloat(s.getPropertyValue(name)) || 0;
  return { top: px("--sa-t-env"), bottom: px("--sa-b-env") };
}

/** The shortfall right now, in this window. */
export function currentShortfall(): number {
  if (typeof window === "undefined") return 0;
  return viewportShortfall(window as unknown as Win, deviceInsets().top);
}

/**
 * Keep everything pinned to the bottom where it belongs while the page is
 * short. All of it stands off the bottom by `--sa-b` (index.css), so that
 * comes down by the shortfall: the hotbar, chat and tracker then sit where
 * they do once iOS has the size right. Never below 0, so nothing is pushed
 * past the bottom of the page as it is and cut off.
 */
export function installViewportShortfallFix(): () => void {
  if (typeof window === "undefined") return () => {};
  const root = document.documentElement;
  let applied = -1;
  const apply = () => {
    // 0 while iOS is mid-relaunch is "not yet", not a size.
    if (!window.innerWidth || !window.innerHeight) return;
    const short = currentShortfall();
    if (short === applied) return;
    applied = short;
    if (short > 0) root.style.setProperty("--sa-b", `max(0px, calc(env(safe-area-inset-bottom, 0px) - ${short}px))`);
    else root.style.removeProperty("--sa-b");
  };
  const timers: number[] = [];
  // Coming back to the app is when the size changes, and no resize event is
  // promised to follow, so look again once it has settled.
  const settle = () => {
    apply();
    requestAnimationFrame(apply);
    timers.push(window.setTimeout(apply, 300), window.setTimeout(apply, 1000));
  };
  const visible = () => { if (document.visibilityState === "visible") settle(); };
  window.addEventListener("resize", apply);
  window.addEventListener("orientationchange", settle);
  window.addEventListener("pageshow", settle);
  document.addEventListener("visibilitychange", visible);
  settle();
  return () => {
    window.removeEventListener("resize", apply);
    window.removeEventListener("orientationchange", settle);
    window.removeEventListener("pageshow", settle);
    document.removeEventListener("visibilitychange", visible);
    timers.forEach((t) => window.clearTimeout(t));
    root.style.removeProperty("--sa-b");
  };
}
