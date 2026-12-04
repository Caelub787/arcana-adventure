// AA V3 free hotbar, per-user, per-campaign quick-access loadouts.
// 9 loadouts (0-8) of 10 slots each. A slot holds a character (opens their
// sheet) or a direct link to an item row (character inventory item, or a
// GM-assigned admin/My Library item). Replaces the V2-style battle hotbars,
// character-sheet hotbars, and GM character hotbar in V3 campaigns only.
import { useState, useEffect, useRef, useMemo } from "react";
import { useAuth } from "@/lib/AuthContext";
import { lastUser } from "@/agnostic/snapCache";
import { useKeybindMany } from "@/lib/keybinds";

const HOTBAR_SLOT_ACTIONS = Array.from({ length: 10 }, (_, i) => `hotbar.slot${i + 1}`);
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { api, gameWs } from "@/lib/api";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Dialog, DialogContent, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { Popover, PopoverContent, PopoverTrigger } from "@/components/ui/popover";
import { useToast } from "@/hooks/use-toast";
import { useIsMobile } from "@/hooks/use-mobile";
import { ChevronUp, ChevronDown, Plus, User, Package, ArrowLeft, X, Library, Filter, Eye, Dices, Flame, Zap, RotateCcw, Check, Music, Play, Square } from "lucide-react";
import { LazyItemImage, executeCharacterRollEntry } from "./GameComponents";
import { vitalBarColor } from "@/lib/vitalBarColor";
import { getHotbarPosition, setHotbarPosition, clearHotbarPosition, type HotbarPosition } from "@/lib/hotbarPosition";
import { centringOn, setCentring, centringShift } from "@/lib/screenFurniture";
import { isWoundSystem, woundSystemRules, type WoundSystemRules } from "@shared/systemRules";
import { isSwampySystem } from "@shared/systems";
import { SWAMPY_MAX_HOPE } from "@shared/swampy";
import { caAbilityRollLabel, caAuraOf, CA_SKILLS, caAttrValueToDieSides, caEffectiveSkillMod } from "@shared/ca";
import { AuraCurrentField } from "@/components/game/CAPanels";
import { getSound, SOUNDSCAPE_LIBRARY } from "@shared/soundscape";
import { soundscape, triggerSound } from "@/lib/soundscape";
import { AgHotbarSlot, AgHotbarPicker } from "@/agnostic/AgHotbar";

const NUM_LOADOUTS = 9;
const NUM_SLOTS = 10;

export interface FreeHotbarCharView {
  id: string;
  name: string;
  portrait: string | null;
  hp?: number;
  maxHp?: number;
  energy?: number;
  maxEnergy?: number;
  mana?: number;
  maxMana?: number;
  // Wound-system (C.A.) state, read through that system's own column.
  caWounds?: unknown;
  // Wound Capacity scales with Rank, read off this pool - see caWoundCapacityMax.
  caEnergyPool?: number | null;
  swampyWounds?: unknown;
  // Swampy: HP is shared above; Strain and Hope are its own tracks.
  swampyStrain?: number | null;
  swampyMaxStrain?: number | null;
  swampyHope?: number | null;
  canEdit?: boolean;
}

export interface FreeHotbarEntryView {
  id: string;
  loadoutIndex: number;
  slotIndex: number;
  characterId: string | null;
  itemId: string | null;
  /** C.A. only: one roll off a character's Ability tab. */
  rollEntryId?: string | null;
  /** C.A. only: one of characterId's skills, rolled live off its current mods. */
  skillKey?: string | null;
  /** Soundscape (GM only): a library sound, loops toggle in the mix, one-shots play for all. */
  soundId?: string | null;
  /** Agnostic systems: "note:<id>" (a sheet), "action:<id>" (a button / roll) or "item:<characterId>:<itemId>" (one of their items). */
  agnosticRef?: string | null;
  character: FreeHotbarCharView | null;
  item: any | null;
  rollEntry?: any | null;
  sourceCharacter: { id: string; name: string; portrait: string | null; caAbilityName?: string | null } | null;
}

// Compact stacked HP/Energy/Mana bars for character slot tiles + peek panel.
// `medium` is a touch taller than `thin`, used for C.A.'s 2-bar tile display,
// which has the vertical room to be a bit more noticeable than V3's 3-bar one.
function StatBar({ value, max, color, thin, medium }: { value: number; max: number; color: string; thin?: boolean; medium?: boolean }) {
  const pct = max > 0 ? Math.max(0, Math.min(100, (value / max) * 100)) : 0;
  const heightClass = medium ? 'h-[5px]' : thin ? 'h-[3px]' : 'h-2';
  return (
    <div className={`w-full ${heightClass} bg-black/60 ${medium || !thin ? 'rounded-sm' : ''} overflow-hidden`}>
      <div className={`h-full ${color}`} style={{ width: `${pct}%` }} />
    </div>
  );
}

function CharStatBars({ char, thin, woundRules, isSwampy }: { char: FreeHotbarCharView; thin?: boolean; woundRules?: WoundSystemRules | null; isSwampy?: boolean }) {
  // Swampy keeps HP but has no mana; its second and third tracks are Strain
  // and Hope, which is what a player actually watches between rolls.
  if (isSwampy) {
    const maxStrain = Math.max(1, char.swampyMaxStrain ?? 6);
    const strain = Math.max(0, Math.min(maxStrain, char.swampyStrain ?? 0));
    return (
      <div className={thin ? 'space-y-0.5' : 'space-y-1.5'}>
        <StatBar value={char.hp ?? 0} max={char.maxHp ?? 0} color={vitalBarColor(char.hp ?? 0, char.maxHp ?? 0)} thin={thin} medium={thin} />
        <StatBar value={strain} max={maxStrain} color="bg-violet-500" thin={thin} medium={thin} />
        <StatBar value={char.swampyHope ?? 0} max={SWAMPY_MAX_HOPE} color="bg-amber-400" thin={thin} medium={thin} />
      </div>
    );
  }
  // C.A. has no mana, show HP + Energy instead of the three-bar default.
  if (woundRules) {
    return (
      <div className={thin ? 'space-y-0.5' : 'space-y-1.5'}>
        <StatBar value={char.hp ?? 0} max={char.maxHp ?? 0} color={vitalBarColor(char.hp ?? 0, char.maxHp ?? 0)} thin={thin} medium={thin} />
        <StatBar value={char.energy ?? 0} max={char.maxEnergy ?? 0} color="bg-cyan-500" thin={thin} medium={thin} />
      </div>
    );
  }
  if (char.maxHp == null) return null;
  return (
    <div className={thin ? 'space-y-px' : 'space-y-1.5'}>
      <StatBar value={char.hp ?? 0} max={char.maxHp ?? 0} color={vitalBarColor(char.hp ?? 0, char.maxHp ?? 0)} thin={thin} />
      <StatBar value={char.energy ?? 0} max={char.maxEnergy ?? 0} color="bg-cyan-500" thin={thin} />
      <StatBar value={char.mana ?? 0} max={char.maxMana ?? 0} color="bg-fuchsia-400" thin={thin} />
    </div>
  );
}

interface V3FreeHotbarProps {
  campaignId: string;
  isGM: boolean;
  onOpenCharacterSheet: (characterId: string, opts?: { toggle?: boolean }) => void;
  onOpenItem: (item: any, sourceCharacterId: string | null) => void;
  // Campaign system slug ('aa-v3', 'ca', 'swampy', ...), swaps the
  // HP/Energy/Mana stat-bar display for the wound systems' Wounds/Energy
  // display where relevant.
  campaignSystem?: string;
  /** Agnostic systems: slots hold the campaign's sheets and their buttons instead of characters and items. */
  agnostic?: boolean;
}

export function V3FreeHotbar({ campaignId, isGM, onOpenCharacterSheet, onOpenItem, campaignSystem, agnostic }: V3FreeHotbarProps) {
  // Agnostic slots press themselves (they know their sheet / button); the digit keys reach them here.
  const agPress = useRef<Map<number, () => void>>(new Map());
  // A slot pressed before the bar had loaded.
  const pendingSlot = useRef<number | null>(null);
  // Sound slots light up while their loop is in the Soundscape mix.
  const [, setSoundscapeTick] = useState(0);
  useEffect(() => soundscape.subscribe(() => setSoundscapeTick((t) => t + 1)), []);
  const woundRules = isWoundSystem(campaignSystem) ? woundSystemRules(campaignSystem) : null;
  const isSwampy = isSwampySystem(campaignSystem);
  const isMobile = useIsMobile();
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [loadout, setLoadout] = useState(() => {
    // Distinguish "never saved" from "explicitly saved 0" - Number(null) is
    // 0, so reading the raw string first is what lets a first-ever visit to
    // this campaign default to loadout 1 instead of 0, while a real saved
    // preference (0 included) is still remembered afterward.
    const raw = localStorage.getItem(`aa-free-hotbar-loadout-${campaignId}`);
    if (raw === null) return 1;
    const saved = Number(raw);
    return Number.isInteger(saved) && saved >= 0 && saved < NUM_LOADOUTS ? saved : 1;
  });
  const [pickerSlot, setPickerSlot] = useState<number | null>(null);
  const [removeTarget, setRemoveTarget] = useState<FreeHotbarEntryView | null>(null);
  const [peekCharId, setPeekCharId] = useState<string | null>(null);
  const hHeld = useRef(false);
  const holdTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const holdArmed = useRef(false);

  useEffect(() => {
    localStorage.setItem(`aa-free-hotbar-loadout-${campaignId}`, String(loadout));
  }, [loadout, campaignId]);

  // Free-floating position, per device (see lib/hotbarPosition). Holding the
  // grip handle drags the whole bar; null means "use the default docked
  // position" (bottom-center desktop / bottom-right mobile, unchanged).
  const hotbarRef = useRef<HTMLDivElement | null>(null);
  const [customPos, setCustomPos] = useState<HotbarPosition | null>(() => getHotbarPosition());
  // Same switch as the calendar's, same store, same meaning: this device
  // centres in the open space rather than on the window.
  const [centred, setCentred] = useState(() => centringOn());
  const [openShift, setOpenShift] = useState(0);
  useEffect(() => {
    const heard = () => setCentred(centringOn());
    window.addEventListener("arcana-centring-changed", heard);
    return () => window.removeEventListener("arcana-centring-changed", heard);
  }, []);
  useEffect(() => {
    if (customPos) { setOpenShift(0); return; }
    const fit = () => setOpenShift(centringShift(hotbarRef.current, centred));
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(document.documentElement);
    if (hotbarRef.current) watch.observe(hotbarRef.current);
    window.addEventListener("resize", fit);
    // The furniture that matters here (the side panel, the player cards)
    // comes and goes, and an observer set up now is not watching an element
    // that does not exist yet.
    const beat = setInterval(fit, 1000);
    return () => { watch.disconnect(); window.removeEventListener("resize", fit); clearInterval(beat); };
  }, [centred, customPos]);
  const [resetPopoverOpen, setResetPopoverOpen] = useState(false);
  const dragState = useRef<{ dragging: boolean; startX: number; startY: number; baseX: number; baseY: number }>({
    dragging: false, startX: 0, startY: 0, baseX: 0, baseY: 0,
  });

  const clampHotbarPos = (x: number, y: number): HotbarPosition => {
    const el = hotbarRef.current;
    const w = el?.offsetWidth ?? 300;
    const h = el?.offsetHeight ?? 80;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    return { x: Math.max(0, Math.min(vw - w, x)), y: Math.max(0, Math.min(vh - h, y)) };
  };

  // Right-click opens the reset popover, but touch devices have no
  // right-click - a double press on the grip is the touch equivalent, so
  // it's tracked here from plain pointerdown timing/position (works for
  // mouse too, as an alternate trigger alongside the context menu).
  const lastGripTapRef = useRef<{ time: number; x: number; y: number } | null>(null);

  // Dragging starts immediately on press - there's no other action on this
  // handle (a click does nothing) to disambiguate from, so the artificial
  // hold delay this used to have only made the bar feel like it took a
  // beat to start following the cursor.
  const handleGripPointerDown = (e: React.PointerEvent) => {
    const el = hotbarRef.current;
    if (!el) return;

    const now = Date.now();
    const lastTap = lastGripTapRef.current;
    const isDoubleTap =
      !!lastTap &&
      now - lastTap.time < 350 &&
      Math.abs(e.clientX - lastTap.x) < 24 &&
      Math.abs(e.clientY - lastTap.y) < 24;
    lastGripTapRef.current = { time: now, x: e.clientX, y: e.clientY };

    if (isDoubleTap) {
      lastGripTapRef.current = null;
      setResetPopoverOpen((v) => !v);
      return;
    }

    const rect = el.getBoundingClientRect();
    try { (e.target as HTMLElement).setPointerCapture(e.pointerId); } catch {}
    dragState.current = {
      dragging: true,
      startX: e.clientX,
      startY: e.clientY,
      baseX: rect.left,
      baseY: rect.top,
    };
    // Switch into "custom position" layout mode (left/top instead of the
    // docked bottom/centered classes) up front, via a single state update,
    // so every subsequent move during this drag can write el.style
    // directly without fighting the docked layout's own positioning.
    if (!customPos) setCustomPos({ x: rect.left, y: rect.top });
  };
  // While dragging, position is written straight to the DOM instead of
  // through React state - a setState per pointermove forces the whole
  // hotbar (every slot, every stat bar) to re-render on each pixel of
  // movement, which is what made the drag visibly lag behind the cursor.
  // The state update is deferred to pointerup, once movement has stopped.
  const pendingDragPos = useRef<HotbarPosition | null>(null);
  const handleGripPointerMove = (e: React.PointerEvent) => {
    if (!dragState.current.dragging) return;
    const dx = e.clientX - dragState.current.startX;
    const dy = e.clientY - dragState.current.startY;
    const pos = clampHotbarPos(dragState.current.baseX + dx, dragState.current.baseY + dy);
    pendingDragPos.current = pos;
    const el = hotbarRef.current;
    if (el) {
      el.style.left = `${pos.x}px`;
      el.style.top = `${pos.y}px`;
    }
  };
  const handleGripPointerUp = (e: React.PointerEvent) => {
    if (dragState.current.dragging) {
      dragState.current.dragging = false;
      try { (e.target as HTMLElement).releasePointerCapture(e.pointerId); } catch {}
      const pos = pendingDragPos.current;
      pendingDragPos.current = null;
      if (pos) {
        setHotbarPosition(pos);
        setCustomPos(pos);
      }
    }
  };
  const handleGripContextMenu = (e: React.MouseEvent) => {
    e.preventDefault();
    setResetPopoverOpen((v) => !v);
  };
  const handleResetHotbarPosition = () => {
    clearHotbarPosition();
    setCustomPos(null);
    setResetPopoverOpen(false);
  };

  const resetPopoverRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    if (!resetPopoverOpen) return;
    const close = (e: PointerEvent) => {
      if (resetPopoverRef.current?.contains(e.target as Node)) return;
      setResetPopoverOpen(false);
    };
    document.addEventListener('pointerdown', close);
    return () => document.removeEventListener('pointerdown', close);
  }, [resetPopoverOpen]);

  // Keyboard shortcuts: each slot has a bindable key (Settings > Keyboard
  // shortcuts; 1-9 and 0 by default). Holding H while pressing a digit
  // switches loadouts instead. Plain keys are ignored while typing.
  const openSlotByKeyRef = useRef<(slotIndex: number) => void>(() => {});
  useKeybindMany(HOTBAR_SLOT_ACTIONS, (actionId, e) => {
    const digit = /^Digit[0-9]$/.test(e.code) ? Number(e.code.slice(5)) : null;
    if (hHeld.current && digit !== null) {
      if (digit <= 8) setLoadout(digit);
      return;
    }
    openSlotByKeyRef.current(Number(actionId.slice('hotbar.slot'.length)) - 1);
  });
  useEffect(() => {
    const isTyping = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      return !!t && (t.tagName === 'INPUT' || t.tagName === 'TEXTAREA' || t.tagName === 'SELECT' || t.isContentEditable);
    };
    const down = (e: KeyboardEvent) => {
      if (isTyping(e)) return;
      if (e.key === 'h' || e.key === 'H') hHeld.current = true;
      else if (hHeld.current && /^[0-9]$/.test(e.key)) {
        // H + a digit that isn't bound to a hotbar slot still switches loadouts.
        e.preventDefault();
        if (/^[0-8]$/.test(e.key)) setLoadout(Number(e.key));
      }
    };
    const up = (e: KeyboardEvent) => {
      if (e.key === 'h' || e.key === 'H') hHeld.current = false;
    };
    const blur = () => { hHeld.current = false; };
    window.addEventListener('keydown', down);
    window.addEventListener('keyup', up);
    window.addEventListener('blur', blur);
    return () => {
      window.removeEventListener('keydown', down);
      window.removeEventListener('keyup', up);
      window.removeEventListener('blur', blur);
    };
  }, []);

  // The bar opens on this browser's last copy of it (per person, per campaign)
  // so its slots are there - and pressable - the moment the page loads; the
  // server's copy replaces it as soon as it arrives.
  const { user: me } = useAuth();
  // Who was signed in last, read straight from storage. `me` arrives a round
  // trip later, and a query only ever consults `initialData` on its first
  // render - so keying the cache on `me` meant the saved bar was never once
  // used on a cold load, and the slots sat unknown until the server replied.
  const [lastUserId] = useState(() => lastUser());
  const cacheUserId = me?.id || lastUserId;
  const hotbarCacheKey = cacheUserId ? `free-hotbar-cache:${cacheUserId}:${campaignId}` : null;
  const { data: entriesData, isFetched: entriesFetched } = useQuery<FreeHotbarEntryView[]>({
    queryKey: ['free-hotbar', campaignId],
    queryFn: () => api.getFreeHotbar(campaignId),
    initialData: () => {
      if (!hotbarCacheKey) return undefined;
      try { const raw = localStorage.getItem(hotbarCacheKey); return raw ? JSON.parse(raw) as FreeHotbarEntryView[] : undefined; } catch { return undefined; }
    },
    initialDataUpdatedAt: 0,
  });
  const entries = entriesData ?? [];
  // Until the bar is known, a press can't tell an empty slot from a full one.
  const entriesKnown = entriesData !== undefined;
  // Opened on a bar belonging to whoever was signed in last, and it turns out
  // to be someone else: drop it rather than show one person's slots to
  // another. The server's copy is already on its way.
  useEffect(() => {
    if (!me?.id || !lastUserId || me.id === lastUserId) return;
    queryClient.removeQueries({ queryKey: ['free-hotbar', campaignId] });
  }, [me?.id, lastUserId, campaignId, queryClient]);
  useEffect(() => {
    if (!hotbarCacheKey || !entriesFetched || !entriesData) return;
    try { localStorage.setItem(hotbarCacheKey, JSON.stringify(entriesData)); } catch { /* storage full or blocked */ }
  }, [hotbarCacheKey, entriesFetched, entriesData]);

  // Live stat overlay: the campaign characters query is invalidated by the
  // character-update WebSocket flow, so merging its hp/energy/mana values on
  // top of the hotbar snapshot keeps the slot bars current during play.
  const { data: liveChars } = useQuery<any[]>({
    queryKey: [`/api/campaigns/${campaignId}/characters`],
  });
  const liveCharMap = useMemo(() => {
    const map = new Map<string, any>();
    for (const c of liveChars ?? []) map.set(c.id, c);
    return map;
  }, [liveChars]);
  const mergeLive = (char: FreeHotbarCharView): FreeHotbarCharView => {
    const live = liveCharMap.get(char.id);
    if (!live) return char;
    return {
      ...char,
      hp: live.hp ?? char.hp,
      maxHp: live.maxHp ?? char.maxHp,
      energy: live.energy ?? char.energy,
      maxEnergy: live.maxEnergy ?? char.maxEnergy,
      mana: live.mana ?? char.mana,
      maxMana: live.maxMana ?? char.maxMana,
      caWounds: live.caWounds ?? char.caWounds,
      caEnergyPool: live.caEnergyPool ?? char.caEnergyPool,
      swampyWounds: live.swampyWounds ?? char.swampyWounds,
      swampyStrain: live.swampyStrain ?? char.swampyStrain,
      swampyMaxStrain: live.swampyMaxStrain ?? char.swampyMaxStrain,
      swampyHope: live.swampyHope ?? char.swampyHope,
      // live.portrait can be a genuine null (no portrait set) while char.portrait
      // already carries the species-default fallback resolved server-side, // an empty live value must not clobber that fallback.
      portrait: live.portrait || char.portrait,
      name: live.name ?? char.name,
    };
  };

  const setSlotMutation = useMutation({
    mutationFn: (data: { loadoutIndex: number; slotIndex: number; characterId?: string | null; itemId?: string | null; rollEntryId?: string | null; skillKey?: string | null; soundId?: string | null; agnosticRef?: string | null }) =>
      api.setFreeHotbarSlot(campaignId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['free-hotbar', campaignId] });
      setPickerSlot(null);
    },
    onError: (err: any) => {
      toast({ title: "Couldn't assign slot", description: err?.message || 'Failed', variant: 'destructive' });
    },
  });

  const removeMutation = useMutation({
    mutationFn: (entryId: string) => api.deleteFreeHotbarEntry(campaignId, entryId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['free-hotbar', campaignId] });
      setRemoveTarget(null);
    },
  });

  const currentEntries = useMemo(() => {
    const map = new Map<number, FreeHotbarEntryView>();
    for (const e of entries) {
      if (e.loadoutIndex === loadout) map.set(e.slotIndex, e);
    }
    return map;
  }, [entries, loadout]);

  const startHold = (entry: FreeHotbarEntryView) => {
    holdArmed.current = false;
    holdTimer.current = setTimeout(() => { holdArmed.current = true; }, 550);
  };
  const endHold = (entry: FreeHotbarEntryView) => {
    if (holdTimer.current) { clearTimeout(holdTimer.current); holdTimer.current = null; }
    if (holdArmed.current) {
      // Leave holdArmed set: on desktop the click event still fires after
      // pointerup, and the click handler consumes+resets the flag so the
      // hold doesn't also open the sheet/item over the remove dialog.
      setRemoveTarget(entry);
      return true; // consumed as a hold
    }
    return false;
  };
  const cancelHold = () => {
    if (holdTimer.current) { clearTimeout(holdTimer.current); holdTimer.current = null; }
    holdArmed.current = false;
  };

  // The owning character's picture for an ability-roll slot, preferring the
  // live one so a portrait change shows up without a refresh.
  const rollOwnerPortrait = (entry: FreeHotbarEntryView): string | null => {
    const ownerId = entry.rollEntry?.ownerId || entry.sourceCharacter?.id;
    return (ownerId ? liveCharMap.get(ownerId)?.portrait : null) || entry.sourceCharacter?.portrait || null;
  };

  // What the slot is, in words. The tile only has room for a picture and
  // seven characters, so the rest lives on hover.
  const slotTitle = (entry?: FreeHotbarEntryView): string | undefined => {
    if (!entry) return undefined;
    if (entry.character) return entry.character.name;
    if (entry.item) return entry.item.name;
    if (entry.rollEntry) return caAbilityRollLabel(entry.sourceCharacter, entry.rollEntry);
    if (entry.skillKey) return CA_SKILLS.find((s) => s.key === entry.skillKey)?.name ?? entry.skillKey;
    if (entry.soundId) {
      const def = getSound(entry.soundId);
      return def ? `${def.name}, ${def.loop && def.kind !== 'sfx' ? 'toggle in the mix' : 'play for everyone'}` : undefined;
    }
    return undefined;
  };

  const handleSlotClick = (slotIndex: number) => {
    const entry = currentEntries.get(slotIndex);
    // Pressed before the bar has loaded: do it once it has (never "nothing here").
    if (!entriesKnown) { pendingSlot.current = slotIndex; return; }
    if (!entry) { setPickerSlot(slotIndex); return; }
    if (entry.agnosticRef) { agPress.current.get(slotIndex)?.(); return; }
    if (entry.soundId) {
      triggerSound(entry.soundId, { isGM });
      return;
    }
    if (entry.characterId && entry.character) {
      if (entry.character.canEdit === false) {
        setPeekCharId(entry.characterId);
      } else {
        onOpenCharacterSheet(entry.characterId);
      }
    } else if (entry.item) {
      onOpenItem(entry.item, entry.item.characterId || null);
    } else if (entry.rollEntry) {
      // An ability roll goes off where you press it. The character it belongs
      // to comes from the live campaign list so the roll picks up whatever
      // that character's attributes and skills are right now, not what they
      // were when the slot was filled.
      const owner = liveCharMap.get(entry.rollEntry.ownerId) || entry.sourceCharacter;
      executeCharacterRollEntry(entry.rollEntry, {
        character: owner,
        campaignSystem,
        label: caAbilityRollLabel(owner, entry.rollEntry),
      });
    } else if (entry.skillKey) {
      // A skill roll, same as pressing it on the sheet: 1d{attribute die} +
      // current skill mod (plus any active wound effect), read off the live
      // character so gear/wounds/level-ups since the slot was filled apply.
      const skillDef = CA_SKILLS.find((s) => s.key === entry.skillKey);
      const owner = (entry.characterId && liveCharMap.get(entry.characterId)) || null;
      if (skillDef && owner) {
        const attrVal = (owner[skillDef.parent] as number) || 0;
        const dieType = `d${caAttrValueToDieSides(attrVal)}`;
        const woundEffect = woundRules ? woundRules.woundStatEffectTotal(woundRules.woundsOf(owner), skillDef.key) : 0;
        const mod = caEffectiveSkillMod(owner, skillDef.key) + woundEffect;
        gameWs.sendDiceRoll(dieType, mod, skillDef.name, owner.id);
      }
    }
  };

  // Digit shortcut: only opens assigned slots; an empty slot does nothing
  // (unlike a click, which opens the picker). Pressing it again for a
  // character sheet that's already open closes it instead of doing nothing -
  // a toggle, same as re-pressing a taskbar shortcut. Scoped to the keyboard
  // path only: a mouse click on the tile keeps bringing an open sheet to
  // front (handleSlotClick, below), since burying a sheet you clicked on by
  // accident would be surprising.
  // The bar has loaded: carry out a press made while it was loading - on a slot
  // that turns out to hold something (an empty one just stays put).
  useEffect(() => {
    if (!entriesKnown || pendingSlot.current === null) return;
    const slot = pendingSlot.current;
    pendingSlot.current = null;
    if (currentEntries.get(slot)) handleSlotClick(slot);
  }); // eslint-disable-line react-hooks/exhaustive-deps

  openSlotByKeyRef.current = (slotIndex: number) => {
    if (!entriesKnown) { pendingSlot.current = slotIndex; return; }
    const entry = currentEntries.get(slotIndex);
    if (!entry) return;
    if (entry.characterId && entry.character && entry.character.canEdit !== false) {
      onOpenCharacterSheet(entry.characterId, { toggle: true });
      return;
    }
    handleSlotClick(slotIndex);
  };

  return (
    <div
      ref={hotbarRef}
      className={customPos ? 'fixed z-30 pointer-events-auto' : `fixed bottom-[calc(0.5rem+var(--sa-b))] sm:bottom-[calc(1rem+var(--sa-b))] z-30 pointer-events-auto ${isMobile ? 'right-[calc(0.5rem+var(--sa-r))]' : 'left-1/2'}`}
      // Docked and centred, the bar can centre itself in the part of the
      // screen nothing is sitting on rather than on the window: a folding
      // phone's middle is somewhere under the player cards or the side
      // panel. Off on a desktop, where the two are the same thing.
      // See lib/screenFurniture.
      style={customPos ? { left: customPos.x, top: customPos.y }
        : (!isMobile ? { transform: `translateX(calc(-50% + ${openShift}px))` } : undefined)}
      data-testid="v3-free-hotbar"
    >
      <div className="chrome-frame chrome-frame-lg relative flex items-center gap-1 sm:gap-2 bg-stone-900/95 border border-stone-700 rounded-xl p-1 sm:p-2 pb-2.5 sm:pb-3 shadow-xl backdrop-blur-sm">
        {/* Move handle - a solid swipe-style bar (like a phone's home
            indicator) at the bottom-middle of the hotbar. Hold it to drag the
            whole bar to a new spot, saved on this device only; right-click
            (or a double press, for touch devices with no right-click) pops
            a small "Reset Position" menu instead of leaving a second button
            on-screen. */}
        <div
          className="absolute left-1/2 -translate-x-1/2 bottom-1 w-10 h-1.5 rounded-full bg-stone-500/70 hover:bg-amber-500/80 active:bg-amber-400 cursor-grab active:cursor-grabbing touch-none"
          onPointerDown={handleGripPointerDown}
          onPointerMove={handleGripPointerMove}
          onPointerUp={handleGripPointerUp}
          onPointerCancel={handleGripPointerUp}
          onContextMenu={handleGripContextMenu}
          title="Drag to move the hotbar. Right-click or double press to reset its position."
          aria-label="Move hotbar"
          data-testid="button-hotbar-move-handle"
        />
        {resetPopoverOpen && (
          <div
            ref={resetPopoverRef}
            className="absolute left-1/2 -translate-x-1/2 bottom-4 z-10 bg-stone-800 border border-stone-600 rounded-md shadow-lg py-1"
            data-testid="popover-reset-hotbar-position"
          >
            <button
              type="button"
              onClick={handleResetHotbarPosition}
              disabled={!customPos}
              className="flex items-center gap-1.5 px-2.5 py-1 rounded text-xs text-stone-300 hover:text-amber-400 hover:bg-stone-700 disabled:opacity-40 disabled:hover:text-stone-300 disabled:hover:bg-transparent whitespace-nowrap"
              data-testid="button-reset-hotbar-position"
            >
              <RotateCcw className="h-3 w-3" /> Reset Position
            </button>
            {/* The same switch as the calendar's, because it is the same
                switch: one choice per device about what "centred" means. */}
            <button
              type="button"
              onClick={() => { setCentring(!centred); setCentred(!centred); }}
              className="flex items-start gap-1.5 px-2.5 py-1 rounded text-left text-xs text-stone-300 hover:text-amber-400 hover:bg-stone-700 max-w-[15rem]"
              data-testid="button-hotbar-centre-open-space"
            >
              <Check className={`h-3 w-3 mt-0.5 shrink-0 ${centred ? "text-amber-400" : "text-transparent"}`} />
              <span>
                Centre in the open space
                <span className="block text-[10px] text-stone-500 leading-snug">This device only.</span>
              </span>
            </button>
          </div>
        )}
        {/* Loadout switcher */}
        <div className="flex flex-col items-center mr-0.5 sm:mr-1 select-none">
          <button
            onClick={() => setLoadout((l) => (l + 1) % NUM_LOADOUTS)}
            className="chrome-btn hover:text-amber-400 p-0.5"
            data-testid="button-loadout-up"
            aria-label="Next loadout"
          >
            <ChevronUp className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          </button>
          <span className="text-amber-400 font-bold text-xs sm:text-sm w-4 sm:w-5 text-center" data-testid="text-loadout-index">{loadout}</span>
          <button
            onClick={() => setLoadout((l) => (l + NUM_LOADOUTS - 1) % NUM_LOADOUTS)}
            className="chrome-btn hover:text-amber-400 p-0.5"
            data-testid="button-loadout-down"
            aria-label="Previous loadout"
          >
            <ChevronDown className="h-3.5 w-3.5 sm:h-4 sm:w-4" />
          </button>
        </div>

        {/* Slots, 10 per loadout; wraps to 2 rows of 5 when a single row can't fit */}
        <div className="grid grid-cols-5 xl:grid-cols-10 gap-1 sm:gap-2">
        {Array.from({ length: NUM_SLOTS }).map((_, slotIndex) => {
          const entry = currentEntries.get(slotIndex);
          // A slot holding a character is that player's info, so it takes
          // their aura instead of the generic frame - the same colour their
          // sheet, tracker and beacon already use.
          // Read off the live character rather than the slot's snapshot, so
          // changing an aura shows up here without a refresh, the same way the
          // stat bars already do.
          const slotLive = entry?.character ? liveCharMap.get(entry.character.id) : null;
          const slotAura = slotLive?.caAuraColor ? caAuraOf(slotLive) : null;
          if (entry?.agnosticRef) {
            return (
              <div key={slotIndex} className="relative">
                <AgHotbarSlot
                  agRef={entry.agnosticRef}
                  className="chrome-frame relative w-10 h-10 sm:w-14 sm:h-14 rounded-lg border-2 flex items-center justify-center overflow-hidden transition-all duration-200 hover:scale-105 select-none touch-none border-amber-600 bg-stone-800 hover:border-amber-500 disabled:opacity-50"
                  onRemove={() => removeMutation.mutate(entry.id)}
                  registerPress={(fn) => { if (fn) agPress.current.set(slotIndex, fn); else agPress.current.delete(slotIndex); }}
                  testId={`free-hotbar-slot-${slotIndex}`}
                />
              </div>
            );
          }
          return (
            <div key={slotIndex} className="relative">
              <button
                onClick={() => {
                  if (holdArmed.current) { holdArmed.current = false; return; }
                  handleSlotClick(slotIndex);
                }}
                onPointerDown={() => { if (entry) startHold(entry); }}
                onPointerUp={(e) => {
                  if (entry && endHold(entry)) { e.preventDefault(); e.stopPropagation(); }
                }}
                onPointerLeave={cancelHold}
                onPointerCancel={cancelHold}
                onContextMenu={(e) => { if (entry) { e.preventDefault(); setRemoveTarget(entry); } }}
                title={slotTitle(entry)}
                className={`chrome-frame relative w-10 h-10 sm:w-14 sm:h-14 rounded-lg border-2 flex items-center justify-center overflow-hidden transition-all duration-200 hover:scale-105 select-none touch-none ${
                  entry ? 'border-amber-600 bg-stone-800 hover:border-amber-500' : 'border-stone-600 bg-stone-800/50 hover:border-stone-500 hover:bg-stone-700/50'
                }`}
                style={slotAura ? { borderColor: slotAura.color } : undefined}
                data-testid={`free-hotbar-slot-${slotIndex}`}
              >
                {slotAura && (
                  <AuraCurrentField {...slotAura} count={4} />
                )}
                {entry ? (
                  entry.character ? (() => {
                    // Merge in live character data (not just the snapshot the
                    // slot was assigned with) so a portrait change shows up
                    // here immediately, same as the stat bars already do.
                    const liveEntryChar = mergeLive(entry.character);
                    return (
                    <div className="relative w-full h-full pointer-events-none">
                      {liveEntryChar.portrait ? (
                        <img src={liveEntryChar.portrait} alt={liveEntryChar.name} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full flex items-center justify-center">
                          <User className="h-5 w-5 sm:h-6 sm:w-6 text-amber-500" />
                        </div>
                      )}
                      <div className="absolute bottom-0 left-0 right-0" data-testid={`free-hotbar-slot-${slotIndex}-bars`}>
                        <CharStatBars char={liveEntryChar} thin woundRules={woundRules} isSwampy={isSwampy} />
                      </div>
                    </div>
                    );
                  })() : entry.item ? (
                    entry.item.image ? (
                      <img src={entry.item.image} alt={entry.item.name} className="w-full h-full object-cover pointer-events-none" />
                    ) : (
                      <LazyItemImage itemId={entry.item.id} itemType={entry.item.itemType} />
                    )
                  ) : entry.rollEntry ? (
                    // An ability roll: whose ability it is behind, which roll
                    // it is in front. The portrait is dimmed right down so the
                    // roll's name stays readable at 40px.
                    <div className="relative w-full h-full pointer-events-none">
                      {rollOwnerPortrait(entry) ? (
                        <img src={rollOwnerPortrait(entry)!} alt="" className="w-full h-full object-cover opacity-40" />
                      ) : null}
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5">
                        <Dices className="h-4 w-4 sm:h-5 sm:w-5" style={{ color: "var(--ca-gilt-bright)" }} />
                        <span className="hidden sm:block text-[8px] leading-none px-0.5 w-full text-center truncate text-stone-200">
                          {entry.rollEntry.name}
                        </span>
                      </div>
                    </div>
                  ) : entry.soundId ? (
                    // A Soundscape sound: lit while that loop is in the mix.
                    (() => {
                      const def = getSound(entry.soundId);
                      const live = soundscape.state.layers.some((l) => l.soundId === entry.soundId);
                      return (
                        <div className={`relative w-full h-full pointer-events-none flex flex-col items-center justify-center gap-0.5 ${live ? 'bg-amber-600/30' : ''}`}>
                          {def?.kind === 'sfx' ? (
                            <Zap className="h-4 w-4 sm:h-5 sm:w-5" style={{ color: "var(--ca-gilt-bright)" }} />
                          ) : (
                            <Music className={`h-4 w-4 sm:h-5 sm:w-5 ${live ? 'animate-pulse' : ''}`} style={{ color: "var(--ca-gilt-bright)" }} />
                          )}
                          <span className="hidden sm:block text-[8px] leading-none px-0.5 w-full text-center truncate text-stone-200">
                            {def?.name ?? entry.soundId}
                          </span>
                        </div>
                      );
                    })()
                  ) : entry.skillKey ? (
                    // A skill roll: same layout as an ability roll tile, whose
                    // character it is behind, which skill in front.
                    <div className="relative w-full h-full pointer-events-none">
                      {rollOwnerPortrait(entry) ? (
                        <img src={rollOwnerPortrait(entry)!} alt="" className="w-full h-full object-cover opacity-40" />
                      ) : null}
                      <div className="absolute inset-0 flex flex-col items-center justify-center gap-0.5">
                        <Zap className="h-4 w-4 sm:h-5 sm:w-5" style={{ color: "var(--ca-gilt-bright)" }} />
                        <span className="hidden sm:block text-[8px] leading-none px-0.5 w-full text-center truncate text-stone-200">
                          {CA_SKILLS.find((s) => s.key === entry.skillKey)?.name ?? entry.skillKey}
                        </span>
                      </div>
                    </div>
                  ) : null
                ) : (
                  <Plus className="h-5 w-5 sm:h-6 sm:w-6" style={{ color: "var(--ca-gilt-dim)" }} />
                )}
              </button>
              {/* Source-character badge on items from a character's inventory,
                  and on ability/skill rolls, which always belong to a character. */}
              {(entry?.item || entry?.rollEntry || entry?.skillKey) && entry.sourceCharacter && (
                <TooltipProvider>
                  <Tooltip>
                    <TooltipTrigger asChild>
                      <div
                        className="absolute -top-1 -right-1 sm:-top-1.5 sm:-right-1.5 w-4 h-4 sm:w-5 sm:h-5 rounded-full border border-amber-600 bg-stone-900 overflow-hidden flex items-center justify-center"
                        data-testid={`free-hotbar-slot-${slotIndex}-source-badge`}
                      >
                        {(liveCharMap.get(entry.sourceCharacter.id)?.portrait || entry.sourceCharacter.portrait) ? (
                          <img src={liveCharMap.get(entry.sourceCharacter.id)?.portrait || entry.sourceCharacter.portrait} alt={entry.sourceCharacter.name} className="w-full h-full object-cover" />
                        ) : (
                          <User className="h-3 w-3 text-amber-500" />
                        )}
                      </div>
                    </TooltipTrigger>
                    <TooltipContent side="top" className="bg-stone-800 border-stone-700 text-stone-200">
                      <p>{entry.sourceCharacter.name}</p>
                    </TooltipContent>
                  </Tooltip>
                </TooltipProvider>
              )}
            </div>
          );
        })}
        </div>
      </div>

      {/* Slot picker (Agnostic: the campaign's sheets and their buttons, in a floating panel) */}
      {pickerSlot !== null && agnostic && (
        <AgHotbarPicker
          onClose={() => setPickerSlot(null)}
          onAssign={(agnosticRef) => setSlotMutation.mutate({ loadoutIndex: loadout, slotIndex: pickerSlot, agnosticRef })}
        />
      )}
      {pickerSlot !== null && !agnostic && (
        <SlotPickerDialog
          campaignId={campaignId}
          isGM={isGM}
          onClose={() => setPickerSlot(null)}
          onAssignCharacter={(characterId) =>
            setSlotMutation.mutate({ loadoutIndex: loadout, slotIndex: pickerSlot, characterId })
          }
          onAssignItem={(itemId) =>
            setSlotMutation.mutate({ loadoutIndex: loadout, slotIndex: pickerSlot, itemId })
          }
          onAssignRoll={(rollEntryId) =>
            setSlotMutation.mutate({ loadoutIndex: loadout, slotIndex: pickerSlot, rollEntryId })
          }
          onAssignSkill={(characterId, skillKey) =>
            setSlotMutation.mutate({ loadoutIndex: loadout, slotIndex: pickerSlot, characterId, skillKey })
          }
          onAssignSound={(soundId) =>
            setSlotMutation.mutate({ loadoutIndex: loadout, slotIndex: pickerSlot, soundId })
          }
          showAbilities={isWoundSystem(campaignSystem)}
        />
      )}

      {/* Read-only teammate peek panel */}
      <Dialog open={!!peekCharId} onOpenChange={(open) => { if (!open) setPeekCharId(null); }}>
        <DialogContent className="bg-stone-900 border-stone-700 max-w-xs" data-testid="dialog-char-peek">
          {(() => {
            const raw = entries.find((e) => e.characterId === peekCharId)?.character;
            if (!raw) return null;
            const c = mergeLive(raw);
            return (
              <>
                <DialogHeader>
                  <DialogTitle className="text-stone-200 flex items-center gap-2">
                    <Eye className="h-4 w-4 text-stone-400" />
                    <span data-testid="text-peek-name">{c.name}</span>
                  </DialogTitle>
                </DialogHeader>
                <div className="flex items-start gap-3">
                  <div className="w-16 h-16 rounded-lg overflow-hidden bg-stone-800 border border-stone-700 flex items-center justify-center shrink-0">
                    {c.portrait ? (
                      <img src={c.portrait} alt={c.name} className="w-full h-full object-cover" />
                    ) : (
                      <User className="h-7 w-7 text-amber-500" />
                    )}
                  </div>
                  <div className="flex-1 space-y-2 pt-0.5">
                    {isSwampy ? (
                      <>
                        <div>
                          <div className="flex justify-between text-xs text-stone-400 mb-0.5">
                            <span>HP</span>
                            <span data-testid="text-peek-hp">{c.hp ?? 0} / {c.maxHp ?? 0}</span>
                          </div>
                          <StatBar value={c.hp ?? 0} max={c.maxHp ?? 0} color={vitalBarColor(c.hp ?? 0, c.maxHp ?? 0)} />
                        </div>
                        <div>
                          <div className="flex justify-between text-xs text-stone-400 mb-0.5">
                            <span>Strain</span>
                            <span data-testid="text-peek-strain">{c.swampyStrain ?? 0} / {Math.max(1, c.swampyMaxStrain ?? 6)}</span>
                          </div>
                          <StatBar value={c.swampyStrain ?? 0} max={Math.max(1, c.swampyMaxStrain ?? 6)} color="bg-violet-500" />
                        </div>
                        <div>
                          <div className="flex justify-between text-xs text-stone-400 mb-0.5">
                            <span>Hope</span>
                            <span data-testid="text-peek-hope">{c.swampyHope ?? 0} / {SWAMPY_MAX_HOPE}</span>
                          </div>
                          <StatBar value={c.swampyHope ?? 0} max={SWAMPY_MAX_HOPE} color="bg-amber-400" />
                        </div>
                      </>
                    ) : woundRules ? (
                      <>
                        <div>
                          <div className="flex justify-between text-xs text-stone-400 mb-0.5">
                            <span>HP</span>
                            <span data-testid="text-peek-wounds">{c.hp ?? 0} / {c.maxHp ?? 0}</span>
                          </div>
                          <StatBar value={c.hp ?? 0} max={c.maxHp ?? 0} color={vitalBarColor(c.hp ?? 0, c.maxHp ?? 0)} />
                        </div>
                        <div>
                          <div className="flex justify-between text-xs text-stone-400 mb-0.5">
                            <span>Energy</span>
                            <span data-testid="text-peek-energy">{c.energy ?? 0} / {c.maxEnergy ?? 0}</span>
                          </div>
                          <StatBar value={c.energy ?? 0} max={c.maxEnergy ?? 0} color="bg-cyan-500" />
                        </div>
                      </>
                    ) : (
                      <>
                        <div>
                          <div className="flex justify-between text-xs text-stone-400 mb-0.5">
                            <span>HP</span>
                            <span data-testid="text-peek-hp">{c.hp ?? 0} / {c.maxHp ?? 0}</span>
                          </div>
                          <StatBar value={c.hp ?? 0} max={c.maxHp ?? 0} color={vitalBarColor(c.hp ?? 0, c.maxHp ?? 0)} />
                        </div>
                        <div>
                          <div className="flex justify-between text-xs text-stone-400 mb-0.5">
                            <span>Energy</span>
                            <span data-testid="text-peek-energy">{c.energy ?? 0} / {c.maxEnergy ?? 0}</span>
                          </div>
                          <StatBar value={c.energy ?? 0} max={c.maxEnergy ?? 0} color="bg-cyan-500" />
                        </div>
                        <div>
                          <div className="flex justify-between text-xs text-stone-400 mb-0.5">
                            <span>Mana</span>
                            <span data-testid="text-peek-mana">{c.mana ?? 0} / {c.maxMana ?? 0}</span>
                          </div>
                          <StatBar value={c.mana ?? 0} max={c.maxMana ?? 0} color="bg-fuchsia-400" />
                        </div>
                      </>
                    )}
                  </div>
                </div>
                <p className="text-xs text-stone-500">View only. You can't open this character's sheet.</p>
              </>
            );
          })()}
        </DialogContent>
      </Dialog>

      {/* Remove confirmation */}
      <Dialog open={!!removeTarget} onOpenChange={(open) => { if (!open) setRemoveTarget(null); }}>
        <DialogContent className="bg-stone-900 border-stone-700 max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-stone-200">Remove from hotbar?</DialogTitle>
          </DialogHeader>
          <p className="text-sm text-stone-400">
            {removeTarget?.character?.name || removeTarget?.item?.name || removeTarget?.rollEntry?.name || (removeTarget?.skillKey ? CA_SKILLS.find((s) => s.key === removeTarget.skillKey)?.name : null) || 'This entry'} will be removed from slot {(removeTarget?.slotIndex ?? 0) + 1}.
          </p>
          <div className="flex justify-end gap-2">
            <Button variant="outline" onClick={() => setRemoveTarget(null)} className="border-stone-600" data-testid="button-cancel-remove">Cancel</Button>
            <Button
              onClick={() => removeTarget && removeMutation.mutate(removeTarget.id)}
              className="bg-red-800 hover:bg-red-700 text-white"
              data-testid="button-confirm-remove"
            >
              Remove
            </Button>
          </div>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SlotPickerDialog({ campaignId, isGM, onClose, onAssignCharacter, onAssignItem, onAssignRoll, onAssignSkill, onAssignSound, showAbilities }: {
  campaignId: string;
  isGM: boolean;
  onClose: () => void;
  onAssignCharacter: (characterId: string) => void;
  onAssignItem: (itemId: string) => void;
  onAssignRoll: (rollEntryId: string) => void;
  onAssignSkill: (characterId: string, skillKey: string) => void;
  onAssignSound: (soundId: string) => void;
  /** C.A. only - no other system has abilities/skills to put on a slot. */
  showAbilities: boolean;
}) {
  const [search, setSearch] = useState('');
  const [browsingChar, setBrowsingChar] = useState<{ id: string; name: string } | null>(null);
  const [browsingAbilityOf, setBrowsingAbilityOf] = useState<{ id: string; name: string } | null>(null);
  const [browsingSkillOf, setBrowsingSkillOf] = useState<{ id: string; name: string } | null>(null);
  const [librarySection, setLibrarySection] = useState<null | 'admin' | 'personal'>(null);
  const [browsingSounds, setBrowsingSounds] = useState(false);
  const [, setPreviewTick] = useState(0);
  useEffect(() => {
    const off = soundscape.subscribe(() => setPreviewTick((t) => t + 1));
    return () => { off(); soundscape.preview(null); };
  }, []);
  const [typeFilter, setTypeFilter] = useState<string | null>(null);
  const [typeFilterOpen, setTypeFilterOpen] = useState(false);
  const [typeSearch, setTypeSearch] = useState('');

  const { data: characters = [] } = useQuery({
    queryKey: ['free-hotbar-chars', campaignId],
    queryFn: () => api.getFreeHotbarCharacters(campaignId),
  });

  const { data: charItems = [], isLoading: charItemsLoading } = useQuery({
    queryKey: ['items', browsingChar?.id],
    queryFn: () => api.getItems(browsingChar!.id),
    enabled: !!browsingChar,
  });

  const { data: abilityRolls = [], isLoading: abilityRollsLoading } = useQuery({
    queryKey: ['rollEntries', 'ability', browsingAbilityOf?.id],
    queryFn: () => api.getAbilityRolls(browsingAbilityOf!.id),
    enabled: !!browsingAbilityOf,
  });

  // Same source as every other in-campaign item browser: campaign library
  // items (incl. the GM's cross-campaign personal items) + admin system items.
  const { data: templateItems, isLoading: libraryLoading } = useQuery({
    queryKey: ['template-items', campaignId],
    queryFn: () => api.getTemplateItems(campaignId),
    enabled: isGM && !!librarySection,
  });
  const libraryItems = useMemo(() => {
    if (!templateItems) return [];
    return librarySection === 'personal'
      ? templateItems.campaignItems ?? []
      : templateItems.systemItems ?? [];
  }, [templateItems, librarySection]);

  const q = search.trim().toLowerCase();
  const filteredChars = characters.filter((c) => !q || c.name.toLowerCase().includes(q));
  const browserItems = browsingChar ? charItems : librarySection ? libraryItems : [];
  // Distinct item types present in the current list (for the filter picker).
  const availableTypes = useMemo(() => {
    const set = new Set<string>();
    for (const it of browserItems as any[]) {
      if (it?.itemType) set.add(it.itemType);
    }
    return Array.from(set).sort();
  }, [browserItems]);
  const filteredItems = (browserItems as any[])
    .filter((it: any) => (!q || it.name?.toLowerCase().includes(q)) && (!typeFilter || it.itemType === typeFilter));

  const inItemBrowser = !!browsingChar || !!librarySection;
  const inAbilityBrowser = !!browsingAbilityOf;
  const inSkillBrowser = !!browsingSkillOf;
  const inBrowser = inItemBrowser || inAbilityBrowser || inSkillBrowser || browsingSounds;
  const filteredSounds = SOUNDSCAPE_LIBRARY.filter((s) =>
    !q || s.name.toLowerCase().includes(q) || s.category.toLowerCase().includes(q) || s.tags.some((t) => t.includes(q)));
  const browserTitle = browsingSounds ? 'Soundscape' : browsingAbilityOf
    ? `${browsingAbilityOf.name}'s Ability`
    : browsingSkillOf
    ? `${browsingSkillOf.name}'s Skills`
    : browsingChar ? `${browsingChar.name}'s Inventory` : librarySection === 'personal' ? 'Campaign & My Library' : 'Admin Library';
  const filteredAbilityRolls = (abilityRolls as any[]).filter((r: any) => !q || r.name?.toLowerCase().includes(q));
  const filteredSkills = [...CA_SKILLS]
    .sort((a, b) => a.name.localeCompare(b.name))
    .filter((s) => !q || s.name.toLowerCase().includes(q));

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent className="bg-stone-900 border-stone-700 max-w-md max-h-[80vh] flex flex-col">
        <DialogHeader>
          <DialogTitle className="text-stone-200 flex items-center gap-2">
            {inBrowser && (
              <button
                onClick={() => { setBrowsingChar(null); setBrowsingAbilityOf(null); setBrowsingSkillOf(null); setLibrarySection(null); setBrowsingSounds(false); soundscape.preview(null); setSearch(''); setTypeFilter(null); }}
                className="text-stone-400 hover:text-stone-200"
                data-testid="button-picker-back"
                aria-label="Back"
              >
                <ArrowLeft className="h-4 w-4" />
              </button>
            )}
            {inBrowser ? browserTitle : 'Assign to Slot'}
          </DialogTitle>
        </DialogHeader>
        <div className="flex items-center gap-2">
          <Input
            placeholder={browsingSounds ? 'Search sounds...' : inAbilityBrowser ? 'Search rolls...' : inSkillBrowser ? 'Search skills...' : inItemBrowser ? 'Search items...' : 'Search characters...'}
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="bg-stone-800 border-stone-700 flex-1"
            data-testid="input-picker-search"
          />
          {inItemBrowser && (
            <Popover open={typeFilterOpen} onOpenChange={(open) => { setTypeFilterOpen(open); if (!open) setTypeSearch(''); }}>
              <PopoverTrigger asChild>
                <Button
                  variant="outline"
                  size="sm"
                  className={`h-9 shrink-0 border-stone-600 ${typeFilter ? 'text-amber-400 border-amber-700' : 'text-stone-300'} hover:bg-stone-700`}
                  data-testid="button-picker-type-filter"
                >
                  <Filter className="h-3.5 w-3.5 mr-1" />
                  <span className="text-xs capitalize">{typeFilter || 'All types'}</span>
                </Button>
              </PopoverTrigger>
              <PopoverContent className="w-56 p-2 bg-stone-900 border-stone-700" align="end">
                <Input
                  placeholder="Search types..."
                  value={typeSearch}
                  onChange={(e) => setTypeSearch(e.target.value)}
                  className="bg-stone-800 border-stone-700 h-8 mb-2"
                  data-testid="input-type-filter-search"
                />
                <div className="max-h-52 overflow-y-auto space-y-0.5">
                  <button
                    onClick={() => { setTypeFilter(null); setTypeFilterOpen(false); setTypeSearch(''); }}
                    className={`w-full text-left px-2 py-1.5 rounded text-sm hover:bg-stone-800 ${!typeFilter ? 'text-amber-400' : 'text-stone-300'}`}
                    data-testid="button-type-filter-all"
                  >
                    All types
                  </button>
                  {availableTypes
                    .filter((t) => !typeSearch.trim() || t.toLowerCase().includes(typeSearch.trim().toLowerCase()))
                    .map((t) => (
                      <button
                        key={t}
                        onClick={() => { setTypeFilter(t); setTypeFilterOpen(false); setTypeSearch(''); }}
                        className={`w-full text-left px-2 py-1.5 rounded text-sm capitalize hover:bg-stone-800 ${typeFilter === t ? 'text-amber-400' : 'text-stone-300'}`}
                        data-testid={`button-type-filter-${t}`}
                      >
                        {t}
                      </button>
                    ))}
                  {availableTypes.length === 0 && (
                    <p className="text-xs text-stone-500 px-2 py-1.5">No types available</p>
                  )}
                </div>
              </PopoverContent>
            </Popover>
          )}
        </div>
        <div className="flex-1 overflow-y-auto space-y-1 min-h-0" data-testid="picker-list">
          {!inBrowser && (
            <>
              {filteredChars.map((c) => (
                <div key={c.id} className="flex items-center gap-2 p-2 rounded-lg bg-stone-800/70 border border-stone-700" data-testid={`picker-char-${c.id}`}>
                  <div className="w-8 h-8 rounded-md overflow-hidden bg-stone-700 flex items-center justify-center shrink-0">
                    {c.portrait ? <img src={c.portrait} alt={c.name} className="w-full h-full object-cover" /> : <User className="h-4 w-4 text-amber-500" />}
                  </div>
                  <span className="text-sm text-stone-200 flex-1 truncate">{c.name}</span>
                  {c.canEdit === false && (
                    <span className="flex items-center gap-1 text-[10px] uppercase tracking-wide text-stone-500 shrink-0" data-testid={`badge-view-only-${c.id}`}>
                      <Eye className="h-3 w-3" /> View only
                    </span>
                  )}
                  <Button size="sm" variant="outline" className="h-7 w-7 p-0 border-amber-700 text-amber-400 hover:bg-amber-900/30"
                    onClick={() => onAssignCharacter(c.id)} title="Assign to slot" data-testid={`button-assign-char-${c.id}`}>
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                  {c.canEdit !== false && (
                    <Button size="sm" variant="outline" className="h-7 w-7 p-0 border-stone-600 text-stone-300 hover:bg-stone-700"
                      onClick={() => { setBrowsingChar({ id: c.id, name: c.name }); setSearch(''); }} title="Browse items" data-testid={`button-browse-items-${c.id}`}>
                      <Package className="h-3.5 w-3.5" />
                    </Button>
                  )}
                  {/* Ability rolls only need view access - a player keeps their
                      own on the bar, a GM keeps an NPC's to hand. */}
                  {showAbilities && (
                    <Button size="sm" variant="outline" className="h-7 w-7 p-0 border-stone-600 text-stone-300 hover:bg-stone-700"
                      onClick={() => { setBrowsingAbilityOf({ id: c.id, name: c.name }); setSearch(''); }} title="Browse ability" data-testid={`button-browse-ability-${c.id}`}>
                      <Flame className="h-3.5 w-3.5" />
                    </Button>
                  )}
                  {showAbilities && (
                    <Button size="sm" variant="outline" className="h-7 w-7 p-0 border-stone-600 text-stone-300 hover:bg-stone-700"
                      onClick={() => { setBrowsingSkillOf({ id: c.id, name: c.name }); setSearch(''); }} title="Browse skills" data-testid={`button-browse-skill-${c.id}`}>
                      <Zap className="h-3.5 w-3.5" />
                    </Button>
                  )}
                </div>
              ))}
              {filteredChars.length === 0 && (
                <p className="text-sm text-stone-500 text-center py-4">No characters found</p>
              )}
              {isGM && (
                <div className="pt-2 mt-2 border-t border-stone-700 space-y-1">
                  <p className="text-xs text-stone-500 uppercase tracking-wide">GM Libraries</p>
                  <Button variant="outline" className="w-full justify-start border-stone-600 text-stone-300 hover:bg-stone-700"
                    onClick={() => { setLibrarySection('admin'); setSearch(''); }} data-testid="button-library-admin">
                    <Library className="h-4 w-4 mr-2" /> Admin Library
                  </Button>
                  <Button variant="outline" className="w-full justify-start border-stone-600 text-stone-300 hover:bg-stone-700"
                    onClick={() => { setLibrarySection('personal'); setSearch(''); }} data-testid="button-library-personal">
                    <Library className="h-4 w-4 mr-2" /> Campaign & My Library
                  </Button>
                  <Button variant="outline" className="w-full justify-start border-stone-600 text-stone-300 hover:bg-stone-700"
                    onClick={() => { setBrowsingSounds(true); setSearch(''); }} data-testid="button-library-sounds">
                    <Music className="h-4 w-4 mr-2" /> Soundscape (music & effects)
                  </Button>
                </div>
              )}
            </>
          )}
          {browsingSounds && (
            <>
              {filteredSounds.map((snd) => (
                <div key={snd.id} className="flex items-center gap-2 p-2 rounded-lg bg-stone-800/70 border border-stone-700" data-testid={`picker-sound-${snd.id}`}>
                  <button
                    type="button"
                    onClick={() => soundscape.preview(soundscape.previewing === snd.id ? null : snd.id)}
                    className="w-8 h-8 rounded-md bg-stone-700 hover:bg-stone-600 flex items-center justify-center shrink-0"
                    title="Preview"
                  >
                    {soundscape.previewing === snd.id ? <Square className="h-3.5 w-3.5 text-amber-400" /> : <Play className="h-3.5 w-3.5" style={{ color: "var(--ca-gilt)" }} />}
                  </button>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-stone-200 truncate">{snd.name}</span>
                    <span className="block text-[11px] text-stone-500 truncate">{snd.category} · {snd.loop && snd.kind !== 'sfx' ? 'toggles in the mix' : 'plays once for all'}</span>
                  </span>
                  <Button size="sm" variant="outline" className="h-7 w-7 p-0 border-amber-700 text-amber-400 hover:bg-amber-900/30"
                    onClick={() => { soundscape.preview(null); onAssignSound(snd.id); }} title="Assign to slot" data-testid={`button-assign-sound-${snd.id}`}>
                    <Plus className="h-3.5 w-3.5" />
                  </Button>
                </div>
              ))}
              {filteredSounds.length === 0 && (
                <p className="text-sm text-stone-500 text-center py-4">No sounds match.</p>
              )}
            </>
          )}
          {inAbilityBrowser && (
            <>
              {abilityRollsLoading && (
                <p className="text-sm text-stone-500 text-center py-4">Loading…</p>
              )}
              {filteredAbilityRolls.map((r: any) => (
                <button
                  key={r.id}
                  onClick={() => onAssignRoll(r.id)}
                  className="w-full flex items-center gap-2 p-2 rounded-lg bg-stone-800/70 border border-stone-700 hover:border-amber-600 text-left"
                  data-testid={`picker-ability-roll-${r.id}`}
                >
                  <div className="w-8 h-8 rounded-md bg-stone-700 flex items-center justify-center shrink-0">
                    <Dices className="h-4 w-4" style={{ color: "var(--ca-gilt)" }} />
                  </div>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-stone-200 truncate">{r.name}</span>
                    {r.description && <span className="block text-[11px] text-stone-500 truncate">{r.description}</span>}
                  </span>
                  <span className="text-xs text-stone-500">{r.noRoll ? 'No roll' : r.diceFormula}</span>
                </button>
              ))}
              {!abilityRollsLoading && filteredAbilityRolls.length === 0 && (
                <p className="text-sm text-stone-500 text-center py-4">This character has no ability rolls yet.</p>
              )}
            </>
          )}
          {inSkillBrowser && (
            <>
              {filteredSkills.map((s) => (
                <button
                  key={s.key}
                  onClick={() => browsingSkillOf && onAssignSkill(browsingSkillOf.id, s.key)}
                  className="w-full flex items-center gap-2 p-2 rounded-lg bg-stone-800/70 border border-stone-700 hover:border-amber-600 text-left"
                  data-testid={`picker-skill-${s.key}`}
                >
                  <div className="w-8 h-8 rounded-md bg-stone-700 flex items-center justify-center shrink-0">
                    <Zap className="h-4 w-4" style={{ color: "var(--ca-gilt)" }} />
                  </div>
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-stone-200 truncate">{s.name}</span>
                    <span className="block text-[11px] text-stone-500 truncate">{s.description}</span>
                  </span>
                </button>
              ))}
              {filteredSkills.length === 0 && (
                <p className="text-sm text-stone-500 text-center py-4">No skills found</p>
              )}
            </>
          )}
          {inItemBrowser && (
            <>
              {(charItemsLoading || libraryLoading) && (
                <p className="text-sm text-stone-500 text-center py-4">Loading…</p>
              )}
              {filteredItems.map((it: any) => (
                <button
                  key={it.id}
                  onClick={() => onAssignItem(it.id)}
                  className="w-full flex items-center gap-2 p-2 rounded-lg bg-stone-800/70 border border-stone-700 hover:border-amber-600 text-left"
                  data-testid={`picker-item-${it.id}`}
                >
                  <div className="w-8 h-8 rounded-md overflow-hidden bg-stone-700 flex items-center justify-center shrink-0">
                    {it.image ? <img src={it.image} alt={it.name} className="w-full h-full object-cover" /> : <Package className="h-4 w-4 text-stone-400" />}
                  </div>
                  <span className="text-sm text-stone-200 flex-1 truncate">{it.name}</span>
                  <span className="text-xs text-stone-500 capitalize">{it.itemType}</span>
                </button>
              ))}
              {!charItemsLoading && !libraryLoading && filteredItems.length === 0 && (
                <p className="text-sm text-stone-500 text-center py-4">No items found</p>
              )}
            </>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
