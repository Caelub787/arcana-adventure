import React, { useState, useEffect, useCallback, useRef } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { Dices, Swords, Sparkles, Target, Shield, Zap, Flame, Heart } from 'lucide-react';
import { type DieType } from '@/lib/diceSystem';
import { gameWs } from '@/lib/api';
import { CRIT_TEXT, critOf, critSuffix, type Crit } from '@shared/crit';

const NOTIFICATION_STYLE_KEY = 'arcana_roll_notification_style';

export type NotificationStyle = 'full' | 'compact';

export function getNotificationStyle(): NotificationStyle {
  if (typeof window === 'undefined') return 'full';
  return (localStorage.getItem(NOTIFICATION_STYLE_KEY) as NotificationStyle) || 'full';
}

export function setNotificationStyle(style: NotificationStyle) {
  localStorage.setItem(NOTIFICATION_STYLE_KEY, style);
  window.dispatchEvent(new CustomEvent('notification-style-changed', { detail: style }));
}

export interface RollNotification {
  id: string;
  type: 'dice' | 'initiative' | 'attack' | 'skill' | 'save' | 'custom' | 'system' | 'effect';
  dieType?: DieType;
  label: string;
  result: number;
  modifier?: number;
  total: number;
  username: string;
  characterName?: string;
  timestamp: number;
  calculationBreakdown?: string;
  duration?: number;
  isHealing?: boolean;
  customColor?: string;
  /** The chat line shows calculationBreakdown (the working) instead of just the result. */
  chatBreakdown?: boolean;
  /** The popup card leaves the working out (it's kept for roll history and chat). */
  hideBreakdown?: boolean;
}

function darkenColor(hex: string): string {
  const h = hex.replace('#', '');
  const r = Math.round(parseInt(h.substring(0, 2), 16) * 0.65);
  const g = Math.round(parseInt(h.substring(2, 4), 16) * 0.65);
  const b = Math.round(parseInt(h.substring(4, 6), 16) * 0.65);
  return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
}

const ROLL_ICONS = {
  dice: Dices,
  initiative: Swords,
  attack: Target,
  skill: Zap,
  save: Shield,
  custom: Sparkles,
  system: Sparkles,
  effect: Flame,
};

const ROLL_COLORS = {
  dice: 'from-cyan-500 to-blue-600',
  initiative: 'from-amber-500 to-orange-600',
  attack: 'from-red-500 to-rose-600',
  skill: 'from-green-500 to-emerald-600',
  save: 'from-amber-500 to-amber-600',
  custom: 'from-pink-500 to-fuchsia-600',
  system: 'from-stone-500 to-stone-600',
  effect: 'from-orange-500 to-red-600',
};

const DIE_COLORS: Partial<Record<DieType, string>> = {
  d4: 'from-red-500 to-red-700',
  d6: 'from-blue-500 to-blue-700',
  d8: 'from-green-500 to-green-700',
  d10: 'from-amber-500 to-amber-700',
  d12: 'from-orange-500 to-orange-700',
  d20: 'from-cyan-500 to-cyan-700',
};

/**
 * A natural 1 or a natural high (shared/crit.ts). A sheet's roll and the
 * dice button carry it in the roll's name, so the chat line says it too; the
 * card shows it as a badge instead, with the name shown without it.
 */
const CRIT_IN_LABEL = /\s·\s(Crit Success|Crit Fail)$/;
function critView(n: RollNotification): { crit: Crit | undefined; label: string } {
  const label = n.label ?? '';
  const m = CRIT_IN_LABEL.exec(label);
  if (m) return { crit: m[1] === 'Crit Success' ? 'success' : 'fail', label: label.slice(0, m.index) };
  return { crit: n.dieType === 'd20' ? critOf(20, n.result) : undefined, label };
}

type HitMissStatus = 'hit' | 'miss' | 'crit' | 'crit_fail' | null;

function detectHitMiss(label: string, breakdown?: string): HitMissStatus {
  const text = `${label} ${breakdown || ''}`;
  if (/Crit Success/i.test(text)) return 'crit';
  if (/Crit Failure/i.test(text)) return 'crit_fail';
  if (/\bHIT\b/i.test(text)) return 'hit';
  if (/\bMISS\b/i.test(text)) return 'miss';
  return null;
}

const HIT_MISS_CONFIG = {
  hit: { text: 'HIT', bg: 'bg-green-600', border: 'ring-green-400' },
  miss: { text: 'MISS', bg: 'bg-red-700', border: 'ring-red-500' },
  crit: { text: 'CRIT HIT', bg: 'bg-yellow-500', border: 'ring-yellow-300' },
  crit_fail: { text: 'CRIT MISS', bg: 'bg-red-900', border: 'ring-red-700' },
};

function CompactRollCard({ notification, onComplete }: { notification: RollNotification; onComplete: (id: string) => void }) {
  const notificationDuration = notification.duration ?? 2500;
  const displayName = notification.characterName || notification.username;
  const { crit } = critView(notification);
  const isNat20 = crit === 'success';
  const isNat1 = crit === 'fail';
  const hitMiss = notification.type === 'attack' ? detectHitMiss(notification.label, notification.calculationBreakdown) : null;
  
  useEffect(() => {
    const timer = setTimeout(() => {
      onComplete(notification.id);
    }, notificationDuration);
    return () => clearTimeout(timer);
  }, [notification.id, onComplete, notificationDuration]);
  
  const effectColor = notification.isHealing 
    ? 'from-emerald-500 to-green-600' 
    : 'from-orange-500 to-red-600';
  
  const colorClass = notification.dieType 
    ? DIE_COLORS[notification.dieType] || ROLL_COLORS[notification.type]
    : (notification.type === 'effect' ? effectColor : ROLL_COLORS[notification.type]);
  
  const customStyle = notification.customColor
    ? { background: `linear-gradient(to right, ${notification.customColor}, ${darkenColor(notification.customColor)})` }
    : undefined;

  return (
    <motion.div
      initial={{ opacity: 0, x: -50, scale: 0.9 }}
      animate={{ opacity: 1, x: 0, scale: 1 }}
      exit={{ opacity: 0, x: -50, scale: 0.9 }}
      transition={{ type: 'spring', damping: 25, stiffness: 400 }}
      className="pointer-events-auto"
    >
      <div className={`
        relative overflow-hidden rounded-lg shadow-lg
        ${customStyle ? '' : `bg-gradient-to-r ${colorClass}`}
        border border-white/20
        ${isNat20 ? 'ring-2 ring-yellow-400' : ''}
        ${isNat1 ? 'ring-2 ring-red-500' : ''}
      `} style={customStyle}>
        <div className="absolute inset-0 bg-black/20" />
        <div className="relative px-3 py-1.5 flex items-center gap-2">
          <span className={`font-bold text-lg text-white drop-shadow ${isNat20 ? 'text-yellow-200' : ''} ${isNat1 ? 'text-red-200' : ''}`}>
            {notification.total}
          </span>
          <span className="text-white/70 text-xs truncate max-w-[100px]">
            {displayName}
          </span>
          {hitMiss && (
            <span className={`${HIT_MISS_CONFIG[hitMiss].bg} text-white text-[10px] font-bold px-1.5 py-0.5 rounded`}>
              {HIT_MISS_CONFIG[hitMiss].text}
            </span>
          )}
          {!hitMiss && isNat20 && <span className="text-yellow-200 text-[10px] font-bold">{CRIT_TEXT.success}</span>}
          {!hitMiss && isNat1 && <span className="text-red-200 text-[10px] font-bold">{CRIT_TEXT.fail}</span>}
        </div>
      </div>
    </motion.div>
  );
}

function RollCard({ notification, onComplete }: { notification: RollNotification; onComplete: (id: string) => void }) {
  // For effect type, use Heart icon for healing, Flame for damage
  const Icon = notification.type === 'effect' && notification.isHealing 
    ? Heart 
    : (ROLL_ICONS[notification.type] || Dices);
  
  // For effect type, use green for healing, orange-red for damage
  const effectColor = notification.isHealing 
    ? 'from-emerald-500 to-green-600' 
    : 'from-orange-500 to-red-600';
  
  const colorClass = notification.dieType 
    ? DIE_COLORS[notification.dieType] || ROLL_COLORS[notification.type]
    : (notification.type === 'effect' ? effectColor : ROLL_COLORS[notification.type]);
  
  const customStyle = notification.customColor
    ? { background: `linear-gradient(to right, ${notification.customColor}, ${darkenColor(notification.customColor)})` }
    : undefined;

  const notificationDuration = notification.duration ?? (notification.type === 'system' ? 2000 : 3500);
  
  useEffect(() => {
    const timer = setTimeout(() => {
      onComplete(notification.id);
    }, notificationDuration);
    return () => clearTimeout(timer);
  }, [notification.id, onComplete, notificationDuration]);
  
  const displayName = notification.characterName || notification.username;
  const { crit, label: shownLabel } = critView(notification);
  const isNat20 = crit === 'success';
  const isNat1 = crit === 'fail';
  const hitMiss = notification.type === 'attack' ? detectHitMiss(notification.label, notification.calculationBreakdown) : null;
  
  // Handle double-click to dismiss
  const handleDoubleClick = () => {
    onComplete(notification.id);
  };
  
  return (
    <motion.div
      initial={{ opacity: 0, y: 50, scale: 0.9 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      exit={{ opacity: 0, x: 100, scale: 0.95 }}
      transition={{ type: 'spring', damping: 20, stiffness: 300 }}
      className="pointer-events-auto cursor-pointer select-none"
      onDoubleClick={handleDoubleClick}
      drag="x"
      dragConstraints={{ left: 0, right: 0 }}
      dragElastic={0.5}
      onDragEnd={(_, info) => {
        if (Math.abs(info.offset.x) > 100 || Math.abs(info.velocity.x) > 500) {
          onComplete(notification.id);
        }
      }}
      whileTap={{ scale: 0.98 }}
    >
      {/* Stone and gilt, like the rest of the app. The kind of roll is a bar
          down the edge and a wash behind it rather than the whole card being
          a bright gradient: which was the one thing on screen that looked
          like it came from somewhere else. */}
      <div className={`
        chrome-frame relative overflow-hidden rounded-xl shadow-2xl border
        ${isNat20 ? 'ring-2 ring-amber-400/80' : ''}
        ${isNat1 ? 'ring-2 ring-rose-800/80' : ''}
      `} style={customStyle ?? { background: 'rgba(23,21,20,0.96)', backdropFilter: 'blur(6px)' }}>
        {!customStyle && (
          <>
            <div className={`absolute inset-y-0 left-0 w-1 bg-gradient-to-b ${colorClass}`} />
            <div className={`absolute inset-0 opacity-[0.13] bg-gradient-to-r ${colorClass}`} />
          </>
        )}

        <div className="relative px-5 py-3 flex items-center gap-4">
          <div className="flex-shrink-0">
            <motion.div
              initial={{ rotate: -180, scale: 0 }}
              animate={{ rotate: 0, scale: 1 }}
              transition={{ type: 'spring', damping: 10, delay: 0.1 }}
              className="w-12 h-12 rounded-xl border border-stone-700/80 bg-stone-950/70 flex items-center justify-center"
            >
              <Icon className="w-7 h-7" style={{ color: 'var(--ca-gilt-bright)' }} />
            </motion.div>
          </div>
          
          <div className="flex-1 min-w-0 overflow-hidden">
            <div className="flex items-center gap-1 text-sm flex-wrap">
              <span className="font-semibold truncate max-w-[8rem]" style={{ color: 'var(--ca-gilt-bright)' }}>{displayName}</span>
              <span className="text-stone-600">•</span>
              <span className="text-stone-400 truncate">{shownLabel}</span>
            </div>
            
            {notification.calculationBreakdown && !notification.hideBreakdown && (
              <div className="text-stone-500 text-xs mt-0.5 truncate font-mono">
                {notification.calculationBreakdown}
              </div>
            )}
            
            {notification.type !== 'system' && (
              <div className="flex items-baseline gap-2 mt-0.5">
                <motion.span
                  initial={{ scale: 0 }}
                  animate={{ scale: 1 }}
                  transition={{ type: 'spring', damping: 8, delay: 0.2 }}
                  className="text-2xl font-bold tabular-nums"
                  style={{ color: isNat20 ? '#fde68a' : isNat1 ? '#fda4af' : 'var(--ca-gilt-bright)' }}
                >
                  {notification.total}
                </motion.span>
                {hitMiss && (
                  <motion.span
                    initial={{ opacity: 0, scale: 0.5 }}
                    animate={{ opacity: 1, scale: 1 }}
                    transition={{ type: 'spring', damping: 12, delay: 0.25 }}
                    className={`${HIT_MISS_CONFIG[hitMiss].bg} text-white font-bold text-sm uppercase tracking-wider px-2 py-0.5 rounded`}
                  >
                    {HIT_MISS_CONFIG[hitMiss].text}
                  </motion.span>
                )}
                {!hitMiss && isNat20 && (
                  <motion.span
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    className="text-yellow-200 font-bold text-sm uppercase tracking-wider"
                  >
                    {CRIT_TEXT.success}
                  </motion.span>
                )}
                {!hitMiss && isNat1 && (
                  <motion.span
                    initial={{ opacity: 0, x: -10 }}
                    animate={{ opacity: 1, x: 0 }}
                    className="text-red-200 font-bold text-sm uppercase tracking-wider"
                  >
                    {CRIT_TEXT.fail}
                  </motion.span>
                )}
              </div>
            )}
          </div>
        </div>
        
        <motion.div
          initial={{ scaleX: 1 }}
          animate={{ scaleX: 0 }}
          transition={{ duration: notificationDuration / 1000, ease: 'linear' }}
          className="h-1 bg-white/30 origin-left"
        />
      </div>
    </motion.div>
  );
}

/**
 * Characters shown on another tracker (CA Agnostic's player tracker, whose card's
 * dice tray already shows their rolls): their corner popups are skipped too.
 */
let trackerPinnedNames = new Set<string>();
export function setTrackerPinnedCharacterNames(names: Iterable<string>) { trackerPinnedNames = new Set(names); }

/**
 * People whose character is on the player tracker: no corner popup for them.
 *
 * Matching the roll's character name only catches a roll made as that sheet.
 * Somebody playing a tracked character is watching their own card either
 * way, so the popup is noise whatever the roll happens to be labelled, it
 * is who rolled that decides it, not what they called it.
 */
let trackerPinnedUsers = new Set<string>();
export function setTrackerPinnedUsernames(names: Iterable<string>) { trackerPinnedUsers = new Set(names); }

export function RollNotificationContainer({ pinnedUsernames, pinnedCharacterNames }: {
  // A roll already showing live in the top-of-screen pinned-player bar
  // (matched by username, or by character name for a roll made as a
  // specific character) is skipped here so it isn't shown twice.
  pinnedUsernames?: Set<string>;
  pinnedCharacterNames?: Set<string>;
} = {}) {
  const [notifications, setNotifications] = useState<RollNotification[]>([]);
  const [style, setStyle] = useState<NotificationStyle>(getNotificationStyle);
  const containerRef = useRef<HTMLDivElement>(null);
  const pinnedUsernamesRef = useRef(pinnedUsernames);
  const pinnedCharacterNamesRef = useRef(pinnedCharacterNames);
  pinnedUsernamesRef.current = pinnedUsernames;
  pinnedCharacterNamesRef.current = pinnedCharacterNames;

  const addNotification = useCallback((notification: RollNotification) => {
    const isPinned = !!pinnedUsernamesRef.current?.has(notification.username)
      || !!(notification.characterName && pinnedCharacterNamesRef.current?.has(notification.characterName))
      || !!(notification.characterName && trackerPinnedNames.has(notification.characterName))
      || trackerPinnedUsers.has(notification.username);
    if (isPinned) return;
    setNotifications(prev => {
      const maxNotifications = style === 'compact' ? 6 : 4;
      const filtered = prev.slice(-maxNotifications);
      return [...filtered, notification];
    });
  }, [style]);
  
  const removeNotification = useCallback((id: string) => {
    setNotifications(prev => prev.filter(n => n.id !== id));
  }, []);
  
  // Listen for style changes
  useEffect(() => {
    const handleStyleChange = (event: CustomEvent<NotificationStyle>) => {
      setStyle(event.detail);
    };
    
    window.addEventListener('notification-style-changed' as any, handleStyleChange);
    return () => {
      window.removeEventListener('notification-style-changed' as any, handleStyleChange);
    };
  }, []);
  
  useEffect(() => {
    const handleRoll = (event: CustomEvent<RollNotification>) => {
      addNotification(event.detail);
    };
    
    window.addEventListener('roll-notification' as any, handleRoll);
    return () => {
      window.removeEventListener('roll-notification' as any, handleRoll);
    };
  }, [addNotification]);
  
  // Listen for roll notifications from other players via WebSocket
  useEffect(() => {
    const unsubscribe = gameWs.onMessage((data: any) => {
      if (data.type === 'roll_notification' && data.notification) {
        // Add the incoming notification from another player
        const notification: RollNotification = {
          ...data.notification,
          id: crypto.randomUUID(),
          timestamp: Date.now(),
        };
        addNotification(notification);
      }
    });
    
    return () => { unsubscribe(); };
  }, [addNotification]);
  
  // Both styles anchor bottom-left, stacked upward from just above the
  // character sheet button / HP-DC display in the bottom-left hotbar
  // cluster, so nothing ever sits over the top-center pinned-player bar.
  if (style === 'compact') {
    return (
      <div
        ref={containerRef}
        className="fixed bottom-44 left-2 md:left-4 z-[200000] flex flex-col-reverse gap-1 pointer-events-none items-start"
        style={{ maxWidth: '200px' }}
      >
        <AnimatePresence mode="popLayout">
          {notifications.map(notification => (
            <CompactRollCard
              key={notification.id}
              notification={notification}
              onComplete={removeNotification}
            />
          ))}
        </AnimatePresence>
      </div>
    );
  }

  return (
    <div
      ref={containerRef}
      className="fixed bottom-44 left-2 md:left-4 z-[200000] flex flex-col-reverse gap-2 pointer-events-none w-[calc(100vw-2rem)] max-w-sm"
    >
      <AnimatePresence mode="popLayout">
        {notifications.map(notification => (
          <RollCard
            key={notification.id}
            notification={notification}
            onComplete={removeNotification}
          />
        ))}
      </AnimatePresence>
    </div>
  );
}

export function triggerRollNotification(notification: Omit<RollNotification, 'id' | 'timestamp'>, broadcast = true) {
  const fullNotification: RollNotification = {
    ...notification,
    id: crypto.randomUUID(),
    timestamp: Date.now(),
  };
  
  // Display locally
  const event = new CustomEvent('roll-notification', { detail: fullNotification });
  window.dispatchEvent(event);
  
  // Broadcast to other players via WebSocket (for attack, damage, skill rolls)
  // Skip broadcasting for system notifications and when explicitly disabled
  if (broadcast && notification.type !== 'system') {
    gameWs.sendRollNotification({
      type: notification.type,
      dieType: notification.dieType,
      label: notification.label,
      result: notification.result,
      modifier: notification.modifier,
      total: notification.total,
      username: notification.username,
      characterName: notification.characterName,
      calculationBreakdown: notification.calculationBreakdown,
      isHealing: notification.isHealing,
      customColor: notification.customColor,
      ...(notification.chatBreakdown ? { chatBreakdown: true } : {}),
      ...(notification.hideBreakdown ? { hideBreakdown: true } : {}),
    });
  }
}

export function triggerDiceRollNotification(
  dieType: DieType,
  result: number,
  modifier: number,
  total: number,
  username: string,
  characterName?: string,
  broadcast: boolean = true
) {
  triggerRollNotification({
    type: 'dice',
    dieType,
    label: dieType.toUpperCase() + critSuffix(critOf(parseInt(dieType.slice(1), 10), result)),
    result,
    modifier,
    total,
    username,
    characterName,
  }, broadcast);
}

export function triggerInitiativeNotification(
  result: number,
  modifier: number,
  total: number,
  username: string,
  characterName: string,
  broadcast: boolean = true
) {
  triggerRollNotification({
    type: 'initiative',
    dieType: 'd20',
    label: 'Initiative',
    result,
    modifier,
    total,
    username,
    characterName,
  }, broadcast);
}

export function triggerSkillRollNotification(
  skillName: string,
  dieType: DieType,
  result: number,
  modifier: number,
  total: number,
  username: string,
  characterName?: string,
  broadcast: boolean = true
) {
  triggerRollNotification({
    type: 'skill',
    dieType,
    label: skillName,
    result,
    modifier,
    total,
    username,
    characterName,
  }, broadcast);
}

export function triggerEffectRollNotification(
  effectName: string,
  rolls: number[],
  bonus: number,
  total: number,
  damageType: string,
  isHealing: boolean,
  characterName: string,
  broadcast: boolean = true,
  customColor?: string
) {
  const rollsText = rolls.join(' + ') + (bonus > 0 ? ` + ${bonus}` : '');
  const actionText = isHealing ? 'heals' : 'takes';
  
  triggerRollNotification({
    type: 'effect',
    label: effectName,
    result: rolls.reduce((a, b) => a + b, 0),
    modifier: bonus,
    total,
    username: 'System',
    characterName,
    calculationBreakdown: `${characterName} ${actionText} ${total} ${damageType || ''} (${rollsText})`,
    isHealing,
    customColor,
  }, broadcast);
}
