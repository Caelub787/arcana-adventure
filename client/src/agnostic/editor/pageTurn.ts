/**
 * Turning the pages of a book: which are on show, and where turning takes
 * you.
 *
 * Its own file so it can be tested. The block that uses it is a React node
 * view, and reaching that pulls in the whole editor and its stylesheets, * which is a lot to load to ask "what is 3 plus 2".
 */

/**
 * How many pages fit side by side, from how wide the book is.
 *
 * Zero means "all of them, stacked", which is what a scroll is: no pages.
 */
export function pagesAcross(width: number, mode: string): number {
  if (mode === "scroll") return 0;
  return width >= 760 ? 2 : 1;
}

/**
 * The pages on show.
 *
 * Two at a time is a proper spread, 1-2, 3-4, 5-6, rather than a window
 * that slides. A sliding one would put page 2 on the left after turning once,
 * which no book does, and means a page you just read is still in front of you.
 */
export function pagesShown(at: number, across: number, total: number): number[] {
  if (across === 0) return Array.from({ length: Math.max(0, total) }, (_, i) => i);
  if (total <= 0) return [];
  const here = Math.min(Math.max(at, 0), total - 1);
  const first = across === 2 ? Math.floor(here / 2) * 2 : here;
  const out: number[] = [];
  for (let i = 0; i < across && first + i < total; i++) out.push(first + i);
  return out;
}

/** Where a turn lands: a spread at a time when two are open, a page when one is. */
export function turnTo(at: number, by: number, across: number, total: number): number {
  const step = across === 2 ? 2 : 1;
  const here = Math.min(Math.max(at, 0), Math.max(0, total - 1));
  const first = across === 2 ? Math.floor(here / 2) * 2 : here;
  return Math.min(Math.max(first + by * step, 0), Math.max(0, total - 1));
}

/**
 * Put the open leaves on show and the rest away.
 *
 * Done to the elements rather than through React, and here rather than
 * inline, because the version that went through React never worked: each
 * node view is rendered into its own root through the editor's portals,
 * so a context handed down from the book never reached a page. Every page
 * decided there was no book, every page showed itself, and turning the
 * page changed the words at the top and nothing else.
 *
 * The leaves are given in document order, which is the order they are in
 * the book, so which is which is not a guess.
 */
export function showLeaves(leaves: HTMLElement[], shown: number[], mode: string): void {
  const open = new Set(shown);
  leaves.forEach((el, i) => {
    const on = mode === "scroll" || open.has(i);
    el.style.display = on ? "" : "none";
    el.dataset.pageIndex = String(i + 1);
    el.dataset.pageOf = String(leaves.length);
  });
}
