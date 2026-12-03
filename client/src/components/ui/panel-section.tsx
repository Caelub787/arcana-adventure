// A foldable group of controls inside a side panel.
//
// Scene Settings had seven grid controls, a colour row, a background picker
// and three unrelated buttons all stacked flat at one level, which is a wall
// of sliders you have to read top to bottom every time to find the one you
// came for. Grouping them means the panel opens showing what it does rather
// than everything it can do.
//
// Each section remembers whether you left it open, per person per browser,
// because which ones matter is a matter of how you run a game: somebody
// fiddling with grid alignment wants Grid open every time, and somebody who
// set it once never wants to see it again.
import React, { useCallback, useState } from "react";
import { ChevronRight } from "lucide-react";

const KEY = (id: string) => `panel-section:${id}`;

function remembered(id: string, fallback: boolean): boolean {
  try {
    const saved = window.localStorage.getItem(KEY(id));
    return saved === null ? fallback : saved === "1";
  } catch {
    // Private windows and blocked site data both throw here. The section
    // still works, it just forgets.
    return fallback;
  }
}

export function PanelSection({
  id,
  title,
  summary,
  defaultOpen = false,
  children,
  testId,
}: {
  /** Stable id, used to remember open/closed. */
  id: string;
  title: React.ReactNode;
  /** The gist of what's inside, shown on the header while it's shut. */
  summary?: React.ReactNode;
  defaultOpen?: boolean;
  children: React.ReactNode;
  testId?: string;
}) {
  const [open, setOpen] = useState(() => remembered(id, defaultOpen));
  const toggle = useCallback(() => {
    setOpen((was) => {
      const now = !was;
      try { window.localStorage.setItem(KEY(id), now ? "1" : "0"); } catch { /* fine */ }
      return now;
    });
  }, [id]);

  return (
    <div className="border-t border-stone-700/80 first:border-t-0" data-testid={testId}>
      <button
        type="button"
        onClick={toggle}
        aria-expanded={open}
        className="w-full flex items-center gap-2 py-2.5 text-left group"
        data-testid={testId ? `${testId}-toggle` : undefined}
      >
        <ChevronRight
          className={`h-3.5 w-3.5 shrink-0 text-stone-500 transition-transform group-hover:text-amber-500 ${open ? "rotate-90" : ""}`}
        />
        <span className="text-xs font-bold text-stone-300 group-hover:text-amber-400 transition-colors">
          {title}
        </span>
        <span className="flex-1" />
        {!open && summary != null && (
          <span className="text-[11px] text-stone-500 truncate max-w-[55%]" data-testid={testId ? `${testId}-summary` : undefined}>
            {summary}
          </span>
        )}
      </button>
      {open && (
        <div className="pb-3 space-y-3" data-testid={testId ? `${testId}-body` : undefined}>
          {children}
        </div>
      )}
    </div>
  );
}
