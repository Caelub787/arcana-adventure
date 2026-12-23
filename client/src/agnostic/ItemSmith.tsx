// The item smith: a conversation that makes sheets.
//
// The button only appears for the account the deployment named, the server
// decides that and answers a flat no to everyone else, so there is nothing
// here to find by poking at it. Nothing about the credential ever reaches
// this file: words go up, sheets come back.
//
// Nothing it makes is live. Everything lands in the review folder, which is
// an ordinary folder in the Sheets panel, so a drafted sheet opens, reads
// and edits exactly like any other, and approving is only moving it out. No
// separate editor, no second idea of what a sheet is.
import React, { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { Wand2, Send, Check, Loader2, AlertTriangle, Trash2, ExternalLink, Laptop, Cloud, Download, X, Plus, MessageSquare, Images, ChevronDown, GripHorizontal } from "lucide-react";
import { AgPanel } from "./float";
import { useAg, useAgMaybe } from "./hooks";
import { useToast } from "@/hooks/use-toast";
import { SMITH_ROOT, isPending, isWorking, pendingFolderFor } from "@shared/agnostic/smithFolders";
import { agTypeLabel, type AgNote } from "@shared/agnostic/types";
import { etaWords } from "@shared/agnostic/howLongLeft";
import { useKeybind } from "@/lib/keybinds";
import { useSmithOpen, closeSmith, toggleSmith } from "./smithOpen";
import * as chats from "./smithChatStore";
import { currentOf, ordered, busyCount, type Chat } from "./smithChats";

const GILT = "#d4a24c";

/**
 * The box starts at two lines and grows to about twelve before it scrolls.
 *
 * 54 is two lines exactly: 12px text on a 20px line, 6px of padding top and
 * bottom, 1px of border each side. Worth writing down, because a number that
 * doesn't land on a whole line leaves the box resting a few pixels short of
 * one and jumping oddly on the first wrap.
 */
const INPUT_MIN = 54;
const INPUT_MAX = 260;

interface Spend {
  used: number; cap: number; month: string; room: boolean;
  /** False when the ledger could not be read and `used` is a stand-in. */
  known?: boolean;
  /** Where it went, model by model. */
  on?: { model: string; used: number; calls: number }[];
}
/** Where the thinking happens: the GM's own computer, or the API. */
interface Brain {
  prefer: "pc" | "api";
  pc: { awake: boolean; secondsSince: number | null; version: string | null; canLook?: boolean };
  hasApi: boolean;
  /** Whether the deployment is set up for a computer to connect at all. */
  pcSetUp: boolean;
  using: "pc" | "api" | null;
}

interface Status { available: boolean; model?: string; spend?: Spend; brain?: Brain }
/** A Status plus whether it is an answer yet, or still the default. */
export interface SmithStatus extends Status { settled: boolean }

/**
 * Whether this account may use the smith, and what it has spent.
 *
 * Asked once per page load (and again if the account changes), and
 * remembered between them.
 *
 * Once per load, because the browser this sits in is remade every time
 * someone changes side-panel tab, and re-asking meant the Smith button was
 * missing for as long as the request took and then popped in, shoving the
 * other tools sideways.
 *
 * Between loads, because that still left the first open after a refresh
 * doing the same thing. The answer turns on the server's own environment
 * and who is signed in, neither of which changes while a page is open, so
 * last time's answer is shown at once and checked again in the background.
 *
 * Remembered against the signed-in account, never loose. A yes belonging to
 * one account must not be read by the next person to use this browser, even
 * for the moment before the server answers, the server would refuse them,
 * but a button that should not be there should not be drawn at all.
 */
//
// Only a real answer is kept. A 401 (asked before the login had landed)
// or a 500/503 (the database down, as it was on 2026-12-21) is not the
// server saying no. It used to be kept as a no for the rest of the page's
// life and written down as one, so after logging back in from that outage
// the Smith button stayed gone until the app was closed and opened again.
let smithStatus: Status | null = null;
let smithStatusFor: string | null = null;
let smithAsking: Promise<Status> | null = null;
let smithAskingFor: string | null = null;

const rememberKey = (userId: string) => `ag-smith:${userId}`;

function remembered(userId: string): Status | null {
  if (!userId) return null;
  try {
    const raw = localStorage.getItem(rememberKey(userId));
    if (!raw) return null;
    const d = JSON.parse(raw);
    return d && typeof d.available === "boolean" ? (d as Status) : null;
  } catch { return null; }
}

/** The last real answer for this account, from this page or an earlier one. */
function known(userId: string): Status | null {
  return (smithStatusFor === userId ? smithStatus : null) ?? remembered(userId);
}

function askSmithStatus(userId: string): Promise<Status> {
  // One request even if several browsers mount at once, but a fresh one
  // when the account changes (logged out, then in).
  if (smithAsking && smithAskingFor === userId) return smithAsking;
  smithAskingFor = userId;
  const asking: Promise<Status> = fetch("/api/ca/item-smith/status", { credentials: "include" })
    .then((r) => {
      if (!r.ok) throw new Error(`status ${r.status}`);
      return r.json();
    })
    .then((d) => {
      const status: Status = { ...(d as Status), available: !!(d as Status)?.available };
      smithStatus = status;
      smithStatusFor = userId;
      if (userId) { try { localStorage.setItem(rememberKey(userId), JSON.stringify(status)); } catch { /* private mode */ } }
      return status;
    })
    .catch(() => {
      // Not an answer, so nothing is kept and the next look asks again.
      // Meanwhile whatever was last known stands, rather than a no.
      if (smithAsking === asking) { smithAsking = null; smithAskingFor = null; }
      return known(userId) ?? { available: false };
    });
  smithAsking = asking;
  return asking;
}

export function useItemSmith(userId: string): SmithStatus {
  const [status, setStatus] = useState<SmithStatus | null>(() => {
    const was = known(userId);
    return was ? { ...was, settled: true } : null;
  });
  useEffect(() => {
    let live = true;
    // Still asked, even when last time's answer is already on screen: the
    // deployment's environment can change between loads, and a remembered
    // yes that is no longer true has to stop being shown.
    askSmithStatus(userId).then((d) => { if (live) setStatus({ ...d, settled: true }); });
    return () => { live = false; };
  }, [userId]);
  // `settled` is the point of this: whoever draws a row of buttons can wait
  // for the answer and draw the row once, rather than drawing it without
  // the smith and then again with it a moment later.
  return status ?? { available: false, settled: false };
}

/** Testing only: forget what the server last said. */
export function resetItemSmithStatus() { smithStatus = null; smithStatusFor = null; smithAsking = null; smithAskingFor = null; }

/** How much of the month's budget has gone, as a thin bar nobody has to read. */
function SpendBar({ spend }: { spend: Spend }) {
  const pct = spend.cap > 0 ? Math.min(100, (spend.used / spend.cap) * 100) : 0;
  const tight = pct >= 80;
  return (
    <div className="flex items-center gap-2 text-[10px] text-stone-500" title={`${spend.month}: $${spend.used.toFixed(2)} of $${spend.cap.toFixed(2)} used`}>
      <div className="h-1 w-20 rounded-full bg-stone-800 overflow-hidden">
        <div className="h-full rounded-full transition-all" style={{ width: `${pct}%`, background: tight ? "#f87171" : GILT }} />
      </div>
      <span className={tight ? "text-red-400" : ""} data-testid="ag-smith-spend">
        ${spend.used.toFixed(2)} / ${spend.cap.toFixed(0)}
      </span>
    </div>
  );
}

/**
 * Which brain is answering, and a way to change it.
 *
 * Shown because the difference matters: one is free and one is billed, and
 * the only way to tell is to be told. The dot is live, the computer's
 * heartbeat changes without anybody in the browser doing anything, so this is
 * the one thing in the panel that has to be asked about rather than pushed,
 * and it is asked about every few seconds while the panel is open.
 *
 * Clicking it switches which one is preferred. The switch is the GM's, not the
 * campaign's: it is a fact about where they are sitting, so it reads the same
 * in every campaign.
 */
function BrainPill({ brain, onSwitch }: { brain: Brain; onSwitch: (to: "pc" | "api") => void }) {
  const onPc = brain.using === "pc";
  const canSwitch = brain.pcSetUp && brain.hasApi;
  const pcOnly = brain.prefer === "pc";
  const label = brain.using === null
    ? (pcOnly ? "Your PC, not connected" : "Nothing connected")
    : onPc ? "On your PC" : "On the API";
  // "Your PC" means your PC and nothing else: not a turn, not a caption,
  // not a retry after something went wrong. Said here because a switch
  // that quietly gives way under pressure is worse than no switch.
  const why =
    brain.using === null && pcOnly
      ? "Set to your computer only, and it isn't connected. Nothing will be sent to the API: start the Arcana AI program on it."
    : brain.using === null ? "Your computer isn't connected and there's no API key set up."
    : onPc ? `Your computer is answering, so this costs nothing${pcOnly ? ", and nothing here ever reaches the API" : ""}.${brain.pc.version ? ` (agent ${brain.pc.version})` : ""}`
    : brain.prefer === "api" ? "Set to allow the API. Your computer is still used first whenever it's on. Click for your computer only."
    : "The API is answering and this is billed.";

  return (
    <button
      type="button"
      onClick={canSwitch ? () => onSwitch(brain.prefer === "pc" ? "api" : "pc") : undefined}
      disabled={!canSwitch}
      title={canSwitch
        ? `${why}\n\n${pcOnly
            ? "Click to allow the API when your computer is off. That costs money."
            : "Click for your computer only: nothing will ever be sent to the API."}`
        : why}
      className={`inline-flex items-center gap-1.5 rounded-full border px-2 py-0.5 text-[10px] transition-colors ${
        canSwitch ? "hover:border-stone-600" : "cursor-default"} ${
        onPc ? "border-emerald-800/60 bg-emerald-950/30 text-emerald-300" : "border-stone-800 bg-stone-900 text-stone-400"}`}
      data-testid="ag-smith-brain"
    >
      {onPc ? <Laptop className="h-3 w-3" /> : <Cloud className="h-3 w-3" />}
      <span>{label}</span>
      {onPc && <span className="text-emerald-500/70">{pcOnly ? "free, PC only" : "free"}</span>}
    </button>
  );
}

/** Which launcher this computer wants, from what the browser will tell us. */
function thisOs(): "windows" | "mac" | "linux" {
  const ua = `${navigator.userAgent} ${(navigator as any).platform ?? ""}`.toLowerCase();
  if (/mac|iphone|ipad/.test(ua)) return "mac";
  if (/win/.test(ua)) return "windows";
  return "linux";
}

/**
 * How to set up the computer you are reading this on.
 *
 * Here rather than in a text file, because the person who needs it is signed
 * in and looking at this panel, and the two things that used to need typing, * the server's address and where to get the program, are both things this
 * page already knows. What's left is: click, click, double-click, paste.
 */
function SetUpThisPc({ onClose }: { onClose: () => void }) {
  const os = thisOs();
  const get = (what: "launcher" | "agent") => `/api/ca/item-smith/agent/download?what=${what}&os=${os}`;
  const launcher = os === "windows" ? "Arcana AI.cmd" : os === "mac" ? "Arcana AI.command" : "arcana-ai.sh";

  const Step = ({ n, children }: { n: number; children: React.ReactNode }) => (
    <div className="flex gap-2.5">
      <span className="mt-px flex h-4 w-4 shrink-0 items-center justify-center rounded-full bg-stone-800 text-[9px] font-semibold text-stone-400">{n}</span>
      <div className="flex-1 space-y-1">{children}</div>
    </div>
  );

  const DlButton = ({ what, label, file }: { what: "launcher" | "agent"; label: string; file: string }) => (
    <a
      href={get(what)} download
      className="inline-flex items-center gap-1.5 rounded border border-stone-700 bg-stone-800 px-2 py-1 text-[11px] text-stone-200 hover:border-stone-500 hover:bg-stone-750"
      data-testid={`ag-smith-download-${what}`}
    >
      <Download className="h-3 w-3" /> {label}
      <span className="text-[10px] text-stone-500">{file}</span>
    </a>
  );

  return (
    <div className="flex h-full flex-col" data-testid="ag-smith-setup">
      <div className="flex items-center justify-between border-b border-stone-800 px-3 py-2">
        <span className="inline-flex items-center gap-1.5 text-[12px] font-semibold text-stone-200">
          <Laptop className="h-3.5 w-3.5" style={{ color: GILT }} /> Run it on this computer
        </span>
        <button onClick={onClose} className="rounded p-0.5 text-stone-500 hover:bg-stone-800 hover:text-stone-300" title="Back to the conversation">
          <X className="h-3.5 w-3.5" />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-3 py-3 text-[11px] text-stone-400 space-y-3">
        <p className="text-stone-400">
          Two downloads and one double-click. Have the secret you put in Render ready, it asks for it once and
          remembers it.
        </p>

        <Step n={1}>
          <DlButton what="launcher" label="Download the launcher" file={launcher} />
        </Step>
        <Step n={2}>
          <DlButton what="agent" label="Download the helper" file="arcana-ai.mjs" />
        </Step>
        <Step n={3}>
          <p>
            Put <b className="text-stone-300">both</b> in the same folder. Your Downloads folder is fine, or your
            Desktop, if you'd like the launcher there as an on/off switch afterwards.
          </p>
        </Step>
        {os === "windows" ? (
          <>
            <Step n={4}>
              <p>Double-click <b className="text-stone-300">{launcher}</b>.</p>
              <p className="text-stone-500">
                Windows will say it protected your PC, because the file came from the internet. Click
                <b className="text-stone-400"> More info</b>, then <b className="text-stone-400">Run anyway</b>.
              </p>
            </Step>
            <Step n={5}><p>Paste the secret when it asks, and press Enter.</p></Step>
          </>
        ) : (
          <>
            <Step n={4}>
              <p>Open Terminal and run this (a downloaded file isn't allowed to run until you say so):</p>
              <code className="block rounded bg-stone-900 border border-stone-800 px-2 py-1 text-[10px] text-stone-300 select-all">
                sh ~/Downloads/{launcher.includes(" ") ? `'${launcher}'` : launcher}
              </code>
            </Step>
            <Step n={5}><p>Paste the secret when it asks, and press Enter.</p></Step>
          </>
        )}

        <div className="rounded border border-stone-800 bg-stone-900/60 px-2.5 py-2 space-y-1.5">
          <p className="text-stone-300 font-semibold">That's the whole thing.</p>
          <p>
            It copies itself somewhere permanent, starts, and sets itself to start again whenever you log in. No
            window, nothing to leave open, nothing to turn on tomorrow.
          </p>
          <p>
            Double-click the launcher again any time and it offers to stop it, start it, check it, show the log, or
            take it off this computer.
          </p>
          <p className="text-stone-500">
            It only ever calls out to your app, nothing listens on this computer, and your router is never touched.
            It can't reach your campaign either: it answers with words, and the server builds every sheet itself
            into the review folder.
          </p>
        </div>
      </div>
    </div>
  );
}

/**
 * The row of conversations.
 *
 * Deliberately plain: the point is to see at a glance which one you are in,
 * which ones are still thinking, and to start another. A conversation waiting
 * on an answer keeps a spinner whether or not you are looking at it, which is
 * the whole reason the answers live outside this panel.
 */
function ChatStrip({ key_, now }: { key_: string; now: ReturnType<typeof chats.snapshot> }) {
  const list = ordered(now.list);
  const waiting = busyCount(now);
  return (
    <div className="flex items-center gap-1 border-b border-stone-800 px-2 py-1.5" data-testid="ag-smith-chats">
      <div className="flex-1 min-w-0 flex items-center gap-1 overflow-x-auto">
        {list.map((c: Chat) => {
          const here = c.id === now.currentId;
          return (
            <div
              key={c.id}
              className={`group inline-flex max-w-[180px] shrink-0 items-center gap-1 rounded border px-1.5 py-0.5 text-[11px] ${
                here ? "border-amber-700/60 bg-amber-950/25 text-amber-100" : "border-stone-800 bg-stone-900 text-stone-400 hover:border-stone-600"}`}
              data-testid={here ? "ag-smith-chat-here" : "ag-smith-chat"}
            >
              <button type="button" onClick={() => chats.showChat(key_, c.id)} className="flex min-w-0 items-center gap-1" title={c.title}>
                {c.busy ? <Loader2 className="h-3 w-3 shrink-0 animate-spin" style={{ color: GILT }} />
                        : <MessageSquare className="h-3 w-3 shrink-0 opacity-60" />}
                <span className="truncate">{c.title}</span>
              </button>
              <button
                type="button"
                onClick={() => chats.closeChat(key_, c.id)}
                className="shrink-0 rounded p-px opacity-0 transition-opacity hover:bg-stone-800 group-hover:opacity-60 hover:!opacity-100"
                title="Close this chat"
                data-testid="ag-smith-chat-close"
              >
                <X className="h-2.5 w-2.5" />
              </button>
            </div>
          );
        })}
      </div>
      {waiting > 1 && (
        <span className="shrink-0 text-[10px] text-stone-500" title={`${waiting} chats are waiting on an answer`}>
          {waiting} thinking
        </span>
      )}
      <button
        type="button" onClick={() => chats.startChat(key_)}
        className="shrink-0 inline-flex items-center gap-1 rounded border border-stone-700 bg-stone-800 px-1.5 py-0.5 text-[11px] text-stone-300 hover:border-stone-500"
        title="Start a new chat (the others keep going)"
        data-testid="ag-smith-new-chat"
      >
        <Plus className="h-3 w-3" /> New
      </button>
    </div>
  );
}

/** How much of the picture library has been looked at. */
interface Pictures {
  ready: boolean; total: number | null; indexed: number; working: boolean; lastError: string | null;
  /** Why a pass that is achieving nothing is achieving nothing. */
  couldNotFetch?: number; couldNotCaption?: number; why?: string | null;
  /** Walking Drive to see what is in there, before any looking starts. */
  counting?: boolean;
  /** Found so far while counting. */
  found?: number;
  /** Folders opened so far while counting. */
  folders?: number;
  /** Stopped on purpose. */
  paused?: boolean;
  /** Why no pass is running, when one should be. */
  whyNotStarting?: string | null;
  /** Captions in the database right now, counted straight off the table. */
  saved?: number | null;
  /** Measured, not guessed. Null until there is enough to say. */
  perMinute?: number | null;
  etaMs?: number | null;
}

/**
 * A line about the pictures, while there is something to say.
 *
 * The smith can only find a picture by what it shows, and it only knows
 * what a picture shows once something has looked at it. That used to be a
 * button: the smith would tell the GM to go and press it and ask again,
 * which is one more thing to do for something that only ever has one
 * answer.
 *
 * It presses it itself now, the first time it wants a picture and any time
 * the library has grown, and the image browser's own Refresh tells it to
 * catch up as well. So this says how it is getting on and otherwise keeps
 * out of the way. The only thing left to press is a retry, and that only
 * appears when a pass actually failed.
 */
export function PictureLine({ pics, onIndex, onFill, filling, stale, running, onPause }: {
  pics: Pictures; onIndex: () => void; onFill: () => void; filling: boolean;
  /** Stop it, or start it again. */
  onPause?: (paused: boolean) => void;
  /** The computer is there but is running a copy too old to look at pictures. */
  stale?: boolean;
  /** Which version it is running, so "I just updated it" can be checked. */
  running?: string | null;
}) {
  const broke = !!pics.lastError && !pics.working;
  const left = pics.total === null ? null : Math.max(0, pics.total - pics.indexed);
  const done = pics.ready && !pics.working && !broke && left === 0 && !stale && !pics.paused;
  const count = (n: number) => n.toLocaleString();
  const soFar = `${count(pics.indexed)} of ${count(pics.total ?? 0)}`;
  const longer = etaWords(pics.etaMs ?? null);
  // Something to watch that is not a number. On a job this long the bar
  // moving at all is most of what somebody wants from the line.
  const along = pics.total ? Math.min(100, (pics.indexed / pics.total) * 100) : 0;
  /** Stopping and starting is only offered while there is something to stop. */
  const canStop = !!onPause && pics.ready && !stale && left !== 0;
  /**
   * Is this line telling you something is wrong?
   *
   * If so it wraps, however long it is. A reason cut off at "your
   * computer answered but said nothing about …" is not a reason, and
   * there is nothing to tap to see the rest of it.
   */
  const trouble = stale || broke || !!pics.why || !!pics.whyNotStarting;

  return (
    <div className={`flex gap-2 border-b border-stone-800 bg-stone-900/50 px-2.5 py-1 text-[10px] text-stone-400 ${trouble ? "items-start" : "items-center"}`} data-testid="ag-smith-pictures">
      <Images className={`h-3 w-3 shrink-0 opacity-70 ${trouble ? "mt-0.5" : ""}`} />
      <span className={`flex-1 min-w-0 ${trouble ? "" : "truncate"}`} data-testid="ag-smith-picture-says">
        {stale
          ? `Your computer is running version ${running || "an older one"} of the Arcana AI program, which can't look at pictures. Newer copies update themselves, but this one is from before that existed, so get it below and double-click it. Nothing else to do; it replaces what is installed and carries on.`
          : !pics.ready
          ? "This server can't reach your picture library, so nothing it makes can have a picture."
          : pics.paused
            ? `Paused at ${soFar} pictures. Press play and it carries on from here, nothing is done twice.`
            : pics.counting
              ? `Counting what's in your picture library: ${count(pics.found ?? 0)} found in ${count(pics.folders ?? 0)} folder${(pics.folders ?? 0) === 1 ? "" : "s"} so far.`
              : pics.working
                ? (pics.why
                    ? `Getting nowhere with your pictures (${soFar}): ${pics.why}`
                    // Counted down, not up. "1,704 of 8,476" after a
                    // refresh reads as "about to look at 8,476", which is
                    // the one thing that must never be true.
                    : `${count(left ?? 0)} pictures still to look at, ${count(pics.saved ?? pics.indexed)} captions saved and never looked at twice${longer ? `. ${longer} left` : ""}`)
                : broke
                  ? `Stopped looking at your pictures: ${pics.lastError}${left ? ` (${count(left)} to go)` : ""}`
                  : left === null
                    ? "Nothing has counted your picture library yet. Press Refresh in the image library to look through it."
                    : left > 0
                      ? (pics.whyNotStarting
                          ? `${count(left)} of ${count(pics.total ?? 0)} pictures still to look at, but nothing is looking right now: ${pics.whyNotStarting} Press Refresh in the image library once that's sorted.`
                          // Never "it carries on by itself": it doesn't.
                          // Only Refresh in the image library starts it.
                          : `${count(left)} still to look at, ${count(pics.saved ?? pics.indexed)} captions saved. Press Refresh in the image library to look at them.`)
                      : `${count(pics.total ?? 0)} pictures, all looked at.`}
      </span>

      {/* Stop and start. The computer doing the looking gets turned off at
          night, and stopping on purpose beats it vanishing mid-run. */}
      {canStop && (
        <button
          type="button"
          onClick={() => onPause!(!pics.paused)}
          className="shrink-0 rounded border border-stone-700 bg-stone-800 px-1.5 py-0.5 text-stone-300 hover:border-amber-600"
          title={pics.paused
            ? "Carry on from where it stopped. Nothing already looked at is looked at again."
            : "Stop after the run it is on. Everything done so far is kept."}
          data-testid={pics.paused ? "ag-smith-resume" : "ag-smith-pause"}
        >
          {pics.paused ? "Carry on" : "Pause"}
        </button>
      )}

      {/* The one thing that gets you out of this, next to the sentence that
          says you are stuck. The setup page has it too, but that page is
          only offered when the computer has not answered, and a computer
          running an old copy has answered. */}
      {stale && (
        <a
          href={`/api/ca/item-smith/agent/download?what=agent&os=${thisOs()}`} download
          className="shrink-0 rounded border border-amber-700/60 bg-stone-800 px-1.5 py-0.5 text-stone-200 hover:border-amber-600"
          title="The current version of the program. Double-click it when it lands."
          data-testid="ag-smith-get-agent"
        >
          Get the new one
        </a>
      )}

      {/* For the sheets made while this was broken. Only ever adds, so it
          is safe to press twice and does nothing on a campaign where
          everything already has one. */}
      {done && (
        <button
          type="button" onClick={onFill} disabled={filling}
          className="shrink-0 rounded border border-stone-700 bg-stone-800 px-1.5 py-0.5 text-stone-300 hover:border-amber-600 disabled:opacity-40"
          title="Find a picture for every sheet in this campaign that hasn't got one. Nothing with a picture is touched."
          data-testid="ag-smith-fill-pictures"
        >
          {filling ? "Looking…" : "Fill in missing ones"}
        </button>
      )}
      {pics.working && <Loader2 className="h-3 w-3 shrink-0 animate-spin" style={{ color: GILT }} />}
      {/* Whenever there is something that could be started. Gating this on
          knowing how many are left meant the one state with no
          information was also the one state with no way out of it. */}
      {!pics.working && !pics.paused && !stale && (broke || (pics.ready && !done)) && (
        <button
          type="button" onClick={onIndex}
          className="shrink-0 rounded border border-stone-700 bg-stone-800 px-1.5 py-0.5 text-stone-300 hover:border-stone-500"
          title="Get on with the rest of them now, on your computer. Everything already looked at is kept."
          data-testid="ag-smith-index-pictures"
        >
          Get on with it
        </button>
      )}
    </div>
  );
}

export function ItemSmithDialog({ campaignId, onClose }: { campaignId: string; onClose: () => void }) {
  const { state, openNote, request, viewer } = useAg();
  const { toast } = useToast();
  // The conversations live outside this panel, so an answer lands in the
  // chat it was asked in whether or not that chat, or this panel, is on
  // screen when it arrives. See ./smithChatStore.
  const key = chats.keyFor(viewer.userId, campaignId);
  const now = useSyncExternalStore(
    useCallback((tell) => chats.subscribe(key, tell), [key]),
    useCallback(() => chats.snapshot(key), [key]),
  );
  const chat = currentOf(now);
  const turns = chat.turns;
  const busy = chat.busy;
  const [draft, setDraft] = useState("");
  const [spend, setSpend] = useState<Spend | null>(null);
  const [brain, setBrain] = useState<Brain | null>(null);
  const [setUp, setSetUp] = useState(false);
  const [pics, setPics] = useState<Pictures | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLTextAreaElement | null>(null);

  // What is waiting comes from the campaign itself, not from an answer we
  // were given: the sheets are real and arrive over the socket like anything
  // else, so this list is live and stays right when a sheet is approved,
  // renamed or deleted from somewhere else entirely.
  const pending = (Array.from(state.notes.values()) as AgNote[])
    .filter((n) => !n.isTemplate && isPending(n))
    .sort((a, b) => a.type.localeCompare(b.type) || a.name.localeCompare(b.name));
  // Made, but still waiting on a picture. Out of the list on purpose: a
  // thing still being built is not a thing to approve. Counted here all
  // the same, because the server puts them through on its own and a
  // server that restarts mid-pass would otherwise leave them nowhere.
  const finishing = (Array.from(state.notes.values()) as AgNote[])
    .filter((n) => !n.isTemplate && isWorking(n));

  useEffect(() => { endRef.current?.scrollIntoView({ behavior: "smooth", block: "end" }); }, [turns, busy, chat.id]);

  // Measured from nothing each time so the box shrinks back as well as grows
  //, after sending, and when a line is deleted.
  useEffect(() => {
    const el = inputRef.current;
    if (!el) return;
    el.style.height = "0px";
    el.style.height = `${Math.max(INPUT_MIN, Math.min(el.scrollHeight, INPUT_MAX))}px`;
  }, [draft]);

  // Whether the GM's computer is there changes on its own, with nothing in
  // the browser to notice it, so this is asked rather than pushed. Every few
  // seconds while the panel is open, and never when it isn't.
  const moving = !!(pics?.working || pics?.counting);
  useEffect(() => {
    let live = true;
    const look = () => {
      fetch("/api/ca/item-smith/status", { credentials: "include" })
        .then((r) => r.json())
        .then((d) => { if (!live) return; if (d?.spend) setSpend(d.spend); if (d?.brain) setBrain(d.brain); })
        .catch(() => {});
      // Same beat: while a pass over the library is running this is how its
      // progress reaches the screen.
      fetch("/api/ca/item-smith/images", { credentials: "include" })
        .then((r) => (r.ok ? r.json() : null))
        .then((d) => { if (live && d) setPics(d); })
        .catch(() => {});
    };
    look();
    // Quick while something is moving, slow while nothing is. A count that
    // updates every six seconds on an eight hour job reads as frozen.
    const every = setInterval(look, moving ? 2000 : 6000);
    return () => { live = false; clearInterval(every); };
  }, [moving]);

  const pausePictures = useCallback(async (paused: boolean) => {
    // Said on screen before the server answers: a button that does nothing
    // for two seconds gets pressed again.
    setPics((p) => (p ? { ...p, paused, working: paused ? false : p.working } : p));
    try {
      const res = await fetch("/api/ca/item-smith/images/pause", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ paused }),
      });
      const body = await res.json().catch(() => null);
      if (!res.ok) throw new Error(body?.error || "Couldn't do that");
      if (body) setPics(body);
    } catch (e: any) {
      toast({ title: paused ? "Couldn't pause it" : "Couldn't start it again", description: e.message, variant: "destructive" });
    }
  }, [toast]);

  const lookAtPictures = useCallback(async () => {
    setPics((p) => (p ? { ...p, working: true } : p));
    try {
      const res = await fetch("/api/ca/item-smith/images/index", { method: "POST", credentials: "include" });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Couldn't start that");
      setPics(body);
    } catch (e: any) {
      setPics((p) => (p ? { ...p, working: false, lastError: e.message } : p));
      toast({ title: "Couldn't look at your pictures", description: e.message, variant: "destructive" });
    }
  }, [toast]);

  /**
   * Find a picture for everything in this campaign that hasn't got one.
   *
   * For the sheets made while the smith could not reach the library. It
   * only adds, so it is safe to press again.
   */
  const [filling, setFilling] = useState(false);
  const fillPictures = useCallback(async () => {
    setFilling(true);
    try {
      const res = await fetch("/api/ca/item-smith/images/fill", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaignId }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Couldn't do that");
      if (body.why) toast({ title: "Not yet", description: body.why });
      else toast({
        title: body.set ? `${body.set} picture${body.set === 1 ? "" : "s"} put on` : "Nothing was missing one",
        description: body.missed?.length ? `Nothing matched: ${body.missed.slice(0, 6).join(", ")}${body.missed.length > 6 ? "…" : ""}` : undefined,
      });
    } catch (e: any) {
      toast({ title: "Couldn't fill those in", description: e.message, variant: "destructive" });
    } finally {
      setFilling(false);
    }
  }, [campaignId, toast]);

  const switchBrain = useCallback(async (to: "pc" | "api") => {
    // Shown at once and corrected by the next look, so the click feels like
    // a switch rather than a request.
    setBrain((b) => (b ? { ...b, prefer: to, using: to === "pc" && b.pc.awake ? "pc" : b.hasApi ? "api" : b.pc.awake ? "pc" : null } : b));
    try {
      await fetch("/api/ca/item-smith/prefer", {
        method: "PUT", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prefer: to }),
      });
    } catch { /* the next look puts it right */ }
  }, []);

  const say = useCallback(() => {
    const message = draft.trim();
    if (!message || busy) return;
    setDraft("");
    // Not awaited: the answer goes to the chat it was asked in, so this panel
    // is free to be switched, closed or asked something else meanwhile.
    void chats.say(key, chat.id, campaignId, message);
  }, [draft, busy, key, chat.id, campaignId]);

  const approve = async (ids: string[]) => {
    if (!ids.length) return;
    try {
      const res = await fetch("/api/ca/item-smith/approve", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaignId, ids }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Couldn't approve those");
      toast({ title: ids.length === 1 ? "Approved" : `${body.approved?.length ?? ids.length} approved`, description: `Moved to ${SMITH_ROOT}/Approved, drag it wherever you want it.` });
    } catch (e: any) {
      toast({ title: "Couldn't approve that", description: e.message, variant: "destructive" });
    }
  };

  /**
   * Say no.
   *
   * Through the smith's own route rather than a run of note.delete calls,
   * because saying no is more than deleting the draft: the smith hands
   * things over before you approve them, so a draft may already be a copy
   * sitting in somebody's inventory, and that copy has to come off with it.
   * The server does both.
   */
  const discardMany = async (ids: string[]) => {
    if (!ids.length) return;
    try {
      const res = await fetch("/api/ca/item-smith/discard", {
        method: "POST", credentials: "include",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ campaignId, ids }),
      });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error || "Couldn't discard those");
      const gone = body.gone?.length ?? ids.length;
      if (ids.length > 1) toast({ title: `${gone} discarded`, description: "Gone, and off any sheet they were put on." });
    } catch (e: any) {
      toast({ title: "Couldn't discard that", description: e.message, variant: "destructive" });
    }
  };

  return (
    <AgPanel
      title={<span className="inline-flex items-center gap-1.5"><Wand2 className="h-3.5 w-3.5" style={{ color: GILT }} /> Item smith</span>}
      onClose={onClose} width={520} height={640} testId="ag-item-smith" panelKey="item-smith" padded={false}
      footer={(brain || spend) ? (
        <div className="flex w-full items-center justify-between gap-2">
          <div className="flex items-center gap-1.5">
            {brain ? <BrainPill brain={brain} onSwitch={switchBrain} /> : <span />}
            {brain?.pcSetUp && !setUp && (
              <button
                onClick={() => setSetUp(true)}
                className="text-[10px] text-stone-500 underline decoration-dotted hover:text-stone-300"
                data-testid="ag-smith-setup-open"
              >
                set up this computer
              </button>
            )}
          </div>
          {spend && brain?.hasApi ? <SpendBar spend={spend} /> : <span />}
        </div>
      ) : undefined}
    >
      {setUp ? <SetUpThisPc onClose={() => setSetUp(false)} /> : (
      <div className="flex h-full flex-col">
        <ChatStrip key_={key} now={now} />
        {pics && <PictureLine pics={pics} onIndex={lookAtPictures} onFill={fillPictures} filling={filling} onPause={pausePictures} stale={!!brain?.pc.awake && brain?.pc.canLook === false} running={brain?.pc.version} />}
        {/* The conversation */}
        <div className="flex-1 min-h-0 overflow-y-auto px-3 py-2 space-y-2.5">
          {!turns.length && (
            <div className="text-[11px] text-stone-500 space-y-1.5 py-2">
              <p className="text-stone-400">Say what you want and it gets made.</p>
              <p>“A cursed iron sword, d6 damage, hurts the wielder a bit when it hits.”</p>
              <p>“Three healing potions at low, middling and high strength, and a brewing recipe for each.”</p>
              <p>“Make a plain steel dagger and put two in Ragnar's inventory.”</p>
              <p>It'll ask if something's missing. Everything it makes waits in <b className="text-stone-400">{SMITH_ROOT}</b> until you approve it, and stays there until you file it yourself.</p>
              <p>Ask it to add something to a character and it does that for real, straight away, that's the one thing it does outside the review folder, and it tells you each time.</p>
            </div>
          )}
          {turns.map((t, i) => (
            <div key={i} className={t.role === "user" ? "text-right" : ""} data-testid={`ag-smith-turn-${t.role}`}>
              <div className={`inline-block max-w-[88%] rounded-lg px-2.5 py-1.5 text-left text-[12px] whitespace-pre-wrap ${
                t.role === "user" ? "bg-stone-800 text-stone-200" : "bg-stone-900 border border-stone-800 text-stone-300"}`}>
                {t.text}
              </div>
              {/* Where this one was answered. Shown on every turn rather than
                  only when something went wrong, because "is this really using
                  my subscription and not my API key" is a fair question to
                  want answered by looking, not by being told. */}
              {t.role === "assistant" && t.source === "pc" && !t.fellBack && (
                <div className="mt-1 text-[10px] text-emerald-500/80 inline-flex items-start gap-1" data-testid="ag-smith-answered-pc">
                  <Laptop className="h-3 w-3 mt-px shrink-0" />
                  <span>your PC · no API tokens</span>
                </div>
              )}
              {t.role === "assistant" && t.source === "api" && !t.fellBack && (
                <div className="mt-1 text-[10px] text-stone-500 inline-flex items-start gap-1" data-testid="ag-smith-answered-api">
                  <Cloud className="h-3 w-3 mt-px shrink-0" />
                  <span>the API{typeof t.cost === "number" && t.cost > 0 ? ` · $${t.cost.toFixed(3)}` : ""}</span>
                </div>
              )}
              {t.fellBack && (
                <div className="mt-1 text-[10px] text-amber-500/80 inline-flex items-start gap-1" data-testid="ag-smith-fellback">
                  <Cloud className="h-3 w-3 mt-px shrink-0" />
                  <span>answered on the API: {t.fellBack}</span>
                </div>
              )}
              {/* On the turn rather than a toast, which would be gone by the
                  time you came back to this chat from another one. */}
              {t.cutShort && (
                <div className="mt-1 text-[10px] text-amber-500/80 inline-flex items-start gap-1" data-testid="ag-smith-cutshort">
                  <AlertTriangle className="h-3 w-3 mt-px shrink-0" />
                  <span>it stopped partway: ask it to carry on and it picks up where it left off</span>
                </div>
              )}
              {!!t.drafted?.length && (
                <div className="mt-1.5 space-y-1">
                  {t.drafted.map((d) => (
                    <div key={d.id} className="rounded border border-amber-700/40 bg-amber-950/20 px-2 py-1 text-left text-[11px]">
                      <div className="flex items-center gap-1.5">
                        <span className="font-semibold text-amber-200 truncate">{d.name}</span>
                        <span className="text-[10px] text-stone-500 shrink-0">{agTypeLabel(d.type)}</span>
                      </div>
                      {d.note && <div className="text-stone-400">{d.note}</div>}
                      {!!d.ignored.length && (
                        <div className="text-[10px] text-amber-500/80 inline-flex items-start gap-1 mt-0.5">
                          <AlertTriangle className="h-3 w-3 mt-px shrink-0" />
                          <span>not on that template, so dropped: {d.ignored.join(", ")}</span>
                        </div>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          ))}
          {busy && <div className="text-[11px] text-stone-500 inline-flex items-center gap-1.5"><Loader2 className="h-3 w-3 animate-spin" /> thinking…</div>}
          <div ref={endRef} />
        </div>

        {/* Waiting for review. Live from the campaign, so it is right even when
            something is approved or deleted in the Sheets panel instead. */}
        <WaitingList
          pending={pending} finishing={finishing.length}
          onOpen={openNote} onApprove={approve} onDiscard={discardMany}
          onShowFinishing={() => { for (const n of finishing) void request({ op: "note.update", id: n.id, patch: { folder: pendingFolderFor(n.type) } }); }}
        />

        {/* Saying something */}
        <div className="border-t border-stone-800 p-2">
          {spend && !spend.room ? (
            <div className="px-1 py-2 space-y-1" data-testid="ag-smith-budget-spent">
              <div className="text-[11px] text-red-400">
                {spend.known === false
                  // Shown as a number this read "you have spent ninety
                  // dollars", which was never true and sent somebody
                  // hunting for money nobody had spent.
                  ? "Couldn't read the spend ledger, so the API is held back until it can. Nothing has necessarily been spent."
                  : <>The month's API budget is spent (${spend.cap.toFixed(2)}). It starts again next month, or raise{" "}
                      <code className="text-stone-400">ITEM_SMITH_MONTHLY_USD</code>.</>}
              </div>
              {/* Which is confusing when the conversations are free, so it
                  says what the money actually went on and why the free
                  path cannot cover that part. */}
              <div className="text-[10px] text-stone-500">
                Nothing on your own computer touches this, looking at your pictures included. This is what the API
                was used for before your computer was doing it, or turns taken while it was switched off.
              </div>
              {!!spend.on?.length && (
                <ul className="text-[10px] text-stone-500">
                  {spend.on.map((x) => (
                    <li key={x.model} className="flex justify-between gap-2">
                      <span className="truncate">{x.model}</span>
                      <span className="shrink-0 tabular-nums">${x.used.toFixed(2)} · {x.calls.toLocaleString()} calls</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          ) : (
            <div className="flex items-end gap-1.5">
              {/* Grows with what is in it: asking for something involved is
                  the normal case here, and two lines of a five-line thought
                  means typing into a letterbox. Height is set from the
                  content rather than left to `rows`, and capped so the
                  conversation above never disappears behind the box. */}
              <textarea
                ref={inputRef}
                value={draft} onChange={(e) => setDraft(e.target.value)}
                onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); say(); } }}
                disabled={busy} placeholder="What do you want made? (Enter to send, Shift+Enter for a new line)"
                className="flex-1 min-w-0 resize-none overflow-y-auto rounded border border-stone-700 bg-stone-950 px-2 py-1.5 text-[12px] leading-5 text-stone-200 placeholder:text-stone-600 focus:border-amber-700 outline-none"
                data-testid="ag-smith-input"
              />
              <button type="button" onClick={say} disabled={busy || !draft.trim()}
                className="h-8 w-8 grid place-items-center rounded bg-amber-700/80 text-amber-50 hover:bg-amber-600 disabled:opacity-30 shrink-0"
                title="Send" data-testid="ag-smith-send">
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Send className="h-3.5 w-3.5" />}
              </button>
            </div>
          )}
        </div>
      </div>
      )}
    </AgPanel>
  );
}

/**
 * What the smith has made and the GM hasn't looked at yet.
 *
 * It used to be a fixed strip with one button on it: Approve all. That is
 * the wrong shape for what actually happens, which is that a long answer
 * comes back and about two thirds of it is right. So: tick the ones that
 * are, approve those, and the rest are still there to argue with.
 *
 * It can also be folded away and dragged taller, because twenty-five sheets
 * in a strip four lines deep is a scroll bar in a panel that already has
 * one, and because while you are telling the smith what to fix you want to
 * be looking at the list, not at four lines of it.
 */
const WAITING_MIN = 90;
const WAITING_MAX = 460;
const WAITING_DEFAULT = 176;
/** Remembered per browser: a GM who wants it tall wants it tall tomorrow. */
const WAITING_KEY = "ag.smith.waiting";

/** A number out of local storage, or the fallback. Never throws, never NaN. */
function rememberedSize(key: string, fallback: number): number {
  try {
    const n = Number(localStorage.getItem(key));
    return Number.isFinite(n) && n > 0 ? n : fallback;
  } catch { return fallback; }
}

export function WaitingList({ pending, finishing = 0, onOpen, onApprove, onDiscard, onShowFinishing }: {
  pending: AgNote[];
  /** How many are made but still waiting on a picture. */
  finishing?: number;
  onOpen: (id: string) => void;
  onApprove: (ids: string[]) => void | Promise<void>;
  onDiscard: (ids: string[]) => void | Promise<void>;
  onShowFinishing?: () => void;
}) {
  const [shut, setShut] = useState(false);
  const [height, setHeight] = useState(() => rememberedSize(`${WAITING_KEY}.h`, WAITING_DEFAULT));
  const [picked, setPicked] = useState<Set<string>>(new Set());
  // Discarding everything is not undoable, so it asks once. A second press
  // within a few seconds does it; anything else puts the question away.
  const [armed, setArmed] = useState(false);

  const here = new Set(pending.map((n) => n.id));
  // A sheet approved or deleted somewhere else stops being selected, rather
  // than leaving a count that counts things that have gone.
  const chosen = pending.filter((n) => picked.has(n.id));
  useEffect(() => {
    setPicked((was) => {
      const still = new Set(Array.from(was).filter((id) => here.has(id)));
      return still.size === was.size ? was : still;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pending.length, pending.map((n) => n.id).join(",")]);

  useEffect(() => {
    if (!armed) return;
    const t = setTimeout(() => setArmed(false), 4000);
    return () => clearTimeout(t);
  }, [armed]);

  /**
   * Dragging the top edge. Up is taller, because the list grows upward out
   * of the bottom of the panel.
   *
   * The listeners go on in the handler rather than in an effect. An effect
   * would need something to depend on to re-run, and the obvious something
   * (setting a ref and nudging state) does not re-render when the nudge
   * lands on the same value, so the drag would do nothing at all.
   */
  const startDrag = (e: React.PointerEvent) => {
    e.preventDefault();
    const grip = e.currentTarget as HTMLElement;
    const from = height, at = e.clientY;
    let last = from;
    let live = true;

    const stop = () => {
      if (!live) return;
      live = false;
      grip.removeEventListener("pointermove", move);
      grip.removeEventListener("pointerup", stop);
      grip.removeEventListener("pointercancel", stop);
      grip.removeEventListener("lostpointercapture", stop);
      window.removeEventListener("blur", stop);
      try { grip.releasePointerCapture(e.pointerId); } catch { /* already gone */ }
      try { localStorage.setItem(`${WAITING_KEY}.h`, String(last)); } catch { /* private window */ }
    };

    function move(ev: PointerEvent) {
      // The catch-all. Whatever swallowed the pointerup (a capture
      // somewhere else, a release over another window, a menu opening),
      // the button is not held any more, so the drag is over. Without
      // this the bar followed the mouse forever and the only way out was
      // to reload, which made resizing worse than not resizing.
      if (ev.buttons === 0) { stop(); return; }
      last = Math.min(WAITING_MAX, Math.max(WAITING_MIN, from + (at - ev.clientY)));
      setHeight(last);
    }

    // Captured on the grip itself, so every move and the release are
    // delivered here even when the pointer has long since left it.
    try { grip.setPointerCapture(e.pointerId); } catch { /* not capturable */ }
    grip.addEventListener("pointermove", move);
    grip.addEventListener("pointerup", stop);
    grip.addEventListener("pointercancel", stop);
    grip.addEventListener("lostpointercapture", stop);
    window.addEventListener("blur", stop);
  };

  if (!pending.length && !finishing) return null;

  const toggle = (id: string) => setPicked((was) => {
    const next = new Set(was);
    if (!next.delete(id)) next.add(id);
    return next;
  });
  const act = (fn: (ids: string[]) => void | Promise<void>, ids: string[]) => { setPicked(new Set()); setArmed(false); void fn(ids); };
  const all = pending.map((n) => n.id);
  const rest = all.filter((id) => !picked.has(id));

  return (
    <div className="border-t border-stone-800 shrink-0" data-testid="ag-smith-pending">
      {/* The drag handle doubles as the top border. Only when it is open:
          there is nothing to make taller when it is folded away. */}
      {!shut && pending.length > 0 && (
        <div
          className="h-2 -mt-1 cursor-ns-resize flex items-center justify-center group touch-none"
          onPointerDown={startDrag}
          title="Drag to resize"
          data-testid="ag-smith-pending-grip"
        >
          <GripHorizontal className="h-2.5 w-2.5 text-stone-700 group-hover:text-amber-600" />
        </div>
      )}

      <div className="flex items-center gap-1.5 px-3 py-1.5">
        <button
          type="button"
          onClick={() => setShut((v) => !v)}
          className="flex-1 min-w-0 text-left text-[10px] uppercase tracking-wide text-stone-500 hover:text-stone-300 inline-flex items-center gap-1"
          title={shut ? "Show them" : "Fold it away"}
          data-testid="ag-smith-pending-fold"
        >
          <ChevronDown className={`h-3 w-3 transition-transform ${shut ? "-rotate-90" : ""}`} />
          Waiting for you ({pending.length})
          {chosen.length > 0 && <span className="text-amber-500 normal-case tracking-normal">· {chosen.length} picked</span>}
        </button>

        {chosen.length > 0 ? (
          <>
            <button type="button" onClick={() => act(onApprove, chosen.map((n) => n.id))}
              className="text-[10px] text-emerald-400 hover:text-emerald-300 inline-flex items-center gap-1" data-testid="ag-smith-approve-picked">
              <Check className="h-3 w-3" /> Approve {chosen.length}
            </button>
            <button type="button" onClick={() => act(onDiscard, chosen.map((n) => n.id))}
              className="text-[10px] text-red-400 hover:text-red-300 inline-flex items-center gap-1" data-testid="ag-smith-discard-picked">
              <Trash2 className="h-3 w-3" /> Discard {chosen.length}
            </button>
            <button type="button" onClick={() => setPicked(new Set())}
              className="text-[10px] text-stone-500 hover:text-stone-300" data-testid="ag-smith-pick-none">
              Clear
            </button>
          </>
        ) : (
          <>
            <button type="button" onClick={() => act(onApprove, all)}
              className="text-[10px] text-amber-400 hover:text-amber-300 inline-flex items-center gap-1" data-testid="ag-smith-approve-all">
              <Check className="h-3 w-3" /> Approve all
            </button>
            <button type="button" onClick={() => (armed ? act(onDiscard, all) : setArmed(true))}
              className={`text-[10px] inline-flex items-center gap-1 ${armed ? "text-red-300 font-semibold" : "text-stone-500 hover:text-red-400"}`}
              title="Throw all of them away"
              data-testid="ag-smith-discard-all">
              <Trash2 className="h-3 w-3" /> {armed ? `Sure? Discard all ${pending.length}` : "Discard all"}
            </button>
          </>
        )}
      </div>

      {/* When some are picked, the buttons above act on those and the rest
          are still there. "Approve the other 22" is the move after that, and
          having to tick 22 boxes to get it is the thing this is meant to
          avoid. */}
      {!shut && chosen.length > 0 && rest.length > 0 && (
        <div className="flex items-center gap-2 px-3 pb-1 text-[10px] text-stone-500">
          <span>then the other {rest.length}:</span>
          <button type="button" onClick={() => act(onApprove, rest)} className="text-emerald-500 hover:text-emerald-300" data-testid="ag-smith-approve-rest">approve</button>
          <button type="button" onClick={() => act(onDiscard, rest)} className="text-red-500 hover:text-red-300" data-testid="ag-smith-discard-rest">discard</button>
        </div>
      )}

      {/* Still being finished. Not in the list, because a thing that is
          still being built is not a thing to approve, but never invisible
          either: the pass that finishes them lives in the server's memory,
          and a deploy halfway through would otherwise lose them. */}
      {!shut && finishing > 0 && (
        <div className="flex items-center gap-2 px-3 pb-1.5 text-[10px] text-stone-500" data-testid="ag-smith-finishing">
          <Loader2 className="h-3 w-3 shrink-0 animate-spin opacity-60" />
          <span className="flex-1 min-w-0 truncate">
            {finishing} more finishing, waiting on {finishing === 1 ? "its picture" : "their pictures"}.
          </span>
          {onShowFinishing && (
            <button type="button" onClick={onShowFinishing} className="shrink-0 text-stone-400 hover:text-amber-300" data-testid="ag-smith-show-finishing">
              show anyway
            </button>
          )}
        </div>
      )}

      {!shut && pending.length > 0 && (
        <div className="px-3 pb-2 overflow-y-auto" style={{ height }}>
          <div className="space-y-0.5">
            {pending.map((n) => {
              const on = picked.has(n.id);
              return (
                <div key={n.id} className={`flex items-center gap-1.5 text-[11px] group rounded px-1 -mx-1 ${on ? "bg-amber-500/10" : ""}`}>
                  <input
                    type="checkbox"
                    checked={on}
                    onChange={() => toggle(n.id)}
                    className="h-3 w-3 shrink-0 accent-amber-600 cursor-pointer"
                    aria-label={`Pick ${n.name}`}
                    data-testid={`ag-smith-pick-${n.id}`}
                  />
                  <button type="button" onClick={() => onOpen(n.id)} className="flex-1 min-w-0 text-left truncate text-stone-300 hover:text-amber-300 inline-flex items-center gap-1"
                    title="Open it and change anything you like">
                    <span className="truncate">{n.name}</span>
                    <ExternalLink className="h-2.5 w-2.5 opacity-0 group-hover:opacity-60 shrink-0" />
                  </button>
                  <span className="text-[10px] text-stone-600 shrink-0">{agTypeLabel(n.type)}</span>
                  <button type="button" onClick={() => act(onApprove, [n.id])} className="h-5 w-5 grid place-items-center text-stone-500 hover:text-emerald-400 shrink-0" title="Approve it">
                    <Check className="h-3 w-3" />
                  </button>
                  <button type="button" onClick={() => act(onDiscard, [n.id])} className="h-5 w-5 grid place-items-center text-stone-500 hover:text-red-400 shrink-0" title="Discard it">
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}

/**
 * The Item Smith, mounted once for the whole campaign.
 *
 * Here rather than inside the notes browser because the shortcut has to
 * work wherever you are. A shortcut that only works once you have opened
 * the panel the button is in is not a shortcut, and two mount points
 * would be two panels.
 *
 * Nothing at all for anybody but the one account the server names: no
 * panel, and no key listener either.
 */
export function ItemSmithHost({ campaignId }: { campaignId: string }) {
  // useAgMaybe, not useAg. A campaign page mounts this non-blocking, and
  // a non-blocking mount deliberately serves no context at all until the
  // store is ready, so useAg throws there, and it took the whole page down
  // with it. The other hosts beside this one all do the same.
  const ag = useAgMaybe();
  const smith = useItemSmith(ag?.viewer.userId ?? "");
  const open = useSmithOpen();
  useKeybind("panel.itemSmith", () => toggleSmith(), !!ag && smith.available);
  if (!ag || !smith.available || !open) return null;
  return <ItemSmithDialog campaignId={campaignId} onClose={closeSmith} />;
}
