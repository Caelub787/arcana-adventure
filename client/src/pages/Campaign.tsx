import React, { useState, useEffect, useRef, useCallback, useMemo } from "react";
import { DEFAULT_BATTLEMAP } from "@shared/battlemapDefaults";
import { useMeasuredBottom } from "@/lib/measuredBottom";
import { PanelSection } from "@/components/ui/panel-section";
import { LoadingLogo } from "@/components/LoadingLogo";
import { createPortal } from "react-dom";
import { useLocation, useSearch, useRoute } from "wouter";
import { motion } from "framer-motion";
import { CharacterCreation, BattleMap, CampaignMenu, CharacterSheet, BattleMapHotbars, InitiativeTracker, SelectionModeButtons, LazyItemImage, DetachedItemDetailPanel, DetachedSpellbookPanel, PinnedRosterBar, TradePanel, FullscreenRollFallback, type SelectionMode, type RulerShape, type RulerMarker, type PinnedRollFeedEntry } from "@/components/game/GameComponents";
import { AuraCurrentField, AuraEdgeField } from "@/components/game/CAPanels";
import { caAuraOf, CA_ITEM_TYPES, CA_ITEM_TYPE_LABELS, caNormalizeItemType } from "@shared/ca";
import { V3RuneAttachEditor } from "@/components/game/V3RuneAttachEditor";
import { isWoundSystem } from "@shared/systemRules";
import { systemLabel, selectableSystemSlugs, SYSTEM_FULL_NAMES, DEFAULT_SYSTEM_SLUG, PUBLIC_SYSTEM_SLUGS, isSwampySystem, isAgnosticSystem, type SystemSlug } from "@shared/systems";
import { SwampyLedgerPanel, SwampyDeckPanel, SwampyFearTrack } from "@/components/game/SwampyPanels";
import { GlobalSearch, SearchPreviewPanel } from "@/components/game/GlobalSearch";
import { BattlemapDiceOverlay, triggerBattlemapDiceRoll } from "@/components/game/BattlemapDiceOverlay";
import { type AoeTargetState, createInitialAoeState, getTokensInAoe } from "@/lib/aoeHelpers";
import { RollNotificationContainer, triggerInitiativeNotification, triggerEffectRollNotification, getNotificationStyle, setNotificationStyle, type NotificationStyle } from "@/components/game/RollNotification";
import { Button } from "@/components/ui/button";
import { NumberInput } from "@/components/ui/number-input";
import { Keyboard, Settings, Map as MapIcon, Layers, Trash2, MessageSquare, User, BarChart3, Zap, Backpack, Sparkles, Grid3X3, ScrollText, Swords, Dices, Users, Dna, Edit2, Bell, FileText, X, ChevronLeft, Network, List, BookOpen, Send, Pin, Upload, Search, Package, MoreVertical, RotateCcw, Triangle, Circle, Square, Maximize2 } from "lucide-react";
import { Dialog, DialogContent, DialogDescription, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Sheet, SheetContent, SheetHeader, SheetTitle, SheetTrigger } from "@/components/ui/sheet";
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from "@/components/ui/tooltip";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { Label } from "@/components/ui/label";
import { Input } from "@/components/ui/input";
import { ScrollArea } from "@/components/ui/scroll-area";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { V3_ATTRIBUTES, v3DurabilityAdjustedValue } from "@shared/v3";
import { V3SpeciesDefaultsEditor } from "@/components/game/V3SpeciesDefaultsEditor";
import { V3SpellAuthoringListener, V3SpellLiveSync, V3GmSpellManager } from "@/components/game/V3SpellCrafter";
import { V3FreeHotbar } from "@/components/game/V3FreeHotbar";
import { SoundscapePanel, SoundscapeControls } from "@/components/game/SoundscapePanel";
import { soundscape as soundscapeEngine } from "@/lib/soundscape";
import { CalendarTracker } from "@/components/game/CalendarTracker";
import { CraftChatCard, parseCraftChat } from "@/agnostic/craft/CraftHost";
import { AgRoot } from "@/agnostic/AgRoot";
import { useItemSmith } from "@/agnostic/ItemSmith";
import { AgCampaignPanel } from "@/agnostic/AgCampaignPanel";
import { AgTracker } from "@/agnostic/AgTracker";
import { AgViewModeButton } from "@/agnostic/viewMode";
import { AgTableButton } from "@/agnostic/AgTable";
import { levelIdForNew } from '@/battlemap/levelStore';
import { useKeybind, useBindingLabel } from '@/lib/keybinds';
import { KeybindsPanel } from '@/components/KeybindsPanel';
import { openAgNoteWindow } from "@/agnostic/AgWindows";
import { AgTokenOverlay } from "@/agnostic/AgToken";
import { AgNotesPanel } from "@/agnostic/AgNotesPanel";
import { isSpeech, said, forgetSpeech } from "@/agnostic/speech";
import { GmSpeechBubble } from "@/agnostic/GmSpeech";
import { setAgTargets } from "@/agnostic/widgets";
import { agClient } from "@/agnostic/client";
import { findMyToken } from "@shared/agnostic/tokens";
import { useChatLog, ensureChatLoaded, chatCleared } from "@/lib/chatLog";
import battleMapImage1 from "@/assets/rocky_coast_battlemap.jpg";
import battleMapImage2 from "@assets/generated_images/dark_fantasy_landscape_with_arcane_ruins.png";
import warriorToken from "@assets/generated_images/top_down_warrior_token.png";
import goblinToken from "@assets/generated_images/top_down_goblin_token.png";
import { useAuth } from "@/lib/AuthContext";
import { api, gameWs, type Scene, type CampaignSpecies, type FeatTree, type CharacterFolder, type SceneFolder, type TokenEffect, type TokenActiveEffect, type ThrownItem, type Note } from "@/lib/api";
import { useDebouncedValue } from "@/hooks/use-debounced-value";
import { useIsMobile } from "@/hooks/use-mobile";
import { Textarea } from "@/components/ui/textarea";
import { AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle, AlertDialogTrigger } from "@/components/ui/alert-dialog";
import { useQuery, useMutation, useQueryClient } from "@tanstack/react-query";
import { useToast } from "@/hooks/use-toast";
import { ImageBrowser } from "@/components/ImageBrowser";
import { NotesWorkspace } from "@/components/notes/NotesWorkspace";
import { CampaignNotesPanel } from "@/components/notes/CampaignNotesPanel";
import { TutorialRunner } from "@/components/tutorial/TutorialOverlay";
import { TutorialPrompt } from "@/components/tutorial/TutorialPrompt";
import { buildTutorialSections, type TutorialContext } from "@/components/tutorial/tutorialSteps";
import { buildWorkspaceTutorialSections } from "@/components/tutorial/workspaceTutorialSteps";
import type { TutorialSection } from "@/components/tutorial/tutorialTypes";
import { TimelinePanel } from "@/components/notes/TimelinePanel";
import { FloatingPanel, bringFloatingPanelToFront, TopLayerOverlay } from "@/components/ui/floating-panel";
import { getCharacterSheetPosition, setCharacterSheetPosition } from "@/lib/characterSheetPosition";
import { Folder, FolderOpen, FolderPlus, Plus, GripVertical, Eye, Radio, ChevronDown, ChevronRight, Pencil, Minus, Copy, Palette, Coffee, Music } from "lucide-react";
import { splitRollLine } from "@/lib/rollLine";
import { ContextMenu, ContextMenuContent, ContextMenuItem, ContextMenuTrigger, ContextMenuSub, ContextMenuSubTrigger, ContextMenuSubContent } from "@/components/ui/context-menu";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { PropertyStyleEditor, getPropertyCssStyle, type PropertyStyle } from "@/components/sandbox/PropertyStyleEditor";
import { migrateTemplateData } from "@/components/sandbox/types";
import { evaluateExpression, ExpressionContext } from '@/components/sandbox/expressionEngine';
import { rollDice, formatRollResult, isDiceExpression, DiceRollResult } from '@/components/sandbox/diceEngine';
import { itemPanelKey, openItemPanel, closeItemPanel, itemPanelStaggerPosition } from "@/lib/detachedPanels";
import { Home, Calendar, Clock, MapPin, Store, Coins, Dice1, Move, Check, Lock, Unlock, Camera, Wand2, Layout as LayoutIcon } from "lucide-react";

// Scene Settings Form Component
function SceneSettingsForm({ scene, onUpdateScene, onCalibrateGrid, onOpenLevels, onSetDefaultView, tools }: {
  scene: Scene;
  onUpdateScene: (settings: Partial<Scene>) => void;
  onCalibrateGrid?: () => void;
  onOpenLevels?: () => void;
  /** Lives under Background, where choosing the picture already put you. */
  onSetDefaultView?: () => void;
  /** Anything else about this scene the caller wants in the Tools group. */
  tools?: React.ReactNode;
}) {
  const [localSettings, setLocalSettings] = useState({
    gridEnabled: scene.gridEnabled,
    gridType: scene.gridType,
    gridSize: scene.gridSize,
    gridColor: scene.gridColor || '#ffffff',
    gridThickness: scene.gridThickness ?? 1,
    gridOpacity: scene.gridOpacity ?? 0.4,
    gridOffsetX: (scene as any).gridOffsetX ?? 0,
    gridOffsetY: (scene as any).gridOffsetY ?? 0,
    backgroundImage: scene.backgroundImage || '',
  });
  const [showImageBrowser, setShowImageBrowser] = useState(false);

  const debounceTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    setLocalSettings({
      gridEnabled: scene.gridEnabled,
      gridType: scene.gridType,
      gridSize: scene.gridSize,
      gridColor: scene.gridColor || '#ffffff',
      gridThickness: scene.gridThickness ?? 1,
      gridOpacity: scene.gridOpacity ?? 0.4,
      gridOffsetX: (scene as any).gridOffsetX ?? 0,
      gridOffsetY: (scene as any).gridOffsetY ?? 0,
      backgroundImage: scene.backgroundImage || '',
    });
  }, [scene.id]);

  useEffect(() => {
    return () => {
      if (debounceTimeoutRef.current) {
        clearTimeout(debounceTimeoutRef.current);
      }
    };
  }, []);

  // Update scene settings immediately when they change (with debouncing for sliders)
  const updateSetting = (key: keyof typeof localSettings, value: any) => {
    const newSettings = { ...localSettings, [key]: value };
    setLocalSettings(newSettings);
    
    // Debounce slider updates to avoid spamming the server during slider drag
    if (key === 'gridSize' || key === 'gridThickness' || key === 'gridOpacity' || key === 'gridOffsetX' || key === 'gridOffsetY') {
      if (debounceTimeoutRef.current) {
        clearTimeout(debounceTimeoutRef.current);
      }
      debounceTimeoutRef.current = setTimeout(() => {
        onUpdateScene({ [key]: value });
      }, 300);
    } else {
      // Apply other changes immediately (optimistic update)
      onUpdateScene({ [key]: value });
    }
  };

  const [isUploading, setIsUploading] = useState(false);

  const handleImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setIsUploading(true);
    try {
      const formData = new FormData();
      formData.append('image', file);
      const res = await fetch('/api/upload/image', {
        method: 'POST',
        credentials: 'include',
        body: formData,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({ error: 'Upload failed' }));
        throw new Error(err.error || 'Upload failed');
      }
      const { url } = await res.json();
      updateSetting('backgroundImage', url);
    } catch (error: any) {
      console.error('Image upload failed:', error);
    } finally {
      setIsUploading(false);
      if (e.target) e.target.value = '';
    }
  };

  return (
    <div className="space-y-1">
      <PanelSection
        id="scene-background" title="Background" defaultOpen testId="section-scene-background"
        summary={localSettings.backgroundImage ? "Image set" : "None"}
      >
        {/* Background Image Upload */}
      <div className="space-y-2">
        <Label htmlFor="bg-image" className="text-stone-300">Background Image</Label>
        <div className="flex flex-col gap-2">
          <div className="flex gap-2">
            <label 
              htmlFor="bg-image" 
              className={`flex-1 bg-stone-800 border border-stone-700 text-stone-200 rounded px-3 py-2 text-sm cursor-pointer hover:bg-stone-700 transition-colors text-center ${isUploading ? 'opacity-50 pointer-events-none' : ''}`}
            >
              {isUploading ? 'Uploading...' : 'Change Background'}
            </label>
            <input
              type="file"
              id="bg-image"
              accept="image/*"
              onChange={handleImageUpload}
              className="hidden"
              disabled={isUploading}
              data-testid="input-background-image"
            />
            <Button
              type="button"
              variant="outline"
              onClick={() => setShowImageBrowser(true)}
              className="border-stone-700 hover:bg-stone-800 text-amber-500 shrink-0"
              data-testid="button-browse-bg-library"
            >
              <Folder className="h-4 w-4 mr-1" />
              Library
            </Button>
          </div>
        </div>
        {localSettings.backgroundImage && (
          <div className="mt-2 text-xs text-stone-400">
            Image loaded (preview on battlemap)
          </div>
        )}
      </div>
        {onSetDefaultView && (
          <Button
            onClick={onSetDefaultView}
            className="w-full bg-blue-900/80 hover:bg-blue-800 text-white border border-blue-700"
            data-testid="button-set-default-view"
          >
            <MapIcon className="h-4 w-4 mr-2" />
            Set Default View
          </Button>
        )}
      </PanelSection>

      <PanelSection
        id="scene-grid" title="Grid" testId="section-scene-grid"
        summary={localSettings.gridEnabled
          ? `${localSettings.gridType === "hex" ? "Hex" : "Square"}, ${localSettings.gridSize}px`
          : "Off"}
      >
        {/* Grid Toggle */}
      <div className="flex items-center justify-between touch-target">
        <Label htmlFor="grid-toggle" className="text-stone-300 text-responsive">Enable Grid</Label>
        <input
          type="checkbox"
          id="grid-toggle"
          checked={localSettings.gridEnabled}
          onChange={(e) => updateSetting('gridEnabled', e.target.checked)}
          className="h-5 w-5 sm:h-4 sm:w-4 focus-ring-amber"
          data-testid="toggle-grid"
          aria-label="Toggle grid visibility"
        />
      </div>
        {/* Grid Type */}
      {localSettings.gridEnabled && (
        <div className="space-y-2">
          <Label htmlFor="grid-type" className="text-stone-300">Grid Type</Label>
          <select
            id="grid-type"
            value={localSettings.gridType}
            onChange={(e) => updateSetting('gridType', e.target.value)}
            className="w-full bg-stone-800 border-stone-700 text-stone-200 rounded px-3 py-2"
            data-testid="select-grid-type"
          >
            <option value="square">Square</option>
            <option value="hex">Hexagon</option>
          </select>
        </div>
      )}
        {/* Grid Size */}
      {localSettings.gridEnabled && (
        <div className="space-y-2">
          <div className="flex justify-between">
            <Label htmlFor="grid-size" className="text-stone-300">Grid Size</Label>
            <span className="text-xs text-amber-500">{localSettings.gridSize}px</span>
          </div>
          <div className="flex items-center gap-2">
            <input
              type="range"
              id="grid-size"
              min="10"
              max="200"
              value={Math.min(200, Math.max(10, localSettings.gridSize))}
              onChange={(e) => updateSetting('gridSize', parseInt(e.target.value))}
              className="flex-1 accent-amber-600"
              data-testid="slider-grid-size"
            />
            <NumberInput
              min={1} value={localSettings.gridSize} fallback={10}
              onChange={(v) => { if (v != null && v > 0) updateSetting('gridSize', v); }}
              className="w-16 bg-stone-800 border border-stone-700 text-stone-200 rounded px-2 py-1 text-sm text-center"
              data-testid="input-grid-size"
            />
          </div>
        </div>
      )}
        {/* Grid Thickness */}
      {localSettings.gridEnabled && (
        <div className="space-y-2">
          <div className="flex justify-between">
            <Label htmlFor="grid-thickness" className="text-stone-300">Grid Thickness</Label>
            <span className="text-xs text-amber-500">{localSettings.gridThickness}px</span>
          </div>
          <input
            type="range"
            id="grid-thickness"
            min="1"
            max="5"
            step="0.5"
            value={localSettings.gridThickness}
            onChange={(e) => updateSetting('gridThickness', parseFloat(e.target.value))}
            className="w-full accent-amber-600"
            data-testid="slider-grid-thickness"
          />
        </div>
      )}
        {/* Grid Opacity */}
      {localSettings.gridEnabled && (
        <div className="space-y-2">
          <div className="flex justify-between">
            <Label htmlFor="grid-opacity" className="text-stone-300">Grid Opacity</Label>
            <span className="text-xs text-amber-500">{Math.round(localSettings.gridOpacity * 100)}%</span>
          </div>
          <input
            type="range"
            id="grid-opacity"
            min="0"
            max="1"
            step="0.05"
            value={localSettings.gridOpacity}
            onChange={(e) => updateSetting('gridOpacity', parseFloat(e.target.value))}
            className="w-full accent-amber-600"
            data-testid="slider-grid-opacity"
          />
        </div>
      )}
        {/* Grid Offset */}
      {localSettings.gridEnabled && (
        <div className="space-y-2">
          <Label className="text-stone-300">Grid Offset</Label>
          <div className="flex gap-3">
            <div className="flex-1">
              <div className="flex justify-between mb-1">
                <span className="text-xs text-stone-400">X</span>
                <span className="text-xs text-amber-500">{localSettings.gridOffsetX}px</span>
              </div>
              <input
                type="range"
                min={-Math.max(localSettings.gridSize, 50)}
                max={Math.max(localSettings.gridSize, 50)}
                value={localSettings.gridOffsetX}
                onChange={(e) => updateSetting('gridOffsetX', parseInt(e.target.value))}
                className="w-full accent-amber-600"
                data-testid="slider-grid-offset-x"
              />
            </div>
            <div className="flex-1">
              <div className="flex justify-between mb-1">
                <span className="text-xs text-stone-400">Y</span>
                <span className="text-xs text-amber-500">{localSettings.gridOffsetY}px</span>
              </div>
              <input
                type="range"
                min={-Math.max(localSettings.gridSize, 50)}
                max={Math.max(localSettings.gridSize, 50)}
                value={localSettings.gridOffsetY}
                onChange={(e) => updateSetting('gridOffsetY', parseInt(e.target.value))}
                className="w-full accent-amber-600"
                data-testid="slider-grid-offset-y"
              />
            </div>
          </div>
        </div>
      )}
        {/* Grid Color */}
      {localSettings.gridEnabled && (
        <div className="space-y-2">
          <Label htmlFor="grid-color" className="text-stone-300">Grid Color</Label>
          <div className="flex items-center gap-3">
            <input
              type="color"
              id="grid-color"
              value={localSettings.gridColor}
              onChange={(e) => updateSetting('gridColor', e.target.value)}
              className="w-12 h-10 rounded border border-stone-700 bg-stone-800 cursor-pointer"
              data-testid="input-grid-color"
            />
            <div className="flex gap-1.5 flex-wrap">
              {['#ffffff', '#ff0000', '#00ff00', '#0088ff', '#ffff00', '#ff00ff', '#000000'].map((color) => (
                <button
                  key={color}
                  type="button"
                  onClick={() => updateSetting('gridColor', color)}
                  className={`w-7 h-7 rounded border-2 transition-all ${
                    localSettings.gridColor === color 
                      ? 'border-amber-500 ring-2 ring-amber-500/50' 
                      : 'border-stone-600 hover:border-stone-400'
                  }`}
                  style={{ backgroundColor: color }}
                  data-testid={`button-grid-color-${color.replace('#', '')}`}
                  aria-label={`Set grid color to ${color}`}
                />
              ))}
            </div>
          </div>
        </div>
      )}
        {/* Calibrate Grid Button */}
      {localSettings.gridEnabled && onCalibrateGrid && (
        <Button
          type="button"
          variant="outline"
          onClick={onCalibrateGrid}
          className="w-full border-amber-700 hover:bg-amber-900/50 text-amber-500"
          data-testid="button-calibrate-grid"
        >
          <Grid3X3 className="h-4 w-4 mr-2" />
          Calibrate Grid
        </Button>
      )}
      </PanelSection>

      {(onOpenLevels || tools) && (
        <PanelSection id="scene-tools" title="Tools" testId="section-scene-tools">
          {/* Levels: the scene's floors, basements and rooftops. This used to be
          a button on the map's left rail; it is a thing about the scene, so
          it lives with the rest of them. GM only: onOpenLevels is only handed
          down when you can edit them. */}
      {onOpenLevels && (
        <Button
          type="button"
          variant="outline"
          onClick={onOpenLevels}
          className="w-full border-sky-700 hover:bg-sky-900/40 text-sky-300"
          data-testid="button-scene-levels"
        >
          <Layers className="h-4 w-4 mr-2" />
          Levels
        </Button>
      )}
          {tools}
        </PanelSection>
      )}

      {/* Image Browser Dialog */}
      <ImageBrowser
        open={showImageBrowser}
        onOpenChange={setShowImageBrowser}
        onSelect={(imageUrl) => {
          updateSetting('backgroundImage', imageUrl);
        }}
        saveToFile={true}
        title="Select Background Image"
      />
    </div>
  );
}

const sizeOptions = ['Tiny', 'Small', 'Medium', 'Large', 'Huge', 'Gargantuan'];

const getSizeBonusFromSize = (size: string): number => {
  const sizeBonusMap: Record<string, number> = {
    'Tiny': -2,
    'Small': -1,
    'Medium': 0,
    'Large': 1,
    'Huge': 2,
    'Gargantuan': 3,
  };
  return sizeBonusMap[size] ?? 0;
};

interface CampaignSpeciesFormDialogProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSave: (data: Partial<CampaignSpecies>) => void;
  initialData?: CampaignSpecies | null;
  isLoading?: boolean;
  featTrees?: FeatTree[];
  campaignSystem?: string;
}

function CampaignSpeciesFormDialog({ open, onOpenChange, onSave, initialData, isLoading, featTrees = [], campaignSystem }: CampaignSpeciesFormDialogProps) {
  const [formData, setFormData] = useState<{
    name: string;
    description: string;
    defaultImage: string;
    lifespan: number | string;
    speed: number | string;
    flySpeed: number | string;
    swimSpeed: number | string;
    size: string;
    naturalArmor: number | string;
    sizeBonus: number;
    startingHp: number | string;
    startingMaxHp: number | string;
    hpPerLevel: number | string;
    startingEnergy: number | string;
    startingMaxEnergy: number | string;
    energyPerLevel: number | string;
    startingMana: number | string;
    startingMaxMana: number | string;
    carryWeight: number | string;
    featTree: string;
    visionType: string;
    dayVisionDistance: number | string;
    nightVisionDistance: number | string;
    attributeBonuses: Record<string, number>;
    skillBonuses: Record<string, number>;
    defaultCustomSkills: { name: string; description?: string; parentAttribute: string; value: number }[];
    defaultTraits: { name: string; description?: string; parentAttribute: string; usesPerLongRest: number }[];
    // C.A. only: the Ability tab's default Energy Type, until the player picks their own.
    energyType: string;
  }>({
    name: '',
    description: '',
    defaultImage: '',
    lifespan: '',
    speed: '',
    flySpeed: '',
    swimSpeed: '',
    size: 'Medium',
    naturalArmor: '',
    sizeBonus: 0,
    startingHp: '',
    startingMaxHp: '',
    hpPerLevel: '',
    startingEnergy: '',
    startingMaxEnergy: '',
    energyPerLevel: '',
    startingMana: '',
    startingMaxMana: '',
    carryWeight: '',
    featTree: '',
    visionType: 'normal',
    dayVisionDistance: 120,
    nightVisionDistance: 60,
    attributeBonuses: {},
    skillBonuses: {},
    defaultCustomSkills: [],
    defaultTraits: [],
    energyType: '',
  });
  
  const { toast } = useToast();
  const speciesImageInputRef = useRef<HTMLInputElement>(null);
  const [showSpeciesImageBrowser, setShowSpeciesImageBrowser] = useState(false);

  useEffect(() => {
    if (open) {
      setFormData({
        name: initialData?.name || '',
        description: initialData?.description || '',
        defaultImage: initialData?.defaultImage || '',
        lifespan: initialData?.lifespan ?? '',
        speed: initialData?.speed ?? '',
        flySpeed: initialData?.flySpeed ?? '',
        swimSpeed: (initialData as any)?.swimSpeed ?? '',
        size: initialData?.size || 'Medium',
        naturalArmor: initialData?.naturalArmor ?? '',
        sizeBonus: initialData?.sizeBonus ?? getSizeBonusFromSize(initialData?.size || 'Medium'),
        startingHp: initialData?.startingHp ?? '',
        startingMaxHp: initialData?.startingMaxHp ?? '',
        hpPerLevel: initialData?.hpPerLevel ?? '',
        startingEnergy: initialData?.startingEnergy ?? '',
        startingMaxEnergy: initialData?.startingMaxEnergy ?? '',
        energyPerLevel: (initialData as any)?.energyPerLevel ?? '',
        startingMana: (initialData as any)?.startingMana ?? '',
        startingMaxMana: (initialData as any)?.startingMaxMana ?? '',
        carryWeight: initialData?.carryWeight ?? '',
        featTree: initialData?.featTree || '',
        visionType: (initialData as any)?.visionType || 'normal',
        dayVisionDistance: (initialData as any)?.dayVisionDistance ?? 120,
        nightVisionDistance: (initialData as any)?.nightVisionDistance ?? 60,
        attributeBonuses: (initialData as any)?.attributeBonuses || {},
        skillBonuses: (initialData as any)?.skillBonuses || {},
        defaultCustomSkills: ((initialData as any)?.defaultCustomSkills || []).map((sk: any) => ({ ...sk, _key: sk._key || Math.random().toString(36).slice(2) })),
        defaultTraits: ((initialData as any)?.defaultTraits || []).map((tr: any) => ({ ...tr, _key: tr._key || Math.random().toString(36).slice(2) })),
        energyType: (initialData as any)?.energyType || '',
      });
    }
  }, [open, initialData?.id]);

  const handleSpeciesImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (file) {
      const reader = new FileReader();
      reader.onload = (event) => {
        setFormData({ ...formData, defaultImage: event.target?.result as string });
      };
      reader.readAsDataURL(file);
    }
  };

  const handleNumericChange = (field: string, value: string) => {
    setFormData({ ...formData, [field]: value === '' ? '' : parseInt(value) });
  };

  // V3: stats are Max-only; keep the legacy starting/current value equal to Max
  // so new V3 characters begin with full bars.
  const handleV3MaxChange = (maxField: string, startField: string, value: string) => {
    const v = value === '' ? '' : parseInt(value);
    setFormData({ ...formData, [maxField]: v, [startField]: v });
  };

  const handleSizeChange = (newSize: string) => {
    setFormData({ 
      ...formData, 
      size: newSize, 
      sizeBonus: getSizeBonusFromSize(newSize) 
    });
  };

  const handleSubmit = () => {
    if (!formData.name.trim()) {
      toast({ title: 'Error', description: 'Species name is required', variant: 'destructive' });
      return;
    }
    onSave({
      ...formData,
      defaultImage: formData.defaultImage || undefined,
      lifespan: Number(formData.lifespan) || 100,
      speed: Number(formData.speed) || 30,
      flySpeed: Number(formData.flySpeed) || 0,
      // C.A.: blank stays unset so it defaults to half of Speed on read; every
      // other system keeps its old blank-means-0 behavior.
      swimSpeed: campaignSystem === 'ca'
        ? (formData.swimSpeed === '' ? null : Number(formData.swimSpeed))
        : (Number(formData.swimSpeed) || 0),
      naturalArmor: Number(formData.naturalArmor) || 5,
      startingHp: Number(formData.startingHp) || 10,
      startingMaxHp: Number(formData.startingMaxHp) || 10,
      hpPerLevel: Number(formData.hpPerLevel) || 5,
      startingEnergy: Number(formData.startingEnergy) || 10,
      startingMaxEnergy: Number(formData.startingMaxEnergy) || 10,
      energyPerLevel: Number(formData.energyPerLevel) || 6,
      startingMana: Number(formData.startingMana) || 0,
      startingMaxMana: Number(formData.startingMaxMana) || 0,
      carryWeight: Number(formData.carryWeight) || 50,
      visionType: formData.visionType || 'normal',
      dayVisionDistance: Number(formData.dayVisionDistance) || 120,
      nightVisionDistance: Number(formData.nightVisionDistance) || 60,
      energyType: formData.energyType.trim() || null,
    } as any);
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="bg-stone-900 border-stone-700 text-stone-200 max-w-2xl max-h-[90vh] flex flex-col">
        <DialogHeader className="shrink-0">
          <DialogTitle className="text-amber-500">
            {initialData ? 'Edit Campaign Species' : 'Create Campaign Species'}
          </DialogTitle>
          <DialogDescription className="text-stone-400">
            Define a custom species for this campaign
          </DialogDescription>
        </DialogHeader>

        <div className="flex-1 overflow-y-auto pr-4 min-h-0">
          <div className="space-y-4 py-4">
            <div className="grid grid-cols-2 gap-4">
              <div className="col-span-2">
                <Label>Name *</Label>
                <Input
                  value={formData.name}
                  onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                  className="bg-stone-800 border-stone-700"
                  data-testid="input-species-name"
                />
              </div>

              <div className="col-span-2">
                <Label>Description</Label>
                <Textarea
                  value={formData.description}
                  onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                  className="bg-stone-800 border-stone-700 min-h-[80px]"
                  data-testid="textarea-species-description"
                />
              </div>

              <div className="col-span-2">
                <Label>Default Token Image</Label>
                <div className="flex items-center gap-4">
                  {formData.defaultImage ? (
                    <div className="relative">
                      <img src={formData.defaultImage} alt="Species" className="h-16 w-16 rounded-full object-cover border border-stone-600" />
                      <button
                        type="button"
                        onClick={() => setFormData({ ...formData, defaultImage: '' })}
                        className="absolute -top-1 -right-1 bg-red-600 text-white rounded-full h-5 w-5 text-xs flex items-center justify-center hover:bg-red-500"
                      >
                        ×
                      </button>
                    </div>
                  ) : (
                    <div className="h-16 w-16 rounded-full bg-stone-700 flex items-center justify-center border border-stone-600">
                      <User className="h-8 w-8 text-stone-500" />
                    </div>
                  )}
                  <div className="flex gap-2">
                    <input
                      ref={speciesImageInputRef}
                      type="file"
                      accept="image/*"
                      className="hidden"
                      onChange={handleSpeciesImageUpload}
                    />
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => speciesImageInputRef.current?.click()}
                      className="bg-stone-800 border-stone-700 hover:bg-stone-700"
                    >
                      Upload
                    </Button>
                    <Button
                      type="button"
                      variant="outline"
                      onClick={() => setShowSpeciesImageBrowser(true)}
                      className="bg-stone-800 border-stone-700 hover:bg-stone-700"
                    >
                      <Folder className="h-4 w-4 mr-2" />
                      Browse
                    </Button>
                  </div>
                </div>
              </div>

              <div>
                <Label>Lifespan (years)</Label>
                <NumberInput
                  value={formData.lifespan as number}
                  fallback={100}
                  onChange={(v) => setFormData({ ...formData, lifespan: v ?? 100 })}
                  className="bg-stone-800 border-stone-700"
                />
              </div>

              <div>
                <Label>Size</Label>
                <Select value={formData.size} onValueChange={handleSizeChange}>
                  <SelectTrigger className="bg-stone-800 border-stone-700" data-testid="select-species-size">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    {sizeOptions.map((size) => (
                      <SelectItem key={size} value={size}>{size}</SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label>Speed (ft)</Label>
                <NumberInput
                  value={formData.speed as number}
                  fallback={30}
                  onChange={(v) => setFormData({ ...formData, speed: v ?? 30 })}
                  className="bg-stone-800 border-stone-700"
                />
              </div>

              <div>
                <Label>Fly Speed (ft)</Label>
                <NumberInput
                  value={formData.flySpeed as number}
                  onChange={(v) => setFormData({ ...formData, flySpeed: v ?? 0 })}
                  className="bg-stone-800 border-stone-700"
                />
              </div>

              {(campaignSystem === 'aa-v3' || campaignSystem === 'ca') && (
              <div>
                <Label>Swim Speed (ft){campaignSystem === 'ca' && ' (blank = half Speed)'}</Label>
                <NumberInput
                  value={formData.swimSpeed === '' ? null : (formData.swimSpeed as number)}
                  optional={campaignSystem === 'ca'}
                  onChange={(v) => setFormData({ ...formData, swimSpeed: v ?? (campaignSystem === 'ca' ? '' : 0) })}
                  className="bg-stone-800 border-stone-700"
                  data-testid="input-species-swimspeed"
                />
              </div>
              )}

              {campaignSystem !== 'aa-v3' && (
              <div>
                <Label>Natural Armor</Label>
                <NumberInput
                  value={formData.naturalArmor as number}
                  fallback={5}
                  onChange={(v) => setFormData({ ...formData, naturalArmor: v ?? 5 })}
                  className="bg-stone-800 border-stone-700"
                />
              </div>
              )}

              <div>
                <Label>Size Bonus</Label>
                <Input
                  type="number"
                  value={formData.sizeBonus}
                  disabled
                  className="bg-stone-800 border-stone-700 opacity-50"
                />
              </div>

              {/* HP and Energy are Rank, not Race, for C.A. - not shown here;
                  see the character sheet's Rank info instead. */}
              {campaignSystem !== 'ca' && (
              <>
              <div className="col-span-2 border-t border-stone-700 pt-3 mt-2">
                <Label className="text-sm font-semibold text-red-400">HP</Label>
              </div>
              {campaignSystem !== 'aa-v3' && (
              <div>
                <Label>Starting HP</Label>
                <NumberInput
                  value={formData.startingHp as number}
                  fallback={10}
                  onChange={(v) => setFormData({ ...formData, startingHp: v ?? 10 })}
                  className="bg-stone-800 border-stone-700"
                />
              </div>
              )}
              <div>
                <Label>Max HP</Label>
                <NumberInput
                  value={formData.startingMaxHp as number}
                  fallback={10}
                  onChange={(v) => {
                    const n = v ?? 10;
                    setFormData({ ...formData, startingMaxHp: n, ...(campaignSystem === 'aa-v3' ? { startingHp: n } : {}) });
                  }}
                  className="bg-stone-800 border-stone-700"
                />
              </div>
              <div>
                <Label>HP Per Level</Label>
                <NumberInput
                  value={formData.hpPerLevel as number}
                  fallback={5}
                  onChange={(v) => setFormData({ ...formData, hpPerLevel: v ?? 5 })}
                  className="bg-stone-800 border-stone-700"
                />
              </div>

              <div className="col-span-2 border-t border-stone-700 pt-3 mt-2">
                <Label className="text-sm font-semibold text-cyan-400">Energy</Label>
              </div>
              {campaignSystem !== 'aa-v3' && (
              <div>
                <Label>Starting Energy</Label>
                <NumberInput
                  value={formData.startingEnergy as number}
                  fallback={10}
                  onChange={(v) => setFormData({ ...formData, startingEnergy: v ?? 10 })}
                  className="bg-stone-800 border-stone-700"
                />
              </div>
              )}
              <div>
                <Label>Max Energy</Label>
                <NumberInput
                  value={formData.startingMaxEnergy as number}
                  fallback={10}
                  onChange={(v) => {
                    const n = v ?? 10;
                    setFormData({ ...formData, startingMaxEnergy: n, ...(campaignSystem === 'aa-v3' ? { startingEnergy: n } : {}) });
                  }}
                  className="bg-stone-800 border-stone-700"
                />
              </div>
              {campaignSystem !== 'aa-v2' && campaignSystem !== 'aa-v3' && (
                <div>
                  <Label>Energy Per Level</Label>
                  <NumberInput
                    value={formData.energyPerLevel as number}
                    fallback={6}
                    onChange={(v) => setFormData({ ...formData, energyPerLevel: v ?? 6 })}
                    className="bg-stone-800 border-stone-700"
                  />
                </div>
              )}
              </>
              )}

              {(campaignSystem === 'aa-v2' || campaignSystem === 'aa-v3') && (
                <>
                  <div className="col-span-2 border-t border-stone-700 pt-3 mt-2">
                    <Label className="text-sm font-semibold text-fuchsia-400">Mana</Label>
                  </div>
                  {campaignSystem !== 'aa-v3' && (
                  <div>
                    <Label>Starting Mana</Label>
                    <NumberInput
                      value={formData.startingMana as number}
                      onChange={(v) => setFormData({ ...formData, startingMana: v ?? 0 })}
                      className="bg-stone-800 border-stone-700"
                    />
                  </div>
                  )}
                  <div>
                    <Label>Max Mana</Label>
                    <NumberInput
                      value={formData.startingMaxMana as number}
                      onChange={(v) => {
                        const n = v ?? 0;
                        setFormData({ ...formData, startingMaxMana: n, ...(campaignSystem === 'aa-v3' ? { startingMana: n } : {}) });
                      }}
                      className="bg-stone-800 border-stone-700"
                    />
                  </div>
                </>
              )}

              <div>
                <Label>Carry Weight</Label>
                <NumberInput
                  value={formData.carryWeight as number}
                  fallback={50}
                  onChange={(v) => setFormData({ ...formData, carryWeight: v ?? 50 })}
                  className="bg-stone-800 border-stone-700"
                />
              </div>

              <div className="col-span-2 border-t border-stone-700 pt-3 mt-2">
                <Label className="text-sm font-semibold text-stone-300">Vision</Label>
              </div>

              <div className="col-span-2">
                <Label>Vision Type</Label>
                <Select value={formData.visionType} onValueChange={(value) => setFormData({ ...formData, visionType: value })}>
                  <SelectTrigger className="bg-stone-800 border-stone-700" data-testid="select-campaign-species-visiontype">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="normal">Normal</SelectItem>
                    <SelectItem value="darkvision">Darkvision</SelectItem>
                    <SelectItem value="blindsight">Blindsight</SelectItem>
                    <SelectItem value="truesight">Truesight</SelectItem>
                    <SelectItem value="tremorsense">Tremorsense</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div>
                <Label>Day Vision Distance (ft)</Label>
                <NumberInput
                  value={formData.dayVisionDistance as number}
                  fallback={60}
                  onChange={(v) => setFormData({ ...formData, dayVisionDistance: v ?? 60 })}
                  className="bg-stone-800 border-stone-700"
                  data-testid="input-campaign-species-dayvision"
                />
              </div>

              <div>
                <Label>Night Vision Distance (ft)</Label>
                <NumberInput
                  value={formData.nightVisionDistance as number}
                  fallback={30}
                  onChange={(v) => setFormData({ ...formData, nightVisionDistance: v ?? 30 })}
                  className="bg-stone-800 border-stone-700"
                  data-testid="input-campaign-species-nightvision"
                />
              </div>

              {campaignSystem !== 'aa-v3' && campaignSystem !== 'ca' && (
              <div className="col-span-2">
                <Label>{campaignSystem === 'aa-v2' ? 'Skill Tree' : 'Feat Tree'}</Label>
                <Select
                  value={formData.featTree || "_none"}
                  onValueChange={(value) => setFormData({ ...formData, featTree: value === "_none" ? "" : value })}
                >
                  <SelectTrigger className="bg-stone-800 border-stone-700" data-testid="select-species-feattree">
                    <SelectValue placeholder={campaignSystem === 'aa-v2' ? 'Select a skill tree...' : 'Select a feat tree...'} />
                  </SelectTrigger>
                  <SelectContent>
                    <SelectItem value="_none">None</SelectItem>
                    {featTrees.map((tree) => (
                      <SelectItem key={tree.id} value={tree.id}>
                        {tree.name}
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>
              )}

              {/* Progression is set up per admin system, not per species -
                  C.A. instead gets Cultivation: the Ability tab's default
                  Energy Type, changeable per-character afterward. */}
              {campaignSystem === 'ca' && (
                <div className="col-span-2 space-y-4 border-t border-stone-700 pt-4">
                  <Label className="text-sm font-semibold text-stone-300">Cultivation</Label>
                  <div>
                    <Label>Energy Type</Label>
                    <Input
                      value={formData.energyType}
                      onChange={(e) => setFormData({ ...formData, energyType: e.target.value })}
                      placeholder="e.g. Flame, Frost, Storm"
                      className="bg-stone-800 border-stone-700"
                      data-testid="input-species-energy-type"
                    />
                    <p className="text-xs text-stone-500 mt-1">
                      Shown on the Ability tab by default; a character can change theirs later.
                    </p>
                  </div>
                </div>
              )}

              {campaignSystem === 'aa-v3' && (
                <div className="col-span-2 space-y-4 border-t border-stone-700 pt-4">
                  <V3SpeciesDefaultsEditor
                    attributeBonuses={formData.attributeBonuses}
                    skillBonuses={formData.skillBonuses}
                    defaultCustomSkills={formData.defaultCustomSkills}
                    defaultTraits={formData.defaultTraits}
                    onChange={(patch) => setFormData({ ...formData, ...patch })}
                  />
                </div>
              )}
            </div>
          </div>
        </div>

        <div className="flex justify-end gap-2 pt-4 shrink-0 border-t border-stone-700">
          <Button
            variant="outline"
            onClick={() => onOpenChange(false)}
            className="bg-stone-800 border-stone-700"
          >
            Cancel
          </Button>
          <Button
            onClick={handleSubmit}
            disabled={isLoading || !formData.name.trim()}
            className="bg-amber-700 hover:bg-amber-600"
            data-testid="button-save-species"
          >
            {isLoading ? 'Saving...' : (initialData ? 'Update Species' : 'Create Species')}
          </Button>
        </div>
      </DialogContent>

      <ImageBrowser
        open={showSpeciesImageBrowser}
        onOpenChange={setShowSpeciesImageBrowser}
        onSelect={(imageBase64) => {
          setFormData({ ...formData, defaultImage: imageBase64 });
        }}
        title="Select Species Image"
      />
    </Dialog>
  );
}

function SidePanelChat({ campaignId, role, members, characters, currentUserId, rollCharacterId }: { campaignId: string; role: string; members?: any[]; characters?: any[]; currentUserId?: string; rollCharacterId?: string }) {
  // The dice roller lives here rather than in the top-left toolbar: a roll is a
  // thing you say to the table, and its result lands in this log anyway.
  const [diceMenuOpen, setDiceMenuOpen] = useState(false);
  const { toast } = useToast();
  const { user } = useAuth();
  const [message, setMessage] = useState('');
  // The log is kept outside this panel (lib/chatLog.ts), so opening it shows
  // the table's chat at once instead of fetching it again every time.
  const messages = useChatLog(campaignId);
  const [chatTarget, setChatTarget] = useState<string>('all');
  const [filter, setFilter] = useState<'all' | 'rolls' | 'chat'>('all');
  const messagesEndRef = useRef<HTMLDivElement>(null);
  const scrollAreaRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    setTimeout(() => {
      messagesEndRef.current?.scrollIntoView({ behavior: 'auto' });
    }, 100);
  }, [messages]);

  const handleSend = () => {
    if (!message.trim()) return;
    const text = message.trim();

    const rollMatch = text.match(/^\/roll\s+(.+)$/i);
    if (rollMatch) {
      try {
        const result = rollDice(rollMatch[1]);
        const rollText = formatRollResult(result);
        const rollMsg = `rolled ${rollMatch[1]}: ${rollText}`;
        if (chatTarget !== 'all') {
          const targetMember = (members || []).find((m: any) => m.userId === chatTarget);
          gameWs.sendChatMessage(user?.id || '', user?.username || '', rollMsg, 'whisper', chatTarget, targetMember?.username || '');
        } else {
          gameWs.sendChatMessage(user?.id || '', user?.username || '', rollMsg, 'roll');
        }
      } catch (err: any) {
        toast({ title: "Invalid dice expression", description: err.message || "Could not parse dice formula", variant: "destructive" });
      }
      setMessage('');
      return;
    }

    if (chatTarget !== 'all') {
      const targetMember = (members || []).find((m: any) => m.userId === chatTarget);
      gameWs.sendChatMessage(user?.id || '', user?.username || '', text, 'whisper', chatTarget, targetMember?.username || '');
    } else {
      gameWs.sendChatMessage(user?.id || '', user?.username || '', text, 'chat');
    }
    setMessage('');
  };

  const handleClearChat = async () => {
    try {
      await api.clearChatMessages(campaignId);
      chatCleared(campaignId);
      toast({ title: "Chat cleared" });
    } catch (err) {
      toast({ title: "Failed to clear chat", variant: "destructive" });
    }
  };

  const parseRollTotal = (text: string) => {
    const allMatches = text.matchAll(/=\s*(-?\d+)/g);
    const matches = Array.from(allMatches);
    if (matches.length > 0) {
      const lastMatch = matches[matches.length - 1];
      return parseInt(lastMatch[1]);
    }
    return null;
  };

  const otherMembers = (members || []).filter((m: any) => m.userId !== user?.id);

  // The picture on a chat/roll message.
  //
  // The rule is: your own picture until you're playing a character, and that
  // character's once you are. A message keeps the picture it was sent under, // the server stamps it on the way in, so being reassigned to someone else
  // doesn't go back and rewrite every line you ever said as the last one.
  // Anything said before that was stamped gets worked out here instead, by
  // the same rule, as though it had been said now. NPC/actor rolls have no
  // owning member, so they fall back to matching a character by name.
  //
  // The frames used to be painted in each player's beacon colour, which is
  // right on the map and on the tracker - that is what the colour is for,
  // telling people apart at a glance on a busy board. In a list of messages
  // every line is already labelled with a name, so the colour wasn't telling
  // anyone anything; it just put a row of arbitrary colours through the one
  // panel that is otherwise all gilt on stone. The frames are the app's now.
  // An aura is different: it is chosen, and it still shows.
  const resolveMessageIdentity = (msg: any) => {
    const member = (members || []).find((m: any) => m.userId === msg.userId);
    const assignedChar = member?.assignedCharacterId ? (characters || []).find((c: any) => c.id === member.assignedCharacterId) : null;
    const namedChar = !assignedChar ? (characters || []).find((c: any) => c.name === msg.sender) : null;
    const char = assignedChar || namedChar;
    const portrait = msg.senderAvatar || char?.portrait || member?.avatarUrl;
    const aura = char?.caAuraColor ? caAuraOf(char) : null;
    return { portrait, aura };
  };

  const isRollMessage = (msg: any) => msg.type === 'roll' || (msg.type !== 'system' && msg.type !== 'gm-audit' && !!msg.text?.includes('rolled'));
  const isEventMessage = (msg: any) => msg.type === 'system' || msg.type === 'gm-audit';

  const visibleMessages = messages.filter((msg: any) => msg.type !== 'gm-audit' || role === 'gm' || role === 'assistant_gm');
  const filteredMessages = visibleMessages.filter((msg: any) => {
    if (filter === 'all') return true;
    if (filter === 'rolls') return isRollMessage(msg);
    return !isRollMessage(msg) && !isEventMessage(msg);
  });

  return (
    <div className="flex flex-col h-full">
      <div className="flex items-center gap-1.5 px-4 pt-3 pb-2 border-b border-stone-800">
        {(['all', 'rolls', 'chat'] as const).map((f) => (
          <button
            key={f}
            onClick={() => setFilter(f)}
            className={`px-2.5 py-1 rounded-md border text-[11px] font-semibold capitalize transition-colors ${filter === f ? 'bg-amber-900/30 border-amber-600/60 text-amber-300' : 'bg-stone-800/60 border-stone-700 text-stone-400 hover:text-stone-200 hover:border-stone-600'}`}
            data-testid={`button-chat-filter-${f}`}
          >
            {f}
          </button>
        ))}
        {role === 'gm' && (
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="ml-auto px-2 py-1 rounded-md border bg-stone-800/60 border-stone-700 text-stone-400 hover:text-stone-200 hover:border-stone-600 transition-colors"
                data-testid="button-chat-options"
              >
                <MoreVertical className="h-3.5 w-3.5" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="bg-stone-900 border-stone-700">
              <DropdownMenuItem
                onClick={handleClearChat}
                className="text-red-400 focus:text-red-300 focus:bg-red-900/30"
                data-testid="button-clear-chat"
              >
                <Trash2 className="h-3.5 w-3.5 mr-2" /> Clear Chat
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        )}
      </div>
      <ScrollArea className="flex-1 px-4 mb-2" ref={scrollAreaRef}>
        <div className="space-y-2 py-2">
          {filteredMessages.map((msg, i) => {
            const isRoll = isRollMessage(msg);
            const isWhisper = msg.type === 'whisper';
            const isEvent = isEventMessage(msg);
            const rollTotal = isRoll ? parseRollTotal(msg.text) : null;
            const isMe = msg.userId === user?.id;
            const time = new Date(msg.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

            // Crafting experiments: the GM decides what they made, right here.
            if (msg.type === 'gm-audit' && parseCraftChat(msg.text)) {
              return (
                <div key={msg.id || i} data-testid="chat-craft-experiment">
                  <CraftChatCard text={msg.text} />
                  <div className="text-[10px] text-stone-600 text-right mt-0.5">{time} · only GMs see this</div>
                </div>
              );
            }
            if (isEvent) {
              return (
                <div key={msg.id || i} className="text-center text-[11px] text-stone-500 italic py-1">
                  {msg.text} <span className="text-stone-600">· {time}</span>
                </div>
              );
            }

            const { portrait, aura } = resolveMessageIdentity(msg);
            return (
              <div
                key={msg.id || i}
                className={`flex items-center gap-2 rounded-lg border p-2 ${isWhisper ? 'border-amber-800/40 bg-amber-950/20' : 'border-stone-800/70 bg-stone-950/40'}`}
              >
                <div
                  className="chrome-frame relative w-8 h-8 rounded-lg overflow-hidden shrink-0 border bg-stone-900 self-start"
                >
                  {portrait ? (
                    <img src={portrait} alt="" className="w-full h-full object-cover" />
                  ) : (
                    <div className="w-full h-full flex items-center justify-center text-stone-500">
                      <User className="h-3.5 w-3.5" />
                    </div>
                  )}
                  {/* Over the portrait, and few enough at 32px that it reads
                      as the frame moving rather than as clutter on a face. */}
                  {aura && <AuraCurrentField {...aura} count={4} />}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-1.5">
                    <span className="text-xs font-bold shrink-0 text-stone-100">
                      {msg.sender}
                    </span>
                    {isWhisper && (
                      <span className="text-[10px] text-amber-400/70 shrink-0">
                        {isMe ? `to ${msg.recipientName || 'someone'}` : 'whispers'}
                      </span>
                    )}
                    <span className="text-[10px] text-stone-500 shrink-0">{time}</span>
                  </div>
                  {rollTotal !== null ? (
                    <RollBody text={msg.text} total={rollTotal} aura={aura} />
                  ) : (
                    <div className={`text-sm mt-0.5 ${isWhisper ? 'text-amber-200 italic' : 'text-stone-300'}`}>
                      {msg.text}
                    </div>
                  )}
                </div>
              </div>
            );
          })}
          <div ref={messagesEndRef} />
        </div>
      </ScrollArea>
      <div className="px-4 pb-3 pt-1 border-t border-stone-800">
        <div className="flex items-center gap-1 mb-1.5">
          <span className="text-[10px] text-stone-500">To:</span>
          <select
            value={chatTarget}
            onChange={(e) => setChatTarget(e.target.value)}
            className="chrome-frame bg-stone-900 border text-stone-200 text-xs rounded px-1.5 py-0.5 h-6 min-w-0 flex-1 max-w-[160px]"
            data-testid="select-chat-target"
          >
            <option value="all">All</option>
            {otherMembers.map((m: any) => (
              <option key={m.userId} value={m.userId}>
                {m.username} {m.role === 'gm' ? '(GM)' : m.role === 'assistant_gm' ? '(Asst. GM)' : ''}
              </option>
            ))}
          </select>
          {chatTarget !== 'all' && (
            <span className="text-[10px] text-amber-400">Private</span>
          )}
        </div>
        <div className="flex gap-2">
          <div className="relative shrink-0">
            <Button
              size="sm"
              variant="outline"
              onClick={() => setDiceMenuOpen((v) => !v)}
              className={`h-9 px-2 border-stone-700 ${diceMenuOpen ? 'bg-amber-900/30 border-amber-600 text-amber-300' : 'bg-stone-800 text-stone-300 hover:text-white'}`}
              title="Roll dice"
              data-testid="button-chat-dice-roller"
            >
              <Dices className="h-4 w-4" />
            </Button>
            {diceMenuOpen && (
              <div className="absolute bottom-full mb-1 left-0 bg-stone-900/95 border border-stone-700 rounded-lg p-2 shadow-xl z-50">
                <div className="flex flex-col gap-1 min-w-[80px]">
                  {['d4', 'd6', 'd8', 'd10', 'd12', 'd20'].map((die) => (
                    <Button
                      key={die}
                      variant="ghost"
                      size="sm"
                      onClick={() => {
                        gameWs.sendDiceRoll(die, 0, undefined, rollCharacterId);
                        setDiceMenuOpen(false);
                      }}
                      className="text-white/80 hover:text-white hover:bg-white/10 justify-start font-mono"
                      data-testid={`button-roll-${die}`}
                    >
                      {die.toUpperCase()}
                    </Button>
                  ))}
                </div>
              </div>
            )}
          </div>
          <Input
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder={chatTarget !== 'all' ? "Private message..." : "Type a message or /roll 1d20..."}
            className={`h-9 text-sm ${chatTarget !== 'all' ? 'bg-amber-900/20 border-amber-700 text-amber-200' : 'bg-stone-800 border-stone-700 text-stone-200'}`}
            onKeyDown={(e) => e.key === 'Enter' && handleSend()}
            data-testid="input-chat-message"
          />
          <Button
            size="sm"
            onClick={handleSend}
            disabled={!message.trim()}
            className={`h-9 ${chatTarget !== 'all' ? 'bg-amber-600 hover:bg-amber-700 text-white' : 'bg-amber-600 hover:bg-amber-700 text-white'}`}
            data-testid="button-send-chat"
          >
            <Send className="h-4 w-4" />
          </Button>
        </div>
      </div>
    </div>
  );
}

/**
 * A roll in the log: its name, its total, and the working folded away.
 *
 * The total is the thing people are looking for, so it sits in the middle on
 * its own with the roll's name over it. The working is behind a press, * there whenever anyone wants to check it, not in the way of the next line.
 */
function RollBody({ text, total, aura }: { text: string; total: number; aura: any }) {
  const [open, setOpen] = useState(false);
  const { name, working } = useMemo(() => splitRollLine(text), [text]);
  const showWorking = !!working && working !== String(total);
  return (
    <div className="mt-1 flex flex-col items-center text-center" data-testid="chat-roll">
      {name && (
        <div className="text-[11px] uppercase tracking-wide text-stone-400 truncate max-w-full" data-testid="chat-roll-name">
          {name}
        </div>
      )}
      {/* The number is the whole point of a roll, so it is the size of one.
          No box around it: a border at this size reads as a cramped little
          cell rather than a total, so the number sits bare on the card and
          its own weight does the work. Sized here rather than as a class so
          the number and the reason for it stay together. */}
      <span
        className="relative mt-0.5 inline-block font-bold tabular-nums leading-none"
        style={{ color: 'var(--ca-gilt-bright)', fontSize: 30, lineHeight: 1, padding: '2px 8px' }}
        data-testid="chat-roll-total"
      >
        {aura && <AuraCurrentField {...aura} count={4} />}
        <span className="relative">{total}</span>
      </span>
      {showWorking && (
        <>
          <button
            type="button"
            onClick={() => setOpen((v) => !v)}
            aria-expanded={open}
            className="mt-1 inline-flex items-center gap-1 text-[10px] text-stone-500 hover:text-amber-300"
            data-testid="chat-roll-toggle"
          >
            <ChevronRight className={`h-3 w-3 transition-transform ${open ? 'rotate-90' : ''}`} />
            {open ? 'Hide the working' : 'Show the working'}
          </button>
          {open && (
            <div className="mt-1 w-full rounded border border-stone-800 bg-stone-950/70 px-2 py-1 text-[11px] font-mono text-stone-400 whitespace-pre-wrap break-words"
              data-testid="chat-roll-working">
              {working}
            </div>
          )}
        </>
      )}
    </div>
  );
}

function SandboxSheetEditor({ 
  item, 
  campaignId,
  onClose, 
  isMobile,
  templates,
  role,
  panelKey,
  zIndex = 45,
  onBringToFront,
  enterAoeMode,
  tokens,
  activeScene,
  setPendingSandboxAoe
}: { 
  item: { id: string; name: string; type: 'actor' | 'template'; templateId?: string | null; data?: string };
  campaignId: string;
  onClose: () => void;
  isMobile: boolean;
  templates: any[];
  role: string;
  panelKey?: string;
  zIndex?: number;
  onBringToFront?: () => void;
  enterAoeMode?: (spell: any, casterTokenId: string, pendingRollEntry?: any) => void;
  tokens?: any[];
  activeScene?: any;
  setPendingSandboxAoe?: (pending: { rollFormula: string; hitFormula?: string; damageFormula?: string; context: Record<string, any>; actorName: string; buttonLabel: string; } | null) => void;
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [collapsed, setCollapsed] = useState(false);
  const [position, setPosition] = useState({ x: 100 + Math.random() * 200, y: 80 + Math.random() * 100 });
  const [lastRollResult, setLastRollResult] = useState<DiceRollResult | null>(null);
  const [rollResultVisible, setRollResultVisible] = useState(false);
  const rollResultTimeoutRef = useRef<any>(null);

  const interpolateColor = (color1: string, color2: string, t: number): string => {
    const hex = (c: string) => {
      const h = c.replace('#', '');
      return [parseInt(h.slice(0, 2), 16), parseInt(h.slice(2, 4), 16), parseInt(h.slice(4, 6), 16)];
    };
    const [r1, g1, b1] = hex(color1);
    const [r2, g2, b2] = hex(color2);
    const r = Math.round(r1 + (r2 - r1) * t);
    const g = Math.round(g1 + (g2 - g1) * t);
    const b = Math.round(b1 + (b2 - b1) * t);
    return `#${r.toString(16).padStart(2, '0')}${g.toString(16).padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
  };

  const getBarColor = (current: number, max: number, prop: any) => {
    if (max <= 0) return prop.barColor || '#d97706';
    const percent = (current / max) * 100;

    if (prop.useGradient && prop.colorThresholds?.length >= 2) {
      const sorted = [...prop.colorThresholds].sort((a: any, b: any) => a.percent - b.percent);
      let lower = sorted[0];
      let upper = sorted[sorted.length - 1];
      for (let i = 0; i < sorted.length - 1; i++) {
        if (percent >= sorted[i].percent && percent <= sorted[i + 1].percent) {
          lower = sorted[i];
          upper = sorted[i + 1];
          break;
        }
      }
      const t = upper.percent === lower.percent ? 0 : (percent - lower.percent) / (upper.percent - lower.percent);
      return interpolateColor(lower.color, upper.color, Math.max(0, Math.min(1, t)));
    }

    if (prop.colorThresholds?.length) {
      const sorted = [...prop.colorThresholds].sort((a: any, b: any) => b.percent - a.percent);
      for (const threshold of sorted) {
        if (percent <= threshold.percent) {
          return threshold.color;
        }
      }
      return prop.barColor || '#22c55e';
    }

    return prop.barColor || '#d97706';
  };

  const templateData = useMemo(() => {
    try {
      let raw: any = {};
      if (item.type === 'template') {
        const liveTemplate = templates.find((t: any) => t.id === item.id);
        raw = JSON.parse((liveTemplate?.data || item.data) || '{}');
      } else {
        const linkedTemplate = templates.find((t: any) => t.id === item.templateId);
        raw = linkedTemplate ? JSON.parse(linkedTemplate.data || '{}') : {};
      }
      
      return migrateTemplateData(raw);
    } catch { return migrateTemplateData({}); }
  }, [item, templates]);

  const settings = templateData.settings || {};
  const [size, setSize] = useState({ 
    width: settings.defaultWidth || 450, 
    height: settings.defaultHeight || 550 
  });

  const [isDragging, setIsDragging] = useState(false);
  const [dragOffset, setDragOffset] = useState({ x: 0, y: 0 });
  const [isResizing, setIsResizing] = useState<string | null>(null);
  const resizeStartRef = useRef({ x: 0, y: 0, width: 0, height: 0, posX: 0, posY: 0 });
  const [selectedTemplateId, setSelectedTemplateId] = useState<string | null>(item.templateId || null);
  const [showActorSettings, setShowActorSettings] = useState(false);
  const [showTemplateSettings, setShowTemplateSettings] = useState(false);
  const [showRestMenu, setShowRestMenu] = useState(false);

  const [addingProperty, setAddingProperty] = useState(false);
  const [newPropKey, setNewPropKey] = useState('');
  const [newPropLabel, setNewPropLabel] = useState('');
  const [newPropType, setNewPropType] = useState<string>('text');
  const [newPropOptions, setNewPropOptions] = useState('');
  const [newPropDefault, setNewPropDefault] = useState('');
  const [newPropX, setNewPropX] = useState(10);
  const [newPropY, setNewPropY] = useState(10);
  const [newPropWidth, setNewPropWidth] = useState(200);
  const [newPropHeight, setNewPropHeight] = useState(40);
  const [newPropLabelFontSize, setNewPropLabelFontSize] = useState(11);
  const [newPropValueFontSize, setNewPropValueFontSize] = useState(13);
  const [newPropLabelPosition, setNewPropLabelPosition] = useState<string>('top');
  const [newPropTooltip, setNewPropTooltip] = useState('');
  const [newPropStyle, setNewPropStyle] = useState<PropertyStyle>({});
  const [newPropCreatorPos, setNewPropCreatorPos] = useState({ x: 200, y: 100 });
  const [isNewPropDragging, setIsNewPropDragging] = useState(false);
  const newPropDragRef = useRef({ x: 0, y: 0, startX: 0, startY: 0 });
  const [selectedPropertyId, setSelectedPropertyId] = useState<string | null>(null);
  const [propSettingsOpen, setPropSettingsOpen] = useState(false);
  const [propContextMenu, setPropContextMenu] = useState<{ x: number; y: number; propId: string } | null>(null);
  const [sectionContextMenu, setSectionContextMenu] = useState<{ x: number; y: number; sectionId: string } | null>(null);
  const [editingSectionName, setEditingSectionName] = useState<string | null>(null);
  const [propSettingsPanelPos, setPropSettingsPanelPos] = useState({ x: 400, y: 200 });
  const [propSettingsPanelSize, setPropSettingsPanelSize] = useState({ width: 280, height: 520 });
  const [isPropSettingsDragging, setIsPropSettingsDragging] = useState(false);
  const [isPropSettingsResizing, setIsPropSettingsResizing] = useState(false);
  const propSettingsDragRef = useRef({ x: 0, y: 0, startX: 0, startY: 0 });
  const propSettingsResizeRef = useRef({ x: 0, y: 0, w: 0, h: 0 });
  const [draggingPropertyId, setDraggingPropertyId] = useState<string | null>(null);
  const [resizingPropertyId, setResizingPropertyId] = useState<string | null>(null);
  const [dragOverrides, setDragOverrides] = useState<Record<string, { x?: number; y?: number; width?: number; height?: number }>>({});
  const propDragStartRef = useRef({ x: 0, y: 0, propX: 0, propY: 0 });
  const propResizeStartRef = useRef({ x: 0, y: 0, w: 0, h: 0 });
  const layoutSaveTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  const [actorValues, setActorValues] = useState<Record<string, string>>(() => {
    try {
      const d = JSON.parse(item.data || '{}');
      const values = d.values || {};
      if (item.type === 'actor' && !values.name) {
        values.name = item.name;
      }
      return values;
    } catch { return item.type === 'actor' ? { name: item.name } : {}; }
  });
  const actorSaveTimeoutRef = useRef<NodeJS.Timeout | null>(null);

  const [embeddedItems, setEmbeddedItems] = useState<Array<{
    id: string;
    templateId: string;
    name: string;
    values: Record<string, string>;
    quantity?: number;
  }>>(() => {
    try {
      const d = JSON.parse(item.data || '{}');
      return d.embeddedItems || [];
    } catch { return []; }
  });
  const [showEmbeddedItems, setShowEmbeddedItems] = useState(true);
  const [expandedEmbeddedItems, setExpandedEmbeddedItems] = useState<Set<string>>(new Set());
  const [addEmbeddedItemOpen, setAddEmbeddedItemOpen] = useState(false);

  const getExpressionContext = useCallback((): ExpressionContext => {
    const propDefs: Record<string, { type: string; defaultValue?: any }> = {};
    if (templateData) {
      for (const [key, prop] of Object.entries(templateData.properties)) {
        propDefs[key] = { type: prop.type, defaultValue: prop.defaultValue };
      }
    }
    return { values: actorValues, properties: propDefs };
  }, [actorValues, templateData]);

  const [containerAddTarget, setContainerAddTarget] = useState<{ parentId: string; tabId?: string } | null>(null);
  const [activeTabState, setActiveTabState] = useState<Record<string, string>>({});
  const [collapsedPanels, setCollapsedPanels] = useState<Record<string, boolean>>({});
  const [addNodeDialogOpen, setAddNodeDialogOpen] = useState(false);
  const [pfpEditorOpen, setPfpEditorOpen] = useState<string | null>(null);
  const [pfpEditorPos, setPfpEditorPos] = useState({ x: 200, y: 200 });
  const pfpDragRef = useRef({ startX: 0, startY: 0, posX: 0, posY: 0 });
  const [pfpDragging, setPfpDragging] = useState(false);
  const [pfpImageBrowserOpen, setPfpImageBrowserOpen] = useState(false);
  const [pfpCropImage, setPfpCropImage] = useState<string | null>(null);
  const [pfpCropArea, setPfpCropArea] = useState({ x: 0, y: 0, size: 100 });
  const pfpCropCanvasRef = useRef<HTMLCanvasElement>(null);
  const pfpCropImgRef = useRef<HTMLImageElement>(null);
  const tabImageInputRef = useRef<HTMLInputElement>(null);
  const [tabImageTarget, setTabImageTarget] = useState<{tabNodeId: string; childId: string} | null>(null);
  const pfpFileInputRef = useRef<HTMLInputElement>(null);

  const updateTemplateMutationSheet = useMutation({
    mutationFn: (data: any) => api.updateSandboxTemplate(campaignId, item.id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sandbox-templates', campaignId] });
    },
  });

  const MIN_WIDTH = 280;
  const MIN_HEIGHT = 200;
  const MAX_WIDTH = 900;
  const MAX_HEIGHT = 800;

  const updateActorMutation = useMutation({
    mutationFn: (data: any) => api.updateSandboxActor(campaignId, item.id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sandbox-actors', campaignId] });
    },
  });

  const handleTemplateChange = (templateId: string) => {
    setSelectedTemplateId(templateId || null);
    updateActorMutation.mutate({ templateId: templateId || null });
    toast({ title: templateId ? "Template assigned" : "Template removed" });
  };

  const handlePointerDown = (e: React.PointerEvent) => {
    if (isMobile) return;
    const target = e.target as HTMLElement;
    if (target.closest('button')) return;
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    setIsDragging(true);
    setDragOffset({ x: e.clientX - position.x, y: e.clientY - position.y });
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (!isDragging) return;
    setPosition({ x: e.clientX - dragOffset.x, y: e.clientY - dragOffset.y });
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    setIsDragging(false);
    const el = e.currentTarget as HTMLElement;
    if (el.hasPointerCapture(e.pointerId)) {
      el.releasePointerCapture(e.pointerId);
    }
  };

  const handleResizePointerDown = (e: React.PointerEvent, direction: string) => {
    e.stopPropagation();
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    setIsResizing(direction);
    resizeStartRef.current = { x: e.clientX, y: e.clientY, width: size.width, height: size.height, posX: position.x, posY: position.y };
  };

  const handleResizePointerMove = (e: React.PointerEvent) => {
    if (!isResizing) return;
    const dx = e.clientX - resizeStartRef.current.x;
    const dy = e.clientY - resizeStartRef.current.y;
    const s = resizeStartRef.current;
    let newW = s.width, newH = s.height, newX = s.posX, newY = s.posY;

    if (isResizing.includes('e')) newW = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, s.width + dx));
    if (isResizing.includes('s')) newH = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, s.height + dy));
    if (isResizing.includes('w')) {
      const dw = Math.min(MAX_WIDTH, Math.max(MIN_WIDTH, s.width - dx));
      newX = s.posX + (s.width - dw);
      newW = dw;
    }
    if (isResizing.includes('n')) {
      const dh = Math.min(MAX_HEIGHT, Math.max(MIN_HEIGHT, s.height - dy));
      newY = s.posY + (s.height - dh);
      newH = dh;
    }

    setSize({ width: newW, height: newH });
    setPosition({ x: newX, y: newY });
  };

  const handleResizePointerUp = (e: React.PointerEvent) => {
    setIsResizing(null);
    const el = e.currentTarget as HTMLElement;
    if (el.hasPointerCapture(e.pointerId)) {
      el.releasePointerCapture(e.pointerId);
    }
  };

  const properties: any[] = Object.values(templateData.properties || {}).map((p: any) => ({
    ...p,
    parentId: p.parentId ?? null,
    label: p.metadata?.label || p.label || p.key,
    x: p.metadata?.uiConfig?.x ?? p.x ?? 10,
    y: p.metadata?.uiConfig?.y ?? p.y ?? 10,
    width: p.metadata?.uiConfig?.width ?? p.width ?? 200,
    height: p.metadata?.uiConfig?.height ?? p.height ?? 40,
    labelFontSize: p.metadata?.uiConfig?.labelFontSize ?? p.labelFontSize ?? 11,
    valueFontSize: p.metadata?.uiConfig?.valueFontSize ?? p.valueFontSize ?? 13,
    labelPosition: p.metadata?.uiConfig?.labelPosition ?? p.labelPosition ?? 'top',
    tooltip: p.metadata?.tooltip ?? p.tooltip,
    style: p.metadata?.style ?? p.style,
    options: p.metadata?.options ?? p.options,
    placeholder: p.metadata?.placeholder,
    min: p.metadata?.min,
    max: p.metadata?.max,
    step: p.metadata?.step,
    showBar: p.metadata?.resourceConfig?.showBar,
    barColor: p.metadata?.resourceConfig?.barColor,
    allowOverMax: p.metadata?.resourceConfig?.allowOverMax,
    colorThresholds: p.metadata?.resourceConfig?.colorThresholds,
    useGradient: p.metadata?.resourceConfig?.useGradient,
    calculationExpression: p.metadata?.calculationExpression,
    visibilityExpression: p.metadata?.visibilityExpression,
    rollFormula: p.metadata?.buttonConfig?.rollFormula,
    buttonLabel: p.metadata?.buttonConfig?.label,
    buttonColor: p.metadata?.buttonConfig?.color,
    successThreshold: p.metadata?.buttonConfig?.successThreshold,
    resourceCost: p.metadata?.buttonConfig?.resourceCost,
    maxUses: p.metadata?.buttonConfig?.maxUses,
    usesPerRest: p.metadata?.buttonConfig?.usesPerRest,
    targetingConfig: p.metadata?.buttonConfig?.targetingConfig,
  }));

  const layoutNodes: Record<string, any> = templateData.layoutNodes || {};
  const layoutNodesList = Object.values(layoutNodes).sort((a: any, b: any) => a.order - b.order);
  const sectionNodes = layoutNodesList.filter((n: any) => n.type === 'section');

  const handleAddProperty = () => {
    if (!newPropKey.trim() || !newPropLabel.trim()) return;
    if (!/^[a-zA-Z0-9]+$/.test(newPropKey)) {
      toast({ title: "Invalid key", description: "Key must be alphanumeric only", variant: "destructive" });
      return;
    }
    if (templateData.properties?.[newPropKey.trim()]) {
      toast({ title: "Duplicate key", description: "A property with this key already exists", variant: "destructive" });
      return;
    }

    const newProp = {
      id: crypto.randomUUID(),
      key: newPropKey.trim(),
      type: newPropType === 'checkbox' ? 'boolean' : newPropType === 'textarea' ? 'text' : newPropType === 'select' ? 'list' : newPropType,
      parentId: containerAddTarget?.parentId || null,
      defaultValue: newPropDefault || undefined,
      metadata: {
        label: newPropLabel.trim(),
        tooltip: newPropTooltip || undefined,
        uiConfig: {
          x: newPropX,
          y: newPropY,
          width: newPropWidth,
          height: newPropHeight,
          labelFontSize: newPropLabelFontSize,
          valueFontSize: newPropValueFontSize,
          labelPosition: newPropLabelPosition,
        },
        style: Object.keys(newPropStyle).length > 0 ? newPropStyle : undefined,
        options: undefined,
      },
    };

    const newData = {
      ...templateData,
      properties: { ...templateData.properties, [newProp.key]: newProp },
    };
    updateTemplateMutationSheet.mutate({ data: JSON.stringify(newData) });
    setAddingProperty(false);
    resetNewPropState();
    toast({ title: "Property added" });
  };

  const resetNewPropState = () => {
    setNewPropKey('');
    setNewPropLabel('');
    setNewPropType('text');
    setNewPropOptions('');
    setNewPropDefault('');
    setNewPropX(10);
    setNewPropY(10);
    setNewPropWidth(200);
    setNewPropHeight(40);
    setNewPropLabelFontSize(11);
    setNewPropValueFontSize(13);
    setNewPropLabelPosition('top');
    setNewPropTooltip('');
    setNewPropStyle({});
    setContainerAddTarget(null);
  };

  const handleButtonRoll = useCallback((prop: any) => {
    if (!prop.rollFormula) {
      toast({ title: 'No roll formula configured', variant: 'destructive' });
      return;
    }

    const targetingConfig = prop.targetingConfig || prop.metadata?.buttonConfig?.targetingConfig;
    if (targetingConfig?.type === 'aoe' && enterAoeMode && tokens) {
      const actorName = actorValues['name'] || actorValues['Name'] || item.name || 'Actor';
      const casterToken = tokens.find((t: any) =>
        t.name === actorName || t.characterId === item.id
      );

      if (!casterToken) {
        toast({ title: 'No token found on map for this actor', variant: 'destructive' });
        return;
      }

      const context: Record<string, any> = {};
      if (templateData) {
        for (const [key, p] of Object.entries(templateData.properties)) {
          let val = actorValues[key];
          if (p.metadata?.calculationExpression) {
            const calcCtx = getExpressionContext();
            const calcResult = evaluateExpression(p.metadata.calculationExpression, calcCtx);
            if (!calcResult.error) {
              val = String(calcResult.value);
            }
          }
          if (p.type === 'resource') {
            try {
              const parsed = JSON.parse(val as string || '{}');
              context[key] = parsed;
            } catch { context[key] = 0; }
          } else if (p.type === 'number') {
            context[key] = Number(val) || 0;
          } else if (p.type === 'boolean') {
            context[key] = val === 'true';
          } else {
            context[key] = val || '';
          }
        }
      }

      const syntheticSpell = {
        name: prop.buttonLabel || prop.label || prop.key,
        aoe: `${targetingConfig.aoeShape || 'circle'}:${targetingConfig.aoeRange || 20}`,
        rangeNum: targetingConfig.spellRange || 60,
      };

      enterAoeMode(syntheticSpell, casterToken.id);

      if (setPendingSandboxAoe) {
        setPendingSandboxAoe({
          rollFormula: prop.rollFormula,
          hitFormula: targetingConfig.hitFormula,
          damageFormula: targetingConfig.damageFormula,
          context,
          actorName: actorName as string,
          buttonLabel: prop.buttonLabel || prop.label || prop.key,
        });
      }
      return;
    }

    if (prop.resourceCost?.propertyKey && prop.resourceCost?.amount > 0) {
      const resKey = prop.resourceCost.propertyKey;
      const resVal = actorValues[resKey];
      try {
        const parsed = JSON.parse(resVal as string || '{"current":0,"max":0}');
        const current = Number(parsed.current) || 0;
        if (current < prop.resourceCost.amount) {
          toast({ title: `Not enough ${resKey}! Need ${prop.resourceCost.amount}, have ${current}`, variant: 'destructive' });
          return;
        }
        const newCurrent = current - prop.resourceCost.amount;
        handleActorValueChange(resKey, JSON.stringify({ current: newCurrent, max: parsed.max }));
      } catch {
        toast({ title: `Invalid resource: ${resKey}`, variant: 'destructive' });
        return;
      }
    }

    if (prop.maxUses && prop.maxUses > 0) {
      const usesKey = `__uses_${prop.key}`;
      const currentUses = Number(actorValues[usesKey] || '0');
      if (currentUses >= prop.maxUses) {
        toast({ title: `No uses remaining for ${prop.buttonLabel || prop.label || prop.key}!`, variant: 'destructive' });
        return;
      }
      handleActorValueChange(usesKey, String(currentUses + 1));
    }

    const context: Record<string, any> = {};
    if (templateData) {
      for (const [key, p] of Object.entries(templateData.properties)) {
        let val = actorValues[key];

        if (p.metadata?.calculationExpression) {
          const calcCtx = getExpressionContext();
          const calcResult = evaluateExpression(p.metadata.calculationExpression, calcCtx);
          if (!calcResult.error) {
            val = String(calcResult.value);
          }
        }

        if (p.type === 'resource') {
          try {
            const parsed = JSON.parse(val as string || '{}');
            context[key] = parsed;
          } catch { context[key] = 0; }
        } else if (p.type === 'number') {
          context[key] = Number(val) || 0;
        } else if (p.type === 'boolean') {
          context[key] = val === 'true';
        } else {
          context[key] = val || '';
        }
      }
    }

    const result = rollDice(prop.rollFormula, context);
    setLastRollResult(result);
    setRollResultVisible(true);

    if (rollResultTimeoutRef.current) clearTimeout(rollResultTimeoutRef.current);
    rollResultTimeoutRef.current = setTimeout(() => setRollResultVisible(false), 8000);

    const rollText = formatRollResult(result);
    const actorName = actorValues['name'] || actorValues['Name'] || item.name || 'Actor';
    const label = prop.buttonLabel || prop.label || prop.key;
    gameWs.sendChatMessage('', actorName as string, `🎲 ${label}: ${rollText}`, 'roll');
  }, [templateData, actorValues, item.name, toast, getExpressionContext, enterAoeMode, tokens, setPendingSandboxAoe]);

  const saveEmbeddedItems = useCallback((items: typeof embeddedItems) => {
    setEmbeddedItems(items);
    if (actorSaveTimeoutRef.current) clearTimeout(actorSaveTimeoutRef.current);
    actorSaveTimeoutRef.current = setTimeout(() => {
      updateActorMutation.mutate({
        data: JSON.stringify({ values: actorValues, embeddedItems: items })
      });
    }, 500);
  }, [actorValues, updateActorMutation]);

  const handleEmbeddedItemButtonRoll = useCallback((embItem: any, prop: any, itemTemplateData: any) => {
    if (!prop.rollFormula) {
      toast({ title: 'No roll formula configured', variant: 'destructive' });
      return;
    }

    if (prop.resourceCost?.propertyKey && prop.resourceCost?.amount > 0) {
      const resKey = prop.resourceCost.propertyKey;
      const resVal = embItem.values[resKey] || actorValues[resKey];
      try {
        const parsed = JSON.parse(resVal as string || '{"current":0,"max":0}');
        const current = Number(parsed.current) || 0;
        if (current < prop.resourceCost.amount) {
          toast({ title: `Not enough ${resKey}!`, variant: 'destructive' });
          return;
        }
        if (embItem.values[resKey]) {
          const newCurrent = current - prop.resourceCost.amount;
          const updatedItems = embeddedItems.map((ei: any) =>
            ei.id === embItem.id
              ? { ...ei, values: { ...ei.values, [resKey]: JSON.stringify({ current: newCurrent, max: parsed.max }) } }
              : ei
          );
          saveEmbeddedItems(updatedItems);
        } else {
          handleActorValueChange(resKey, JSON.stringify({ current: current - prop.resourceCost.amount, max: parsed.max }));
        }
      } catch {
        toast({ title: `Invalid resource: ${resKey}`, variant: 'destructive' });
        return;
      }
    }

    if (prop.maxUses && prop.maxUses > 0) {
      const usesKey = `__uses_${prop.key}`;
      const currentUses = Number(embItem.values[usesKey] || '0');
      if (currentUses >= prop.maxUses) {
        toast({ title: `No uses remaining!`, variant: 'destructive' });
        return;
      }
      const updatedItems = embeddedItems.map((ei: any) =>
        ei.id === embItem.id
          ? { ...ei, values: { ...ei.values, [usesKey]: String(currentUses + 1) } }
          : ei
      );
      saveEmbeddedItems(updatedItems);
    }

    const context: Record<string, any> = {};

    if (templateData) {
      for (const [key, p] of Object.entries(templateData.properties)) {
        let val = actorValues[key];
        if (p.metadata?.calculationExpression) {
          const calcCtx = getExpressionContext();
          const calcResult = evaluateExpression(p.metadata.calculationExpression, calcCtx);
          if (!calcResult.error) val = String(calcResult.value);
        }
        if (p.type === 'resource') {
          try { context[key] = JSON.parse(val as string || '{}'); } catch { context[key] = 0; }
        } else if (p.type === 'number') {
          context[key] = Number(val) || 0;
        } else {
          context[key] = val || '';
        }
      }
    }

    if (itemTemplateData) {
      for (const [key, p] of Object.entries(itemTemplateData.properties as Record<string, any>)) {
        let val = embItem.values[key];
        if (val === undefined) val = p.defaultValue;
        if (val === undefined) continue;
        if (p.type === 'resource') {
          try { context[key] = JSON.parse(val as string || '{}'); } catch { context[key] = 0; }
        } else if (p.type === 'number') {
          context[key] = Number(val) || 0;
        } else {
          context[key] = val || '';
        }
      }
    }

    const result = rollDice(prop.rollFormula, context);
    setLastRollResult(result);
    setRollResultVisible(true);
    if (rollResultTimeoutRef.current) clearTimeout(rollResultTimeoutRef.current);
    rollResultTimeoutRef.current = setTimeout(() => setRollResultVisible(false), 8000);

    const rollText = formatRollResult(result);
    const actorName = actorValues['name'] || item.name || 'Actor';
    const label = `${embItem.name}: ${prop.buttonLabel || prop.label || prop.key}`;
    gameWs.sendChatMessage('', actorName as string, `🎲 ${label}: ${rollText}`, 'roll');
  }, [templateData, actorValues, embeddedItems, item.name, toast, getExpressionContext, saveEmbeddedItems]);

  const handleRest = useCallback((restType: 'short' | 'long') => {
    if (!templateData) return;
    const allProps = Object.values(templateData.properties || {});
    let resetCount = 0;
    for (const p of allProps) {
      const usesPerRest = (p as any).metadata?.buttonConfig?.usesPerRest;
      if (!usesPerRest || usesPerRest === 'none') continue;
      if (restType === 'short' && usesPerRest === 'short') {
        handleActorValueChange(`__uses_${p.key}`, '0');
        resetCount++;
      }
      if (restType === 'long' && (usesPerRest === 'short' || usesPerRest === 'long')) {
        handleActorValueChange(`__uses_${p.key}`, '0');
        resetCount++;
      }
    }
    setShowRestMenu(false);
    toast({ title: `${restType === 'short' ? 'Short' : 'Long'} Rest completed! ${resetCount} ${resetCount === 1 ? 'ability' : 'abilities'} refreshed.` });
  }, [templateData, toast]);

  const handleNewPropTypeChange = (type: string) => {
    setNewPropType(type);
    if (type === 'resource') {
      setNewPropWidth(200);
      setNewPropHeight(50);
    } else if (type === 'textarea') {
      setNewPropWidth(300);
      setNewPropHeight(120);
    } else if (type === 'pfp') {
      setNewPropWidth(100);
      setNewPropHeight(100);
      setNewPropLabelPosition('hidden');
    } else if (type === 'label') {
      setNewPropWidth(200);
      setNewPropHeight(40);
      setNewPropLabelPosition('hidden');
    } else if (type === 'button') {
      setNewPropWidth(120);
      setNewPropHeight(36);
      setNewPropLabelPosition('hidden');
    } else if (type === 'divider') {
      setNewPropWidth(200);
      setNewPropHeight(2);
      setNewPropLabelPosition('hidden');
    } else {
      setNewPropWidth(200);
      setNewPropHeight(40);
    }
  };

  const handleAddPropertyToSection = (sectionId: string) => {
    setContainerAddTarget({ parentId: sectionId });
    resetNewPropState();
    setContainerAddTarget({ parentId: sectionId });
    const sectionProps = properties.filter((p: any) => p.parentId === sectionId);
    if (sectionProps.length > 0) {
      const maxY = Math.max(...sectionProps.map((p: any) => (p.y ?? 0) + (p.height ?? 40)));
      setNewPropX(10);
      setNewPropY(maxY + 10);
    } else {
      setNewPropX(10);
      setNewPropY(10);
    }
    setAddingProperty(true);
  };

  const handleDeleteProperty = (propId: string) => {
    const prop = properties.find((p: any) => p.id === propId);
    if (!prop) return;
    const newProps = { ...templateData.properties };
    delete newProps[prop.key];
    const newData = { ...templateData, properties: newProps };
    updateTemplateMutationSheet.mutate({ data: JSON.stringify(newData) });
    if (selectedPropertyId === propId) {
      setSelectedPropertyId(null);
      setPropSettingsOpen(false);
    }
    toast({ title: "Property deleted" });
  };

  const handleDuplicateProperty = (propId: string) => {
    const prop = properties.find((p: any) => p.id === propId);
    if (!prop) return;
    const originalProp = templateData.properties[prop.key];
    if (!originalProp) return;
    const baseKey = prop.key.replace(/Copy\d*$/, '');
    let copyKey = baseKey + 'Copy';
    let counter = 2;
    while (templateData.properties[copyKey]) {
      copyKey = baseKey + 'Copy' + counter;
      counter++;
    }
    const duplicated = {
      ...originalProp,
      id: crypto.randomUUID(),
      key: copyKey,
      metadata: {
        ...originalProp.metadata,
        label: (originalProp.metadata?.label || prop.key) + ' Copy',
        uiConfig: {
          ...originalProp.metadata?.uiConfig,
          y: (originalProp.metadata?.uiConfig?.y ?? 10) + (originalProp.metadata?.uiConfig?.height ?? 40) + 10,
        },
      },
    };
    const newData = { ...templateData, properties: { ...templateData.properties, [copyKey]: duplicated } };
    updateTemplateMutationSheet.mutate({ data: JSON.stringify(newData) });
    toast({ title: "Property duplicated" });
  };

  const handleActorValueChange = (key: string, value: string) => {
    const newValues = { ...actorValues, [key]: value };
    setActorValues(newValues);
    if (actorSaveTimeoutRef.current) clearTimeout(actorSaveTimeoutRef.current);
    actorSaveTimeoutRef.current = setTimeout(() => {
      const payload: any = { data: JSON.stringify({ values: newValues, embeddedItems }) };
      if (key === 'name') {
        payload.name = value;
      }
      updateActorMutation.mutate(payload);
    }, 500);
  };

  const toggleEmbeddedItem = (id: string) => {
    setExpandedEmbeddedItems(prev => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  };

  const addEmbeddedItem = (template: any) => {
    const newItem = {
      id: crypto.randomUUID(),
      templateId: template.id,
      name: template.name,
      values: {} as Record<string, string>,
      quantity: 1,
    };
    const updated = [...embeddedItems, newItem];
    saveEmbeddedItems(updated);
    setAddEmbeddedItemOpen(false);
    toast({ title: `Added ${template.name}` });
  };

  const removeEmbeddedItem = (id: string) => {
    saveEmbeddedItems(embeddedItems.filter(ei => ei.id !== id));
    toast({ title: 'Item removed' });
  };

  const saveLayoutDebounced = (updatedProps: Record<string, any>) => {
    if (layoutSaveTimeoutRef.current) clearTimeout(layoutSaveTimeoutRef.current);
    layoutSaveTimeoutRef.current = setTimeout(() => {
      const newData = { ...templateData, properties: updatedProps };
      updateTemplateMutationSheet.mutate({ data: JSON.stringify(newData) });
    }, 300);
  };

  const updatePropertyLayout = (propId: string, updates: Record<string, any>) => {
    const prop = properties.find((p: any) => p.id === propId);
    if (!prop) return;
    const original = templateData.properties[prop.key];
    if (!original) return;
    const updatedProp = {
      ...original,
      metadata: {
        ...original.metadata,
        label: updates.label !== undefined ? updates.label : original.metadata?.label,
        tooltip: updates.tooltip !== undefined ? updates.tooltip : original.metadata?.tooltip,
        uiConfig: {
          ...original.metadata?.uiConfig,
          ...(updates.x !== undefined ? { x: updates.x } : {}),
          ...(updates.y !== undefined ? { y: updates.y } : {}),
          ...(updates.width !== undefined ? { width: updates.width } : {}),
          ...(updates.height !== undefined ? { height: updates.height } : {}),
          ...(updates.labelFontSize !== undefined ? { labelFontSize: updates.labelFontSize } : {}),
          ...(updates.valueFontSize !== undefined ? { valueFontSize: updates.valueFontSize } : {}),
          ...(updates.labelPosition !== undefined ? { labelPosition: updates.labelPosition } : {}),
        },
        ...(updates.style !== undefined ? { style: updates.style } : {}),
        ...(updates.placeholder !== undefined ? { placeholder: updates.placeholder } : {}),
        ...(updates.min !== undefined ? { min: updates.min } : {}),
        ...(updates.max !== undefined ? { max: updates.max } : {}),
        ...(updates.step !== undefined ? { step: updates.step } : {}),
        ...(updates.options !== undefined ? { options: updates.options } : {}),
        ...(updates.showBar !== undefined || updates.barColor !== undefined || updates.allowOverMax !== undefined || updates.colorThresholds !== undefined || updates.useGradient !== undefined ? {
          resourceConfig: {
            ...original.metadata?.resourceConfig,
            ...(updates.showBar !== undefined ? { showBar: updates.showBar } : {}),
            ...(updates.barColor !== undefined ? { barColor: updates.barColor } : {}),
            ...(updates.allowOverMax !== undefined ? { allowOverMax: updates.allowOverMax } : {}),
            ...(updates.colorThresholds !== undefined ? { colorThresholds: updates.colorThresholds } : {}),
            ...(updates.useGradient !== undefined ? { useGradient: updates.useGradient } : {}),
          },
        } : {}),
        ...(updates.calculationExpression !== undefined ? { calculationExpression: updates.calculationExpression } : {}),
        ...(updates.visibilityExpression !== undefined ? { visibilityExpression: updates.visibilityExpression } : {}),
        ...(() => {
          const buttonUpdates: any = {};
          if (updates.rollFormula !== undefined) buttonUpdates.rollFormula = updates.rollFormula;
          if (updates.buttonLabel !== undefined) buttonUpdates.label = updates.buttonLabel;
          if (updates.buttonColor !== undefined) buttonUpdates.color = updates.buttonColor;
          if (updates.successThreshold !== undefined) buttonUpdates.successThreshold = updates.successThreshold;
          if (updates.resourceCost !== undefined) buttonUpdates.resourceCost = updates.resourceCost;
          if (updates.maxUses !== undefined) buttonUpdates.maxUses = updates.maxUses;
          if (updates.usesPerRest !== undefined) buttonUpdates.usesPerRest = updates.usesPerRest;
          if (updates.buttonConfig !== undefined) {
            return { buttonConfig: updates.buttonConfig };
          }
          if (Object.keys(buttonUpdates).length > 0) {
            return { buttonConfig: { ...(original.metadata?.buttonConfig || {}), ...buttonUpdates } };
          }
          return {};
        })(),
      },
      ...(updates.parentId !== undefined ? { parentId: updates.parentId } : {}),
      ...(updates.key !== undefined ? { key: updates.key } : {}),
      ...(updates.type !== undefined ? { type: updates.type } : {}),
      ...(updates.defaultValue !== undefined ? { defaultValue: updates.defaultValue } : {}),
    };
    const newKey = updates.key !== undefined ? updates.key : prop.key;
    const newProps = { ...templateData.properties };
    if (updates.key !== undefined && updates.key !== prop.key) {
      delete newProps[prop.key];
    }
    newProps[newKey] = updatedProp;
    saveLayoutDebounced(newProps);
  };

  const handlePropPointerDown = (e: React.PointerEvent, prop: any) => {
    if (e.button === 2) return;
    e.stopPropagation();
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    setDraggingPropertyId(prop.id);
    setSelectedPropertyId(prop.id);
    setPropSettingsOpen(false);
    propDragStartRef.current = { x: e.clientX, y: e.clientY, propX: prop.x ?? 10, propY: prop.y ?? 10 };
  };

  const handlePropPointerMove = (e: React.PointerEvent, prop: any) => {
    if (draggingPropertyId === prop.id) {
      e.stopPropagation();
      const dx = e.clientX - propDragStartRef.current.x;
      const dy = e.clientY - propDragStartRef.current.y;
      const newX = Math.max(0, Math.round((propDragStartRef.current.propX + dx) / 10) * 10);
      const newY = Math.max(0, Math.round((propDragStartRef.current.propY + dy) / 10) * 10);
      setDragOverrides(prev => ({ ...prev, [prop.id]: { ...prev[prop.id], x: newX, y: newY } }));
    }
    if (resizingPropertyId === prop.id) {
      e.stopPropagation();
      const dx = e.clientX - propResizeStartRef.current.x;
      const dy = e.clientY - propResizeStartRef.current.y;
      const newW = Math.max(60, propResizeStartRef.current.w + dx);
      const newH = Math.max(20, propResizeStartRef.current.h + dy);
      setDragOverrides(prev => ({ ...prev, [prop.id]: { ...prev[prop.id], width: newW, height: newH } }));
    }
  };

  const handlePropPointerUp = (e: React.PointerEvent, prop: any) => {
    const el = e.currentTarget as HTMLElement;
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
    if (draggingPropertyId === prop.id) {
      const overrides = dragOverrides[prop.id];
      setDraggingPropertyId(null);
      setDragOverrides(prev => { const n = { ...prev }; delete n[prop.id]; return n; });
      if (overrides) updatePropertyLayout(prop.id, { x: overrides.x, y: overrides.y });
    }
    if (resizingPropertyId === prop.id) {
      const overrides = dragOverrides[prop.id];
      setResizingPropertyId(null);
      setDragOverrides(prev => { const n = { ...prev }; delete n[prop.id]; return n; });
      if (overrides) updatePropertyLayout(prop.id, { width: overrides.width, height: overrides.height });
    }
  };

  const handlePropResizeDown = (e: React.PointerEvent, prop: any) => {
    e.stopPropagation();
    e.preventDefault();
    const el = e.currentTarget.parentElement as HTMLElement;
    el.setPointerCapture(e.pointerId);
    setResizingPropertyId(prop.id);
    setSelectedPropertyId(prop.id);
    propResizeStartRef.current = { x: e.clientX, y: e.clientY, w: prop.width ?? 200, h: prop.height ?? 40 };
  };

  const selectedProperty = properties.find((p: any) => p.id === selectedPropertyId);

  const handleSettingsDragDown = (e: React.PointerEvent) => {
    const target = e.target as HTMLElement;
    if (target.closest('button')) return;
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    setIsPropSettingsDragging(true);
    propSettingsDragRef.current = { x: e.clientX, y: e.clientY, startX: propSettingsPanelPos.x, startY: propSettingsPanelPos.y };
  };

  const handleSettingsDragMove = (e: React.PointerEvent) => {
    if (!isPropSettingsDragging) return;
    const dx = e.clientX - propSettingsDragRef.current.x;
    const dy = e.clientY - propSettingsDragRef.current.y;
    setPropSettingsPanelPos({ x: propSettingsDragRef.current.startX + dx, y: propSettingsDragRef.current.startY + dy });
  };

  const handleSettingsDragUp = (e: React.PointerEvent) => {
    setIsPropSettingsDragging(false);
    const el = e.currentTarget as HTMLElement;
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
  };

  const handleSettingsResizeDown = (e: React.PointerEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    setIsPropSettingsResizing(true);
    propSettingsResizeRef.current = { x: e.clientX, y: e.clientY, w: propSettingsPanelSize.width, h: propSettingsPanelSize.height };
  };

  const handleSettingsResizeMove = (e: React.PointerEvent) => {
    if (!isPropSettingsResizing) return;
    const dx = e.clientX - propSettingsResizeRef.current.x;
    const dy = e.clientY - propSettingsResizeRef.current.y;
    setPropSettingsPanelSize({
      width: Math.max(240, Math.min(500, propSettingsResizeRef.current.w + dx)),
      height: Math.max(300, Math.min(600, propSettingsResizeRef.current.h + dy)),
    });
  };

  const handleSettingsResizeUp = (e: React.PointerEvent) => {
    setIsPropSettingsResizing(false);
    const el = e.currentTarget as HTMLElement;
    if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
  };

  const renderFieldPreview = (prop: any) => {
    const labelPos = prop.labelPosition || 'top';
    const lfs = prop.labelFontSize || 11;
    const vfs = prop.valueFontSize || 13;
    const isLeft = labelPos === 'left';
    const isHidden = labelPos === 'hidden';
    const propStyle = getPropertyCssStyle(prop.style);
    const labelColor = prop.style?.labelColor || prop.style?.textColor || undefined;
    const valueColor = prop.style?.valueColor || prop.style?.textColor || undefined;

    return (
      <div className={`flex ${isLeft ? 'flex-row items-center gap-2' : 'flex-col'} w-full h-full overflow-hidden p-1`} style={propStyle}>
        {!isHidden && (
          <span className="text-amber-300 truncate shrink-0" style={{ fontSize: `${lfs}px`, ...(labelColor ? { color: labelColor } : {}) }}>
            {prop.label}
            {prop.calculationExpression && <span className="ml-1 text-amber-500 text-[8px] font-mono bg-amber-900/30 px-0.5 rounded">fx</span>}
          </span>
        )}
        <div className="flex-1 min-w-0">
          {prop.type === 'boolean' ? (
            <div className="flex items-center"><input type="checkbox" disabled className="h-4 w-4 accent-amber-600" /></div>
          ) : prop.type === 'list' ? (
            <div className="bg-stone-700/50 border border-stone-600/50 rounded px-1.5 truncate" style={{ fontSize: `${vfs}px`, color: valueColor || '#a8a29e' }}>Select ▾</div>
          ) : prop.type === 'resource' ? (
            <div className="bg-stone-700/50 border border-stone-600/50 rounded px-1.5 truncate flex items-center gap-1" style={{ fontSize: `${vfs}px`, color: valueColor || '#a8a29e' }}>
              <span>0</span><span className="text-stone-500">/</span><span>0</span>
            </div>
          ) : prop.type === 'pfp' ? (
            <div className="bg-stone-700/50 border border-stone-600/50 rounded flex items-center justify-center" style={{ fontSize: `${vfs}px` }}>
              <svg xmlns="http://www.w3.org/2000/svg" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="#a8a29e" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
            </div>
          ) : prop.type === 'textarea' ? (
            <div className="bg-stone-700/50 border border-stone-600/50 rounded px-1.5 h-full" style={{ fontSize: `${vfs}px`, color: valueColor || '#a8a29e' }}>
              <span className="text-stone-500 text-[9px]">Multi-line text...</span>
            </div>
          ) : prop.type === 'button' ? (
            <div className="flex items-center justify-center h-full">
              <div 
                className="px-3 py-1 rounded text-xs font-medium text-white cursor-pointer"
                style={{ backgroundColor: prop.buttonColor || '#d97706', fontSize: `${vfs}px` }}
              >
                {prop.buttonLabel || prop.label || 'Roll'}
              </div>
            </div>
          ) : prop.type === 'divider' ? (
            <div className="flex items-center justify-center h-full w-full">
              <div className="w-full border-t border-stone-600" style={{ borderColor: prop.style?.textColor || '#57534e' }} />
            </div>
          ) : prop.type === 'label' ? (
            <div className="text-stone-400 italic truncate" style={{ fontSize: `${vfs}px` }}>
              {prop.defaultValue || 'Label text...'}
            </div>
          ) : (
            <div className="bg-stone-700/50 border border-stone-600/50 rounded px-1.5 truncate" style={{ fontSize: `${vfs}px`, color: valueColor || '#a8a29e' }}>
              {prop.type === 'number' ? '0' : 'abc'}
            </div>
          )}
        </div>
      </div>
    );
  };

  const renderSheetBody = () => {
    if (item.type === 'template') {
      const renderCanvasProperty = (prop: any): React.ReactNode => {
        const overrides = dragOverrides[prop.id] || {};
        const px = overrides.x ?? prop.x ?? 10;
        const py = overrides.y ?? prop.y ?? 10;
        const pw = overrides.width ?? prop.width ?? 200;
        const ph = overrides.height ?? prop.height ?? 40;
        const isSelected = selectedPropertyId === prop.id;
        const isDraggingThis = draggingPropertyId === prop.id;
        const isResizingThis = resizingPropertyId === prop.id;

        return (
          <div
            key={prop.id}
            className={`absolute select-none ${isDraggingThis || isResizingThis ? 'z-20' : 'z-10'}`}
            style={{ left: `${px}px`, top: `${py}px`, width: `${pw}px`, height: `${ph}px` }}
            data-testid={`canvas-property-${prop.key}`}
            title={prop.tooltip || prop.label}
            onDoubleClick={(e) => {
              e.preventDefault(); e.stopPropagation();
              setSelectedPropertyId(prop.id);
              setPropSettingsOpen(true);
              setPropContextMenu(null);
              setPropSettingsPanelPos({ x: e.clientX, y: e.clientY });
            }}
            onContextMenu={(e) => {
              e.preventDefault(); e.stopPropagation();
              setPropContextMenu({ x: e.clientX, y: e.clientY, propId: prop.id });
            }}
            onPointerDown={(e) => handlePropPointerDown(e, prop)}
            onPointerMove={(e) => handlePropPointerMove(e, prop)}
            onPointerUp={(e) => handlePropPointerUp(e, prop)}
          >
            <div
              className={`w-full h-full rounded cursor-grab active:cursor-grabbing transition-colors ${
                isSelected ? 'ring-2 ring-amber-400 shadow-lg shadow-amber-900/20' : ''
              } ${!prop.style?.backgroundColor && !prop.style?.backgroundGradient?.enabled ? (isSelected ? 'bg-amber-900/20 border border-amber-400' : 'border border-stone-600/50 bg-stone-800/60 hover:border-stone-500/70') : (isSelected ? 'border border-amber-400' : '')}`}
              style={getPropertyCssStyle(prop.style)}
              data-testid={`button-select-property-${prop.key}`}
            >
              {renderFieldPreview(prop)}
            </div>
            <div
              className="absolute bottom-0 right-0 w-3 h-3 cursor-se-resize bg-amber-500/40 hover:bg-amber-400/60 rounded-tl-sm"
              onPointerDown={(e) => handlePropResizeDown(e, prop)}
              data-testid={`resize-property-${prop.key}`}
            />
          </div>
        );
      };

      const renderLayoutNode = (node: any): React.ReactNode => {
        const nodeStyle = node.styleConfig ? getPropertyCssStyle(node.styleConfig) : {};
        const childNodes = layoutNodesList.filter((n: any) => n.parentId === node.id).sort((a: any, b: any) => a.order - b.order);

        if (node.type === 'section') {
          const sectionProps = properties.filter((p: any) => p.parentId === node.id);
          const sectionHeight = sectionProps.length > 0
            ? Math.max(120, Math.max(...sectionProps.map((p: any) => (p.y ?? 0) + (p.height ?? 40))) + 20)
            : 120;
          
          return (
            <div
              key={node.id}
              className="relative rounded overflow-visible mb-1"
              style={{ minHeight: `${sectionHeight}px`, ...nodeStyle }}
              data-testid={`template-section-${node.name.toLowerCase()}`}
              onClick={(e) => {
                if (e.target === e.currentTarget) { setSelectedPropertyId(null); setPropSettingsOpen(false); }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setSectionContextMenu({ x: e.clientX, y: e.clientY, sectionId: node.id });
              }}
            >
              <div className="absolute top-0 left-0 z-20 px-2 py-0.5">
                {editingSectionName === node.id ? (
                  <input
                    autoFocus
                    defaultValue={node.name}
                    className="bg-stone-700 border border-stone-500 text-stone-200 text-[10px] px-1 rounded w-20"
                    onBlur={(e) => {
                      const newName = e.target.value.trim() || node.name;
                      const updatedNodes = { ...layoutNodes, [node.id]: { ...node, name: newName } };
                      updateTemplateMutationSheet.mutate({ data: JSON.stringify({ ...templateData, layoutNodes: updatedNodes }) });
                      setEditingSectionName(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') setEditingSectionName(null);
                    }}
                    data-testid={`input-section-name-${node.name.toLowerCase()}`}
                  />
                ) : (
                  <span className="text-[10px] text-stone-500 uppercase tracking-wider">{node.name}</span>
                )}
              </div>
              {sectionProps.map((prop: any) => renderCanvasProperty(prop))}
              {childNodes.map((child: any) => renderLayoutNode(child))}
              <button
                className="absolute w-5 h-5 rounded bg-amber-700/60 hover:bg-amber-600 text-white flex items-center justify-center transition-all opacity-60 hover:opacity-100 z-30 top-1 right-1"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  handleAddPropertyToSection(node.id);
                }}
                title={`Add property to ${node.name}`}
                data-testid={`button-add-to-section-${node.name.toLowerCase()}`}
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>
          );
        }

        if (node.type === 'tab') {
          const activeChildId = activeTabState[node.id] || node.behaviorConfig?.tabConfig?.activeTabId || childNodes[0]?.id;
          const activeChild = childNodes.find((c: any) => c.id === activeChildId);
          const activeChildProps = activeChild ? properties.filter((p: any) => p.parentId === activeChild.id) : [];
          const activeChildChildren = activeChild ? layoutNodesList.filter((n: any) => n.parentId === activeChild.id).sort((a: any, b: any) => a.order - b.order) : [];
          const tabContentHeight = activeChildProps.length > 0
            ? Math.max(80, Math.max(...activeChildProps.map((p: any) => (p.y ?? 0) + (p.height ?? 40))) + 20)
            : 80;
          const tabLayout = node.behaviorConfig?.tabConfig?.tabLayout || 'top';
          const tabIcons = node.behaviorConfig?.tabConfig?.tabIcons || {};
          const isVerticalTabs = tabLayout === 'left' || tabLayout === 'right';
          const tabButtonSize = node.behaviorConfig?.tabConfig?.tabButtonSize || 'medium';
          const tabSizeClass = tabButtonSize === 'small' ? 'px-2 py-0.5 text-[9px]' : tabButtonSize === 'large' ? 'px-4 py-2 text-xs' : 'px-3 py-1.5 text-[10px]';

          const handleAddTabPage = () => {
            const newChildId = crypto.randomUUID();
            const newChild: any = {
              id: newChildId,
              type: 'panel',
              name: `Tab ${childNodes.length + 1}`,
              parentId: node.id,
              childrenIds: [],
              positionConfig: { x: 0, y: 0 },
              sizeConfig: { width: canvas?.width || 450, height: 180 },
              layoutMode: 'freeform',
              styleConfig: { backgroundColor: '#1c1917' },
              order: childNodes.length,
            };
            const updatedNodes = {
              ...layoutNodes,
              [newChildId]: newChild,
              [node.id]: { ...node, childrenIds: [...(node.childrenIds || []), newChildId] },
            };
            updateTemplateMutationSheet.mutate({ data: JSON.stringify({ ...templateData, layoutNodes: updatedNodes }) });
            setActiveTabState(prev => ({ ...prev, [node.id]: newChildId }));
            toast({ title: 'Tab page added' });
          };

          const tabButtonsContent = (
            <div className={`flex ${isVerticalTabs ? 'flex-col min-w-[80px]' : 'items-center'} gap-0.5 px-1 ${!isVerticalTabs ? 'border-b border-stone-700' : 'border-r border-stone-700'}`} data-testid={`tab-buttons-${node.id}`}>
              {childNodes.map((child: any) => (
                <div key={child.id} className="relative group">
                  {editingSectionName === child.id ? (
                    <input
                      autoFocus
                      defaultValue={child.name}
                      className="bg-stone-700 border border-stone-500 text-stone-200 text-[10px] px-2 py-1 rounded w-20"
                      onBlur={(e) => {
                        const newName = e.target.value.trim() || child.name;
                        const updatedNodes = { ...layoutNodes, [child.id]: { ...child, name: newName } };
                        updateTemplateMutationSheet.mutate({ data: JSON.stringify({ ...templateData, layoutNodes: updatedNodes }) });
                        setEditingSectionName(null);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                        if (e.key === 'Escape') setEditingSectionName(null);
                      }}
                      data-testid={`input-tab-name-${child.id}`}
                    />
                  ) : (
                    <button
                      className={`${tabSizeClass} ${isVerticalTabs ? 'rounded-l w-full text-left' : 'rounded-t'} transition-colors ${isVerticalTabs ? 'border-r-2' : 'border-b-2'} ${activeChildId === child.id ? 'bg-amber-700/30 text-amber-300 border-amber-500' : 'bg-transparent text-stone-400 hover:bg-stone-700 hover:text-stone-300 border-transparent'}`}
                      onClick={() => setActiveTabState(prev => ({ ...prev, [node.id]: child.id }))}
                      onDoubleClick={() => setEditingSectionName(child.id)}
                      onContextMenu={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        setSectionContextMenu({ x: e.clientX, y: e.clientY, sectionId: child.id });
                      }}
                      data-testid={`tab-button-${child.id}`}
                    >
                      {tabIcons[child.id] ? (
                        <>
                          {tabIcons[child.id].type === 'image' ? (
                            <img src={tabIcons[child.id].value} alt={child.name} className="w-4 h-4 object-cover rounded" />
                          ) : (
                            <span>{tabIcons[child.id].value}</span>
                          )}
                          {tabIcons[child.id].showName && <span>{child.name}</span>}
                        </>
                      ) : (
                        child.name
                      )}
                    </button>
                  )}
                </div>
              ))}
              <button
                className={`px-1.5 py-1 text-[10px] text-stone-500 hover:text-stone-300 hover:bg-stone-700 rounded transition-colors ${isVerticalTabs ? '' : 'ml-0.5'}`}
                onClick={handleAddTabPage}
                title="Add tab page"
                data-testid={`button-add-tab-page-${node.id}`}
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>
          );

          return (
            <div key={node.id} className="relative rounded overflow-visible mb-1" style={nodeStyle}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setSectionContextMenu({ x: e.clientX, y: e.clientY, sectionId: node.id });
              }}
            >
              <div className="px-2 py-0.5">
                <span className="text-[10px] text-stone-500 uppercase tracking-wider">{node.name} <span className="text-stone-600">(tab)</span></span>
              </div>
              <div className={`flex ${tabLayout === 'right' ? 'flex-row-reverse' : tabLayout === 'left' ? 'flex-row' : 'flex-col'}`}>
                {tabButtonsContent}
                {activeChild && (
                  <div
                    className="relative flex-1 rounded-b overflow-visible"
                    style={{ minHeight: `${tabContentHeight}px`, ...(activeChild.styleConfig ? getPropertyCssStyle(activeChild.styleConfig) : {}) }}
                    onClick={(e) => {
                      if (e.target === e.currentTarget) { setSelectedPropertyId(null); setPropSettingsOpen(false); }
                    }}
                  >
                    {activeChildProps.map((prop: any) => renderCanvasProperty(prop))}
                    {activeChildChildren.map((child: any) => renderLayoutNode(child))}
                  <div className="absolute top-1 right-1 flex items-center gap-1 z-30">
                    <button
                      className="w-5 h-5 rounded bg-amber-700/60 hover:bg-amber-600 text-white flex items-center justify-center transition-all opacity-60 hover:opacity-100"
                      onPointerDown={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        handleAddPropertyToSection(activeChild.id);
                      }}
                      title={`Add property to ${activeChild.name}`}
                      data-testid={`button-add-to-tab-${activeChild.id}`}
                    >
                      <Plus className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              )}
            </div>
            </div>
          );
        }

        if (node.type === 'stat_block') {
          const statProps = properties.filter((p: any) => p.parentId === node.id);
          return (
            <div
              key={node.id}
              className="relative rounded overflow-visible mb-1 border border-amber-900/50"
              style={{ minHeight: '80px', background: '#1a1412', ...nodeStyle }}
              data-testid={`template-stat-block-${node.name.toLowerCase()}`}
              onClick={(e) => {
                if (e.target === e.currentTarget) { setSelectedPropertyId(null); setPropSettingsOpen(false); }
              }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setSectionContextMenu({ x: e.clientX, y: e.clientY, sectionId: node.id });
              }}
            >
              <div className="absolute top-0 left-0 z-20 px-2 py-0.5 flex items-center gap-1">
                {editingSectionName === node.id ? (
                  <input
                    autoFocus
                    defaultValue={node.name}
                    className="bg-stone-700 border border-stone-500 text-stone-200 text-[10px] px-1 rounded w-20"
                    onBlur={(e) => {
                      const newName = e.target.value.trim() || node.name;
                      const updatedNodes = { ...layoutNodes, [node.id]: { ...node, name: newName } };
                      updateTemplateMutationSheet.mutate({ data: JSON.stringify({ ...templateData, layoutNodes: updatedNodes }) });
                      setEditingSectionName(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') setEditingSectionName(null);
                    }}
                    data-testid={`input-section-name-${node.name.toLowerCase()}`}
                  />
                ) : (
                  <span className="text-[10px] text-amber-600 uppercase tracking-wider font-semibold">{node.name} <span className="text-stone-600">(stat block)</span></span>
                )}
              </div>
              <div className="grid grid-cols-2 gap-1 p-2 pt-5">
                {statProps.map((prop: any) => (
                  <div
                    key={prop.id}
                    className={`flex items-center justify-between px-2 py-1 bg-stone-800/50 rounded cursor-pointer border ${selectedPropertyId === prop.id ? 'border-amber-400 ring-1 ring-amber-400' : 'border-transparent hover:border-stone-600'}`}
                    onClick={(e) => { e.stopPropagation(); setSelectedPropertyId(prop.id); }}
                    onDoubleClick={(e) => {
                      e.preventDefault(); e.stopPropagation();
                      setSelectedPropertyId(prop.id);
                      setPropSettingsOpen(true);
                      setPropContextMenu(null);
                      setPropSettingsPanelPos({ x: e.clientX, y: e.clientY });
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault(); e.stopPropagation();
                      setPropContextMenu({ x: e.clientX, y: e.clientY, propId: prop.id });
                    }}
                    data-testid={`canvas-property-${prop.key}`}
                  >
                    <span className="text-stone-400 text-xs truncate">{prop.label || prop.key}</span>
                    <span className="text-stone-200 text-sm font-medium">{prop.type === 'number' ? '0' : prop.type === 'boolean' ? '☐' : 'abc'}</span>
                  </div>
                ))}
              </div>
              {childNodes.map((child: any) => renderLayoutNode(child))}
              <button
                className="absolute w-5 h-5 rounded bg-amber-700/60 hover:bg-amber-600 text-white flex items-center justify-center transition-all opacity-60 hover:opacity-100 z-30 top-1 right-1"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  handleAddPropertyToSection(node.id);
                }}
                title={`Add property to ${node.name}`}
                data-testid={`button-add-to-section-${node.name.toLowerCase()}`}
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>
          );
        }

        if (node.type === 'panel') {
          const isCollapsible = node.behaviorConfig?.panelConfig?.collapsible;
          const isPanelCollapsed = collapsedPanels[node.id] ?? node.behaviorConfig?.panelConfig?.defaultCollapsed ?? false;
          const panelProps = properties.filter((p: any) => p.parentId === node.id);
          const panelHeight = panelProps.length > 0
            ? Math.max(60, Math.max(...panelProps.map((p: any) => (p.y ?? 0) + (p.height ?? 40))) + 20)
            : 60;
          return (
            <div key={node.id} className="relative rounded overflow-visible mb-1" style={{ minHeight: isPanelCollapsed ? '24px' : `${panelHeight}px`, ...nodeStyle }}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setSectionContextMenu({ x: e.clientX, y: e.clientY, sectionId: node.id });
              }}
            >
              <div className="absolute top-0 left-0 z-20 px-2 py-0.5 flex items-center gap-1">
                {isCollapsible && (
                  <button
                    className="text-stone-500 hover:text-stone-300 transition-colors"
                    onClick={() => setCollapsedPanels(prev => ({ ...prev, [node.id]: !isPanelCollapsed }))}
                    data-testid={`button-toggle-panel-${node.id}`}
                  >
                    {isPanelCollapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                  </button>
                )}
                {editingSectionName === node.id ? (
                  <input
                    autoFocus
                    defaultValue={node.name}
                    className="bg-stone-700 border border-stone-500 text-stone-200 text-[10px] px-1 rounded w-20"
                    onBlur={(e) => {
                      const newName = e.target.value.trim() || node.name;
                      const updatedNodes = { ...layoutNodes, [node.id]: { ...node, name: newName } };
                      updateTemplateMutationSheet.mutate({ data: JSON.stringify({ ...templateData, layoutNodes: updatedNodes }) });
                      setEditingSectionName(null);
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') (e.target as HTMLInputElement).blur();
                      if (e.key === 'Escape') setEditingSectionName(null);
                    }}
                    data-testid={`input-section-name-${node.name.toLowerCase()}`}
                  />
                ) : (
                  <span className="text-[10px] text-stone-500 uppercase tracking-wider">{node.name} <span className="text-stone-600">(panel)</span></span>
                )}
              </div>
              {!isPanelCollapsed && (
                <div className="mt-4">
                  {panelProps.map((prop: any) => renderCanvasProperty(prop))}
                  {childNodes.map((child: any) => renderLayoutNode(child))}
                </div>
              )}
              <button
                className="absolute w-5 h-5 rounded bg-amber-700/60 hover:bg-amber-600 text-white flex items-center justify-center transition-all opacity-60 hover:opacity-100 z-30 top-1 right-1"
                onPointerDown={(e) => e.stopPropagation()}
                onClick={(e) => {
                  e.stopPropagation();
                  handleAddPropertyToSection(node.id);
                }}
                title={`Add property to ${node.name}`}
                data-testid={`button-add-to-panel-${node.name.toLowerCase()}`}
              >
                <Plus className="h-3 w-3" />
              </button>
            </div>
          );
        }

        return (
          <div key={node.id} className="relative overflow-visible mb-1"
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setSectionContextMenu({ x: e.clientX, y: e.clientY, sectionId: node.id });
            }}
          >
            {childNodes.map((child: any) => renderLayoutNode(child))}
          </div>
        );
      };

      const canvas = templateData.canvas;
      const canvasBgStyle = canvas?.backgroundConfig ? getPropertyCssStyle(canvas.backgroundConfig as any) : {};
      const rootNodes = layoutNodesList.filter((n: any) => n.parentId === null);
      const canvasRootProps = properties.filter((p: any) => p.parentId === null);
      const canvasRootHeight = canvasRootProps.length > 0
        ? Math.max(60, Math.max(...canvasRootProps.map((p: any) => (p.y ?? 0) + (p.height ?? 40))) + 20)
        : 0;

      return (
        <div className="space-y-0" data-testid="template-properties-editor" style={canvasBgStyle}>
          {canvasRootProps.length > 0 && (
            <div
              className="relative rounded overflow-visible mb-1"
              style={{ minHeight: `${canvasRootHeight}px` }}
              onClick={(e) => {
                if (e.target === e.currentTarget) { setSelectedPropertyId(null); setPropSettingsOpen(false); }
              }}
              data-testid="canvas-root-area"
            >
              {canvasRootProps.map((prop: any) => renderCanvasProperty(prop))}
            </div>
          )}
          {rootNodes.map((node: any) => renderLayoutNode(node))}
          {rootNodes.length === 0 && canvasRootProps.length === 0 && (
            <div className="text-stone-500 text-center italic border border-dashed border-stone-700 rounded-lg p-6 text-sm">
              No layout nodes or properties defined. Add nodes or properties to build your template.
            </div>
          )}
          <div className="flex items-center gap-2 mt-2 relative">
            <button
              className="text-xs bg-stone-700 hover:bg-stone-600 text-stone-300 px-2 py-1 rounded flex items-center gap-1"
              onClick={() => setAddNodeDialogOpen(!addNodeDialogOpen)}
              data-testid="button-add-section"
            >
              <Plus className="h-3 w-3" /> Add Layout Node
            </button>
            <button
              className="text-xs bg-amber-700/60 hover:bg-amber-600 text-stone-300 px-2 py-1 rounded flex items-center gap-1"
              onClick={() => {
                setContainerAddTarget(null);
                resetNewPropState();
                const rootProps = properties.filter((p: any) => p.parentId === null);
                if (rootProps.length > 0) {
                  const maxY = Math.max(...rootProps.map((p: any) => (p.y ?? 0) + (p.height ?? 40)));
                  setNewPropX(10);
                  setNewPropY(maxY + 10);
                } else {
                  setNewPropX(10);
                  setNewPropY(10);
                }
                setAddingProperty(true);
              }}
              data-testid="button-add-canvas-root-property"
            >
              <Plus className="h-3 w-3" /> Add Property
            </button>
            {addNodeDialogOpen && (
              <div className="absolute bottom-full left-0 mb-1 bg-stone-800 border border-stone-600 rounded-lg shadow-xl py-1 min-w-[160px] z-30" data-testid="add-node-dialog">
                {(['section', 'panel', 'tab', 'group', 'stat_block'] as const).map((nodeType) => (
                  <button
                    key={nodeType}
                    className="w-full text-left px-3 py-1.5 text-xs text-stone-200 hover:bg-stone-700 capitalize"
                    onClick={() => {
                      const newNodeId = crypto.randomUUID();
                      const newNode: any = {
                        id: newNodeId,
                        type: nodeType,
                        name: `${nodeType} ${Object.keys(layoutNodes).length + 1}`,
                        parentId: null,
                        childrenIds: [],
                        positionConfig: { x: 0, y: 0 },
                        sizeConfig: { width: canvas?.width || 450, height: 200 },
                        layoutMode: 'freeform',
                        styleConfig: { backgroundColor: '#1c1917', border: { enabled: true, color: '#44403c', width: 1, radius: 4, style: 'solid' } },
                        order: Object.keys(layoutNodes).length,
                      };
                      const updatedNodes = { ...layoutNodes, [newNodeId]: newNode };
                      if (nodeType === 'tab') {
                        const childId1 = crypto.randomUUID();
                        const childId2 = crypto.randomUUID();
                        const childNode1: any = {
                          id: childId1,
                          type: 'panel',
                          name: 'Tab 1',
                          parentId: newNodeId,
                          childrenIds: [],
                          positionConfig: { x: 0, y: 0 },
                          sizeConfig: { width: canvas?.width || 450, height: 180 },
                          layoutMode: 'freeform',
                          styleConfig: { backgroundColor: '#1c1917' },
                          order: 0,
                        };
                        const childNode2: any = {
                          id: childId2,
                          type: 'panel',
                          name: 'Tab 2',
                          parentId: newNodeId,
                          childrenIds: [],
                          positionConfig: { x: 0, y: 0 },
                          sizeConfig: { width: canvas?.width || 450, height: 180 },
                          layoutMode: 'freeform',
                          styleConfig: { backgroundColor: '#1c1917' },
                          order: 1,
                        };
                        updatedNodes[childId1] = childNode1;
                        updatedNodes[childId2] = childNode2;
                        updatedNodes[newNodeId] = { ...newNode, childrenIds: [childId1, childId2], behaviorConfig: { tabConfig: { tabPosition: 'top', activeTabId: childId1 } } };
                      }
                      updateTemplateMutationSheet.mutate({ data: JSON.stringify({ ...templateData, layoutNodes: updatedNodes }) });
                      setAddNodeDialogOpen(false);
                      toast({ title: `${nodeType} added` });
                    }}
                    data-testid={`button-add-${nodeType}`}
                  >
                    {nodeType}
                  </button>
                ))}
              </div>
            )}
          </div>
          {sectionContextMenu && createPortal(
            <div className="fixed inset-0 z-[9999]" onClick={() => setSectionContextMenu(null)}>
              <div
                className="fixed bg-stone-800 border border-stone-600 rounded-lg shadow-xl py-1 min-w-[160px]"
                style={{ left: `${sectionContextMenu.x}px`, top: `${sectionContextMenu.y}px` }}
                onClick={(e) => e.stopPropagation()}
              >
                {(() => {
                  const ctxNode = layoutNodes[sectionContextMenu.sectionId];
                  if (!ctxNode) return null;
                  const isTabNode = ctxNode.type === 'tab';
                  const isPanelNode = ctxNode.type === 'panel';
                  const parentNode = ctxNode.parentId ? layoutNodes[ctxNode.parentId] : null;
                  const isTabPage = isPanelNode && parentNode?.type === 'tab';
                  const isContainer = ['panel', 'section', 'group', 'tab', 'stat_block'].includes(ctxNode.type);
                  const siblings = parentNode ? layoutNodesList.filter((n: any) => n.parentId === parentNode.id).sort((a: any, b: any) => a.order - b.order) : [];
                  const siblingIndex = siblings.findIndex((s: any) => s.id === ctxNode.id);

                  return (
                    <>
                      <button className="w-full text-left px-3 py-1.5 text-xs text-stone-200 hover:bg-stone-700" onClick={() => { setEditingSectionName(sectionContextMenu.sectionId); setSectionContextMenu(null); }} data-testid="menu-rename-section">Rename</button>
                      <button className="w-full text-left px-3 py-1.5 text-xs text-stone-200 hover:bg-stone-700" onClick={() => {
                        const modes = ['freeform', 'grid', 'stack'];
                        const currentIdx = modes.indexOf(ctxNode.layoutMode || 'freeform');
                        const nextMode = modes[(currentIdx + 1) % modes.length];
                        const updatedNodes = { ...layoutNodes, [ctxNode.id]: { ...ctxNode, layoutMode: nextMode } };
                        updateTemplateMutationSheet.mutate({ data: JSON.stringify({ ...templateData, layoutNodes: updatedNodes }) });
                        toast({ title: `Layout mode: ${nextMode}` });
                        setSectionContextMenu(null);
                      }} data-testid="menu-change-layout-mode">Change Layout Mode</button>

                      {isTabNode && (
                        <>
                          <button className="w-full text-left px-3 py-1.5 text-xs text-amber-400 hover:bg-stone-700" onClick={() => {
                            const tabChildren = layoutNodesList.filter((n: any) => n.parentId === ctxNode.id).sort((a: any, b: any) => a.order - b.order);
                            const newChildId = crypto.randomUUID();
                            const newChild: any = {
                              id: newChildId,
                              type: 'panel',
                              name: `Tab ${tabChildren.length + 1}`,
                              parentId: ctxNode.id,
                              childrenIds: [],
                              positionConfig: { x: 0, y: 0 },
                              sizeConfig: { width: canvas?.width || 450, height: 180 },
                              layoutMode: 'freeform',
                              styleConfig: { backgroundColor: '#1c1917' },
                              order: tabChildren.length,
                            };
                            const updatedNodes = {
                              ...layoutNodes,
                              [newChildId]: newChild,
                              [ctxNode.id]: { ...ctxNode, childrenIds: [...(ctxNode.childrenIds || []), newChildId] },
                            };
                            updateTemplateMutationSheet.mutate({ data: JSON.stringify({ ...templateData, layoutNodes: updatedNodes }) });
                            setActiveTabState(prev => ({ ...prev, [ctxNode.id]: newChildId }));
                            toast({ title: 'Tab page added' });
                            setSectionContextMenu(null);
                          }} data-testid="menu-add-tab-page">Add Tab Page</button>
                          <button className="w-full text-left px-3 py-1.5 text-xs text-stone-200 hover:bg-stone-700" onClick={() => {
                            const currentLayout = ctxNode.behaviorConfig?.tabConfig?.tabLayout || 'top';
                            const layouts = ['top', 'left', 'right'] as const;
                            const nextLayout = layouts[(layouts.indexOf(currentLayout as any) + 1) % layouts.length];
                            const updatedNodes = {
                              ...layoutNodes,
                              [ctxNode.id]: {
                                ...ctxNode,
                                behaviorConfig: {
                                  ...ctxNode.behaviorConfig,
                                  tabConfig: { ...ctxNode.behaviorConfig?.tabConfig, tabLayout: nextLayout },
                                },
                              },
                            };
                            updateTemplateMutationSheet.mutate({ data: JSON.stringify({ ...templateData, layoutNodes: updatedNodes }) });
                            toast({ title: `Tab layout: ${nextLayout}` });
                            setSectionContextMenu(null);
                          }} data-testid="menu-tab-layout">Tab Position ({(ctxNode.behaviorConfig?.tabConfig?.tabLayout || 'top')})</button>
                          <button className="w-full text-left px-3 py-1.5 text-xs text-stone-200 hover:bg-stone-700" onClick={() => {
                            const currentSize = ctxNode.behaviorConfig?.tabConfig?.tabButtonSize || 'medium';
                            const sizes = ['small', 'medium', 'large'] as const;
                            const nextSize = sizes[(sizes.indexOf(currentSize as any) + 1) % sizes.length];
                            const updatedNodes = {
                              ...layoutNodes,
                              [ctxNode.id]: {
                                ...ctxNode,
                                behaviorConfig: {
                                  ...ctxNode.behaviorConfig,
                                  tabConfig: { ...ctxNode.behaviorConfig?.tabConfig, tabButtonSize: nextSize },
                                },
                              },
                            };
                            updateTemplateMutationSheet.mutate({ data: JSON.stringify({ ...templateData, layoutNodes: updatedNodes }) });
                            toast({ title: `Tab button size: ${nextSize}` });
                            setSectionContextMenu(null);
                          }} data-testid="menu-tab-size">Tab Button Size ({(ctxNode.behaviorConfig?.tabConfig?.tabButtonSize || 'medium')})</button>
                        </>
                      )}

                      {isTabPage && (
                        <>
                          <button className="w-full text-left px-3 py-1.5 text-xs text-stone-200 hover:bg-stone-700" onClick={() => {
                            const currentIcon = parentNode?.behaviorConfig?.tabConfig?.tabIcons?.[ctxNode.id]?.value || '';
                            const newIcon = prompt('Enter an emoji or icon for this tab:', currentIcon);
                            if (newIcon !== null) {
                              const updatedNodes = {
                                ...layoutNodes,
                                [parentNode!.id]: {
                                  ...parentNode,
                                  behaviorConfig: {
                                    ...parentNode?.behaviorConfig,
                                    tabConfig: {
                                      ...parentNode?.behaviorConfig?.tabConfig,
                                      tabIcons: {
                                        ...parentNode?.behaviorConfig?.tabConfig?.tabIcons,
                                        [ctxNode.id]: newIcon ? { type: 'icon' as const, value: newIcon, showName: parentNode?.behaviorConfig?.tabConfig?.tabIcons?.[ctxNode.id]?.showName } : undefined,
                                      },
                                    },
                                  },
                                },
                              };
                              if (!newIcon) {
                                const icons = { ...(updatedNodes as any)[parentNode!.id].behaviorConfig.tabConfig.tabIcons };
                                delete icons[ctxNode.id];
                                (updatedNodes as any)[parentNode!.id].behaviorConfig.tabConfig.tabIcons = icons;
                              }
                              updateTemplateMutationSheet.mutate({ data: JSON.stringify({ ...templateData, layoutNodes: updatedNodes }) });
                              toast({ title: newIcon ? `Tab icon set: ${newIcon}` : 'Tab icon removed' });
                              setSectionContextMenu(null);
                            }
                          }} data-testid="menu-set-tab-icon">Set Tab Icon/Emoji</button>
                          <button className="w-full text-left px-3 py-1.5 text-xs text-stone-200 hover:bg-stone-700" onClick={() => {
                            setTabImageTarget({ tabNodeId: parentNode!.id, childId: ctxNode.id });
                            setSectionContextMenu(null);
                            setTimeout(() => tabImageInputRef.current?.click(), 100);
                          }} data-testid="menu-upload-tab-image">Upload Tab Image</button>
                          {parentNode?.behaviorConfig?.tabConfig?.tabIcons?.[ctxNode.id] && (
                            <>
                              <button className="w-full text-left px-3 py-1.5 text-xs text-stone-200 hover:bg-stone-700" onClick={() => {
                                const currentShowName = parentNode?.behaviorConfig?.tabConfig?.tabIcons?.[ctxNode.id]?.showName ?? false;
                                const updatedNodes = {
                                  ...layoutNodes,
                                  [parentNode!.id]: {
                                    ...parentNode,
                                    behaviorConfig: {
                                      ...parentNode?.behaviorConfig,
                                      tabConfig: {
                                        ...parentNode?.behaviorConfig?.tabConfig,
                                        tabIcons: {
                                          ...parentNode?.behaviorConfig?.tabConfig?.tabIcons,
                                          [ctxNode.id]: { ...parentNode?.behaviorConfig?.tabConfig?.tabIcons?.[ctxNode.id], showName: !currentShowName },
                                        },
                                      },
                                    },
                                  },
                                };
                                updateTemplateMutationSheet.mutate({ data: JSON.stringify({ ...templateData, layoutNodes: updatedNodes }) });
                                toast({ title: currentShowName ? 'Name hidden' : 'Name shown with icon' });
                                setSectionContextMenu(null);
                              }} data-testid="menu-toggle-tab-name">Toggle Name with Icon</button>
                              <button className="w-full text-left px-3 py-1.5 text-xs text-red-400 hover:bg-stone-700" onClick={() => {
                                const updatedIcons = { ...parentNode?.behaviorConfig?.tabConfig?.tabIcons };
                                delete updatedIcons[ctxNode.id];
                                const updatedNodes = {
                                  ...layoutNodes,
                                  [parentNode!.id]: {
                                    ...parentNode,
                                    behaviorConfig: {
                                      ...parentNode?.behaviorConfig,
                                      tabConfig: {
                                        ...parentNode?.behaviorConfig?.tabConfig,
                                        tabIcons: updatedIcons,
                                      },
                                    },
                                  },
                                };
                                updateTemplateMutationSheet.mutate({ data: JSON.stringify({ ...templateData, layoutNodes: updatedNodes }) });
                                toast({ title: 'Tab icon removed' });
                                setSectionContextMenu(null);
                              }} data-testid="menu-remove-tab-icon">Remove Tab Icon</button>
                            </>
                          )}
                        </>
                      )}

                      {isPanelNode && (
                        <button className="w-full text-left px-3 py-1.5 text-xs text-stone-200 hover:bg-stone-700" onClick={() => {
                          const isCollapsible = ctxNode.behaviorConfig?.panelConfig?.collapsible ?? false;
                          const updatedNodes = {
                            ...layoutNodes,
                            [ctxNode.id]: {
                              ...ctxNode,
                              behaviorConfig: {
                                ...ctxNode.behaviorConfig,
                                panelConfig: { ...ctxNode.behaviorConfig?.panelConfig, collapsible: !isCollapsible },
                              },
                            },
                          };
                          updateTemplateMutationSheet.mutate({ data: JSON.stringify({ ...templateData, layoutNodes: updatedNodes }) });
                          toast({ title: isCollapsible ? 'Panel no longer collapsible' : 'Panel is now collapsible' });
                          setSectionContextMenu(null);
                        }} data-testid="menu-toggle-collapsible">Toggle Collapsible</button>
                      )}

                      {isTabPage && siblings.length > 1 && (
                        <>
                          {siblingIndex > 0 && (
                            <button className="w-full text-left px-3 py-1.5 text-xs text-stone-200 hover:bg-stone-700" onClick={() => {
                              const prevSibling = siblings[siblingIndex - 1];
                              const updatedNodes = {
                                ...layoutNodes,
                                [ctxNode.id]: { ...ctxNode, order: prevSibling.order },
                                [prevSibling.id]: { ...prevSibling, order: ctxNode.order },
                              };
                              updateTemplateMutationSheet.mutate({ data: JSON.stringify({ ...templateData, layoutNodes: updatedNodes }) });
                              toast({ title: 'Moved left' });
                              setSectionContextMenu(null);
                            }} data-testid="menu-move-left">Move Left</button>
                          )}
                          {siblingIndex < siblings.length - 1 && (
                            <button className="w-full text-left px-3 py-1.5 text-xs text-stone-200 hover:bg-stone-700" onClick={() => {
                              const nextSibling = siblings[siblingIndex + 1];
                              const updatedNodes = {
                                ...layoutNodes,
                                [ctxNode.id]: { ...ctxNode, order: nextSibling.order },
                                [nextSibling.id]: { ...nextSibling, order: ctxNode.order },
                              };
                              updateTemplateMutationSheet.mutate({ data: JSON.stringify({ ...templateData, layoutNodes: updatedNodes }) });
                              toast({ title: 'Moved right' });
                              setSectionContextMenu(null);
                            }} data-testid="menu-move-right">Move Right</button>
                          )}
                        </>
                      )}

                      {isContainer && (
                        <>
                          <div className="border-t border-stone-700 my-1" />
                          <div className="px-3 py-1 text-[10px] text-stone-500 uppercase tracking-wider">Add Child Node</div>
                          {(['section', 'panel', 'tab', 'group'] as const).map((childType) => (
                            <button
                              key={childType}
                              className="w-full text-left px-4 py-1.5 text-xs text-stone-300 hover:bg-stone-700 capitalize"
                              onClick={() => {
                                const newChildId = crypto.randomUUID();
                                const existingChildren = layoutNodesList.filter((n: any) => n.parentId === ctxNode.id);
                                const newChild: any = {
                                  id: newChildId,
                                  type: childType,
                                  name: `${childType} ${existingChildren.length + 1}`,
                                  parentId: ctxNode.id,
                                  childrenIds: [],
                                  positionConfig: { x: 0, y: 0 },
                                  sizeConfig: { width: canvas?.width || 450, height: childType === 'tab' ? 200 : 120 },
                                  layoutMode: 'freeform',
                                  styleConfig: { backgroundColor: '#1c1917', border: { enabled: true, color: '#44403c', width: 1, radius: 4, style: 'solid' } },
                                  order: existingChildren.length,
                                };
                                const updatedNodes = {
                                  ...layoutNodes,
                                  [newChildId]: newChild,
                                  [ctxNode.id]: { ...ctxNode, childrenIds: [...(ctxNode.childrenIds || []), newChildId] },
                                };
                                if (childType === 'tab') {
                                  const tabChild1Id = crypto.randomUUID();
                                  const tabChild2Id = crypto.randomUUID();
                                  updatedNodes[tabChild1Id] = {
                                    id: tabChild1Id, type: 'panel', name: 'Tab 1', parentId: newChildId, childrenIds: [],
                                    positionConfig: { x: 0, y: 0 }, sizeConfig: { width: canvas?.width || 450, height: 180 },
                                    layoutMode: 'freeform', styleConfig: { backgroundColor: '#1c1917' }, order: 0,
                                  };
                                  updatedNodes[tabChild2Id] = {
                                    id: tabChild2Id, type: 'panel', name: 'Tab 2', parentId: newChildId, childrenIds: [],
                                    positionConfig: { x: 0, y: 0 }, sizeConfig: { width: canvas?.width || 450, height: 180 },
                                    layoutMode: 'freeform', styleConfig: { backgroundColor: '#1c1917' }, order: 1,
                                  };
                                  updatedNodes[newChildId] = { ...updatedNodes[newChildId], childrenIds: [tabChild1Id, tabChild2Id], behaviorConfig: { tabConfig: { tabPosition: 'top', activeTabId: tabChild1Id } } };
                                }
                                updateTemplateMutationSheet.mutate({ data: JSON.stringify({ ...templateData, layoutNodes: updatedNodes }) });
                                toast({ title: `${childType} added to ${ctxNode.name}` });
                                setSectionContextMenu(null);
                              }}
                              data-testid={`menu-add-child-${childType}`}
                            >
                              {childType}
                            </button>
                          ))}
                        </>
                      )}

                      <div className="border-t border-stone-700 my-1" />
                      <button className="w-full text-left px-3 py-1.5 text-xs text-red-400 hover:bg-stone-700" onClick={() => {
                        const nodeId = sectionContextMenu.sectionId;
                        const propsInNode = Object.values(templateData.properties || {}).filter((p: any) => p.parentId === nodeId);
                        const childNodesOfThis = layoutNodesList.filter((n: any) => n.parentId === nodeId);

                        if (isTabPage && parentNode) {
                          const tabSiblings = layoutNodesList.filter((n: any) => n.parentId === parentNode.id);
                          if (tabSiblings.length <= 1) {
                            toast({ title: "Cannot delete", description: "Tab must have at least one page", variant: "destructive" });
                            setSectionContextMenu(null);
                            return;
                          }
                          if (propsInNode.length > 0 || childNodesOfThis.length > 0) {
                            toast({ title: "Cannot delete", description: "Remove all properties and child nodes first", variant: "destructive" });
                            setSectionContextMenu(null);
                            return;
                          }
                          const updatedNodes = { ...layoutNodes };
                          delete updatedNodes[nodeId];
                          updatedNodes[parentNode.id] = {
                            ...updatedNodes[parentNode.id],
                            childrenIds: (updatedNodes[parentNode.id].childrenIds || []).filter((id: string) => id !== nodeId),
                          };
                          const remainingTabs = tabSiblings.filter((n: any) => n.id !== nodeId);
                          if (activeTabState[parentNode.id] === nodeId && remainingTabs.length > 0) {
                            setActiveTabState(prev => ({ ...prev, [parentNode.id]: remainingTabs[0].id }));
                          }
                          updateTemplateMutationSheet.mutate({ data: JSON.stringify({ ...templateData, layoutNodes: updatedNodes }) });
                          toast({ title: "Tab page deleted" });
                          setSectionContextMenu(null);
                          return;
                        }

                        if (propsInNode.length > 0) {
                          toast({ title: "Cannot delete", description: "Remove all properties first", variant: "destructive" });
                        } else if (childNodesOfThis.length > 0) {
                          toast({ title: "Cannot delete", description: "Remove all child nodes first", variant: "destructive" });
                        } else if (Object.keys(layoutNodes).length <= 1) {
                          toast({ title: "Cannot delete", description: "Template must have at least one node", variant: "destructive" });
                        } else {
                          const updatedNodes = { ...layoutNodes };
                          delete updatedNodes[nodeId];
                          if (ctxNode.parentId && updatedNodes[ctxNode.parentId]) {
                            updatedNodes[ctxNode.parentId] = {
                              ...updatedNodes[ctxNode.parentId],
                              childrenIds: (updatedNodes[ctxNode.parentId].childrenIds || []).filter((id: string) => id !== nodeId),
                            };
                          }
                          updateTemplateMutationSheet.mutate({ data: JSON.stringify({ ...templateData, layoutNodes: updatedNodes }) });
                          toast({ title: "Node deleted" });
                        }
                        setSectionContextMenu(null);
                      }} data-testid="menu-delete-section">Delete</button>
                    </>
                  );
                })()}
              </div>
            </div>,
            document.body
          )}
        </div>
      );
    }

    const linkedTemplate = templates.find((t: any) => t.id === selectedTemplateId);
    let actorProperties: any[] = [];
    let actorLayoutNodes: Record<string, any> = {};
    let actorLayoutNodesList: any[] = [];
    if (linkedTemplate) {
      try {
        const td = migrateTemplateData(JSON.parse(linkedTemplate.data || '{}'));
        actorLayoutNodes = td.layoutNodes || {};
        actorLayoutNodesList = Object.values(actorLayoutNodes).sort((a: any, b: any) => a.order - b.order);
        actorProperties = Object.values(td.properties || {}).map((p: any) => ({
          ...p,
          parentId: p.parentId ?? null,
          label: p.metadata?.label || p.key,
          x: p.metadata?.uiConfig?.x ?? 10,
          y: p.metadata?.uiConfig?.y ?? 10,
          width: p.metadata?.uiConfig?.width ?? 200,
          height: p.metadata?.uiConfig?.height ?? 40,
          labelFontSize: p.metadata?.uiConfig?.labelFontSize ?? 11,
          valueFontSize: p.metadata?.uiConfig?.valueFontSize ?? 13,
          labelPosition: p.metadata?.uiConfig?.labelPosition ?? 'top',
          tooltip: p.metadata?.tooltip,
          style: p.metadata?.style,
          options: p.metadata?.options,
          calculationExpression: p.metadata?.calculationExpression,
          visibilityExpression: p.metadata?.visibilityExpression,
          rollFormula: p.metadata?.buttonConfig?.rollFormula,
          buttonLabel: p.metadata?.buttonConfig?.label,
          buttonColor: p.metadata?.buttonConfig?.color,
          successThreshold: p.metadata?.buttonConfig?.successThreshold,
          resourceCost: p.metadata?.buttonConfig?.resourceCost,
          maxUses: p.metadata?.buttonConfig?.maxUses,
          usesPerRest: p.metadata?.buttonConfig?.usesPerRest,
          targetingConfig: p.metadata?.buttonConfig?.targetingConfig,
        }));
      } catch {}
    }

    if (actorLayoutNodesList.length === 0 && actorProperties.length === 0) {
      return (
        <div className="text-stone-500 text-center italic border border-dashed border-stone-700 rounded-lg p-8 text-sm" data-testid="actor-no-properties">
          {selectedTemplateId ? 'No properties defined in template' : 'Assign a template to see properties'}
        </div>
      );
    }

    const isActorNodeVisible = (nodeId: string): boolean => {
      const node = actorLayoutNodes[nodeId];
      if (!node) return false;
      if (node.parentId) {
        const parent = actorLayoutNodes[node.parentId];
        if (!parent) return true;
        if (parent.type === 'tab') {
          const parentChildren = Object.values(actorLayoutNodes).filter((n: any) => n.parentId === parent.id).sort((a: any, b: any) => a.order - b.order);
          const activeChildId = activeTabState[parent.id] || parent.behaviorConfig?.tabConfig?.activeTabId || parentChildren[0]?.id;
          if (node.id !== activeChildId) return false;
        }
        if (parent.type === 'panel') {
          const isPanelCollapsed = collapsedPanels[parent.id] ?? parent.behaviorConfig?.panelConfig?.defaultCollapsed ?? false;
          if (isPanelCollapsed) return false;
        }
        return isActorNodeVisible(node.parentId);
      }
      return true;
    };

    const renderActorProperty = (prop: any) => {
      if (prop.visibilityExpression && item.type === 'actor') {
        const ctx = getExpressionContext();
        const result = evaluateExpression(prop.visibilityExpression, ctx);
        if (!result.error && !result.value) {
          return null;
        }
      }

      const val = actorValues[prop.key] ?? prop.defaultValue ?? '';
      let displayVal = val;
      const hasFormula = !!(prop.calculationExpression && item.type === 'actor');
      if (hasFormula) {
        const ctx = getExpressionContext();
        const result = evaluateExpression(prop.calculationExpression, ctx);
        if (!result.error) {
          displayVal = result.value;
        }
      }
      const lfs = prop.labelFontSize ?? 11;
      const vfs = prop.valueFontSize ?? 13;
      const labelPos = prop.labelPosition || 'top';
      const isLeft = labelPos === 'left';
      const isHidden = labelPos === 'hidden';
      const propStyle = getPropertyCssStyle(prop.style);
      const { position, left, top, right, bottom, ...safePropStyle } = propStyle as any;
      const labelColor = prop.style?.labelColor || prop.style?.textColor || undefined;
      const valueColor = prop.style?.valueColor || prop.style?.textColor || undefined;

      const formulaBorder = hasFormula ? { borderColor: '#d97706', borderWidth: '1px', borderStyle: 'solid' } : {};

      if (prop.type === 'label') {
        let content = String(prop.defaultValue || val || '');
        content = content.replace(/\{\{(\w+(?:\.\w+)?)\}\}/g, (match: string, key: string) => {
          const ctx = getExpressionContext();
          const result = evaluateExpression(key, ctx);
          return result.error ? match : String(result.value);
        });

        return (
          <div
            key={prop.id}
            className="overflow-hidden"
            style={{ ...safePropStyle }}
            data-testid={`actor-property-${prop.key}`}
            title={prop.tooltip}
          >
            <div
              className="w-full"
              style={{ fontSize: `${vfs}px`, color: valueColor || '#e7e5e4' }}
              dangerouslySetInnerHTML={{ __html: content }}
            />
          </div>
        );
      }

      if (prop.type === 'button' && item.type === 'actor') {
        const usesKey = `__uses_${prop.key}`;
        const currentUses = Number(actorValues[usesKey] || '0');
        const hasUses = prop.maxUses && prop.maxUses > 0;
        const usesRemaining = hasUses ? prop.maxUses - currentUses : null;
        const isDisabled = hasUses && currentUses >= prop.maxUses;

        return (
          <div
            key={prop.id}
            className="mb-1"
            style={{ ...safePropStyle }}
            data-testid={`actor-property-${prop.key}`}
            title={prop.tooltip}
          >
            <button
              onClick={() => !isDisabled && handleButtonRoll(prop)}
              disabled={isDisabled}
              className={`w-full py-2 rounded font-medium text-white transition-all ${isDisabled ? 'opacity-40 cursor-not-allowed' : 'hover:brightness-110 active:scale-95 cursor-pointer'}`}
              style={{ 
                backgroundColor: prop.buttonColor || '#d97706', 
                fontSize: `${vfs}px`,
                textShadow: '0 1px 2px rgba(0,0,0,0.3)'
              }}
              data-testid={`button-roll-${prop.key}`}
            >
              {prop.buttonLabel || prop.label || 'Roll'}
              {hasUses && (
                <span className="ml-1 opacity-70 text-[10px]">({usesRemaining}/{prop.maxUses})</span>
              )}
            </button>
          </div>
        );
      }

      if (prop.type === 'divider') {
        return (
          <div
            key={prop.id}
            className="my-2 w-full"
            style={{ ...safePropStyle }}
            data-testid={`actor-property-${prop.key}`}
          >
            <div className="w-full border-t-2" style={{ borderColor: prop.style?.textColor || '#57534e' }} />
          </div>
        );
      }

      if (prop.type === 'textarea') {
        const textareaHeight = Math.max(60, prop.height ?? 80);
        return (
          <div key={prop.id} className="mb-1" style={{ ...safePropStyle }} data-testid={`actor-property-${prop.key}`} title={prop.tooltip || prop.label}>
            <div className={`flex ${isLeft ? 'flex-row items-start gap-2' : 'flex-col gap-1'} w-full`}>
              {!isHidden && <Label className="text-stone-400 truncate shrink-0" style={{ fontSize: `${lfs}px`, ...(labelColor ? { color: labelColor } : {}) }}>{prop.label}</Label>}
              <div className="flex-1 min-w-0">
                <textarea
                  value={hasFormula ? String(displayVal) : val}
                  onChange={(e) => handleActorValueChange(prop.key, e.target.value)}
                  readOnly={hasFormula}
                  className={`bg-stone-800 border border-stone-700 text-stone-200 w-full resize-none rounded px-2 py-1 ${hasFormula ? 'cursor-default opacity-80' : ''}`}
                  style={{ fontSize: `${vfs}px`, minHeight: `${textareaHeight}px`, ...(valueColor ? { color: valueColor } : {}), ...formulaBorder }}
                  data-testid={`textarea-actor-${prop.key}`}
                />
              </div>
            </div>
          </div>
        );
      }

      if (prop.type === 'pfp') {
        const pfpImage = val;
        const pfpWidth = Math.max(80, prop.width ?? 120);
        const pfpHeight = Math.max(80, prop.height ?? 120);
        return (
          <div
            key={prop.id}
            className="mb-1 flex justify-center cursor-pointer"
            style={{ ...safePropStyle }}
            data-testid={`actor-property-${prop.key}`}
            title={prop.tooltip || "Double-click to change picture"}
            onDoubleClick={() => setPfpEditorOpen(prop.key)}
          >
            <div
              className="overflow-hidden group relative rounded"
              style={{ width: `${pfpWidth}px`, height: `${pfpHeight}px` }}
            >
              {pfpImage ? (
                <img src={pfpImage as string} alt="Profile" className="w-full h-full object-cover rounded" />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-stone-800 rounded">
                  <div className="flex flex-col items-center text-stone-500 gap-1">
                    <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                    <span className="text-xs">Click to set</span>
                  </div>
                </div>
              )}
              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center rounded">
                <span className="text-white text-xs">Change</span>
              </div>
            </div>
          </div>
        );
      }

      if (prop.type === 'resource') {
        let resourceVal: any = val;
        try { if (typeof resourceVal === 'string') resourceVal = JSON.parse(resourceVal); } catch {}
        if (typeof resourceVal !== 'object' || resourceVal === null) resourceVal = { current: 0, max: 0 };
        const current = hasFormula ? Number(displayVal) : (resourceVal.current ?? 0);
        const max = resourceVal.max ?? 0;
        const barFillPercent = max > 0 ? Math.min(100, Math.max(0, (current / max) * 100)) : 0;
        const dynamicBarColor = getBarColor(current, max, prop);
        return (
          <div key={prop.id} className="bg-gradient-to-r from-red-900/30 to-orange-900/20 rounded-lg p-2.5 border border-red-700/30 mb-1" style={{ ...safePropStyle }} data-testid={`actor-property-${prop.key}`} title={prop.tooltip || prop.label}>
            <div className={`flex ${isLeft ? 'flex-row items-center gap-2' : 'flex-col gap-1'} w-full`}>
              {!isHidden && (
                <Label className="text-stone-400 truncate shrink-0" style={{ fontSize: `${lfs}px`, ...(labelColor ? { color: labelColor } : {}) }}>
                  {prop.label}
                  {hasFormula && <span className="ml-1 text-amber-500 text-[8px] font-mono">fx</span>}
                </Label>
              )}
              <div className="flex items-center gap-1 flex-1 min-w-0">
                <NumberInput value={current} readOnly={hasFormula} className={`bg-stone-900/60 border-stone-700 text-stone-200 h-8 flex-1 ${hasFormula ? 'cursor-default opacity-80' : ''}`} style={{ fontSize: `${vfs}px`, ...(valueColor ? { color: valueColor } : {}), ...formulaBorder }} data-testid={`input-actor-${prop.key}-current`} onChange={(v) => { let newCurrent = v ?? 0; if (!prop.allowOverMax && newCurrent > max) newCurrent = max; handleActorValueChange(prop.key, JSON.stringify({ current: newCurrent, max })); }} />
                <span className="text-stone-500 text-xs">/</span>
                <NumberInput value={max} className="bg-stone-900/60 border-stone-700 text-stone-200 h-8 flex-1" style={{ fontSize: `${vfs}px`, ...(valueColor ? { color: valueColor } : {}) }} data-testid={`input-actor-${prop.key}-max`} onChange={(v) => handleActorValueChange(prop.key, JSON.stringify({ current, max: v ?? 0 }))} />
              </div>
              {prop.showBar && (
                <div className="w-full h-2 bg-stone-900/60 rounded-full overflow-hidden mt-1" data-testid={`bar-actor-${prop.key}`}>
                  <div className="h-full rounded-full transition-all duration-300" style={{ width: `${barFillPercent}%`, backgroundColor: dynamicBarColor }} />
                </div>
              )}
            </div>
          </div>
        );
      }

      if (prop.type === 'boolean') {
        return (
          <div
            key={prop.id}
            className="flex items-center justify-between bg-stone-800/40 rounded px-2 py-1.5 mb-1"
            style={{ ...safePropStyle }}
            data-testid={`actor-property-${prop.key}`}
            title={prop.tooltip || prop.label}
          >
            {!isHidden && (
              <Label className="text-stone-400 truncate shrink-0" style={{ fontSize: `${lfs}px`, ...(labelColor ? { color: labelColor } : {}) }}>
                {prop.label}
                {hasFormula && <span className="ml-1 text-amber-500 text-[8px] font-mono">fx</span>}
              </Label>
            )}
            <input
              type="checkbox"
              checked={val === true || val === 'true' || val === '1' || val === 1}
              onChange={(e) => handleActorValueChange(prop.key, e.target.checked ? 'true' : 'false')}
              className="h-4 w-4 accent-amber-600"
              data-testid={`checkbox-actor-${prop.key}`}
            />
          </div>
        );
      }

      if (prop.type === 'list') {
        return (
          <div
            key={prop.id}
            className="mb-1"
            style={{ ...safePropStyle }}
            data-testid={`actor-property-${prop.key}`}
            title={prop.tooltip || prop.label}
          >
            <div className={`flex ${isLeft ? 'flex-row items-center gap-2' : 'flex-col gap-1'}`}>
              {!isHidden && (
                <Label className="text-stone-400 truncate shrink-0" style={{ fontSize: `${lfs}px`, ...(labelColor ? { color: labelColor } : {}) }}>
                  {prop.label}
                </Label>
              )}
              <Select value={String(val) || '__empty__'} onValueChange={(v) => handleActorValueChange(prop.key, v === '__empty__' ? '' : v)}>
                <SelectTrigger className="bg-stone-800 border-stone-700 text-stone-200 h-8 w-full" style={{ fontSize: `${vfs}px`, ...(valueColor ? { color: valueColor } : {}) }} data-testid={`select-actor-${prop.key}`}>
                  <SelectValue placeholder="Select..." />
                </SelectTrigger>
                <SelectContent className="bg-stone-800 border-stone-700">
                  <SelectItem value="__empty__" className="text-stone-400">None</SelectItem>
                  {((prop.defaultValue || '').split(',').map((o: string) => o.trim()).filter(Boolean)).map((opt: string) => (
                    <SelectItem key={opt} value={opt} className="text-stone-200">{opt}</SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
        );
      }

      return (
        <div
          key={prop.id}
          className="mb-1"
          style={{ ...safePropStyle }}
          data-testid={`actor-property-${prop.key}`}
          title={prop.tooltip || prop.label}
        >
          <div className={`flex ${isLeft ? 'flex-row items-center gap-2' : 'flex-col gap-1'}`}>
            {!isHidden && (
              <Label className="text-stone-400 truncate shrink-0" style={{ fontSize: `${lfs}px`, ...(labelColor ? { color: labelColor } : {}) }}>
                {prop.label}
                {hasFormula && <span className="ml-1 text-amber-500 text-[8px] font-mono">fx</span>}
              </Label>
            )}
            <div className="flex-1 min-w-0">
              {prop.type === 'text' && (
                <Input
                  value={hasFormula ? String(displayVal) : val}
                  onChange={(e) => handleActorValueChange(prop.key, e.target.value)}
                  readOnly={hasFormula}
                  className={`bg-stone-800 border-stone-700 text-stone-200 h-8 w-full ${hasFormula ? 'cursor-default opacity-80' : ''}`}
                  style={{ fontSize: `${vfs}px`, ...(valueColor ? { color: valueColor } : {}), ...formulaBorder }}
                  data-testid={`input-actor-${prop.key}`}
                />
              )}
              {prop.type === 'number' && (
                <NumberInput
                  integer={!prop.step || prop.step === 1} value={hasFormula ? Number(displayVal) : Number(val)}
                  min={prop.min} max={prop.max} readOnly={hasFormula}
                  className={`bg-stone-800 border-stone-700 text-stone-200 h-8 w-full ${hasFormula ? 'cursor-default opacity-80' : ''}`}
                  style={{ fontSize: `${vfs}px`, ...(valueColor ? { color: valueColor } : {}), ...formulaBorder }}
                  data-testid={`input-actor-${prop.key}`}
                  onChange={(v) => handleActorValueChange(prop.key, String(v ?? 0))}
                />
              )}
            </div>
          </div>
        </div>
      );
    };

    const renderActorLayoutNode = (node: any): React.ReactNode => {
      if (!isActorNodeVisible(node.id)) return null;
      const rawNodeStyle = node.styleConfig ? getPropertyCssStyle(node.styleConfig) : {};
      const { position: _np, left: _nl, top: _nt, right: _nr, bottom: _nb, ...nodeStyle } = rawNodeStyle as any;
      const childNodes = actorLayoutNodesList.filter((n: any) => n.parentId === node.id).sort((a: any, b: any) => a.order - b.order);
      const nodeProps = actorProperties.filter((p: any) => p.parentId === node.id);

      const hasCompactProps = nodeProps.length > 0 && nodeProps.every((p: any) => p.type === 'number' || p.type === 'text' || p.type === 'boolean');
      const propsLayoutClass = hasCompactProps ? 'grid grid-cols-2 gap-2' : 'space-y-1';

      if (node.type === 'section') {
        return (
          <div key={node.id} className="bg-stone-800/50 border border-stone-700/60 rounded-lg p-3 mb-3 overflow-hidden" style={{ ...nodeStyle }}>
            {node.name && <div className="text-xs text-stone-500 uppercase tracking-wider mb-2 font-medium">{node.name}</div>}
            <div className={propsLayoutClass}>
              {nodeProps.map((prop: any) => renderActorProperty(prop))}
            </div>
            {childNodes.length > 0 && <div className="space-y-2 mt-2">{childNodes.map((child: any) => renderActorLayoutNode(child))}</div>}
          </div>
        );
      }

      if (node.type === 'stat_block') {
        return (
          <div key={node.id} className="rounded-lg overflow-hidden mb-3 border border-amber-900/50 bg-gradient-to-r from-cyan-900/30 to-blue-900/20" style={{ ...nodeStyle }} data-testid={`actor-stat-block-${node.id}`}>
            {node.name && <div className="px-3 py-1.5 border-b border-amber-900/30"><span className="text-[10px] text-amber-600 uppercase tracking-wider font-semibold">{node.name}</span></div>}
            <div className="grid grid-cols-2 gap-1.5 p-2.5">
              {nodeProps.map((prop: any) => {
                const val = actorValues[prop.key] ?? prop.defaultValue ?? '';
                let displayVal = val;
                const hasFormula = !!(prop.calculationExpression && item.type === 'actor');
                if (hasFormula) {
                  const ctx = getExpressionContext();
                  const result = evaluateExpression(prop.calculationExpression, ctx);
                  if (!result.error) displayVal = result.value;
                }
                if (prop.type === 'divider') {
                  return (
                    <div key={prop.id} className="col-span-2 my-1" data-testid={`actor-property-${prop.key}`}>
                      <div className="w-full border-t-2" style={{ borderColor: prop.style?.textColor || '#57534e' }} />
                    </div>
                  );
                }
                if (prop.type === 'resource') {
                  const rv = typeof displayVal === 'object' && displayVal !== null ? displayVal : { current: 0, max: 0 };
                  return (
                    <div key={prop.id} className="flex items-center justify-between px-2 py-1.5 bg-stone-800/50 rounded-md border border-stone-700/40" data-testid={`actor-property-${prop.key}`}>
                      <span className="text-stone-400 text-xs truncate">{prop.label || prop.key}</span>
                      <span className="text-stone-200 text-sm font-medium">{rv.current}/{rv.max}</span>
                    </div>
                  );
                }
                if (prop.type === 'boolean') {
                  return (
                    <div key={prop.id} className="flex items-center justify-between px-2 py-1.5 bg-stone-800/50 rounded-md border border-stone-700/40" data-testid={`actor-property-${prop.key}`}>
                      <span className="text-stone-400 text-xs truncate">{prop.label || prop.key}</span>
                      <input type="checkbox" checked={!!displayVal} onChange={(e) => handleActorValueChange(prop.key, String(e.target.checked))} className="h-3 w-3 accent-amber-600" />
                    </div>
                  );
                }
                return (
                  <div key={prop.id} className="flex items-center justify-between px-2 py-1.5 bg-stone-800/50 rounded-md border border-stone-700/40" data-testid={`actor-property-${prop.key}`}>
                    <span className="text-stone-400 text-xs truncate">{prop.label || prop.key}</span>
                    <span className="text-stone-200 text-sm font-medium">{String(displayVal)}</span>
                  </div>
                );
              })}
            </div>
            {childNodes.length > 0 && <div className="space-y-2 px-2.5 pb-2.5">{childNodes.map((child: any) => renderActorLayoutNode(child))}</div>}
          </div>
        );
      }

      if (node.type === 'tab') {
        const activeChildId = activeTabState[node.id] || node.behaviorConfig?.tabConfig?.activeTabId || childNodes[0]?.id;
        const tabLayout = node.behaviorConfig?.tabConfig?.tabLayout || 'top';
        const tabIcons = node.behaviorConfig?.tabConfig?.tabIcons || {};
        const isVerticalTabs = tabLayout === 'left' || tabLayout === 'right';
        const tabButtonSize = node.behaviorConfig?.tabConfig?.tabButtonSize || 'medium';
        const tabSizeClass = tabButtonSize === 'small' ? 'px-2 py-0.5 text-[9px]' : tabButtonSize === 'large' ? 'px-4 py-2 text-xs' : 'px-2 py-1 text-[10px]';
        return (
          <div key={node.id} className="rounded-lg overflow-visible mb-3 border border-stone-700/60 bg-stone-800/30" style={nodeStyle}>
            <div className={`flex ${tabLayout === 'right' ? 'flex-row-reverse' : tabLayout === 'left' ? 'flex-row' : 'flex-col'}`}>
              <div className={`flex ${isVerticalTabs ? 'flex-col min-w-[80px]' : 'flex-row flex-wrap'} gap-1 ${isVerticalTabs ? 'p-1' : 'p-1.5 border-b border-stone-700/40'}`} data-testid={`actor-tab-buttons-${node.id}`}>
                {childNodes.map((child: any) => (
                  <button
                    key={child.id}
                    className={`${tabSizeClass} rounded transition-colors ${isVerticalTabs ? 'text-left' : ''} ${activeChildId === child.id ? 'bg-amber-700 text-white' : 'bg-stone-700/60 text-stone-400 hover:bg-stone-600'}`}
                    onClick={() => setActiveTabState(prev => ({ ...prev, [node.id]: child.id }))}
                    data-testid={`actor-tab-button-${child.id}`}
                  >
                    {tabIcons[child.id] ? (
                      <>
                        {tabIcons[child.id].type === 'image' ? (
                          <img src={tabIcons[child.id].value} alt={child.name} className="w-4 h-4 object-cover rounded" />
                        ) : (
                          <span>{tabIcons[child.id].value}</span>
                        )}
                        {tabIcons[child.id].showName && <span>{child.name}</span>}
                      </>
                    ) : (
                      child.name
                    )}
                  </button>
                ))}
              </div>
              <div className="flex-1 p-2">
                {childNodes.filter((c: any) => c.id === activeChildId).map((child: any) => renderActorLayoutNode(child))}
              </div>
            </div>
          </div>
        );
      }

      if (node.type === 'panel') {
        const isCollapsible = node.behaviorConfig?.panelConfig?.collapsible;
        const isPanelCollapsed = collapsedPanels[node.id] ?? node.behaviorConfig?.panelConfig?.defaultCollapsed ?? false;
        return (
          <div key={node.id} className="rounded-lg overflow-visible mb-3 border border-stone-700/60 bg-stone-800/40" style={{ ...nodeStyle }}>
            {isCollapsible && (
              <div className="px-3 py-2 flex items-center gap-1.5 cursor-pointer hover:bg-stone-700/30 transition-colors rounded-t-lg"
                onClick={() => setCollapsedPanels(prev => ({ ...prev, [node.id]: !isPanelCollapsed }))}
              >
                <button
                  className="text-stone-500 hover:text-stone-300 transition-colors"
                  data-testid={`actor-toggle-panel-${node.id}`}
                >
                  {isPanelCollapsed ? <ChevronRight className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
                </button>
                <span className="text-xs text-stone-400 uppercase tracking-wider font-medium">{node.name}</span>
              </div>
            )}
            {!isPanelCollapsed && (
              <div className={`p-3 ${isCollapsible ? 'border-t border-stone-700/40' : ''}`}>
                <div className={propsLayoutClass}>
                  {nodeProps.map((prop: any) => renderActorProperty(prop))}
                </div>
                {childNodes.length > 0 && <div className="space-y-2 mt-2">{childNodes.map((child: any) => renderActorLayoutNode(child))}</div>}
              </div>
            )}
          </div>
        );
      }

      return (
        <div key={node.id} className="overflow-visible mb-2" style={nodeStyle}>
          <div className={propsLayoutClass}>
            {nodeProps.map((prop: any) => renderActorProperty(prop))}
          </div>
          {childNodes.length > 0 && <div className="space-y-2">{childNodes.map((child: any) => renderActorLayoutNode(child))}</div>}
        </div>
      );
    };

    const actorRootNodes = actorLayoutNodesList.filter((n: any) => n.parentId === null);
    const actorCanvasRootProps = actorProperties.filter((p: any) => p.parentId === null);

    return (
      <div className="space-y-3" data-testid="actor-properties-display">
        {actorCanvasRootProps.length > 0 && (
          <div className="space-y-1">
            {actorCanvasRootProps.map((prop: any) => renderActorProperty(prop))}
          </div>
        )}
        {actorRootNodes.map((node: any) => renderActorLayoutNode(node))}

        {item.type === 'actor' && (
          <div className="mt-2 border-t border-stone-700/50">
            <div
              className="flex items-center justify-between px-3 py-2 cursor-pointer hover:bg-stone-800/30"
              onClick={() => setShowEmbeddedItems(!showEmbeddedItems)}
            >
              <div className="flex items-center gap-2 text-amber-400 text-xs font-medium">
                <Package className="h-3.5 w-3.5" />
                Items & Spells ({embeddedItems.length})
              </div>
              {showEmbeddedItems ? <ChevronDown className="h-3.5 w-3.5 text-stone-400" /> : <ChevronRight className="h-3.5 w-3.5 text-stone-400" />}
            </div>

            {showEmbeddedItems && (
              <div className="px-2 pb-2 space-y-1">
                {embeddedItems.map(embItem => {
                  const embTemplate = templates.find((t: any) => t.id === embItem.templateId);
                  const embTemplateData = embTemplate ? (() => { try { return migrateTemplateData(JSON.parse(embTemplate.data || '{}')); } catch { return null; } })() : null;
                  if (!embTemplateData) return null;

                  const embProps = Object.values(embTemplateData.properties || {}).map((p: any) => ({
                    ...p,
                    label: p.metadata?.label || p.key,
                    rollFormula: p.metadata?.buttonConfig?.rollFormula,
                    buttonLabel: p.metadata?.buttonConfig?.label,
                    buttonColor: p.metadata?.buttonConfig?.color,
                    resourceCost: p.metadata?.buttonConfig?.resourceCost,
                    maxUses: p.metadata?.buttonConfig?.maxUses,
                    usesPerRest: p.metadata?.buttonConfig?.usesPerRest,
                    targetingConfig: p.metadata?.buttonConfig?.targetingConfig,
                  }));

                  const buttonProps = embProps.filter((p: any) => p.type === 'button');
                  const dataProps = embProps.filter((p: any) => p.type !== 'button' && p.type !== 'divider');
                  const isExpanded = expandedEmbeddedItems.has(embItem.id);

                  return (
                    <div key={embItem.id} className="bg-stone-800/40 border border-stone-700/40 rounded-lg overflow-hidden" data-testid={`embedded-item-${embItem.id}`}>
                      <div className="flex items-center gap-2 px-2.5 py-1.5 hover:bg-stone-800/60 cursor-pointer"
                        onClick={() => toggleEmbeddedItem(embItem.id)}>
                        {isExpanded ? <ChevronDown className="h-3 w-3 text-stone-400" /> : <ChevronRight className="h-3 w-3 text-stone-400" />}
                        <span className="text-xs text-stone-200 flex-1 font-medium">{embItem.name}</span>
                        {embItem.quantity && embItem.quantity > 1 && (
                          <span className="text-xs text-stone-400">x{embItem.quantity}</span>
                        )}
                        {buttonProps.slice(0, 2).map((bp: any) => (
                          <button key={bp.key}
                            className="px-2 py-0.5 rounded text-xs font-medium hover:brightness-110 transition-all"
                            style={{ backgroundColor: bp.buttonColor || '#d97706', color: '#fff' }}
                            onClick={(e) => { e.stopPropagation(); handleEmbeddedItemButtonRoll(embItem, bp, embTemplateData); }}
                            data-testid={`embedded-roll-${embItem.id}-${bp.key}`}
                          >
                            {bp.buttonLabel || bp.label || 'Roll'}
                          </button>
                        ))}
                        <button className="p-0.5 text-stone-500 hover:text-red-400"
                          onClick={(e) => { e.stopPropagation(); removeEmbeddedItem(embItem.id); }}
                          data-testid={`remove-embedded-${embItem.id}`}>
                          <X className="h-3 w-3" />
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="px-2.5 pb-2 space-y-1 border-t border-stone-700/30">
                          {buttonProps.length > 2 && (
                            <div className="flex flex-wrap gap-1 pt-1.5">
                              {buttonProps.slice(2).map((bp: any) => {
                                const usesKey = `__uses_${bp.key}`;
                                const currentUses = Number(embItem.values[usesKey] || '0');
                                const maxUses = bp.maxUses || 0;
                                const isDisabled = maxUses > 0 && currentUses >= maxUses;
                                return (
                                  <button key={bp.key}
                                    className={`px-2 py-1 rounded text-xs font-medium transition-all ${isDisabled ? 'opacity-40 cursor-not-allowed' : 'hover:brightness-110'}`}
                                    style={{ backgroundColor: bp.buttonColor || '#d97706', color: '#fff' }}
                                    disabled={isDisabled}
                                    onClick={() => handleEmbeddedItemButtonRoll(embItem, bp, embTemplateData)}
                                    data-testid={`embedded-roll-${embItem.id}-${bp.key}`}
                                  >
                                    {bp.buttonLabel || bp.label || 'Roll'}
                                    {maxUses > 0 && <span className="ml-1 opacity-70">({maxUses - currentUses}/{maxUses})</span>}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {dataProps.length > 0 && (
                            <div className="space-y-0.5 pt-1">
                              {dataProps.map((dp: any) => {
                                const val = embItem.values[dp.key] ?? dp.defaultValue ?? '';
                                return (
                                  <div key={dp.key} className="flex items-center justify-between text-xs px-1">
                                    <span className="text-stone-400">{dp.label}</span>
                                    <span className="text-stone-200">{String(val)}</span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

                <button className="w-full py-1.5 rounded-lg border border-dashed border-stone-600 text-stone-400 text-xs hover:border-amber-500/50 hover:text-amber-400 transition-colors flex items-center justify-center gap-1.5"
                  onClick={() => setAddEmbeddedItemOpen(true)}
                  data-testid="add-embedded-item-button">
                  <Plus className="h-3 w-3" /> Add Item / Spell
                </button>
              </div>
            )}

            {addEmbeddedItemOpen && (
              <div className="px-2 pb-2">
                <div className="bg-stone-900 border border-stone-600 rounded-lg p-3 space-y-2">
                  <div className="text-xs font-medium text-stone-300">Select Template</div>
                  <div className="max-h-40 overflow-y-auto space-y-1">
                    {templates.map((t: any) => (
                      <button key={t.id}
                        className="w-full text-left px-2 py-1.5 rounded text-xs hover:bg-stone-800 text-stone-300 hover:text-stone-100 transition-colors"
                        onClick={() => addEmbeddedItem(t)}
                        data-testid={`add-template-${t.id}`}
                      >
                        <div className="font-medium">{t.name}</div>
                      </button>
                    ))}
                  </div>
                  <button className="text-xs text-stone-500 hover:text-stone-300" onClick={() => setAddEmbeddedItemOpen(false)}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  const renderMobileActorBody = () => {
    const linkedTemplate = templates.find((t: any) => t.id === selectedTemplateId);
    let mobileActorProperties: any[] = [];
    let mobileLayoutNodes: Record<string, any> = {};
    let mobileLayoutNodesList: any[] = [];
    if (linkedTemplate) {
      try {
        const td = migrateTemplateData(JSON.parse(linkedTemplate.data || '{}'));
        mobileLayoutNodes = td.layoutNodes || {};
        mobileLayoutNodesList = Object.values(mobileLayoutNodes).sort((a: any, b: any) => a.order - b.order);
        mobileActorProperties = Object.values(td.properties || {}).map((p: any) => ({
          ...p,
          parentId: p.parentId ?? null,
          label: p.metadata?.label || p.key,
          x: p.metadata?.uiConfig?.x ?? 10,
          y: p.metadata?.uiConfig?.y ?? 10,
          width: p.metadata?.uiConfig?.width ?? 200,
          height: p.metadata?.uiConfig?.height ?? 40,
          labelFontSize: p.metadata?.uiConfig?.labelFontSize ?? 11,
          valueFontSize: p.metadata?.uiConfig?.valueFontSize ?? 13,
          labelPosition: p.metadata?.uiConfig?.labelPosition ?? 'top',
          tooltip: p.metadata?.tooltip,
          style: p.metadata?.style,
          options: p.metadata?.options,
          calculationExpression: p.metadata?.calculationExpression,
          visibilityExpression: p.metadata?.visibilityExpression,
          rollFormula: p.metadata?.buttonConfig?.rollFormula,
          buttonLabel: p.metadata?.buttonConfig?.label,
          buttonColor: p.metadata?.buttonConfig?.color,
          successThreshold: p.metadata?.buttonConfig?.successThreshold,
          resourceCost: p.metadata?.buttonConfig?.resourceCost,
          maxUses: p.metadata?.buttonConfig?.maxUses,
          usesPerRest: p.metadata?.buttonConfig?.usesPerRest,
          targetingConfig: p.metadata?.buttonConfig?.targetingConfig,
        }));
      } catch {}
    }

    if (mobileLayoutNodesList.length === 0 && mobileActorProperties.length === 0) {
      return (
        <div className="text-stone-500 text-center italic border border-dashed border-stone-700 rounded-lg p-8 text-sm" data-testid="actor-no-properties-mobile">
          {selectedTemplateId ? 'No properties defined in template' : 'Assign a template to see properties'}
        </div>
      );
    }

    const renderMobileProperty = (prop: any): React.ReactNode => {
      if (prop.visibilityExpression && item.type === 'actor') {
        const ctx = getExpressionContext();
        const result = evaluateExpression(prop.visibilityExpression, ctx);
        if (!result.error && !result.value) {
          return null;
        }
      }

      const val = actorValues[prop.key] ?? prop.defaultValue ?? '';
      let displayVal = val;
      const hasFormula = !!(prop.calculationExpression && item.type === 'actor');
      if (hasFormula) {
        const ctx = getExpressionContext();
        const result = evaluateExpression(prop.calculationExpression, ctx);
        if (!result.error) {
          displayVal = result.value;
        }
      }
      const lfs = prop.labelFontSize ?? 11;
      const vfs = prop.valueFontSize ?? 13;
      const propStyle = getPropertyCssStyle(prop.style);
      const labelColor = prop.style?.labelColor || prop.style?.textColor || undefined;
      const valueColor = prop.style?.valueColor || prop.style?.textColor || undefined;
      const formulaBorder = hasFormula ? { borderColor: '#d97706', borderWidth: '1px', borderStyle: 'solid' } : {};

      if (prop.type === 'button' && item.type === 'actor') {
        const usesKey = `__uses_${prop.key}`;
        const currentUses = Number(actorValues[usesKey] || '0');
        const hasUses = prop.maxUses && prop.maxUses > 0;
        const usesRemaining = hasUses ? prop.maxUses - currentUses : null;
        const isDisabled = hasUses && currentUses >= prop.maxUses;

        return (
          <div key={prop.id} className="mb-2" data-testid={`actor-property-${prop.key}`} title={prop.tooltip}>
            <button
              onClick={() => !isDisabled && handleButtonRoll(prop)}
              disabled={isDisabled}
              className={`w-full py-2 rounded font-medium text-white transition-all ${isDisabled ? 'opacity-40 cursor-not-allowed' : 'hover:brightness-110 active:scale-95 cursor-pointer'}`}
              style={{ 
                backgroundColor: prop.buttonColor || '#d97706', 
                fontSize: `${vfs}px`,
                textShadow: '0 1px 2px rgba(0,0,0,0.3)'
              }}
              data-testid={`button-roll-${prop.key}`}
            >
              {prop.buttonLabel || prop.label || 'Roll'}
              {hasUses && (
                <span className="ml-1 opacity-70 text-[10px]">({usesRemaining}/{prop.maxUses})</span>
              )}
            </button>
          </div>
        );
      }

      if (prop.type === 'divider') {
        return (
          <div key={prop.id} className="my-2" data-testid={`actor-property-${prop.key}`}>
            <div className="w-full border-t-2" style={{ borderColor: prop.style?.textColor || '#57534e' }} />
          </div>
        );
      }

      if (prop.type === 'label') {
        let content = String(prop.defaultValue || val || '');
        content = content.replace(/\{\{(\w+(?:\.\w+)?)\}\}/g, (match: string, key: string) => {
          const ctx = getExpressionContext();
          const result = evaluateExpression(key, ctx);
          return result.error ? match : String(result.value);
        });

        return (
          <div
            key={prop.id}
            className="overflow-hidden"
            style={{ ...propStyle }}
            data-testid={`actor-property-mobile-${prop.key}`}
            title={prop.tooltip}
          >
            <div
              className="w-full"
              style={{ fontSize: `${vfs}px`, color: valueColor || '#e7e5e4' }}
              dangerouslySetInnerHTML={{ __html: content }}
            />
          </div>
        );
      }

      if (prop.type === 'textarea') {
        return (
          <div key={prop.id} className="space-y-1" style={propStyle} data-testid={`actor-property-mobile-${prop.key}`} title={prop.tooltip || prop.label}>
            <Label className="text-stone-400" style={{ fontSize: `${lfs}px`, ...(labelColor ? { color: labelColor } : {}) }}>{prop.label}</Label>
            <textarea
              value={hasFormula ? String(displayVal) : val}
              onChange={(e) => handleActorValueChange(prop.key, e.target.value)}
              readOnly={hasFormula}
              className={`bg-stone-800 border border-stone-700 text-stone-200 w-full resize-none rounded px-2 py-1 ${hasFormula ? 'cursor-default opacity-80' : ''}`}
              style={{ fontSize: `${vfs}px`, height: `${(prop.height ?? 80) - 20}px`, ...(valueColor ? { color: valueColor } : {}), ...formulaBorder }}
              data-testid={`textarea-actor-${prop.key}`}
            />
          </div>
        );
      }

      if (prop.type === 'pfp') {
        const pfpImage = val;
        return (
          <div key={prop.id} className="space-y-1" style={propStyle} data-testid={`actor-property-mobile-${prop.key}`} title={prop.tooltip || "Tap to change picture"}>
            <Label className="text-stone-400" style={{ fontSize: `${lfs}px`, ...(labelColor ? { color: labelColor } : {}) }}>{prop.label}</Label>
            <div className="relative w-20 h-20 overflow-hidden cursor-pointer group" onClick={() => setPfpEditorOpen(prop.key)}>
              {pfpImage ? (
                <img src={pfpImage as string} alt="Profile" className="w-full h-full object-cover rounded" />
              ) : (
                <div className="w-full h-full flex items-center justify-center bg-stone-800 rounded">
                  <svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-stone-500"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                </div>
              )}
              <div className="absolute inset-0 bg-black/40 opacity-0 group-hover:opacity-100 transition-opacity flex items-center justify-center rounded">
                <span className="text-white text-xs">Change</span>
              </div>
            </div>
          </div>
        );
      }

      if (prop.type === 'resource') {
        let resourceVal: any = val;
        try { if (typeof resourceVal === 'string') resourceVal = JSON.parse(resourceVal); } catch {}
        if (typeof resourceVal !== 'object' || resourceVal === null) resourceVal = { current: 0, max: 0 };
        const current = hasFormula ? Number(displayVal) : (resourceVal.current ?? 0);
        const max = resourceVal.max ?? 0;
        const barFillPercent = max > 0 ? Math.min(100, Math.max(0, (current / max) * 100)) : 0;
        const dynamicBarColor = getBarColor(current, max, prop);
        return (
          <div key={prop.id} className="space-y-1" style={propStyle} data-testid={`actor-property-mobile-${prop.key}`} title={prop.tooltip || prop.label}>
            <Label className="text-stone-400" style={{ fontSize: `${lfs}px`, ...(labelColor ? { color: labelColor } : {}) }}>
              {prop.label}
              {hasFormula && <span className="ml-1 text-amber-500 text-[8px] font-mono">fx</span>}
            </Label>
            <div className="flex items-center gap-1">
              <NumberInput value={current} readOnly={hasFormula} className={`bg-stone-800 border-stone-700 text-stone-200 h-8 flex-1 ${hasFormula ? 'cursor-default opacity-80' : ''}`} style={{ fontSize: `${vfs}px`, ...(valueColor ? { color: valueColor } : {}), ...formulaBorder }} data-testid={`input-actor-${prop.key}-current`} onChange={(v) => { let newCurrent = v ?? 0; if (!prop.allowOverMax && newCurrent > max) newCurrent = max; handleActorValueChange(prop.key, JSON.stringify({ current: newCurrent, max })); }} />
              <span className="text-stone-500 text-xs">/</span>
              <NumberInput value={max} className="bg-stone-800 border-stone-700 text-stone-200 h-8 flex-1" style={{ fontSize: `${vfs}px`, ...(valueColor ? { color: valueColor } : {}) }} data-testid={`input-actor-${prop.key}-max`} onChange={(v) => handleActorValueChange(prop.key, JSON.stringify({ current, max: v ?? 0 }))} />
            </div>
            {prop.showBar && (
              <div className="w-full h-1.5 bg-stone-700 rounded-full overflow-hidden" data-testid={`bar-actor-mobile-${prop.key}`}>
                <div className="h-full rounded-full transition-all duration-300" style={{ width: `${barFillPercent}%`, backgroundColor: dynamicBarColor }} />
              </div>
            )}
          </div>
        );
      }

      return (
        <div key={prop.id} className="space-y-1" style={propStyle} data-testid={`actor-property-mobile-${prop.key}`} title={prop.tooltip || prop.label}>
          <Label className="text-stone-400" style={{ fontSize: `${lfs}px`, ...(labelColor ? { color: labelColor } : {}) }}>
            {prop.label}
            {hasFormula && <span className="ml-1 text-amber-500 text-[8px] font-mono">fx</span>}
          </Label>
          {prop.type === 'text' && (
            <Input
              value={hasFormula ? String(displayVal) : val}
              onChange={(e) => handleActorValueChange(prop.key, e.target.value)}
              readOnly={hasFormula}
              className={`bg-stone-800 border-stone-700 text-stone-200 h-8 ${hasFormula ? 'cursor-default opacity-80' : ''}`}
              style={{ fontSize: `${vfs}px`, ...(valueColor ? { color: valueColor } : {}), ...formulaBorder }}
              data-testid={`input-actor-${prop.key}`}
            />
          )}
          {prop.type === 'number' && (
            <NumberInput
              integer={!prop.step || prop.step === 1} value={hasFormula ? Number(displayVal) : Number(val)}
              min={prop.min} max={prop.max} readOnly={hasFormula}
              className={`bg-stone-800 border-stone-700 text-stone-200 h-8 ${hasFormula ? 'cursor-default opacity-80' : ''}`}
              style={{ fontSize: `${vfs}px`, ...(valueColor ? { color: valueColor } : {}), ...formulaBorder }}
              data-testid={`input-actor-${prop.key}`}
              onChange={(v) => handleActorValueChange(prop.key, String(v ?? 0))}
            />
          )}
          {prop.type === 'boolean' && (
            <div className="flex items-center gap-2">
              <input
                type="checkbox"
                checked={String(val) === 'true'}
                onChange={(e) => handleActorValueChange(prop.key, e.target.checked ? 'true' : 'false')}
                className="h-4 w-4 accent-amber-600"
                data-testid={`checkbox-actor-${prop.key}`}
              />
            </div>
          )}
          {prop.type === 'list' && (
            <Select value={val || '__empty__'} onValueChange={(v) => handleActorValueChange(prop.key, v === '__empty__' ? '' : v)}>
              <SelectTrigger className="bg-stone-800 border-stone-700 text-stone-200 h-8" style={{ fontSize: `${vfs}px`, ...(valueColor ? { color: valueColor } : {}) }} data-testid={`select-actor-${prop.key}`}>
                <SelectValue placeholder="Select..." />
              </SelectTrigger>
              <SelectContent className="bg-stone-800 border-stone-700">
                <SelectItem value="__empty__" className="text-stone-400">None</SelectItem>
                {((prop.defaultValue || '').split(',').map((o: string) => o.trim()).filter(Boolean)).map((opt: string) => (
                  <SelectItem key={opt} value={opt} className="text-stone-200">{opt}</SelectItem>
                ))}
              </SelectContent>
            </Select>
          )}
        </div>
      );
    };

    const isMobileNodeVisible = (nodeId: string): boolean => {
      const node = mobileLayoutNodes[nodeId];
      if (!node) return false;
      if (node.parentId) {
        const parent = mobileLayoutNodes[node.parentId];
        if (!parent) return true;
        if (parent.type === 'tab') {
          const parentChildren = mobileLayoutNodesList.filter((n: any) => n.parentId === parent.id).sort((a: any, b: any) => a.order - b.order);
          const activeChildId = activeTabState[parent.id] || parent.behaviorConfig?.tabConfig?.activeTabId || parentChildren[0]?.id;
          if (node.id !== activeChildId) return false;
        }
        if (parent.type === 'panel') {
          const isPanelCollapsed = collapsedPanels[parent.id] ?? parent.behaviorConfig?.panelConfig?.defaultCollapsed ?? false;
          if (isPanelCollapsed) return false;
        }
        return isMobileNodeVisible(node.parentId);
      }
      return true;
    };

    const renderMobileLayoutNode = (node: any): React.ReactNode => {
      if (!isMobileNodeVisible(node.id)) return null;
      const nodeStyle = node.styleConfig ? getPropertyCssStyle(node.styleConfig) : {};
      const childNodes = mobileLayoutNodesList.filter((n: any) => n.parentId === node.id).sort((a: any, b: any) => a.order - b.order);
      const nodeProps = mobileActorProperties.filter((p: any) => p.parentId === node.id);

      if (node.type === 'section') {
        return (
          <div key={node.id} className="space-y-3" style={nodeStyle}>
            {nodeProps.map((prop: any) => renderMobileProperty(prop))}
            {childNodes.map((child: any) => renderMobileLayoutNode(child))}
          </div>
        );
      }

      if (node.type === 'stat_block') {
        return (
          <div key={node.id} className="rounded overflow-hidden mb-2 border border-amber-900/50" style={{ background: '#1a1412', ...nodeStyle }} data-testid={`mobile-stat-block-${node.id}`}>
            {node.name && <div className="px-3 py-1.5 border-b border-amber-900/30"><span className="text-xs text-amber-600 uppercase tracking-wider font-semibold">{node.name}</span></div>}
            <div className="grid grid-cols-1 gap-1 p-2">
              {nodeProps.map((prop: any) => {
                const val = actorValues[prop.key] ?? prop.defaultValue ?? '';
                let displayVal = val;
                const hasFormula = !!(prop.calculationExpression && item.type === 'actor');
                if (hasFormula) {
                  const ctx = getExpressionContext();
                  const result = evaluateExpression(prop.calculationExpression, ctx);
                  if (!result.error) displayVal = result.value;
                }
                if (prop.type === 'divider') {
                  return (
                    <div key={prop.id} className="my-1" data-testid={`actor-property-${prop.key}`}>
                      <div className="w-full border-t-2" style={{ borderColor: prop.style?.textColor || '#57534e' }} />
                    </div>
                  );
                }
                if (prop.type === 'resource') {
                  const rv = typeof displayVal === 'object' && displayVal !== null ? displayVal : { current: 0, max: 0 };
                  return (
                    <div key={prop.id} className="flex items-center justify-between px-2 py-1 bg-stone-800/50 rounded" data-testid={`actor-property-${prop.key}`}>
                      <span className="text-stone-400 text-xs truncate">{prop.label || prop.key}</span>
                      <span className="text-stone-200 text-sm font-medium">{rv.current}/{rv.max}</span>
                    </div>
                  );
                }
                if (prop.type === 'boolean') {
                  return (
                    <div key={prop.id} className="flex items-center justify-between px-2 py-1 bg-stone-800/50 rounded" data-testid={`actor-property-${prop.key}`}>
                      <span className="text-stone-400 text-xs truncate">{prop.label || prop.key}</span>
                      <input type="checkbox" checked={!!displayVal} onChange={(e) => handleActorValueChange(prop.key, String(e.target.checked))} className="h-3 w-3 accent-amber-600" />
                    </div>
                  );
                }
                return (
                  <div key={prop.id} className="flex items-center justify-between px-2 py-1 bg-stone-800/50 rounded" data-testid={`actor-property-${prop.key}`}>
                    <span className="text-stone-400 text-xs truncate">{prop.label || prop.key}</span>
                    <span className="text-stone-200 text-sm font-medium">{String(displayVal)}</span>
                  </div>
                );
              })}
            </div>
            {childNodes.map((child: any) => renderMobileLayoutNode(child))}
          </div>
        );
      }

      if (node.type === 'tab') {
        const activeChildId = activeTabState[node.id] || node.behaviorConfig?.tabConfig?.activeTabId || childNodes[0]?.id;
        const tabLayout = node.behaviorConfig?.tabConfig?.tabLayout || 'top';
        const tabIcons = node.behaviorConfig?.tabConfig?.tabIcons || {};
        const isVerticalTabs = tabLayout === 'left' || tabLayout === 'right';
        const tabButtonSize = node.behaviorConfig?.tabConfig?.tabButtonSize || 'medium';
        const tabSizeClass = tabButtonSize === 'small' ? 'px-2 py-0.5 text-[9px]' : tabButtonSize === 'large' ? 'px-4 py-2 text-xs' : 'px-3 py-1.5 text-xs';
        return (
          <div key={node.id} className="space-y-2" style={nodeStyle}>
            <div className={`flex ${tabLayout === 'right' ? 'flex-row-reverse' : tabLayout === 'left' ? 'flex-row' : 'flex-col'} gap-2`}>
              <div className={`flex ${isVerticalTabs ? 'flex-col min-w-[80px]' : 'flex-row flex-wrap'} gap-1`} data-testid={`mobile-tab-buttons-${node.id}`}>
                {childNodes.map((child: any) => (
                  <button
                    key={child.id}
                    className={`${tabSizeClass} rounded transition-colors ${isVerticalTabs ? 'text-left' : ''} ${activeChildId === child.id ? 'bg-amber-700 text-white' : 'bg-stone-700 text-stone-400 hover:bg-stone-600'}`}
                    onClick={() => setActiveTabState(prev => ({ ...prev, [node.id]: child.id }))}
                    data-testid={`mobile-tab-button-${child.id}`}
                  >
                    {tabIcons[child.id] ? (
                      <>
                        {tabIcons[child.id].type === 'image' ? (
                          <img src={tabIcons[child.id].value} alt={child.name} className="w-4 h-4 object-cover rounded" />
                        ) : (
                          <span>{tabIcons[child.id].value}</span>
                        )}
                        {tabIcons[child.id].showName && <span>{child.name}</span>}
                      </>
                    ) : (
                      child.name
                    )}
                  </button>
                ))}
              </div>
              <div className="flex-1">
                {childNodes.filter((c: any) => c.id === activeChildId).map((child: any) => renderMobileLayoutNode(child))}
              </div>
            </div>
          </div>
        );
      }

      if (node.type === 'panel') {
        const isCollapsible = node.behaviorConfig?.panelConfig?.collapsible;
        const isPanelCollapsed = collapsedPanels[node.id] ?? node.behaviorConfig?.panelConfig?.defaultCollapsed ?? false;
        return (
          <div key={node.id} className="space-y-2" style={nodeStyle}>
            {isCollapsible && (
              <button
                className="flex items-center gap-1 text-stone-400 hover:text-stone-200 transition-colors"
                onClick={() => setCollapsedPanels(prev => ({ ...prev, [node.id]: !isPanelCollapsed }))}
                data-testid={`mobile-toggle-panel-${node.id}`}
              >
                {isPanelCollapsed ? <ChevronRight className="h-3 w-3" /> : <ChevronDown className="h-3 w-3" />}
                <span className="text-xs uppercase tracking-wider">{node.name}</span>
              </button>
            )}
            {!isPanelCollapsed && (
              <div className="space-y-3">
                {nodeProps.map((prop: any) => renderMobileProperty(prop))}
                {childNodes.map((child: any) => renderMobileLayoutNode(child))}
              </div>
            )}
          </div>
        );
      }

      return (
        <div key={node.id} className="space-y-3" style={nodeStyle}>
          {nodeProps.map((prop: any) => renderMobileProperty(prop))}
          {childNodes.map((child: any) => renderMobileLayoutNode(child))}
        </div>
      );
    };

    const mobileRootNodes = mobileLayoutNodesList.filter((n: any) => n.parentId === null);
    const mobileCanvasRootProps = mobileActorProperties.filter((p: any) => p.parentId === null);

    return (
      <div className="space-y-3" data-testid="actor-properties-display-mobile">
        {mobileCanvasRootProps.map((prop: any) => renderMobileProperty(prop))}
        {mobileRootNodes.map((node: any) => renderMobileLayoutNode(node))}

        {item.type === 'actor' && (
          <div className="mt-3 border-t border-stone-700/50 pt-2">
            <div
              className="flex items-center justify-between px-2 py-2 cursor-pointer"
              onClick={() => setShowEmbeddedItems(!showEmbeddedItems)}
            >
              <div className="flex items-center gap-2 text-amber-400 text-sm font-medium">
                <Package className="h-4 w-4" />
                Items & Spells ({embeddedItems.length})
              </div>
              {showEmbeddedItems ? <ChevronDown className="h-4 w-4 text-stone-400" /> : <ChevronRight className="h-4 w-4 text-stone-400" />}
            </div>

            {showEmbeddedItems && (
              <div className="space-y-2 px-1">
                {embeddedItems.map(embItem => {
                  const embTemplate = templates.find((t: any) => t.id === embItem.templateId);
                  const embTemplateData = embTemplate ? (() => { try { return migrateTemplateData(JSON.parse(embTemplate.data || '{}')); } catch { return null; } })() : null;
                  if (!embTemplateData) return null;

                  const embProps = Object.values(embTemplateData.properties || {}).map((p: any) => ({
                    ...p,
                    label: p.metadata?.label || p.key,
                    rollFormula: p.metadata?.buttonConfig?.rollFormula,
                    buttonLabel: p.metadata?.buttonConfig?.label,
                    buttonColor: p.metadata?.buttonConfig?.color,
                    resourceCost: p.metadata?.buttonConfig?.resourceCost,
                    maxUses: p.metadata?.buttonConfig?.maxUses,
                    usesPerRest: p.metadata?.buttonConfig?.usesPerRest,
                    targetingConfig: p.metadata?.buttonConfig?.targetingConfig,
                  }));

                  const buttonProps = embProps.filter((p: any) => p.type === 'button');
                  const dataProps = embProps.filter((p: any) => p.type !== 'button' && p.type !== 'divider');
                  const isExpanded = expandedEmbeddedItems.has(embItem.id);

                  return (
                    <div key={embItem.id} className="bg-stone-800/40 border border-stone-700/40 rounded-lg overflow-hidden" data-testid={`mobile-embedded-item-${embItem.id}`}>
                      <div className="flex items-center gap-2 px-3 py-2 cursor-pointer"
                        onClick={() => toggleEmbeddedItem(embItem.id)}>
                        {isExpanded ? <ChevronDown className="h-4 w-4 text-stone-400" /> : <ChevronRight className="h-4 w-4 text-stone-400" />}
                        <span className="text-sm text-stone-200 flex-1 font-medium">{embItem.name}</span>
                        {embItem.quantity && embItem.quantity > 1 && (
                          <span className="text-xs text-stone-400">x{embItem.quantity}</span>
                        )}
                        <button className="p-1 text-stone-500 hover:text-red-400"
                          onClick={(e) => { e.stopPropagation(); removeEmbeddedItem(embItem.id); }}
                          data-testid={`mobile-remove-embedded-${embItem.id}`}>
                          <X className="h-4 w-4" />
                        </button>
                      </div>

                      {isExpanded && (
                        <div className="px-3 pb-3 space-y-2 border-t border-stone-700/30">
                          {buttonProps.length > 0 && (
                            <div className="flex flex-wrap gap-1.5 pt-2">
                              {buttonProps.map((bp: any) => {
                                const usesKey = `__uses_${bp.key}`;
                                const currentUses = Number(embItem.values[usesKey] || '0');
                                const maxUses = bp.maxUses || 0;
                                const isDisabled = maxUses > 0 && currentUses >= maxUses;
                                return (
                                  <button key={bp.key}
                                    className={`px-3 py-1.5 rounded text-sm font-medium transition-all ${isDisabled ? 'opacity-40 cursor-not-allowed' : 'hover:brightness-110'}`}
                                    style={{ backgroundColor: bp.buttonColor || '#d97706', color: '#fff' }}
                                    disabled={isDisabled}
                                    onClick={() => handleEmbeddedItemButtonRoll(embItem, bp, embTemplateData)}
                                    data-testid={`mobile-embedded-roll-${embItem.id}-${bp.key}`}
                                  >
                                    {bp.buttonLabel || bp.label || 'Roll'}
                                    {maxUses > 0 && <span className="ml-1 opacity-70">({maxUses - currentUses}/{maxUses})</span>}
                                  </button>
                                );
                              })}
                            </div>
                          )}

                          {dataProps.length > 0 && (
                            <div className="space-y-1 pt-1">
                              {dataProps.map((dp: any) => {
                                const val = embItem.values[dp.key] ?? dp.defaultValue ?? '';
                                return (
                                  <div key={dp.key} className="flex items-center justify-between text-sm px-1">
                                    <span className="text-stone-400">{dp.label}</span>
                                    <span className="text-stone-200">{String(val)}</span>
                                  </div>
                                );
                              })}
                            </div>
                          )}
                        </div>
                      )}
                    </div>
                  );
                })}

                <button className="w-full py-2 rounded-lg border border-dashed border-stone-600 text-stone-400 text-sm hover:border-amber-500/50 hover:text-amber-400 transition-colors flex items-center justify-center gap-2"
                  onClick={() => setAddEmbeddedItemOpen(true)}
                  data-testid="mobile-add-embedded-item-button">
                  <Plus className="h-4 w-4" /> Add Item / Spell
                </button>
              </div>
            )}

            {addEmbeddedItemOpen && (
              <div className="px-1 pb-2 mt-2">
                <div className="bg-stone-900 border border-stone-600 rounded-lg p-3 space-y-2">
                  <div className="text-sm font-medium text-stone-300">Select Template</div>
                  <div className="max-h-48 overflow-y-auto space-y-1">
                    {templates.map((t: any) => (
                      <button key={t.id}
                        className="w-full text-left px-3 py-2 rounded text-sm hover:bg-stone-800 text-stone-300 hover:text-stone-100 transition-colors"
                        onClick={() => addEmbeddedItem(t)}
                        data-testid={`mobile-add-template-${t.id}`}
                      >
                        <div className="font-medium">{t.name}</div>
                      </button>
                    ))}
                  </div>
                  <button className="text-sm text-stone-500 hover:text-stone-300" onClick={() => setAddEmbeddedItemOpen(false)}>Cancel</button>
                </div>
              </div>
            )}
          </div>
        )}
      </div>
    );
  };

  if (isMobile) {
    return (
      <div className="fixed inset-0 z-50 bg-stone-900 flex flex-col">
        <div className="flex items-center justify-between p-4 border-b border-stone-700">
          <div className="flex items-center gap-2">
            {item.type === 'actor' ? (
              <User className="h-5 w-5 text-amber-500" />
            ) : (
              <ScrollText className="h-5 w-5 text-amber-400" />
            )}
            <h2 className={`font-bold text-lg ${item.type === 'actor' ? 'text-amber-400' : 'text-amber-400'}`}>
              {item.name}
            </h2>
            <span className={`text-[10px] px-1.5 py-0.5 rounded ${item.type === 'actor' ? 'text-amber-500/60 bg-amber-900/20' : 'text-amber-400/60 bg-amber-900/20'}`}>
              {item.type === 'actor' ? 'Actor' : 'Template'}
            </span>
          </div>
          <div className="flex items-center gap-1">
            {item.type === 'actor' && (
              <div className="relative">
                <Button variant="ghost" size="icon" onClick={() => setShowRestMenu(!showRestMenu)} className={`text-stone-400 hover:text-white ${showRestMenu ? 'text-amber-400' : ''}`} data-testid="button-rest-menu-mobile">
                  <Coffee className="h-5 w-5" />
                </Button>
                {showRestMenu && (
                  <div className="absolute right-0 top-full mt-1 bg-stone-800 border border-stone-600 rounded-lg shadow-xl z-50 py-1 min-w-[120px]">
                    <button
                      onClick={() => handleRest('short')}
                      className="w-full text-left px-3 py-2 text-sm text-stone-200 hover:bg-stone-700 transition-colors"
                      data-testid="button-short-rest-mobile"
                    >
                      Short Rest
                    </button>
                    <button
                      onClick={() => handleRest('long')}
                      className="w-full text-left px-3 py-2 text-sm text-stone-200 hover:bg-stone-700 transition-colors"
                      data-testid="button-long-rest-mobile"
                    >
                      Long Rest
                    </button>
                  </div>
                )}
              </div>
            )}
            {item.type === 'actor' && role === 'gm' && (
              <Button variant="ghost" size="icon" onClick={() => setShowActorSettings(!showActorSettings)} className={`text-stone-400 hover:text-white ${showActorSettings ? 'text-amber-400' : ''}`} data-testid="button-actor-settings-mobile">
                <Settings className="h-5 w-5" />
              </Button>
            )}
            <Button variant="ghost" size="icon" onClick={() => setCollapsed(!collapsed)} className="text-stone-400 hover:text-white" data-testid="button-collapse-sheet-mobile">
              {collapsed ? <ChevronRight className="h-5 w-5 rotate-90" /> : <Minus className="h-5 w-5" />}
            </Button>
            <Button variant="ghost" size="icon" onClick={onClose} className="text-stone-400 hover:text-white" data-testid="button-close-sheet-mobile">
              <X className="h-5 w-5" />
            </Button>
          </div>
        </div>
        {!collapsed && showActorSettings && item.type === 'actor' && role === 'gm' && (
          <div className="px-4 py-3 border-b border-amber-800/30 bg-amber-900/10 space-y-2">
            <Label className="text-stone-400 text-sm">Template</Label>
            <Select value={selectedTemplateId || '__none__'} onValueChange={(v) => handleTemplateChange(v === '__none__' ? '' : v)}>
              <SelectTrigger className="bg-stone-800 border-stone-700 text-stone-200">
                <SelectValue placeholder="Select a template..." />
              </SelectTrigger>
              <SelectContent className="bg-stone-800 border-stone-700 z-[10000]">
                <SelectItem value="__none__" className="text-stone-400">No template</SelectItem>
                {templates.map((t: any) => (
                  <SelectItem key={t.id} value={t.id} className="text-stone-200">
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}
        {!collapsed && <div className="flex-1 overflow-y-auto p-4 custom-scrollbar">
          {item.type === 'actor' ? renderMobileActorBody() : renderSheetBody()}
        </div>}
      </div>
    );
  }

  const resizeHandleProps = (direction: string) => ({
    onPointerDown: (e: React.PointerEvent) => handleResizePointerDown(e, direction),
    onPointerMove: handleResizePointerMove,
    onPointerUp: handleResizePointerUp,
  });

  const edgeCls = "absolute bg-transparent hover:bg-amber-500/20 transition-colors z-10";

  return (
    <div
      className="fixed pointer-events-auto"
      data-panel-key={panelKey}
      style={{ left: `${position.x}px`, top: `${position.y}px`, width: `${size.width}px`, height: collapsed ? 'auto' : `${size.height}px`, zIndex }}
      onMouseDown={onBringToFront}
    >
      <div className={`bg-stone-900/95 border rounded-xl shadow-2xl backdrop-blur-sm overflow-hidden flex flex-col h-full ${item.type === 'actor' ? 'border-amber-800/50' : 'border-amber-800/50'}`}>
        <div 
          className={`flex items-center justify-between px-3 py-2 cursor-move select-none shrink-0 ${item.type === 'actor' ? 'bg-amber-900/30 border-b border-amber-800/30' : 'bg-amber-900/30 border-b border-amber-800/30'}`}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onDoubleClick={() => setCollapsed(!collapsed)}
        >
          <div className="flex items-center gap-2 min-w-0">
            {item.type === 'actor' ? (
              <User className="h-4 w-4 text-amber-500 shrink-0" />
            ) : (
              <ScrollText className="h-4 w-4 text-amber-400 shrink-0" />
            )}
            <span className={`font-medium text-sm truncate ${item.type === 'actor' ? 'text-amber-300' : 'text-amber-300'}`}>
              {item.type === 'actor' ? (actorValues.name || item.name) : item.name}
            </span>
            <span className={`text-[10px] px-1.5 py-0.5 rounded shrink-0 ${item.type === 'actor' ? 'text-amber-500/60 bg-amber-900/20' : 'text-amber-400/60 bg-amber-900/20'}`}>
              {item.type === 'actor' ? 'Actor' : 'Template'}
            </span>
          </div>
          <div className="flex items-center gap-1 shrink-0">
            {item.type === 'actor' && (
              <div className="relative">
                <Button 
                  variant="ghost" 
                  size="icon" 
                  onClick={() => setShowRestMenu(!showRestMenu)} 
                  className={`h-6 w-6 text-stone-400 hover:text-white ${showRestMenu ? 'text-amber-400' : ''}`}
                  data-testid="button-rest-menu"
                >
                  <Coffee className="h-3.5 w-3.5" />
                </Button>
                {showRestMenu && (
                  <div className="absolute right-0 top-full mt-1 bg-stone-800 border border-stone-600 rounded-lg shadow-xl z-50 py-1 min-w-[120px]">
                    <button
                      onClick={() => handleRest('short')}
                      className="w-full text-left px-3 py-1.5 text-xs text-stone-200 hover:bg-stone-700 transition-colors"
                      data-testid="button-short-rest"
                    >
                      Short Rest
                    </button>
                    <button
                      onClick={() => handleRest('long')}
                      className="w-full text-left px-3 py-1.5 text-xs text-stone-200 hover:bg-stone-700 transition-colors"
                      data-testid="button-long-rest"
                    >
                      Long Rest
                    </button>
                  </div>
                )}
              </div>
            )}
            {item.type === 'actor' && role === 'gm' && (
              <Button 
                variant="ghost" 
                size="icon" 
                onClick={() => setShowActorSettings(!showActorSettings)} 
                className={`h-6 w-6 text-stone-400 hover:text-white ${showActorSettings ? 'text-amber-400' : ''}`}
                data-testid="button-actor-settings"
              >
                <Settings className="h-3.5 w-3.5" />
              </Button>
            )}
            {item.type === 'template' && role === 'gm' && (
              <Button 
                variant="ghost" 
                size="icon" 
                onClick={() => setShowTemplateSettings(!showTemplateSettings)} 
                className={`h-6 w-6 text-stone-400 hover:text-white ${showTemplateSettings ? 'text-amber-400' : ''}`}
                data-testid="button-template-settings"
              >
                <Settings className="h-3.5 w-3.5" />
              </Button>
            )}
            <Button 
              variant="ghost" 
              size="icon" 
              onClick={() => setCollapsed(!collapsed)} 
              className="h-6 w-6 text-stone-400 hover:text-white"
              data-testid="button-collapse-sheet"
            >
              {collapsed ? <ChevronRight className="h-3.5 w-3.5 rotate-90" /> : <Minus className="h-3.5 w-3.5" />}
            </Button>
            <Button 
              variant="ghost" 
              size="icon" 
              onClick={onClose} 
              className="h-6 w-6 text-stone-400 hover:text-white"
              data-testid="button-close-sheet"
            >
              <X className="h-3.5 w-3.5" />
            </Button>
          </div>
        </div>

        {!collapsed && showActorSettings && item.type === 'actor' && role === 'gm' && (
          <div className="px-4 py-3 border-b border-amber-800/30 bg-amber-900/10 space-y-2">
            <Label className="text-stone-400 text-sm">Template</Label>
            <Select value={selectedTemplateId || '__none__'} onValueChange={(v) => handleTemplateChange(v === '__none__' ? '' : v)}>
              <SelectTrigger className="bg-stone-800 border-stone-700 text-stone-200 h-9">
                <SelectValue placeholder="Select a template..." />
              </SelectTrigger>
              <SelectContent className="bg-stone-800 border-stone-700 z-[10000]">
                <SelectItem value="__none__" className="text-stone-400">No template</SelectItem>
                {templates.map((t: any) => (
                  <SelectItem key={t.id} value={t.id} className="text-stone-200">
                    {t.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        )}

        {!collapsed && showTemplateSettings && item.type === 'template' && role === 'gm' && (() => {
          const currentSettings = settings;
          const saveTemplateSettings = (newSettings: any) => {
            const currentData = { ...templateData, settings: newSettings, properties: templateData.properties || {} };
            updateTemplateMutationSheet.mutate({ data: JSON.stringify(currentData) });
            toast({ title: "Template settings saved" });
          };
          return (
            <div className="px-4 py-3 border-b border-amber-800/30 bg-amber-900/10 space-y-2" data-testid="template-settings-panel">
              <div className="space-y-1.5">
                <Label className="text-stone-400 text-xs">Default Width (280-900)</Label>
                <Input
                  type="number"
                  min={280}
                  max={900}
                  defaultValue={currentSettings.defaultWidth || 450}
                  onBlur={(e) => {
                    const v = Math.min(900, Math.max(280, parseInt(e.target.value) || 400));
                    saveTemplateSettings({ ...currentSettings, defaultWidth: v, defaultHeight: currentSettings.defaultHeight || 550, allowResize: currentSettings.allowResize !== false });
                  }}
                  className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs"
                  data-testid="input-template-default-width"
                />
              </div>
              <div className="space-y-1.5">
                <Label className="text-stone-400 text-xs">Default Height (200-800)</Label>
                <Input
                  type="number"
                  min={200}
                  max={800}
                  defaultValue={currentSettings.defaultHeight || 550}
                  onBlur={(e) => {
                    const v = Math.min(800, Math.max(200, parseInt(e.target.value) || 450));
                    saveTemplateSettings({ ...currentSettings, defaultWidth: currentSettings.defaultWidth || 450, defaultHeight: v, allowResize: currentSettings.allowResize !== false });
                  }}
                  className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs"
                  data-testid="input-template-default-height"
                />
              </div>
              <div className="flex items-center gap-2">
                <input
                  type="checkbox"
                  defaultChecked={currentSettings.allowResize !== false}
                  onChange={(e) => {
                    saveTemplateSettings({ ...currentSettings, defaultWidth: currentSettings.defaultWidth || 450, defaultHeight: currentSettings.defaultHeight || 550, allowResize: e.target.checked });
                  }}
                  className="h-4 w-4 accent-amber-600"
                  data-testid="checkbox-template-allow-resize"
                />
                <Label className="text-stone-400 text-xs">Allow resize</Label>
              </div>
            </div>
          );
        })()}
        
        {!collapsed && (
          <div className="p-4 flex-1 overflow-y-auto custom-scrollbar">
            {renderSheetBody()}
          </div>
        )}
      </div>

      {!collapsed && settings.allowResize !== false && (
        <>
          <div className={`${edgeCls} top-0 left-2 right-2 h-1 cursor-n-resize`} {...resizeHandleProps('n')} />
          <div className={`${edgeCls} bottom-0 left-2 right-2 h-1 cursor-s-resize`} {...resizeHandleProps('s')} />
          <div className={`${edgeCls} left-0 top-2 bottom-2 w-1 cursor-w-resize`} {...resizeHandleProps('w')} />
          <div className={`${edgeCls} right-0 top-2 bottom-2 w-1 cursor-e-resize`} {...resizeHandleProps('e')} />
          <div className={`${edgeCls} top-0 left-0 w-3 h-3 cursor-nw-resize`} {...resizeHandleProps('nw')} />
          <div className={`${edgeCls} top-0 right-0 w-3 h-3 cursor-ne-resize`} {...resizeHandleProps('ne')} />
          <div className={`${edgeCls} bottom-0 left-0 w-3 h-3 cursor-sw-resize`} {...resizeHandleProps('sw')} />
          <div className={`${edgeCls} bottom-0 right-0 w-3 h-3 cursor-se-resize`} {...resizeHandleProps('se')} data-testid="resize-handle-se" />
        </>
      )}

      {propContextMenu && item.type === 'template' && createPortal(
        <div
          className="fixed inset-0 z-[9998]"
          onClick={() => setPropContextMenu(null)}
          onContextMenu={(e) => { e.preventDefault(); setPropContextMenu(null); }}
        >
          <div
            className="fixed bg-stone-900 border border-amber-700/60 rounded-lg shadow-2xl shadow-black/50 py-1 min-w-[160px]"
            style={{ left: propContextMenu.x, top: propContextMenu.y }}
            onClick={(e) => e.stopPropagation()}
            data-testid="property-context-menu"
          >
            <button
              className="w-full px-3 py-1.5 text-left text-xs text-stone-200 hover:bg-amber-800/30 flex items-center gap-2"
              onClick={() => {
                handleDuplicateProperty(propContextMenu.propId);
                setPropContextMenu(null);
              }}
              data-testid="context-menu-duplicate"
            >
              <Copy className="h-3 w-3 text-amber-400" /> Duplicate Property
            </button>
            <button
              className="w-full px-3 py-1.5 text-left text-xs text-red-400 hover:bg-red-900/20 flex items-center gap-2"
              onClick={() => {
                handleDeleteProperty(propContextMenu.propId);
                setPropContextMenu(null);
              }}
              data-testid="context-menu-delete"
            >
              <Trash2 className="h-3 w-3" /> Delete Property
            </button>
          </div>
        </div>,
        document.body
      )}

      {propSettingsOpen && selectedProperty && item.type === 'template' && createPortal(
        <div
          className="fixed z-[9999]"
          style={{ left: propSettingsPanelPos.x, top: propSettingsPanelPos.y, width: propSettingsPanelSize.width, height: propSettingsPanelSize.height }}
          data-testid="floating-property-settings"
        >
          <div className="w-full h-full bg-stone-900 border border-amber-700/60 rounded-lg shadow-2xl shadow-black/50 flex flex-col overflow-hidden relative">
            <div
              className="flex items-center justify-between px-3 py-2 bg-stone-800 border-b border-amber-800/40 cursor-grab active:cursor-grabbing shrink-0"
              onPointerDown={handleSettingsDragDown}
              onPointerMove={handleSettingsDragMove}
              onPointerUp={handleSettingsDragUp}
            >
              <span className="text-xs font-medium text-amber-300">Property Settings</span>
              <Button variant="ghost" size="icon" onClick={() => { setPropSettingsOpen(false); setSelectedPropertyId(null); }} className="h-5 w-5 text-stone-500 hover:text-white" data-testid="button-close-property-settings">
                <X className="h-3 w-3" />
              </Button>
            </div>

            <div className="flex-1 overflow-y-auto p-3 space-y-3">
              <div className="space-y-1">
                <Label className="text-stone-500 text-[10px]">Name</Label>
                <Input
                  value={selectedProperty.label}
                  onChange={(e) => updatePropertyLayout(selectedProperty.id, { label: e.target.value })}
                  className="bg-stone-800 border-stone-600 text-stone-200 h-7 text-xs"
                  data-testid="input-prop-name"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-stone-500 text-[10px]">Key</Label>
                <Input
                  value={selectedProperty.key}
                  onChange={(e) => {
                    const newKey = e.target.value.replace(/[^a-zA-Z0-9]/g, '');
                    if (newKey && properties.some((p: any) => p.id !== selectedProperty.id && p.key === newKey)) {
                      return;
                    }
                    updatePropertyLayout(selectedProperty.id, { key: newKey });
                  }}
                  className="bg-stone-800 border-stone-600 text-stone-200 h-7 text-xs font-mono"
                  data-testid="input-prop-key"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-stone-500 text-[10px]">Type</Label>
                <Select
                  value={selectedProperty.type}
                  onValueChange={(v) => updatePropertyLayout(selectedProperty.id, { type: v })}
                >
                  <SelectTrigger className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs" data-testid="select-prop-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-stone-800 border-stone-700">
                    <SelectItem value="text">Text</SelectItem>
                    <SelectItem value="number">Number</SelectItem>
                    <SelectItem value="boolean">Boolean (Checkbox)</SelectItem>
                    <SelectItem value="list">List (Select)</SelectItem>
                    <SelectItem value="resource">Resource (Current/Max)</SelectItem>
                    <SelectItem value="textarea">Text Field (Multi-line)</SelectItem>
                    <SelectItem value="pfp">Profile Picture</SelectItem>
                    <SelectItem value="label">Label (Rich Text)</SelectItem>
                    <SelectItem value="button">Button (Action/Roll)</SelectItem>
                    <SelectItem value="divider">Divider (Separator)</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="grid grid-cols-2 gap-2">
                <div className="space-y-1">
                  <Label className="text-stone-500 text-[10px]">X</Label>
                  <NumberInput
                    value={selectedProperty.x ?? 10} fallback={10}
                    onChange={(v) => updatePropertyLayout(selectedProperty.id, { x: Math.max(0, v ?? 0) })}
                    className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs"
                    data-testid={`input-prop-x-${selectedProperty.key}`}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-stone-500 text-[10px]">Y</Label>
                  <NumberInput
                    value={selectedProperty.y ?? 10} fallback={10}
                    onChange={(v) => updatePropertyLayout(selectedProperty.id, { y: Math.max(0, v ?? 0) })}
                    className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs"
                    data-testid={`input-prop-y-${selectedProperty.key}`}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-stone-500 text-[10px]">Width</Label>
                  <NumberInput
                    value={selectedProperty.width ?? 200} fallback={200}
                    onChange={(v) => updatePropertyLayout(selectedProperty.id, { width: Math.max(60, v ?? 60) })}
                    className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs"
                    data-testid={`input-prop-width-${selectedProperty.key}`}
                  />
                </div>
                <div className="space-y-1">
                  <Label className="text-stone-500 text-[10px]">Height</Label>
                  <NumberInput
                    value={selectedProperty.height ?? 40} fallback={40}
                    onChange={(v) => updatePropertyLayout(selectedProperty.id, { height: Math.max(20, v ?? 20) })}
                    className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs"
                    data-testid={`input-prop-height-${selectedProperty.key}`}
                  />
                </div>
                {selectedProperty.type !== 'boolean' && selectedProperty.type !== 'label' && selectedProperty.type !== 'divider' && (
                  <div className="space-y-1">
                    <Label className="text-stone-500 text-[10px]">Label Font</Label>
                    <NumberInput
                      min={8} max={24} value={selectedProperty.labelFontSize ?? 11} fallback={11}
                      onChange={(v) => updatePropertyLayout(selectedProperty.id, { labelFontSize: Math.min(24, Math.max(8, v ?? 11)) })}
                      className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs"
                      data-testid={`input-prop-labelfont-${selectedProperty.key}`}
                    />
                  </div>
                )}
                {selectedProperty.type !== 'boolean' && selectedProperty.type !== 'divider' && (
                  <div className="space-y-1">
                    <Label className="text-stone-500 text-[10px]">Value Font</Label>
                    <NumberInput
                      min={8} max={24} value={selectedProperty.valueFontSize ?? 13} fallback={13}
                      onChange={(v) => updatePropertyLayout(selectedProperty.id, { valueFontSize: Math.min(24, Math.max(8, v ?? 13)) })}
                      className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs"
                      data-testid={`input-prop-valuefont-${selectedProperty.key}`}
                    />
                  </div>
                )}
              </div>

              <div className="space-y-1">
                <Label className="text-stone-500 text-[10px]">Label Position</Label>
                <Select
                  value={selectedProperty.labelPosition || 'top'}
                  onValueChange={(v) => updatePropertyLayout(selectedProperty.id, { labelPosition: v })}
                >
                  <SelectTrigger className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs" data-testid={`select-prop-labelpos-${selectedProperty.key}`}>
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-stone-800 border-stone-700">
                    <SelectItem value="top" className="text-stone-200">Top</SelectItem>
                    <SelectItem value="left" className="text-stone-200">Left</SelectItem>
                    <SelectItem value="hidden" className="text-stone-200">Hidden</SelectItem>
                  </SelectContent>
                </Select>
              </div>

              <div className="space-y-1">
                <Label className="text-stone-500 text-[10px]">Tooltip</Label>
                <Input
                  value={selectedProperty.tooltip || ''}
                  onChange={(e) => updatePropertyLayout(selectedProperty.id, { tooltip: e.target.value })}
                  placeholder="Hover description..."
                  className="bg-stone-800 border-stone-600 text-stone-200 h-7 text-xs"
                  data-testid="input-prop-tooltip"
                />
              </div>

              <div className="space-y-1">
                <Label className="text-stone-500 text-[10px]">Default Value{selectedProperty.type === 'list' ? ' (comma-separated options)' : ''}</Label>
                {selectedProperty.type === 'label' ? (
                  <>
                    <Textarea
                      value={selectedProperty.defaultValue || ''}
                      onChange={(e) => updatePropertyLayout(selectedProperty.id, { defaultValue: e.target.value })}
                      placeholder="Enter rich text content. Use {{key}} for property references"
                      className="bg-stone-800 border-stone-600 text-stone-200 text-xs min-h-[60px]"
                      data-testid="input-prop-default"
                    />
                    <p className="text-stone-600 text-[9px]">Supports HTML and {"{{propertyKey}}"} references</p>
                  </>
                ) : (
                  <Input
                    value={selectedProperty.defaultValue || ''}
                    onChange={(e) => updatePropertyLayout(selectedProperty.id, { defaultValue: e.target.value })}
                    placeholder={selectedProperty.type === 'list' ? 'Option 1, Option 2, Option 3' : 'Default value...'}
                    className="bg-stone-800 border-stone-600 text-stone-200 h-7 text-xs"
                    data-testid="input-prop-default"
                  />
                )}
              </div>

              <div className="space-y-1">
                <Label className="text-stone-500 text-[10px]">Parent</Label>
                <Select
                  value={selectedProperty.parentId || '__canvas_root__'}
                  onValueChange={(v) => updatePropertyLayout(selectedProperty.id, { parentId: v === '__canvas_root__' ? null : v })}
                >
                  <SelectTrigger className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs" data-testid="select-prop-parent">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-stone-800 border-stone-700">
                    <SelectItem value="__canvas_root__" className="text-stone-400">Canvas Root (none)</SelectItem>
                    {layoutNodesList.map((n: any) => (
                      <SelectItem key={n.id} value={n.id} className="text-stone-200">
                        {n.name} ({n.type})
                      </SelectItem>
                    ))}
                  </SelectContent>
                </Select>
              </div>

              {selectedProperty.type === 'text' && (
                <div className="space-y-1">
                  <Label className="text-stone-500 text-[10px]">Placeholder</Label>
                  <Input
                    value={selectedProperty.placeholder || ''}
                    onChange={(e) => updatePropertyLayout(selectedProperty.id, { placeholder: e.target.value })}
                    placeholder="Enter placeholder text..."
                    className="bg-stone-800 border-stone-600 text-stone-200 h-7 text-xs"
                    data-testid="input-prop-placeholder"
                  />
                </div>
              )}

              {selectedProperty.type === 'textarea' && (
                <div className="space-y-1">
                  <Label className="text-stone-500 text-[10px]">Placeholder</Label>
                  <Input
                    value={selectedProperty.placeholder || ''}
                    onChange={(e) => updatePropertyLayout(selectedProperty.id, { placeholder: e.target.value })}
                    placeholder="Enter placeholder text..."
                    className="bg-stone-800 border-stone-600 text-stone-200 h-7 text-xs"
                    data-testid="input-prop-textarea-placeholder"
                  />
                </div>
              )}

              {selectedProperty.type === 'number' && (
                <div className="space-y-2">
                  <div className="grid grid-cols-3 gap-2">
                    <div className="space-y-1">
                      <Label className="text-stone-500 text-[10px]">Min</Label>
                      <NumberInput
                        optional value={selectedProperty.min ?? undefined}
                        onChange={(v) => updatePropertyLayout(selectedProperty.id, { min: v ?? undefined })}
                        className="bg-stone-800 border-stone-600 text-stone-200 h-7 text-xs"
                        data-testid="input-prop-min"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-stone-500 text-[10px]">Max</Label>
                      <NumberInput
                        optional value={selectedProperty.max ?? undefined}
                        onChange={(v) => updatePropertyLayout(selectedProperty.id, { max: v ?? undefined })}
                        className="bg-stone-800 border-stone-600 text-stone-200 h-7 text-xs"
                        data-testid="input-prop-max"
                      />
                    </div>
                    <div className="space-y-1">
                      <Label className="text-stone-500 text-[10px]">Step</Label>
                      <NumberInput
                        integer={false} value={selectedProperty.step ?? 1} fallback={1}
                        onChange={(v) => updatePropertyLayout(selectedProperty.id, { step: v ?? 1 })}
                        className="bg-stone-800 border-stone-600 text-stone-200 h-7 text-xs"
                        data-testid="input-prop-step"
                      />
                    </div>
                  </div>
                </div>
              )}

              {selectedProperty.type === 'resource' && (
                <div className="space-y-2">
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedProperty.showBar ?? false}
                      onChange={(e) => updatePropertyLayout(selectedProperty.id, { showBar: e.target.checked })}
                      className="h-3 w-3 accent-amber-600"
                      data-testid="checkbox-prop-showbar"
                    />
                    <Label className="text-stone-500 text-[10px]">Show Progress Bar</Label>
                  </div>
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedProperty.allowOverMax ?? false}
                      onChange={(e) => updatePropertyLayout(selectedProperty.id, { allowOverMax: e.target.checked })}
                      className="h-3 w-3 accent-amber-600"
                      data-testid="checkbox-prop-allowovermax"
                    />
                    <Label className="text-stone-500 text-[10px]">Allow Current to Exceed Max</Label>
                  </div>
                  {selectedProperty.showBar && (
                    <div className="space-y-1">
                      <Label className="text-stone-500 text-[10px]">Bar Color</Label>
                      <input
                        type="color"
                        value={selectedProperty.barColor || '#d97706'}
                        onChange={(e) => updatePropertyLayout(selectedProperty.id, { barColor: e.target.value })}
                        className="w-7 h-7 rounded border border-stone-700 bg-stone-800 cursor-pointer p-0"
                        data-testid="input-prop-barcolor"
                      />
                    </div>
                  )}
                  <div className="flex items-center gap-2">
                    <input
                      type="checkbox"
                      checked={selectedProperty.useGradient ?? false}
                      onChange={(e) => updatePropertyLayout(selectedProperty.id, { useGradient: e.target.checked })}
                      className="h-3 w-3 accent-amber-600"
                      data-testid="checkbox-prop-usegradient"
                    />
                    <Label className="text-stone-500 text-[10px]">Gradient Color (Low → High)</Label>
                  </div>
                  {selectedProperty.showBar && (
                    <div className="space-y-2">
                      <div className="flex items-center justify-between">
                        <Label className="text-stone-500 text-[10px]">Color Thresholds</Label>
                        <button
                          type="button"
                          onClick={() => {
                            const current = selectedProperty.colorThresholds || [];
                            updatePropertyLayout(selectedProperty.id, { colorThresholds: [...current, { percent: 50, color: '#f59e0b' }] });
                          }}
                          className="text-[9px] text-amber-400 hover:text-amber-300 px-1"
                          data-testid="button-add-threshold"
                        >
                          + Add Threshold
                        </button>
                      </div>
                      {!(selectedProperty.colorThresholds?.length) && (
                        <button
                          type="button"
                          onClick={() => {
                            updatePropertyLayout(selectedProperty.id, { colorThresholds: [{ percent: 25, color: '#ef4444' }, { percent: 50, color: '#f59e0b' }, { percent: 75, color: '#22c55e' }] });
                          }}
                          className="text-[9px] text-stone-500 hover:text-stone-400 underline"
                          data-testid="button-default-thresholds"
                        >
                          Use defaults (25% red, 50% yellow, 75% green)
                        </button>
                      )}
                      {(selectedProperty.colorThresholds || []).map((th: any, idx: number) => (
                        <div key={idx} className="flex items-center gap-1">
                          <NumberInput
                            min={0} max={100} value={th.percent} fallback={0}
                            onChange={(v) => {
                              const updated = [...(selectedProperty.colorThresholds || [])];
                              updated[idx] = { ...updated[idx], percent: v ?? 0 };
                              updatePropertyLayout(selectedProperty.id, { colorThresholds: updated });
                            }}
                            className="bg-stone-900 border border-stone-600 text-stone-200 h-6 w-14 text-[10px] rounded px-1"
                            data-testid={`input-threshold-percent-${idx}`}
                          />
                          <span className="text-stone-500 text-[9px]">%</span>
                          <input
                            type="color"
                            value={th.color}
                            onChange={(e) => {
                              const updated = [...(selectedProperty.colorThresholds || [])];
                              updated[idx] = { ...updated[idx], color: e.target.value };
                              updatePropertyLayout(selectedProperty.id, { colorThresholds: updated });
                            }}
                            className="w-6 h-6 rounded border border-stone-700 bg-stone-800 cursor-pointer p-0"
                            data-testid={`input-threshold-color-${idx}`}
                          />
                          <button
                            type="button"
                            onClick={() => {
                              const updated = (selectedProperty.colorThresholds || []).filter((_: any, i: number) => i !== idx);
                              updatePropertyLayout(selectedProperty.id, { colorThresholds: updated });
                            }}
                            className="text-red-400 hover:text-red-300 text-xs ml-1"
                            data-testid={`button-delete-threshold-${idx}`}
                          >
                            <X className="h-3 w-3" />
                          </button>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}

              {selectedProperty.type === 'list' && (
                <div className="space-y-1">
                  <p className="text-stone-600 text-[9px]">Use the Default Value field to define options (separate with commas)</p>
                </div>
              )}

              {selectedProperty.type === 'button' && (
                <>
                  <div className="space-y-1">
                    <Label className="text-stone-500 text-[10px]">Roll Formula</Label>
                    <Input
                      value={selectedProperty.rollFormula || ''}
                      onChange={(e) => updatePropertyLayout(selectedProperty.id, { rollFormula: e.target.value })}
                      placeholder="e.g. 1d20+{{strength_mod}}"
                      className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs font-mono"
                      data-testid="input-prop-rollformula"
                    />
                    <span className="text-stone-600 text-[9px]">Use {"{{key}}"} to reference property values</span>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-stone-500 text-[10px]">Button Label</Label>
                    <Input
                      value={selectedProperty.buttonLabel || ''}
                      onChange={(e) => updatePropertyLayout(selectedProperty.id, { buttonLabel: e.target.value })}
                      placeholder="Roll Attack"
                      className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs"
                      data-testid="input-prop-buttonlabel"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-stone-500 text-[10px]">Button Color</Label>
                    <div className="flex gap-2">
                      <input
                        type="color"
                        value={selectedProperty.buttonColor || '#d97706'}
                        onChange={(e) => updatePropertyLayout(selectedProperty.id, { buttonColor: e.target.value })}
                        className="h-7 w-10 bg-stone-900 border border-stone-600 rounded cursor-pointer"
                        data-testid="input-prop-buttoncolor"
                      />
                      <Input
                        value={selectedProperty.buttonColor || '#d97706'}
                        onChange={(e) => updatePropertyLayout(selectedProperty.id, { buttonColor: e.target.value })}
                        className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs font-mono flex-1"
                      />
                    </div>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-stone-500 text-[10px]">Resource Cost</Label>
                    <div className="flex gap-2">
                      <Input
                        value={selectedProperty.resourceCost?.propertyKey || ''}
                        onChange={(e) => updatePropertyLayout(selectedProperty.id, { 
                          resourceCost: { ...(selectedProperty.resourceCost || {}), propertyKey: e.target.value, amount: selectedProperty.resourceCost?.amount || 1 }
                        })}
                        placeholder="property key"
                        className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs font-mono flex-1"
                        data-testid="input-prop-resourcecost-key"
                      />
                      <NumberInput
                        value={selectedProperty.resourceCost?.amount || 0} fallback={0}
                        onChange={(v) => updatePropertyLayout(selectedProperty.id, { 
                          resourceCost: { ...(selectedProperty.resourceCost || {}), propertyKey: selectedProperty.resourceCost?.propertyKey || '', amount: v ?? 0 }
                        })}
                        className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs w-16"
                        data-testid="input-prop-resourcecost-amount"
                      />
                    </div>
                    <span className="text-stone-600 text-[9px]">Deducts from a resource property each use</span>
                  </div>
                  <div className="space-y-1">
                    <Label className="text-stone-500 text-[10px]">Max Uses</Label>
                    <div className="flex gap-2 items-center">
                      <NumberInput
                        value={selectedProperty.maxUses || 0} fallback={0}
                        onChange={(v) => updatePropertyLayout(selectedProperty.id, { maxUses: v ?? 0 })}
                        className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs flex-1"
                        data-testid="input-prop-maxuses"
                      />
                      <Select 
                        value={selectedProperty.usesPerRest || 'none'} 
                        onValueChange={(v) => updatePropertyLayout(selectedProperty.id, { usesPerRest: v })}
                      >
                        <SelectTrigger className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs w-24" data-testid="select-prop-usesperest">
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent className="bg-stone-800 border-stone-600">
                          <SelectItem value="none">No Reset</SelectItem>
                          <SelectItem value="short">Short Rest</SelectItem>
                          <SelectItem value="long">Long Rest</SelectItem>
                        </SelectContent>
                      </Select>
                    </div>
                    <span className="text-stone-600 text-[9px]">Limit uses, optionally reset on rest</span>
                  </div>
                  <div className="space-y-2 pt-2 border-t border-stone-700/50">
                    <div className="text-xs text-stone-400 font-medium">Targeting</div>
                    <select
                      className="w-full bg-stone-800 border border-stone-700 rounded text-xs p-1.5 text-stone-200"
                      value={selectedProperty?.metadata?.buttonConfig?.targetingConfig?.type || 'none'}
                      onChange={(e) => {
                        const currentConfig = selectedProperty?.metadata?.buttonConfig || {};
                        const currentTargeting = currentConfig.targetingConfig || {};
                        updatePropertyLayout(selectedPropertyId!, {
                          buttonConfig: {
                            ...currentConfig,
                            targetingConfig: { ...currentTargeting, type: e.target.value },
                          },
                        });
                      }}
                      data-testid="targeting-type-select"
                    >
                      <option value="none">No Targeting</option>
                      <option value="self">Self</option>
                      <option value="single">Single Target</option>
                      <option value="aoe">Area of Effect</option>
                    </select>
                    {(selectedProperty?.metadata?.buttonConfig?.targetingConfig?.type === 'aoe') && (
                      <div className="space-y-2">
                        <div className="flex gap-2">
                          <div className="flex-1">
                            <label className="text-xs text-stone-500 block mb-0.5">Shape</label>
                            <select className="w-full bg-stone-800 border border-stone-700 rounded text-xs p-1.5 text-stone-200"
                              value={selectedProperty?.metadata?.buttonConfig?.targetingConfig?.aoeShape || 'circle'}
                              onChange={(e) => {
                                const cc = selectedProperty?.metadata?.buttonConfig || {};
                                const ct = cc.targetingConfig || {};
                                updatePropertyLayout(selectedPropertyId!, { buttonConfig: { ...cc, targetingConfig: { ...ct, aoeShape: e.target.value } } });
                              }}
                              data-testid="aoe-shape-select"
                            >
                              <option value="circle">Circle</option>
                              <option value="square">Square</option>
                              <option value="cone">Cone</option>
                              <option value="line">Line</option>
                            </select>
                          </div>
                          <div className="flex-1">
                            <label className="text-xs text-stone-500 block mb-0.5">AOE Size (ft)</label>
                            <NumberInput className="w-full bg-stone-800 border border-stone-700 rounded text-xs p-1.5 text-stone-200"
                              value={selectedProperty?.metadata?.buttonConfig?.targetingConfig?.aoeRange || 20} fallback={20}
                              onChange={(v) => {
                                const cc = selectedProperty?.metadata?.buttonConfig || {};
                                const ct = cc.targetingConfig || {};
                                updatePropertyLayout(selectedPropertyId!, { buttonConfig: { ...cc, targetingConfig: { ...ct, aoeRange: v ?? 20 } } });
                              }}
                              data-testid="aoe-range-input"
                            />
                          </div>
                        </div>
                        <div className="flex gap-2">
                          <div className="flex-1">
                            <label className="text-xs text-stone-500 block mb-0.5">Cast Range (ft)</label>
                            <NumberInput className="w-full bg-stone-800 border border-stone-700 rounded text-xs p-1.5 text-stone-200"
                              value={selectedProperty?.metadata?.buttonConfig?.targetingConfig?.spellRange || 60} fallback={60}
                              onChange={(v) => {
                                const cc = selectedProperty?.metadata?.buttonConfig || {};
                                const ct = cc.targetingConfig || {};
                                updatePropertyLayout(selectedPropertyId!, { buttonConfig: { ...cc, targetingConfig: { ...ct, spellRange: v ?? 60 } } });
                              }}
                              data-testid="spell-range-input"
                            />
                          </div>
                          {(selectedProperty?.metadata?.buttonConfig?.targetingConfig?.aoeShape === 'line' || selectedProperty?.metadata?.buttonConfig?.targetingConfig?.aoeShape === 'cone') && (
                            <div className="flex-1">
                              <label className="text-xs text-stone-500 block mb-0.5">Width (ft)</label>
                              <NumberInput className="w-full bg-stone-800 border border-stone-700 rounded text-xs p-1.5 text-stone-200"
                                value={selectedProperty?.metadata?.buttonConfig?.targetingConfig?.aoeWidth || 5} fallback={5}
                                onChange={(v) => {
                                  const cc = selectedProperty?.metadata?.buttonConfig || {};
                                  const ct = cc.targetingConfig || {};
                                  updatePropertyLayout(selectedPropertyId!, { buttonConfig: { ...cc, targetingConfig: { ...ct, aoeWidth: v ?? 5 } } });
                                }}
                              />
                            </div>
                          )}
                        </div>
                        <div>
                          <label className="text-xs text-stone-500 block mb-0.5">Hit Formula (optional)</label>
                          <input className="w-full bg-stone-800 border border-stone-700 rounded text-xs p-1.5 text-stone-200"
                            placeholder="e.g., 1d20+{{spellmod}}"
                            value={selectedProperty?.metadata?.buttonConfig?.targetingConfig?.hitFormula || ''}
                            onChange={(e) => {
                              const cc = selectedProperty?.metadata?.buttonConfig || {};
                              const ct = cc.targetingConfig || {};
                              updatePropertyLayout(selectedPropertyId!, { buttonConfig: { ...cc, targetingConfig: { ...ct, hitFormula: e.target.value } } });
                            }}
                            data-testid="hit-formula-input"
                          />
                        </div>
                        <div>
                          <label className="text-xs text-stone-500 block mb-0.5">Damage Formula (optional)</label>
                          <input className="w-full bg-stone-800 border border-stone-700 rounded text-xs p-1.5 text-stone-200"
                            placeholder="e.g., 8d6"
                            value={selectedProperty?.metadata?.buttonConfig?.targetingConfig?.damageFormula || ''}
                            onChange={(e) => {
                              const cc = selectedProperty?.metadata?.buttonConfig || {};
                              const ct = cc.targetingConfig || {};
                              updatePropertyLayout(selectedPropertyId!, { buttonConfig: { ...cc, targetingConfig: { ...ct, damageFormula: e.target.value } } });
                            }}
                            data-testid="damage-formula-input"
                          />
                        </div>
                      </div>
                    )}
                  </div>
                </>
              )}

              {(selectedProperty.type === 'number' || selectedProperty.type === 'resource' || selectedProperty.type === 'text') && (
                <div className="space-y-1">
                  <Label className="text-stone-500 text-[10px]">Calculation Formula</Label>
                  <Input
                    value={selectedProperty.calculationExpression || ''}
                    onChange={(e) => updatePropertyLayout(selectedProperty.id, { calculationExpression: e.target.value })}
                    placeholder="e.g. strength + level * 2"
                    className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs font-mono"
                    data-testid="input-prop-calculation"
                  />
                  <span className="text-stone-600 text-[9px]">Reference other properties by key</span>
                </div>
              )}

              <div className="space-y-1">
                <Label className="text-stone-500 text-[10px]">Visibility Condition</Label>
                <Input
                  value={selectedProperty.visibilityExpression || ''}
                  onChange={(e) => updatePropertyLayout(selectedProperty.id, { visibilityExpression: e.target.value })}
                  placeholder="e.g. level >= 5"
                  className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs font-mono"
                  data-testid="input-prop-visibility"
                />
                <span className="text-stone-600 text-[9px]">Show only when condition is true</span>
              </div>

              <div className="border-t border-stone-700/50 pt-3">
                <PropertyStyleEditor
                  style={selectedProperty.style || {}}
                  onChange={(newStyle: PropertyStyle) => updatePropertyLayout(selectedProperty.id, { style: newStyle })}
                  propertyType={selectedProperty.type}
                />
              </div>

              <Button
                variant="outline"
                size="sm"
                onClick={() => { handleDeleteProperty(selectedProperty.id); setSelectedPropertyId(null); setPropSettingsOpen(false); }}
                className="w-full border-red-800/50 text-red-400 hover:bg-red-900/20 hover:text-red-300 h-7 text-xs"
                data-testid={`button-delete-property-${selectedProperty.id}`}
              >
                <Trash2 className="h-3 w-3 mr-1" /> Delete Property
              </Button>
            </div>

            <div
              className="absolute bottom-0 right-0 w-4 h-4 cursor-se-resize"
              onPointerDown={handleSettingsResizeDown}
              onPointerMove={handleSettingsResizeMove}
              onPointerUp={handleSettingsResizeUp}
            >
              <svg width="16" height="16" viewBox="0 0 16 16" className="text-stone-600">
                <path d="M14 14L8 14M14 14L14 8M14 14L6 6" stroke="currentColor" strokeWidth="1.5" fill="none" />
              </svg>
            </div>
          </div>
        </div>,
        document.body
      )}

      <input
        ref={tabImageInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && tabImageTarget) {
            const reader = new FileReader();
            reader.onload = (ev) => {
              const base64 = ev.target?.result as string;
              const parentNode = layoutNodes[tabImageTarget.tabNodeId];
              if (parentNode) {
                const updatedNodes = {
                  ...layoutNodes,
                  [tabImageTarget.tabNodeId]: {
                    ...parentNode,
                    behaviorConfig: {
                      ...parentNode.behaviorConfig,
                      tabConfig: {
                        ...parentNode.behaviorConfig?.tabConfig,
                        tabIcons: {
                          ...parentNode.behaviorConfig?.tabConfig?.tabIcons,
                          [tabImageTarget.childId]: { type: 'image' as const, value: base64, showName: parentNode.behaviorConfig?.tabConfig?.tabIcons?.[tabImageTarget.childId]?.showName },
                        },
                      },
                    },
                  },
                };
                updateTemplateMutationSheet.mutate({ data: JSON.stringify({ ...templateData, layoutNodes: updatedNodes }) });
                toast({ title: 'Tab image set' });
              }
              setTabImageTarget(null);
            };
            reader.readAsDataURL(file);
          }
          e.target.value = '';
        }}
      />
      <input
        ref={pfpFileInputRef}
        type="file"
        accept="image/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (file && pfpEditorOpen) {
            const reader = new FileReader();
            reader.onload = (ev) => {
              const base64 = ev.target?.result as string;
              setPfpCropImage(base64);
            };
            reader.readAsDataURL(file);
          }
          e.target.value = '';
        }}
      />

      {pfpEditorOpen && item.type === 'actor' && createPortal(
        <div
          className="fixed z-[9999]"
          style={{ left: pfpEditorPos.x, top: pfpEditorPos.y, width: pfpCropImage ? 400 : 260 }}
          data-testid="pfp-editor-panel"
          onMouseDown={(e) => e.stopPropagation()}
        >
          <div className="bg-stone-900 border border-amber-700/60 rounded-lg shadow-2xl shadow-black/50 overflow-hidden">
            <div
              className="flex items-center justify-between px-3 py-2 bg-stone-800 border-b border-amber-800/40 cursor-grab active:cursor-grabbing"
              onPointerDown={(e) => {
                e.preventDefault();
                const el = e.currentTarget as HTMLElement;
                el.setPointerCapture(e.pointerId);
                setPfpDragging(true);
                pfpDragRef.current = { startX: e.clientX, startY: e.clientY, posX: pfpEditorPos.x, posY: pfpEditorPos.y };
              }}
              onPointerMove={(e) => {
                if (!pfpDragging) return;
                setPfpEditorPos({
                  x: pfpDragRef.current.posX + (e.clientX - pfpDragRef.current.startX),
                  y: pfpDragRef.current.posY + (e.clientY - pfpDragRef.current.startY),
                });
              }}
              onPointerUp={(e) => {
                setPfpDragging(false);
                const el = e.currentTarget as HTMLElement;
                if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
              }}
              // A pointercancel with no handler leaves pfpDragging true and the
              // header stuck to the cursor - the same failure the crop box had.
              onPointerCancel={(e) => {
                setPfpDragging(false);
                const el = e.currentTarget as HTMLElement;
                if (el.hasPointerCapture(e.pointerId)) el.releasePointerCapture(e.pointerId);
              }}
              onLostPointerCapture={() => setPfpDragging(false)}
            >
              <span className="text-xs font-medium text-amber-300">Profile Picture</span>
              <button
                onClick={(e) => { e.stopPropagation(); setPfpEditorOpen(null); setPfpCropImage(null); }}
                className="relative z-10 h-6 w-6 flex items-center justify-center rounded text-stone-400 hover:text-white hover:bg-stone-700 transition-colors"
                data-testid="button-close-pfp-editor"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
            <div className="p-3 space-y-3">
              {pfpCropImage ? (
                <div className="space-y-3">
                  <div
                    className="relative overflow-hidden bg-stone-950 rounded border border-stone-700 select-none"
                    style={{ height: 300 }}
                  >
                    <img
                      ref={pfpCropImgRef}
                      src={pfpCropImage}
                      alt="Crop preview"
                      className="absolute top-0 left-0 w-full h-full object-contain pointer-events-none"
                      onLoad={(e) => {
                        const img = e.currentTarget;
                        const container = img.parentElement!;
                        const cw = container.clientWidth;
                        const ch = container.clientHeight;
                        const scale = Math.min(cw / img.naturalWidth, ch / img.naturalHeight);
                        const displayW = img.naturalWidth * scale;
                        const displayH = img.naturalHeight * scale;
                        const initSize = Math.min(displayW, displayH, 150);
                        const offsetX = (cw - displayW) / 2;
                        const offsetY = (ch - displayH) / 2;
                        setPfpCropArea({
                          x: offsetX + (displayW - initSize) / 2,
                          y: offsetY + (displayH - initSize) / 2,
                          size: initSize,
                        });
                      }}
                    />
                    <div className="absolute inset-0 pointer-events-none" style={{ boxShadow: 'inset 0 0 0 9999px rgba(0,0,0,0.5)' }} />
                    <div
                      className="absolute border-2 border-amber-400 bg-transparent cursor-move"
                      style={{
                        left: pfpCropArea.x,
                        top: pfpCropArea.y,
                        width: pfpCropArea.size,
                        height: pfpCropArea.size,
                        boxShadow: '0 0 0 9999px rgba(0,0,0,0.5)',
                      }}
                      onPointerDown={(e) => {
                        e.preventDefault();
                        e.stopPropagation();
                        const el = e.currentTarget;
                        const startX = e.clientX;
                        const startY = e.clientY;
                        const startArea = { ...pfpCropArea };
                        const container = el.parentElement!;
                        const cw = container.clientWidth;
                        const ch = container.clientHeight;
                        const onMove = (ev: PointerEvent) => {
                          const dx = ev.clientX - startX;
                          const dy = ev.clientY - startY;
                          setPfpCropArea({
                            ...startArea,
                            x: Math.max(0, Math.min(cw - startArea.size, startArea.x + dx)),
                            y: Math.max(0, Math.min(ch - startArea.size, startArea.y + dy)),
                          });
                        };
                        // On the WINDOW, not on the box. Every move re-renders
                        // the box, and if React replaces that node the capture
                        // goes with it - pointerup then lands somewhere else,
                        // onUp never runs, onMove is never removed, and the box
                        // follows the cursor forever with no way to put it down.
                        // The window is still there whatever React does to the
                        // box, so the release always arrives.
                        const onUp = () => {
                          window.removeEventListener('pointermove', onMove);
                          window.removeEventListener('pointerup', onUp);
                          window.removeEventListener('pointercancel', onUp);
                        };
                        window.addEventListener('pointermove', onMove);
                        window.addEventListener('pointerup', onUp);
                        window.addEventListener('pointercancel', onUp);
                      }}
                    >
                      {[
                        { pos: 'top-0 left-0', cursor: 'nw-resize', corner: 'tl' },
                        { pos: 'top-0 right-0', cursor: 'ne-resize', corner: 'tr' },
                        { pos: 'bottom-0 left-0', cursor: 'sw-resize', corner: 'bl' },
                        { pos: 'bottom-0 right-0', cursor: 'se-resize', corner: 'br' },
                      ].map(({ pos, cursor, corner }) => (
                        <div
                          key={corner}
                          className={`absolute ${pos} w-3 h-3 bg-amber-400 border border-amber-600`}
                          style={{ cursor, transform: 'translate(-50%, -50%)', ...(corner.includes('r') ? { left: 'auto', right: 0, transform: 'translate(50%, -50%)' } : {}), ...(corner.includes('b') ? { top: 'auto', bottom: 0, transform: corner.includes('r') ? 'translate(50%, 50%)' : 'translate(-50%, 50%)' } : {}) }}
                          onPointerDown={(e) => {
                            e.preventDefault();
                            e.stopPropagation();
                            const handle = e.currentTarget;
                            const startX = e.clientX;
                            const startY = e.clientY;
                            const startArea = { ...pfpCropArea };
                            const container = handle.parentElement!.parentElement!;
                            const cw = container.clientWidth;
                            const ch = container.clientHeight;
                            const onMove = (ev: PointerEvent) => {
                              const dx = ev.clientX - startX;
                              const dy = ev.clientY - startY;
                              let delta = 0;
                              if (corner === 'br') delta = Math.max(dx, dy);
                              else if (corner === 'bl') delta = Math.max(-dx, dy);
                              else if (corner === 'tr') delta = Math.max(dx, -dy);
                              else delta = Math.max(-dx, -dy);
                              const newSize = Math.max(40, Math.min(Math.min(cw, ch), startArea.size + delta));
                              let newX = startArea.x;
                              let newY = startArea.y;
                              if (corner.includes('l')) newX = startArea.x + startArea.size - newSize;
                              if (corner.includes('t')) newY = startArea.y + startArea.size - newSize;
                              newX = Math.max(0, Math.min(cw - newSize, newX));
                              newY = Math.max(0, Math.min(ch - newSize, newY));
                              setPfpCropArea({ x: newX, y: newY, size: newSize });
                            };
                            // Window listeners for the same reason as the
                            // move handler above.
                            const onUp = () => {
                              window.removeEventListener('pointermove', onMove);
                              window.removeEventListener('pointerup', onUp);
                              window.removeEventListener('pointercancel', onUp);
                            };
                            window.addEventListener('pointermove', onMove);
                            window.addEventListener('pointerup', onUp);
                            window.addEventListener('pointercancel', onUp);
                          }}
                        />
                      ))}
                    </div>
                  </div>
                  <canvas ref={pfpCropCanvasRef} className="hidden" />
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      onClick={() => {
                        const img = pfpCropImgRef.current;
                        const canvas = pfpCropCanvasRef.current;
                        if (!img || !canvas || !pfpEditorOpen) return;
                        const container = img.parentElement!;
                        const cw = container.clientWidth;
                        const ch = container.clientHeight;
                        const scale = Math.min(cw / img.naturalWidth, ch / img.naturalHeight);
                        const displayW = img.naturalWidth * scale;
                        const displayH = img.naturalHeight * scale;
                        const offsetX = (cw - displayW) / 2;
                        const offsetY = (ch - displayH) / 2;
                        const srcX = ((pfpCropArea.x - offsetX) / scale) * (img.naturalWidth / img.naturalWidth);
                        const srcY = ((pfpCropArea.y - offsetY) / scale) * (img.naturalHeight / img.naturalHeight);
                        const srcSize = pfpCropArea.size / scale;
                        const cropX = Math.max(0, (pfpCropArea.x - offsetX) / scale);
                        const cropY = Math.max(0, (pfpCropArea.y - offsetY) / scale);
                        const cropSize = Math.min(pfpCropArea.size / scale, img.naturalWidth - cropX, img.naturalHeight - cropY);
                        const outSize = 256;
                        canvas.width = outSize;
                        canvas.height = outSize;
                        const ctx = canvas.getContext('2d')!;
                        ctx.clearRect(0, 0, outSize, outSize);
                        ctx.drawImage(img, cropX, cropY, cropSize, cropSize, 0, 0, outSize, outSize);
                        const croppedBase64 = canvas.toDataURL('image/png');
                        handleActorValueChange(pfpEditorOpen, croppedBase64);
                        setPfpCropImage(null);
                      }}
                      className="flex-1 bg-amber-600 hover:bg-amber-700 text-white h-7 text-xs"
                      data-testid="button-pfp-save-crop"
                    >
                      Save Crop
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={() => setPfpCropImage(null)}
                      className="flex-1 border-stone-600 text-stone-400 hover:bg-stone-800 h-7 text-xs"
                      data-testid="button-pfp-cancel-crop"
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              ) : (
                <>
                  {actorValues[pfpEditorOpen] ? (
                    <div className="flex justify-center">
                      <img src={actorValues[pfpEditorOpen] as string} alt="Current PFP" className="w-24 h-24 object-cover rounded border border-stone-600" />
                    </div>
                  ) : (
                    <div className="flex justify-center">
                      <div className="w-24 h-24 bg-stone-800 rounded border border-stone-600 flex items-center justify-center">
                        <svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="text-stone-500"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>
                      </div>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <Button
                      size="sm"
                      onClick={(e) => { e.stopPropagation(); pfpFileInputRef.current?.click(); }}
                      className="flex-1 bg-amber-600 hover:bg-amber-700 text-white h-7 text-xs"
                      data-testid="button-pfp-upload"
                    >
                      <Upload className="h-3 w-3 mr-1" /> Upload
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={(e) => { e.stopPropagation(); setPfpImageBrowserOpen(true); }}
                      className="flex-1 border-amber-700/50 text-amber-300 hover:bg-amber-900/20 h-7 text-xs"
                      data-testid="button-pfp-library"
                    >
                      <Folder className="h-3 w-3 mr-1" /> Library
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      onClick={(e) => {
                        e.stopPropagation();
                        handleActorValueChange(pfpEditorOpen, '');
                      }}
                      className="flex-1 border-red-800/50 text-red-400 hover:bg-red-900/20 h-7 text-xs"
                      data-testid="button-pfp-remove"
                    >
                      <Trash2 className="h-3 w-3 mr-1" /> Remove
                    </Button>
                  </div>
                </>
              )}
            </div>
          </div>
        </div>,
        document.body
      )}

      {pfpImageBrowserOpen && (
        <ImageBrowser
          open={pfpImageBrowserOpen}
          onOpenChange={setPfpImageBrowserOpen}
          onSelect={(base64: string) => {
            setPfpCropImage(base64);
            setPfpImageBrowserOpen(false);
          }}
          title="Choose Profile Picture"
        />
      )}

      {addingProperty && createPortal(
        <div
          className="fixed bg-stone-900 border border-amber-700/50 rounded-lg shadow-2xl shadow-amber-900/30 overflow-hidden"
          style={{ left: '50%', top: '50%', transform: 'translate(-50%, -50%)', width: '380px', maxHeight: '85vh', zIndex: 9999 }}
          onMouseDown={(e) => e.stopPropagation()}
          data-testid="add-property-form"
        >
          <div className="flex items-center justify-between px-3 py-2 border-b border-stone-700 bg-stone-800/50 rounded-t-lg">
            <span className="text-xs font-semibold text-amber-300">
              {containerAddTarget ? 'Add Property to Container' : 'Add New Property'}
            </span>
            <button onClick={() => { setAddingProperty(false); resetNewPropState(); }} className="text-stone-400 hover:text-stone-200">
              <X className="h-4 w-4" />
            </button>
          </div>
          <div className="overflow-y-auto p-3 space-y-3" style={{ maxHeight: 'calc(85vh - 44px)' }}>
            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-stone-400 text-[10px]">Key</Label>
                <Input
                  value={newPropKey}
                  onChange={(e) => setNewPropKey(e.target.value.replace(/[^a-zA-Z0-9]/g, ''))}
                  placeholder="hitPoints"
                  className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs"
                  data-testid="input-property-key"
                  autoFocus
                />
              </div>
              <div className="space-y-1">
                <Label className="text-stone-400 text-[10px]">Label</Label>
                <Input
                  value={newPropLabel}
                  onChange={(e) => setNewPropLabel(e.target.value)}
                  placeholder="Hit Points"
                  className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs"
                  data-testid="input-property-label"
                />
              </div>
            </div>

            <div className="grid grid-cols-2 gap-2">
              <div className="space-y-1">
                <Label className="text-stone-400 text-[10px]">Type</Label>
                <Select value={newPropType} onValueChange={(v: any) => handleNewPropTypeChange(v)}>
                  <SelectTrigger className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs" data-testid="select-property-type">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-stone-800 border-stone-700 z-[10000]">
                    <SelectItem value="text" className="text-stone-200 text-xs">Text</SelectItem>
                    <SelectItem value="number" className="text-stone-200 text-xs">Number</SelectItem>
                    <SelectItem value="boolean" className="text-stone-200 text-xs">Boolean (Checkbox)</SelectItem>
                    <SelectItem value="select" className="text-stone-200 text-xs">List (Select)</SelectItem>
                    <SelectItem value="resource" className="text-stone-200 text-xs">Resource (Current/Max)</SelectItem>
                    <SelectItem value="textarea" className="text-stone-200 text-xs">Text Field (Multi-line)</SelectItem>
                    <SelectItem value="pfp" className="text-stone-200 text-xs">Profile Picture</SelectItem>
                    <SelectItem value="label" className="text-stone-200 text-xs">Label (Rich Text)</SelectItem>
                    <SelectItem value="button" className="text-stone-200 text-xs">Button (Action/Roll)</SelectItem>
                    <SelectItem value="divider" className="text-stone-200 text-xs">Divider (Separator)</SelectItem>
                  </SelectContent>
                </Select>
              </div>
              <div className="space-y-1">
                <Label className="text-stone-400 text-[10px]">Label Position</Label>
                <Select value={newPropLabelPosition} onValueChange={(v) => setNewPropLabelPosition(v)}>
                  <SelectTrigger className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs">
                    <SelectValue />
                  </SelectTrigger>
                  <SelectContent className="bg-stone-800 border-stone-700 z-[10000]">
                    <SelectItem value="top" className="text-stone-200 text-xs">Top</SelectItem>
                    <SelectItem value="left" className="text-stone-200 text-xs">Left</SelectItem>
                    <SelectItem value="hidden" className="text-stone-200 text-xs">Hidden</SelectItem>
                  </SelectContent>
                </Select>
              </div>
            </div>

            <div className="space-y-1">
              <Label className="text-stone-400 text-[10px]">Default Value{newPropType === 'select' ? ' (comma-separated options)' : ''}</Label>
              {newPropType === 'label' ? (
                <>
                  <Textarea
                    value={newPropDefault}
                    onChange={(e) => setNewPropDefault(e.target.value)}
                    placeholder="Enter rich text content. Use {{key}} for property references"
                    className="bg-stone-900 border-stone-600 text-stone-200 text-xs min-h-[60px]"
                    data-testid="input-property-default"
                  />
                  <p className="text-stone-600 text-[9px]">Supports HTML and {"{{propertyKey}}"} references</p>
                </>
              ) : (
              <Input
                value={newPropDefault}
                onChange={(e) => setNewPropDefault(e.target.value)}
                placeholder="Default value..."
                className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs"
                data-testid="input-property-default"
              />
              )}
            </div>

            <div className="space-y-1">
              <Label className="text-stone-400 text-[10px]">Tooltip</Label>
              <Input
                value={newPropTooltip}
                onChange={(e) => setNewPropTooltip(e.target.value)}
                placeholder="Hover description..."
                className="bg-stone-900 border-stone-600 text-stone-200 h-7 text-xs"
              />
            </div>

            <div className="border-t border-stone-700 pt-2">
              <Label className="text-stone-400 text-[10px] font-medium">Position & Size</Label>
              <div className="grid grid-cols-4 gap-1.5 mt-1">
                <div className="space-y-0.5">
                  <Label className="text-stone-500 text-[9px]">X</Label>
                  <NumberInput value={newPropX} onChange={(v) => setNewPropX(v ?? 0)} className="bg-stone-900 border-stone-600 text-stone-200 h-6 text-[10px] px-1" />
                </div>
                <div className="space-y-0.5">
                  <Label className="text-stone-500 text-[9px]">Y</Label>
                  <NumberInput value={newPropY} onChange={(v) => setNewPropY(v ?? 0)} className="bg-stone-900 border-stone-600 text-stone-200 h-6 text-[10px] px-1" />
                </div>
                <div className="space-y-0.5">
                  <Label className="text-stone-500 text-[9px]">Width</Label>
                  <NumberInput value={newPropWidth} onChange={(v) => setNewPropWidth(v ?? 0)} className="bg-stone-900 border-stone-600 text-stone-200 h-6 text-[10px] px-1" />
                </div>
                <div className="space-y-0.5">
                  <Label className="text-stone-500 text-[9px]">Height</Label>
                  <NumberInput value={newPropHeight} onChange={(v) => setNewPropHeight(v ?? 0)} className="bg-stone-900 border-stone-600 text-stone-200 h-6 text-[10px] px-1" />
                </div>
              </div>
            </div>

            <div className="border-t border-stone-700 pt-2">
              <Label className="text-stone-400 text-[10px] font-medium">Font Sizes</Label>
              <div className="grid grid-cols-2 gap-2 mt-1">
                <div className="space-y-0.5">
                  <Label className="text-stone-500 text-[9px]">Label Font</Label>
                  <NumberInput value={newPropLabelFontSize} min={8} max={24} fallback={10} onChange={(v) => setNewPropLabelFontSize(v ?? 10)} className="bg-stone-900 border-stone-600 text-stone-200 h-6 text-[10px] px-1" />
                </div>
                <div className="space-y-0.5">
                  <Label className="text-stone-500 text-[9px]">Value Font</Label>
                  <NumberInput value={newPropValueFontSize} min={8} max={24} fallback={14} onChange={(v) => setNewPropValueFontSize(v ?? 14)} className="bg-stone-900 border-stone-600 text-stone-200 h-6 text-[10px] px-1" />
                </div>
              </div>
            </div>

            <div className="border-t border-stone-700 pt-2">
              <PropertyStyleEditor style={newPropStyle} onChange={setNewPropStyle} propertyType={newPropType as any} />
            </div>

            <div className="flex gap-2 pt-1 border-t border-stone-700">
              <Button variant="outline" size="sm" onClick={() => { setAddingProperty(false); resetNewPropState(); }} className="flex-1 border-stone-600 text-stone-400 h-7 text-xs" data-testid="button-cancel-property">
                Cancel
              </Button>
              <Button size="sm" onClick={handleAddProperty} disabled={!newPropKey.trim() || !newPropLabel.trim()} className="flex-1 bg-amber-600 hover:bg-amber-700 text-white h-7 text-xs" data-testid="button-save-property">
                Create Property
              </Button>
            </div>
          </div>
        </div>,
        document.body
      )}

      {rollResultVisible && lastRollResult && (
        <div 
          className="fixed bottom-20 left-1/2 -translate-x-1/2 z-[9999] animate-in slide-in-from-bottom-4 fade-in duration-300"
          onClick={() => setRollResultVisible(false)}
        >
          <div className="bg-stone-900/95 border-2 border-amber-500/50 rounded-xl px-6 py-4 shadow-2xl backdrop-blur-sm min-w-[280px] max-w-[400px]">
            <div className="text-amber-400 font-bold text-lg text-center mb-1">
              🎲 {lastRollResult.expression}
            </div>
            <div className="text-stone-400 text-sm text-center mb-2">
              {formatRollResult(lastRollResult).split('=')[0]?.split('→')[1]?.trim() || ''}
            </div>
            <div className="text-white font-bold text-3xl text-center">
              {lastRollResult.total}
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

function SandboxCharactersContent({ 
  campaignId, 
  onOpenActor, 
  onOpenTemplate 
}: { 
  campaignId: string; 
  onOpenActor: (actor: any) => void; 
  onOpenTemplate: (template: any) => void; 
}) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [createOpen, setCreateOpen] = useState(false);
  const [newName, setNewName] = useState('');
  const [newType, setNewType] = useState<'actor' | 'template'>('actor');
  const [newFolderName, setNewFolderName] = useState('');
  const [createFolderOpen, setCreateFolderOpen] = useState(false);
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [dragOverFolderId, setDragOverFolderId] = useState<string | null>(null);

  const { data: templates = [] } = useQuery({
    queryKey: ['sandbox-templates', campaignId],
    queryFn: () => api.getSandboxTemplates(campaignId),
  });

  const { data: actors = [] } = useQuery({
    queryKey: ['sandbox-actors', campaignId],
    queryFn: () => api.getSandboxActors(campaignId),
  });

  const { data: folders = [] } = useQuery({
    queryKey: ['sandbox-folders', campaignId],
    queryFn: () => api.getSandboxFolders(campaignId),
  });

  const createTemplateMutation = useMutation({
    mutationFn: (data: { name: string; folderId?: string }) => api.createSandboxTemplate(campaignId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sandbox-templates', campaignId] });
      setCreateOpen(false);
      setNewName('');
      toast({ title: "Template created" });
    },
    onError: (error: any) => {
      toast({ title: "Failed to create template", description: error?.message || "Unknown error", variant: "destructive" });
    },
  });

  const seedArcanaMutation = useMutation({
    mutationFn: () => api.seedArcanaTemplates(campaignId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sandbox-templates', campaignId] });
      toast({ title: "Arcana Adventure templates loaded", description: "Character, Weapon, and Spell templates have been created." });
    },
    onError: (error: any) => {
      toast({ title: "Failed to load templates", description: error?.message || "Unknown error", variant: "destructive" });
    },
  });

  const createActorMutation = useMutation({
    mutationFn: (data: { name: string; folderId?: string }) => api.createSandboxActor(campaignId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sandbox-actors', campaignId] });
      setCreateOpen(false);
      setNewName('');
      toast({ title: "Actor created" });
    },
    onError: (error: any) => {
      toast({ title: "Failed to create actor", description: error?.message || "Unknown error", variant: "destructive" });
    },
  });

  const createFolderMutation = useMutation({
    mutationFn: (name: string) => api.createSandboxFolder(campaignId, { name }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sandbox-folders', campaignId] });
      setCreateFolderOpen(false);
      setNewFolderName('');
      toast({ title: "Folder created" });
    },
    onError: (error: any) => {
      toast({ title: "Failed to create folder", description: error?.message || "Unknown error", variant: "destructive" });
    },
  });

  const deleteTemplateMutation = useMutation({
    mutationFn: (id: string) => api.deleteSandboxTemplate(campaignId, id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sandbox-templates', campaignId] });
      toast({ title: "Template deleted" });
    },
  });

  const deleteActorMutation = useMutation({
    mutationFn: (id: string) => api.deleteSandboxActor(campaignId, id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sandbox-actors', campaignId] });
      toast({ title: "Actor deleted" });
    },
  });

  const deleteFolderMutation = useMutation({
    mutationFn: (id: string) => api.deleteSandboxFolder(campaignId, id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sandbox-folders', campaignId] });
      toast({ title: "Folder deleted" });
    },
  });

  const updateFolderMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => api.updateSandboxFolder(campaignId, id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sandbox-folders', campaignId] });
    },
  });

  const updateTemplateMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => api.updateSandboxTemplate(campaignId, id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sandbox-templates', campaignId] });
    },
  });

  const updateActorMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => api.updateSandboxActor(campaignId, id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['sandbox-actors', campaignId] });
    },
  });

  const folderColors = [
    { name: 'Default', value: null, hex: '#d97706' },
    { name: 'Red', value: '#ef4444', hex: '#ef4444' },
    { name: 'Orange', value: '#f97316', hex: '#f97316' },
    { name: 'Yellow', value: '#eab308', hex: '#eab308' },
    { name: 'Green', value: '#22c55e', hex: '#22c55e' },
    { name: 'Blue', value: '#3b82f6', hex: '#3b82f6' },
    { name: 'Purple', value: '#a855f7', hex: '#a855f7' },
    { name: 'Pink', value: '#ec4899', hex: '#ec4899' },
    { name: 'Cyan', value: '#06b6d4', hex: '#06b6d4' },
  ];

  const isSandboxDrag = (e: React.DragEvent) => {
    return e.dataTransfer.types.includes('application/sandbox-actor-move') ||
           e.dataTransfer.types.includes('application/sandbox-template-move') ||
           e.dataTransfer.types.includes('text/plain');
  };

  const handleItemDrop = (folderId: string | null, e: React.DragEvent) => {
    e.preventDefault();
    e.stopPropagation();
    setDragOverFolderId(null);
    const templateData = e.dataTransfer.getData('application/sandbox-template-move');
    const actorData = e.dataTransfer.getData('application/sandbox-actor-move');
    if (templateData) {
      try { const { id } = JSON.parse(templateData); updateTemplateMutation.mutate({ id, data: { folderId } }); } catch {}
    } else if (actorData) {
      try { const { id } = JSON.parse(actorData); updateActorMutation.mutate({ id, data: { folderId } }); } catch {}
    } else {
      const plainData = e.dataTransfer.getData('text/plain');
      if (plainData) {
        try {
          const { id, type } = JSON.parse(plainData);
          if (type === 'template') updateTemplateMutation.mutate({ id, data: { folderId } });
          else if (type === 'actor') updateActorMutation.mutate({ id, data: { folderId } });
        } catch {}
      }
    }
  };

  const handleCreate = () => {
    if (!newName.trim()) return;
    if (newType === 'template') {
      createTemplateMutation.mutate({ name: newName.trim() });
    } else {
      createActorMutation.mutate({ name: newName.trim() });
    }
  };

  const toggleFolder = (folderId: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const rootFolders = folders.filter((f: any) => !f.parentId);
  const rootActors = actors.filter((a: any) => !a.folderId);
  const rootTemplates = templates.filter((t: any) => !t.folderId);

  const MIN_SHEET_WIDTH = 280;
  const MAX_SHEET_WIDTH = 900;
  const MIN_SHEET_HEIGHT = 200;
  const MAX_SHEET_HEIGHT = 800;

  const renderItem = (item: any, type: 'actor' | 'template') => (
    <div key={item.id}>
      <div
        className="flex items-center justify-between py-2 px-3 bg-stone-800/30 border border-stone-700/50 rounded-lg hover:bg-stone-800/60 transition-colors cursor-pointer group"
        onClick={() => type === 'actor' ? onOpenActor(item) : onOpenTemplate(item)}
        draggable
        onDragStart={(e) => {
          const payload = JSON.stringify({ id: item.id, name: item.name, type });
          e.dataTransfer.setData('text/plain', payload);
          e.dataTransfer.setData(`application/sandbox-${type}-move`, payload);
          if (type === 'actor') {
            e.dataTransfer.setData('application/sandbox-actor', payload);
          }
          e.dataTransfer.effectAllowed = 'move';
        }}
        onDragEnd={() => setDragOverFolderId(null)}
        data-testid={`sandbox-${type}-${item.id}`}
      >
        <div className="flex items-center gap-2.5 min-w-0 flex-1">
          {type === 'actor' ? (
            <User className="h-4 w-4 text-amber-500 shrink-0" />
          ) : (
            <ScrollText className="h-4 w-4 text-amber-400 shrink-0" />
          )}
          <span className="text-stone-200 text-sm font-medium truncate">{item.name}</span>
          {type === 'actor' && item.templateId && (
            <span className="text-[10px] text-stone-500 bg-stone-700/50 px-1.5 py-0.5 rounded shrink-0">
              {templates.find((t: any) => t.id === item.templateId)?.name || 'Template'}
            </span>
          )}
          <span className={`text-[10px] px-1.5 py-0.5 rounded shrink-0 ${type === 'actor' ? 'text-amber-500/60 bg-amber-900/20' : 'text-amber-400/60 bg-amber-900/20'}`}>
            {type === 'actor' ? 'Actor' : 'Template'}
          </span>
        </div>
        <div className="flex items-center gap-0.5 shrink-0">
          <Button
            variant="ghost"
            size="icon"
            onClick={(e) => { e.stopPropagation(); type === 'actor' ? deleteActorMutation.mutate(item.id) : deleteTemplateMutation.mutate(item.id); }}
            className="h-7 w-7 text-stone-500 hover:text-red-400 hover:bg-red-900/20"
            data-testid={`button-delete-${type}-${item.id}`}
          >
            <Trash2 className="h-3.5 w-3.5" />
          </Button>
        </div>
      </div>
    </div>
  );

  const renderFolder = (folder: any, depth: number = 0) => {
    const isExpanded = expandedFolders.has(folder.id);
    const childFolders = folders.filter((f: any) => f.parentId === folder.id);
    const folderActors = actors.filter((a: any) => a.folderId === folder.id);
    const folderTemplates = templates.filter((t: any) => t.folderId === folder.id);
    const isDragOver = dragOverFolderId === folder.id;
    const folderColor = folder.color || '#d97706';
    
    return (
      <div key={folder.id} data-testid={`sandbox-folder-${folder.id}`}>
        <ContextMenu>
          <ContextMenuTrigger asChild>
            <div 
              className={`flex items-center justify-between py-2 px-3 hover:bg-stone-800/40 rounded-lg cursor-pointer group transition-colors ${isDragOver ? 'bg-amber-900/30 ring-1 ring-amber-500/50' : ''}`}
              style={{ paddingLeft: `${depth * 16 + 12}px` }}
              onClick={() => toggleFolder(folder.id)}
              onDragOver={(e) => {
                if (isSandboxDrag(e)) {
                  e.preventDefault();
                  e.stopPropagation();
                  e.dataTransfer.dropEffect = 'move';
                  setDragOverFolderId(folder.id);
                }
              }}
              onDragLeave={(e) => { e.stopPropagation(); setDragOverFolderId(prev => prev === folder.id ? null : prev); }}
              onDrop={(e) => {
                handleItemDrop(folder.id, e);
                setExpandedFolders(prev => { const n = new Set(prev); n.add(folder.id); return n; });
              }}
            >
              <div className="flex items-center gap-2">
                <ChevronRight className={`h-3.5 w-3.5 text-stone-500 transition-transform ${isExpanded ? 'rotate-90' : ''}`} />
                <FolderOpen className="h-4 w-4" style={{ color: folderColor }} />
                <span className="text-stone-300 text-sm font-medium">{folder.name}</span>
              </div>
              <Button
                variant="ghost"
                size="icon"
                onClick={(e) => { e.stopPropagation(); deleteFolderMutation.mutate(folder.id); }}
                className="h-7 w-7 text-stone-500 hover:text-red-400 hover:bg-red-900/20"
                data-testid={`button-delete-folder-${folder.id}`}
              >
                <Trash2 className="h-3.5 w-3.5" />
              </Button>
            </div>
          </ContextMenuTrigger>
          <ContextMenuContent className="w-48">
            <ContextMenuSub>
              <ContextMenuSubTrigger>
                <Palette className="h-4 w-4 mr-2" />
                Folder Color
              </ContextMenuSubTrigger>
              <ContextMenuSubContent className="w-40">
                {folderColors.map((c) => (
                  <ContextMenuItem
                    key={c.name}
                    onClick={() => updateFolderMutation.mutate({ id: folder.id, data: { color: c.value } })}
                    data-testid={`folder-color-${c.name.toLowerCase()}-${folder.id}`}
                  >
                    <div className="h-4 w-4 rounded-full mr-2 border border-stone-600" style={{ backgroundColor: c.hex }} />
                    {c.name}
                    {(folder.color === c.value || (!folder.color && c.value === null)) && (
                      <span className="ml-auto text-amber-500">●</span>
                    )}
                  </ContextMenuItem>
                ))}
              </ContextMenuSubContent>
            </ContextMenuSub>
            <ContextMenuItem
              className="text-red-400 focus:text-red-300 focus:bg-red-900/20"
              onClick={() => deleteFolderMutation.mutate(folder.id)}
              data-testid={`context-delete-folder-${folder.id}`}
            >
              <Trash2 className="h-4 w-4 mr-2" />
              Delete Folder
            </ContextMenuItem>
          </ContextMenuContent>
        </ContextMenu>
        {isExpanded && (
          <div className="ml-4 space-y-1 mt-1">
            {childFolders.map((f: any) => renderFolder(f, depth + 1))}
            {folderActors.map((a: any) => renderItem(a, 'actor'))}
            {folderTemplates.map((t: any) => renderItem(t, 'template'))}
            {childFolders.length === 0 && folderActors.length === 0 && folderTemplates.length === 0 && (
              <div className="text-center py-3 text-stone-600 text-xs italic">Empty folder</div>
            )}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="flex flex-col h-full">
      <div className="space-y-2 mb-3">
        <div className="flex gap-2">
          <Button
            size="sm"
            onClick={() => { setCreateOpen(!createOpen); setNewName(''); }}
            className="flex-1 bg-amber-700 hover:bg-amber-600 text-white"
            data-testid="button-create-character"
          >
            <Plus className="h-4 w-4 mr-1.5" /> Create
          </Button>
          <Button
            size="sm"
            variant="outline"
            onClick={() => { setCreateFolderOpen(!createFolderOpen); setNewFolderName(''); }}
            className="border-stone-600 text-stone-300 hover:bg-stone-800"
            data-testid="button-create-folder"
          >
            <FolderOpen className="h-4 w-4 mr-1.5" /> Folder
          </Button>
        </div>
        <Button
          size="sm"
          onClick={() => seedArcanaMutation.mutate()}
          disabled={seedArcanaMutation.isPending}
          className="w-full bg-amber-800 hover:bg-amber-700 text-amber-100 border border-amber-600/50"
          data-testid="button-seed-arcana"
        >
          {seedArcanaMutation.isPending ? (
            <LoadingLogo className="h-4 w-4 mr-1.5" />
          ) : (
            <Sparkles className="h-4 w-4 mr-1.5" />
          )}
          Load Arcana Adventure System
        </Button>

        {createOpen && (
          <div className="bg-stone-800/50 border border-stone-700 rounded-lg p-3 space-y-3">
            <Input
              value={newName}
              onChange={(e) => setNewName(e.target.value)}
              placeholder="Name..."
              className="bg-stone-900 border-stone-600 text-stone-200 h-9 text-sm"
              data-testid="input-sandbox-name"
              autoFocus
              onKeyDown={(e) => e.key === 'Enter' && handleCreate()}
            />
            <div className="flex gap-2">
              <button
                onClick={() => setNewType('actor')}
                className={`flex-1 py-1.5 px-3 rounded-md text-sm font-medium transition-colors ${
                  newType === 'actor' 
                    ? 'bg-amber-700 text-white' 
                    : 'bg-stone-700 text-stone-400 hover:text-stone-200'
                }`}
                data-testid="toggle-type-actor"
              >
                Actor
              </button>
              <button
                onClick={() => setNewType('template')}
                className={`flex-1 py-1.5 px-3 rounded-md text-sm font-medium transition-colors ${
                  newType === 'template' 
                    ? 'bg-amber-700 text-white' 
                    : 'bg-stone-700 text-stone-400 hover:text-stone-200'
                }`}
                data-testid="toggle-type-template"
              >
                Template
              </button>
            </div>
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setCreateOpen(false)} className="flex-1 border-stone-600 text-stone-400 h-8">
                Cancel
              </Button>
              <Button size="sm" onClick={handleCreate} disabled={!newName.trim()} className="flex-1 bg-amber-600 hover:bg-amber-700 text-white h-8" data-testid="button-confirm-create">
                Create
              </Button>
            </div>
          </div>
        )}

        {createFolderOpen && (
          <div className="bg-stone-800/50 border border-stone-700 rounded-lg p-3 space-y-2">
            <Input
              value={newFolderName}
              onChange={(e) => setNewFolderName(e.target.value)}
              placeholder="Folder name..."
              className="bg-stone-900 border-stone-600 text-stone-200 h-9 text-sm"
              data-testid="input-folder-name"
              autoFocus
              onKeyDown={(e) => e.key === 'Enter' && newFolderName.trim() && createFolderMutation.mutate(newFolderName.trim())}
            />
            <div className="flex gap-2">
              <Button variant="outline" size="sm" onClick={() => setCreateFolderOpen(false)} className="flex-1 border-stone-600 text-stone-400 h-8">
                Cancel
              </Button>
              <Button size="sm" onClick={() => newFolderName.trim() && createFolderMutation.mutate(newFolderName.trim())} disabled={!newFolderName.trim()} className="flex-1 bg-amber-600 hover:bg-amber-700 text-white h-8" data-testid="button-confirm-folder">
                Create
              </Button>
            </div>
          </div>
        )}
      </div>

      <div
        className={`flex-1 overflow-y-auto space-y-1 custom-scrollbar ${dragOverFolderId === 'root' ? 'ring-1 ring-amber-500/30 rounded-lg' : ''}`}
        onDragOver={(e) => {
          if (isSandboxDrag(e)) {
            e.preventDefault();
            e.dataTransfer.dropEffect = 'move';
            setDragOverFolderId(prev => prev !== null && prev !== 'root' ? prev : 'root');
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setDragOverFolderId(null);
        }}
        onDrop={(e) => handleItemDrop(null, e)}
        data-testid="sandbox-root-drop-zone"
      >
        {rootFolders.map((f: any) => renderFolder(f))}
        {rootActors.map((a: any) => renderItem(a, 'actor'))}
        {rootTemplates.map((t: any) => renderItem(t, 'template'))}
        {rootFolders.length === 0 && rootActors.length === 0 && rootTemplates.length === 0 && (
          <div className="text-center py-12 text-stone-600 italic text-sm">
            No actors yet. Click Create to add one.
          </div>
        )}
      </div>
    </div>
  );
}

function NotesFolderBrowser({ campaignId, onSelectNote }: { campaignId: string; onSelectNote: (noteId: string) => void }) {
  const queryClient = useQueryClient();
  const { toast } = useToast();
  const [expandedFolders, setExpandedFolders] = useState<Set<string>>(new Set());
  const [newFolderMode, setNewFolderMode] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  const { data: folders = [] } = useQuery({
    queryKey: ['note-folders', campaignId],
    queryFn: () => api.getNoteFolders(campaignId),
  });

  const { data: allNotes = [] } = useQuery({
    queryKey: ['notes', campaignId],
    queryFn: () => api.getNotes(undefined, campaignId),
  });

  const createNoteMutation = useMutation({
    mutationFn: (folderId?: string) => api.createNote({ title: 'Untitled', content: '', campaignId, folderId: folderId || undefined }),
    onSuccess: (note) => {
      queryClient.invalidateQueries({ queryKey: ['notes', campaignId] });
      onSelectNote(note.id);
    },
  });

  const createFolderMutation = useMutation({
    mutationFn: (name: string) => api.createNoteFolder({ name, campaignId }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['note-folders', campaignId] });
      setNewFolderMode(false);
      setNewFolderName('');
      toast({ title: 'Folder created' });
    },
  });

  const toggleFolder = (folderId: string) => {
    setExpandedFolders(prev => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const rootFolders = folders.filter((f: any) => !f.parentId).sort((a: any, b: any) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
  const unfiledNotes = allNotes.filter((n: any) => !n.folderId);

  const renderFolder = (folder: any, level: number = 0) => {
    const isExpanded = expandedFolders.has(folder.id);
    const childFolders = folders.filter((f: any) => f.parentId === folder.id).sort((a: any, b: any) => (a.sortOrder ?? 0) - (b.sortOrder ?? 0));
    const folderNotes = allNotes.filter((n: any) => n.folderId === folder.id);
    const hasContent = childFolders.length > 0 || folderNotes.length > 0;

    return (
      <div key={folder.id}>
        <div
          className={`flex items-center gap-1.5 py-1.5 px-2 rounded cursor-pointer hover:bg-stone-800/60 text-stone-300 text-sm transition-colors`}
          style={{ paddingLeft: `${level * 16 + 8}px` }}
          onClick={() => toggleFolder(folder.id)}
          data-testid={`notes-browser-folder-${folder.id}`}
        >
          {hasContent ? (
            isExpanded ? <ChevronDown className="h-3.5 w-3.5 text-stone-500 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 text-stone-500 shrink-0" />
          ) : (
            <span className="w-3.5 shrink-0" />
          )}
          {isExpanded ? (
            <FolderOpen className={`h-4 w-4 shrink-0 ${folder.color ? `text-${folder.color}-500` : 'text-amber-500/70'}`} />
          ) : (
            <Folder className={`h-4 w-4 shrink-0 ${folder.color ? `text-${folder.color}-500` : 'text-stone-500'}`} />
          )}
          <span className="truncate">{folder.name}</span>
          <button
            onClick={(e) => { e.stopPropagation(); createNoteMutation.mutate(folder.id); }}
            className="ml-auto p-0.5 rounded hover:bg-stone-700 text-stone-500 hover:text-amber-400 opacity-0 group-hover:opacity-100 transition-opacity"
            data-testid={`notes-browser-new-note-in-folder-${folder.id}`}
          >
            <Plus className="h-3 w-3" />
          </button>
        </div>
        {isExpanded && (
          <div>
            {childFolders.map((cf: any) => renderFolder(cf, level + 1))}
            {folderNotes.map((note: any) => (
              <div
                key={note.id}
                className="flex items-center gap-1.5 py-1.5 px-2 rounded cursor-pointer hover:bg-stone-800/60 text-stone-300 text-sm transition-colors"
                style={{ paddingLeft: `${(level + 1) * 16 + 8}px` }}
                onClick={() => onSelectNote(note.id)}
                data-testid={`notes-browser-note-${note.id}`}
              >
                <FileText className="h-3.5 w-3.5 text-stone-500 shrink-0" />
                <span className="truncate">{note.title || 'Untitled'}</span>
                {note.isPinned && <Pin className="h-3 w-3 text-amber-500 shrink-0" />}
              </div>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <div className="space-y-2" data-testid="notes-folder-browser">
      <div className="flex items-center gap-2">
        <Button
          size="sm"
          onClick={() => createNoteMutation.mutate(undefined)}
          className="flex-1 bg-amber-700/80 hover:bg-amber-600 text-white h-7 text-xs"
          data-testid="notes-browser-new-note"
        >
          <Plus className="h-3 w-3 mr-1" /> New Note
        </Button>
        <Button
          size="sm"
          variant="outline"
          onClick={() => setNewFolderMode(true)}
          className="border-stone-700 hover:bg-stone-800 text-stone-300 h-7 text-xs"
          data-testid="notes-browser-new-folder"
        >
          <FolderPlus className="h-3 w-3 mr-1" /> Folder
        </Button>
      </div>

      {newFolderMode && (
        <div className="flex items-center gap-1.5">
          <Input
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="Folder name..."
            className="h-7 text-xs bg-stone-800 border-stone-700 text-stone-200"
            autoFocus
            onKeyDown={(e) => {
              if (e.key === 'Enter' && newFolderName.trim()) createFolderMutation.mutate(newFolderName.trim());
              if (e.key === 'Escape') { setNewFolderMode(false); setNewFolderName(''); }
            }}
            data-testid="notes-browser-folder-name-input"
          />
          <Button size="sm" onClick={() => newFolderName.trim() && createFolderMutation.mutate(newFolderName.trim())} className="h-7 text-xs bg-amber-600 hover:bg-amber-700" data-testid="notes-browser-confirm-folder">
            OK
          </Button>
          <Button size="sm" variant="ghost" onClick={() => { setNewFolderMode(false); setNewFolderName(''); }} className="h-7 text-xs text-stone-400" data-testid="notes-browser-cancel-folder">
            <X className="h-3 w-3" />
          </Button>
        </div>
      )}

      <div className="space-y-0.5">
        {rootFolders.map((f: any) => renderFolder(f))}

        {unfiledNotes.length > 0 && (
          <div className="mt-2 pt-2 border-t border-stone-800/50">
            <div className="text-[10px] uppercase tracking-wider text-stone-600 px-2 mb-1">Unfiled</div>
            {unfiledNotes.map((note: any) => (
              <div
                key={note.id}
                className="flex items-center gap-1.5 py-1.5 px-2 rounded cursor-pointer hover:bg-stone-800/60 text-stone-300 text-sm transition-colors"
                onClick={() => onSelectNote(note.id)}
                data-testid={`notes-browser-note-${note.id}`}
              >
                <FileText className="h-3.5 w-3.5 text-stone-500 shrink-0" />
                <span className="truncate">{note.title || 'Untitled'}</span>
                {note.isPinned && <Pin className="h-3 w-3 text-amber-500 shrink-0" />}
              </div>
            ))}
          </div>
        )}

        {rootFolders.length === 0 && allNotes.length === 0 && (
          <div className="text-center py-8 text-stone-600 italic text-xs">
            No notes yet. Create one to get started.
          </div>
        )}
      </div>
    </div>
  );
}

type WorldBuilderSection = "home" | "encyclopedia" | "maps" | "timeline" | "calendar" | "graph" | "objects" | "realm";

const WORLD_BUILDER_SECTIONS: { key: WorldBuilderSection; label: string; icon: React.ElementType }[] = [
  { key: "home", label: "Home", icon: Home },
  { key: "encyclopedia", label: "Encyclopedia", icon: BookOpen },
  { key: "maps", label: "Maps", icon: MapIcon },
  { key: "timeline", label: "Timeline", icon: Clock },
  { key: "calendar", label: "Calendar", icon: Calendar },
  { key: "graph", label: "Graph", icon: Network },
  { key: "objects", label: "Objects", icon: Package },
  { key: "realm", label: "Realm", icon: LayoutIcon },
];

function renderWorldHomeContent(content: string) {
  const lines = content.split("\n");
  return lines.map((line, i) => {
    if (line.startsWith("### ")) return <h3 key={i} className="text-lg font-semibold text-amber-200/90 mt-6 mb-3 flex items-center gap-2"><span className="w-6 h-px bg-amber-500/40" />{line.slice(4)}</h3>;
    if (line.startsWith("## ")) return <h2 key={i} className="text-xl font-bold text-amber-100 mt-8 mb-3 pb-2 border-b border-amber-500/20">{line.slice(3)}</h2>;
    if (line.startsWith("# ")) return <h1 key={i} className="text-2xl font-bold text-stone-100 mt-8 mb-4 pb-2 border-b border-amber-500/30">{line.slice(2)}</h1>;
    if (line.startsWith("- ")) return <li key={i} className="ml-5 text-stone-300 text-sm list-disc marker:text-amber-500/50 leading-relaxed">{line.slice(2)}</li>;
    if (line.startsWith("---")) return <div key={i} className="my-8 flex items-center gap-4"><div className="flex-1 h-px bg-gradient-to-r from-transparent via-amber-500/30 to-transparent" /><Sparkles className="h-3 w-3 text-amber-500/40" /><div className="flex-1 h-px bg-gradient-to-r from-transparent via-amber-500/30 to-transparent" /></div>;
    if (line.trim() === "") return <div key={i} className="h-3" />;
    const formatted = line
      .replace(/\*\*(.+?)\*\*/g, '<strong class="text-stone-100 font-semibold">$1</strong>')
      .replace(/\*(.+?)\*/g, '<em class="text-amber-200/70">$1</em>');
    return <p key={i} className="text-stone-300 text-[15px] leading-[1.8]" dangerouslySetInnerHTML={{ __html: formatted }} />;
  });
}

function FloatingNotesEditor({
  campaignId,
  initialNoteId,
  onClose,
  campaignMembers,
  onViewCharacter,
  zIndex = 10500,
  onBringToFront,
  panelKey,
  isGm = false,
  defaultPosition,
  defaultSize = { width: 652, height: 480 },
}: {
  campaignId: string;
  initialNoteId: string | null;
  onClose: () => void;
  campaignMembers?: Array<{ id: string; userId: string; username: string }>;
  onViewCharacter?: (character: any) => void;
  zIndex?: number;
  onBringToFront?: () => void;
  panelKey?: string;
  isGm?: boolean;
  defaultPosition?: { x: number; y: number };
  defaultSize?: { width: number; height: number };
}) {
  // The panel's own chrome shows the open note's name directly (falling
  // back to a plain "Notes" while nothing's open yet) instead of a fixed
  // "Notes" label sitting above the panel's own note-header row repeating
  // the same title a second time - CampaignNotesPanel's copy is hidden
  // below (hideNoteHeader) now that this one covers it.
  const [openTitle, setOpenTitle] = useState<string | null>(null);
  return (
    <FloatingPanel
      open={true}
      onClose={onClose}
      title={<span className="text-amber-500">{openTitle || "Notes"}</span>}
      zIndex={zIndex}
      onBringToFront={onBringToFront}
      panelKey={panelKey}
      defaultPosition={defaultPosition}
      // Matches the character sheet's own opening size (the caller passes
      // sheetPanelWidth()/sheetPanelHeight(), which is per-system - CA's
      // sheet is a different shape than everyone else's).
      defaultSize={defaultSize}
      minWidth={360}
      minHeight={300}
    >
      <div className="h-full overflow-hidden" data-testid="floating-notes-editor">
        <CampaignNotesPanel
          campaignId={campaignId}
          onClose={onClose}
          isOpen={true}
          isGm={isGm}
          campaignMembers={campaignMembers}
          onViewCharacter={onViewCharacter}
          initialNoteId={initialNoteId}
          hideCloseButton={true}
          contentOnly={true}
          hideNoteHeader={true}
          onNoteTitleChange={setOpenTitle}
        />
      </div>
    </FloatingPanel>
  );
}

function RulerInput({ value, onChange, ...rest }: { value: number; onChange: (v: number) => void } & Omit<React.InputHTMLAttributes<HTMLInputElement>, 'onChange' | 'value' | 'type'>) {
  const [draft, setDraft] = React.useState<string | null>(null);
  const display = draft !== null ? draft : String(value);
  return (
    <input
      type="number"
      {...rest}
      value={display}
      onChange={(e) => {
        setDraft(e.target.value);
        const n = Number(e.target.value);
        if (e.target.value !== '' && Number.isFinite(n) && n >= 0) onChange(n);
      }}
      onBlur={() => setDraft(null)}
    />
  );
}

// Experimental: the pinned player tracker's layout. 'OGPT' ("OG Player
// Tracker") is the original top-of-screen horizontal layout - left fully
// intact below - and 'vertical-left' is a new left-side vertical strip
// being tried. Flip this one constant back to 'OGPT' to revert; nothing
// else needs to change since the old code path is untouched.
const PLAYER_TRACKER_LAYOUT: 'OGPT' | 'vertical-left' = 'vertical-left';

export default function Campaign() {
  const [location, setLocation] = useLocation();
  const search = useSearch();
  const [match, params] = useRoute("/campaign/:id");
  const queryParams = new URLSearchParams(search);
  const isNew = queryParams.get("new") === "true";
  const isIncognitoMode = queryParams.get("incognito") === "true";
  const spectatorMode = queryParams.get("spectator") === "1";
  // When spectating, follow the host's camera by default. Use `?spectator=1&follow=0`
  // (or "off"/"none") to allow the spectator to roam the map freely. Pass a specific
  // userId via `?spectator=1&follow=<userId>` to mirror that player's broadcast.
  const spectatorFollowParamRaw = queryParams.get("follow") || "host";
  const spectatorFollowParam = spectatorFollowParamRaw.toLowerCase();
  const spectatorFollowDisabled = spectatorFollowParam === "0" || spectatorFollowParam === "off" || spectatorFollowParam === "none";
  const spectatorFollowInitial = spectatorMode && !spectatorFollowDisabled;
  const [spectatorFollow, setSpectatorFollow] = useState(spectatorFollowInitial);
  // Selected user to mirror. 'host' means whichever member is the campaign GM.
  const spectatorFollowUserIdInitial = (() => {
    if (!spectatorMode) return 'host';
    if (spectatorFollowDisabled) return 'host';
    if (spectatorFollowParam === 'host' || spectatorFollowParam === '1' || spectatorFollowParam === 'on') return 'host';
    return spectatorFollowParamRaw;
  })();
  const [spectatorFollowUserId, setSpectatorFollowUserId] = useState<string>(spectatorFollowUserIdInitial);
  // Bumps every few seconds while spectating a specific member so the badge can
  // reflect "not broadcasting" status without a viewport_update event.
  const [spectatorBadgeTick, setSpectatorBadgeTick] = useState(0);
  useEffect(() => {
    if (!spectatorMode) return;
    if (!spectatorFollow) return;
    if (spectatorFollowUserId === 'host') return;
    const id = setInterval(() => setSpectatorBadgeTick((t) => t + 1), 2000);
    return () => clearInterval(id);
  }, [spectatorMode, spectatorFollow, spectatorFollowUserId]);
  const campaignId = params?.id;

  const exitSpectatorMode = useCallback(() => {
    if (typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    url.searchParams.delete("spectator");
    const newPath = url.pathname + (url.search ? url.search : "") + url.hash;
    setLocation(newPath);
  }, [setLocation]);

  const { user, isAdmin } = useAuth();
  const { toast } = useToast();
  const queryClient = useQueryClient();
  const hasCreatedRef = useRef(false);
  const wsConnectedRef = useRef(false);
  const isMobile = useIsMobile();

  const [character, setCharacter] = useState<any>(null);
  const [tokens, setTokens] = useState<any[]>([]);
  const [inspectedChar, setInspectedChar] = useState<any>(null);
  // Note: Player character display is now handled solely by 'character' state (set via Assign button)
  const [currentMap, setCurrentMap] = useState(battleMapImage1);
  const [createdCampaignId, setCreatedCampaignId] = useState<string | null>(null);
  const [currentView, setCurrentView] = useState({ x: 0, y: 0, zoom: 1 });
  const currentViewRef = useRef(currentView);
  useEffect(() => { currentViewRef.current = currentView; }, [currentView]);
  const [cameraTarget, setCameraTarget] = useState<{ x: number; y: number; zoom: number } | null>(null);

  // GM-only: list of currently connected public spectators (token-based) and
  // the open/closed state of the GM Spectators control panel.
  type ConnectedSpectator = {
    sessionId: string;
    label: string;
    joinedAt: number;
    directive: { follow: 'host' | 'free' | string; revealFog: boolean };
  };
  const [connectedSpectators, setConnectedSpectators] = useState<ConnectedSpectator[]>([]);
  const [showSpectatorsPanel, setShowSpectatorsPanel] = useState(false);
  const lastViewStateRef = useRef<{ x: number; y: number; zoom: number }>({ x: 0, y: 0, zoom: 1 });
  const fogCameraCenteredRef = useRef<string | null>(null);
  const [scenesManagementOpen, setScenesManagementOpen] = useState(false);
  const [newSceneName, setNewSceneName] = useState("");
  const [campaignSpeciesOpen, setCampaignSpeciesOpen] = useState(false);
  const [editingSpecies, setEditingSpecies] = useState<CampaignSpecies | null>(null);
  const [speciesFormOpen, setSpeciesFormOpen] = useState(false);
  const [deletingSpecies, setDeletingSpecies] = useState<CampaignSpecies | null>(null);
  const [openCharacterSheets, setOpenCharacterSheets] = useState<any[]>([]);
  // Live character-to-character trades this client has a floating panel open
  // for - populated either by initiating one (right-click a tracker chip ->
  // Trade) or by a `trade_created`/`trade_updated` websocket broadcast that
  // involves a character this user controls.
  const [openTradeIds, setOpenTradeIds] = useState<string[]>([]);
  const [characterSheetDefaultTab, setCharacterSheetDefaultTab] = useState("overview");
  // Tracks the active tab per open character sheet. The floating panel's
  // one-time fit-to-content measurement runs against whichever tab is active
  // on first render, so opening straight to the requested tab (instead of a
  // hardcoded "tallest tab" guess used only to seed sizing) means the panel
  // is sized for what the user actually sees, not a stand-in that has to be
  // kept manually in sync as tabs grow, switching tabs later just scrolls.
  const [charSheetActiveTabs, setCharSheetActiveTabs] = useState<Record<string, string>>({});

  // Double-click the character sheet panel's title to rename it inline -
  // the only place the name is still editable now that it's gone from the
  // Overview tab. Keyed by character id so at most one sheet is mid-edit.
  const [editingSheetNameId, setEditingSheetNameId] = useState<string | null>(null);
  const [sheetNameDraft, setSheetNameDraft] = useState('');

  // Helper functions for managing multiple open character sheets
  const openCharacterSheet = (char: any, tab: string = "overview") => {
    setOpenCharacterSheets(prev => {
      if (prev.some(c => c.id === char.id)) return prev;
      return [...prev, char];
    });
    setCharSheetActiveTabs(prev => ({ ...prev, [char.id]: tab }));
    bringToFront(`char-${char.id}`);
  };
  
  // Character sheet panel proportions.
  //
  // C.A.'s sheet is laid out in rows of chips beside a portrait, so it wants
  // to be wide and comparatively short - at the old 652 the chip rows were
  // cramped and the panel read as a tall column. The other systems keep the
  // size they had.
  //
  // Docked notes are deliberately NARROWER than the sheet rather than a
  // second panel of the same width: a note is something you read alongside
  // the sheet, not a second sheet.
  //
  // C.A.'s is 5% narrower and 5% taller than its own previous size. The
  // docked-notes width is a ratio of the sheet's, so it comes down with it.
  // The other systems keep theirs: they are already a quarter smaller than
  // C.A.'s was, and shrinking them further only risks pushing their tabs
  // into a scroll for no one who asked.
  const CA_SHEET_WIDTH = 752;
  const CA_SHEET_HEIGHT = 491;
  const DEFAULT_SHEET_WIDTH = 652;
  const DEFAULT_SHEET_HEIGHT = 480;
  const DOCKED_NOTES_RATIO = 0.7;

  const sheetPanelWidth = () => (isCA ? CA_SHEET_WIDTH : DEFAULT_SHEET_WIDTH);
  const sheetPanelHeight = () => (isCA ? CA_SHEET_HEIGHT : DEFAULT_SHEET_HEIGHT);
  const dockedNotesWidth = () => Math.round(sheetPanelWidth() * DOCKED_NOTES_RATIO);

  const closeCharacterSheet = (charId: string) => {
    setOpenCharacterSheets(prev => prev.filter(c => c.id !== charId));
    const forget = (prev: Record<string, string>) => {
      if (!(charId in prev)) return prev;
      const next = { ...prev };
      delete next[charId];
      return next;
    };
    setCharSheetActiveTabs(forget);
    // Notes opened from this sheet go with it; otherwise reopening the sheet
    // came back with a note pane still stuck to the side of it.
    setDockedCharNotes(forget);
    setOverlayCharNotes(forget);
  };

  // Item-detail / spellbook panels are hosted here (not inside the character
  // sheet) so they stay open/independent when a character sheet is closed.
  // Multiple item panels AND multiple spellbook panels can be open at once
  // (each keyed by character+item id); reopening an already-open one just
  // brings it to the front.
  const [detachedItemPanels, setDetachedItemPanels] = useState<any[]>([]);
  const [detachedSpellbookPanels, setDetachedSpellbookPanels] = useState<any[]>([]);
  // Docks an item note alongside its DetachedItemDetailPanel (mirrors
  // dockedCharNotes below, but keyed by that panel's panelKey) when a note
  // linked to an item is opened from the sidebar rather than the item's own
  // Notes button.
  const [detachedItemDockedNotes, setDetachedItemDockedNotes] = useState<Record<string, string>>({});

  const openDetachedItemDetail = (character: any, item: any, isNew?: boolean) => {
    const panelKey = itemPanelKey(character.id, item.id);
    setDetachedItemPanels(prev => openItemPanel(prev, character, item, isNew));
    bringToFront(panelKey);
  };
  const closeDetachedItemDetail = (panelKey: string) => {
    setDetachedItemPanels(prev => closeItemPanel(prev, panelKey));
  };
  const openDetachedSpellbook = (character: any, item: any) => {
    const panelKey = `spellbook-${character.id}-${item.id}`;
    setDetachedSpellbookPanels(prev => {
      if (prev.some(p => p.panelKey === panelKey)) {
        bringToFront(panelKey);
        return prev;
      }
      return [...prev, { character, item, panelKey, offsetIndex: prev.length }];
    });
    bringToFront(panelKey);
  };
  const closeDetachedSpellbook = (panelKey: string) => {
    setDetachedSpellbookPanels(prev => prev.filter(p => p.panelKey !== panelKey));
  };
  
  const [showCampaignDialog, setShowCampaignDialog] = useState(false);
  const [newCampaignName, setNewCampaignName] = useState("");
  // Admins keep the historical default; everyone else starts on the first
  // system they're actually allowed to pick (see selectableSystemSlugs).
  const [newCampaignSystem, setNewCampaignSystem] = useState<string>(
    () => (isAdmin ? DEFAULT_SYSTEM_SLUG : PUBLIC_SYSTEM_SLUGS[0]),
  );
  const creatableSystems = selectableSystemSlugs(isAdmin);
  // `isAdmin` resolves after mount, so a viewer who turns out not to be an
  // admin can be sitting on a system that just disappeared from the list.
  useEffect(() => {
    if (!creatableSystems.includes(newCampaignSystem as SystemSlug)) {
      setNewCampaignSystem(creatableSystems[0]);
    }
  }, [isAdmin, newCampaignSystem]);
  
  // Selection mode state for battlemap interactions
  const [selectionMode, setSelectionMode] = useState<SelectionMode>('select');
  const [targetedTokenId, setTargetedTokenId] = useState<string | null>(null);
  const [selectedTokenId, setSelectedTokenId] = useState<string | null>(null);
  const [detonatableGridTarget, setDetonatableGridTarget] = useState<{ x: number; y: number } | null>(null);

  // Ruler / AOE measurement tool state (pure measurement layer, no damage)
  const [rulerShape, setRulerShape] = useState<RulerShape>('cone');
  // When on (default), circle/square markers center on the nearest grid cell
  // and cone/line markers aim along the nearest 45° increment, instead of
  // following the raw cursor position/angle exactly.
  const [rulerSnapToGrid, setRulerSnapToGrid] = useState(true);
  const [rulerDims, setRulerDims] = useState({
    coneLength: 15,
    coneArc: 15,
    lineLength: 30,
    lineWidth: 5,
    squareSide: 15,
    circleRadius: 15,
  });
  const [rulerPreview, setRulerPreview] = useState<{ x: number; y: number } | null>(null);
  const [myRulerMarkers, setMyRulerMarkers] = useState<RulerMarker[]>([]);
  const [otherRulerMarkers, setOtherRulerMarkers] = useState<Map<string, RulerMarker[]>>(new Map());
  const selectionModeRef = useRef<SelectionMode>('select');
  
  // Active beacons state - temporary pulsating rings on grid cells
  const [activeBeacons, setActiveBeacons] = useState<Array<{
    id: string;
    gridX: number;
    gridY: number;
    username: string;
    beaconColor?: string;
    // C.A. only: the aura the server resolved from the pinging player's
    // assigned character, drawn inside the ring - the far end of its gradient
    // and which way that runs along with it.
    beaconColor2?: string | null;
    beaconAngle?: number;
    beaconShape?: string;
  }>>([]);
  
  // Beacon color picker dialog state
  const [beaconColorDialogOpen, setBeaconColorDialogOpen] = useState(false);
  const [pendingBeaconColor, setPendingBeaconColor] = useState('#FBB524');
  
  // Initiative tracker state
  const [initiativeTrackerOpen, setInitiativeTrackerOpen] = useState(false);
  
  // Dice roller state
  const battlemapContainerRef = useRef<HTMLDivElement>(null);

  // DC save prompt popup state
  const [dcSavePrompt, setDcSavePrompt] = useState<{
    targetCharacterId: string;
    saveRequestId: string;
    spellName: string;
    saveAttribute: string;
    saveDc: number;
    damage: number;
    damageType: string;
    saveSuccessEffect: string;
    casterName: string;
    isHealing: boolean;
  } | null>(null);
  const [dcSaveModifier, setDcSaveModifier] = useState(0);
  const [dcSaveAdvantage, setDcSaveAdvantage] = useState(false);
  const [dcSaveDisadvantage, setDcSaveDisadvantage] = useState(false);
  const saveRollResolverRef = useRef<Map<string, (result: { saved: boolean; roll: number; total: number }) => void>>(new Map());

  const handleRequestSaveRoll = useCallback((params: {
    targetCharacterId: string;
    targetUserId: string;
    spellName: string;
    saveAttribute: string;
    saveDc: number;
    damage: number;
    damageType: string;
    saveSuccessEffect: string;
    casterName: string;
    isHealing: boolean;
  }) => {
    return new Promise<{ saved: boolean; roll: number; total: number }>((resolve) => {
      const saveRequestId = `${params.targetCharacterId}_${Date.now()}`;
      saveRollResolverRef.current.set(saveRequestId, resolve);
      
      const isLocalTarget = params.targetUserId === user?.id;
      
      if (isLocalTarget) {
        setDcSavePrompt({
          targetCharacterId: params.targetCharacterId,
          saveRequestId,
          spellName: params.spellName,
          saveAttribute: params.saveAttribute,
          saveDc: params.saveDc,
          damage: params.damage,
          damageType: params.damageType,
          saveSuccessEffect: params.saveSuccessEffect,
          casterName: params.casterName,
          isHealing: params.isHealing,
        });
      } else {
        gameWs.send({
          type: 'dc_save_prompt',
          campaignId: campaignId,
          targetCharacterId: params.targetCharacterId,
          targetUserId: params.targetUserId,
          saveRequestId,
          spellName: params.spellName,
          saveAttribute: params.saveAttribute,
          saveDc: params.saveDc,
          damage: 0,
          damageType: params.damageType,
          saveSuccessEffect: params.saveSuccessEffect,
          casterName: params.casterName,
          isHealing: params.isHealing,
        });
      }
    });
  }, [user?.id, campaignId]);

  // Add Token dialog state
  const [addTokenDialogOpen, setAddTokenDialogOpen] = useState(false);
  
  // Click-to-place token state
  const [placingCharacterId, setPlacingCharacterId] = useState<string | null>(null);
  const [longPressedToken, setLongPressedToken] = useState<any>(null);
  const [showTokenVisionPanel, setShowTokenVisionPanel] = useState(false);
  
  // GM viewing scene state (separate from active scene for players)
  const [gmViewingSceneId, setGmViewingSceneId] = useState<string | null>(null);
  // Player temporary scene viewing (via map pin scene links)
  const [playerViewingSceneId, setPlayerViewingSceneId] = useState<string | null>(null);
  
  // Scene folder state
  const [expandedSceneFolders, setExpandedSceneFolders] = useState<Set<string>>(new Set());
  const [newSceneFolderName, setNewSceneFolderName] = useState('');
  const [editingSceneFolderId, setEditingSceneFolderId] = useState<string | null>(null);
  const [editingSceneFolderName, setEditingSceneFolderName] = useState('');
  const [draggingSceneId, setDraggingSceneId] = useState<string | null>(null);
  
  // GM Character Hotbar state (5 slots for quick character access)
  const [gmCharacterHotbar, setGmCharacterHotbar] = useState<(string | null)[]>([null, null, null, null, null]);
  const [hotbarSelectorOpen, setHotbarSelectorOpen] = useState<number | null>(null);
  const gmHotbarRef = useRef<HTMLDivElement>(null);
  const [gmHotbarHidden, setGmHotbarHidden] = useState(false);
  
  // Sandbox panel state
  const [sandboxSceneSettingsOpen, setSandboxSceneSettingsOpen] = useState(false);
  const [openSandboxSheets, setOpenSandboxSheets] = useState<Array<{ id: string; name: string; type: 'actor' | 'template'; templateId?: string | null; data?: string }>>([]);

  interface SandboxHotbarSlot {
    type: 'roll' | 'sheet' | 'empty';
    actorId?: string;
    actorName?: string;
    propertyKey?: string;
    rollFormula?: string;
    buttonLabel?: string;
    buttonColor?: string;
    embeddedItemId?: string;
    embeddedItemName?: string;
    templateId?: string;
  }

  const SANDBOX_HOTBAR_SIZE = 8;

  const [sandboxHotbar, setSandboxHotbar] = useState<SandboxHotbarSlot[]>(() => {
    try {
      const key = `sandbox-hotbar-${campaignId}-${user?.id}`;
      const saved = localStorage.getItem(key);
      if (saved) return JSON.parse(saved);
    } catch {}
    return Array.from({ length: SANDBOX_HOTBAR_SIZE }, () => ({ type: 'empty' as const }));
  });

  const [sandboxHotbarVisible, setSandboxHotbarVisible] = useState(true);
  const [hotbarConfigSlot, setHotbarConfigSlot] = useState<number | null>(null);

  const floatingZIndicesRef = useRef<Record<string, number>>({});
  // Delegate to the single shared stacking counter in FloatingPanel so the
  // call-site-wired panels and self-raising panels never drift apart.
  const bringToFront = useCallback((panelKey: string) => {
    const z = bringFloatingPanelToFront(panelKey);
    floatingZIndicesRef.current[panelKey] = z;
  }, []);

  // Map pin editor state
  const [showMapPinEditor, setShowMapPinEditor] = useState(false);
  const [pinPlaceMode, setPinPlaceMode] = useState(false);
  const [pinMoveMode, setPinMoveMode] = useState(false);
  const [pinSnapToGrid, setPinSnapToGrid] = useState(false);
  const [editingPin, setEditingPin] = useState<any | null>(null);
  const [pinFormData, setPinFormData] = useState({
    x: 0, y: 0, label: '', color: '#f59e0b', icon: 'pin',
    pinType: 'text_reveal' as 'text_reveal' | 'scene_link',
    textContent: '', targetSceneId: '', isShop: false,
  });
  const [showPinForm, setShowPinForm] = useState(false);

  // Shop state
  const [shopPin, setShopPin] = useState<any | null>(null);
  const [shopTab, setShopTab] = useState<'buy' | 'sell'>('buy');
  const [haggleRoll, setHaggleRoll] = useState<number | null>(null);
  const [sellPercentage, setSellPercentage] = useState(80);
  const [sellCurrencyName, setSellCurrencyName] = useState<string>('');
  const [shopCharacterId, setShopCharacterId] = useState<string>('');
  const [shopEditingPin, setShopEditingPin] = useState<any | null>(null);
  const [shopItemForm, setShopItemForm] = useState({ name: '', description: '', price: 0, quantity: -1 });
  const [editingShopItemId, setEditingShopItemId] = useState<string | null>(null);
  const [shopEditorTab, setShopEditorTab] = useState<'inventory' | 'import' | 'rolls'>('inventory');
  const [selectedTemplateIds, setSelectedTemplateIds] = useState<Set<string>>(new Set());
  const [templateSearch, setTemplateSearch] = useState('');
  const [shopImportTypeFilter, setShopImportTypeFilter] = useState('all');
  const [shopImportRarityFilter, setShopImportRarityFilter] = useState('all');
  const [viewingShopItem, setViewingShopItem] = useState<any | null>(null);

  const [v3SpellManagerOpen, setV3SpellManagerOpen] = useState(false);
  const [v3PendingCount, setV3PendingCount] = useState(0);

  // Floating notes panels - each open note gets its own independent
  // floating window (like character sheets do via openCharacterSheets)
  // rather than one shared slot that the next note opened replaces.
  const [floatingNoteIds, setFloatingNoteIds] = useState<string[]>([]);
  const openFloatingNote = (noteId: string) => {
    setFloatingNoteIds(prev => (prev.includes(noteId) ? prev : [...prev, noteId]));
    bringToFront(`notes-${noteId}`);
  };
  const closeFloatingNote = (noteId: string) => {
    setFloatingNoteIds(prev => prev.filter(id => id !== noteId));
  };
  // Timelines has no tab bar to live in now that the sidebar is nav-only -
  // opened from its right-click menu item into its own floating panel.
  const [timelinesFloatingOpen, setTimelinesFloatingOpen] = useState(false);
  // Character/item-sheet "Notes" button: on mobile the sheet already lives
  // inside a modal Dialog (body pointer-events:none), so a detached
  // FloatingPanel would render dead - see the trustedPlayer comment on the
  // mobile CharacterSheet below. Instead this swaps the dialog's content to
  // the notes view in place. Only one sheet is ever open on mobile at a
  // time (character or, nested, an item within it), so a single slot here
  // covers both - it just needs a noteId, not which entity it came from.
  const [mobileNotesFor, setMobileNotesFor] = useState<{ noteId: string } | null>(null);
  // Mobile's generic (not sheet-attached) Notes button: a full-screen
  // Obsidian-style flow - browse (navOnly) until a note is tapped, then that
  // note fills the screen (contentOnly, no nav chrome), with its own close
  // button stepping back to the browse list rather than exiting outright.
  const [mobileNotesNav, setMobileNotesNav] = useState<{ noteId: string | null } | null>(null);
  // Desktop: a character's notes dock inline (as a sibling pane inside that
  // character's own FloatingPanel) rather than opening a separate floating
  // window - keyed by characterId so multiple open sheets can each have
  // their own docked note independently.
  const [dockedCharNotes, setDockedCharNotes] = useState<Record<string, string>>({});
  // Whether each open character sheet's FloatingPanel is currently
  // fullscreen (always true on mobile, toggleable on desktop) - lets the
  // sheet's fixed-pixel-width wrapper below switch to filling the panel
  // instead of staying pinned to its normal width, which otherwise left a
  // bare gap next to the sheet whenever the panel grew to fill the screen.
  const [fullscreenCharSheets, setFullscreenCharSheets] = useState<Record<string, boolean>>({});
  // The same note, over the sheet instead of beside it: the panel keeps its
  // width and the sheet stays mounted underneath, so tabs and scroll position
  // survive going in and out of the note.
  const [overlayCharNotes, setOverlayCharNotes] = useState<Record<string, string>>({});

  // The three lists every notes surface reads: the folder tree, the notes in
  // the open folder, and the flat set the sidebar's tree is built from.
  const invalidateNoteQueries = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ["/api/notes"] });
    queryClient.invalidateQueries({ queryKey: ["/api/notes/all"] });
    queryClient.invalidateQueries({ queryKey: ["/api/notes/folders"] });
  }, [queryClient]);

  // The socket subscription is set up once and must not tear down and rebuild
  // every time this identity changes, so it reads through a ref.
  const invalidateNoteQueriesRef = useRef(invalidateNoteQueries);
  useEffect(() => { invalidateNoteQueriesRef.current = invalidateNoteQueries; }, [invalidateNoteQueries]);

  // Which note belongs to which sheet, remembered for the session.
  //
  // Every press of a Notes button went to the server for the note's id before
  // anything could appear, so opening always cost a round trip and closing
  // then reopening cost another. The lookup is get-or-create and its answer
  // never changes for a given entity, so it only has to be asked once.
  const entityNoteIds = useRef<Map<string, string>>(new Map());
  const entityNoteId = async (
    entityType: 'character-sheet' | 'item-sheet' | 'character-ability',
    entityId: string,
    name: string,
  ) => {
    const key = `${entityType}:${entityId}`;
    const known = entityNoteIds.current.get(key);
    if (known) return known;
    const note = await api.getOrCreateEntityNote(effectiveCampaignId!, entityType, entityId, name);
    entityNoteIds.current.set(key, note.id);
    // This route creates a note when there isn't one, and nothing local told
    // the cache - so a note born from a sheet's Notes button stayed missing
    // from the sidebar until a reload.
    invalidateNoteQueries();
    return note.id;
  };

  // C.A. characters have two sheet notes, not one: the character's own, and
  // the one their Ability is written in. Which one the Notes button opens is
  // whichever tab the sheet is on, so pressing it on the Ability tab while
  // the character note is docked swaps the pane over rather than shutting it.
  const handleOpenCharacterNotes = async (
    char: any,
    variant: 'sheet' | 'ability' = 'sheet',
    mode: 'dock' | 'over' = 'dock',
  ) => {
    if (!effectiveCampaignId || !char?.id) return;
    const entityType = variant === 'ability' ? 'character-ability' : 'character-sheet';
    const title = variant === 'ability'
      ? (String(char?.caAbilityName || '').trim() || `${char.name}'s Ability`)
      : char.name;
    try {
      // The id is remembered after the first press, so the toggle stays
      // instant; only the very first open of a note costs a round trip.
      const known = entityNoteIds.current.get(`${entityType}:${char.id}`);
      const noteId = known || await entityNoteId(entityType as any, char.id, title);
      if (isMobile) {
        setMobileNotesFor({ noteId });
        return;
      }
      // Each button toggles its own way of showing the note, and turns the
      // other one off - two copies of the same note either side of the sheet
      // is not a layout anyone asked for.
      const [open, setOpen, closeOther] = mode === 'over'
        ? [overlayCharNotes, setOverlayCharNotes, setDockedCharNotes]
        : [dockedCharNotes, setDockedCharNotes, setOverlayCharNotes];
      const drop = (prev: Record<string, string>) => { const next = { ...prev }; delete next[char.id]; return next; };
      closeOther(drop);
      if (open[char.id] === noteId) {
        setOpen(drop);
        return;
      }
      setOpen(prev => ({ ...prev, [char.id]: noteId }));
    } catch (e: any) {
      console.error('Failed to open character notes:', e);
      toast({ title: "Couldn't open notes", description: e?.message || "Please try again.", variant: "destructive" });
    }
  };
  const handleOpenItemNotes = async (item: any) => {
    if (!effectiveCampaignId || !item?.id) return;
    try {
      const noteId = await entityNoteId('item-sheet', item.id, item.name);
      if (isMobile) {
        setMobileNotesFor({ noteId });
        return;
      }
      // The sheet's Notes button is a toggle, the way the character one is:
      // pressing it again puts THIS item's notes away - it no longer touches
      // any other floating note window that happens to be open.
      if (floatingNoteIds.includes(noteId)) {
        closeFloatingNote(noteId);
      } else {
        openFloatingNote(noteId);
      }
    } catch (e: any) {
      console.error('Failed to open item notes:', e);
      toast({ title: "Couldn't open notes", description: e?.message || "Please try again.", variant: "destructive" });
    }
  };
  // A note clicked in the sidebar that's linked to a character/item sheet
  // should open docked alongside that sheet (same docking used by the
  // sheet's own Notes button) rather than as a generic floating note panel.
  const handleOpenEntityNoteFromSidebar = async (
    entityType: 'character-sheet' | 'item-sheet' | 'character-ability',
    entityId: string,
    noteId: string,
  ) => {
    try {
      if (entityType === 'character-sheet' || entityType === 'character-ability') {
        const char = (characters as any[] | undefined)?.find((c: any) => c.id === entityId) || await api.getCharacter(entityId);
        if (!char) return;
        openCharacterSheet(char);
        // An ability note belongs to the Ability tab, so the sheet opens on it.
        if (entityType === 'character-ability') setCharSheetActiveTabs(prev => ({ ...prev, [char.id]: 'ability' }));
        setDockedCharNotes(prev => ({ ...prev, [char.id]: noteId }));
      } else {
        const item = await api.getItem(entityId);
        if (!item.characterId) return;
        const owner = (characters as any[] | undefined)?.find((c: any) => c.id === item.characterId) || await api.getCharacter(item.characterId);
        if (!owner) return;
        openDetachedItemDetail(owner, item);
        setDetachedItemDockedNotes(prev => ({ ...prev, [itemPanelKey(owner.id, item.id)]: noteId }));
      }
    } catch (e: any) {
      console.error('Failed to open entity note:', e);
      toast({ title: "Couldn't open note", description: e?.message || "Please try again.", variant: "destructive" });
    }
  };
  const [globalSearchOpen, setGlobalSearchOpen] = useState(false);
  // Notes, given the whole screen: several open at once as windows you can
  // move, resize and tile. Everything in it is the same live note the side
  // panel shows, so leaving it changes nothing but the amount of room.
  const [notesWorkspaceOpen, setNotesWorkspaceOpen] = useState(false);
  const [sidePanelInitialNoteId, setSidePanelInitialNoteId] = useState<string | null>(null);
  const sidePanelNoteOpenCounterRef = useRef(0);
  const [searchPreviewItems, setSearchPreviewItems] = useState<any[]>([]);
  const [searchPreviewSpells, setSearchPreviewSpells] = useState<any[]>([]);

  // Unified side panel state (campaignDefaultPanel and useEffect moved after campaign query declaration)
  type SidePanelTab = 'characters' | 'initiative' | 'chat' | 'notes' | 'settings' | 'scene' | 'soundscape' | 'ledger' | 'deck' | null;

  // The whole left edge is one column of buttons at one 8px rhythm, but it is
  // built by three components that don't know about each other: this file's
  // top-left toolbar, SelectionModeButtons, and BattleMap's own camera/token
  // buttons. The last two used to carry hardcoded tops (176px and 272px)
  // tuned for a two-button toolbar, so the moment that count changed - the
  // dice roller leaving, Swampy's two arriving - the column grew holes.
  // Everything below is derived from these three numbers now.
  const LEFT_TOOLBAR_TOP = 16;      // the column's own `top-4`
  // 40, and every button in every rail is now that square: the icon variant
  // is 36, so each rail button used to come up 4px short of what this says
  // and the gap between this column and the map's tools below it came out at
  // 16 instead of 8. They all carry an explicit h-10 w-10 now.
  const LEFT_TOOLBAR_BUTTON = 40;
  const LEFT_TOOLBAR_GAP = 8;       // the column's `gap-2`
  const [activeSidePanel, setActiveSidePanel] = useState<SidePanelTab>(() => {
    if (typeof window !== 'undefined' && window.innerWidth < 768) return null;
    return 'characters';
  });
  const [sidePanelMinimized, setSidePanelMinimized] = useState(false);
  const defaultPanelAppliedRef = useRef(false);
  const sidePanelOpen = activeSidePanel !== null && !sidePanelMinimized;
  const chatOpen = activeSidePanel === 'chat' && !sidePanelMinimized;
  // The side panel docks flush to the right edge by default (which is also
  // what all the battlemap layout math - toolbar/hotbar offsets, chat-open
  // margins - reserves space for), but its header can be dragged to float
  // it anywhere on desktop. The drag only offsets it visually via transform;
  // the reserved layout space stays put at the default docked position, and
  // "reset position" snaps it back there.
  const [sidePanelDragOffset, setSidePanelDragOffset] = useState({ x: 0, y: 0 });
  const sidePanelDragStateRef = useRef<{ dragging: boolean; startX: number; startY: number; baseX: number; baseY: number }>({ dragging: false, startX: 0, startY: 0, baseX: 0, baseY: 0 });
  const handleSidePanelDragStart = useCallback((e: React.PointerEvent) => {
    if ((e.target as HTMLElement).closest('[data-no-drag]')) return;
    sidePanelDragStateRef.current = { dragging: true, startX: e.clientX, startY: e.clientY, baseX: sidePanelDragOffset.x, baseY: sidePanelDragOffset.y };
    (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
  }, [sidePanelDragOffset]);
  const handleSidePanelDragMove = useCallback((e: React.PointerEvent) => {
    if (!sidePanelDragStateRef.current.dragging) return;
    const dx = e.clientX - sidePanelDragStateRef.current.startX;
    const dy = e.clientY - sidePanelDragStateRef.current.startY;
    setSidePanelDragOffset({ x: sidePanelDragStateRef.current.baseX + dx, y: sidePanelDragStateRef.current.baseY + dy });
  }, []);
  const handleSidePanelDragEnd = useCallback((e: React.PointerEvent) => {
    if (!sidePanelDragStateRef.current.dragging) return;
    sidePanelDragStateRef.current.dragging = false;
    try { (e.currentTarget as HTMLElement).releasePointerCapture(e.pointerId); } catch {}
  }, []);
  
  // Reference spec calls for the Adventure Log sidebar to default to
  // roughly 350-380px - still freely resizable afterward via the drag handle.
  const [notesPanelWidth, setNotesPanelWidth] = useState(370);
  const effectivePanelWidth = notesPanelWidth;

  const handleToggleNotesPanel = useCallback(() => {
    if (activeSidePanel === 'notes' && !sidePanelMinimized) {
      setSidePanelMinimized(true);
    } else {
      setActiveSidePanel('notes');
      setSidePanelMinimized(false);
    }
  }, [activeSidePanel, sidePanelMinimized]);

  const checkGmHotbarFit = useCallback(() => {
    if (isMobile) {
      setGmHotbarHidden(false);
      return;
    }
    const hotbarEl = gmHotbarRef.current;
    if (!hotbarEl) return;
    const hotbarRect = hotbarEl.getBoundingClientRect();
    const collisionEls = document.querySelectorAll('[data-collision-id]');
    let overlaps = false;
    collisionEls.forEach(el => {
      const elRect = el.getBoundingClientRect();
      if (
        hotbarRect.left < elRect.right &&
        hotbarRect.right > elRect.left &&
        hotbarRect.top < elRect.bottom &&
        hotbarRect.bottom > elRect.top
      ) {
        overlaps = true;
      }
    });
    if (sidePanelOpen) {
      const panelLeft = window.innerWidth - effectivePanelWidth;
      if (hotbarRect.right > panelLeft) {
        overlaps = true;
      }
    }
    setGmHotbarHidden(overlaps);
  }, [isMobile, sidePanelOpen, effectivePanelWidth]);

  useEffect(() => {
    requestAnimationFrame(checkGmHotbarFit);
    window.addEventListener('resize', checkGmHotbarFit);
    return () => window.removeEventListener('resize', checkGmHotbarFit);
  }, [checkGmHotbarFit, inspectedChar]);
  
  // State for notes panel resize dragging
  const [isResizingNotes, setIsResizingNotes] = useState(false);
  const notesResizeStartRef = useRef({ x: 0, width: 0 });
  
  // Handlers for notes panel resize (only on desktop)
  const handleNotesResizeStart = useCallback((e: React.PointerEvent) => {
    if (isMobile) return;
    e.preventDefault();
    setIsResizingNotes(true);
    notesResizeStartRef.current = { x: e.clientX, width: effectivePanelWidth };
    (e.target as HTMLElement).setPointerCapture(e.pointerId);
  }, [isMobile, effectivePanelWidth]);
  
  const handleNotesResizeMove = useCallback((e: React.PointerEvent) => {
    if (!isResizingNotes || isMobile) return;
    const dx = e.clientX - notesResizeStartRef.current.x;
    const newWidth = Math.max(300, Math.min(window.innerWidth * 0.8, notesResizeStartRef.current.width - dx));
    setNotesPanelWidth(newWidth);
  }, [isResizingNotes, isMobile]);
  
  const handleNotesResizeEnd = useCallback((e: React.PointerEvent) => {
    if (!isResizingNotes) return;
    setIsResizingNotes(false);
    (e.target as HTMLElement).releasePointerCapture(e.pointerId);
  }, [isResizingNotes]);
  
  // AoE targeting state
  const [aoeTargetState, setAoeTargetState] = useState<AoeTargetState>(createInitialAoeState());
  const [aoePanelPos, setAoePanelPos] = useState<{ x: number; y: number } | null>(null);
  const [pendingSandboxAoe, setPendingSandboxAoe] = useState<{
    rollFormula: string;
    hitFormula?: string;
    damageFormula?: string;
    context: Record<string, any>;
    actorName: string;
    buttonLabel: string;
  } | null>(null);
  
  // Other players' AoE targeting states (keyed by userId)
  const [otherPlayersAoe, setOtherPlayersAoe] = useState<Map<string, {
    userId: string;
    username: string;
    active: boolean;
    spellName?: string;
    spellAoe?: string;
    casterTokenId?: string;
    casterName?: string;
    center: { x: number; y: number };
    locked: boolean;
  }>>(new Map());
  
  // Other players' token targeting states (keyed by userId) - for GM visibility
  const [otherPlayersTargeting, setOtherPlayersTargeting] = useState<Map<string, {
    userId: string;
    username: string;
    targetTokenId: string | null;
    characterId?: string;
    characterName?: string;
  }>>(new Map());
  
  // Other players' viewport states (keyed by userId) - for GM visibility
  const [fogToolActive, setFogToolActive] = useState(false);

  const [gridCalibrationMode, setGridCalibrationMode] = useState(false);

  const [otherPlayersViewports, setOtherPlayersViewports] = useState<Map<string, {
    userId: string;
    username: string;
    viewportX: number;
    viewportY: number;
    viewportWidth: number;
    viewportHeight: number;
    zoom: number;
    beaconColor?: string;
    // Tab hidden for 5+ minutes - the GM overlay hides this entry rather
    // than showing a stale, no-longer-current view.
    hidden?: boolean;
  }>>(new Map());

  // Recent rolls campaign-wide, for the top-of-screen pinned-player bar.
  // Built from the same roll-notification events that already drive the
  // corner toast cards (local 'roll-notification' DOM event for the
  // acting user's own rolls, 'roll_notification' websocket broadcasts for
  // everyone else's) rather than parsing chat text, so each entry carries
  // a clean username and (when the roll was made as a specific character,
  // player or NPC alike) characterName straight from the source.
  const [rollFeed, setRollFeed] = useState<PinnedRollFeedEntry[]>([]);

  // Hydrate from the server's per-campaign roll cache on load/reconnect so
  // the tracker's memory survives a reload instead of starting empty every
  // time - it only resets when the GM clears chat (below).
  useEffect(() => {
    if (!campaignId) return;
    api.getRollFeed(campaignId).then((stored) => {
      if (!Array.isArray(stored) || stored.length === 0) return;
      const hydrated: PinnedRollFeedEntry[] = stored
        .filter((n: any) => n && typeof n.username === 'string')
        .map((n: any) => ({
          id: n.id || crypto.randomUUID(),
          userId: n.userId || undefined,
          username: n.username,
          characterName: n.characterName || undefined,
          text: n.label || '',
          total: typeof n.total === 'number' ? n.total : null,
          ts: typeof n.ts === 'number' ? n.ts : Date.now(),
          dieType: n.dieType || undefined,
          breakdown: typeof n.calculationBreakdown === 'string' ? n.calculationBreakdown : undefined,
          // These are the rolls that already happened. Flagged rather than
          // compared against a mount timestamp, because a row's `ts` can come
          // from the server while "now" comes from this machine, and two
          // clocks is not something to hang an animation on.
          historical: true,
        }));
      setRollFeed(hydrated.slice(0, 50));
    }).catch(() => {});
  }, [campaignId]);

  useEffect(() => {
    const addEntry = (n: any) => {
      if (!n || typeof n.username !== 'string') return;
      const entry: PinnedRollFeedEntry = {
        id: n.id || crypto.randomUUID(),
        userId: n.userId || undefined,
        username: n.username,
        characterName: n.characterName || undefined,
        text: n.label || '',
        total: typeof n.total === 'number' ? n.total : null,
        ts: typeof n.ts === 'number' ? n.ts : Date.now(),
        dieType: n.dieType || undefined,
        breakdown: typeof n.calculationBreakdown === 'string' ? n.calculationBreakdown : undefined,
      };
      setRollFeed(prev => (prev.some(p => p.id === entry.id) ? prev : [entry, ...prev].slice(0, 50)));
    };
    const handleLocal = (e: any) => addEntry(e.detail);
    window.addEventListener('roll-notification', handleLocal);
    const unsubscribe = gameWs.onMessage((data: any) => {
      if (data.type === 'roll_notification' && data.notification) addEntry(data.notification);
      // The top-left dice roller broadcasts `dice_roll` for the 3D animation
      // and carries its feed entry along, so those rolls land under the
      // roller's tracker card too instead of only spinning on the battlemap.
      if (data.type === 'dice_roll' && data.rollFeedEntry) addEntry(data.rollFeedEntry);
      // GM cleared chat - the pinned tracker's roll memory clears with it.
      if (data.type === 'chat_cleared') setRollFeed([]);
    });
    return () => {
      window.removeEventListener('roll-notification', handleLocal);
      unsubscribe();
    };
  }, []);

  const enterAoeMode = (spell: any, casterTokenId: string, pendingRollEntry?: any) => {
    const casterToken = tokens.find((t: any) => t.id === casterTokenId);
    const casterChar = characters ? (characters as any[]).find((c: any) => c.id === casterToken?.characterId) : null;
    
    const mergedSpell = { ...spell };
    if (pendingRollEntry) {
      if (pendingRollEntry.aoeShape) {
        mergedSpell.aoeShape = pendingRollEntry.aoeShape;
      }
      if (pendingRollEntry.aoeRange) {
        mergedSpell.aoeRange = pendingRollEntry.aoeRange;
      }
      if (pendingRollEntry.aoeShape && pendingRollEntry.aoeRange) {
        mergedSpell.aoe = `${pendingRollEntry.aoeShape}:${pendingRollEntry.aoeRange}`;
      }
      if (pendingRollEntry.range) {
        mergedSpell.rangeNum = pendingRollEntry.range;
      }
    }
    
    console.log('[AoE] enterAoeMode - spell.aoe:', mergedSpell.aoe, 'aoeShape:', mergedSpell.aoeShape, 'casterTokenId:', casterTokenId);
    
    setAoeTargetState({
      active: true,
      spell: mergedSpell,
      casterTokenId,
      center: { x: 0, y: 0 },
      locked: false,
      pendingRollEntry: pendingRollEntry || undefined,
      confirmed: false,
    });
    
    gameWs.sendAoeTargeting({
      active: true,
      spellName: mergedSpell.name,
      spellAoe: mergedSpell.aoe,
      casterTokenId,
      casterName: casterChar?.name || 'Unknown',
      center: { x: 0, y: 0 },
      locked: false,
    });
  };
  
  // Helper function to exit AoE mode
  const exitAoeMode = () => {
    setAoeTargetState(createInitialAoeState());
    setAoePanelPos(null);
    gameWs.clearAoeTargeting();
  };
  
  // Throttle ref for AoE updates to avoid rate limiting
  const lastAoeBroadcastRef = useRef<number>(0);
  
  // Escape key handler to cancel AoE mode
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && aoeTargetState.active) {
        exitAoeMode();
      }
    };
    
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [aoeTargetState.active]);

  // Global search: Alt+L by default (Settings > Keyboard shortcuts).
  useKeybind('panel.search', () => setGlobalSearchOpen((v) => !v));
  
  // Throttled viewport broadcasting - send viewport updates to other players
  // at most every 500ms. This has a trailing edge: a currentView change that
  // lands inside an already-active window schedules a deferred send instead
  // of being dropped, so the final state of a fast burst (e.g. a couple of
  // quick zoom-in/zoom-out flicks, each under 500ms apart) always eventually
  // goes out. Without the trailing edge, that final state was silently
  // discarded forever - nothing re-checks currentView once the window
  // reopens - which is why zooming looked like it never broadcast, and why
  // the GM's overlay could get stuck on a stale position after a few quick
  // back-and-forth moves.
  const lastViewportBroadcastRef = useRef<number>(0);
  const viewportSizeRef = useRef({ width: 0, height: 0 });

  useEffect(() => {
    // Update viewport size from battlemapContainerRef
    if (battlemapContainerRef.current) {
      viewportSizeRef.current = {
        width: battlemapContainerRef.current.clientWidth,
        height: battlemapContainerRef.current.clientHeight,
      };
    }

    const sendViewportNow = () => {
      lastViewportBroadcastRef.current = Date.now();
      // Calculate viewport size in world units (accounting for zoom)
      const vpWidth = viewportSizeRef.current.width / currentView.zoom;
      const vpHeight = viewportSizeRef.current.height / currentView.zoom;
      gameWs.sendViewport({
        viewportX: currentView.x,
        viewportY: currentView.y,
        viewportWidth: vpWidth,
        viewportHeight: vpHeight,
        zoom: currentView.zoom,
      });
    };

    const elapsed = Date.now() - lastViewportBroadcastRef.current;
    if (elapsed >= 500) {
      sendViewportNow();
      return;
    }
    const timeoutId = setTimeout(sendViewportNow, 500 - elapsed);
    return () => clearTimeout(timeoutId);
  }, [currentView]);

  // Tab-visibility tracking for the GM's "Show player screens" overlay: a
  // tab hidden for 5+ straight minutes is reported as hidden (GM stops
  // showing a stale view for someone who's stepped away); coming back at
  // any point clears it immediately and forces a fresh viewport broadcast
  // so the GM's overlay reflects where this tab actually is right away.
  useEffect(() => {
    let hiddenTimer: ReturnType<typeof setTimeout> | null = null;
    const HIDDEN_AFTER_MS = 5 * 60 * 1000;

    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden') {
        if (hiddenTimer) clearTimeout(hiddenTimer);
        hiddenTimer = setTimeout(() => {
          gameWs.sendViewportVisibility(false);
        }, HIDDEN_AFTER_MS);
      } else {
        if (hiddenTimer) {
          clearTimeout(hiddenTimer);
          hiddenTimer = null;
        }
        gameWs.sendViewportVisibility(true);
        // Reset the broadcast debounce gate so the next viewport goes out
        // immediately rather than waiting for the usual 500ms window.
        lastViewportBroadcastRef.current = 0;
        const vpWidth = viewportSizeRef.current.width / currentViewRef.current.zoom;
        const vpHeight = viewportSizeRef.current.height / currentViewRef.current.zoom;
        gameWs.sendViewport({
          viewportX: currentViewRef.current.x,
          viewportY: currentViewRef.current.y,
          viewportWidth: vpWidth,
          viewportHeight: vpHeight,
          zoom: currentViewRef.current.zoom,
        });
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (hiddenTimer) clearTimeout(hiddenTimer);
    };
  }, []);

  // Determine effective campaign ID (from URL or newly created)
  const effectiveCampaignId = campaignId || createdCampaignId;

  // Load campaign data from API (with incognito support for admins)
  const { data: campaign, isLoading: campaignLoading } = useQuery({
    queryKey: [`/api/campaigns/${effectiveCampaignId}`, isIncognitoMode && isAdmin, spectatorMode],
    queryFn: async () => {
      const url = isIncognitoMode && isAdmin 
        ? `/api/campaigns/${effectiveCampaignId}?incognito=true`
        : `/api/campaigns/${effectiveCampaignId}`;
      const headers: Record<string, string> = spectatorMode ? { 'X-Spectator-Mode': '1' } : {};
      const res = await fetch(url, { credentials: 'include', headers });
      if (!res.ok) throw new Error('Failed to load campaign');
      return res.json();
    },
    enabled: !!effectiveCampaignId && !isNew,
  });

  // Derive user's role from the campaign data returned by the server
  // This is more secure than relying on URL query params
  // For new campaigns being created, the creator is always GM
  const actualRole: 'gm' | 'player' = isNew 
    ? 'gm' 
    : (campaign && typeof campaign === 'object' && 'userRole' in campaign 
        ? ((campaign as any).userRole as 'gm' | 'player') 
        : 'player');
  // In spectator mode, always render with player-level visibility so GM-only data
  // (hidden tokens, walls, GM notes, etc.) is never exposed when casting to a TV
  // or sharing on stream, even if the viewer is actually the GM.
  const role: 'gm' | 'player' = spectatorMode ? 'player' : actualRole;

  // Get campaign's active scene ID (what players see)
  const campaignActiveSceneId = campaign && typeof campaign === 'object' && 'activeSceneId' in campaign ? (campaign as any).activeSceneId as string | null : null;

  const isSandbox = campaign && typeof campaign === 'object' && 'system' in campaign && (campaign as any).system === 'sandbox';
  const isAAV2 = campaign && typeof campaign === 'object' && 'system' in campaign && ((campaign as any).system === 'aa-v2' || (campaign as any).system === 'aa-v3');
  const isAAV3 = !!(campaign && typeof campaign === 'object' && 'system' in campaign && (campaign as any).system === 'aa-v3');
  const isCA = !!(campaign && typeof campaign === 'object' && 'system' in campaign && isWoundSystem((campaign as any).system));
  // C.A. built on the Agnostic engine, specifically, not the older C.A.
  // Anything that needs agnostic sheets to exist (the Table) asks for this.
  const isCAAgnostic = (campaign as any)?.system === 'ca-agnostic';
  const isSwampy = isSwampySystem((campaign as any)?.system);
  // Only so Settings knows whether to list the item smith's shortcut. The
  // answer is cached, so this costs nothing after the first page load.
  const smithForKeybinds = useItemSmith(user?.id ?? "");
  // Agnostic: fully notes-based, GM-built system (its own data layer + live channel).
  const isAgnostic = isAgnosticSystem((campaign as any)?.system);

  // Search always; Swampy also gets the Working Ledger and the Deck of Houses;
  // Agnostic the GM view / Player view switch.
  const leftToolbarButtons = 1 + (isSwampy && !isSandbox ? 2 : 0) + (isAgnostic && effectiveCampaignId ? 1 : 0);
  // Where the buttons at the top left really end, measured. Counting them
  // missed CA Agnostic's table button and the iPad's status bar (those
  // buttons start below it, the map's don't), so Select and Ruler sat on
  // top of them. The count is only for the first paint now.
  const [leftColumnRef, leftColumnBottom] = useMeasuredBottom<HTMLDivElement>();
  const selectionToolsTop = leftColumnBottom != null
    ? leftColumnBottom + LEFT_TOOLBAR_GAP
    : LEFT_TOOLBAR_TOP + leftToolbarButtons * (LEFT_TOOLBAR_BUTTON + LEFT_TOOLBAR_GAP);
  // BattleMap's own left button column reports its real (measured) bottom
  // edge here - the vertical-left player tracker sits right below it. null
  // until BattleMap first mounts and measures, so the tracker uses a
  // worst-case fallback until then (see its mount point below).
  const [leftToolbarBottom, setLeftToolbarBottom] = useState<number | null>(null);
  // The real bottom of the row of panel buttons at the top right, so the
  // side panel can start just under it rather than at a guessed 64px.
  const [panelTabsRef, panelTabsBottom] = useMeasuredBottom<HTMLDivElement>();

  const campaignDefaultPanel = campaign && typeof campaign === 'object' && 'defaultPanel' in campaign ? (campaign as any).defaultPanel : 'characters';
  useEffect(() => {
    if (campaign && !defaultPanelAppliedRef.current) {
      defaultPanelAppliedRef.current = true;
      if (isMobile) {
        setActiveSidePanel(null);
        setSidePanelMinimized(true);
      } else {
        let dp = campaignDefaultPanel || 'characters';
        if (!isSandbox && dp === 'characters') {
          dp = 'chat';
        }
        // Initiative moved into the Characters panel - legacy saved settings
        // pointing at the old standalone tab land there now.
        if (dp === 'initiative') {
          dp = 'characters';
        }
        // Legacy saved settings pointing at the removed Canvas Realms "world"
        // tab fall back to Notes, the Campaign Knowledge System's home.
        if (dp === 'world') {
          dp = 'notes';
        }
        if (dp === 'none') {
          setActiveSidePanel(null);
          setSidePanelMinimized(true);
        } else if (['characters', 'chat', 'notes', 'settings', 'scene'].includes(dp)) {
          setActiveSidePanel(dp as SidePanelTab);
          setSidePanelMinimized(false);
        }
      }
    }
  }, [campaign, campaignDefaultPanel, isMobile]);

  const { data: sandboxTemplatesList = [] } = useQuery({
    queryKey: ['sandbox-templates', effectiveCampaignId],
    queryFn: () => api.getSandboxTemplates(effectiveCampaignId!),
    enabled: !!effectiveCampaignId && !!isSandbox,
  });

  const { data: sandboxActorsForHotbar = [] } = useQuery({
    queryKey: ['sandbox-actors', effectiveCampaignId],
    queryFn: () => api.getSandboxActors(effectiveCampaignId!),
    enabled: !!effectiveCampaignId && !!isSandbox,
  });

  const sandboxTemplatesForHotbar = sandboxTemplatesList;

  const saveSandboxHotbar = useCallback((slots: SandboxHotbarSlot[]) => {
    setSandboxHotbar(slots);
    try {
      const key = `sandbox-hotbar-${effectiveCampaignId}-${user?.id}`;
      localStorage.setItem(key, JSON.stringify(slots));
    } catch {}
  }, [effectiveCampaignId, user?.id]);

  const handleSandboxHotbarAction = useCallback((slot: SandboxHotbarSlot) => {
    if (slot.type === 'sheet' && slot.actorId) {
      const actor = sandboxActorsForHotbar?.find((a: any) => a.id === slot.actorId);
      if (actor) {
        setOpenSandboxSheets(prev => {
          if (prev.find(s => s.id === actor.id)) return prev;
          return [...prev, { ...actor, type: 'actor' as const }];
        });
        bringToFront(`sandbox-${actor.id}`);
      }
      return;
    }

    if (slot.type === 'roll' && slot.rollFormula) {
      const actor = sandboxActorsForHotbar?.find((a: any) => a.id === slot.actorId);
      if (!actor) {
        toast({ title: 'Actor not found', variant: 'destructive' });
        return;
      }

      let actorData: any = {};
      try { actorData = JSON.parse(actor.data || '{}'); } catch {}
      const values = actorData.values || {};

      const template = sandboxTemplatesForHotbar?.find((t: any) => t.id === (slot.templateId || actor.templateId));
      let templateData: any = null;
      if (template) {
        try { templateData = migrateTemplateData(JSON.parse(template.data || '{}')); } catch {}
      }

      const context: Record<string, any> = {};
      if (templateData) {
        for (const [key, p] of Object.entries(templateData.properties as Record<string, any>)) {
          let val = values[key];
          if (p.metadata?.calculationExpression) {
            const propDefs: Record<string, { type: string; defaultValue?: any }> = {};
            for (const [k, pd] of Object.entries(templateData.properties as Record<string, any>)) {
              propDefs[k] = { type: pd.type, defaultValue: pd.defaultValue };
            }
            const calcResult = evaluateExpression(p.metadata.calculationExpression, { values, properties: propDefs });
            if (!calcResult.error) val = String(calcResult.value);
          }
          if (p.type === 'resource') {
            try { context[key] = JSON.parse(val as string || '{}'); } catch { context[key] = 0; }
          } else if (p.type === 'number') {
            context[key] = Number(val) || 0;
          } else {
            context[key] = val || '';
          }
        }
      }

      if (slot.embeddedItemId && actorData.embeddedItems) {
        const embItem = actorData.embeddedItems.find((ei: any) => ei.id === slot.embeddedItemId);
        if (embItem) {
          const embTemplate = sandboxTemplatesForHotbar?.find((t: any) => t.id === embItem.templateId);
          if (embTemplate) {
            try {
              const embTemplateData = migrateTemplateData(JSON.parse(embTemplate.data || '{}'));
              for (const [key, p] of Object.entries(embTemplateData.properties as Record<string, any>)) {
                let val = embItem.values[key] ?? p.defaultValue;
                if (val === undefined) continue;
                if (p.type === 'number') context[key] = Number(val) || 0;
                else context[key] = val;
              }
            } catch {}
          }
        }
      }

      const result = rollDice(slot.rollFormula, context);
      const rollText = formatRollResult(result);

      if (targetedTokenId) {
        const targetToken = tokens?.find((t: any) => t.id === targetedTokenId);
        if (targetToken && targetToken.characterId) {
          const targetChar = sandboxActorsForHotbar?.find((a: any) => a.id === targetToken.characterId);
          const targetName = targetChar?.name || targetToken?.name || 'Target';

          gameWs.sendCombatDamage(
            targetToken.characterId,
            result.total,
            undefined,
            slot.actorName || 'Actor',
            false
          );

          const label = slot.embeddedItemName
            ? `${slot.embeddedItemName}: ${slot.buttonLabel || 'Roll'}`
            : (slot.buttonLabel || 'Roll');

          gameWs.sendChatMessage('', slot.actorName || 'Actor', `🎲 ${label}: ${rollText} → ${targetName} (-${result.total} HP)`, 'roll');
          toast({ title: `${label}: ${result.total} → ${targetName}`, description: `${rollText} (-${result.total} HP)` });

          setTargetedTokenId(null);
          if (effectiveCampaignIdRef.current) {
            gameWs.clearTokenTargeting();
          }
          return;
        }
      }

      const label = slot.embeddedItemName
        ? `${slot.embeddedItemName}: ${slot.buttonLabel || 'Roll'}`
        : (slot.buttonLabel || 'Roll');
      gameWs.sendChatMessage('', slot.actorName || 'Actor', `🎲 ${label}: ${rollText}`, 'roll');
      toast({ title: `${label}: ${result.total}`, description: rollText });
    }
  }, [sandboxActorsForHotbar, sandboxTemplatesForHotbar, toast, targetedTokenId, tokens, effectiveCampaignId]);

  // Determine which scene ID to use for tokens
  // For GM: use gmViewingSceneId if set, otherwise use activeSceneId
  // For Players: use playerViewingSceneId (from map pin scene links) if set, otherwise activeSceneId
  const sceneIdForTokens = role === 'gm' 
    ? (gmViewingSceneId || campaignActiveSceneId) 
    : (playerViewingSceneId || campaignActiveSceneId);
  
  // Load tokens for the current scene
  // Use staleTime to prevent refetch flicker - WebSocket handles real-time sync
  const { data: tokensData, isLoading: tokensLoading } = useQuery({
    queryKey: [`/api/campaigns/${effectiveCampaignId}/tokens`, sceneIdForTokens],
    queryFn: () => api.getCampaignTokens(effectiveCampaignId!, sceneIdForTokens || undefined),
    enabled: !!effectiveCampaignId && !isNew && !!sceneIdForTokens,
    staleTime: 5000, // Cache for 5s - WebSocket updates positions in real-time
  });

  // Load characters for the campaign
  const { data: characters, isLoading: charactersLoading } = useQuery({
    queryKey: [`/api/campaigns/${effectiveCampaignId}/characters`],
    enabled: !!effectiveCampaignId && !isNew,
  });

  // Sync openCharacterSheets with the latest data from the characters query
  useEffect(() => {
    if (openCharacterSheets.length > 0 && characters) {
      setOpenCharacterSheets(prev => prev.map(sheet => {
        const updatedChar = (characters as any[]).find((c: any) => c.id === sheet.id);
        if (updatedChar && JSON.stringify(updatedChar) !== JSON.stringify(sheet)) {
          return updatedChar;
        }
        return sheet;
      }));
    }
  }, [characters]);

  // Load campaign members
  const { data: members, isLoading: membersLoading } = useQuery({
    queryKey: [`/api/campaigns/${effectiveCampaignId}/members`],
    queryFn: () => api.getCampaignMembers(effectiveCampaignId!),
    enabled: !!effectiveCampaignId && !isNew,
    staleTime: 0, // Always refetch to get latest members
  });

  // Current user's membership (for beacon color)
  const myMembership = (members as any[] | undefined)?.find((m: any) => m.userId === user?.id);

  // Guided tutorial. The prompt shows once per (user, campaign) - decided the
  // first time myMembership loads, then never re-checked this session, so a
  // later refetch of `members` can't flip it back on. Actually running a
  // tutorial (full tour or a single-section replay from Settings) is
  // `tutorialRun`; `null` means nothing is showing.
  const tutorialPromptDecidedRef = useRef(false);
  const [tutorialPromptVisible, setTutorialPromptVisible] = useState(false);
  const [tutorialRun, setTutorialRun] = useState<{ sections: TutorialSection[]; isFullTour: boolean } | null>(null);
  const tutorialRunCompletedSectionsRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    if (tutorialPromptDecidedRef.current) return;
    if (!myMembership || isNew || spectatorMode) return;
    tutorialPromptDecidedRef.current = true;
    if (!myMembership.tutorialDismissedAt) setTutorialPromptVisible(true);
  }, [myMembership, isNew, spectatorMode]);

  const tutorialMutation = useMutation({
    mutationFn: (patch: { dismissed?: boolean; completedSections?: string[]; workspaceDismissed?: boolean }) =>
      api.updateTutorialState(effectiveCampaignId!, patch),
    onSuccess: () => queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}/members`] }),
    // Was silent before - a failed save here (e.g. this member's row didn't
    // exist yet server-side) meant "dismissed"/"completed" never actually
    // persisted, with nothing telling the user why the tutorial kept coming
    // back on every fresh visit.
    onError: (err: any) =>
      toast({ title: "Error", description: err?.message || "Failed to save tutorial progress", variant: "destructive" }),
  });

  // The player's own character, if they have one. Many players (and most
  // GMs) won't - see tutorialTempCharacterRef below for how the C.A. section
  // still gets a real sheet to demo on.
  const tutorialDemoCharacter = useMemo(() => {
    const list = (characters as any[] | undefined) || [];
    return list.find((c: any) => c.userId === user?.id) || null;
  }, [characters, user?.id]);

  // Right-click a tracker chip -> Trade: creates (or reuses) an open trade
  // between the viewer's own character and the target, then opens the panel
  // locally. The other side's panel opens itself from the `trade_created`
  // broadcast handled in the websocket message effect below.
  const handleTradeRequest = async (targetCharacter: any) => {
    if (!tutorialDemoCharacter?.id || !targetCharacter?.id) {
      toast({ title: "Can't trade", description: "You need your own character in this campaign to trade.", variant: "destructive" });
      return;
    }
    if (tutorialDemoCharacter.id === targetCharacter.id) return;
    try {
      const trade = await api.createCharacterTrade({ characterAId: tutorialDemoCharacter.id, characterBId: targetCharacter.id });
      queryClient.setQueryData(['trade', trade.id], trade);
      setOpenTradeIds(prev => prev.includes(trade.id) ? prev : [...prev, trade.id]);
    } catch (err: any) {
      toast({ title: "Could not start trade", description: err?.message, variant: "destructive" });
    }
  };

  // A throwaway character created on demand purely to demo the C.A. sheet on
  // for whoever has none of their own - deleted again once that section is
  // done with it (see cleanupTutorialTempCharacter). Never surfaces as a
  // "real" character: not pinned, not assigned, nothing else in the app
  // treats it specially - it's just a blank character like any other, that
  // happens to only live as long as the tutorial needs it.
  const tutorialTempCharacterRef = useRef<any>(null);

  // Lets the Side Toolbar section force-reveal a HoldMenuButton's hidden
  // sub-options (Camera Controls' Reset/Lock, Token Options' Names/Bars) so
  // those steps have something real to highlight, without faking a pointer
  // hold. Every step in that section resets this explicitly on its own
  // onEnter - there's no onExit hook, so nothing else clears it between steps.
  const [tutorialForcedHoldMenu, setTutorialForcedHoldMenu] = useState<'camera' | 'tokenOptions' | null>(null);

  const ensureTutorialDemoCharacter = async (): Promise<any> => {
    if (tutorialDemoCharacter) return tutorialDemoCharacter;
    if (tutorialTempCharacterRef.current) return tutorialTempCharacterRef.current;
    const created = await api.createCharacter(effectiveCampaignId!, {
      name: "Tutorial Character",
      hp: 1,
      maxHp: 1,
      energy: 0,
      maxEnergy: 0,
    } as any);
    tutorialTempCharacterRef.current = created;
    queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}/characters`] });
    return created;
  };

  const cleanupTutorialTempCharacter = () => {
    const temp = tutorialTempCharacterRef.current;
    if (!temp) return;
    tutorialTempCharacterRef.current = null;
    closeCharacterSheet(temp.id);
    api.deleteCharacter(temp.id).then(() => {
      queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}/characters`] });
    }).catch(() => {});
  };

  // Opens the given side panel tab for a tutorial step - always OPENS it,
  // never toggles it closed, unlike the real buttons (which are a
  // open/minimize toggle that would fight a step trying to demonstrate the
  // panel). Notes gets the mobile-specific full-screen nav instead, same as
  // the real Notes button does.
  const openSidePanelTabForTutorial = (tab: 'chat' | 'characters' | 'initiative' | 'notes' | 'scene' | 'settings') => {
    if (isMobile && tab === 'notes') {
      setMobileNotesNav({ noteId: null });
      return;
    }
    setActiveSidePanel(tab);
    setSidePanelMinimized(false);
  };

  const openNotesForTutorial = () => openSidePanelTabForTutorial('notes');

  // Player Tracker demo. Pinning is otherwise a deliberate GM/self choice -
  // the tutorial borrows it for one step, and only if the viewer isn't
  // already shown there, so it never un-pins someone who genuinely wants to
  // be visible. tutorialTempPinRef tracks whether THIS run was the one that
  // pinned them, same pattern as the temp demo character above.
  const tutorialTempPinRef = useRef(false);
  const tutorialFakeRollIdRef = useRef<string | null>(null);

  const demoPlayerTracker = async () => {
    if (!myMembership || !effectiveCampaignId || myMembership.pinned) return;
    tutorialTempPinRef.current = true;
    // Set optimistically so the chip is already on screen by the time the
    // engine's post-onEnter settle window checks for it - an invalidate+
    // refetch round trip wouldn't reliably land inside that window.
    queryClient.setQueryData([`/api/campaigns/${effectiveCampaignId}/members`], (old: any[] | undefined) =>
      (old || []).map((m: any) => (m.id === myMembership.id ? { ...m, pinned: true } : m))
    );
    try {
      await api.setMemberPinned(effectiveCampaignId, myMembership.id, true);
    } catch {
      // Leave the optimistic pin up for the demo regardless - cleanup below
      // still tries to unpin, and a real desync self-heals on the next
      // members refetch.
    }
  };

  const showFakeRollNotification = () => {
    if (!myMembership || !user) return;
    const id = `tutorial-demo-roll-${Date.now()}`;
    tutorialFakeRollIdRef.current = id;
    const assignedChar = (characters as any[] | undefined)?.find((c: any) => c.id === myMembership.assignedCharacterId);
    setRollFeed(prev => [{
      id,
      userId: user.id,
      username: myMembership.username || (user as any).username,
      characterName: assignedChar?.name,
      text: "Demo Roll: 1d20",
      total: 1 + Math.floor(Math.random() * 20),
      ts: Date.now(),
      dieType: "d20",
      historical: false,
    }, ...prev]);
  };

  const endPlayerTrackerDemo = () => {
    const fakeRollId = tutorialFakeRollIdRef.current;
    if (fakeRollId) {
      tutorialFakeRollIdRef.current = null;
      setRollFeed(prev => prev.filter(r => r.id !== fakeRollId));
    }
    if (!tutorialTempPinRef.current) return;
    tutorialTempPinRef.current = false;
    if (!effectiveCampaignId || !myMembership) return;
    queryClient.setQueryData([`/api/campaigns/${effectiveCampaignId}/members`], (old: any[] | undefined) =>
      (old || []).map((m: any) => (m.id === myMembership.id ? { ...m, pinned: false } : m))
    );
    api.setMemberPinned(effectiveCampaignId, myMembership.id, false).catch(() => {});
  };

  // Whatever full-screen surface launched this run - most often Settings,
  // reached through the side panel (which is full-screen on mobile) - has
  // to get out of the way first, or the tutorial's own overlay renders
  // underneath it with nothing visible. Closing an open character sheet too
  // covers the same problem for a run started from inside one.
  const closeOverlaysForTutorial = () => {
    setActiveSidePanel(null);
    setOpenCharacterSheets([]);
    setMobileNotesFor(null);
  };

  const buildTutorialContext = (): TutorialContext => ({
    isMobile,
    isCA,
    isAgnostic,
    isGm: role === 'gm',
    openDemoCharacterSheet: async (tab?: string) => {
      const char = await ensureTutorialDemoCharacter();
      openCharacterSheet(char, tab || 'overview');
    },
    openNotes: openNotesForTutorial,
    openSidePanelTab: openSidePanelTabForTutorial,
    openCameraOptions: () => setTutorialForcedHoldMenu('camera'),
    openTokenOptions: () => setTutorialForcedHoldMenu('tokenOptions'),
    closeHoldMenus: () => setTutorialForcedHoldMenu(null),
    pinnedSelfChipTestId: user?.id ? `pinned-chip-${user.id}` : '',
    demoPlayerTracker,
    showFakeRollNotification,
    endPlayerTrackerDemo,
  });

  const startFullTutorial = () => {
    tutorialRunCompletedSectionsRef.current = new Set(myMembership?.tutorialCompletedSections || []);
    setTutorialPromptVisible(false);
    // Marked dismissed the moment the prompt is answered either way (here,
    // not just on Skip) - the initial "want a tour?" ask should only ever
    // happen once, even if the player refreshes mid-tour without finishing.
    tutorialMutation.mutate({ dismissed: true });
    closeOverlaysForTutorial();
    setTutorialRun({ sections: buildTutorialSections(buildTutorialContext()), isFullTour: true });
  };

  const dismissTutorialPrompt = () => {
    setTutorialPromptVisible(false);
    tutorialMutation.mutate({ dismissed: true });
  };

  // Exposed to Settings (CampaignMenu) so it can offer both "restart the
  // whole thing" (sectionId omitted) and "replay just this section".
  const replayTutorial = (sectionId?: string) => {
    const allSections = buildTutorialSections(buildTutorialContext());
    const sections = sectionId ? allSections.filter((s) => s.id === sectionId) : allSections;
    if (!sections.length) return;
    tutorialRunCompletedSectionsRef.current = new Set(myMembership?.tutorialCompletedSections || []);
    // This is almost always triggered from inside Settings, which is a
    // full-screen panel on mobile - close it (and anything else full-screen)
    // first so the tour it's about to show isn't hidden behind it.
    closeOverlaysForTutorial();
    setTutorialRun({ sections, isFullTour: !sectionId });
  };

  const handleTutorialSectionComplete = (sectionId: string) => {
    // The demo character was only ever needed for this one section - gone
    // the moment it's done with, whether or not the tour continues on to
    // Notes/My Library afterward.
    if (sectionId === 'ca-character-sheet') cleanupTutorialTempCharacter();
    // Same idea for the temporary tracker pin and its fake roll.
    if (sectionId === 'player-tracker') endPlayerTrackerDemo();
    if (tutorialRunCompletedSectionsRef.current.has(sectionId)) return;
    tutorialRunCompletedSectionsRef.current.add(sectionId);
    tutorialMutation.mutate({ completedSections: Array.from(tutorialRunCompletedSectionsRef.current) });
  };

  const endTutorialRun = () => {
    // Covers Skip/X mid-section too, when onSectionComplete never fired for
    // whatever section was showing at the time.
    cleanupTutorialTempCharacter();
    endPlayerTrackerDemo();
    setTutorialForcedHoldMenu(null);
    const wasFullTour = tutorialRun?.isFullTour;
    setTutorialRun(null);
    if (wasFullTour) tutorialMutation.mutate({ dismissed: true });
  };

  // Notes Workspace mini-tutorial - separate from the main tour above, auto-
  // shown the first time THIS member opens the workspace (not the campaign
  // itself), decided once per mount the same way the main prompt is.
  const workspaceTutorialDecidedRef = useRef(false);
  const [workspaceTutorialPromptVisible, setWorkspaceTutorialPromptVisible] = useState(false);
  const [workspaceTutorialRun, setWorkspaceTutorialRun] = useState<TutorialSection[] | null>(null);

  useEffect(() => {
    if (!notesWorkspaceOpen || workspaceTutorialDecidedRef.current || !myMembership) return;
    workspaceTutorialDecidedRef.current = true;
    if (!myMembership.tutorialWorkspaceDismissedAt) setWorkspaceTutorialPromptVisible(true);
  }, [notesWorkspaceOpen, myMembership]);

  const startWorkspaceTutorial = () => {
    setWorkspaceTutorialPromptVisible(false);
    tutorialMutation.mutate({ workspaceDismissed: true });
    closeOverlaysForTutorial();
    setWorkspaceTutorialRun(buildWorkspaceTutorialSections());
  };

  const dismissWorkspaceTutorialPrompt = () => {
    setWorkspaceTutorialPromptVisible(false);
    tutorialMutation.mutate({ workspaceDismissed: true });
  };

  const endWorkspaceTutorialRun = () => {
    setWorkspaceTutorialRun(null);
    tutorialMutation.mutate({ workspaceDismissed: true });
  };

  // Exposed to Settings: opens the workspace (if it isn't already) and jumps
  // straight into its tutorial, skipping the prompt - "Replay" should always
  // just show the thing, not ask permission first.
  const replayWorkspaceTutorial = () => {
    // Also triggered from inside Settings - close it first, same reasoning
    // as replayTutorial above.
    closeOverlaysForTutorial();
    setNotesWorkspaceOpen(true);
    setWorkspaceTutorialPromptVisible(false);
    setWorkspaceTutorialRun(buildWorkspaceTutorialSections());
  };

  // Who's currently shown live in the pinned-player bar, so the corner
  // roll-notification toasts can skip anyone already covered there.
  const pinnedUsernames = useMemo(() => new Set(
    ((members as any[]) || []).filter((m: any) => m.pinned).map((m: any) => m.username).filter(Boolean)
  ), [members]);
  const pinnedCharacterNames = useMemo(() => {
    const memberList = (members as any[]) || [];
    const characterList = (characters as any[]) || [];
    const names = new Set<string>();
    memberList.filter((m: any) => m.pinned).forEach((m: any) => {
      const assigned = characterList.find((c: any) => c.id === m.assignedCharacterId);
      if (assigned?.name) names.add(assigned.name);
    });
    characterList.filter((c: any) => c.pinned).forEach((c: any) => {
      if (c.name) names.add(c.name);
    });
    return names;
  }, [members, characters]);

  // If the chosen spectator-follow target leaves the campaign (kicked / left),
  // gracefully reset the selector to the host so the UI doesn't show a stale name.
  useEffect(() => {
    if (!spectatorMode) return;
    if (spectatorFollowUserId === 'host') return;
    const list = (members as any[] | undefined);
    if (!list) return;
    if (!list.some((m: any) => m.userId === spectatorFollowUserId)) {
      setSpectatorFollowUserId('host');
    }
  }, [members, spectatorFollowUserId, spectatorMode]);

  // Mutation to update beacon color
  const updateBeaconColorMutation = useMutation({
    mutationFn: (beaconColor: string) => api.updateBeaconColor(effectiveCampaignId!, beaconColor),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}/members`] });
      setBeaconColorDialogOpen(false);
      toast({ title: "Beacon Color Updated", description: "Your beacon color has been saved" });
    },
    onError: () => {
      toast({ title: "Error", description: "Failed to update beacon color", variant: "destructive" });
    },
  });

  /*
   * Everyone gets a beacon colour the moment they join, and nobody is asked
   * about it.
   *
   * This used to open a colour picker in a new player's face before they had
   * seen the table. Whatever they picked in that moment was a guess about a
   * feature they had not used yet, and the one thing they definitely wanted
   * was to get into the game. A random colour is a perfectly good answer,
   * and Settings has the picker for the day they care.
   */
  useEffect(() => {
    if (!effectiveCampaignId || !myMembership || isNew) return;
    if (myMembership.beaconColor) return;
    const sessionKey = `beaconColorPrompt_${effectiveCampaignId}`;
    if (sessionStorage.getItem(sessionKey)) return;
    sessionStorage.setItem(sessionKey, 'shown');
    const randomColor = '#' + Math.floor(Math.random()*16777215).toString(16).padStart(6, '0').toUpperCase();
    api.updateBeaconColor(effectiveCampaignId, randomColor)
      .then(() => queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}/members`] }))
      .catch(() => {});
  }, [effectiveCampaignId, myMembership, isNew]);

  // Load current user's permissions for all characters in the campaign
  const { data: myPermissions } = useQuery({
    queryKey: [`/api/campaigns/${effectiveCampaignId}/my-permissions`],
    queryFn: () => api.getMyPermissions(effectiveCampaignId!),
    enabled: !!effectiveCampaignId && !isNew && role === 'player',
  });

  // Load active scene for the campaign
  // For GM: use gmViewingSceneId if set, otherwise fall back to activeSceneId
  // For Players: use playerViewingSceneId (map pin links) if set, otherwise activeSceneId
  const effectiveSceneId = role === 'gm' 
    ? (gmViewingSceneId || campaignActiveSceneId) 
    : (playerViewingSceneId || campaignActiveSceneId);
  const { data: activeScene, isLoading: sceneLoading } = useQuery({
    queryKey: [`/api/scenes/${effectiveSceneId}`],
    queryFn: () => api.getScene(effectiveSceneId as string),
    enabled: !!effectiveSceneId,
  });

  // Center camera on assigned token when fog of war is enabled (for players)
  useEffect(() => {
    if (role === 'gm') return;
    if (!activeScene?.fogEnabled) return;
    if (!character?.id) return;
    if (!tokens || tokens.length === 0) return;
    const sceneKey = `${activeScene.id}_${character.id}`;
    if (fogCameraCenteredRef.current === sceneKey) return;
    const assignedToken = tokens.find((t: any) => t.characterId === character.id);
    if (!assignedToken) return;
    fogCameraCenteredRef.current = sceneKey;
    setCameraTarget({ x: assignedToken.x, y: assignedToken.y, zoom: 1 });
  }, [role, activeScene?.fogEnabled, activeScene?.id, character?.id, tokens]);

  const handleAoeClick = (x: number, y: number) => {
    const gridSizeVal = activeScene?.gridSize || 50;
    const snappedX = Math.floor(x / gridSizeVal) * gridSizeVal + gridSizeVal / 2;
    const snappedY = Math.floor(y / gridSizeVal) * gridSizeVal + gridSizeVal / 2;

    let inRange = true;
    const casterToken = tokens.find((t: any) => t.id === aoeTargetState.casterTokenId);
    if (casterToken) {
      const casterCenterX = casterToken.x + gridSizeVal / 2;
      const casterCenterY = casterToken.y + gridSizeVal / 2;
      const rangeVal = aoeTargetState.spell?.rangeNum || aoeTargetState.detonatableItem?.range || 30;

      const dx = snappedX - casterCenterX;
      const dy = snappedY - casterCenterY;
      const distancePixels = Math.sqrt(dx * dx + dy * dy);
      const distanceFeet = (distancePixels / gridSizeVal) * 5;

      if (distanceFeet > rangeVal) {
        inRange = false;
      }
    }

    if (!inRange) return;

    setAoeTargetState(prev => ({
      ...prev,
      center: { x: snappedX, y: snappedY },
      locked: true,
    }));

    if (aoeTargetState.spell) {
      const casterChar = characters && casterToken ? (characters as any[]).find((c: any) => c.id === casterToken.characterId) : null;
      gameWs.sendAoeTargeting({
        active: true,
        spellName: aoeTargetState.spell?.name,
        spellAoe: aoeTargetState.spell?.aoe,
        casterTokenId: aoeTargetState.casterTokenId,
        casterName: casterChar?.name || 'Unknown',
        center: { x: snappedX, y: snappedY },
        locked: true,
      });
    }

    if (inRange && pendingSandboxAoe) {
      const gridSize = activeScene?.gridSize || 50;
      const tokensInAoe = getTokensInAoe(tokens, {
        ...aoeTargetState,
        center: { x: snappedX, y: snappedY },
        locked: true,
      }, gridSize, tokens.find((t: any) => t.id === aoeTargetState.casterTokenId));

      let damageText = '';
      if (pendingSandboxAoe.damageFormula) {
        const dmgResult = rollDice(pendingSandboxAoe.damageFormula, pendingSandboxAoe.context);
        damageText = ` | Damage: ${formatRollResult(dmgResult)}`;
      }

      const mainResult = rollDice(pendingSandboxAoe.rollFormula, pendingSandboxAoe.context);

      let resultMsg = `🎯 ${pendingSandboxAoe.buttonLabel}: ${formatRollResult(mainResult)}${damageText}`;

      if (tokensInAoe.length > 0) {
        resultMsg += `\n📍 Targets hit (${tokensInAoe.length}): ${tokensInAoe.map((t: any) => t.name || 'Token').join(', ')}`;

        if (pendingSandboxAoe.hitFormula) {
          const hitResults = tokensInAoe.map((t: any) => {
            const hitResult = rollDice(pendingSandboxAoe.hitFormula!, pendingSandboxAoe.context);
            return `${t.name || 'Token'}: ${formatRollResult(hitResult)}`;
          });
          resultMsg += `\n⚔️ Hit rolls: ${hitResults.join(' | ')}`;
        }
      } else {
        resultMsg += '\n📍 No targets in area';
      }

      gameWs.sendChatMessage('', pendingSandboxAoe.actorName, resultMsg, 'roll');
      setPendingSandboxAoe(null);
      exitAoeMode();
    }
  };

  const updateAoeCenter = (x: number, y: number) => {
    if (!aoeTargetState.locked) {
      setAoeTargetState(prev => ({ ...prev, center: { x, y } }));
      
      const now = Date.now();
      if (now - lastAoeBroadcastRef.current >= 50) {
        lastAoeBroadcastRef.current = now;
        
        const casterToken = tokens.find((t: any) => t.id === aoeTargetState.casterTokenId);
        const casterChar = characters && casterToken ? (characters as any[]).find((c: any) => c.id === casterToken.characterId) : null;
        gameWs.sendAoeTargeting({
          active: true,
          spellName: aoeTargetState.spell?.name,
          spellAoe: aoeTargetState.spell?.aoe,
          casterTokenId: aoeTargetState.casterTokenId,
          casterName: casterChar?.name || 'Unknown',
          center: { x, y },
          locked: false,
        });
      }
    }
  };

  // ===== Ruler / AOE Measurement Tool (pure measurement, no damage) =====
  // Resolve the token that the current user's "active" character controls.
  /** The token of an Agnostic sheet assigned to me, if one is on the map. */
  const myAgnosticToken = () => {
    const scope = effectiveCampaignId ? agClient.getScope(`campaign:${effectiveCampaignId}`) : undefined;
    if (!scope) return null;
    return findMyToken(tokens as any[], { userId: user?.id ?? null, noteOf: (id: string) => scope.notes.get(id) });
  };

  const getActiveRulerCasterToken = () => {
    const casterCharId = role === 'gm'
      ? (inspectedChar?.id || currentTurnCharacterId || character?.id)
      : character?.id;
    if (casterCharId) {
      const byChar = tokens.find((t: any) => t.characterId === casterCharId);
      if (byChar) return byChar;
    }
    // Agnostic: a cone or a line is measured from your own token, and whose it
    // is comes off the sheet it stands for, there are no character records to
    // read here, so without this the ruler had nothing to aim from.
    const mine = myAgnosticToken();
    if (mine) return mine;
    // Fallback: anchor to the currently selected token on the map (helps GMs
    // who aren't inspecting a character and players whose token is selected).
    if (selectedTokenId) {
      const bySelection = tokens.find((t: any) => t.id === selectedTokenId);
      if (bySelection) return bySelection;
    }
    return null;
  };

  // Build a RulerMarker for the given shape at a raw world coordinate.
  // Cone/Line originate from the caster token; Square/Circle snap to the
  // clicked cell center with a distance line back to the caster (if any).
  const buildRulerMarker = (shape: RulerShape, rawX: number, rawY: number): RulerMarker | null => {
    const gridSizeVal = activeScene?.gridSize || 50;
    const casterToken = getActiveRulerCasterToken();
    let targetX = rawX;
    let targetY = rawY;
    let casterX: number;
    let casterY: number;
    if (shape === 'cone' || shape === 'line') {
      if (!casterToken) return null;
      casterX = casterToken.x + gridSizeVal / 2;
      casterY = casterToken.y + gridSizeVal / 2;
      if (rulerSnapToGrid) {
        // Snap the aim to the nearest 45° increment instead of the raw angle,
        // keeping the same distance from the caster.
        const dx = rawX - casterX;
        const dy = rawY - casterY;
        const dist = Math.hypot(dx, dy);
        if (dist > 0.0001) {
          const snappedAngle = Math.round(Math.atan2(dy, dx) / (Math.PI / 4)) * (Math.PI / 4);
          targetX = casterX + Math.cos(snappedAngle) * dist;
          targetY = casterY + Math.sin(snappedAngle) * dist;
        }
      }
    } else if (rulerSnapToGrid) {
      targetX = Math.floor(rawX / gridSizeVal) * gridSizeVal + gridSizeVal / 2;
      targetY = Math.floor(rawY / gridSizeVal) * gridSizeVal + gridSizeVal / 2;
      if (casterToken) {
        casterX = casterToken.x + gridSizeVal / 2;
        casterY = casterToken.y + gridSizeVal / 2;
      } else {
        casterX = targetX;
        casterY = targetY;
      }
    } else {
      if (casterToken) {
        casterX = casterToken.x + gridSizeVal / 2;
        casterY = casterToken.y + gridSizeVal / 2;
      } else {
        casterX = targetX;
        casterY = targetY;
      }
    }
    const marker: RulerMarker = {
      id: '',
      userId: user?.id || '',
      username: (user as any)?.username || '',
      shape,
      casterX,
      casterY,
      targetX,
      targetY,
    };
    if (shape === 'cone') {
      marker.length = rulerDims.coneLength > 0 ? rulerDims.coneLength : 15;
      marker.arc = rulerDims.coneArc > 0 ? rulerDims.coneArc : 15;
    } else if (shape === 'line') {
      marker.length = rulerDims.lineLength > 0 ? rulerDims.lineLength : 30;
      marker.width = rulerDims.lineWidth > 0 ? rulerDims.lineWidth : 5;
    } else if (shape === 'square') {
      marker.side = rulerDims.squareSide > 0 ? rulerDims.squareSide : 15;
    } else if (shape === 'circle') {
      marker.radius = rulerDims.circleRadius > 0 ? rulerDims.circleRadius : 15;
    }
    return marker;
  };

  const handleRulerPreview = (x: number, y: number) => {
    setRulerPreview({ x, y });
  };

  const handleRulerCommit = (x: number, y: number) => {
    if ((rulerShape === 'cone' || rulerShape === 'line') && !getActiveRulerCasterToken()) {
      toast({
        title: 'No caster to anchor from',
        description: `The ${rulerShape} is measured from your character's token. Place/assign a character token on the map, or select a token first.`,
        variant: 'destructive',
      });
      return;
    }
    const marker = buildRulerMarker(rulerShape, x, y);
    if (!marker) return;
    marker.id = `ruler-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
    setMyRulerMarkers([marker]);
    gameWs.sendRuler({ action: 'place', marker });
  };

  const clearMyRulerMarkers = () => {
    setMyRulerMarkers([]);
    setRulerPreview(null);
    gameWs.sendRuler({ action: 'clear' });
  };

  const clearAllRulerMarkers = () => {
    setMyRulerMarkers([]);
    setOtherRulerMarkers(new Map());
    setRulerPreview(null);
    gameWs.sendRuler({ action: 'clearAll' });
  };

  // Load all scenes for the campaign
  const { data: allScenes } = useQuery({
    queryKey: [`/api/campaigns/${effectiveCampaignId}/scenes`],
    queryFn: () => api.getScenes(effectiveCampaignId!),
    enabled: !!effectiveCampaignId,
  });

  // Load campaign map pins for the active scene
  const { data: mapPins = [] } = useQuery({
    queryKey: ['campaign-map-pins', activeScene?.id],
    queryFn: () => api.getCampaignMapPins(effectiveCampaignId!, activeScene!.id),
    enabled: !!effectiveCampaignId && !!activeScene?.id,
  });

  const createPinMutation = useMutation({
    // A new pin goes on the battlemap level being viewed.
    mutationFn: (data: any) => api.createCampaignMapPin(effectiveCampaignId!, activeScene!.id, { ...data, levelId: data?.levelId ?? levelIdForNew(activeScene!.id) }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['campaign-map-pins', activeScene?.id] });
      setShowPinForm(false);
      setPinPlaceMode(false);
      setEditingPin(null);
      toast({ title: 'Pin created' });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error?.message || "Failed to create pin", variant: "destructive" });
    },
  });

  const updatePinMutation = useMutation({
    mutationFn: ({ pinId, data }: { pinId: string; data: any; silent?: boolean }) => api.updateCampaignMapPin(pinId, data),
    onSuccess: (_res, variables) => {
      queryClient.invalidateQueries({ queryKey: ['campaign-map-pins', activeScene?.id] });
      if (variables?.silent) return;
      setShowPinForm(false);
      setEditingPin(null);
      toast({ title: 'Pin updated' });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error?.message || "Failed to update pin", variant: "destructive" });
    },
  });

  const deletePinMutation = useMutation({
    mutationFn: (pinId: string) => api.deleteCampaignMapPin(pinId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['campaign-map-pins', activeScene?.id] });
      toast({ title: 'Pin deleted' });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error?.message || "Failed to delete pin", variant: "destructive" });
    },
  });

  const { data: shopItems = [], refetch: refetchShopItems } = useQuery({
    queryKey: ['shop-items', shopPin?.id || shopEditingPin?.id],
    queryFn: () => api.getShopItems((shopPin?.id || shopEditingPin?.id)!),
    enabled: !!(shopPin?.id || shopEditingPin?.id),
  });

  const { data: shopCharacterItems } = useQuery({
    queryKey: ['items', shopCharacterId],
    queryFn: () => api.getItems(shopCharacterId),
    enabled: !!shopCharacterId,
  });

  const shopkeeperCharId = shopEditingPin?.shopkeeperCharacterId || shopPin?.shopkeeperCharacterId;
  const { data: shopkeeperCharacterItems } = useQuery({
    queryKey: ['items', shopkeeperCharId],
    queryFn: () => api.getItems(shopkeeperCharId!),
    enabled: !!shopkeeperCharId && shopkeeperCharId !== shopCharacterId,
  });

  const updatePinSilentMutation = useMutation({
    mutationFn: ({ pinId, data }: { pinId: string; data: any }) => api.updateCampaignMapPin(pinId, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['campaign-map-pins', activeScene?.id] });
    },
  });

  const activePinId = shopPin?.id || shopEditingPin?.id;
  const { data: haggleRolls = [] } = useQuery({
    queryKey: ['haggle-rolls', activePinId],
    queryFn: () => api.getHaggleRolls(activePinId!),
    enabled: !!activePinId,
  });

  const { data: savedHaggleRoll } = useQuery({
    queryKey: ['haggle-roll', shopPin?.id, shopCharacterId],
    queryFn: () => api.getHaggleRoll(shopPin!.id, shopCharacterId),
    enabled: !!shopPin?.id && !!shopCharacterId,
  });

  useEffect(() => {
    if (savedHaggleRoll && shopPin) {
      setHaggleRoll(savedHaggleRoll.roll);
      setSellPercentage(savedHaggleRoll.sellPercentage);
    } else if (shopPin && !savedHaggleRoll) {
      setHaggleRoll(null);
      setSellPercentage(shopPin.defaultSellPercentage ?? 80);
    }
  }, [savedHaggleRoll, shopPin]);

  const saveHaggleRollMutation = useMutation({
    mutationFn: (data: { pinId: string; characterId: string; characterName: string; roll: number; sellPercentage: number; d20Result: number; charismaMod: number }) =>
      api.saveHaggleRoll(data.pinId, { characterId: data.characterId, characterName: data.characterName, roll: data.roll, sellPercentage: data.sellPercentage, d20Result: data.d20Result, charismaMod: data.charismaMod }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['haggle-rolls', activePinId] });
      queryClient.invalidateQueries({ queryKey: ['haggle-roll', shopPin?.id, shopCharacterId] });
    },
  });

  const resetHaggleRollMutation = useMutation({
    mutationFn: ({ pinId, characterId }: { pinId: string; characterId: string }) =>
      api.resetHaggleRoll(pinId, characterId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['haggle-rolls', activePinId] });
      queryClient.invalidateQueries({ queryKey: ['haggle-roll', shopPin?.id, shopCharacterId] });
    },
  });

  const { data: templateItemsData } = useQuery({
    queryKey: [`/api/campaigns/${effectiveCampaignId}/template-items/summary`],
    queryFn: () => api.getTemplateItemSummaries(effectiveCampaignId!),
    enabled: !!effectiveCampaignId && !!shopEditingPin,
  });
  const allTemplateItems = [
    ...(templateItemsData?.campaignItems || []),
    ...(templateItemsData?.systemItems || []),
  ];

  const createShopItemMutation = useMutation({
    mutationFn: ({ pinId, data }: { pinId: string; data: any }) => api.createShopItem(pinId, data),
    onSuccess: () => {
      refetchShopItems();
      setShopItemForm({ name: '', description: '', price: 0, quantity: -1 });
      setEditingShopItemId(null);
      toast({ title: 'Shop item added' });
    },
  });

  const updateShopItemMutation = useMutation({
    mutationFn: ({ itemId, data }: { itemId: string; data: any }) => api.updateShopItem(itemId, data),
    onSuccess: () => {
      refetchShopItems();
      setEditingShopItemId(null);
      setShopItemForm({ name: '', description: '', price: 0, quantity: -1 });
      toast({ title: 'Shop item updated' });
    },
  });

  const deleteShopItemMutation = useMutation({
    mutationFn: (itemId: string) => api.deleteShopItem(itemId),
    onSuccess: () => {
      refetchShopItems();
      toast({ title: 'Shop item removed' });
    },
  });

  const buyItemMutation = useMutation({
    mutationFn: ({ pinId, shopItemId, characterId }: { pinId: string; shopItemId: string; characterId: string }) =>
      api.buyFromShop(pinId, { shopItemId, characterId }),
    onSuccess: (data: any) => {
      refetchShopItems();
      queryClient.invalidateQueries({ queryKey: [`/api/characters`] });
      queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}/characters`] });
      if (shopCharacterId) queryClient.invalidateQueries({ queryKey: ['items', shopCharacterId] });
      if (shopkeeperCharId) queryClient.invalidateQueries({ queryKey: ['items', shopkeeperCharId] });
      toast({ title: 'Item purchased!', description: data?.item?.name || 'Item added to inventory' });
    },
    onError: (err: any) => {
      toast({ title: 'Purchase failed', description: err?.message || 'Insufficient funds or item unavailable', variant: 'destructive' });
    },
  });

  const sellItemMutation = useMutation({
    mutationFn: ({ pinId, characterId, itemId, sellPercentage: sp, currencyName }: { pinId: string; characterId: string; itemId: string; sellPercentage: number; currencyName: string }) =>
      api.sellToShop(pinId, { characterId, itemId, sellPercentage: sp, currencyName }),
    onSuccess: (data: any) => {
      queryClient.invalidateQueries({ queryKey: [`/api/characters`] });
      queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}/characters`] });
      if (shopCharacterId) queryClient.invalidateQueries({ queryKey: ['items', shopCharacterId] });
      if (shopkeeperCharId) queryClient.invalidateQueries({ queryKey: ['items', shopkeeperCharId] });
      toast({ title: 'Item sold!', description: data?.earnings ? `Earned ${data.earnings.paid}${data.earnings.cappedByBudget ? ' (shop is low on funds)' : ''}` : 'Sale complete' });
    },
    onError: (err: any) => {
      toast({ title: 'Sale failed', description: err?.message || 'Could not sell item', variant: 'destructive' });
    },
  });

  const handleHaggleRoll = () => {
    if (!shopPin || !shopCharacterId) return;
    const d20 = Math.floor(Math.random() * 20) + 1;
    const char = characters?.find((c: any) => c.id === shopCharacterId);
    const charismaMod = char?.skillCharisma ?? 0;
    const roll = d20 === 1 ? 1 : d20 === 20 ? 20 : Math.max(1, Math.min(20, d20 + charismaMod));
    setHaggleRoll(roll);
    const percentageMap: Record<number, number> = {
      1: 0, 2: 10, 3: 10, 4: 20, 5: 20, 6: 30, 7: 30, 8: 40, 9: 40,
      10: 50, 11: 50, 12: 60, 13: 60, 14: 70, 15: 70, 16: 80, 17: 80,
      18: 100, 19: 100, 20: 120,
    };
    const pct = percentageMap[roll] ?? 80;
    setSellPercentage(pct);
    const rollLabel = d20 === 1 ? 'Nat 1!' : d20 === 20 ? 'Nat 20!' : `d20: ${d20}${charismaMod !== 0 ? ` + CHA ${charismaMod >= 0 ? '+' : ''}${charismaMod} = ${roll}` : ''}`;
    toast({ title: `Charisma Haggle: ${rollLabel}`, description: `Sell rate: ${pct}%` });
    saveHaggleRollMutation.mutate({
      pinId: shopPin.id,
      characterId: shopCharacterId,
      characterName: char?.name || '',
      roll,
      sellPercentage: pct,
      d20Result: d20,
      charismaMod,
    });
  };

  // A character's wallet: every currency-typed item they hold, grouped by
  // name (each GM-invented currency keeps its own stack), plus the flat
  // total value across all of them. Shop affordability/payout further
  // restrict this to just the shop's accepted currency names.
  const getCharacterWallet = (charId: string): { items: { name: string; quantity: number; price: number }[]; totalValue: number } => {
    let itemsList: any[] | undefined;
    if (charId === shopCharacterId && shopCharacterItems) {
      itemsList = shopCharacterItems;
    } else if (charId === shopkeeperCharId && shopkeeperCharacterItems) {
      itemsList = shopkeeperCharacterItems;
    }
    if (!itemsList) return { items: [], totalValue: 0 };
    const currencyItems = itemsList.filter((i: any) => i.itemType === 'currency');
    const items = currencyItems.map((i: any) => ({ name: i.name, quantity: i.quantity || 1, price: i.price || 0 }));
    const totalValue = items.reduce((sum, i) => sum + i.price * i.quantity, 0);
    return { items, totalValue };
  };

  // Value held across only the currency names a shop is set up to accept.
  const getAcceptedValue = (charId: string, acceptedCurrencies: { name: string; price: number }[]) => {
    const acceptedNames = new Set(acceptedCurrencies.map(c => c.name));
    return getCharacterWallet(charId).items
      .filter(i => acceptedNames.has(i.name))
      .reduce((sum, i) => sum + i.price * i.quantity, 0);
  };

  // Load scene folders for the campaign
  const { data: sceneFolders = [] } = useQuery({
    queryKey: ['scene-folders', effectiveCampaignId],
    queryFn: () => api.getSceneFolders(effectiveCampaignId!),
    enabled: !!effectiveCampaignId,
  });

  // Load character folders for the campaign (used for GM hotbar character picker)
  const { data: characterFolders = [] } = useQuery<CharacterFolder[]>({
    queryKey: ['character-folders', effectiveCampaignId],
    queryFn: () => api.getCampaignFolders(effectiveCampaignId!),
    enabled: !!effectiveCampaignId && role === 'gm',
  });

  // Load system species for default token images and character stats (only needed when campaign is loaded)
  // Use public /api/species endpoint that all authenticated users can access - filtered by campaign system
  // Species table uses display names ("Arcana Adventure", "A.A. V2") not slugs
  const campaignSystemSlugForSpecies = (campaign as any)?.system || 'arcana-adventure';
  const speciesSystemName = systemLabel(campaignSystemSlugForSpecies);
  const { data: systemSpecies } = useQuery({
    queryKey: ['/api/species', speciesSystemName],
    queryFn: () => api.getSpecies(speciesSystemName),
    enabled: !!effectiveCampaignId && !isNew,
    staleTime: 5 * 60 * 1000, // Species data doesn't change often, cache for 5 minutes
  });

  // Load campaign species for the campaign (GM-created species)
  const { data: campaignSpeciesList = [] } = useQuery({
    queryKey: ['campaignSpecies', effectiveCampaignId],
    queryFn: () => api.getCampaignSpecies(effectiveCampaignId!),
    enabled: !!effectiveCampaignId && !isNew,
  });

  const memoizedAllSpecies = useMemo(() => {
    return [...(systemSpecies || []), ...campaignSpeciesList].map(s => ({ name: s.name, size: s.size, defaultImage: (s as any).defaultImage }));
  }, [systemSpecies, campaignSpeciesList]);

  const handleBattleMapViewChange = useCallback((v: any) => {
    setCurrentView(v);
    lastViewStateRef.current = v;
  }, []);

  const handleRefetchThrownItems = useCallback(() => {
    queryClient.invalidateQueries({ queryKey: ['thrown-items', activeScene?.id] });
  }, [queryClient, activeScene?.id]);

  const handleCameraTargetReached = useCallback(() => setCameraTarget(null), []);

  // Load feat trees for species form (to assign racial feat trees)
  // Use public endpoint so GMs can access feat trees without admin requirement
  const campaignSystemSlug = (campaign as any)?.system || 'arcana-adventure';
  const { data: featTrees = [] } = useQuery<FeatTree[]>({
    queryKey: ['/api/feat-trees', campaignSystemSlug],
    queryFn: () => api.getPublicFeatTrees(campaignSystemSlug),
    enabled: role === 'gm' && speciesFormOpen,
  });

  // Token effects queries, always pass the campaign's own system explicitly
  // so each system stays isolated (the server only shares v1+v2 by default
  // when no system is passed at all, which would otherwise leak into C.A.).
  const tokenEffectsQuery = useQuery({
    queryKey: ['token-effects', campaignSystemSlug],
    queryFn: () => api.getTokenEffects(false, campaignSystemSlug),
  });

  const tokenActiveEffectsQuery = useQuery({
    queryKey: ['token-active-effects', activeScene?.id, tokens.map(t => t.id).join(',')],
    queryFn: async () => {
      if (!tokens.length) return {};
      const results: Record<string, TokenActiveEffect[]> = {};
      await Promise.all(
        tokens.map(async (token) => {
          try {
            const effects = await api.getTokenActiveEffects(token.id);
            if (effects.length > 0) {
              results[token.id] = effects;
            }
          } catch (e) {
            // Token might not have any effects, ignore errors
          }
        })
      );
      return results;
    },
    enabled: tokens.length > 0,
  });

  // Initiative data query for current turn tracking
  const { data: initiativeData } = useQuery({
    queryKey: [`/api/campaigns/${effectiveCampaignId}/initiative`],
    queryFn: () => api.getCampaignInitiative(effectiveCampaignId!),
    enabled: !!effectiveCampaignId,
  });
  const currentTurnCharacterId = initiativeData?.inCombat ? initiativeData?.currentTurnCharacterId : undefined;

  // Thrown items query for the active scene
  const { data: thrownItems = [] } = useQuery<ThrownItem[]>({
    queryKey: ['thrown-items', activeScene?.id],
    queryFn: () => api.getThrownItems(activeScene!.id),
    enabled: !!activeScene?.id,
  });

  // GM Hotbar query - fetch persisted hotbar from database
  const { data: gmHotbarData } = useQuery({
    queryKey: ['gm-hotbar', effectiveCampaignId],
    queryFn: () => api.getGmHotbar(effectiveCampaignId!),
    enabled: !!effectiveCampaignId && role === 'gm',
  });

  // Get hotbar slots count from campaign settings
  const hotbarSlotsCount = (campaign && typeof campaign === 'object' && 'hotbarSlots' in campaign 
    ? (campaign as any).hotbarSlots as number 
    : 5) || 5;

  // Update local state when server data loads or hotbar slots count changes
  useEffect(() => {
    if (role === 'gm') {
      // If we have server data, use it and resize to match current slot count
      if (gmHotbarData) {
        const resizedHotbar = Array.from({ length: hotbarSlotsCount }, (_, i) => 
          i < gmHotbarData.length ? gmHotbarData[i] : null
        );
        setGmCharacterHotbar(resizedHotbar);
      } else {
        // Initialize with nulls if no server data
        setGmCharacterHotbar(Array.from({ length: hotbarSlotsCount }, () => null));
      }
    }
  }, [gmHotbarData, role, hotbarSlotsCount]);

  // GM Hotbar mutation - persist changes to database
  const updateGmHotbarMutation = useMutation({
    mutationFn: (hotbar: (string | null)[]) => api.updateGmHotbar(effectiveCampaignId!, hotbar),
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to save hotbar", variant: "destructive" });
    },
  });

  // Campaign species mutations
  const createCampaignSpeciesMutation = useMutation({
    mutationFn: (data: Partial<CampaignSpecies>) => api.createCampaignSpecies(effectiveCampaignId!, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['campaignSpecies', effectiveCampaignId] });
      setSpeciesFormOpen(false);
      setEditingSpecies(null);
      toast({ title: "Success", description: "Campaign species created" });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to create species", variant: "destructive" });
    },
  });

  const updateCampaignSpeciesMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: Partial<CampaignSpecies> }) => 
      api.updateCampaignSpecies(effectiveCampaignId!, id, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['campaignSpecies', effectiveCampaignId] });
      setSpeciesFormOpen(false);
      setEditingSpecies(null);
      toast({ title: "Success", description: "Campaign species updated" });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to update species", variant: "destructive" });
    },
  });

  const deleteCampaignSpeciesMutation = useMutation({
    mutationFn: (id: string) => api.deleteCampaignSpecies(effectiveCampaignId!, id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['campaignSpecies', effectiveCampaignId] });
      setDeletingSpecies(null);
      toast({ title: "Success", description: "Campaign species deleted" });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to delete species", variant: "destructive" });
    },
  });

  // Create campaign mutation
  const createCampaignMutation = useMutation({
    mutationFn: ({ name, system }: { name: string; system: string }) => api.createCampaign(name, system),
    onSuccess: (newCampaign) => {
      setCreatedCampaignId(newCampaign.id);
      queryClient.invalidateQueries({ queryKey: ['/api/campaigns'] });
      setLocation(`/campaign/${newCampaign.id}`);
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to create campaign", variant: "destructive" });
    },
  });

  // Create character mutation
  const createCharacterMutation = useMutation({
    mutationFn: (characterData: any) => api.createCharacter(effectiveCampaignId!, characterData),
    onSuccess: (newCharacter) => {
      setCharacter(newCharacter);
      queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}/characters`] });
      toast({ title: "Success", description: "Character created successfully" });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to create character", variant: "destructive" });
    },
  });

  // Update token mutation with optimistic updates to prevent position glitching
  const updateTokenMutation = useMutation({
    mutationFn: ({ id, x, y }: { id: string; x: number; y: number }) => 
      api.updateToken(id, { x, y }),
    onMutate: async ({ id, x, y }) => {
      // Guard: skip optimistic update if campaign ID is not available
      if (!effectiveCampaignId || !sceneIdForTokens) return { previousTokens: undefined, previousLocalTokens: undefined };
      
      const queryKey = [`/api/campaigns/${effectiveCampaignId}/tokens`, sceneIdForTokens];
      
      // Cancel any outgoing refetches to avoid overwriting optimistic update
      await queryClient.cancelQueries({ queryKey });
      
      // Snapshot previous values (both query cache and local state)
      const previousTokens = queryClient.getQueryData(queryKey);
      const previousLocalTokens = [...tokens];
      
      // Optimistically update the token position immediately
      queryClient.setQueryData(queryKey, (old: any[]) => 
        old?.map(token => token.id === id ? { ...token, x, y } : token) || []
      );
      
      // Also update local state for immediate visual feedback
      setTokens(prev => prev.map(token => token.id === id ? { ...token, x, y } : token));
      
      return { previousTokens, previousLocalTokens, queryKey };
    },
    onError: (error: any, _, context) => {
      // Rollback both query cache and local state on error
      if (context?.previousTokens && context?.queryKey) {
        queryClient.setQueryData(context.queryKey, context.previousTokens);
      }
      if (context?.previousLocalTokens) {
        setTokens(context.previousLocalTokens);
      }
      toast({ title: "Error", description: error.message || "Failed to update token", variant: "destructive" });
    },
    onSettled: (_, error, ___, context) => {
      // Only invalidate on error to ensure consistency
      // On success, trust the optimistic update and WebSocket sync
      if (error && context?.queryKey) {
        queryClient.invalidateQueries({ queryKey: context.queryKey });
      }
    }
  });

  // Delete token mutation
  const deleteTokenMutation = useMutation({
    mutationFn: (tokenId: string) => api.deleteToken(tokenId),
    onSuccess: (_, tokenId) => {
      setTokens(prev => prev.filter(t => t.id !== tokenId));
      queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}/tokens`, sceneIdForTokens] });
      toast({ title: "Success", description: "Token removed from battlemap" });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to delete token", variant: "destructive" });
    },
  });

  // Create token mutation - includes sceneId for per-scene tokens
  const createTokenMutation = useMutation({
    mutationFn: (tokenData: any) => api.createToken(effectiveCampaignId!, { ...tokenData, sceneId: sceneIdForTokens }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}/tokens`, sceneIdForTokens] });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to create token", variant: "destructive" });
    },
  });

  // Update campaign mutation
  const updateCampaignMutation = useMutation({
    mutationFn: (data: any) => api.updateCampaign(effectiveCampaignId!, data),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}`] });
    },
  });

  // Update scene mutation
  const activeSceneIdRef = useRef<string | null>(null);
  useEffect(() => {
    activeSceneIdRef.current = activeScene?.id ?? null;
  }, [activeScene?.id]);
  
  const updateSceneMutation = useMutation({
    mutationFn: (data: Partial<Scene> & { _sceneId?: string }) => {
      const sceneId = data._sceneId || activeSceneIdRef.current || activeScene?.id;
      if (!sceneId) throw new Error("No active scene");
      const { _sceneId, ...updateData } = data;
      return api.updateScene(sceneId, updateData);
    },
    onSuccess: (_data, variables) => {
      const sceneId = variables._sceneId || activeSceneIdRef.current || activeScene?.id;
      if (sceneId) {
        queryClient.invalidateQueries({ queryKey: [`/api/scenes/${sceneId}`] });
      }
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to update scene", variant: "destructive" });
    },
  });

  // Token effect mutations
  const applyEffectMutation = useMutation({
    mutationFn: ({ tokenId, effectId }: { tokenId: string; effectId: string }) => 
      api.applyTokenEffect(tokenId, effectId, 'manual'),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['token-active-effects'] });
      toast({ title: 'Effect applied' });
    },
    onError: () => {
      toast({ title: 'Failed to apply effect', variant: 'destructive' });
    }
  });

  const removeEffectMutation = useMutation({
    mutationFn: (activeEffectId: string) => api.removeTokenActiveEffect(activeEffectId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['token-active-effects'] });
      toast({ title: 'Effect removed' });
    },
    onError: () => {
      toast({ title: 'Failed to remove effect', variant: 'destructive' });
    }
  });

  // Toggle token invisibility mutation with optimistic updates for instant feedback
  const toggleInvisibilityMutation = useMutation({
    mutationFn: ({ tokenId, isInvisible }: { tokenId: string; isInvisible: boolean }) => 
      api.updateToken(tokenId, { isInvisible } as any),
    onMutate: async ({ tokenId, isInvisible }) => {
      // Guard: skip optimistic update if campaign ID is not available
      if (!effectiveCampaignId) return { previousTokens: undefined };
      
      const queryKey = [`/api/campaigns/${effectiveCampaignId}/tokens`];
      
      // Cancel any outgoing refetches to avoid overwriting optimistic update
      await queryClient.cancelQueries({ queryKey });
      
      // Snapshot previous value
      const previousTokens = queryClient.getQueryData(queryKey);
      
      // Optimistically update the token
      queryClient.setQueryData(queryKey, (old: any[]) => 
        old?.map(token => token.id === tokenId ? { ...token, isInvisible } : token) || []
      );
      
      return { previousTokens, queryKey };
    },
    onSuccess: (_, { isInvisible }) => {
      toast({ title: isInvisible ? 'Token hidden from players' : 'Token visible to players' });
    },
    onError: (_, __, context) => {
      // Rollback on error
      if (context?.previousTokens && context?.queryKey) {
        queryClient.setQueryData(context.queryKey, context.previousTokens);
      }
      toast({ title: 'Failed to toggle invisibility', variant: 'destructive' });
    },
    onSettled: (_, __, ___, context) => {
      // Refetch to ensure consistency
      if (context?.queryKey) {
        queryClient.invalidateQueries({ queryKey: context.queryKey });
      } else if (effectiveCampaignId) {
        queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}/tokens`] });
      }
    }
  });

  // Create scene mutation
  const createSceneMutation = useMutation({
    mutationFn: (name: string) => api.createScene(effectiveCampaignId!, { name, campaignId: effectiveCampaignId!, backgroundImage: DEFAULT_BATTLEMAP }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}/scenes`] });
      toast({ title: "Success", description: "Scene created successfully" });
      setNewSceneName("");
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to create scene", variant: "destructive" });
    },
  });

  // Delete scene mutation
  const deleteSceneMutation = useMutation({
    mutationFn: (sceneId: string) => api.deleteScene(sceneId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}/scenes`] });
      toast({ title: "Success", description: "Scene deleted successfully" });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to delete scene", variant: "destructive" });
    },
  });

  // Set active scene mutation (for players)
  const setActiveSceneMutation = useMutation({
    mutationFn: (sceneId: string) => api.setActiveScene(effectiveCampaignId!, sceneId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}`] });
      toast({ title: "Scene Activated", description: "Players can now see this scene" });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to change active scene", variant: "destructive" });
    },
  });

  // Scene folder mutations
  const createSceneFolderMutation = useMutation({
    mutationFn: (name: string) => api.createSceneFolder(effectiveCampaignId!, { name, sortOrder: sceneFolders.length }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['scene-folders', effectiveCampaignId] });
      setNewSceneFolderName('');
      toast({ title: "Success", description: "Folder created" });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to create folder", variant: "destructive" });
    },
  });

  const updateSceneFolderMutation = useMutation({
    mutationFn: ({ id, name }: { id: string; name: string }) => api.updateSceneFolder(effectiveCampaignId!, id, { name }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['scene-folders', effectiveCampaignId] });
      setEditingSceneFolderId(null);
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to update folder", variant: "destructive" });
    },
  });

  const deleteSceneFolderMutation = useMutation({
    mutationFn: (id: string) => api.deleteSceneFolder(effectiveCampaignId!, id),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['scene-folders', effectiveCampaignId] });
      queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}/scenes`] });
      toast({ title: "Success", description: "Folder deleted" });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to delete folder", variant: "destructive" });
    },
  });

  const moveSceneToFolderMutation = useMutation({
    mutationFn: ({ sceneId, folderId }: { sceneId: string; folderId: string | null }) => 
      api.moveSceneToFolder(sceneId, folderId),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}/scenes`] });
    },
    onError: (error: any) => {
      toast({ title: "Error", description: error.message || "Failed to move scene", variant: "destructive" });
    },
  });

  // Helper functions for scene folders
  const getScenesInFolder = (folderId: string | null) => {
    return allScenes?.filter((s: Scene) => s.folderId === folderId) || [];
  };
  const unfiledScenes = allScenes?.filter((s: Scene) => !s.folderId) || [];

  const toggleSceneFolder = (folderId: string) => {
    setExpandedSceneFolders(prev => {
      const next = new Set(prev);
      if (next.has(folderId)) {
        next.delete(folderId);
      } else {
        next.add(folderId);
      }
      return next;
    });
  };

  // GM Character Hotbar helper functions
  const getCharactersInFolder = (folderId: string | null) => {
    return (characters as any[] || []).filter((c: any) => c.folderId === folderId);
  };
  const unfiledCharacters = (characters as any[] || []).filter((c: any) => !c.folderId);
  
  // Long-press state for hotbar removal
  const hotbarLongPressRef = useRef<{ timer: NodeJS.Timeout | null; slotIndex: number | null }>({ timer: null, slotIndex: null });
  const [hotbarLongPressSlot, setHotbarLongPressSlot] = useState<number | null>(null);
  
  const addCharacterToHotbar = (slotIndex: number, characterId: string) => {
    const newHotbar = [...gmCharacterHotbar];
    newHotbar[slotIndex] = characterId;
    setGmCharacterHotbar(newHotbar);
    setHotbarSelectorOpen(null);
    updateGmHotbarMutation.mutate(newHotbar);
  };
  
  const removeCharacterFromHotbar = (slotIndex: number) => {
    const newHotbar = [...gmCharacterHotbar];
    newHotbar[slotIndex] = null;
    setGmCharacterHotbar(newHotbar);
    updateGmHotbarMutation.mutate(newHotbar);
  };
  
  const handleHotbarPointerDown = (slotIndex: number) => {
    const characterId = gmCharacterHotbar[slotIndex];
    if (characterId) {
      hotbarLongPressRef.current.slotIndex = slotIndex;
      hotbarLongPressRef.current.timer = setTimeout(() => {
        setHotbarLongPressSlot(slotIndex);
      }, 600); // 600ms for long press
    }
  };
  
  const handleHotbarPointerUp = (slotIndex: number) => {
    if (hotbarLongPressRef.current.timer) {
      clearTimeout(hotbarLongPressRef.current.timer);
      hotbarLongPressRef.current.timer = null;
    }
    // If long press was triggered, the dialog is open - don't open character sheet
    if (hotbarLongPressSlot !== null) return;
    
    // Normal click - open character sheet or selector
    const characterId = gmCharacterHotbar[slotIndex];
    if (characterId) {
      const char = (characters as any[] || []).find((c: any) => c.id === characterId);
      if (char) {
        openCharacterSheet(char);
      }
    } else {
      setHotbarSelectorOpen(slotIndex);
    }
  };
  
  const handleHotbarPointerLeave = () => {
    if (hotbarLongPressRef.current.timer) {
      clearTimeout(hotbarLongPressRef.current.timer);
      hotbarLongPressRef.current.timer = null;
    }
  };
  
  const handleHotbarSlotClick = (slotIndex: number) => {
    const characterId = gmCharacterHotbar[slotIndex];
    if (characterId) {
      const char = (characters as any[] || []).find((c: any) => c.id === characterId);
      if (char) {
        openCharacterSheet(char);
      }
    } else {
      setHotbarSelectorOpen(slotIndex);
    }
  };
  
  const getHotbarCharacter = (slotIndex: number) => {
    const characterId = gmCharacterHotbar[slotIndex];
    if (!characterId) return null;
    return (characters as any[] || []).find((c: any) => c.id === characterId) || null;
  };

  // Update character mutation
  const updateCharacterMutation = useMutation({
    mutationFn: ({ id, data }: { id: string; data: any }) => api.updateCharacter(id, data),
    onMutate: async ({ id, data }) => {
      await queryClient.cancelQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}/characters`] });
      const previousCharacters = queryClient.getQueryData([`/api/campaigns/${effectiveCampaignId}/characters`]);
      queryClient.setQueryData([`/api/campaigns/${effectiveCampaignId}/characters`], (old: any) => {
        if (!old) return old;
        return old.map((c: any) => c.id === id ? { ...c, ...data } : c);
      });
      // Instant local feedback: patch any in-memory state that mirrors this character
      // so the sheet/inspector reflect the change without waiting on the server round-trip.
      queryClient.setQueryData([`/api/characters/${id}`], (old: any) => old ? { ...old, ...data } : old);
      queryClient.setQueryData(['character', id], (old: any) => old ? { ...old, ...data } : old);
      setCharacter((prev: any) => (prev && prev.id === id ? { ...prev, ...data } : prev));
      setInspectedChar((prev: any) => (prev && prev.id === id ? { ...prev, ...data } : prev));
      setOpenCharacterSheets((prev: any[]) =>
        prev.map((sheet: any) => (sheet.id === id ? { ...sheet, ...data } : sheet))
      );
      return { previousCharacters };
    },
    onSuccess: (_, variables) => {
      queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}/characters`] });
      gameWs.sendCharacterUpdate(variables.id);
    },
    onError: (error: any, _, context) => {
      if (context?.previousCharacters) {
        queryClient.setQueryData([`/api/campaigns/${effectiveCampaignId}/characters`], context.previousCharacters);
      }
      toast({ title: "Error", description: error.message || "Failed to update character", variant: "destructive" });
    },
  });

  // Handle New Campaign Creation - Show dialog instead of auto-creating
  useEffect(() => {
    if (role === 'gm' && isNew && !hasCreatedRef.current && user) {
      setShowCampaignDialog(true);
      hasCreatedRef.current = true;
    }
  }, [role, isNew, user]);

  const handleCreateCampaign = () => {
    if (!newCampaignName.trim()) {
      toast({ title: "Error", description: "Please enter a campaign name", variant: "destructive" });
      return;
    }
    createCampaignMutation.mutate({ name: newCampaignName.trim(), system: newCampaignSystem });
    setShowCampaignDialog(false);
  };

  const handleDeleteToken = useCallback((tokenId: string) => {
    deleteTokenMutation.mutate(tokenId);
  }, []);

  // Load tokens from API - preserve positions of tokens moved locally within last 3 seconds
  const localTokenMoveTimesRef = useRef<Map<string, number>>(new Map());
  // The exact grid-cell route a token's last commit (local drag or a
  // remote player's) actually followed, keyed by token id. BattleMap's own
  // animation effect consumes and clears these, when present it animates
  // along the real path instead of reconstructing a shortest-route guess
  // from the old/new position.
  const tokenMovePathsRef = useRef<Map<string, { x: number; y: number }[]>>(new Map());
  useEffect(() => {
    if (tokensData && Array.isArray(tokensData)) {
      const now = Date.now();
      setTokens(prev => {
        if (prev.length === 0) return tokensData;
        const prevMap = new Map(prev.map(t => [t.id, t]));
        return tokensData.map((serverToken: any) => {
          const lastMoveTime = localTokenMoveTimesRef.current.get(serverToken.id);
          if (lastMoveTime && now - lastMoveTime < 3000) {
            const localToken = prevMap.get(serverToken.id);
            if (localToken) {
              return { ...serverToken, x: localToken.x, y: localToken.y };
            }
          }
          return serverToken;
        });
      });
    }
  }, [tokensData]);

  // Agnostic buttons can act on "@target": the note behind the targeted token.
  useEffect(() => {
    if (!isAgnostic) return;
    const t = targetedTokenId ? (tokens as any[]).find((x: any) => x.id === targetedTokenId) : null;
    setAgTargets(t?.agnosticNoteId ? [t.agnosticNoteId] : []);
    // Leaving this campaign: its targets must not follow into another one.
    return () => setAgTargets([]);
  }, [isAgnostic, targetedTokenId, tokens]);

  // Load current map from campaign
  useEffect(() => {
    if (campaign && typeof campaign === 'object') {
      if ('currentMap' in campaign && typeof campaign.currentMap === 'string') {
        setCurrentMap(campaign.currentMap);
      }
    }
  }, [campaign]);

  // Store characters ref for stable closure access in async callbacks
  const charactersRef = useRef<any[]>([]);
  useEffect(() => {
    if (characters && Array.isArray(characters)) {
      charactersRef.current = characters;
    }
  }, [characters]);

  // Load assigned character from persistence for both GMs and players
  useEffect(() => {
    // Wait for characters to be loaded AND populated
    if (!effectiveCampaignId || charactersLoading) return;
    if (!characters || !Array.isArray(characters) || characters.length === 0) {
      // For GMs with no characters yet, still set GM mode
      if (role === 'gm') {
        setCharacter({ name: 'GM', class: 'admin' });
      }
      return;
    }
    
    // Capture characters at effect run time (stable for async callback)
    const currentCharacters = characters as any[];
    
    // Try to load persisted assigned character first
    api.getAssignedCharacter(effectiveCampaignId).then(({ characterId }) => {
      if (characterId) {
        const assignedChar = currentCharacters.find((c: any) => c.id === characterId);
        if (assignedChar) {
          setCharacter(assignedChar);
          // For GMs, also set inspectedChar so the UI shows (hotbars, tabs, etc.)
          if (role === 'gm') {
            setInspectedChar(assignedChar);
          }
          return;
        }
      }
      // No persisted assignment found - use role-based fallback
      if (role === 'gm') {
        // GMs default to GM view mode if no character assigned
        setCharacter({ name: 'GM', class: 'admin' });
      } else if (role === 'player' && currentCharacters.length > 0) {
        // Players fall back to finding their own character
        const playerChar = currentCharacters.find((c: any) => c.userId === user?.id);
        if (playerChar) {
          setCharacter(playerChar);
        }
      }
    }).catch(() => {
      // On error, use role-based fallback
      if (role === 'gm') {
        setCharacter({ name: 'GM', class: 'admin' });
      } else if (role === 'player' && currentCharacters.length > 0) {
        const playerChar = currentCharacters.find((c: any) => c.userId === user?.id);
        if (playerChar) {
          setCharacter(playerChar);
        }
      }
    });
  }, [role, characters, charactersLoading, user, effectiveCampaignId]);

  // Store refs for stable closures in WebSocket handler
  const queryClientRef = useRef(queryClient);
  const toastRef = useRef(toast);
  const sceneIdForTokensRef = useRef(sceneIdForTokens);
  const effectiveCampaignIdRef = useRef(effectiveCampaignId);
  const membersRef = useRef(members);
  const incognitoFlagRef = useRef(isIncognitoMode && isAdmin);
  const spectatorModeRef = useRef(spectatorMode);
  const spectatorFollowRef = useRef(spectatorFollow);
  const spectatorFollowUserIdRef = useRef(spectatorFollowUserId);
  const gmUserIdRef = useRef<string | undefined>(undefined);
  const userIdRef = useRef(user?.id);
  // Tracks last time (ms) we received a viewport_update from each userId, used to
  // gracefully fall back to the host when the chosen player stops broadcasting.
  const lastViewportAtRef = useRef<Map<string, number>>(new Map());
  useEffect(() => {
    queryClientRef.current = queryClient;
    toastRef.current = toast;
    sceneIdForTokensRef.current = sceneIdForTokens;
    effectiveCampaignIdRef.current = effectiveCampaignId;
    membersRef.current = members;
    incognitoFlagRef.current = isIncognitoMode && isAdmin;
    spectatorModeRef.current = spectatorMode;
    spectatorFollowRef.current = spectatorFollow;
    spectatorFollowUserIdRef.current = spectatorFollowUserId;
    gmUserIdRef.current = (campaign as { gmUserId?: string } | undefined)?.gmUserId;
    userIdRef.current = user?.id;
  }, [queryClient, toast, sceneIdForTokens, effectiveCampaignId, members, isIncognitoMode, isAdmin, spectatorMode, spectatorFollow, spectatorFollowUserId, campaign, user?.id]);

  // Helper function to get display name (username)
  const getDisplayName = (userId: string, fallbackUsername: string): string => {
    return fallbackUsername;
  };

  // WebSocket connection (with incognito support for admins)
  useEffect(() => {
    if (effectiveCampaignId && !wsConnectedRef.current) {
      const shouldUseIncognito = isIncognitoMode && isAdmin;
      gameWs.connect(effectiveCampaignId, shouldUseIncognito, spectatorMode);
      wsConnectedRef.current = true;

      const unsubscribe = gameWs.onMessage((data) => {
        console.log('WebSocket message received:', data.type, data);
        if (data.type === 'token_move') {
          if (data.userId === userIdRef.current) {
            return;
          }
          // Someone else's move counts as fresh too. The server saves a move a
          // moment after it's sent, so a token list loaded in between still
          // has the old square, and taking that pulled the token back to where
          // it started on this screen until the next refresh.
          localTokenMoveTimesRef.current.set(data.tokenId, Date.now());
          if (Array.isArray(data.path) && data.path.length > 1) {
            tokenMovePathsRef.current.set(data.tokenId, data.path);
          }
          setTokens(prev => prev.map(t =>
            t.id === data.tokenId ? { ...t, x: data.x, y: data.y } : t
          ));
          const currentCampaignId = effectiveCampaignIdRef.current;
          const currentSceneId = sceneIdForTokensRef.current;
          if (currentCampaignId && currentSceneId) {
            queryClientRef.current.setQueryData(
              [`/api/campaigns/${currentCampaignId}/tokens`, currentSceneId],
              (oldData: any[] | undefined) => {
                if (!oldData) return oldData;
                return oldData.map((t: any) => t.id === data.tokenId ? { ...t, x: data.x, y: data.y } : t);
              }
            );
          }
        }
        if (data.type === 'token_move_rollback') {
          // Server rejected the move - revert token to original position
          if (data.x !== undefined && data.y !== undefined) {
            // Where the server put it is the word on it now, not the move it refused.
            localTokenMoveTimesRef.current.delete(data.tokenId);
            setTokens(prev => prev.map(t => 
              t.id === data.tokenId ? { ...t, x: data.x, y: data.y } : t
            ));
            // Also update the React Query cache
            const currentCampaignId = effectiveCampaignIdRef.current;
            const currentSceneId = sceneIdForTokensRef.current;
            if (currentCampaignId && currentSceneId) {
              queryClientRef.current.setQueryData(
                [`/api/campaigns/${currentCampaignId}/tokens`, currentSceneId],
                (oldData: any[] | undefined) => {
                  if (!oldData) return oldData;
                  return oldData.map((t: any) => t.id === data.tokenId ? { ...t, x: data.x, y: data.y } : t);
                }
              );
            }
          }
        }
        if (data.type === 'dc_save_prompt') {
          setDcSavePrompt({
            targetCharacterId: data.targetCharacterId,
            saveRequestId: data.saveRequestId,
            spellName: data.spellName,
            saveAttribute: data.saveAttribute,
            saveDc: data.saveDc,
            damage: data.damage,
            damageType: data.damageType,
            saveSuccessEffect: data.saveSuccessEffect,
            casterName: data.casterName,
            isHealing: data.isHealing,
          });
        }
        if (data.type === 'save_roll_result') {
          const resolver = saveRollResolverRef.current.get(data.saveRequestId);
          if (resolver) {
            resolver({ saved: data.saved, roll: data.roll, total: data.total });
            saveRollResolverRef.current.delete(data.saveRequestId);
          }
        }
        if (data.type === 'character_changed') {
          // Force immediate refetch for character changes
          queryClientRef.current.refetchQueries({ queryKey: [`/api/campaigns/${effectiveCampaignIdRef.current}/characters`] });
          if (data.characterId) {
            queryClientRef.current.refetchQueries({ queryKey: [`/api/characters/${data.characterId}`] });
          }
        }
        // Instant fan-out for newly created characters: inject into the list cache so
        // every client (GM and authorized players) sees them without waiting for the
        // background refetch round-trip.
        if (data.type === 'character_created' && data.character) {
          const created = data.character;
          queryClientRef.current.setQueryData(
            [`/api/campaigns/${effectiveCampaignIdRef.current}/characters`],
            (oldData: any[] | undefined) => {
              if (!oldData) return oldData;
              if (oldData.some((c: any) => c.id === created.id)) return oldData;
              return [...oldData, created];
            }
          );
          // Background reconciliation (covers permission-filtered lists for non-GM clients).
          queryClientRef.current.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignIdRef.current}/characters`] });
        }
        if (data.type === 'character_deleted' && data.characterId) {
          queryClientRef.current.setQueryData(
            [`/api/campaigns/${effectiveCampaignIdRef.current}/characters`],
            (oldData: any[] | undefined) => oldData ? oldData.filter((c: any) => c.id !== data.characterId) : oldData
          );
        }
        if (data.type === 'campaign_data_changed') {
          const cid = effectiveCampaignIdRef.current;
          const campaignQueryMap: Record<string, string[][]> = {
            'template-items': [[`/api/campaigns/${cid}/template-items`], ['system-items-summary'], ['system-items']],
            'species': [[`/api/campaigns/${cid}/species`], ['system-species'], ['species']],
          };
          const keys = campaignQueryMap[data.entity];
          if (keys) {
            keys.forEach(key => queryClientRef.current.invalidateQueries({ queryKey: key }));
          }
        }
        // Admin (global library) changes broadcast to ALL clients. Refresh the
        // in-campaign pickers/lists so newly created admin content is usable on a
        // character sheet without a page reload.
        if (data.type === 'admin_data_changed') {
          const cid = effectiveCampaignIdRef.current;
          const adminQueryMap: Record<string, string[][]> = {
            'system-items': [['system-items-summary'], ['template-items-summary'], ['system-items'], [`/api/campaigns/${cid}/template-items`], ['item-image']],
            'item-templates': [['system-items-summary'], ['template-items-summary'], ['item-templates'], [`/api/campaigns/${cid}/template-items`], ['item-image']],
            'system-spells': [['system-spells-summary'], ['v3-character-spells'], ['system-spells']],
            'crafter-recipe-templates': [['crafter-recipe-templates'], ['craft-recipes-play']],
            'craft-recipes': [['craft-recipes-play'], ['craft-recipes']],
            'skills': [['system-skills']],
            'system-species': [['species']],
            'classes': [['classes']],
            'system-traits': [['system-traits']],
            'ca-abilities': [['ca-abilities-assign'], ['ca-abilities']],
            'character-templates': [['character-templates']],
          };
          const keys = adminQueryMap[data.entity];
          if (keys) {
            keys.forEach(key => queryClientRef.current.invalidateQueries({ queryKey: key }));
          }
        }
        // Handle real-time character updates - update local state if it matches current character
        if (data.type === 'character_updated' && data.character) {
          const updatedChar = data.character;
          // Update the character state if it matches the currently active character
          setCharacter((prev: any) => {
            if (prev && prev.id === updatedChar.id) {
              return updatedChar;
            }
            return prev;
          });
          // Update inspectedChar state if it matches
          setInspectedChar((prev: any) => {
            if (prev && prev.id === updatedChar.id) {
              return updatedChar;
            }
            return prev;
          });
          // Update openCharacterSheets if any match (for character sheet panels)
          setOpenCharacterSheets((prev: any[]) => 
            prev.map((sheet: any) => sheet.id === updatedChar.id ? updatedChar : sheet)
          );
          // Immediately update the characters query cache for instant UI updates
          queryClientRef.current.setQueryData(
            [`/api/campaigns/${effectiveCampaignIdRef.current}/characters`],
            (oldData: any[] | undefined) => {
              if (!oldData) return oldData;
              return oldData.map((c: any) => c.id === updatedChar.id ? updatedChar : c);
            }
          );
          // Also update individual character cache
          queryClientRef.current.setQueryData(
            [`/api/characters/${updatedChar.id}`],
            updatedChar
          );
          // Also set data under the ['character', id] key used by GameComponents
          queryClientRef.current.setQueryData(
            ['character', updatedChar.id],
            updatedChar
          );
          // Invalidate all character-related query keys to ensure fresh data
          // GameComponents uses ['character', id] while Campaign uses ['/api/characters/${id}']
          queryClientRef.current.invalidateQueries({ queryKey: [`/api/characters/${updatedChar.id}`] });
          queryClientRef.current.invalidateQueries({ queryKey: ['character', updatedChar.id] });
          queryClientRef.current.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignIdRef.current}/characters`] });
          queryClientRef.current.invalidateQueries({ queryKey: ['items', updatedChar.id] });
          queryClientRef.current.invalidateQueries({ queryKey: ['spells', updatedChar.id] });
          queryClientRef.current.invalidateQueries({ queryKey: ['hotbars', updatedChar.id] });
          queryClientRef.current.invalidateQueries({ queryKey: ['character-feats', updatedChar.id] });
          queryClientRef.current.invalidateQueries({ queryKey: ['character-traits', updatedChar.id] });
          queryClientRef.current.invalidateQueries({ queryKey: ['character-custom-skills', updatedChar.id] });
        }
        if (data.type === 'character_class_updated' && data.characterId) {
          queryClientRef.current.invalidateQueries({ queryKey: ['character-classes', data.characterId] });
          queryClientRef.current.invalidateQueries({ queryKey: [`/api/characters/${data.characterId}`] });
          queryClientRef.current.invalidateQueries({ queryKey: ['character', data.characterId] });
        }
        if (data.type === 'permission_update') {
          console.log('Permission update received:', data);
          // Force immediate refetch for permission changes and character list
          // Characters list may change since visibility depends on permissions
          queryClientRef.current.refetchQueries({ queryKey: [`/api/campaigns/${effectiveCampaignIdRef.current}/my-permissions`] });
          queryClientRef.current.refetchQueries({ queryKey: [`/api/campaigns/${effectiveCampaignIdRef.current}/characters`] });
          // V3 free hotbar re-validates access per entry on read; refetch so
          // revoked characters/items disappear from slots immediately.
          queryClientRef.current.refetchQueries({ queryKey: ['free-hotbar', effectiveCampaignIdRef.current] });
          queryClientRef.current.invalidateQueries({ queryKey: ['free-hotbar-chars', effectiveCampaignIdRef.current] });
          
          // Show toast only for the affected user (don't spam other users)
          if (data.targetUserId === user?.id) {
            const accessDesc = data.accessLevel === 'edit' ? 'edit (can edit)' : 
                               data.accessLevel === 'view' ? 'view (full stats)' :
                               data.accessLevel === 'name' ? 'name (token only)' : 'none';
            toastRef.current({ 
              title: "Access Changed", 
              description: `Access to ${data.characterName || 'a character'} is now ${accessDesc}`,
              variant: data.accessLevel === 'none' ? 'destructive' : 'default'
            });
          }
        }
        if (data.type === 'initiative_update' || data.type === 'combat_update') {
          // Force immediate refetch for initiative/combat updates
          if (data.campaignId) {
            queryClientRef.current.refetchQueries({ queryKey: [`/api/campaigns/${data.campaignId}/initiative`] });
          }
        }
        // Swampy: the Fear pool, the Working Ledger and a Warren's condition are
        // all shared table state, so a change by anyone has to reach everyone.
        if (data.type === 'swampy_fear_changed' && data.campaignId === effectiveCampaignId) {
          queryClientRef.current.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}`] });
        }
        if (data.type === 'swampy_ledger_changed' && data.campaignId === effectiveCampaignId) {
          queryClientRef.current.invalidateQueries({ queryKey: ['swampy-workings', effectiveCampaignId] });
        }
        if (data.type === 'swampy_warren_changed' && data.campaignId === effectiveCampaignId) {
          queryClientRef.current.invalidateQueries({ queryKey: ['swampy-warrens', effectiveCampaignId] });
        }
        // A reading can make the reader visible to powerful forces - the table
        // is told it happened rather than it being a private query.
        if (data.type === 'swampy_reading' && data.campaignId === effectiveCampaignId) {
          const count = data.reading?.cards?.length ?? 0;
          toast({
            title: 'The Deck of Houses was read',
            description: `${data.reading?.spreadName || 'A reading'}, ${count} card${count === 1 ? '' : 's'} drawn.`,
          });
        }

        if (data.type === 'dice_roll' && data.roll) {
          // Trigger battlemap dice notification - use nickname if available
          const rollWithNickname = {
            ...data.roll,
            username: data.roll.userId ? getDisplayName(data.roll.userId, data.roll.username) : data.roll.username
          };
          triggerBattlemapDiceRoll(rollWithNickname);
        }
        if (data.type === 'initiative_roll') {
          // Trigger initiative roll notification - use nickname if available
          // Don't broadcast - server already sent to all clients
          const displayName = data.userId ? getDisplayName(data.userId, data.username) : data.username;
          triggerInitiativeNotification(
            data.result,
            data.modifier,
            data.total,
            displayName,
            data.characterName,
            false // broadcast = false, server already sent to all clients
          );
        }
        
        // Handle effect roll notifications - token effects triggering damage/healing
        // Don't broadcast - server already sent to all clients
        if (data.type === 'effect_roll') {
          triggerEffectRollNotification(
            data.effectName,
            data.rolls,
            data.bonus,
            data.total,
            data.damageType,
            data.isHealing,
            data.characterName,
            false // broadcast = false, server already sent to all clients
          );
        }
        
        // Handle effect expiration - remove expired effects from tokens
        if (data.type === 'effect_expired') {
          const { tokenId, effectId, effectName, characterName } = data;
          // Invalidate token active effects to refresh the UI
          queryClientRef.current.invalidateQueries({ queryKey: [`/api/tokens/${tokenId}/active-effects`] });
          // Show toast notification for effect expiration
          toast({
            title: "Effect Expired",
            description: `${effectName} on ${characterName} has worn off.`,
          });
        }
        
        // Handle effect duration updates - update remaining duration on effects
        if (data.type === 'effect_duration_update') {
          const { tokenId, activeEffectId, remainingDuration } = data;
          // Invalidate token active effects to refresh the UI with new duration
          queryClientRef.current.invalidateQueries({ queryKey: [`/api/tokens/${tokenId}/active-effects`] });
        }
        
        // Handle combat HP updates - real-time damage/healing
        if (data.type === 'character_hp_update') {
          const { characterId, hp, previousHp, damage, isHealing, attackerName } = data;
          // Update local character state if it matches
          setCharacter((prev: any) => {
            if (prev && prev.id === characterId) {
              return { ...prev, hp };
            }
            return prev;
          });
          // Update inspected character if it matches
          setInspectedChar((prev: any) => {
            if (prev && prev.id === characterId) {
              return { ...prev, hp };
            }
            return prev;
          });
          // Immediately update the characters query cache for instant HP bar updates on tokens
          queryClientRef.current.setQueryData(
            [`/api/campaigns/${effectiveCampaignIdRef.current}/characters`],
            (oldData: any[] | undefined) => {
              if (!oldData) return oldData;
              return oldData.map((c: any) => c.id === characterId ? { ...c, hp } : c);
            }
          );
          // Also update individual character cache
          queryClientRef.current.setQueryData(
            [`/api/characters/${characterId}`],
            (oldData: any | undefined) => {
              if (!oldData) return oldData;
              return { ...oldData, hp };
            }
          );
        }
        
        // Handle combat Energy updates - real-time energy gain/drain
        if (data.type === 'character_energy_update') {
          const { characterId, energy } = data;
          // Update local character state if it matches
          setCharacter((prev: any) => {
            if (prev && prev.id === characterId) {
              return { ...prev, energy };
            }
            return prev;
          });
          // Update inspected character if it matches
          setInspectedChar((prev: any) => {
            if (prev && prev.id === characterId) {
              return { ...prev, energy };
            }
            return prev;
          });
          // Immediately update the characters query cache
          queryClientRef.current.setQueryData(
            [`/api/campaigns/${effectiveCampaignIdRef.current}/characters`],
            (oldData: any[] | undefined) => {
              if (!oldData) return oldData;
              return oldData.map((c: any) => c.id === characterId ? { ...c, energy } : c);
            }
          );
          // Also update individual character cache
          queryClientRef.current.setQueryData(
            [`/api/characters/${characterId}`],
            (oldData: any | undefined) => {
              if (!oldData) return oldData;
              return { ...oldData, energy };
            }
          );
        }

        if (data.type === 'character_mana_update') {
          const { characterId, mana } = data;
          setCharacter((prev: any) => {
            if (prev && prev.id === characterId) {
              return { ...prev, mana };
            }
            return prev;
          });
          setInspectedChar((prev: any) => {
            if (prev && prev.id === characterId) {
              return { ...prev, mana };
            }
            return prev;
          });
          queryClientRef.current.setQueryData(
            [`/api/campaigns/${effectiveCampaignIdRef.current}/characters`],
            (oldData: any[] | undefined) => {
              if (!oldData) return oldData;
              return oldData.map((c: any) => c.id === characterId ? { ...c, mana } : c);
            }
          );
          queryClientRef.current.setQueryData(
            [`/api/characters/${characterId}`],
            (oldData: any | undefined) => {
              if (!oldData) return oldData;
              return { ...oldData, mana };
            }
          );
        }
        
        // Handle token CRUD - real-time token updates
        // Only apply updates if the token belongs to the current scene (or is legacy with null sceneId)
        // Use ref to avoid stale closure - this handler is registered once on mount
        const currentSceneId = sceneIdForTokensRef.current;
        if (data.type === 'token_created' && data.token) {
          // Only add if token belongs to current scene or is legacy (null sceneId)
          if (data.token.sceneId === currentSceneId || !data.token.sceneId) {
            setTokens(prev => {
              // Avoid duplicates
              if (prev.some(t => t.id === data.token.id)) return prev;
              return [...prev, data.token];
            });
          }
        }
        if (data.type === 'token_updated' && data.token) {
          if (data.token.sceneId === currentSceneId || !data.token.sceneId) {
            // A token that has just moved keeps its new square: this copy of it
            // may have been read before the move was saved. A change of shape
            // (a new sheet behind it) puts it where the server says.
            const movedAt = localTokenMoveTimesRef.current.get(data.token.id);
            const fresh = !!movedAt && Date.now() - movedAt < 3000;
            setTokens(prev => {
              const exists = prev.some(t => t.id === data.token.id);
              if (exists) {
                return prev.map(t => {
                  if (t.id !== data.token.id) return t;
                  const keep = fresh && (t as any).agnosticNoteId === data.token.agnosticNoteId;
                  return keep ? { ...t, ...data.token, x: t.x, y: t.y } : { ...t, ...data.token };
                });
              } else {
                return [...prev, data.token];
              }
            });
          }
        }
        if (data.type === 'token_deleted' && data.tokenId) {
          setTokens(prev => prev.filter(t => t.id !== data.tokenId));
        }

        // Sub-resource live sync (items / spells / hotbar / feats / traits /
        // custom skills). These handlers also live in CampaignMenu, but that
        // component can be unmounted; this page handler is always mounted, so
        // every connected client refreshes instantly regardless of menu state.
        if (data.type === 'item_created' || data.type === 'item_updated' || data.type === 'item_deleted') {
          if (data.type === 'item_updated' && data.characterId && data.item) {
            // A Beast Orb (C.A.) flipping isAbsorbed moves between the two
            // lists entirely rather than just changing a field in place -
            // the normal inventory list excludes absorbed items, and the
            // Ability tab's absorbed-items list is the reverse.
            queryClientRef.current.setQueryData<any[]>(['items', data.characterId], (existing) => {
              if (!existing) return existing;
              if (data.item.isAbsorbed) return existing.filter((it) => it.id !== data.item.id);
              let found = false;
              const next = existing.map((it) => {
                if (it.id === data.item.id) { found = true; return { ...it, ...data.item }; }
                return it;
              });
              return found ? next : [...existing, data.item];
            });
            queryClientRef.current.setQueryData<any[]>(['absorbed-items', data.characterId], (existing) => {
              if (!existing) return existing;
              if (!data.item.isAbsorbed) return existing.filter((it) => it.id !== data.item.id);
              let found = false;
              const next = existing.map((it) => {
                if (it.id === data.item.id) { found = true; return { ...it, ...data.item }; }
                return it;
              });
              return found ? next : [...existing, data.item];
            });
          } else if (data.characterId) {
            queryClientRef.current.invalidateQueries({ queryKey: ['items', data.characterId] });
          }
          if (data.type === 'item_updated' && data.item?.id) {
            // Item image is cached separately (lazy-loaded thumbnail), so a
            // library-driven propagation to this copy needs its own bust too.
            queryClientRef.current.invalidateQueries({ queryKey: ['item-image', data.item.id] });
          }
          if (data.characterId) {
            queryClientRef.current.invalidateQueries({ queryKey: ['hotbars', data.characterId] });
            // No-op unless someone actually has that character's Token Shop
            // panel open (the query only exists then), but any item change
            // on a shop character can change its listing or its budget.
            queryClientRef.current.invalidateQueries({ queryKey: ['shop-listing', data.characterId] });
          }
          if (data.type === 'item_deleted') {
            // A deleted item must vanish from V3 free-hotbar slots immediately.
            queryClientRef.current.refetchQueries({ queryKey: ['free-hotbar', effectiveCampaignIdRef.current] });
          }
        }
        if ((data.type === 'trade_created' || data.type === 'trade_updated') && data.trade) {
          queryClientRef.current.setQueryData(['trade', data.trade.id], data.trade);
          const myOwnCharIds = new Set(
            (charactersRef.current || []).filter((c: any) => c.userId === userIdRef.current).map((c: any) => c.id)
          );
          if (myOwnCharIds.has(data.trade.characterAId) || myOwnCharIds.has(data.trade.characterBId)) {
            setOpenTradeIds(prev => prev.includes(data.trade.id) ? prev : [...prev, data.trade.id]);
          }
        }
        if (data.type === 'spell_created' || data.type === 'spell_updated' || data.type === 'spell_deleted') {
          if (data.characterId) {
            queryClientRef.current.invalidateQueries({ queryKey: ['spells', data.characterId] });
            queryClientRef.current.invalidateQueries({ queryKey: ['hotbars', data.characterId] });
          }
        }
        if (data.type === 'hotbar_updated') {
          if (data.characterId) {
            queryClientRef.current.invalidateQueries({ queryKey: ['hotbars', data.characterId] });
          }
        }
        if (data.type === 'feat_unlocked' || data.type === 'feat_removed') {
          if (data.characterId) {
            queryClientRef.current.invalidateQueries({ queryKey: ['character-feats', data.characterId] });
            queryClientRef.current.invalidateQueries({ queryKey: [`/api/characters/${data.characterId}`] });
            queryClientRef.current.invalidateQueries({ queryKey: ['character', data.characterId] });
            queryClientRef.current.invalidateQueries({ queryKey: ['spells', data.characterId] });
            queryClientRef.current.invalidateQueries({ queryKey: ['character-traits', data.characterId] });
            queryClientRef.current.invalidateQueries({ queryKey: ['character-custom-skills', data.characterId] });
          }
        }
        if (data.type === 'custom_skill_added' || data.type === 'custom_skill_updated' || data.type === 'custom_skill_removed') {
          if (data.characterId) {
            queryClientRef.current.invalidateQueries({ queryKey: ['character-custom-skills', data.characterId] });
          }
        }
        if (data.type === 'trait_added' || data.type === 'trait_updated' || data.type === 'trait_removed' || data.type === 'trait_used' || data.type === 'traits_reset') {
          if (data.characterId) {
            queryClientRef.current.invalidateQueries({ queryKey: ['character-traits', data.characterId] });
          }
        }

        // Handle scene updates - real-time scene changes
        if (data.type === 'scene_updated' && data.scene) {
          // Immediately update the scene cache
          queryClientRef.current.setQueryData(
            [`/api/scenes/${data.scene.id}`],
            data.scene
          );
          queryClientRef.current.setQueryData(
            [`/api/campaigns/${effectiveCampaignIdRef.current}/scenes`],
            (oldData: any[] | undefined) => {
              if (!oldData) return oldData;
              return oldData.map((s: any) => s.id === data.scene.id ? data.scene : s);
            }
          );
        }
        if (data.type === 'wall_created' || data.type === 'walls_batch_created' || data.type === 'walls_cleared') {
          queryClientRef.current.invalidateQueries({ queryKey: ['scene-walls'] });
        }
        if (data.type === 'door_created' || data.type === 'door_toggled') {
          queryClientRef.current.invalidateQueries({ queryKey: ['scene-doors'] });
        }
        if (data.type === 'window_created') {
          queryClientRef.current.invalidateQueries({ queryKey: ['scene-windows'] });
        }
        if (data.type === 'light_created') {
          queryClientRef.current.invalidateQueries({ queryKey: ['scene-lights'] });
        }
        if (data.type === 'fog_state_updated' && data.sceneId) {
          queryClientRef.current.invalidateQueries({ queryKey: [`/api/scenes/${data.sceneId}`] });
        }
        if (data.type === 'scene_deleted' && data.sceneId) {
          queryClientRef.current.setQueryData(
            [`/api/campaigns/${effectiveCampaignIdRef.current}/scenes`],
            (oldData: any[] | undefined) => {
              if (!oldData) return oldData;
              return oldData.filter((s: any) => s.id !== data.sceneId);
            }
          );
        }
        if (data.type === 'active_scene_changed') {
          // Immediately update campaign cache with new active scene ID
          // Must match the exact query key used by useQuery, which includes the incognito flag
          queryClientRef.current.setQueryData(
            [`/api/campaigns/${effectiveCampaignIdRef.current}`, incognitoFlagRef.current, spectatorModeRef.current],
            (oldData: any) => {
              if (!oldData) return oldData;
              return { ...oldData, activeSceneId: data.sceneId };
            }
          );
          
          // Update scene data if included
          if (data.scene) {
            queryClientRef.current.setQueryData(
              [`/api/scenes/${data.sceneId}`],
              data.scene
            );
          }
          
          // Refetch tokens for the new active scene
          if (data.sceneId) {
            queryClientRef.current.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignIdRef.current}/tokens`] });
            queryClientRef.current.refetchQueries({ queryKey: [`/api/scenes/${data.sceneId}`] });
          }
          
          // Refetch scenes list to update UI
          queryClientRef.current.refetchQueries({ queryKey: [`/api/campaigns/${effectiveCampaignIdRef.current}/scenes`] });
          
          // Clear player scene override when active scene changes
          setPlayerViewingSceneId(null);
        }
        
        // Handle chat messages - real-time chat
        if (data.type === 'chat_message' && data.message) {
          // Said out loud: it shows over the speaker's token for a moment too, // or across the top of the table, when the GM is the one talking.
          if (isSpeech(data.message)) {
            const who = (membersRef.current as any[] | undefined)?.find((m: any) => m.userId === data.message.userId);
            const fromGM = data.message.userId === gmUserIdRef.current || who?.role === 'gm';
            said(data.message.userId, data.message.text, data.message.sender, { gm: fromGM });
          }
          // Immediately add the new message to the cache
          queryClientRef.current.setQueryData(
            [`/api/campaigns/${effectiveCampaignIdRef.current}/messages`],
            (oldData: any[] | undefined) => {
              if (!oldData) return [data.message];
              // Avoid duplicates
              if (oldData.some((m: any) => m.id === data.message.id)) return oldData;
              return [...oldData, data.message];
            }
          );
        }
        
        // Handle other players' AoE targeting updates
        if (data.type === 'aoe_targeting') {
          const { userId, username, active, spellName, spellAoe, casterTokenId, casterName, center, locked } = data;
          
          console.log('[AoE] Received aoe_targeting:', { userId, username, active, spellName, spellAoe, center, locked });
          
          // Skip our own broadcasts - we already display our AoE via aoeTargetState
          if (userId === user?.id) {
            console.log('[AoE] Skipping our own broadcast');
            return;
          }
          
          console.log('[AoE] Updating otherPlayersAoe state');
          setOtherPlayersAoe(prev => {
            const updated = new Map(prev);
            if (active) {
              updated.set(userId, {
                userId,
                username,
                active,
                spellName,
                spellAoe,
                casterTokenId,
                casterName,
                center,
                locked,
              });
            } else {
              // Player exited AoE mode
              updated.delete(userId);
            }
            return updated;
          });
        }
        
        // Handle other players' ruler / AOE measurement markers
        if (data.type === 'ruler') {
          const { userId, action, marker } = data;
          if (action === 'clearAll') {
            setOtherRulerMarkers(new Map());
            setMyRulerMarkers([]);
            setRulerPreview(null);
            return;
          }
          // Skip our own broadcasts - we already track our markers locally
          if (userId === user?.id) return;
          if (action === 'place' && marker) {
            setOtherRulerMarkers(prev => {
              const updated = new Map(prev);
              updated.set(userId, [marker]);
              return updated;
            });
          } else if (action === 'clear') {
            setOtherRulerMarkers(prev => {
              const updated = new Map(prev);
              updated.delete(userId);
              return updated;
            });
          }
          return;
        }

        // Handle other players' token targeting updates (for GM visibility)
        if (data.type === 'token_targeting') {
          const { userId, username, targetTokenId, characterId, characterName } = data;
          
          // Skip our own broadcasts
          if (userId === user?.id) return;
          
          setOtherPlayersTargeting(prev => {
            const updated = new Map(prev);
            if (targetTokenId) {
              updated.set(userId, {
                userId,
                username,
                targetTokenId,
                characterId,
                characterName,
              });
            } else {
              // Player stopped targeting
              updated.delete(userId);
            }
            return updated;
          });
        }
        
        // Handle other players' viewport updates (for GM visibility)
        if (data.type === 'viewport_update') {
          const { userId, username, viewportX, viewportY, viewportWidth, viewportHeight, zoom } = data;
          
          // Skip our own broadcasts
          if (userId === user?.id) return;

          // Track when we last received a broadcast from this user (used for fallback)
          lastViewportAtRef.current.set(userId, Date.now());
          
          setOtherPlayersViewports(prev => {
            const updated = new Map(prev);
            const memberList = (membersRef.current as any[] | undefined) || [];
            const beaconColor = memberList.find((m: any) => m.userId === userId)?.beaconColor;
            updated.set(userId, {
              userId,
              username,
              viewportX,
              viewportY,
              viewportWidth,
              viewportHeight,
              zoom,
              beaconColor,
              // A fresh broadcast means they're actively viewing - clears any
              // earlier tabbed-away-for-5-minutes hidden state.
              hidden: false,
            });
            return updated;
          });

          // Spectator follow: when spectating with follow enabled, mirror the
          // chosen member's viewport so the cast/stream view matches their view.
          // Resolves the chosen target with graceful fallback to the host (GM)
          // when the chosen user is the host, has been kicked/left the campaign,
          // or has not broadcast a viewport in the last 10 seconds.
          if (spectatorModeRef.current && spectatorFollowRef.current) {
            const chosen = spectatorFollowUserIdRef.current;
            const gmUserId = gmUserIdRef.current;
            const memberList = (membersRef.current as any[] | undefined) || [];
            const chosenStillInCampaign = chosen === 'host' || memberList.some((m: any) => m.userId === chosen);
            const lastSeen = chosen !== 'host' ? (lastViewportAtRef.current.get(chosen) || 0) : 0;
            const chosenStale = chosen !== 'host' && Date.now() - lastSeen > 10000;
            const effective = chosen === 'host' || !chosenStillInCampaign || chosenStale
              ? gmUserId
              : chosen;
            if (userId === effective) {
              setCameraTarget({ x: viewportX, y: viewportY, zoom });
            }
          }
        }

        // A player's tab has been hidden/tabbed-away for 5+ minutes (or has
        // come back) - toggle whether their entry shows on the "Show player
        // screens" overlay without touching their last-known position.
        if (data.type === 'viewport_visibility') {
          const { userId, visible } = data;
          if (userId === user?.id) return;
          setOtherPlayersViewports(prev => {
            if (!prev.has(userId)) return prev;
            const updated = new Map(prev);
            const entry = updated.get(userId)!;
            updated.set(userId, { ...entry, hidden: !visible });
            return updated;
          });
        }

        // Server is asking us (the GM) to rebroadcast our current viewport so a
        // freshly-connected spectator can sync immediately instead of waiting
        // for the next debounced viewport_update.
        if (data.type === 'request_viewport') {
          const view = currentViewRef.current;
          const container = battlemapContainerRef.current;
          const width = container?.clientWidth ?? viewportSizeRef.current.width;
          const height = container?.clientHeight ?? viewportSizeRef.current.height;
          if (view.zoom > 0 && width > 0 && height > 0) {
            // Reset the debounce gate so this immediate broadcast is not
            // dropped, and so the next user-driven pan still goes through.
            lastViewportBroadcastRef.current = 0;
            gameWs.sendViewport({
              viewportX: view.x,
              viewportY: view.y,
              viewportWidth: width / view.zoom,
              viewportHeight: height / view.zoom,
              zoom: view.zoom,
            });
          }
        }
        
        // Handle member list updates (join/leave/kick/role changes)
        if (data.type === 'members_updated' && data.members) {
          // Update the members cache with the new list
          queryClientRef.current.setQueryData(
            [`/api/campaigns/${effectiveCampaignIdRef.current}/members`],
            data.members
          );

          // The members list alone doesn't tell an affected player their own
          // effective role changed (player <-> assistant GM), that lives on
          // the campaign query's userRole field, computed server-side. A
          // targeted refetch (not setQueryData) keeps it correct without
          // requiring a manual page reload, since `role` throughout this
          // component is derived fresh from that query on every render.
          queryClientRef.current.invalidateQueries({
            queryKey: [`/api/campaigns/${effectiveCampaignIdRef.current}`],
          });
        }
        
        // Notes created, deleted or moved anywhere in this campaign, by
        // anyone. The notes panel subscribes to these too, but only while it
        // is mounted and only in the instance that is - and there are three
        // of them (the sidebar, a docked pane, a floating note). Handling it
        // once at the page means the lists are current whichever is open,
        // and current the moment one is opened.
        if (
          data.type === 'note_created' ||
          data.type === 'note_deleted' ||
          data.type === 'note_changed' ||
          data.type === 'notes_changed' ||
          data.type === 'note_folder_changed'
        ) {
          if (!data.campaignId || data.campaignId === effectiveCampaignIdRef.current) {
            invalidateNoteQueriesRef.current();
          }
        }

        // Rolls changed on an item, a spell, a trait or a character's Ability.
        // Every open sheet in the campaign re-reads them, so a GM building a
        // roll builds it in front of the player holding that sheet open.
        // Invalidating the whole "rollEntries" prefix also covers the copies
        // a live Roll Template fans out to.
        if (data.type === 'roll_entries_changed') {
          if (!data.campaignId || data.campaignId === effectiveCampaignId) {
            queryClientRef.current.invalidateQueries({ queryKey: ['rollEntries'] });
            // A hotbar slot holding an ability roll carries a copy of that
            // roll, so a rename or a delete has to reach the bar too.
            queryClientRef.current.invalidateQueries({ queryKey: ['free-hotbar', effectiveCampaignIdRef.current] });
          }
        }

        // Handle beacon messages from all players (including self for consistency)
        if (data.type === 'beacon') {
          const { id, gridX, gridY, username, beaconColor, beaconColor2, beaconAngle, beaconShape } = data;
          
          // Add the new beacon with its color
          setActiveBeacons(prev => [...prev, { id, gridX, gridY, username, beaconColor, beaconColor2, beaconAngle, beaconShape }]);
          
          // Remove beacon after animation completes (~1.5 seconds)
          setTimeout(() => {
            setActiveBeacons(prev => prev.filter(b => b.id !== id));
          }, 1500);
        }
        
        // Handle thrown item created - refetch thrown items for the active scene
        if (data.type === 'thrown_item_created' || data.type === 'thrown_item_placed') {
          const currentSceneId = sceneIdForTokensRef.current;
          if (data.sceneId === currentSceneId) {
            queryClientRef.current.invalidateQueries({ queryKey: ['thrown-items', currentSceneId] });
          }
        }
        
        // Handle thrown items detonated - refetch thrown items and invalidate affected characters
        if (data.type === 'thrown_items_detonated') {
          const currentSceneId = sceneIdForTokensRef.current;
          if (data.sceneId === currentSceneId) {
            queryClientRef.current.invalidateQueries({ queryKey: ['thrown-items', currentSceneId] });
          }
          // Also refresh characters since they may have taken damage
          if (data.affectedTokenIds && data.affectedTokenIds.length > 0) {
            queryClientRef.current.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignIdRef.current}/characters`] });
          }
        }
        
        // Handle thrown items cleared by GM - refetch thrown items for all players
        if (data.type === 'thrown_items_cleared') {
          const currentSceneId = sceneIdForTokensRef.current;
          if (data.sceneId === currentSceneId) {
            queryClientRef.current.invalidateQueries({ queryKey: ['thrown-items', currentSceneId] });
          }
        }
        
        // GM-only: presence list of token-based public spectators connected
        // to this campaign (camera follow / fog reveal can be controlled per
        // spectator from the GM Spectators panel).
        if (data.type === 'spectators_update' && Array.isArray(data.spectators)) {
          setConnectedSpectators(data.spectators as ConnectedSpectator[]);
        }

        // Handle campaign map pin updates
        if (data.type === 'campaign_map_pin_created' || data.type === 'campaign_map_pin_updated' || data.type === 'campaign_map_pin_deleted') {
          const currentSceneId = sceneIdForTokensRef.current;
          queryClientRef.current.invalidateQueries({ queryKey: ['campaign-map-pins', currentSceneId] });
        }

        if (data.type === 'shop_haggle_roll_updated' || data.type === 'shop_haggle_roll_reset') {
          queryClientRef.current.invalidateQueries({ queryKey: ['haggle-rolls', data.pinId] });
          if (data.type === 'shop_haggle_roll_reset' && data.characterId) {
            queryClientRef.current.invalidateQueries({ queryKey: ['haggle-roll'] });
          }
          if (data.type === 'shop_haggle_roll_updated') {
            queryClientRef.current.invalidateQueries({ queryKey: ['haggle-roll'] });
          }
        }
        
        // Handle admin notification - show toast to all users
        if (data.type === 'admin_notification') {
          const description = data.patchNotes 
            ? `${data.message}\n\nPatch Notes:\n${data.patchNotes}`
            : data.message;
          toastRef.current({
            title: data.title || 'Site Announcement',
            description,
            duration: 10000,
          });
        }
      });

      return () => {
        unsubscribe();
        gameWs.disconnect();
        wsConnectedRef.current = false;
      };
    }
  }, [effectiveCampaignId]);

  const handleCharacterCreated = (char: any) => {
    createCharacterMutation.mutate(char);
  };

  const handleAddCharacter = (characterData: any) => {
    createCharacterMutation.mutate(characterData);
  };

  const handleAssignCharacter = (char: any) => {
    setCharacter(char);
    // For GMs, also update the inspected character so the UI shows the right character
    if (role === 'gm') {
      setInspectedChar(char);
    }
    // Persist the assignment to the backend so it survives page reload
    if (effectiveCampaignId) {
      api.setAssignedCharacter(effectiveCampaignId, char.id).catch(() => {
        // Silently fail - assignment will still work for this session
      });
    }
    toast({ title: "Character Assigned", description: `${char.name} is now your active character` });
  };

  const handleMoveToken = useCallback((id: string, x: number, y: number, force = false, path?: { x: number; y: number }[]) => {
    localTokenMoveTimesRef.current.set(id, Date.now());
    if (path && path.length > 1) tokenMovePathsRef.current.set(id, path);
    setTokens(prev => prev.map(t => t.id === id ? { ...t, x, y } : t));
    gameWs.sendTokenMove(id, x, y, force, path);
  }, []);

  const handleApplyEffect = (tokenId: string, effectId: string) => {
    applyEffectMutation.mutate({ tokenId, effectId });
  };

  const handleRemoveEffect = (activeEffectId: string) => {
    removeEffectMutation.mutate(activeEffectId);
  };

  const handleToggleInvisibility = (tokenId: string, isInvisible: boolean) => {
    toggleInvisibilityMutation.mutate({ tokenId, isInvisible });
  };

  // Battlemap levels: a token's elevation (instant locally, then saved + broadcast).
  /**
   * A token's height, changed as fast as somebody can press the button.
   *
   * The map updates at once and the server hears once, a moment later. Five
   * quick presses used to be five requests whose answers raced each other
   * home, and whichever landed last won, so the token would settle on a
   * height from the middle of the run.
   */
  const elevationWrites = useRef<Map<string, ReturnType<typeof setTimeout>>>(new Map());
  const handleSetTokenElevation = useCallback((tokenId: string, elevation: number) => {
    setTokens(prev => prev.map(t => t.id === tokenId ? { ...t, elevation } as any : t));
    const pending = elevationWrites.current.get(tokenId);
    if (pending) clearTimeout(pending);
    elevationWrites.current.set(tokenId, setTimeout(() => {
      elevationWrites.current.delete(tokenId);
      api.updateToken(tokenId, { elevation } as any).catch(() => {
        toast({ title: 'Could not change elevation', variant: 'destructive' });
      });
    }, 180));
  }, []);
  const handleUpdateSceneLevels = useCallback((levels: any[]) => {
    const sceneId = activeSceneIdRef.current || activeScene?.id;
    if (!sceneId) return;
    queryClient.setQueryData([`/api/scenes/${sceneId}`], (old: any) => old ? { ...old, levels } : old);
    updateSceneMutation.mutate({ levels, _sceneId: sceneId } as any);
  }, [activeScene?.id]);
  // Keybind hooks into the battlemap (levels panel, elevation up/down).
  const levelsPanelToggleRef = useRef<(() => void) | null>(null);
  const elevationStepRef = useRef<((dir: 1 | -1) => void) | null>(null);

  const handleTokenClick = useCallback((token: any) => {
    console.log('[TokenClick] Mode:', selectionMode, 'Token:', token.id, token.characterId);
    // Handle based on current selection mode
    switch (selectionMode) {
      case 'select':
        // Select mode: mark the token as selected with white border only
        // Do NOT change inspectedChar - the hotbar should stay on the user's assigned character
        console.log('[TokenClick] Select mode - only selecting token, NOT changing hotbar');
        setSelectedTokenId(token.id);
        break;
        
      case 'target':
        // Target mode: add red outline to selected token (only one at a time)
        // Clear grid target when clicking a token (mutually exclusive)
        setDetonatableGridTarget(null);
        setTargetedTokenId(token.id);
        setSelectedTokenId(token.id);
        // Broadcast targeting to other players so GM can see who is targeting what
        if (effectiveCampaignId) {
          const myCharacter = character;
          gameWs.sendTokenTargeting({
            targetTokenId: token.id,
            characterId: myCharacter?.id,
            characterName: myCharacter?.name || user?.username || 'Unknown'
          });
        }
        break;
    }
  }, [selectionMode, effectiveCampaignId, character, user]);
  // Handler for double-clicking a token - triggers character assignment in select mode
  const handleTokenDoubleClick = useCallback((token: any) => {
    // Only assign in select mode - double-click assigns the character
    if (selectionMode !== 'select') return;
    // Agnostic systems: a token stands for a sheet, double-click opens it.
    if (isAgnostic && token?.agnosticNoteId) { openAgNoteWindow(token.agnosticNoteId); return; }
    
    console.log('[TokenDoubleClick] Assigning character from token:', token.id, token.characterId);
    if (token.type === 'player' && characters && Array.isArray(characters)) {
      const charData = characters.find((c: any) => c.id === token.characterId);
      if (charData) {
        if (role === 'gm') {
          // GMs can assign any character
          console.log('[TokenDoubleClick] ASSIGNING character (persisting):', charData.name);
          setCharacter(charData);
          setInspectedChar(charData);
          // Persist the assignment so it survives page reload
          if (effectiveCampaignId) {
            api.setAssignedCharacter(effectiveCampaignId, charData.id).catch(() => {
              // Silently fail - assignment will still work for this session
            });
          }
          toast({ title: "Character Assigned", description: `${charData.name} is now your active character` });
        } else if (role === 'player') {
          // Players can only assign characters they have edit access to
          const permission = myPermissions?.permissions?.[charData.id];
          if (permission === 'owner' || permission === 'edit') {
            setCharacter(charData);
            // Persist the assignment
            if (effectiveCampaignId) {
              api.setAssignedCharacter(effectiveCampaignId, charData.id).catch(() => {
                // Silently fail - assignment will still work for this session
              });
            }
            toast({ title: "Character Assigned", description: `${charData.name} is now your active character` });
          } else {
            toast({ title: "No Access", description: "You don't have edit access to this character", variant: "destructive" });
          }
        }
      }
    }
    setSelectedTokenId(token.id);
  }, [selectionMode, characters, role, myPermissions, user, effectiveCampaignId, toast, isAgnostic]);

  // Handler for triple-clicking a token - opens character sheet WITHOUT assigning
  const handleTokenTripleClick = useCallback((token: any) => {
    if (selectionMode !== 'select') return;
    
    console.log('[TokenTripleClick] Opening character sheet without assigning:', token.id, token.characterId);
    if (token.characterId && characters && Array.isArray(characters)) {
      const charData = characters.find((c: any) => c.id === token.characterId);
      if (charData) {
        // Check permissions
        if (role === 'gm') {
          // GMs can view any character
          setCharacterSheetDefaultTab("overview");
          openCharacterSheet(charData);
        } else if (role === 'player') {
          // Players need edit access to open character sheet
          const permission = myPermissions?.permissions?.[charData.id];
          const isOwner = charData.userId === user?.id;
          if (isOwner || permission === 'owner' || permission === 'edit') {
            setCharacterSheetDefaultTab("overview");
            openCharacterSheet(charData);
          } else {
            toast({ title: "No Access", description: "You don't have edit access to this character", variant: "destructive" });
          }
        }
      }
    }
  }, [selectionMode, characters, role, myPermissions, user]);

  const handleModeChange = useCallback((mode: SelectionMode) => {
    const prevMode = selectionModeRef.current;
    selectionModeRef.current = mode;
    setSelectionMode(mode);
    setTargetedTokenId(null);
    setDetonatableGridTarget(null);
    setSelectedTokenId(null);
    // Leaving ruler mode removes this user's measurement markers everywhere.
    if (prevMode === 'ruler' && mode !== 'ruler') {
      setMyRulerMarkers([]);
      setRulerPreview(null);
      gameWs.sendRuler({ action: 'clear' });
    }
    if (effectiveCampaignIdRef.current) {
      gameWs.clearTokenTargeting();
    }
  }, []);

  // ---- Keyboard shortcuts (client/src/lib/keybinds.ts) ----
  // Every main panel can be opened from a key the user picks in
  // Settings > Keyboard shortcuts; the choices follow them to every campaign.
  const [keybindsOpen, setKeybindsOpen] = useState(false);

  const toggleSidePanel = useCallback((panel: SidePanelTab) => {
    if (panel === 'notes' && isMobile) { setMobileNotesNav(prev => prev ? null : { noteId: null }); return; }
    if (activeSidePanel === panel && !sidePanelMinimized) setSidePanelMinimized(true);
    else { setActiveSidePanel(panel); setSidePanelMinimized(false); }
  }, [activeSidePanel, sidePanelMinimized, isMobile]);
  useKeybind('panel.chat', () => toggleSidePanel('chat' as SidePanelTab), !spectatorMode);
  useKeybind('panel.characters', () => toggleSidePanel('characters' as SidePanelTab), !spectatorMode);
  useKeybind('panel.initiative', () => toggleSidePanel('initiative' as SidePanelTab));
  useKeybind('panel.notes', () => toggleSidePanel('notes' as SidePanelTab));
  useKeybind('panel.scene', () => toggleSidePanel('scene' as SidePanelTab), role === 'gm' && !spectatorMode);
  useKeybind('panel.settings', () => toggleSidePanel('settings' as SidePanelTab), !spectatorMode);
  useKeybind('panel.ledger', () => toggleSidePanel('ledger' as SidePanelTab), isSwampy);
  useKeybind('panel.deck', () => toggleSidePanel('deck' as SidePanelTab), isSwampy);
  useKeybind('panel.fogTools', () => setFogToolActive(v => !v), role === 'gm' && !spectatorMode);
  useKeybind('panel.levels', () => levelsPanelToggleRef.current?.(), role === 'gm' && !spectatorMode);
  useKeybind('panel.keybinds', () => setKeybindsOpen(o => !o), !spectatorMode);
  useKeybind('map.toolSelect', () => handleModeChange('select' as SelectionMode), !spectatorMode);
  useKeybind('map.toolTarget', () => handleModeChange('target' as SelectionMode), !spectatorMode);
  useKeybind('map.toolRuler', () => handleModeChange('ruler' as SelectionMode), !spectatorMode);
  useKeybind('map.elevationUp', () => elevationStepRef.current?.(1), !spectatorMode);
  useKeybind('map.elevationDown', () => elevationStepRef.current?.(-1), !spectatorMode);
  const keybindsShortcut = useBindingLabel('panel.keybinds');
  
  const handleGridTargetClick = useCallback((gridX: number, gridY: number) => {
    setTargetedTokenId(null);
    setDetonatableGridTarget({ x: gridX, y: gridY });
    if (effectiveCampaignIdRef.current) {
      gameWs.clearTokenTargeting();
    }
  }, []);
  
  // Throttle beacon sending to prevent spam
  const lastBeaconRef = useRef<number>(0);
  
  // Handler for creating a beacon at a grid cell
  const handleBeacon = useCallback((cellKey: string) => {
    const now = Date.now();
    if (now - lastBeaconRef.current < 300) return;
    lastBeaconRef.current = now;
    
    const [gridX, gridY] = cellKey.split(',').map(Number);
    gameWs.sendBeacon({ gridX, gridY });
  }, []);

  // GM Actions
  const handleAddCharacterToken = (character: any) => {
    // Determine the token image:
    // 1. Use character's portrait if available
    // 2. Fall back to species default image if available
    // 3. Fall back to goblinToken as the last resort
    let tokenImage = character.portrait;
    if (!tokenImage && character.race && systemSpecies) {
      const species = (systemSpecies as any[]).find((s: any) => s.name === character.race);
      if (species?.defaultImage) {
        tokenImage = species.defaultImage;
      }
    }
    if (!tokenImage) {
      tokenImage = goblinToken;
    }
    
    const newToken = {
      type: 'player',
      characterId: character.id,
      x: 200 + Math.floor(Math.random() * 200),
      y: 200 + Math.floor(Math.random() * 200),
      image: tokenImage,
    };
    createTokenMutation.mutate(newToken);
  };

  // Nothing anyone said follows you out of the campaign.
  useEffect(() => forgetSpeech, [effectiveCampaignId]);

  // The chat log is fetched as soon as the table opens, not when the panel
  // does, so pressing Chat shows the conversation rather than an empty box.
  useEffect(() => { ensureChatLoaded(effectiveCampaignId); }, [effectiveCampaignId]);

  const handleDropCharacterOnMap = useCallback((characterId: string, gridX: number, gridY: number) => {
    // Agnostic: any note can be a token ("ag:<noteId>").
    if (characterId.startsWith('ag:')) {
      const noteId = characterId.slice(3);
      const scope = agClient.getScope(`campaign:${effectiveCampaignId}`);
      const note = scope?.notes.get(noteId);
      const place = (id: string, portrait?: string | null) =>
        createTokenMutation.mutate({ type: note?.type === 'character' ? 'player' : 'enemy', agnosticNoteId: id, x: gridX, y: gridY, image: portrait || note?.portrait || goblinToken });
      // A beast is a kind of creature, not one creature: each one put on the
      // table gets a copy of the sheet, so they can be wounded one at a time.
      if (note?.type === 'beast') {
        void agClient.request({ kind: 'campaign', id: effectiveCampaignId! }, { op: 'note.spawn', id: noteId })
          .then((r: any) => place(r?.noteId ?? noteId, note.portrait))
          .catch(() => place(noteId));
        return;
      }
      place(noteId);
      return;
    }
    const character = characters?.find((c: any) => c.id.toString() === characterId);
    if (!character) return;
    
    let tokenImage = character.portrait;
    if (!tokenImage && character.race && systemSpecies) {
      const species = (systemSpecies as any[]).find((s: any) => s.name === character.race);
      if (species?.defaultImage) {
        tokenImage = species.defaultImage;
      }
    }
    if (!tokenImage) {
      tokenImage = goblinToken;
    }
    
    const newToken = {
      type: 'player',
      characterId: character.id,
      x: gridX,
      y: gridY,
      image: tokenImage,
    };
    createTokenMutation.mutate(newToken);
  }, [characters, systemSpecies, createTokenMutation, effectiveCampaignId]);

  const handleMapClickToPlace = useCallback((gridX: number, gridY: number) => {
    if (!placingCharacterId) return;
    handleDropCharacterOnMap(placingCharacterId, gridX, gridY);
    setPlacingCharacterId(null);
  }, [placingCharacterId, handleDropCharacterOnMap]);

  const handleChangeMap = () => {
    const newMap = currentMap === battleMapImage1 ? battleMapImage2 : battleMapImage1;
    setCurrentMap(newMap);
    updateCampaignMutation.mutate({ currentMap: newMap });
  };

  const handleUpdateScene = async (settings: Partial<Scene>) => {
    const sceneId = activeScene?.id || activeSceneIdRef.current;
    if (sceneId) {
      if (settings.gridSize && activeScene && settings.gridSize !== activeScene.gridSize) {
        const newGridSize = settings.gridSize;
        for (const token of tokens) {
          const snappedX = Math.round(token.x / newGridSize) * newGridSize;
          const snappedY = Math.round(token.y / newGridSize) * newGridSize;
          if (snappedX !== token.x || snappedY !== token.y) {
            updateTokenMutation.mutate({ id: token.id, x: snappedX, y: snappedY });
          }
        }
      }
      updateSceneMutation.mutate({ ...settings, _sceneId: sceneId } as any);
    }
  };

  const handleLevelUpAll = async (mode: 'set' | 'add', targetLevel?: number) => {
    if (!effectiveCampaignId) {
      toast({ title: "Error", description: "No campaign ID", variant: "destructive" });
      return;
    }

    try {
      const response = await fetch(`/api/campaigns/${effectiveCampaignId}/level-up-all`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        credentials: 'include',
        body: JSON.stringify({ mode, targetLevel })
      });

      if (!response.ok) {
        const error = await response.json();
        throw new Error(error.error || 'Failed to level up characters');
      }

      const result = await response.json();
      queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}/characters`] });
      
      toast({ 
        title: "Success", 
        description: mode === 'set' 
          ? `All characters set to level ${targetLevel}` 
          : `${result.updates?.length || 0} characters leveled up by 1` 
      });
    } catch (error: any) {
      toast({ title: "Error", description: error.message || "Failed to level up characters", variant: "destructive" });
    }
  };

  const handleSetDefaultView = () => {
    if (activeScene) {
      // Save view as world center coordinates (version 1)
      // currentView.x/y are already world coordinates from BattleMap's notifyViewChange
      updateSceneMutation.mutate({
        defaultViewX: Math.round(currentView.x),
        defaultViewY: Math.round(currentView.y),
        defaultViewZoom: currentView.zoom,
        defaultViewVersion: 1, // Version 1 = world center coordinates
      } as any);
      toast({ title: "Success", description: "Default view saved" });
    }
  };

  const handleCreateScene = () => {
    if (newSceneName.trim()) {
      createSceneMutation.mutate(newSceneName.trim());
    }
  };

  const handleDeleteScene = (sceneId: string) => {
    if (allScenes && allScenes.length <= 1) {
      toast({ title: "Error", description: "Cannot delete the last scene", variant: "destructive" });
      return;
    }
    if (window.confirm("Are you sure you want to delete this scene?")) {
      deleteSceneMutation.mutate(sceneId);
    }
  };

  // View scene (GM only - changes what GM is editing, doesn't affect players)
  const handleViewScene = (sceneId: string) => {
    setGmViewingSceneId(sceneId);
    setScenesManagementOpen(false);
  };

  // Activate scene (sets what players see)
  const handleActivateScene = (sceneId: string) => {
    setActiveSceneMutation.mutate(sceneId);
  };

  // Legacy switch function (for backward compat) - activates and views
  const handleSwitchScene = (sceneId: string) => {
    setActiveSceneMutation.mutate(sceneId);
    setGmViewingSceneId(sceneId);
    setScenesManagementOpen(false);
  };

  const handleUpdateCharacterById = (charId: string, updates: any) => {
    updateCharacterMutation.mutate({ id: charId, data: updates });
    // Optimistically update the local state in openCharacterSheets
    setOpenCharacterSheets(prev => prev.map(sheet => 
      sheet.id === charId ? { ...sheet, ...updates } : sheet
    ));
  };

  const handleViewCharacter = (char: any) => {
    setCharacterSheetDefaultTab("overview");
    openCharacterSheet(char);
  };

  // Open character sheet to a specific tab
  const openCharacterSheetToTab = (tab: string) => {
    // For players: use ONLY their assigned character (not changed by token clicks)
    // For GMs: use inspectedChar (clicked token)
    const charToView = role === 'player' ? character : inspectedChar;
    if (charToView) {
      setCharacterSheetDefaultTab(tab);
      openCharacterSheet(charToView, tab);
    }
  };

  // Show loading state
  if (campaignLoading || tokensLoading || charactersLoading || membersLoading || sceneLoading || createCampaignMutation.isPending) {
    return (
      <div className="relative h-dvh w-screen overflow-hidden bg-black text-white flex items-center justify-center">
        <div className="flex flex-col items-center gap-4 shimmer p-8 rounded-lg">
          <LoadingLogo className="h-12 w-12 sm:h-8 sm:w-8 text-amber-500 glow-amber" aria-label="Loading" />
          <p className="text-stone-400 text-responsive-lg">Loading campaign...</p>
        </div>
      </div>
    );
  }

  // Show campaign creation dialog
  if (showCampaignDialog) {
    return (
      <div className="relative h-dvh w-screen overflow-hidden bg-black text-white flex items-center justify-center">
        <Dialog open={showCampaignDialog} onOpenChange={(open) => !open && setLocation('/')}>
          <DialogContent className="bg-stone-900 border-stone-700 text-stone-200 sm:max-w-md">
            <DialogHeader>
              <DialogTitle className="text-amber-500 font-display text-2xl">Create New Campaign</DialogTitle>
              <DialogDescription className="text-stone-400">
                Set up your new adventure with a name and game system.
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-6 pt-4">
              <div className="space-y-2">
                <Label htmlFor="campaign-name" className="text-stone-300">Campaign Name</Label>
                <Input
                  id="campaign-name"
                  value={newCampaignName}
                  onChange={(e) => setNewCampaignName(e.target.value)}
                  placeholder="Enter campaign name..."
                  className="bg-stone-800 border-stone-700 text-stone-200"
                  data-testid="input-campaign-name"
                  autoFocus
                />
              </div>
              
              <div className="space-y-2">
                <Label htmlFor="campaign-system" className="text-stone-300">Game System</Label>
                <Select value={newCampaignSystem} onValueChange={setNewCampaignSystem}>
                  <SelectTrigger className="bg-stone-800 border-stone-700 text-stone-200" data-testid="select-game-system">
                    <SelectValue placeholder="Select a system" />
                  </SelectTrigger>
                  <SelectContent className="bg-stone-800 border-stone-700">
                    {creatableSystems.map((slug) => {
                      const fullName = SYSTEM_FULL_NAMES[slug];
                      return (
                        <SelectItem key={slug} value={slug} className="text-stone-200" data-testid={`option-system-${slug}`}>
                          {fullName && fullName !== systemLabel(slug) ? (
                            <TooltipProvider>
                              <Tooltip>
                                <TooltipTrigger asChild>
                                  <span>{systemLabel(slug)}</span>
                                </TooltipTrigger>
                                <TooltipContent side="right" className="bg-stone-800 border-stone-700 text-stone-200">
                                  <p>{fullName}</p>
                                </TooltipContent>
                              </Tooltip>
                            </TooltipProvider>
                          ) : (
                            systemLabel(slug)
                          )}
                        </SelectItem>
                      );
                    })}
                  </SelectContent>
                </Select>
              </div>

              <div className="flex gap-3 pt-2">
                <Button
                  variant="outline"
                  onClick={() => setLocation('/')}
                  className="flex-1 border-stone-600 text-stone-300 hover:bg-stone-800"
                  data-testid="button-cancel-campaign"
                >
                  Cancel
                </Button>
                <Button
                  onClick={handleCreateCampaign}
                  className="flex-1 bg-amber-600 hover:bg-amber-700 text-white"
                  disabled={!newCampaignName.trim()}
                  data-testid="button-create-campaign"
                >
                  Create Campaign
                </Button>
              </div>
            </div>
          </DialogContent>
        </Dialog>
      </div>
    );
  }

  return (
    <AgRoot scope={isAgnostic && effectiveCampaignId ? { kind: "campaign", id: effectiveCampaignId } : null} system={(campaign as any)?.system}>
    <div data-section="campaign" className="relative h-dvh w-screen overflow-hidden bg-black text-white select-none flex flex-col">
      
      {/* Roll Notification Container */}
      <RollNotificationContainer pinnedUsernames={pinnedUsernames} pinnedCharacterNames={pinnedCharacterNames} />

      {/* Fallback for pinned-member rolls when the top tracker bar is
          covered by a fullscreened panel (character sheet, item dialog,
          etc.) - RollNotificationContainer above deliberately skips pinned
          members since they normally already show live in the tracker. */}
      <FullscreenRollFallback
        members={(members as any[]) || []}
        characters={(characters as any[]) || []}
        rollFeed={rollFeed}
      />

      {/* AA V3: GM spell authoring pop-up (listens for craft requests) */}
      {campaignSystemSlug === 'aa-v3' && effectiveCampaignId && (
        <V3SpellAuthoringListener campaignId={effectiveCampaignId} isGM={role === 'gm'} onPendingCountChange={setV3PendingCount} />
      )}
      {campaignSystemSlug === 'aa-v3' && effectiveCampaignId && (
        <V3SpellLiveSync campaignId={effectiveCampaignId} />
      )}

      {/* AA V3: GM crafted-spell manager (review + re-edit existing spells) */}
      {campaignSystemSlug === 'aa-v3' && effectiveCampaignId && role === 'gm' && (
        <V3GmSpellManager
          campaignId={effectiveCampaignId}
          isGM={role === 'gm'}
          open={v3SpellManagerOpen}
          onClose={() => setV3SpellManagerOpen(false)}
        />
      )}
      
      {/* Incognito Mode Indicator Badge */}
      {isIncognitoMode && isAdmin && (
        <div 
          className="absolute top-4 left-1/2 transform -translate-x-1/2 z-[60] pointer-events-none"
          data-testid="incognito-badge"
        >
          <div className="bg-amber-900/80 border border-amber-500/50 rounded-full px-3 py-1 flex items-center gap-2 shadow-lg backdrop-blur-sm">
            <Eye className="h-3.5 w-3.5 text-amber-300" />
            <span className="text-xs font-medium text-amber-200">Incognito Mode</span>
          </div>
        </div>
      )}
      
      {/* Spectator Mode floating exit button */}
      {spectatorMode && (
        <button
          onClick={exitSpectatorMode}
          className="fixed top-[calc(0.5rem+var(--sa-t))] right-[calc(0.5rem+var(--sa-r))] z-[12000] w-8 h-8 rounded-full bg-stone-900/60 hover:bg-stone-800/90 border border-stone-700/60 hover:border-amber-500 text-stone-400 hover:text-amber-400 flex items-center justify-center backdrop-blur-sm shadow-lg transition-all opacity-30 hover:opacity-100"
          title="Exit Spectator Mode"
          data-testid="button-exit-spectator"
        >
          <Settings className="h-4 w-4" />
        </button>
      )}

      {/* Spectator Mode badge */}
      {spectatorMode && (() => {
        const memberList = (members as any[] | undefined) || [];
        const gmUserId = (campaign as { gmUserId?: string } | undefined)?.gmUserId;
        const chosenMember = spectatorFollowUserId !== 'host'
          ? memberList.find((m: any) => m.userId === spectatorFollowUserId)
          : null;
        // Mirror the same "stale broadcast" rule used by the viewport handler:
        // a chosen member is considered inactive when we have not received a
        // viewport_update from them in the last 10 seconds. Referencing
        // `spectatorBadgeTick` here forces this IIFE to recompute every few
        // seconds, so the indicator appears/clears promptly even when no new
        // viewport_update events arrive.
        const now = spectatorBadgeTick >= 0 ? Date.now() : Date.now();
        const lastSeen = chosenMember
          ? (lastViewportAtRef.current.get(chosenMember.userId) || 0)
          : 0;
        const isFallbackActive = spectatorFollow
          && spectatorFollowUserId !== 'host'
          && !!chosenMember
          && now - lastSeen > 10000;
        const followLabel = spectatorFollow
          ? (spectatorFollowUserId === 'host' || !chosenMember
              ? 'Following Host'
              : isFallbackActive
                ? `Following Host (${chosenMember.username} not broadcasting)`
                : `Following ${chosenMember.username}`)
          : 'Free Roam';
        return (
          <div
            className="fixed top-[calc(0.5rem+var(--sa-t))] left-1/2 -translate-x-1/2 z-[12000] flex items-center gap-2"
            data-testid="badge-spectator-mode"
          >
            <div className="bg-blue-900/70 border border-blue-500/50 rounded-full px-3 py-1 flex items-center gap-2 shadow-lg backdrop-blur-sm pointer-events-none">
              <Eye className="h-3.5 w-3.5 text-blue-300" />
              <span className="text-xs font-medium text-blue-200">Spectator Mode</span>
            </div>
            <button
              type="button"
              onClick={() => setSpectatorFollow((v) => {
                const next = !v;
                // When (re-)enabling follow, ask the server for the host's
                // current viewport so the camera snaps immediately instead of
                // sitting on the last cached position until the GM next pans.
                if (next && effectiveCampaignId) {
                  gameWs.send({
                    type: 'request_host_viewport',
                    campaignId: effectiveCampaignId,
                  });
                }
                return next;
              })}
              className={`pointer-events-auto rounded-full px-3 py-1 text-xs font-medium border shadow-lg backdrop-blur-sm transition-colors flex items-center gap-1.5 ${
                spectatorFollow
                  ? 'bg-amber-900/70 border-amber-500/60 text-amber-100 hover:bg-amber-800/80'
                  : 'bg-stone-900/70 border-stone-600/60 text-stone-200 hover:bg-stone-800/80'
              }`}
              title={spectatorFollow ? 'Mirroring a member\u2019s camera \u2014 click to free-roam' : 'Free-roam mode \u2014 click to mirror the chosen member'}
              data-testid="button-spectator-follow-toggle"
            >
              {spectatorFollow ? <Lock className="h-3.5 w-3.5" /> : <Unlock className="h-3.5 w-3.5" />}
              <span>{followLabel}</span>
            </button>
            {spectatorFollow && (
              <select
                value={spectatorFollowUserId}
                onChange={(e) => setSpectatorFollowUserId(e.target.value)}
                className="pointer-events-auto rounded-full px-2.5 py-1 text-xs font-medium bg-stone-900/70 border border-stone-600/60 text-stone-200 shadow-lg backdrop-blur-sm hover:bg-stone-800/80 max-w-[180px]"
                title="Choose which member's camera to follow"
                data-testid="select-spectator-follow-target"
              >
                <option value="host">Host (GM)</option>
                {memberList
                  .filter((m: any) => m.userId !== gmUserId)
                  .map((m: any) => (
                    <option key={m.userId} value={m.userId} data-testid={`option-spectator-follow-${m.userId}`}>
                      {m.username}{m.role === 'assistant_gm' ? ' (Asst. GM)' : ''}
                    </option>
                  ))}
              </select>
            )}
          </div>
        );
      })()}

      {/* Top Bar: Nav & Settings - each group is independently positioned
          (not flex siblings) so the tracker always centers on the actual
          screen and the panel-switch buttons always stay pinned top-right,
          regardless of the side panel's width or open state. */}
      {!spectatorMode && (
      <div className={`absolute top-[var(--sa-t)] left-[var(--sa-l)] right-[var(--sa-r)] p-4 pointer-events-none ${sidePanelOpen ? 'z-30' : 'z-50'}`}>
        {/* Left Side - quick search, then Swampy's two campaign panels. The
            dice roller used to sit above this; it now lives in the chat's
            input row, where its result already lands. Search is the top-left
            button in every system. */}
        <div ref={leftColumnRef} className="absolute left-4 top-4 pointer-events-auto flex flex-col gap-2" data-testid="left-top-buttons">
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => setGlobalSearchOpen((v) => !v)}
                  className={`chrome-frame chrome-btn h-10 w-10 rounded-lg bg-stone-900/70 hover:bg-stone-800/90 border backdrop-blur-sm shadow-lg pointer-events-auto ${
                    globalSearchOpen
                      ? 'border-amber-500 text-amber-400'
                      : 'border-stone-600/60 hover:border-amber-500/60 text-white/80 hover:text-white'
                  }`}
                  data-testid="button-global-search"
                >
                  <Search className="h-5 w-5" />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="right" className="bg-stone-800 border-stone-700 text-stone-200">
                <p>Quick Search (Alt+L)</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>

          {/* Working Ledger and Deck of Houses. These are the only way into
              either panel, so they can't live in the top-right row with the
              panels every system has - they'd be the odd pair out there. */}
          {isSwampy && !isSandbox && (
            <>
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        if (activeSidePanel === 'ledger' && !sidePanelMinimized) setSidePanelMinimized(true);
                        else { setActiveSidePanel('ledger'); setSidePanelMinimized(false); }
                      }}
                      className={`chrome-frame chrome-btn h-10 w-10 rounded-lg bg-stone-900/70 hover:bg-stone-800/90 border backdrop-blur-sm shadow-lg pointer-events-auto ${activeSidePanel === 'ledger' && !sidePanelMinimized ? 'border-amber-500 text-amber-400' : 'border-stone-600/60 hover:border-amber-500/60 text-white/80 hover:text-white'}`}
                      data-testid="button-panel-ledger"
                    >
                      <ScrollText className="h-5 w-5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-stone-800 border-stone-700 text-stone-200">
                    <p>Working Ledger</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => {
                        if (activeSidePanel === 'deck' && !sidePanelMinimized) setSidePanelMinimized(true);
                        else { setActiveSidePanel('deck'); setSidePanelMinimized(false); }
                      }}
                      className={`chrome-frame chrome-btn h-10 w-10 rounded-lg bg-stone-900/70 hover:bg-stone-800/90 border backdrop-blur-sm shadow-lg pointer-events-auto ${activeSidePanel === 'deck' && !sidePanelMinimized ? 'border-amber-500 text-amber-400' : 'border-stone-600/60 hover:border-amber-500/60 text-white/80 hover:text-white'}`}
                      data-testid="button-panel-deck"
                    >
                      <Layers className="h-5 w-5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="right" className="bg-stone-800 border-stone-700 text-stone-200">
                    <p>Deck of Houses</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            </>
          )}

          {/* Agnostic: GM view (build the sheets) / Player view (play with them). */}
          {isAgnostic && effectiveCampaignId && (
            <AgViewModeButton scope={{ kind: "campaign", id: effectiveCampaignId }} isGM={role === 'gm'} />
          )}

          {/* C.A. only: the Table, the group's own sheet. */}
          {isCAAgnostic && effectiveCampaignId && <AgTableButton />}
        </div>

        {/* GM-pinned party tracker (portraits, wound/energy bars, live roll
            totals). OGPT: centered top of screen. vertical-left (see
            PLAYER_TRACKER_LAYOUT): stacked under the left toolbar instead,
            dice tray opening to the right - on mobile too, since the left
            toolbar column renders at the same left:16px position and
            heights regardless of device. */}
        {isAgnostic ? (
          // Agnostic: the GM-designed tracker (its own placement, cards and values).
          <AgTracker rollFeed={rollFeed as any} isMobile={isMobile} leftOffset={(leftToolbarBottom ?? (selectionToolsTop + 88 + 8 + 5 * 40 + 4 * 8)) + 8} rightInset={sidePanelOpen && !isMobile ? effectivePanelWidth + 8 : 0} />
        ) : PLAYER_TRACKER_LAYOUT === 'vertical-left' ? (
          // "Below the left toolbar" means below ALL of it, not just the
          // Select/Ruler pair - BattleMap stacks a second column right under
          // those (camera controls, token options, and up to three more
          // conditional buttons), whose count depends on role/notes/scene
          // state Campaign.tsx can't see. BattleMap now measures and reports
          // that column's real bottom edge (leftToolbarBottom) via
          // onLeftToolbarBottomChange, so the tracker sits exactly one 8px
          // gap below it - the same gap the toolbar's own buttons use
          // between themselves - instead of a worst-case guess. Falls back
          // to that worst case only for the first paint, before BattleMap
          // has mounted and measured.
          <div
            className="absolute pointer-events-auto"
            style={{
              left: '16px',
              // Less the status bar: this box sits inside the header, which
              // already starts below it, and the measured bottom is a screen
              // position that already includes it.
              top: `calc(${(leftToolbarBottom ?? (selectionToolsTop + 88 + 8 + 5 * 40 + 4 * 8)) + 8}px - var(--sa-t))`,
            }}
            /* Furniture: see lib/screenFurniture. */
            data-edge="left"
          >
            <PinnedRosterBar
              members={(members as any[]) || []}
              characters={(characters as any[]) || []}
              campaignSystem={(campaign as any)?.system}
              rollFeed={rollFeed}
              isMobile={isMobile}
              orientation="vertical-left"
              onOpenCharacterSheet={(char: any) => {
                if (!char?.id) return;
                setCharacterSheetDefaultTab("overview");
                openCharacterSheet(char);
              }}
              onTradeRequest={handleTradeRequest}
            />
          </div>
        ) : (
          <div className="absolute left-1/2 -translate-x-1/2 top-4 pointer-events-auto">
            <PinnedRosterBar
              members={(members as any[]) || []}
              characters={(characters as any[]) || []}
              campaignSystem={(campaign as any)?.system}
              rollFeed={rollFeed}
              isMobile={isMobile}
              orientation="OGPT"
              onOpenCharacterSheet={(char: any) => {
                if (!char?.id) return;
                setCharacterSheetDefaultTab("overview");
                openCharacterSheet(char);
              }}
              onTradeRequest={handleTradeRequest}
            />
          </div>
        )}

        {/* Live character-to-character trade panels this client has open -
            either started here (right-click a tracker chip -> Trade) or
            popped open automatically by a trade_created/trade_updated
            broadcast that involves a character this user controls. */}
        {openTradeIds.map((tradeId) => (
          <TradePanel
            key={tradeId}
            tradeId={tradeId}
            myCharacterId={tutorialDemoCharacter?.id || ''}
            onClose={() => setOpenTradeIds(prev => prev.filter(id => id !== tradeId))}
          />
        ))}

        {/* Right Side - panel tab icons. On desktop, a horizontal row pinned
            to the top-right corner - the side panel opens BELOW this row
            (its own top offset reserves the space) instead of the row
            shifting left of the panel, so these buttons sit above the
            panel like the reference. On mobile there's no room for a row,
            so it's a vertical column down the right edge instead. */}
        <div
          ref={panelTabsRef}
          className={`absolute pointer-events-auto flex gap-2 ${isMobile ? 'right-2 top-4 flex-col' : 'right-4 top-4 flex-row flex-wrap justify-end max-w-[70vw]'}`}
          data-testid="panel-tabs"
          /* Furniture: something centred on the screen can centre itself in
             what is left instead (see lib/screenFurniture). */
          data-edge="right"
        >
          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    if (activeSidePanel === 'chat' && !sidePanelMinimized) {
                      setSidePanelMinimized(true);
                    } else {
                      setActiveSidePanel('chat');
                      setSidePanelMinimized(false);
                    }
                  }}
                  className={`chrome-frame chrome-btn h-10 w-10 rounded-lg bg-stone-900/70 hover:bg-stone-800/90 border backdrop-blur-sm shadow-lg pointer-events-auto ${activeSidePanel === 'chat' && !sidePanelMinimized ? 'border-amber-500 text-amber-400' : 'border-stone-600/60 hover:border-amber-500/60 text-white/80 hover:text-white'}`}
                  data-testid="button-panel-chat"
                >
                  <MessageSquare className="h-5 w-5" style={{ filter: 'drop-shadow(0 0 2px black) drop-shadow(0 0 2px black) drop-shadow(0 0 1px black)' }} />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="bg-stone-800 border-stone-700 text-stone-200">
                <p>Chat</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>

          {!isSandbox && (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      if (activeSidePanel === 'initiative' && !sidePanelMinimized) {
                        setSidePanelMinimized(true);
                      } else {
                        setActiveSidePanel('initiative');
                        setSidePanelMinimized(false);
                      }
                    }}
                    className={`chrome-frame chrome-btn h-10 w-10 rounded-lg bg-stone-900/70 hover:bg-stone-800/90 border backdrop-blur-sm shadow-lg pointer-events-auto ${activeSidePanel === 'initiative' && !sidePanelMinimized ? 'border-amber-500 text-amber-400' : 'border-stone-600/60 hover:border-amber-500/60 text-white/80 hover:text-white'}`}
                    data-testid="button-panel-initiative"
                  >
                    <Swords className="h-5 w-5" style={{ filter: 'drop-shadow(0 0 2px black) drop-shadow(0 0 2px black) drop-shadow(0 0 1px black)' }} />
                </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="bg-stone-800 border-stone-700 text-stone-200">
                  <p>Initiative</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}

          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    if (activeSidePanel === 'characters' && !sidePanelMinimized) {
                      setSidePanelMinimized(true);
                    } else {
                      setActiveSidePanel('characters');
                      setSidePanelMinimized(false);
                    }
                  }}
                  className={`chrome-frame chrome-btn h-10 w-10 rounded-lg bg-stone-900/70 hover:bg-stone-800/90 border backdrop-blur-sm shadow-lg pointer-events-auto ${activeSidePanel === 'characters' && !sidePanelMinimized ? 'border-amber-500 text-amber-400' : 'border-stone-600/60 hover:border-amber-500/60 text-white/80 hover:text-white'}`}
                  data-testid="button-panel-characters"
                >
                  <Users className="h-5 w-5" style={{ filter: 'drop-shadow(0 0 2px black) drop-shadow(0 0 2px black) drop-shadow(0 0 1px black)' }} />
              </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="bg-stone-800 border-stone-700 text-stone-200">
                <p>{isSandbox ? 'Actors' : (campaign as any)?.system === 'ca-agnostic' ? 'Sheets' : 'Characters'}</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>


          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    if (isMobile) {
                      setMobileNotesNav(prev => prev ? null : { noteId: null });
                      return;
                    }
                    if (activeSidePanel === 'notes' && !sidePanelMinimized) {
                      setSidePanelMinimized(true);
                    } else {
                      setActiveSidePanel('notes');
                      setSidePanelMinimized(false);
                    }
                  }}
                  className={`chrome-frame chrome-btn h-10 w-10 rounded-lg bg-stone-900/70 hover:bg-stone-800/90 border backdrop-blur-sm shadow-lg pointer-events-auto ${(activeSidePanel === 'notes' && !sidePanelMinimized) || floatingNoteIds.length > 0 || !!mobileNotesNav ? 'border-amber-500 text-amber-400' : 'border-stone-600/60 hover:border-amber-500/60 text-white/80 hover:text-white'}`}
                  data-testid="button-panel-notes"
                >
                  <BookOpen className="h-5 w-5" style={{ filter: 'drop-shadow(0 0 2px black) drop-shadow(0 0 2px black) drop-shadow(0 0 1px black)' }} />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="bg-stone-800 border-stone-700 text-stone-200">
                <p>Notes</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>

          {/* Soundscape. It had a tab of its own at the top of the table,
              which the calendar wanted; then it was buried in Scene Settings,
              which only the GM can open and nobody would think to look in for
              music. Taking the slot My Library gave up puts it where the
              other panels are, for everyone. */}
          {!spectatorMode && (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      soundscapeEngine.unlock();
                      if (activeSidePanel === 'soundscape' && !sidePanelMinimized) {
                        setSidePanelMinimized(true);
                      } else {
                        setActiveSidePanel('soundscape');
                        setSidePanelMinimized(false);
                      }
                    }}
                    className={`chrome-frame chrome-btn h-10 w-10 rounded-lg bg-stone-900/70 hover:bg-stone-800/90 border backdrop-blur-sm shadow-lg pointer-events-auto ${activeSidePanel === 'soundscape' && !sidePanelMinimized ? 'border-amber-500 text-amber-400' : 'border-stone-600/60 hover:border-amber-500/60 text-white/80 hover:text-white'}`}
                    data-testid="button-panel-soundscape"
                  >
                    <Music className="h-5 w-5" style={{ filter: 'drop-shadow(0 0 2px black) drop-shadow(0 0 2px black) drop-shadow(0 0 1px black)' }} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="bg-stone-800 border-stone-700 text-stone-200">
                  <p>Soundscape</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}

          {/* My Library has no place in an Agnostic system: everything it
              offered lives in the notes browser there instead. It stayed on
              the toolbar long after the page itself was taken out, which made
              it a button that went somewhere nobody wanted to be. */}
          {!spectatorMode && !isAgnostic && (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setLocation(`/admin?personal=1&from=${encodeURIComponent(location)}&system=${encodeURIComponent(campaignSystemSlug || '')}`)}
                    className="chrome-frame chrome-btn h-10 w-10 rounded-lg bg-stone-900/70 hover:bg-stone-800/90 border backdrop-blur-sm shadow-lg pointer-events-auto border-stone-600/60 hover:border-amber-500/60 text-white/80 hover:text-white"
                    data-testid="button-panel-my-library"
                  >
                    <Package className="h-5 w-5" style={{ filter: 'drop-shadow(0 0 2px black) drop-shadow(0 0 2px black) drop-shadow(0 0 1px black)' }} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="bg-stone-800 border-stone-700 text-stone-200">
                  <p>My Library</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}

          {role === 'gm' && campaignSystemSlug === 'aa-v3' && (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => setV3SpellManagerOpen(true)}
                    className={`relative chrome-frame chrome-btn h-10 w-10 rounded-lg bg-stone-900/70 hover:bg-stone-800/90 border backdrop-blur-sm shadow-lg pointer-events-auto ${v3SpellManagerOpen ? 'border-amber-500 text-amber-400' : 'border-stone-600/60 hover:border-amber-500/60 text-white/80 hover:text-white'}`}
                    data-testid="button-crafted-spells"
                  >
                    <Wand2 className="h-5 w-5" style={{ filter: 'drop-shadow(0 0 2px black) drop-shadow(0 0 2px black) drop-shadow(0 0 1px black)' }} />
                    {v3PendingCount > 0 && (
                      <span
                        className="absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-amber-500 text-stone-950 text-[10px] font-bold flex items-center justify-center"
                        data-testid="badge-pending-spell-count"
                      >
                        {v3PendingCount}
                      </span>
                    )}
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="bg-stone-800 border-stone-700 text-stone-200">
                  <p>Crafted Spells</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}

          {role === 'gm' && (
            <TooltipProvider>
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    variant="ghost"
                    size="icon"
                    onClick={() => {
                      if (activeSidePanel === 'scene' && !sidePanelMinimized) {
                        setSidePanelMinimized(true);
                      } else {
                        setActiveSidePanel('scene');
                        setSidePanelMinimized(false);
                      }
                    }}
                    className={`chrome-frame chrome-btn h-10 w-10 rounded-lg bg-stone-900/70 hover:bg-stone-800/90 border backdrop-blur-sm shadow-lg pointer-events-auto ${activeSidePanel === 'scene' && !sidePanelMinimized ? 'border-amber-500 text-amber-400' : 'border-stone-600/60 hover:border-amber-500/60 text-white/80 hover:text-white'}`}
                    data-testid="button-panel-scene"
                  >
                    <Grid3X3 className="h-5 w-5" style={{ filter: 'drop-shadow(0 0 2px black) drop-shadow(0 0 2px black) drop-shadow(0 0 1px black)' }} />
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="bottom" className="bg-stone-800 border-stone-700 text-stone-200">
                  <p>Scene Settings</p>
                </TooltipContent>
              </Tooltip>
            </TooltipProvider>
          )}

          <TooltipProvider>
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  variant="ghost"
                  size="icon"
                  onClick={() => {
                    if (activeSidePanel === 'settings' && !sidePanelMinimized) {
                      setSidePanelMinimized(true);
                    } else {
                      setActiveSidePanel('settings');
                      setSidePanelMinimized(false);
                    }
                  }}
                  className={`chrome-frame chrome-btn h-10 w-10 rounded-lg bg-stone-900/70 hover:bg-stone-800/90 border backdrop-blur-sm shadow-lg pointer-events-auto ${activeSidePanel === 'settings' && !sidePanelMinimized ? 'border-amber-500 text-amber-400' : 'border-stone-600/60 hover:border-amber-500/60 text-white/80 hover:text-white'}`}
                  data-testid="button-panel-settings"
                >
                  <Settings className="h-5 w-5" style={{ filter: 'drop-shadow(0 0 2px black) drop-shadow(0 0 2px black) drop-shadow(0 0 1px black)' }} />
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" className="bg-stone-800 border-stone-700 text-stone-200">
                <p>Settings</p>
              </TooltipContent>
            </Tooltip>
          </TooltipProvider>

        </div>
      </div>
      )}

      {/* Show message when player has no character assigned */}
      {!spectatorMode && !isSandbox && !isAgnostic && !character && role === 'player' && (
        <div className="fixed bottom-[calc(1rem+var(--sa-b))] left-[calc(1rem+var(--sa-l))] z-40 bg-stone-900/90 border border-stone-700 rounded-lg p-3 text-stone-300 text-sm">
          No character assigned
        </div>
      )}

      {/* Scenes Management Sheet (GM Only) */}
      {role === 'gm' && activeScene && (
        <Sheet open={scenesManagementOpen} onOpenChange={setScenesManagementOpen}>
          <SheetContent className="bg-stone-900 border-stone-700 text-stone-200 w-full sm:max-w-md overflow-y-auto custom-scrollbar">
            <SheetHeader>
              <SheetTitle className="text-amber-500 font-display text-xl sm:text-2xl">Scenes</SheetTitle>
            </SheetHeader>
            
            <ScrollArea className="h-[calc(100dvh-100px)] pr-4">
              <div className="mt-6 space-y-6">
                {/* Create New Scene */}
                <div className="space-y-3">
                  <Label htmlFor="new-scene-name" className="text-stone-300 font-bold">Create New Scene</Label>
                  <div className="flex gap-2">
                    <Input
                      id="new-scene-name"
                      value={newSceneName}
                      onChange={(e) => setNewSceneName(e.target.value)}
                      placeholder="Enter scene name"
                      className="bg-stone-800 border-stone-700 text-stone-200"
                      onKeyPress={(e) => e.key === 'Enter' && handleCreateScene()}
                      data-testid="input-new-scene-name"
                    />
                    <Button
                      onClick={handleCreateScene}
                      disabled={!newSceneName.trim() || createSceneMutation.isPending}
                      className="bg-amber-700 hover:bg-amber-600"
                      data-testid="button-create-scene"
                    >
                      Create
                    </Button>
                  </div>
                </div>

                {/* Add Token Button */}
                <div className="pb-2 border-b border-stone-700">
                  <Button 
                    variant="secondary" 
                    className="w-full bg-amber-900/50 hover:bg-amber-800/50 border border-amber-700" 
                    onClick={() => setAddTokenDialogOpen(true)} 
                    data-testid="button-add-token-scenes"
                  >
                    <Plus className="mr-2 h-4 w-4" /> Add Token
                  </Button>
                </div>

                {/* Create Folder Input */}
                <div className="space-y-3">
                  <Label className="text-stone-300 font-bold">Create Folder</Label>
                  <div className="flex gap-2">
                    <Input
                      placeholder="New folder name..."
                      value={newSceneFolderName}
                      onChange={(e) => setNewSceneFolderName(e.target.value)}
                      className="flex-1 bg-stone-800 border-stone-700 text-stone-200"
                      onKeyPress={(e) => e.key === 'Enter' && newSceneFolderName.trim() && createSceneFolderMutation.mutate(newSceneFolderName.trim())}
                      data-testid="input-new-scene-folder-name"
                    />
                    <Button
                      variant="secondary"
                      size="sm"
                      onClick={() => {
                        if (newSceneFolderName.trim()) {
                          createSceneFolderMutation.mutate(newSceneFolderName.trim());
                        }
                      }}
                      disabled={!newSceneFolderName.trim() || createSceneFolderMutation.isPending}
                      className="bg-stone-800 hover:bg-stone-700"
                      data-testid="button-create-scene-folder"
                    >
                      <FolderPlus className="h-4 w-4" />
                    </Button>
                  </div>
                </div>

                {/* Scenes List with Folders */}
                <div className="space-y-3">
                  <Label className="text-stone-300 font-bold">All Scenes</Label>
                  
                  {/* Scene Folders */}
                  {sceneFolders.map((folder: SceneFolder) => {
                    const folderScenes = getScenesInFolder(folder.id);
                    const isExpanded = expandedSceneFolders.has(folder.id);
                    
                    return (
                      <div
                        key={folder.id}
                        className={`bg-stone-850 rounded-lg border border-stone-700 p-2 transition-colors ${draggingSceneId ? 'border-dashed' : ''}`}
                        onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('border-amber-500'); }}
                        onDragLeave={(e) => { e.currentTarget.classList.remove('border-amber-500'); }}
                        onDrop={(e) => {
                          e.preventDefault();
                          e.currentTarget.classList.remove('border-amber-500');
                          const sceneId = e.dataTransfer.getData('text/plain');
                          if (sceneId) {
                            moveSceneToFolderMutation.mutate({ sceneId, folderId: folder.id });
                            setDraggingSceneId(null);
                          }
                        }}
                        data-testid={`scene-folder-${folder.id}`}
                      >
                        {/* Folder Header */}
                        <div
                          className="flex items-center justify-between p-2 cursor-pointer hover:bg-stone-800/50 rounded"
                          onClick={() => toggleSceneFolder(folder.id)}
                        >
                          <div className="flex items-center gap-2 flex-1 min-w-0">
                            {isExpanded ? (
                              <ChevronDown className="h-4 w-4 text-stone-400 shrink-0" />
                            ) : (
                              <ChevronRight className="h-4 w-4 text-stone-400 shrink-0" />
                            )}
                            <Folder className="h-4 w-4 text-amber-500 shrink-0" />
                            {editingSceneFolderId === folder.id ? (
                              <Input
                                value={editingSceneFolderName}
                                onChange={(e) => setEditingSceneFolderName(e.target.value)}
                                onClick={(e) => e.stopPropagation()}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    updateSceneFolderMutation.mutate({ id: folder.id, name: editingSceneFolderName });
                                  } else if (e.key === 'Escape') {
                                    setEditingSceneFolderId(null);
                                  }
                                }}
                                onBlur={() => {
                                  if (editingSceneFolderName.trim() && editingSceneFolderName !== folder.name) {
                                    updateSceneFolderMutation.mutate({ id: folder.id, name: editingSceneFolderName });
                                  }
                                  setEditingSceneFolderId(null);
                                }}
                                className="h-6 py-0 px-1 text-sm bg-stone-900 border-stone-600"
                                autoFocus
                                data-testid={`input-edit-scene-folder-${folder.id}`}
                              />
                            ) : (
                              <span className="font-medium text-stone-200 truncate">{folder.name}</span>
                            )}
                            <span className="text-xs text-stone-500 shrink-0">({folderScenes.length})</span>
                          </div>
                          {editingSceneFolderId !== folder.id && (
                            <div className="flex items-center gap-1 shrink-0" onClick={(e) => e.stopPropagation()}>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => {
                                  setEditingSceneFolderId(folder.id);
                                  setEditingSceneFolderName(folder.name);
                                }}
                                className="h-6 w-6 p-0 text-stone-400 hover:text-stone-200"
                                data-testid={`button-edit-scene-folder-${folder.id}`}
                              >
                                <Pencil className="h-3 w-3" />
                              </Button>
                              <Button
                                size="sm"
                                variant="ghost"
                                onClick={() => deleteSceneFolderMutation.mutate(folder.id)}
                                disabled={deleteSceneFolderMutation.isPending}
                                className="h-6 w-6 p-0 text-red-400 hover:text-red-300"
                                data-testid={`button-delete-scene-folder-${folder.id}`}
                              >
                                <Trash2 className="h-3 w-3" />
                              </Button>
                            </div>
                          )}
                        </div>
                        
                        {/* Folder Scenes */}
                        {isExpanded && (
                          <div className="mt-2 space-y-2 pl-6">
                            {folderScenes.length > 0 ? (
                              folderScenes.map((scene: Scene) => {
                                const isViewing = gmViewingSceneId === scene.id || (!gmViewingSceneId && scene.id === campaignActiveSceneId);
                                const isActive = scene.id === campaignActiveSceneId;
                                
                                return (
                                  <div
                                    key={scene.id}
                                    className={`p-3 rounded border transition-all ${
                                      isViewing ? 'bg-blue-900/30 border-blue-700' : 'bg-stone-800 border-stone-700'
                                    }`}
                                    draggable
                                    onDragStart={(e) => {
                                      e.dataTransfer.setData('text/plain', scene.id);
                                      setDraggingSceneId(scene.id);
                                    }}
                                    onDragEnd={() => setDraggingSceneId(null)}
                                    data-testid={`scene-item-${scene.id}`}
                                  >
                                    <div className="flex items-center gap-2 mb-2">
                                      <GripVertical className="h-4 w-4 text-stone-500 cursor-grab shrink-0" />
                                      <div className="flex-1 min-w-0">
                                        <div className="font-bold text-stone-200 truncate">{scene.name}</div>
                                        <div className="text-xs text-stone-400">
                                          {scene.gridEnabled ? `${scene.gridType} grid` : 'Grid disabled'}
                                        </div>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-2 flex-wrap">
                                      {isViewing && (
                                        <span className="text-xs text-blue-400 font-bold px-2 py-0.5 bg-blue-900/30 rounded flex items-center gap-1">
                                          <Eye className="h-3 w-3" /> Viewing
                                        </span>
                                      )}
                                      {isActive && (
                                        <span className="text-xs text-amber-400 font-bold px-2 py-0.5 bg-amber-900/30 rounded flex items-center gap-1">
                                          <Radio className="h-3 w-3" /> Active
                                        </span>
                                      )}
                                      <div className="flex-1" />
                                      <Button
                                        size="sm"
                                        variant="outline"
                                        onClick={() => handleViewScene(scene.id)}
                                        className="h-7 px-2 bg-blue-900/30 border-blue-700 hover:bg-blue-800/50 text-blue-200"
                                        data-testid={`button-view-scene-${scene.id}`}
                                      >
                                        <Eye className="h-3 w-3 mr-1" /> View
                                      </Button>
                                      {!isActive && (
                                        <Button
                                          size="sm"
                                          variant="outline"
                                          onClick={() => handleActivateScene(scene.id)}
                                          disabled={setActiveSceneMutation.isPending}
                                          className="h-7 px-2 bg-amber-900/30 border-amber-700 hover:bg-amber-800/50 text-amber-200"
                                          data-testid={`button-activate-scene-${scene.id}`}
                                        >
                                          <Radio className="h-3 w-3 mr-1" /> Activate
                                        </Button>
                                      )}
                                      {allScenes && allScenes.length > 1 && (
                                        <Button
                                          size="sm"
                                          variant="ghost"
                                          onClick={() => handleDeleteScene(scene.id)}
                                          disabled={deleteSceneMutation.isPending}
                                          className="h-7 w-7 p-0 text-red-400 hover:text-red-300"
                                          data-testid={`button-delete-scene-${scene.id}`}
                                        >
                                          <Trash2 className="h-3 w-3" />
                                        </Button>
                                      )}
                                    </div>
                                  </div>
                                );
                              })
                            ) : (
                              <div className="p-3 text-center text-stone-500 text-sm border border-dashed border-stone-700 rounded">
                                Drag scenes here
                              </div>
                            )}
                          </div>
                        )}
                      </div>
                    );
                  })}
                  
                  {/* Unfiled Scenes */}
                  <div
                    className={`bg-stone-850 rounded-lg border border-stone-700 p-2 transition-colors ${draggingSceneId ? 'border-dashed' : ''}`}
                    onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('border-amber-500'); }}
                    onDragLeave={(e) => { e.currentTarget.classList.remove('border-amber-500'); }}
                    onDrop={(e) => {
                      e.preventDefault();
                      e.currentTarget.classList.remove('border-amber-500');
                      const sceneId = e.dataTransfer.getData('text/plain');
                      if (sceneId) {
                        moveSceneToFolderMutation.mutate({ sceneId, folderId: null });
                        setDraggingSceneId(null);
                      }
                    }}
                    data-testid="scene-folder-unfiled"
                  >
                    <div className="flex items-center gap-2 p-2 text-stone-400">
                      <Layers className="h-4 w-4" />
                      <span className="font-medium">Unfiled Scenes</span>
                      <span className="text-xs text-stone-500">({unfiledScenes.length})</span>
                    </div>
                    <div className="space-y-2 mt-2">
                      {unfiledScenes.length > 0 ? (
                        unfiledScenes.map((scene: Scene) => {
                          const isViewing = gmViewingSceneId === scene.id || (!gmViewingSceneId && scene.id === campaignActiveSceneId);
                          const isActive = scene.id === campaignActiveSceneId;
                          
                          return (
                            <div
                              key={scene.id}
                              className={`p-3 rounded border transition-all ${
                                isViewing ? 'bg-blue-900/30 border-blue-700' : 'bg-stone-800 border-stone-700'
                              }`}
                              draggable
                              onDragStart={(e) => {
                                e.dataTransfer.setData('text/plain', scene.id);
                                setDraggingSceneId(scene.id);
                              }}
                              onDragEnd={() => setDraggingSceneId(null)}
                              data-testid={`scene-item-${scene.id}`}
                            >
                              <div className="flex items-center gap-2 mb-2">
                                <GripVertical className="h-4 w-4 text-stone-500 cursor-grab shrink-0" />
                                <div className="flex-1 min-w-0">
                                  <div className="font-bold text-stone-200 truncate">{scene.name}</div>
                                  <div className="text-xs text-stone-400">
                                    {scene.gridEnabled ? `${scene.gridType} grid` : 'Grid disabled'}
                                  </div>
                                </div>
                              </div>
                              <div className="flex items-center gap-2 flex-wrap">
                                {isViewing && (
                                  <span className="text-xs text-blue-400 font-bold px-2 py-0.5 bg-blue-900/30 rounded flex items-center gap-1">
                                    <Eye className="h-3 w-3" /> Viewing
                                  </span>
                                )}
                                {isActive && (
                                  <span className="text-xs text-amber-400 font-bold px-2 py-0.5 bg-amber-900/30 rounded flex items-center gap-1">
                                    <Radio className="h-3 w-3" /> Active
                                  </span>
                                )}
                                <div className="flex-1" />
                                <Button
                                  size="sm"
                                  variant="outline"
                                  onClick={() => handleViewScene(scene.id)}
                                  className="h-7 px-2 bg-blue-900/30 border-blue-700 hover:bg-blue-800/50 text-blue-200"
                                  data-testid={`button-view-scene-${scene.id}`}
                                >
                                  <Eye className="h-3 w-3 mr-1" /> View
                                </Button>
                                {!isActive && (
                                  <Button
                                    size="sm"
                                    variant="outline"
                                    onClick={() => handleActivateScene(scene.id)}
                                    disabled={setActiveSceneMutation.isPending}
                                    className="h-7 px-2 bg-amber-900/30 border-amber-700 hover:bg-amber-800/50 text-amber-200"
                                    data-testid={`button-activate-scene-${scene.id}`}
                                  >
                                    <Radio className="h-3 w-3 mr-1" /> Activate
                                  </Button>
                                )}
                                {allScenes && allScenes.length > 1 && (
                                  <Button
                                    size="sm"
                                    variant="ghost"
                                    onClick={() => handleDeleteScene(scene.id)}
                                    disabled={deleteSceneMutation.isPending}
                                    className="h-7 w-7 p-0 text-red-400 hover:text-red-300"
                                    data-testid={`button-delete-scene-${scene.id}`}
                                  >
                                    <Trash2 className="h-3 w-3" />
                                  </Button>
                                )}
                              </div>
                            </div>
                          );
                        })
                      ) : (
                        <div className="p-3 text-center text-stone-500 text-sm">
                          {allScenes && allScenes.length > 0 ? 'All scenes are in folders' : 'No scenes yet'}
                        </div>
                      )}
                    </div>
                  </div>
                </div>

                {/* Scene Settings Section */}
                <div className="space-y-4 pt-4 border-t border-stone-700">
                  <div className="flex items-center justify-between mb-4">
                    <Label className="text-stone-300 font-bold text-lg">Scene Settings</Label>
                    <div className="flex flex-col items-end gap-1">
                      <span className="text-xs text-blue-400 flex items-center gap-1">
                        <Eye className="h-3 w-3" /> Viewing: {activeScene.name}
                      </span>
                      {campaignActiveSceneId && (
                        <span className="text-xs text-stone-500">
                          Active for Players: {allScenes?.find((s: Scene) => s.id === campaignActiveSceneId)?.name || 'None'}
                        </span>
                      )}
                    </div>
                  </div>

                  <SceneSettingsForm
                    scene={activeScene}
                    onUpdateScene={handleUpdateScene}
                    onCalibrateGrid={() => setGridCalibrationMode(true)}
                    onOpenLevels={role === 'gm' ? () => levelsPanelToggleRef.current?.() : undefined}
                    onSetDefaultView={handleSetDefaultView}
                  />
                </div>
              </div>
            </ScrollArea>
          </SheetContent>
        </Sheet>
      )}

      {/* Sandbox Floating Sheet Editors */}
      {isSandbox && openSandboxSheets.map((sheet) => (
        <SandboxSheetEditor
          key={sheet.id}
          item={sheet}
          campaignId={effectiveCampaignId!}
          onClose={() => setOpenSandboxSheets(prev => prev.filter(s => s.id !== sheet.id))}
          isMobile={isMobile}
          templates={sandboxTemplatesList as any[]}
          role={role}
          panelKey={`sandbox-${sheet.id}`}
          zIndex={floatingZIndicesRef.current[`sandbox-${sheet.id}`] || 10500}
          onBringToFront={() => bringToFront(`sandbox-${sheet.id}`)}
          enterAoeMode={enterAoeMode}
          tokens={tokens}
          activeScene={activeScene}
          setPendingSandboxAoe={setPendingSandboxAoe}
        />
      ))}

      {/* GM-only floating button: Spectators presence (camera icon).
         Visible only when at least one public spectator is connected. */}
      {!spectatorMode && role === 'gm' && connectedSpectators.length > 0 && (
        <button
          type="button"
          onClick={() => setShowSpectatorsPanel(v => !v)}
          className={`fixed top-[calc(0.5rem+var(--sa-t))] right-[calc(3rem+var(--sa-r))] z-[12000] h-9 px-2.5 rounded-full border shadow-lg backdrop-blur-sm transition-colors flex items-center gap-1.5 text-xs font-medium ${
            showSpectatorsPanel
              ? 'bg-blue-900/80 border-blue-500/60 text-blue-100'
              : 'bg-stone-900/70 border-stone-600/60 text-stone-200 hover:bg-stone-800/80 hover:border-blue-500/50'
          }`}
          title={`${connectedSpectators.length} spectator${connectedSpectators.length === 1 ? '' : 's'} connected`}
          data-testid="button-toggle-spectators-panel"
        >
          <Camera className="h-4 w-4" />
          <span data-testid="text-spectators-count">{connectedSpectators.length}</span>
        </button>
      )}

      {/* GM-only Spectators control panel */}
      {!spectatorMode && role === 'gm' && showSpectatorsPanel && effectiveCampaignId && (
        <FloatingPanel
          open={showSpectatorsPanel}
          onClose={() => setShowSpectatorsPanel(false)}
          title={<span className="text-blue-300 flex items-center gap-2"><Camera className="h-4 w-4" /> Spectators ({connectedSpectators.length})</span>}
          panelKey="spectators"
          zIndex={floatingZIndicesRef.current['spectators'] || 10350}
          onBringToFront={() => bringToFront('spectators')}
          defaultSize={{ width: 380, height: 460 }}
          minWidth={320}
          minHeight={280}
        >
          <div className="flex flex-col h-full p-3 gap-2 overflow-y-auto" data-testid="panel-spectators">
            {connectedSpectators.length === 0 ? (
              <div className="text-stone-500 text-sm text-center py-8">No spectators connected.</div>
            ) : (
              connectedSpectators.map(spec => {
                const memberList = (members as any[] | undefined) || [];
                const gmUserId = (campaign as { gmUserId?: string } | undefined)?.gmUserId;
                const sendDirective = (patch: Partial<{ follow: 'host' | 'free' | string; revealFog: boolean }>) => {
                  gameWs.send({
                    type: 'spectator_directive',
                    campaignId: effectiveCampaignId,
                    sessionId: spec.sessionId,
                    follow: patch.follow ?? spec.directive.follow,
                    revealFog: patch.revealFog ?? spec.directive.revealFog,
                  });
                };
                const joinedMins = Math.max(0, Math.floor((Date.now() - spec.joinedAt) / 60000));
                return (
                  <div
                    key={spec.sessionId}
                    className="rounded border border-stone-700 bg-stone-900/60 p-2.5 flex flex-col gap-2"
                    data-testid={`spectator-row-${spec.sessionId}`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        <Camera className="h-3.5 w-3.5 text-blue-400 shrink-0" />
                        <span className="text-sm font-medium text-stone-100 truncate" data-testid={`text-spectator-label-${spec.sessionId}`}>
                          {spec.label}
                        </span>
                      </div>
                      <span className="text-[10px] uppercase tracking-wider text-stone-500 shrink-0">
                        {joinedMins === 0 ? 'just now' : `${joinedMins}m`}
                      </span>
                    </div>
                    <div className="flex items-center gap-2">
                      <label className="text-[11px] uppercase tracking-wider text-stone-400 shrink-0">Follow</label>
                      <select
                        value={spec.directive.follow}
                        onChange={(e) => sendDirective({ follow: e.target.value })}
                        className="flex-1 rounded px-2 py-1 text-xs bg-stone-800 border border-stone-700 text-stone-100"
                        data-testid={`select-spectator-follow-${spec.sessionId}`}
                      >
                        <option value="host">Host (GM)</option>
                        <option value="free">Free Roam</option>
                        {memberList
                          .filter((m: any) => m.userId !== gmUserId)
                          .map((m: any) => (
                            <option key={m.userId} value={m.userId}>
                              {m.username}{m.role === 'assistant_gm' ? ' (Asst. GM)' : ''}
                            </option>
                          ))}
                      </select>
                    </div>
                    <label className="flex items-center gap-2 text-xs text-stone-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={spec.directive.revealFog}
                        onChange={(e) => sendDirective({ revealFog: e.target.checked })}
                        className="rounded border-stone-600"
                        data-testid={`toggle-spectator-fog-${spec.sessionId}`}
                      />
                      <span>Reveal fog of war</span>
                    </label>
                  </div>
                );
              })
            )}
          </div>
        </FloatingPanel>
      )}

      {/* Map Pins Editor FloatingPanel */}
      {!spectatorMode && showMapPinEditor && role === 'gm' && effectiveCampaignId && (
        <FloatingPanel
          open={showMapPinEditor}
          onClose={() => { setShowMapPinEditor(false); setPinPlaceMode(false); setShowPinForm(false); setEditingPin(null); }}
          title={<span className="text-amber-500">Map Pins</span>}
          panelKey="map-pins"
          zIndex={floatingZIndicesRef.current['map-pins'] || 10300}
          onBringToFront={() => bringToFront('map-pins')}
          defaultSize={{ width: 360, height: 480 }}
          minWidth={300}
          minHeight={300}
        >
          <div className="flex flex-col h-full p-3 gap-3" data-testid="map-pin-editor">
            {!showPinForm ? (
              <>
                <Button
                  onClick={() => {
                    setPinPlaceMode(true);
                    toast({ title: 'Pin Place Mode', description: 'Click on the map to place a pin' });
                  }}
                  className={`w-full ${pinPlaceMode ? 'bg-amber-600 hover:bg-amber-700' : 'bg-stone-700 hover:bg-stone-600'}`}
                  data-testid="button-add-pin"
                >
                  <Plus className="h-4 w-4 mr-2" />
                  {pinPlaceMode ? 'Click Map to Place Pin...' : 'Add Pin'}
                </Button>
                {pinPlaceMode && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => setPinPlaceMode(false)}
                    className="border-stone-600 text-stone-300"
                    data-testid="button-cancel-place"
                  >
                    Cancel Placement
                  </Button>
                )}
                <ScrollArea className="flex-1">
                  <div className="space-y-2">
                    {mapPins.length === 0 ? (
                      <p className="text-center text-stone-500 text-sm py-4">No pins on this scene</p>
                    ) : (
                      mapPins.map((pin: any) => (
                        <div key={pin.id} className="flex items-center gap-2 p-2 bg-stone-800 rounded border border-stone-700" data-testid={`pin-list-item-${pin.id}`}>
                          <div className="w-6 h-6 rounded-full flex items-center justify-center text-white shrink-0" style={{ backgroundColor: pin.color || '#f59e0b' }}>
                            <i className={pin.icon && pin.icon !== 'pin' ? pin.icon : 'fa-solid fa-location-dot'} style={{ fontSize: '11px' }} />
                          </div>
                          <div className="flex-1 min-w-0">
                            <p className="text-sm text-stone-200 truncate">{pin.label || 'Untitled'}</p>
                            <p className="text-xs text-stone-500">{pin.pinType === 'scene_link' ? 'Scene Link' : 'Text'}{pin.isShop ? ' • Shop' : ''}</p>
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-stone-400 hover:text-white shrink-0"
                            onClick={() => {
                              setEditingPin(pin);
                              setPinFormData({
                                x: pin.x, y: pin.y,
                                label: pin.label || '', color: pin.color || '#f59e0b', icon: pin.icon || 'pin',
                                pinType: pin.pinType || 'text_reveal',
                                textContent: pin.textContent || '', targetSceneId: pin.targetSceneId || '',
                                isShop: pin.isShop || false,
                              });
                              setShowPinForm(true);
                            }}
                            data-testid={`button-edit-pin-${pin.id}`}
                          >
                            <Pencil className="h-3.5 w-3.5" />
                          </Button>
                          {pin.isShop && (
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-7 w-7 text-amber-400 hover:text-amber-300 shrink-0"
                              onClick={() => { setShopEditingPin(pin); setShopEditorTab('inventory'); bringToFront('shop-editor'); }}
                              title="Manage Shop"
                              data-testid={`button-manage-shop-${pin.id}`}
                            >
                              <Store className="h-3.5 w-3.5" />
                            </Button>
                          )}
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-7 w-7 text-red-400 hover:text-red-300 shrink-0"
                            onClick={() => deletePinMutation.mutate(pin.id)}
                            data-testid={`button-delete-pin-${pin.id}`}
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </Button>
                        </div>
                      ))
                    )}
                  </div>
                </ScrollArea>
              </>
            ) : (
              <ScrollArea className="flex-1">
                <div className="space-y-3">
                  <h3 className="text-sm font-medium text-amber-400">{editingPin ? 'Edit Pin' : 'New Pin'}</h3>
                  <div>
                    <Label className="text-xs text-stone-400">Label</Label>
                    <Input
                      value={pinFormData.label}
                      onChange={(e) => setPinFormData(prev => ({ ...prev, label: e.target.value }))}
                      className="bg-stone-800 border-stone-700 h-8 text-sm"
                      placeholder="Pin label..."
                      data-testid="input-pin-label"
                    />
                  </div>
                  <div>
                    <Label className="text-xs text-stone-400">Icon (FontAwesome class)</Label>
                    <div className="flex gap-2 items-center mt-1">
                      <Input
                        value={pinFormData.icon}
                        onChange={(e) => setPinFormData(prev => ({ ...prev, icon: e.target.value }))}
                        className="bg-stone-800 border-stone-700 h-8 text-sm flex-1"
                        placeholder="fa-solid fa-store"
                        data-testid="input-pin-icon"
                      />
                      <div className="w-8 h-8 rounded-full flex items-center justify-center text-white shrink-0 border border-stone-600" style={{ backgroundColor: pinFormData.color }}>
                        <i className={pinFormData.icon && pinFormData.icon !== 'pin' ? pinFormData.icon : 'fa-solid fa-location-dot'} style={{ fontSize: '12px' }} />
                      </div>
                    </div>
                    <p className="text-xs text-stone-500 mt-1">e.g. fa-solid fa-store, fa-solid fa-shield, fa-solid fa-skull</p>
                  </div>
                  <div>
                    <Label className="text-xs text-stone-400">Color</Label>
                    <div className="flex gap-1.5 mt-1 flex-wrap">
                      {['#f59e0b', '#ef4444', '#22c55e', '#3b82f6', '#a855f7', '#ec4899', '#06b6d4', '#f97316', '#ffffff'].map((c) => (
                        <button
                          key={c}
                          onClick={() => setPinFormData(prev => ({ ...prev, color: c }))}
                          className={`w-7 h-7 rounded-full border-2 transition-all ${pinFormData.color === c ? 'border-amber-400 ring-2 ring-amber-400/50' : 'border-stone-600 hover:border-stone-400'}`}
                          style={{ backgroundColor: c }}
                          data-testid={`pin-color-${c.replace('#', '')}`}
                        />
                      ))}
                    </div>
                  </div>
                  <div>
                    <Label className="text-xs text-stone-400">Pin Type</Label>
                    <select
                      value={pinFormData.pinType}
                      onChange={(e) => setPinFormData(prev => ({ ...prev, pinType: e.target.value as 'text_reveal' | 'scene_link' }))}
                      className="w-full bg-stone-800 border border-stone-700 text-stone-200 rounded px-3 py-1.5 text-sm mt-1"
                      data-testid="select-pin-type"
                    >
                      <option value="text_reveal">Text Reveal</option>
                      <option value="scene_link">Scene Link</option>
                    </select>
                  </div>
                  {pinFormData.pinType === 'text_reveal' && (
                    <>
                      <div>
                        <Label className="text-xs text-stone-400">Text Content</Label>
                        <Textarea
                          value={pinFormData.textContent}
                          onChange={(e) => setPinFormData(prev => ({ ...prev, textContent: e.target.value }))}
                          className="bg-stone-800 border-stone-700 text-sm min-h-[80px]"
                          placeholder="Text to reveal when clicked..."
                          data-testid="textarea-pin-content"
                        />
                      </div>
                      <div className="flex items-center gap-2">
                        <input
                          type="checkbox"
                          id="pin-is-shop"
                          checked={pinFormData.isShop}
                          onChange={(e) => setPinFormData(prev => ({ ...prev, isShop: e.target.checked }))}
                          className="h-4 w-4"
                          data-testid="checkbox-pin-shop"
                        />
                        <Label htmlFor="pin-is-shop" className="text-xs text-stone-400">Is Shop</Label>
                      </div>
                    </>
                  )}
                  {pinFormData.pinType === 'scene_link' && (
                    <div>
                      <Label className="text-xs text-stone-400">Target Scene</Label>
                      <select
                        value={pinFormData.targetSceneId}
                        onChange={(e) => setPinFormData(prev => ({ ...prev, targetSceneId: e.target.value }))}
                        className="w-full bg-stone-800 border border-stone-700 text-stone-200 rounded px-3 py-1.5 text-sm mt-1"
                        data-testid="select-target-scene"
                      >
                        <option value="">Select a scene...</option>
                        {(allScenes || []).map((s: any) => (
                          <option key={s.id} value={s.id}>{s.name}</option>
                        ))}
                      </select>
                    </div>
                  )}
                  {editingPin && (
                    <Button
                      variant="outline"
                      className={`w-full ${pinMoveMode ? 'bg-blue-600 hover:bg-blue-700 text-white border-blue-500' : 'border-stone-600 text-stone-300 hover:bg-stone-700'}`}
                      onClick={() => {
                        setPinMoveMode(!pinMoveMode);
                        if (!pinMoveMode) {
                          toast({ title: 'Move Mode Enabled', description: 'Drag the pin on the map to reposition it' });
                        }
                      }}
                      data-testid="button-move-pin"
                    >
                      <Move className="h-4 w-4 mr-2" />
                      {pinMoveMode ? 'Moving... Drag pin on map' : 'Move Pin'}
                    </Button>
                  )}
                  <label className="flex items-center gap-2 text-xs text-stone-400 cursor-pointer pt-1" data-testid="toggle-pin-snap-grid">
                    <input
                      type="checkbox"
                      checked={pinSnapToGrid}
                      onChange={(e) => setPinSnapToGrid(e.target.checked)}
                      className="accent-amber-500"
                      data-testid="checkbox-pin-snap-grid"
                    />
                    Snap pins to grid when dragging
                  </label>
                  <div className="flex gap-2 pt-2">
                    <Button
                      className="flex-1 bg-amber-600 hover:bg-amber-700"
                      onClick={() => {
                        const data = {
                          x: pinFormData.x,
                          y: pinFormData.y,
                          label: pinFormData.label,
                          color: pinFormData.color,
                          icon: pinFormData.icon,
                          pinType: pinFormData.pinType,
                          textContent: pinFormData.pinType === 'text_reveal' ? pinFormData.textContent : null,
                          targetSceneId: pinFormData.pinType === 'scene_link' ? pinFormData.targetSceneId : null,
                          isShop: pinFormData.pinType === 'text_reveal' ? pinFormData.isShop : false,
                        };
                        if (editingPin) {
                          updatePinMutation.mutate({ pinId: editingPin.id, data });
                        } else {
                          createPinMutation.mutate(data);
                        }
                        setPinMoveMode(false);
                      }}
                      disabled={createPinMutation.isPending || updatePinMutation.isPending}
                      data-testid="button-save-pin"
                    >
                      {(createPinMutation.isPending || updatePinMutation.isPending) ? 'Saving...' : 'Save'}
                    </Button>
                    <Button
                      variant="outline"
                      className="border-stone-600 text-stone-300"
                      onClick={() => { setShowPinForm(false); setEditingPin(null); setPinMoveMode(false); }}
                      data-testid="button-cancel-pin"
                    >
                      Cancel
                    </Button>
                  </div>
                </div>
              </ScrollArea>
            )}
          </div>
        </FloatingPanel>
      )}

      {/* GM Shop Item Editor FloatingPanel */}
      {shopEditingPin && role === 'gm' && (
        <FloatingPanel
          open={!!shopEditingPin}
          onClose={() => { setShopEditingPin(null); setEditingShopItemId(null); setShopItemForm({ name: '', description: '', price: 0, quantity: -1 }); setSelectedTemplateIds(new Set()); setTemplateSearch(''); setShopEditorTab('inventory'); }}
          title={<span className="text-amber-500"><Store className="inline h-4 w-4 mr-1" />{shopEditingPin.label || 'Shop'} - Manage</span>}
          panelKey="shop-editor"
          zIndex={floatingZIndicesRef.current['shop-editor'] || 10400}
          onBringToFront={() => bringToFront('shop-editor')}
          defaultSize={{ width: 460, height: 580 }}
          minWidth={380}
          minHeight={350}
        >
          <div className="flex flex-col h-full" data-testid="shop-editor">
            <div className="px-3 pt-2 pb-2 border-b border-stone-700 flex items-center gap-2">
              <Label className="text-xs text-stone-400 shrink-0">Shopkeeper:</Label>
              <select
                value={shopEditingPin.shopkeeperCharacterId || ''}
                onChange={(e) => {
                  const val = e.target.value || null;
                  setShopEditingPin((prev: any) => ({ ...prev, shopkeeperCharacterId: val }));
                  updatePinSilentMutation.mutate({ pinId: shopEditingPin.id, data: { shopkeeperCharacterId: val } });
                }}
                className="flex-1 bg-stone-800 border border-stone-700 text-stone-200 rounded px-2 py-1 text-xs"
                data-testid="select-shopkeeper-character"
              >
                <option value="">None (no currency tracking)</option>
                {(characters || []).map((c: any) => (
                  <option key={c.id} value={c.id}>{c.name}</option>
                ))}
              </select>
              {shopEditingPin.shopkeeperCharacterId && (() => {
                const wallet = getCharacterWallet(shopEditingPin.shopkeeperCharacterId);
                return (
                  <span className="text-xs text-stone-400 shrink-0" data-testid="text-shopkeeper-wallet">
                    {wallet.items.length === 0 ? 'No currency' : wallet.items.map(i => `${i.quantity} ${i.name}`).join(', ')}
                  </span>
                );
              })()}
            </div>

            <div className="px-3 pt-2 pb-2 border-b border-stone-700 flex items-center gap-2">
              <Label className="text-xs text-stone-400 shrink-0">Default Sell Rate:</Label>
              <Input
                type="number"
                min={0}
                max={200}
                defaultValue={shopEditingPin.defaultSellPercentage ?? 80}
                onBlur={(e) => {
                  const val = Math.max(0, Math.min(200, parseInt(e.target.value) || 80));
                  setShopEditingPin((prev: any) => ({ ...prev, defaultSellPercentage: val }));
                  updatePinSilentMutation.mutate({ pinId: shopEditingPin.id, data: { defaultSellPercentage: val } });
                }}
                className="w-16 bg-stone-800 border-stone-700 h-7 text-xs"
                data-testid="input-default-sell-percentage"
              />
              <span className="text-xs text-stone-500">%</span>
            </div>

            <div className="px-3 pt-2 pb-2 border-b border-stone-700 flex items-center gap-2">
              <Label className="text-xs text-stone-400 shrink-0">Buying Budget:</Label>
              <Input
                type="number"
                min={0}
                defaultValue={shopEditingPin.shopkeeperMoney ?? ''}
                placeholder="Unlimited"
                onBlur={(e) => {
                  const raw = e.target.value.trim();
                  const val = raw === '' ? null : Math.max(0, parseInt(raw) || 0);
                  setShopEditingPin((prev: any) => ({ ...prev, shopkeeperMoney: val }));
                  updatePinSilentMutation.mutate({ pinId: shopEditingPin.id, data: { shopkeeperMoney: val } });
                }}
                className="w-24 bg-stone-800 border-stone-700 h-7 text-xs"
                data-testid="input-shopkeeper-budget"
              />
              <span className="text-xs text-stone-500">how much this shop can pay players who sell to it. Blank = unlimited.</span>
            </div>

            <div className="px-3 pt-2 pb-2 border-b border-stone-700">
              <Label className="text-xs text-stone-400 block mb-1">Accepted Currencies</Label>
              <div className="flex flex-wrap gap-1.5">
                {allTemplateItems.filter((t: any) => t.itemType === 'currency').map((t: any) => {
                  const accepted: { name: string; price: number; image?: string | null }[] = shopEditingPin.acceptedCurrencies || [];
                  const isOn = accepted.some(c => c.name === t.name);
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => {
                        const next = isOn
                          ? accepted.filter(c => c.name !== t.name)
                          : [...accepted, { name: t.name, price: t.price || 0, image: t.image ?? null }];
                        setShopEditingPin((prev: any) => ({ ...prev, acceptedCurrencies: next }));
                        updatePinSilentMutation.mutate({ pinId: shopEditingPin.id, data: { acceptedCurrencies: next } });
                      }}
                      className={`px-2 py-1 rounded text-xs border ${isOn ? 'bg-amber-700/40 border-amber-600 text-amber-300' : 'bg-stone-800 border-stone-700 text-stone-400 hover:text-stone-200'}`}
                      data-testid={`toggle-accepted-currency-${t.id}`}
                    >
                      {t.name} ({t.price || 0})
                    </button>
                  );
                })}
                {allTemplateItems.filter((t: any) => t.itemType === 'currency').length === 0 && (
                  <p className="text-xs text-stone-500 italic">No currency items in your library yet - create one (Item Type: Currency) to set what this shop accepts.</p>
                )}
              </div>
            </div>

            <div className="flex border-b border-stone-700">
              <button
                onClick={() => setShopEditorTab('inventory')}
                className={`flex-1 py-2 text-xs font-medium transition-colors ${shopEditorTab === 'inventory' ? 'text-amber-400 border-b-2 border-amber-400' : 'text-stone-400 hover:text-stone-200'}`}
                data-testid="tab-shop-inventory"
              >
                Inventory ({shopItems.length})
              </button>
              <button
                onClick={() => setShopEditorTab('import')}
                className={`flex-1 py-2 text-xs font-medium transition-colors ${shopEditorTab === 'import' ? 'text-amber-400 border-b-2 border-amber-400' : 'text-stone-400 hover:text-stone-200'}`}
                data-testid="tab-shop-import"
              >
                Import
              </button>
              <button
                onClick={() => setShopEditorTab('rolls')}
                className={`flex-1 py-2 text-xs font-medium transition-colors ${shopEditorTab === 'rolls' ? 'text-amber-400 border-b-2 border-amber-400' : 'text-stone-400 hover:text-stone-200'}`}
                data-testid="tab-shop-rolls"
              >
                Rolls ({haggleRolls.length})
              </button>
            </div>

            {shopEditorTab === 'rolls' ? (
              <ScrollArea className="flex-1 p-3">
                <div className="space-y-2">
                  {haggleRolls.length === 0 ? (
                    <p className="text-center text-stone-500 text-sm py-4">No haggle rolls yet</p>
                  ) : (
                    haggleRolls.map((hr: any) => (
                      <div key={hr.id} className="flex items-center justify-between p-2 bg-stone-800 rounded border border-stone-700" data-testid={`haggle-roll-${hr.characterId}`}>
                        <div className="flex-1 min-w-0">
                          <p className="text-sm text-stone-200 font-medium">{hr.characterName || 'Unknown'}</p>
                          <div className="flex items-center gap-2 mt-0.5">
                            <span className="text-xs text-stone-400">
                              d20: <span className={`font-bold ${hr.d20Result === 1 ? 'text-red-400' : hr.d20Result === 20 ? 'text-green-400' : 'text-stone-300'}`}>
                                {hr.d20Result}
                              </span>
                              {hr.charismaMod !== 0 && (
                                <span className="text-stone-500"> + CHA {hr.charismaMod >= 0 ? '+' : ''}{hr.charismaMod}</span>
                              )}
                            </span>
                            <span className="text-xs text-stone-500">= {hr.roll}</span>
                            <span className={`text-xs font-bold ${hr.sellPercentage === 0 ? 'text-red-400' : hr.sellPercentage >= 100 ? 'text-green-400' : 'text-amber-400'}`}>
                              {hr.sellPercentage}%
                            </span>
                          </div>
                        </div>
                        <Button
                          variant="ghost"
                          size="sm"
                          className="text-red-400 hover:text-red-300 hover:bg-red-900/20 h-7 text-xs shrink-0"
                          onClick={() => resetHaggleRollMutation.mutate({ pinId: shopEditingPin.id, characterId: hr.characterId })}
                          disabled={resetHaggleRollMutation.isPending}
                          data-testid={`button-reset-roll-${hr.characterId}`}
                        >
                          Reset
                        </Button>
                      </div>
                    ))
                  )}
                </div>
              </ScrollArea>
            ) : shopEditorTab === 'inventory' ? (
              <ScrollArea className="flex-1 p-3">
                <div className="space-y-2">
                  {shopItems.length === 0 ? (
                    <div className="text-center py-6">
                      <p className="text-stone-500 text-sm">No items in this shop yet</p>
                      <p className="text-stone-600 text-xs mt-1">Use the "Import" tab to add items</p>
                    </div>
                  ) : (
                    shopItems.map((item: any) => (
                      <div key={item.id} className="p-2.5 bg-stone-800 rounded border border-stone-700 space-y-2" data-testid={`shop-item-${item.id}`}>
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex-1 min-w-0">
                            <p className="text-sm text-stone-200 font-medium">{item.name}</p>
                            {item.description && <p className="text-xs text-stone-500 truncate">{item.description}</p>}
                          </div>
                          <Button
                            variant="ghost"
                            size="icon"
                            className="h-6 w-6 text-red-400 hover:text-red-300 shrink-0"
                            onClick={() => deleteShopItemMutation.mutate(item.id)}
                            data-testid={`button-delete-shop-item-${item.id}`}
                          >
                            <Trash2 className="h-3 w-3" />
                          </Button>
                        </div>
                        <div className="flex gap-2 items-end">
                          <div className="w-20">
                            <Label className="text-xs text-stone-500">Price</Label>
                            <Input
                              type="number"
                              defaultValue={item.price}
                              onBlur={(e) => {
                                const val = parseInt(e.target.value) || 0;
                                if (val !== item.price) updateShopItemMutation.mutate({ itemId: item.id, data: { price: val } });
                              }}
                              className="bg-stone-900 border-stone-700 h-7 text-xs"
                              data-testid={`input-price-${item.id}`}
                            />
                          </div>
                          <div className="w-16">
                            <Label className="text-xs text-stone-500">Stock</Label>
                            <Input
                              type="number"
                              defaultValue={item.quantity}
                              onBlur={(e) => {
                                const val = parseInt(e.target.value);
                                if (!isNaN(val) && val !== item.quantity) updateShopItemMutation.mutate({ itemId: item.id, data: { quantity: val } });
                              }}
                              className="bg-stone-900 border-stone-700 h-7 text-xs"
                              title="-1 = unlimited"
                              data-testid={`input-stock-${item.id}`}
                            />
                          </div>
                          <div className="w-16">
                            <Label className="text-xs text-stone-500">Durability</Label>
                            <Input
                              type="number"
                              defaultValue={(item.itemData as any)?.durability ?? 10}
                              onBlur={(e) => {
                                const val = parseInt(e.target.value) || 0;
                                const currentData = (item.itemData || {}) as Record<string, any>;
                                if (val !== (currentData.durability ?? 10)) {
                                  updateShopItemMutation.mutate({ itemId: item.id, data: { itemData: { ...currentData, durability: val } } });
                                }
                              }}
                              className="bg-stone-900 border-stone-700 h-7 text-xs"
                              min={0}
                              max={10}
                              data-testid={`input-durability-${item.id}`}
                            />
                          </div>
                        </div>
                        {isAAV3 && (item.itemData as any)?.itemType !== 'rune' && (
                          <div className="border-t border-stone-700 pt-2">
                            <V3RuneAttachEditor
                              host={(item.itemData || {}) as any}
                              onChange={(updates) => {
                                const currentData = (item.itemData || {}) as Record<string, any>;
                                updateShopItemMutation.mutate({ itemId: item.id, data: { itemData: { ...currentData, ...updates } } });
                              }}
                              campaignSystem={campaign?.system}
                              campaignId={campaignId}
                            />
                          </div>
                        )}
                      </div>
                    ))
                  )}
                </div>
              </ScrollArea>
            ) : (
              <div className="flex flex-col flex-1 min-h-0">
                <div className="px-3 pt-2 pb-2 space-y-2">
                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <Search className="absolute left-2.5 top-1/2 -translate-y-1/2 h-3.5 w-3.5 text-stone-500" />
                      <Input
                        value={templateSearch}
                        onChange={(e) => setTemplateSearch(e.target.value)}
                        className="bg-stone-800 border-stone-700 h-8 text-sm pl-8"
                        placeholder="Search items..."
                        data-testid="input-template-search"
                      />
                    </div>
                  </div>
                  <div className="flex gap-2">
                    <select
                      value={shopImportTypeFilter}
                      onChange={(e) => setShopImportTypeFilter(e.target.value)}
                      className="flex-1 bg-stone-800 border border-stone-700 text-stone-200 rounded px-2 py-1 text-xs h-7"
                      data-testid="select-shop-import-type-filter"
                    >
                      <option value="all">All Types</option>
                      {isCA ? (
                        CA_ITEM_TYPES.map((t) => <option key={t} value={t}>{CA_ITEM_TYPE_LABELS[t]}</option>)
                      ) : (
                        <>
                          <option value="ammunition">Ammunition</option>
                          <option value="armor">Armor</option>
                          <option value="consumable">Consumable</option>
                          <option value="container">Container</option>
                          <option value="currency">Currency</option>
                          {isAAV3 && <option value="miscellaneous">Miscellaneous</option>}
                          {isAAV3 && <option value="rune">Rune</option>}
                          {isAAV3 && <option value="scroll">Scroll</option>}
                          <option value="utility">Utility</option>
                          <option value="weapon">Weapon</option>
                        </>
                      )}
                    </select>
                    <select
                      value={shopImportRarityFilter}
                      onChange={(e) => setShopImportRarityFilter(e.target.value)}
                      className="flex-1 bg-stone-800 border border-stone-700 text-stone-200 rounded px-2 py-1 text-xs h-7"
                      data-testid="select-shop-import-rarity-filter"
                    >
                      <option value="all">All Rarities</option>
                      <option value="common">Common</option>
                      <option value="uncommon">Uncommon</option>
                      <option value="rare">Rare</option>
                      <option value="epic">Epic</option>
                      <option value="legendary">Legendary</option>
                    </select>
                    {(shopImportTypeFilter !== 'all' || shopImportRarityFilter !== 'all') && (
                      <button
                        onClick={() => { setShopImportTypeFilter('all'); setShopImportRarityFilter('all'); }}
                        className="text-xs text-amber-400 hover:text-amber-300 px-1 shrink-0"
                        data-testid="button-clear-shop-import-filters"
                      >
                        <X className="h-4 w-4" />
                      </button>
                    )}
                  </div>
                </div>
                <ScrollArea className="flex-1 px-3">
                  <div className="space-y-1 pb-16">
                    {allTemplateItems
                      .filter((t: any) => {
                        const matchesSearch = t.name.toLowerCase().includes(templateSearch.toLowerCase());
                        const matchesType = shopImportTypeFilter === 'all' || (isCA ? caNormalizeItemType(t.itemType) : t.itemType) === shopImportTypeFilter;
                        const matchesRarity = shopImportRarityFilter === 'all' || t.rarity === shopImportRarityFilter;
                        return matchesSearch && matchesType && matchesRarity;
                      })
                      .map((t: any) => {
                        const isSelected = selectedTemplateIds.has(t.id);
                        const rar = t.rarity || 'common';
                        const rarityColor = rar === 'legendary' ? 'text-yellow-400' : rar === 'epic' ? 'text-amber-400' : rar === 'rare' ? 'text-blue-400' : rar === 'uncommon' ? 'text-green-400' : 'text-stone-400';
                        return (
                          <div
                            key={t.id}
                            onClick={() => {
                              setSelectedTemplateIds(prev => {
                                const next = new Set(prev);
                                if (next.has(t.id)) next.delete(t.id); else next.add(t.id);
                                return next;
                              });
                            }}
                            className={`flex items-center gap-2.5 p-2 rounded border cursor-pointer transition-colors ${isSelected ? 'bg-amber-900/30 border-amber-600' : 'bg-stone-800 border-stone-700 hover:border-stone-500'}`}
                            data-testid={`template-item-${t.id}`}
                          >
                            <input
                              type="checkbox"
                              checked={isSelected}
                              readOnly
                              className="h-3.5 w-3.5 shrink-0"
                            />
                            <LazyItemImage itemId={t.id} itemType={t.itemType || 'utility'} />
                            <div className="flex-1 min-w-0">
                              <div className="flex items-center gap-1.5">
                                <span className="text-sm text-stone-200 truncate font-medium">{t.name}</span>
                                <span className={`text-[10px] font-bold ${rarityColor}`} data-testid={`rarity-label-${t.id}`}>{rar}</span>
                              </div>
                              <p className="text-xs text-stone-500 capitalize">{t.itemType || 'item'} • {t.price || 0}</p>
                            </div>
                          </div>
                        );
                      })}
                    {allTemplateItems.filter((t: any) => {
                      const matchesSearch = t.name.toLowerCase().includes(templateSearch.toLowerCase());
                      const matchesType = shopImportTypeFilter === 'all' || (isCA ? caNormalizeItemType(t.itemType) : t.itemType) === shopImportTypeFilter;
                      const matchesRarity = shopImportRarityFilter === 'all' || t.rarity === shopImportRarityFilter;
                      return matchesSearch && matchesType && matchesRarity;
                    }).length === 0 && (
                      <p className="text-center text-stone-500 text-sm py-4">No items found</p>
                    )}
                  </div>
                </ScrollArea>
                {selectedTemplateIds.size > 0 && (
                  <div className="absolute bottom-0 left-0 right-0 p-3 bg-stone-900 border-t border-stone-700">
                    <Button
                      className="w-full bg-amber-600 hover:bg-amber-700"
                      onClick={async () => {
                        const selected = allTemplateItems.filter((t: any) => selectedTemplateIds.has(t.id));
                        try {
                          const fullItems = await Promise.all(
                            selected.map(s => api.getSystemItem(s.id).catch(() => s))
                          );
                          let completed = 0;
                          for (const t of fullItems) {
                            const itemData: Record<string, any> = {
                              name: t.name, description: t.description, image: t.image,
                              itemType: t.itemType, rarity: t.rarity, durability: t.durability,
                              damage: t.damage, damageType: t.damageType, mod: t.mod,
                              range: t.range, aoe: t.aoe, attribute: t.attribute, size: t.size,
                              isHeavy: t.isHeavy, armorSlot: t.armorSlot, armorBonus: t.armorBonus,
                              damageReduction: t.damageReduction, damageReductionType: t.damageReductionType,
                              isContainer: t.isContainer, carryCapacity: t.carryCapacity,
                              itemWeight: t.itemWeight, isDamaging: t.isDamaging,
                              isDetonatable: t.isDetonatable, detonateAoeShape: t.detonateAoeShape,
                              detonateAoeRange: t.detonateAoeRange, canApplyEffects: t.canApplyEffects,
                              grantsDcBonus: t.grantsDcBonus, dcBonusValue: t.dcBonusValue,
                              rationServings: t.rationServings,
                              v3TechniqueGroupIds: t.v3TechniqueGroupIds,
                              scrollEffectMode: t.scrollEffectMode,
                              scrollKnowledgeName: t.scrollKnowledgeName,
                              scrollKnowledgeAttribute: t.scrollKnowledgeAttribute,
                              scrollKnowledgeValue: t.scrollKnowledgeValue,
                              scrollSkillKey: t.scrollSkillKey,
                              scrollSkillAmount: t.scrollSkillAmount,
                              runeTargetItemType: t.runeTargetItemType,
                              runeStatEffects: t.runeStatEffects,
                              runeRemoveDurabilityCost: t.runeRemoveDurabilityCost,
                              runeUnremovable: t.runeUnremovable,
                              runeUseMode: t.runeUseMode,
                              runeSkillKey: t.runeSkillKey,
                              runeSkillAdjustment: t.runeSkillAdjustment,
                              runeWeaponDamageLevelBonus: t.runeWeaponDamageLevelBonus,
                              socketedRunes: (t as any).socketedRunes,
                            };
                            createShopItemMutation.mutate({
                              pinId: shopEditingPin.id,
                              data: {
                                name: t.name,
                                description: t.description || '',
                                image: t.image,
                                price: t.price || 0,
                                quantity: -1,
                                itemType: t.itemType,
                                itemData,
                              },
                            }, {
                              onSuccess: () => {
                                completed++;
                                if (completed === fullItems.length) {
                                  setSelectedTemplateIds(new Set());
                                  setShopEditorTab('inventory');
                                  toast({ title: `Added ${fullItems.length} item(s) to shop` });
                                }
                              }
                            });
                          }
                        } catch (err) {
                          toast({ title: 'Failed to fetch item details', variant: 'destructive' });
                        }
                      }}
                      disabled={createShopItemMutation.isPending}
                      data-testid="button-add-selected-items"
                    >
                      <Plus className="h-4 w-4 mr-1" /> Add {selectedTemplateIds.size} Item{selectedTemplateIds.size > 1 ? 's' : ''} to Shop
                    </Button>
                  </div>
                )}
              </div>
            )}
          </div>
        </FloatingPanel>
      )}

      {/* Player Shop Dialog */}
      {shopPin && (
        <FloatingPanel
          open={!!shopPin}
          onClose={() => { setShopPin(null); setHaggleRoll(null); setSellPercentage(shopPin?.defaultSellPercentage ?? 80); setShopCharacterId(''); }}
          title={<span className="text-amber-500"><Store className="inline h-4 w-4 mr-1" />{shopPin.label || 'Shop'}</span>}
          panelKey="player-shop"
          zIndex={floatingZIndicesRef.current['player-shop'] || 10450}
          onBringToFront={() => bringToFront('player-shop')}
          defaultSize={{ width: 440, height: 560 }}
          minWidth={360}
          minHeight={350}
        >
          <div className="flex flex-col h-full" data-testid="player-shop">
            {shopPin.textContent && (
              <div className="px-3 pt-2 pb-2 border-b border-stone-700 bg-stone-800/30">
                <p className="text-sm text-stone-300 whitespace-pre-wrap">{shopPin.textContent}</p>
              </div>
            )}
            {role === 'gm' && (
              <div className="px-3 pt-2 pb-1 border-b border-stone-700 bg-stone-800/50 flex items-center gap-2">
                <select
                  value={shopCharacterId}
                  onChange={(e) => setShopCharacterId(e.target.value)}
                  className="flex-1 bg-stone-800 border border-stone-700 text-stone-200 rounded px-2 py-1 text-xs"
                  data-testid="select-shop-character"
                >
                  <option value="">Select character...</option>
                  {(characters || []).map((c: any) => (
                    <option key={c.id} value={c.id}>{c.name}</option>
                  ))}
                </select>
                <Button
                  size="sm"
                  variant="outline"
                  className="border-stone-600 text-amber-400 hover:text-amber-300 h-7 text-xs shrink-0"
                  onClick={() => {
                    setShopEditingPin(shopPin);
                    setShopEditorTab('inventory');
                    bringToFront('shop-editor');
                  }}
                  data-testid="button-manage-shop"
                >
                  <Settings className="h-3 w-3 mr-1" /> Manage
                </Button>
              </div>
            )}
            {shopCharacterId && (() => {
              const wallet = getCharacterWallet(shopCharacterId);
              const charName = characters?.find((c: any) => c.id === shopCharacterId)?.name || 'Character';
              return (
                <div className="px-3 pt-2 pb-1 border-b border-stone-700 bg-stone-800/50">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-stone-400">{charName}'s Wallet</span>
                    <span className="text-xs text-stone-300">
                      {wallet.items.length === 0
                        ? <span className="text-stone-500">Empty</span>
                        : wallet.items.map(i => <span key={i.name} className="mr-2">{i.quantity} {i.name}</span>)}
                    </span>
                  </div>
                </div>
              );
            })()}

            <div className="flex border-b border-stone-700">
              <button
                onClick={() => setShopTab('buy')}
                className={`flex-1 py-2 text-sm font-medium transition-colors ${shopTab === 'buy' ? 'text-amber-400 border-b-2 border-amber-400' : 'text-stone-400 hover:text-stone-200'}`}
                data-testid="tab-shop-buy"
              >
                <Coins className="inline h-3.5 w-3.5 mr-1" /> Buy
              </button>
              <button
                onClick={() => setShopTab('sell')}
                className={`flex-1 py-2 text-sm font-medium transition-colors ${shopTab === 'sell' ? 'text-amber-400 border-b-2 border-amber-400' : 'text-stone-400 hover:text-stone-200'}`}
                data-testid="tab-shop-sell"
              >
                <Package className="inline h-3.5 w-3.5 mr-1" /> Sell
              </button>
            </div>

            <ScrollArea className="flex-1 p-3">
              {shopTab === 'buy' ? (
                <div className="space-y-2">
                  {shopItems.length === 0 ? (
                    <p className="text-center text-stone-500 text-sm py-4">This shop has no items for sale</p>
                  ) : (
                    shopItems.map((item: any) => {
                      const acceptedValue = getAcceptedValue(shopCharacterId, shopPin.acceptedCurrencies || []);
                      const canAfford = acceptedValue >= item.price;
                      const outOfStock = item.quantity === 0;
                      return (
                        <div key={item.id} className="p-3 bg-stone-800 rounded border border-stone-700" data-testid={`shop-buy-item-${item.id}`}>
                          <div className="flex items-start justify-between gap-2">
                            <div className="flex-1 min-w-0">
                              <p className="text-sm text-stone-200 font-medium">{item.name}</p>
                              {item.description && <p className="text-xs text-stone-400 mt-0.5">{item.description}</p>}
                              <p className="text-xs text-amber-400 mt-1">{item.price}</p>
                              {item.quantity >= 0 && <p className="text-xs text-stone-500">In stock: {item.quantity}</p>}
                            </div>
                            <div className="flex items-center gap-1 shrink-0">
                              <Button
                                size="sm"
                                variant="ghost"
                                className="h-8 w-8 p-0 text-stone-400 hover:text-amber-400"
                                onClick={() => { setViewingShopItem(item); bringToFront('shop-item-detail'); }}
                                title="View item details"
                                data-testid={`button-view-item-${item.id}`}
                              >
                                <Eye className="h-3.5 w-3.5" />
                              </Button>
                              <Button
                                size="sm"
                                className="bg-green-700 hover:bg-green-600 h-8 text-xs"
                                disabled={!canAfford || outOfStock || buyItemMutation.isPending || !shopCharacterId}
                                onClick={() => buyItemMutation.mutate({ pinId: shopPin.id, shopItemId: item.id, characterId: shopCharacterId })}
                                data-testid={`button-buy-${item.id}`}
                              >
                                {buyItemMutation.isPending ? '...' : outOfStock ? 'Sold Out' : !canAfford ? 'Too Expensive' : 'Buy'}
                              </Button>
                            </div>
                          </div>
                        </div>
                      );
                    })
                  )}
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between p-2 bg-stone-800 rounded border border-stone-700">
                    <div>
                      <p className="text-xs text-stone-400">Sell Rate</p>
                      <p className="text-lg font-bold text-amber-400">{sellPercentage}%</p>
                    </div>
                    <div className="text-right">
                      {haggleRoll !== null ? (
                        <p className="text-sm text-stone-300">
                          Rolled: <span className={`font-bold ${haggleRoll === 1 ? 'text-red-400' : haggleRoll === 20 ? 'text-green-400' : 'text-amber-300'}`}>
                            {haggleRoll === 1 ? 'Nat 1!' : haggleRoll === 20 ? 'Nat 20!' : haggleRoll}
                          </span>
                        </p>
                      ) : (
                        <Button
                          size="sm"
                          className="bg-amber-700 hover:bg-amber-600 h-8"
                          onClick={handleHaggleRoll}
                          data-testid="button-haggle-roll"
                        >
                          <Dice1 className="h-3.5 w-3.5 mr-1" /> Haggle (d20+CHA)
                        </Button>
                      )}
                    </div>
                  </div>

                  {(shopPin.acceptedCurrencies || []).length > 0 && (
                    <div className="flex items-center gap-2 p-2 bg-stone-800 rounded border border-stone-700">
                      <Label className="text-xs text-stone-400 shrink-0">Get paid in:</Label>
                      <select
                        value={sellCurrencyName || shopPin.acceptedCurrencies[0]?.name}
                        onChange={(e) => setSellCurrencyName(e.target.value)}
                        className="flex-1 bg-stone-900 border border-stone-700 text-stone-200 rounded px-2 py-1 text-xs"
                        data-testid="select-sell-currency"
                      >
                        {shopPin.acceptedCurrencies.map((c: { name: string; price: number }) => (
                          <option key={c.name} value={c.name}>{c.name} ({c.price}/ea)</option>
                        ))}
                      </select>
                    </div>
                  )}

                  {shopCharacterId && (() => {
                    const sellableItems = (shopCharacterItems || []).filter((i: any) => i.itemType !== 'currency' && !i.isArchived);
                    if (sellableItems.length === 0) {
                      return <p className="text-center text-stone-500 text-sm py-4">No items to sell</p>;
                    }
                    const noCurrencySetUp = (shopPin.acceptedCurrencies || []).length === 0;
                    return (
                      <div className="space-y-2">
                        {sellableItems.map((item: any) => {
                          const isV3Campaign = campaign?.system === 'aa-v3';
                          const durabilityAdj = isV3Campaign
                            ? v3DurabilityAdjustedValue(item.price || 0, item.durability)
                            : null;
                          const itemValue = (isV3Campaign && durabilityAdj) ? durabilityAdj.adjustedValue : (item.price || 0);
                          const sellValue = Math.floor(itemValue * (sellPercentage / 100));
                          const isDurabilityDiscounted = !!(durabilityAdj?.isDiscounted);
                          const chosenCurrency = sellCurrencyName || shopPin.acceptedCurrencies?.[0]?.name;
                          return (
                            <div key={item.id} className="p-3 bg-stone-800 rounded border border-stone-700" data-testid={`shop-sell-item-${item.id}`}>
                              <div className="flex items-start justify-between gap-2">
                                <div className="flex-1 min-w-0">
                                  <p className="text-sm text-stone-200 font-medium">{item.name}</p>
                                  <p className="text-xs text-stone-500">
                                    Base: {item.price || 0}
                                    {isDurabilityDiscounted && (
                                      <span className="text-amber-500 ml-1">(effective: {itemValue})</span>
                                    )}
                                  </p>
                                  <p className="text-xs text-green-400 mt-0.5">Sell for: {sellValue}</p>
                                </div>
                                <Button
                                  size="sm"
                                  className="bg-amber-700 hover:bg-amber-600 h-8 text-xs shrink-0"
                                  disabled={sellPercentage <= 0 || noCurrencySetUp || sellItemMutation.isPending}
                                  onClick={() => sellItemMutation.mutate({ pinId: shopPin.id, characterId: shopCharacterId, itemId: item.id, sellPercentage, currencyName: chosenCurrency })}
                                  data-testid={`button-sell-${item.id}`}
                                >
                                  {sellItemMutation.isPending ? '...' : noCurrencySetUp ? 'Shop has no currency' : sellPercentage <= 0 ? 'Cannot Sell' : 'Sell'}
                                </Button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    );
                  })()}
                </div>
              )}
            </ScrollArea>
          </div>
        </FloatingPanel>
      )}

      {/* Shop Item Detail Viewer */}
      {viewingShopItem && (
        <FloatingPanel
          open={!!viewingShopItem}
          onClose={() => setViewingShopItem(null)}
          title={<span className="text-amber-500"><Package className="inline h-4 w-4 mr-1" />{viewingShopItem.name}</span>}
          panelKey="shop-item-detail"
          zIndex={floatingZIndicesRef.current['shop-item-detail'] || 10500}
          onBringToFront={() => bringToFront('shop-item-detail')}
          defaultSize={{ width: 380, height: 480 }}
          minWidth={300}
          minHeight={250}
        >
          <div className="flex flex-col h-full overflow-y-auto p-4 space-y-3" data-testid="shop-item-detail">
            {viewingShopItem.image && (
              <div className="flex justify-center">
                <img src={viewingShopItem.image} alt={viewingShopItem.name} className="h-24 w-24 rounded-lg object-cover border border-stone-700" />
              </div>
            )}
            <div>
              <h3 className="text-lg font-bold text-stone-100">{viewingShopItem.name}</h3>
              {viewingShopItem.description && <p className="text-sm text-stone-400 mt-1">{viewingShopItem.description}</p>}
            </div>
            <div className="flex items-center gap-3 text-sm">
              <span className="text-amber-400 font-medium">{viewingShopItem.price}</span>
              {viewingShopItem.quantity >= 0 && <span className="text-stone-500">Stock: {viewingShopItem.quantity}</span>}
            </div>
            {(() => {
              const d = (viewingShopItem.itemData || {}) as Record<string, any>;
              const details: { label: string; value: any }[] = [];
              if (d.itemType) details.push({ label: 'Type', value: d.itemType });
              if (viewingShopItem.itemType) details.push({ label: 'Type', value: viewingShopItem.itemType });
              if (d.rarity) details.push({ label: 'Rarity', value: d.rarity });
              if (d.damage) details.push({ label: 'Damage', value: `${d.damage}${d.damageType ? ` (${d.damageType})` : ''}` });
              if (d.range) details.push({ label: 'Range', value: `${d.range} ft` });
              if (d.mod) details.push({ label: 'Modifier', value: `+${d.mod}` });
              if (d.attribute) details.push({ label: 'Attribute', value: d.attribute });
              if (d.armorSlot) details.push({ label: 'Armor Slot', value: d.armorSlot });
              if (d.armorBonus) details.push({ label: 'Armor Bonus', value: `+${d.armorBonus}` });
              if (d.damageReduction) details.push({ label: 'Damage Reduction', value: `${d.damageReduction}${d.damageReductionType ? ` (${d.damageReductionType})` : ''}` });
              if (d.durability) details.push({ label: 'Durability', value: `${d.durability}/${d.maxDurability ?? 10}` });
              if (d.itemWeight) details.push({ label: 'Weight', value: d.itemWeight });
              if (d.size) details.push({ label: 'Size', value: d.size });
              if (d.isHeavy) details.push({ label: 'Heavy', value: 'Yes' });
              if (d.isContainer) details.push({ label: 'Container', value: `Capacity: ${d.carryCapacity || 0}` });
              if (d.isDamaging) details.push({ label: 'Damaging', value: 'Yes' });
              if (d.isDetonatable) details.push({ label: 'Detonatable', value: `${d.detonateAoeShape || 'sphere'} (${d.detonateAoeRange || 15} ft)` });
              if (d.grantsDcBonus) details.push({ label: 'DC Bonus', value: `+${d.dcBonusValue || 0}` });
              if (d.rationServings) details.push({ label: 'Ration Servings', value: d.rationServings });
              const uniqueDetails = details.filter((detail, index, self) => 
                self.findIndex(d => d.label === detail.label) === index
              );
              if (uniqueDetails.length === 0) return <p className="text-xs text-stone-500 italic">No additional item details available.</p>;
              return (
                <div className="space-y-1.5 border-t border-stone-700 pt-3">
                  <p className="text-xs font-bold text-stone-400 uppercase tracking-wider">Item Details</p>
                  {uniqueDetails.map((detail, i) => (
                    <div key={i} className="flex justify-between text-sm">
                      <span className="text-stone-400">{detail.label}</span>
                      <span className="text-stone-200 capitalize">{detail.value}</span>
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        </FloatingPanel>
      )}

      {/* Floating Notes Editors - one independent window per open note, not
          one shared slot the next note opened would replace. */}
      {!spectatorMode && effectiveCampaignId && floatingNoteIds.map((noteId, index) => (
        <FloatingNotesEditor
          key={noteId}
          campaignId={effectiveCampaignId}
          initialNoteId={noteId}
          isGm={role === 'gm'}
          onClose={() => closeFloatingNote(noteId)}
          campaignMembers={(members as any[] || [])
            .filter((m: any) => m.userId !== user?.id)
            .map((m: any) => ({ id: m.id, userId: m.userId, username: m.username }))}
          onViewCharacter={(character) => {
            if (character) {
              setCharacterSheetDefaultTab("overview");
              openCharacterSheet(character);
            }
          }}
          panelKey={`notes-${noteId}`}
          zIndex={floatingZIndicesRef.current[`notes-${noteId}`] || (10500 + index)}
          onBringToFront={() => bringToFront(`notes-${noteId}`)}
          defaultPosition={{ x: 120 + (index * 30), y: 40 + (index * 30) }}
          // A character sheet's own default height is small (480/491px) too -
          // what actually makes it look big on screen is `fitContent`
          // (FloatingPanel prop, see its own usage below) growing the panel to
          // match its real rendered content, up to window.innerHeight - 24.
          // Notes can't use fitContent themselves (a note's content length is
          // unbounded, unlike a sheet's fairly fixed per-tab field set - it'd
          // balloon for a long note and shrink to nothing for a short one), so
          // this targets that same ceiling directly instead, since that's
          // what a real, content-filled sheet almost always locks at anyway.
          defaultSize={{ width: sheetPanelWidth(), height: window.innerHeight - 24 }}
        />
      ))}

      {/* Floating Timelines - the sidebar's right-click menu opens this
          directly since navOnly has no tab bar to host it inline anymore. */}
      {!spectatorMode && timelinesFloatingOpen && effectiveCampaignId && (
        <FloatingPanel
          open={true}
          onClose={() => setTimelinesFloatingOpen(false)}
          title={<span className="text-amber-500">Timelines</span>}
          defaultSize={{ width: 700, height: 500 }}
          minWidth={400}
          minHeight={300}
          panelKey="timelines"
          zIndex={floatingZIndicesRef.current['timelines'] || 10500}
          onBringToFront={() => bringToFront('timelines')}
        >
          <div className="h-full overflow-hidden" data-testid="floating-timelines-panel">
            <TimelinePanel
              campaignId={effectiveCampaignId}
              isGm={role === 'gm'}
              campaignMembers={members as any[] || []}
            />
          </div>
        </FloatingPanel>
      )}

      {/* Mobile full-screen Notes: browse (navOnly) until a note is tapped,
          then that note fills the screen (contentOnly) - its own close
          button steps back to the browse list; the dialog's own close exits
          notes mode entirely. */}
      {!spectatorMode && isMobile && mobileNotesNav && effectiveCampaignId && (
        <Dialog open={true} onOpenChange={(open) => { if (!open) setMobileNotesNav(null); }}>
          <DialogContent className="w-full h-full max-w-full max-h-full bg-stone-900 border-stone-700 text-stone-200 p-0 rounded-none flex flex-col">
            <CampaignNotesPanel
              campaignId={effectiveCampaignId}
              isOpen={true}
              isGm={role === 'gm'}
              campaignMembers={(members as any[] || [])
                .filter((m: any) => m.userId !== user?.id)
                .map((m: any) => ({ id: m.id, userId: m.userId, username: m.username }))}
              onViewCharacter={(character) => {
                if (character) {
                  setCharacterSheetDefaultTab("overview");
                  openCharacterSheet(character);
                }
              }}
              navOnly={!mobileNotesNav.noteId}
              contentOnly={!!mobileNotesNav.noteId}
              initialNoteId={mobileNotesNav.noteId || undefined}
              onOpenFloatingNote={(noteId) => setMobileNotesNav({ noteId })}
              onClose={() => setMobileNotesNav(mobileNotesNav.noteId ? { noteId: null } : null)}
            />
          </DialogContent>
        </Dialog>
      )}

      {/* Global Search (Alt+L) */}
      {!spectatorMode && effectiveCampaignId && (
        <GlobalSearch
          open={globalSearchOpen}
          onClose={() => setGlobalSearchOpen(false)}
          campaignId={effectiveCampaignId}
          campaignSystem={(campaign as any)?.system}
          onSelectNote={(noteId, _title, _type) => {
            if (isAAV2) {
              openFloatingNote(noteId);
            } else {
              // Reset first to force prop change even if same noteId is reselected
              sidePanelNoteOpenCounterRef.current += 1;
              setSidePanelInitialNoteId(null);
              setTimeout(() => setSidePanelInitialNoteId(noteId), 0);
              setActiveSidePanel('notes');
              setSidePanelMinimized(false);
            }
          }}
          onSelectEntity={() => {
            // Wiki/article search results are unreachable now that worldId is
            // no longer passed to GlobalSearch (Canvas Realms removed) - this
            // is kept only to satisfy GlobalSearch's required prop.
          }}
          onSelectCharacter={(char) => {
            openCharacterSheet(char);
          }}
          onSelectItem={(item) => {
            setSearchPreviewItems((prev) => {
              if (prev.some((p) => p.id === item.id)) return prev;
              return [...prev, item];
            });
          }}
          onSelectSpell={(spell) => {
            setSearchPreviewSpells((prev) => {
              if (prev.some((p) => p.id === spell.id)) return prev;
              return [...prev, spell];
            });
          }}
        />
      )}

      {/* Search-opened Item preview panels */}
      {searchPreviewItems.map((item, idx) => (
        <SearchPreviewPanel
          key={`search-item-${item.id}`}
          panelKey={`search-item-${item.id}`}
          title={item.name || 'Item'}
          imageUrl={item.imageUrl || item.image || undefined}
          subtitle={item.itemType || 'Item'}
          description={item.description}
          fields={[
            { label: 'Type', value: item.itemType },
            { label: 'Rarity', value: item.rarity },
            { label: 'Weight', value: item.weight },
            { label: 'Value', value: item.value },
            { label: 'Damage', value: item.damage },
            { label: (campaignSystemSlug === 'aa-v2' || campaignSystemSlug === 'aa-v3') ? 'Effect Type' : 'Damage Type', value: item.damageType },
            { label: 'Range', value: item.range },
          ]}
          defaultPosition={{ x: 100 + idx * 30, y: 120 + idx * 30 }}
          zIndex={floatingZIndicesRef.current[`search-item-${item.id}`] || 10600}
          onBringToFront={() => bringToFront(`search-item-${item.id}`)}
          onClose={() => setSearchPreviewItems((prev) => prev.filter((p) => p.id !== item.id))}
        />
      ))}

      {/* Search-opened Spell preview panels */}
      {searchPreviewSpells.map((spell, idx) => (
        <SearchPreviewPanel
          key={`search-spell-${spell.id}`}
          panelKey={`search-spell-${spell.id}`}
          title={spell.name || 'Spell'}
          imageUrl={spell.imageUrl || spell.image || undefined}
          subtitle={spell.spellType || 'Spell'}
          description={spell.description}
          fields={[
            { label: 'School', value: spell.school || spell.spellType },
            { label: 'Range', value: spell.range },
            { label: 'Cost', value: spell.cost ?? spell.manaCost ?? spell.energyCost },
            { label: 'Cast Time', value: spell.castTime },
            { label: 'Duration', value: spell.duration },
            { label: 'Damage', value: spell.damage },
            { label: (campaignSystemSlug === 'aa-v2' || campaignSystemSlug === 'aa-v3') ? 'Effect Type' : 'Damage Type', value: spell.damageType },
            { label: 'Attribute', value: spell.attribute },
          ]}
          defaultPosition={{ x: 140 + idx * 30, y: 160 + idx * 30 }}
          zIndex={floatingZIndicesRef.current[`search-spell-${spell.id}`] || 10600}
          onBringToFront={() => bringToFront(`search-spell-${spell.id}`)}
          onClose={() => setSearchPreviewSpells((prev) => prev.filter((p) => p.id !== spell.id))}
        />
      ))}

      {/* Campaign Species Sheet (GM Only) */}
      {role === 'gm' && (
        <Sheet open={campaignSpeciesOpen} onOpenChange={setCampaignSpeciesOpen}>
          <SheetContent className="bg-stone-900 border-stone-700 text-stone-200 w-full sm:max-w-md overflow-y-auto custom-scrollbar">
            <SheetHeader>
              <SheetTitle className="text-amber-500 font-display text-xl sm:text-2xl">Campaign Species</SheetTitle>
            </SheetHeader>
            
            <ScrollArea className="h-[calc(100dvh-100px)] pr-4">
              <div className="mt-6 space-y-6">
                <p className="text-stone-400 text-sm">
                  Create custom species for this campaign. Players can select these species when creating characters.
                </p>

                <Button
                  onClick={() => {
                    setEditingSpecies(null);
                    setSpeciesFormOpen(true);
                  }}
                  className="w-full bg-amber-700 hover:bg-amber-600"
                  data-testid="button-create-species"
                >
                  <Plus className="mr-2 h-4 w-4" /> Create Species
                </Button>

                <div className="space-y-3">
                  {campaignSpeciesList.length > 0 ? (
                    campaignSpeciesList.map((species: CampaignSpecies) => (
                      <div
                        key={species.id}
                        className="p-4 bg-stone-800 rounded-lg border border-stone-700"
                      >
                        <div className="flex items-center justify-between">
                          <div className="flex items-center gap-3">
                            {species.defaultImage ? (
                              <img 
                                src={species.defaultImage} 
                                alt={species.name} 
                                className="w-10 h-10 rounded-full object-cover border border-stone-600"
                              />
                            ) : (
                              <div className="w-10 h-10 rounded-full bg-stone-700 flex items-center justify-center">
                                <Dna className="h-5 w-5 text-stone-500" />
                              </div>
                            )}
                            <div>
                              <h3 className="font-bold text-stone-100">{species.name}</h3>
                              <p className="text-xs text-stone-400">
                                HP: {species.startingMaxHp} | Speed: {species.speed}ft | {species.size}
                              </p>
                            </div>
                          </div>
                          <div className="flex gap-1">
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => {
                                setEditingSpecies(species);
                                setSpeciesFormOpen(true);
                              }}
                              className="h-8 w-8 text-stone-400 hover:text-white"
                              data-testid={`button-edit-species-${species.id}`}
                            >
                              <Edit2 className="h-4 w-4" />
                            </Button>
                            <Button
                              variant="ghost"
                              size="icon"
                              onClick={() => setDeletingSpecies(species)}
                              className="h-8 w-8 text-red-400 hover:text-red-300"
                              data-testid={`button-delete-species-${species.id}`}
                            >
                              <Trash2 className="h-4 w-4" />
                            </Button>
                          </div>
                        </div>
                        {species.description && (
                          <p className="mt-2 text-sm text-stone-400 line-clamp-2">
                            {species.description}
                          </p>
                        )}
                      </div>
                    ))
                  ) : (
                    <div className="text-center py-8 text-stone-500">
                      <Dna className="h-12 w-12 mx-auto mb-2 opacity-50" />
                      <p>No campaign species yet</p>
                      <p className="text-xs mt-1">Create species unique to your campaign</p>
                    </div>
                  )}
                </div>
              </div>
            </ScrollArea>
          </SheetContent>
        </Sheet>
      )}

      {/* Campaign Species Form Dialog */}
      {role === 'gm' && (
        <CampaignSpeciesFormDialog
          open={speciesFormOpen}
          onOpenChange={setSpeciesFormOpen}
          onSave={(data) => {
            if (editingSpecies) {
              updateCampaignSpeciesMutation.mutate({ id: editingSpecies.id, data });
            } else {
              createCampaignSpeciesMutation.mutate(data);
            }
          }}
          initialData={editingSpecies}
          isLoading={createCampaignSpeciesMutation.isPending || updateCampaignSpeciesMutation.isPending}
          featTrees={featTrees}
          campaignSystem={campaignSystemSlug}
        />
      )}

      {/* Delete Species Confirmation */}
      <AlertDialog open={!!deletingSpecies} onOpenChange={(open) => !open && setDeletingSpecies(null)}>
        <AlertDialogContent className="bg-stone-900 border-stone-700">
          <AlertDialogHeader>
            <AlertDialogTitle className="text-red-400">Delete Species</AlertDialogTitle>
            <AlertDialogDescription className="text-stone-400">
              Are you sure you want to delete "{deletingSpecies?.name}"? This action cannot be undone.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel className="bg-stone-800 border-stone-700 text-stone-200 hover:bg-stone-700">
              Cancel
            </AlertDialogCancel>
            <AlertDialogAction
              onClick={() => deletingSpecies && deleteCampaignSpeciesMutation.mutate(deletingSpecies.id)}
              className="bg-red-900 hover:bg-red-800 text-white"
              disabled={deleteCampaignSpeciesMutation.isPending}
            >
              {deleteCampaignSpeciesMutation.isPending ? "Deleting..." : "Delete"}
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Add Token Dialog */}
      {role === 'gm' && (
        <Dialog open={addTokenDialogOpen} onOpenChange={setAddTokenDialogOpen}>
          <DialogContent className="bg-stone-950 border-stone-800 text-stone-200 max-w-md max-h-[80vh] overflow-y-auto">
            <DialogHeader>
              <DialogTitle className="text-amber-500 font-display text-xl">Add Token to Battlemap</DialogTitle>
              <DialogDescription className="text-stone-400">
                Select a character to place on the battlemap
              </DialogDescription>
            </DialogHeader>
            
            <div className="space-y-2 mt-4">
              {characters && (characters as any[]).length > 0 ? (
                (characters as any[]).map((char: any) => (
                  <div
                    key={char.id}
                    className="flex items-center gap-3 p-3 bg-stone-900 border border-stone-800 rounded-lg hover:border-amber-600/50 cursor-pointer transition-colors"
                    onClick={() => {
                      handleAddCharacterToken(char);
                      setAddTokenDialogOpen(false);
                    }}
                    data-testid={`select-character-token-${char.id}`}
                  >
                    {/* Character Portrait */}
                    <div className="w-12 h-12 rounded-full overflow-hidden border-2 border-stone-700 flex-shrink-0">
                      {char.portrait ? (
                        <img src={char.portrait} alt={char.name} className="w-full h-full object-cover" />
                      ) : (
                        <div className="w-full h-full bg-stone-800 flex items-center justify-center">
                          <Users className="h-6 w-6 text-stone-600" />
                        </div>
                      )}
                    </div>
                    
                    {/* Character Info */}
                    <div className="flex-1 min-w-0">
                      <div className="font-bold text-stone-100 truncate">{char.name}</div>
                      <div className="text-xs text-stone-400">
                        {char.race} {char.class} • Level {char.level || 1}
                      </div>
                    </div>
                    
                    {/* HP Display */}
                    <div className="text-right flex-shrink-0">
                      <div className="text-sm font-bold text-red-400">
                        {char.currentHp ?? char.maxHp ?? 10}/{char.maxHp ?? 10}
                      </div>
                      <div className="text-xs text-stone-500">HP</div>
                    </div>
                  </div>
                ))
              ) : (
                <div className="text-center py-8 text-stone-500">
                  <Users className="h-12 w-12 mx-auto mb-2 opacity-50" />
                  <p>No characters in this campaign</p>
                  <p className="text-xs mt-1">Create characters first to add them as tokens</p>
                </div>
              )}
            </div>
            
            <div className="mt-4 pt-4 border-t border-stone-800">
              <Button
                variant="outline"
                className="w-full bg-stone-800 border-stone-700 hover:bg-stone-700"
                onClick={() => setAddTokenDialogOpen(false)}
                data-testid="button-cancel-add-token"
              >
                Cancel
              </Button>
            </div>
          </DialogContent>
        </Dialog>
      )}

      {placingCharacterId && (
        <div className="fixed top-16 left-1/2 -translate-x-1/2 z-[60] bg-amber-900/90 border border-amber-600 rounded-lg px-4 py-2 text-amber-200 text-sm flex items-center gap-3 shadow-xl backdrop-blur-sm">
          <span>Click on the map to place token</span>
          <button onClick={() => setPlacingCharacterId(null)} className="text-amber-400 hover:text-amber-200">
            <X className="h-4 w-4" />
          </button>
        </div>
      )}

      {/* Game View - Always visible for all campaign members */}
      <div 
        className="flex flex-col h-full w-full"
      >
        
        {/* Map Area - Takes full space, but HUD overlays it */}
        <div ref={battlemapContainerRef} className="relative flex-grow w-full bg-stone-900 z-0 overflow-hidden" style={{ contain: 'layout paint style', isolation: 'isolate' }}
          onDragOver={(e) => {
            if (e.dataTransfer.types.includes('application/sandbox-actor')) {
              e.preventDefault();
              e.dataTransfer.dropEffect = 'copy';
            }
          }}
          onDrop={(e) => {
            const actorData = e.dataTransfer.getData('application/sandbox-actor');
            if (actorData && isSandbox) {
              e.preventDefault();
              try {
                const actor = JSON.parse(actorData);
                const rect = e.currentTarget.getBoundingClientRect();
                const screenX = e.clientX - rect.left;
                const screenY = e.clientY - rect.top;
                const worldX = currentView.x + (screenX - rect.width / 2) / currentView.zoom;
                const worldY = currentView.y + (screenY - rect.height / 2) / currentView.zoom;
                createTokenMutation.mutate({
                  type: 'npc',
                  x: Math.round(worldX),
                  y: Math.round(worldY),
                  image: goblinToken,
                  label: actor.name,
                });
              } catch (err) {
                console.error('Failed to handle actor drop:', err);
              }
            }
          }}
        >
           {/* Return to Active Scene banner - shown when viewing a pin-linked scene */}
           {playerViewingSceneId && role === 'player' && (
             <div className="absolute top-3 left-1/2 -translate-x-1/2 z-50 bg-blue-600/90 backdrop-blur text-white px-4 py-2 rounded-lg shadow-lg flex items-center gap-3" data-testid="return-active-scene-banner">
               <span className="text-sm font-medium">Viewing linked scene: {activeScene?.name || 'Scene'}</span>
               <button
                 onClick={() => setPlayerViewingSceneId(null)}
                 className="px-3 py-1 bg-white/20 hover:bg-white/30 rounded text-sm font-medium transition-colors"
                 data-testid="return-active-scene-btn"
               >
                 Return to Active Scene
               </button>
             </div>
           )}
           <BattleMap
             renderTokenOverlay={isAgnostic ? (token: any, tokenSize: number) => <AgTokenOverlay noteId={token.agnosticNoteId} tokenSize={tokenSize} /> : undefined}
             tokens={tokens}
             onMoveToken={spectatorMode ? () => {} : handleMoveToken}
             tokenMovePathsRef={tokenMovePathsRef}
             onTokenClick={spectatorMode ? undefined : handleTokenClick}
             onTokenDoubleClick={spectatorMode ? undefined : handleTokenDoubleClick}
             onTokenTripleClick={spectatorMode ? undefined : handleTokenTripleClick}
             onDeleteToken={spectatorMode ? undefined : handleDeleteToken}
             role={role} 
             gridSize={activeScene?.gridSize || 50}
             backgroundImage={currentMap}
             scene={activeScene}
             onViewChange={spectatorMode ? undefined : handleBattleMapViewChange}
             characters={characters as any[]}
             allSpecies={memoizedAllSpecies}
             selectionMode={spectatorMode ? 'normal' : selectionMode}
             targetedTokenId={targetedTokenId}
             selectedTokenId={selectedTokenId}
             aoeTargetState={spectatorMode ? createInitialAoeState() : aoeTargetState}
             onAoeMouseMove={spectatorMode ? undefined : updateAoeCenter}
             onAoeClick={spectatorMode ? undefined : handleAoeClick}
             rulerActive={!spectatorMode && selectionMode === 'ruler'}
             rulerMarkers={[...myRulerMarkers, ...Array.from(otherRulerMarkers.values()).flat()]}
             rulerPreviewMarker={!spectatorMode && selectionMode === 'ruler' && rulerPreview ? buildRulerMarker(rulerShape, rulerPreview.x, rulerPreview.y) : null}
             onRulerPreview={spectatorMode ? undefined : handleRulerPreview}
             onRulerCommit={spectatorMode ? undefined : handleRulerCommit}
             otherPlayersAoe={otherPlayersAoe}
             myPermissions={myPermissions}
             tokenActiveEffects={tokenActiveEffectsQuery.data}
             allTokenEffects={tokenEffectsQuery.data}
             onApplyEffect={spectatorMode ? undefined : handleApplyEffect}
             onRemoveEffect={spectatorMode ? undefined : handleRemoveEffect}
             onToggleInvisibility={spectatorMode ? undefined : handleToggleInvisibility}
             onSetTokenElevation={spectatorMode ? undefined : handleSetTokenElevation}
             onUpdateSceneLevels={spectatorMode ? undefined : handleUpdateSceneLevels}
             levelsPanelToggleRef={levelsPanelToggleRef}
             elevationStepRef={elevationStepRef}
             currentTurnCharacterId={currentTurnCharacterId}
             otherPlayersTargeting={otherPlayersTargeting}
             activeBeacons={activeBeacons}
             onBeacon={spectatorMode ? undefined : handleBeacon}
             otherPlayersViewports={otherPlayersViewports}
             thrownItems={thrownItems}
             onRefetchThrownItems={handleRefetchThrownItems}
             onDeleteThrownItem={async (thrownItemId) => {
               try {
                 await api.deleteThrownItem(thrownItemId);
                 queryClient.invalidateQueries({ queryKey: ['thrown-items', activeScene?.id] });
               } catch (err) {
                 console.error('Failed to delete thrown item:', err);
               }
             }}
             detonatableGridTarget={detonatableGridTarget}
             onGridTargetClick={handleGridTargetClick}
             notesPanelOpen={sidePanelOpen}
             notesPanelWidth={effectivePanelWidth}
             
             inCombat={initiativeData?.inCombat ?? false}
             fogToolActive={fogToolActive}
             onFogToolActiveChange={setFogToolActive}
             onDropCharacterOnMap={handleDropCharacterOnMap}
             onMapClickToPlace={handleMapClickToPlace}
             placingCharacterId={placingCharacterId}
             currentUserId={user?.id || null}
             assignedCharacterId={character?.id || null}
             onTokenLongPress={setLongPressedToken}
             gridCalibrationMode={gridCalibrationMode}
             onGridCalibrationConfirm={(newSize, offsetX, offsetY) => {
               updateSceneMutation.mutate({ gridSize: newSize, gridOffsetX: offsetX, gridOffsetY: offsetY } as any);
               setGridCalibrationMode(false);
             }}
             onGridCalibrationCancel={() => setGridCalibrationMode(false)}
             cameraTarget={cameraTarget}
             onCameraTargetReached={handleCameraTargetReached}
             lockView={spectatorMode && spectatorFollow}
             smoothCamera={spectatorMode && spectatorFollow}
             mapPins={mapPins}
             pinPlaceMode={pinPlaceMode}
             pinMoveMode={pinMoveMode}
             onPinClick={(pinAction: any) => {
               if (pinAction.type === 'scene_link' && pinAction.targetSceneId) {
                 if (role === 'gm') {
                   setGmViewingSceneId(pinAction.targetSceneId);
                 } else {
                   setPlayerViewingSceneId(pinAction.targetSceneId);
                 }
               }
               if (pinAction.type === 'shop' && pinAction.pin) {
                 setShopPin(pinAction.pin);
                 setShopTab('buy');
                 setHaggleRoll(null);
                 setSellPercentage(pinAction.pin.defaultSellPercentage ?? 80);
                 if (role === 'gm') {
                   const gmChar = inspectedChar || character;
                   if (gmChar?.id) setShopCharacterId(gmChar.id);
                 } else if (character?.id) {
                   setShopCharacterId(character.id);
                 }
                 bringToFront('player-shop');
               }
             }}
             onPinPlaced={(x: number, y: number) => {
               if (editingPin) {
                 updatePinMutation.mutate({ pinId: editingPin.id, data: { x, y } });
                 setPinFormData(prev => ({ ...prev, x, y }));
                 setShowPinForm(true);
                 setPinPlaceMode(false);
                 toast({ title: 'Pin repositioned' });
               } else {
                 setPinFormData(prev => ({ ...prev, x, y, label: '', color: '#f59e0b', icon: 'pin', pinType: 'text_reveal', textContent: '', targetSceneId: '', isShop: false }));
                 setEditingPin(null);
                 setShowPinForm(true);
                 setPinPlaceMode(false);
               }
             }}
             onPinDragEnd={(pinId: string, x: number, y: number) => {
               updatePinMutation.mutate({ pinId, data: { x, y }, silent: true });
               if (editingPin?.id === pinId) {
                 setPinFormData(prev => ({ ...prev, x, y }));
               }
             }}
             pinSnapToGrid={pinSnapToGrid}
             campaignSystem={(campaign as any)?.system}
             selectionToolsTop={selectionToolsTop}
             onLeftToolbarBottomChange={setLeftToolbarBottom}
             tutorialForceOpenHoldMenu={tutorialForcedHoldMenu}
           />
           
           {/* Battlemap Dice Overlay for 3D dice rolling */}
           <BattlemapDiceOverlay />
           
           {!spectatorMode && (
             <SelectionModeButtons
               selectionMode={selectionMode}
               onModeChange={handleModeChange}
               character={role === 'gm' ? inspectedChar : character}
               notesPanelOpen={sidePanelOpen}
               notesPanelWidth={effectivePanelWidth}
               rulerShape={rulerShape}
               onRulerShapeChange={setRulerShape}
               campaignSystem={(campaign as any)?.system}
               topOffset={selectionToolsTop}
             />
           )}
           
           {aoeTargetState.active && aoeTargetState.spell && (() => {
             return (
               <div 
                 className="fixed z-[10800] pointer-events-auto left-1/2 -translate-x-1/2 top-14"
                 data-testid="aoe-control-panel"
               >
                 <div className="flex items-center gap-2">
                   <Button
                     size="sm"
                     disabled={!aoeTargetState.locked}
                     onClick={() => {
                       setAoeTargetState(prev => ({ ...prev, confirmed: true }));
                       setTimeout(() => {
                         exitAoeMode();
                       }, 500);
                     }}
                     className="h-9 w-9 p-0 rounded-full bg-green-700 hover:bg-green-600 text-white shadow-lg disabled:opacity-40 disabled:cursor-not-allowed"
                     data-testid="button-confirm-aoe"
                   >
                     <Check className="h-5 w-5" />
                   </Button>
                   <Button
                     size="sm"
                     onClick={exitAoeMode}
                     className="h-9 w-9 p-0 rounded-full bg-red-700 hover:bg-red-600 text-white shadow-lg"
                     data-testid="button-deny-aoe"
                   >
                     <X className="h-5 w-5" />
                   </Button>
                 </div>
               </div>
             );
           })()}

           {/* Ruler settings: a flyout beside the ruler button.

               This was a wide bar pinned to the top centre of the screen,
               which on a phone landed under the pinned roster and ran off
               both edges, and the shape buttons were a separate stack that
               pushed the left toolbar 200px down the screen. Both are one
               narrow column here, hanging off the ruler button itself, in
               the order you use them: pick the shape, set its size, then
               snap and clear. Nothing else on screen moves when it opens. */}
           {!spectatorMode && selectionMode === 'ruler' && (
             <div
               className="fixed z-[10800] pointer-events-auto"
               style={{ left: '64px', top: `${selectionToolsTop + 48}px` }}
               data-testid="ruler-control-panel"
             >
               <div className="chrome-frame chrome-frame-lg w-[172px] flex flex-col gap-2 bg-stone-900/95 border rounded-lg p-2 shadow-xl backdrop-blur-sm">
                 <div className="grid grid-cols-4 gap-1">
                   {([
                     { shape: 'cone' as RulerShape, Icon: Triangle, label: 'Cone' },
                     { shape: 'line' as RulerShape, Icon: Minus, label: 'Line' },
                     { shape: 'square' as RulerShape, Icon: Square, label: 'Square' },
                     { shape: 'circle' as RulerShape, Icon: Circle, label: 'Circle' },
                   ]).map(({ shape, Icon, label }) => (
                     <button
                       key={shape}
                       onClick={() => setRulerShape(shape)}
                       style={{ touchAction: 'manipulation' }}
                       className={`chrome-frame h-9 rounded border-2 flex items-center justify-center transition-colors ${
                         rulerShape === shape
                           ? 'bg-stone-700 border-amber-500 text-amber-400'
                           : 'bg-stone-800/80 border-stone-600 text-stone-400'
                       }`}
                       aria-label={`${label} shape`}
                       title={label}
                       data-testid={`ruler-shape-${shape}`}
                     >
                       <Icon className="h-4 w-4" />
                     </button>
                   ))}
                 </div>

                 {(rulerShape === 'cone'
                   ? [
                       { key: 'coneLength', label: 'Length', testId: 'ruler-input-cone-length' },
                       { key: 'coneArc', label: 'Arc', testId: 'ruler-input-cone-arc' },
                     ]
                   : rulerShape === 'line'
                   ? [
                       { key: 'lineLength', label: 'Length', testId: 'ruler-input-line-length' },
                       { key: 'lineWidth', label: 'Width', testId: 'ruler-input-line-width' },
                     ]
                   : rulerShape === 'square'
                   ? [{ key: 'squareSide', label: 'Side', testId: 'ruler-input-square-side' }]
                   : [{ key: 'circleRadius', label: 'Diameter', testId: 'ruler-input-circle-radius' }]
                 ).map(({ key, label, testId }) => (
                   <label key={key} className="flex items-center justify-between gap-2 text-[11px] text-stone-300">
                     <span className="shrink-0">{label}</span>
                     <span className="flex items-center gap-1">
                       <RulerInput
                         min={0}
                         step={5}
                         value={(rulerDims as any)[key]}
                         onChange={(v) => setRulerDims(d => ({ ...d, [key]: v }))}
                         className="w-14 h-8 bg-stone-800 border border-stone-600 rounded px-1.5 text-stone-100 text-xs text-center"
                         data-testid={testId}
                       />
                       <span className="text-stone-500">ft</span>
                     </span>
                   </label>
                 ))}

                 <div className="flex items-center gap-1">
                   <Button
                     size="sm"
                     variant="outline"
                     onClick={() => setRulerSnapToGrid(v => !v)}
                     className={`h-8 w-8 p-0 shrink-0 ${rulerSnapToGrid ? 'text-amber-300 border-amber-600/60' : 'text-stone-400 border-stone-600'}`}
                     title={rulerSnapToGrid ? "Snap to Grid: on" : "Snap to Grid: off"}
                     data-testid="button-ruler-snap-to-grid"
                   >
                     <Grid3X3 className="h-3.5 w-3.5" />
                   </Button>
                   <Button
                     size="sm"
                     variant="outline"
                     onClick={clearMyRulerMarkers}
                     className="h-8 flex-1 text-[11px] px-1 border-stone-600 text-stone-200"
                     data-testid="button-ruler-clear"
                   >
                     Clear
                   </Button>
                   {role === 'gm' && (
                     <Button
                       size="sm"
                       onClick={clearAllRulerMarkers}
                       className="h-8 flex-1 text-[11px] px-1 bg-red-800 hover:bg-red-700 text-white"
                       data-testid="button-ruler-clear-all"
                     >
                       All
                     </Button>
                   )}
                 </div>
               </div>
             </div>
           )}


           {!spectatorMode && !isSandbox && (role === 'gm' ? (inspectedChar || (character?.id ? character : null)) : character) && (
             <BattleMapHotbars
               statsOnly={isAAV3 || isCA || isSwampy}
               onOpenCharacterSheet={() => {
                 const sheetChar = role === 'gm'
                   ? (inspectedChar || (character?.id ? character : null) || (characters as any[] || []).find((c: any) => c.id))
                   : character;
                 if (!sheetChar?.id) return;
                 setCharacterSheetDefaultTab("overview");
                 openCharacterSheet(sheetChar);
               }}
               onUpdateCharacter={(updates: any) => {
                 const sheetChar = role === 'gm'
                   ? (inspectedChar || (character?.id ? character : null) || (characters as any[] || []).find((c: any) => c.id))
                   : character;
                 if (!sheetChar?.id) return;
                 handleUpdateCharacterById(sheetChar.id, updates);
               }}
               character={role === 'gm' ? (inspectedChar || (character?.id ? character : null)) : character}
               tokens={tokens}
               targetedTokenId={targetedTokenId}
               characters={characters as any[]}
               gridSize={activeScene?.gridSize || 50}
               onEnterAoeMode={enterAoeMode}
               aoeTargetState={aoeTargetState}
               sceneId={activeScene?.id}
               thrownItems={thrownItems}
               onRefetchThrownItems={() => queryClient.invalidateQueries({ queryKey: ['thrown-items', activeScene?.id] })}
               onEnterDetonatableAoeMode={(item, casterToken) => {
                 setAoeTargetState({
                   active: true,
                   spell: null,
                   detonatableItem: item,
                   casterTokenId: casterToken?.id || casterToken,
                   center: { x: casterToken?.x || 0, y: casterToken?.y || 0 },
                   locked: false,
                 });
               }}
               detonatableGridTarget={detonatableGridTarget}
               onClearDetonatableGridTarget={() => setDetonatableGridTarget(null)}
               onRequestSaveRoll={handleRequestSaveRoll}
               onClearTarget={() => {
                 setTargetedTokenId(null);
                 if (effectiveCampaignId) {
                   gameWs.clearTokenTargeting();
                 }
               }}
               campaignMembers={members as any[]}
               currentUserId={user?.id}
               campaignSystem={campaign?.system}
             />
           )}
          

        </div>
      </div>

      {/* Character Sheet - Dialog on mobile (single), FloatingPanel on desktop (multiple) */}
      {!spectatorMode && !isSandbox && (isMobile ? (
        <Dialog open={openCharacterSheets.length > 0} onOpenChange={(open) => { if (!open) { setOpenCharacterSheets([]); setMobileNotesFor(null); } }}>
          <DialogContent className="w-full h-full max-w-full max-h-full bg-stone-900 border-stone-700 text-stone-200 p-0 rounded-none flex flex-col">
            <DialogHeader className="p-4 pb-0 shrink-0">
              <div className="flex items-center gap-2 pr-8">
                {/* On mobile the notes REPLACE the sheet, so the sheet's own
                    Notes button is off screen and there was no way back at
                    all. This is it. */}
                {mobileNotesFor && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-7 px-2 shrink-0"
                    onClick={() => setMobileNotesFor(null)}
                    data-testid="button-mobile-notes-back"
                  >
                    <ChevronLeft className="h-4 w-4 mr-1" />
                    Sheet
                  </Button>
                )}
                <DialogTitle className="text-lg font-display truncate" style={{ color: 'var(--ca-gilt-bright)' }}>
                  {mobileNotesFor ? `${openCharacterSheets[0]?.name}, Notes` : openCharacterSheets[0]?.name}
                </DialogTitle>
              </div>
            </DialogHeader>
            {openCharacterSheets[0] && mobileNotesFor ? (
              <div className="flex-1 min-h-0 overflow-hidden">
                <CampaignNotesPanel
                  campaignId={effectiveCampaignId || ''}
                  onClose={() => setMobileNotesFor(null)}
                  isOpen={true}
                  isGm={role === 'gm'}
                  campaignMembers={members as any[] || []}
                  initialNoteId={mobileNotesFor.noteId}
                  hideCloseButton={true}
                  contentOnly={true}
                />
              </div>
            ) : openCharacterSheets[0] && (
              <CharacterSheet
                character={openCharacterSheets[0]}
                isGM={role === 'gm'}
                isOwner={
                  openCharacterSheets[0].userId === user?.id ||
                  myPermissions?.permissions?.[openCharacterSheets[0].id] === 'edit'
                }
                isAdmin={isAdmin}
                accessLevel={
                  openCharacterSheets[0].userId === user?.id ? 'owner' :
                  (myPermissions?.permissions?.[openCharacterSheets[0].id] as 'name' | 'view' | 'edit' | undefined) || 'view'
                }
                onUpdate={(updates) => handleUpdateCharacterById(openCharacterSheets[0].id, updates)}
                onClose={() => setOpenCharacterSheets([])}
                defaultTab={characterSheetDefaultTab}
                campaignId={effectiveCampaignId || undefined}
                sceneId={activeScene?.id}
                allSpecies={[...(systemSpecies || []), ...campaignSpeciesList]}
                bringToFront={bringToFront}
                floatingZIndices={floatingZIndicesRef.current}
                campaignSystem={(campaign as any)?.system}
                // On mobile the sheet lives inside a MODAL Radix Dialog, which sets
                // pointer-events:none on the body. Detached panels render OUTSIDE the
                // dialog content, so real taps on them fall through to the dialog
                // behind (unlock buttons dead, stray taps close the sheet, reported
                // as "glitches/freezes"). onOpenItemDetail/onOpenSpellbook are omitted
                // here so the item-detail / spellbook panels render IN-SHEET, inside
                // the dialog content, where taps work. Desktop keeps detaching.
                // onOpenNotes/onOpenItemNotes swap this same dialog's content to
                // the notes view (see mobileNotesFor above) rather than detaching,
                // for the same reason.
                onOpenNotes={handleOpenCharacterNotes}
                onOpenItemNotes={handleOpenItemNotes}
                trustedPlayer={(() => {
                  const m = (members as any[] | undefined)?.find((x: any) => x.userId === user?.id);
                  return !!m?.trustedPlayer;
                })()}
                mobileTransferTargets={openCharacterSheets.filter(s => s.id !== openCharacterSheets[0].id).map(s => ({ id: s.id, name: s.name }))}
              />
            )}
          </DialogContent>
        </Dialog>
      ) : (
        openCharacterSheets.map((sheet, index) => {
          const canEditSheetName = sheet.userId === user?.id
            || myPermissions?.permissions?.[sheet.id] === 'edit'
            || role === 'gm';
          return (
          <FloatingPanel
            key={sheet.id}
            open={true}
            onClose={() => closeCharacterSheet(sheet.id)}
            title={editingSheetNameId === sheet.id ? (
              <input
                autoFocus
                data-no-drag
                value={sheetNameDraft}
                onChange={(e) => setSheetNameDraft(e.target.value)}
                onBlur={() => {
                  const trimmed = sheetNameDraft.trim();
                  if (trimmed && trimmed !== sheet.name) handleUpdateCharacterById(sheet.id, { name: trimmed });
                  setEditingSheetNameId(null);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                  else if (e.key === 'Escape') setEditingSheetNameId(null);
                }}
                className="bg-stone-900 border border-amber-600 rounded px-1 py-0.5 text-lg text-amber-500 font-display w-full outline-none"
                data-testid={`input-edit-sheet-name-${sheet.id}`}
              />
            ) : sheet.name}
            onTitleDoubleClick={canEditSheetName ? () => {
              setSheetNameDraft(sheet.name);
              setEditingSheetNameId(sheet.id);
            } : undefined}
            defaultSize={{ width: sheetPanelWidth(), height: Math.min(window.innerHeight - 70, sheetPanelHeight()) }}
            width={dockedCharNotes[sheet.id] ? sheetPanelWidth() + dockedNotesWidth() : sheetPanelWidth()}
            resizable={false}
            defaultPosition={getCharacterSheetPosition(sheet.id) ?? { x: 100 + (index * 30), y: 40 + (index * 30) }}
            onPositionChange={(pos) => setCharacterSheetPosition(sheet.id, pos)}
            minWidth={400}
            minHeight={400}
            fitContent
            panelKey={`char-${sheet.id}`}
            zIndex={floatingZIndicesRef.current[`char-${sheet.id}`] || (10500 + index)}
            onBringToFront={() => bringToFront(`char-${sheet.id}`)}
            onFullscreenChange={(isFullscreen) => setFullscreenCharSheets(prev => (
              prev[sheet.id] === isFullscreen ? prev : { ...prev, [sheet.id]: isFullscreen }
            ))}
          >
            <div className="relative flex h-full min-h-0">
            {/* This wrapper must be a flex COLUMN: CharacterSheet's root sizes
                itself with `flex-1 min-h-0`, which is inert under a plain block
                parent. Without it the sheet grew to its full content height,
                its own `flex-1 min-h-0 overflow-y-auto` tab body never
                overflowed, and so nothing under the cursor could scroll.
                Width is the panel's normal fixed size UNLESS the panel is
                fullscreen, in which case it fills the panel instead - the
                panel itself already grows to fill the screen when fullscreen,
                but a fixed pixel width here would leave that extra space bare. */}
            <div className="flex flex-col flex-shrink-0 h-full min-h-0" style={{ width: fullscreenCharSheets[sheet.id] ? '100%' : sheetPanelWidth() }}>
            <CharacterSheet
              character={sheet}
              isGM={role === 'gm'}
              isOwner={
                sheet.userId === user?.id ||
                myPermissions?.permissions?.[sheet.id] === 'edit'
              }
              isAdmin={isAdmin}
              accessLevel={
                sheet.userId === user?.id ? 'owner' :
                (myPermissions?.permissions?.[sheet.id] as 'name' | 'view' | 'edit' | undefined) || 'view'
              }
              onUpdate={(updates) => handleUpdateCharacterById(sheet.id, updates)}
              onClose={() => closeCharacterSheet(sheet.id)}
              defaultTab={characterSheetDefaultTab}
              activeTab={charSheetActiveTabs[sheet.id] ?? characterSheetDefaultTab}
              onTabChange={(v) => setCharSheetActiveTabs(prev => ({ ...prev, [sheet.id]: v }))}
              campaignId={effectiveCampaignId || undefined}
              sceneId={activeScene?.id}
              allSpecies={[...(systemSpecies || []), ...campaignSpeciesList]}
              bringToFront={bringToFront}
              floatingZIndices={floatingZIndicesRef.current}
              campaignSystem={(campaign as any)?.system}
              onOpenItemDetail={(item, isNew) => openDetachedItemDetail(sheet, item, isNew)}
              onOpenSpellbook={(item) => openDetachedSpellbook(sheet, item)}
              onOpenNotes={handleOpenCharacterNotes}
              hideAuraEdge={!!dockedCharNotes[sheet.id] || !!overlayCharNotes[sheet.id]}
              trustedPlayer={(() => {
                const m = (members as any[] | undefined)?.find((x: any) => x.userId === user?.id);
                return !!m?.trustedPlayer;
              })()}
              mobileTransferTargets={openCharacterSheets.filter(s => s.id !== sheet.id).map(s => ({ id: s.id, name: s.name }))}
            />
            </div>
            {dockedCharNotes[sheet.id] && (
              <div
                className="flex-shrink-0 border-l h-full min-h-0"
                style={{
                  width: dockedNotesWidth(),
                  borderLeftColor: (sheet as any)?.caAuraColor
                    ? `${caAuraOf(sheet, null).color}55`
                    : undefined,
                }}
              >
                <CampaignNotesPanel
                  campaignId={effectiveCampaignId || ''}
                  onClose={() => setDockedCharNotes(prev => { const next = { ...prev }; delete next[sheet.id]; return next; })}
                  isOpen={true}
                  isGm={role === 'gm'}
                  contentOnly={true}
                  // Closed by the sheet's own Notes button, which toggles -
                  // one control rather than two that do the same thing.
                  hideCloseButton
                  initialNoteId={dockedCharNotes[sheet.id]}
                />
              </div>
            )}
            {/* Notes over the sheet: same note, same panel, no extra width.
                The sheet stays mounted underneath so coming back lands on the
                tab and the scroll position it was left on. Under the aura's
                z-30 ring, so the pair still reads as one framed panel. */}
            {overlayCharNotes[sheet.id] && (
              <div className="absolute inset-0 z-20 bg-stone-950 flex flex-col" data-testid={`overlay-char-notes-${sheet.id}`}>
                <div className="flex items-center gap-2 px-2 py-1 border-b border-stone-800 shrink-0">
                  <Button
                    variant="outline"
                    size="sm"
                    className="h-6 px-2 text-[11px]"
                    onClick={() => setOverlayCharNotes(prev => { const next = { ...prev }; delete next[sheet.id]; return next; })}
                    data-testid={`button-overlay-notes-back-${sheet.id}`}
                  >
                    <ChevronLeft className="h-3 w-3 mr-1" />
                    Sheet
                  </Button>
                  <span className="text-[11px] text-stone-500 truncate">{sheet.name}</span>
                </div>
                <div className="flex-1 min-h-0">
                  <CampaignNotesPanel
                    campaignId={effectiveCampaignId || ''}
                    onClose={() => setOverlayCharNotes(prev => { const next = { ...prev }; delete next[sheet.id]; return next; })}
                    isOpen={true}
                    isGm={role === 'gm'}
                    campaignMembers={members as any[] || []}
                    contentOnly={true}
                    hideCloseButton
                    initialNoteId={overlayCharNotes[sheet.id]}
                  />
                </div>
              </div>
            )}
            {/* With notes docked the aura wraps both panes rather than just
                the sheet, so the pair reads as one panel; the sheet leaves its
                own ring off while this one is up.

                Last, and above both panes. The sheet's root is positioned and
                paints in tree order with this, so drawn first it went straight
                under the sheet's own opaque background - which read as the
                aura switching off the moment notes opened. */}
            {(dockedCharNotes[sheet.id] || overlayCharNotes[sheet.id]) && (sheet as any)?.caAuraColor && (() => {
              const aura = caAuraOf(sheet, null);
              return <AuraEdgeField {...aura} className="z-30" />;
            })()}
            </div>
          </FloatingPanel>
          );
        })
      ))}

      {/* Detached item-detail panels (hosted here so they survive closing the character sheet).
          Multiple panels can be open at once, each keyed by character+item id. */}
      {detachedItemPanels.map((p) => (
        <DetachedItemDetailPanel
          key={p.panelKey}
          character={p.character}
          item={p.item}
          panelSuffix={`-${p.character.id}-${p.item.id}`}
          defaultPosition={itemPanelStaggerPosition(p.offsetIndex, window.innerWidth, window.innerHeight)}
          isGM={role === 'gm'}
          isOwner={
            p.character.userId === user?.id ||
            myPermissions?.permissions?.[p.character.id] === 'edit'
          }
          campaignSystem={(campaign as any)?.system}
          bringToFront={bringToFront}
          floatingZIndices={floatingZIndicesRef.current}
          onClose={() => closeDetachedItemDetail(p.panelKey)}
          trustedPlayer={(() => {
            if (p.character.userId !== user?.id) return false;
            const m = (members as any[] | undefined)?.find((x: any) => x.userId === user?.id);
            return !!m?.trustedPlayer;
          })()}
          onOpenNotes={handleOpenItemNotes}
          initialDockedNoteId={detachedItemDockedNotes[p.panelKey] ?? null}
          initialUneditedNew={p.isNew}
        />
      ))}

      {/* Detached spellbook panels (hosted here so they survive closing the character sheet).
          Multiple panels can be open at once, each keyed by character+item id. */}
      {detachedSpellbookPanels.map((p) => (
        <DetachedSpellbookPanel
          key={p.panelKey}
          character={p.character}
          item={p.item}
          panelSuffix={`-${p.character.id}-${p.item.id}`}
          defaultPosition={p.offsetIndex > 0 ? {
            x: Math.max(20, Math.floor((window.innerWidth - 640) / 2) + p.offsetIndex * 30),
            y: Math.max(20, Math.floor((window.innerHeight - Math.min(700, window.innerHeight - 40)) / 2) + p.offsetIndex * 30),
          } : undefined}
          isGM={role === 'gm'}
          isOwner={
            p.character.userId === user?.id ||
            myPermissions?.permissions?.[p.character.id] === 'edit'
          }
          bringToFront={bringToFront}
          floatingZIndices={floatingZIndicesRef.current}
          onClose={() => closeDetachedSpellbook(p.panelKey)}
        />
      ))}
      
      {/* Initiative Tracker Dialog */}
      <InitiativeTracker
        open={!spectatorMode && initiativeTrackerOpen}
        onOpenChange={setInitiativeTrackerOpen}
        sceneId={activeScene?.id}
        campaignId={effectiveCampaignId || undefined}
        isGM={role === 'gm'}
        characters={characters as any[]}
        userId={user?.id}
        allSpecies={[...(systemSpecies || []), ...campaignSpeciesList].map(s => ({ name: s.name, size: s.size, defaultImage: (s as any).defaultImage }))}
      />
      
      {/* Unified Side Panel - docks in its reserved slot at the right edge
          (the same slot all the battlemap layout math offsets around), but
          floats visually with margin/rounded corners/shadow, and its header
          can be dragged to reposition it anywhere on desktop via a pure
          transform - the reserved slot itself never moves, so nothing else
          on screen needs to react to the drag. */}
      {!spectatorMode && activeSidePanel && !sidePanelMinimized && (
        <div
          className={`fixed right-0 z-40 pointer-events-auto flex flex-row-reverse`}
          /* Furniture: see lib/screenFurniture. The biggest thing on the
             right edge, and the one that most wants the calendar and the
             hotbar to shuffle out of its way on a folding phone. */
          data-edge="right"
          style={{
            width: isMobile ? '100vw' : `${effectivePanelWidth}px`,
            maxWidth: isMobile ? '100vw' : '90vw',
            // Starts 8px below the top-right panel-switch buttons instead of
            // at the very top of the screen, so those buttons always read as
            // sitting above the panel. Measured, not guessed: the guess
            // (64px below the status bar) still let the panel ride up over
            // the buttons' bottom halves on an iPad. The guess stays only
            // for the first paint, before the buttons have been measured.
            top: isMobile ? 'var(--sa-t)' : panelTabsBottom != null ? `${panelTabsBottom + 8}px` : 'calc(64px + var(--sa-t))',
            bottom: isMobile ? 'var(--sa-b)' : 'calc(8px + var(--sa-b))',
            paddingRight: isMobile ? 'var(--sa-r)' : 'calc(0.5rem + var(--sa-r))',
            paddingLeft: isMobile ? 'var(--sa-l)' : undefined,
            transform: isMobile ? undefined : `translate(${sidePanelDragOffset.x}px, ${sidePanelDragOffset.y}px)`,
          }}
        >
          <div className={`flex-1 h-full bg-stone-900/95 border border-stone-700 backdrop-blur-sm flex flex-col shadow-2xl ${isMobile ? '' : 'rounded-xl overflow-hidden'}`}>
            <div
              className={`flex items-center justify-between p-3 border-b border-stone-800 shrink-0 ${isMobile ? '' : 'cursor-grab active:cursor-grabbing select-none'}`}
              onPointerDown={isMobile ? undefined : handleSidePanelDragStart}
              onPointerMove={isMobile ? undefined : handleSidePanelDragMove}
              onPointerUp={isMobile ? undefined : handleSidePanelDragEnd}
              onPointerCancel={isMobile ? undefined : handleSidePanelDragEnd}
              style={isMobile ? undefined : { touchAction: 'none' }}
            >
              <h2 className="text-amber-500 font-display text-lg font-bold">
                {activeSidePanel === 'chat' && 'Adventure Log'}
                {activeSidePanel === 'characters' && (isSandbox ? 'Actors' : (campaign as any)?.system === 'ca-agnostic' ? 'Sheets' : 'Characters')}
                {activeSidePanel === 'initiative' && 'Initiative'}
                {activeSidePanel === 'notes' && 'Notes'}
                {activeSidePanel === 'settings' && 'Settings'}
                {activeSidePanel === 'scene' && 'Scenes'}
                {activeSidePanel === 'soundscape' && 'Soundscape'}
              </h2>
              <div className="flex items-center gap-1">
                {!isMobile && (sidePanelDragOffset.x !== 0 || sidePanelDragOffset.y !== 0) && (
                  <Button
                    variant="ghost"
                    size="icon"
                    data-no-drag
                    onClick={() => setSidePanelDragOffset({ x: 0, y: 0 })}
                    className="h-8 w-8 text-stone-400 hover:text-white"
                    data-testid="button-reset-panel-position"
                    title="Reset panel position"
                  >
                    <RotateCcw className="h-4 w-4" />
                  </Button>
                )}
                <Button
                  variant="ghost"
                  size="icon"
                  data-no-drag
                  onClick={() => setSidePanelMinimized(true)}
                  className="h-8 w-8 text-stone-400 hover:text-white"
                  data-testid="button-minimize-panel"
                >
                  <Minus className="h-4 w-4" />
                </Button>
              </div>
            </div>
            <div className="flex-1 overflow-hidden">
              {activeSidePanel === 'chat' && effectiveCampaignId && (
                <SidePanelChat
                  campaignId={effectiveCampaignId}
                  role={role}
                  members={(members as any[]) || []}
                  characters={(characters as any[]) || []}
                  currentUserId={user?.id}
                  rollCharacterId={character?.id}
                />
              )}
              {activeSidePanel === 'characters' && effectiveCampaignId && isAgnostic && (
                <AgCampaignPanel onPlaceOnMap={(noteId) => setPlacingCharacterId(`ag:${noteId}`)} />
              )}
              {activeSidePanel === 'characters' && effectiveCampaignId && !isAgnostic && (
                <div className="h-full p-4 pt-3 overflow-hidden">
                  {isSandbox ? (
                    <SandboxCharactersContent 
                      campaignId={effectiveCampaignId} 
                      onOpenActor={(actor) => {
                        setOpenSandboxSheets(prev => {
                          if (prev.find(s => s.id === actor.id)) return prev;
                          return [...prev, { ...actor, type: 'actor' as const }];
                        });
                        bringToFront(`sandbox-${actor.id}`);
                      }}
                      onOpenTemplate={(template) => {
                        setOpenSandboxSheets(prev => {
                          if (prev.find(s => s.id === template.id)) return prev;
                          return [...prev, { ...template, type: 'template' as const }];
                        });
                        bringToFront(`sandbox-${template.id}`);
                      }}
                    />
                  ) : (
                    <div className="h-full overflow-y-auto">
                      <CampaignMenu 
                        campaignId={effectiveCampaignId}
                        role={role} 
                        inviteCode=""
                        hotbarSlots={(campaign && typeof campaign === 'object' && 'hotbarSlots' in campaign ? (campaign as any).hotbarSlots as number : 5) || 5}
                        inspectedChar={inspectedChar}
                        onInspectChar={setInspectedChar}
                        onAddCharacterToken={handleAddCharacterToken}
                        onPlaceCharacterToken={(charId: string) => setPlacingCharacterId(charId)}
                        onChangeMap={handleChangeMap}
                        characters={characters as any[]}
                        members={(members as any[]) || []}
                        onAddCharacter={handleAddCharacter}
                        onViewCharacter={handleViewCharacter}
                        onLevelUpAll={handleLevelUpAll}
                        chatOpen={false}
                        onChatOpenChange={() => {}}
                        onAssignCharacter={handleAssignCharacter}
                        myPermissions={myPermissions}
                        onOpenCampaignSpecies={() => setCampaignSpeciesOpen(true)}
                        isOwner={!!(campaign && typeof campaign === 'object' && 'gmUserId' in campaign && (campaign as any).gmUserId === user?.id)}
                        gmUserId={(campaign && typeof campaign === 'object' && 'gmUserId' in campaign ? (campaign as any).gmUserId as string : undefined)}
                        beaconColor={myMembership?.beaconColor || '#FBB524'}
                        onChangeBeaconColor={() => {
                          setPendingBeaconColor(myMembership?.beaconColor || '#FBB524');
                          setBeaconColorDialogOpen(true);
                        }}
                        system={isSandbox ? 'sandbox' : ((campaign as any)?.system || 'arcana-adventure')}
                        defaultPanel={(campaign && typeof campaign === 'object' && 'defaultPanel' in campaign ? (campaign as any).defaultPanel as string : 'characters') || 'characters'}
                        onDefaultPanelChange={(panel: string) => {
                          if (effectiveCampaignId) {
                            api.updateCampaign(effectiveCampaignId, { defaultPanel: panel } as any);
                            queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}`] });
                          }
                        }}
                        inline={true}
                        charactersOnly={true}
                      />
                    </div>
                  )}
                </div>
              )}
              {activeSidePanel === 'initiative' && effectiveCampaignId && !isSandbox && (
                <div className="h-full p-4 pt-3 overflow-hidden">
                  <InitiativeTracker
                    open={true}
                    onOpenChange={() => {}}
                    sceneId={activeScene?.id}
                    campaignId={effectiveCampaignId || undefined}
                    isGM={role === 'gm'}
                    characters={characters as any[]}
                    userId={user?.id}
                    inline={true}
                    allSpecies={[...(systemSpecies || []), ...campaignSpeciesList].map(s => ({ name: s.name, size: s.size, defaultImage: (s as any).defaultImage }))}
                  />
                </div>
              )}
              {activeSidePanel === 'ledger' && effectiveCampaignId && isSwampy && (
                <SwampyLedgerPanel campaignId={effectiveCampaignId} isGm={role === 'gm'} />
              )}
              {activeSidePanel === 'deck' && effectiveCampaignId && isSwampy && (
                <SwampyDeckPanel campaignId={effectiveCampaignId} />
              )}
              {/* Agnostic: notes are sheets, so the Notes panel is the sheet
                  browser on its Notes tab. Everything a note needs, words,
                  values, images, tables, a free canvas, a sheet page already
                  does, and sharing one works like sharing anything else. */}
              {activeSidePanel === 'notes' && effectiveCampaignId && isAgnostic && (
                <div className="h-full overflow-hidden flex flex-col" data-testid="notes-panel-agnostic">
                  <AgNotesPanel />
                </div>
              )}
              {activeSidePanel === 'notes' && effectiveCampaignId && !isAgnostic && (
                <div className="h-full overflow-hidden flex flex-col">
                  {/* The side panel is a column; the workspace is the screen.
                      Same notes either way - this just says which one you
                      want right now. */}
                  <div className="flex items-center justify-end px-2 py-1 border-b border-stone-800 shrink-0">
                    <Button
                      variant="ghost"
                      size="sm"
                      className="h-6 px-2 text-[11px] text-stone-400 hover:text-amber-400 gap-1"
                      onClick={() => setNotesWorkspaceOpen(true)}
                      title="Open the notes workspace"
                      data-testid="button-open-notes-workspace"
                    >
                      <Maximize2 className="h-3 w-3" />
                      Workspace
                    </Button>
                  </div>
                  <div className="flex-1 min-h-0 overflow-hidden">
                  <CampaignNotesPanel
                    campaignId={effectiveCampaignId}
                    onClose={() => setSidePanelMinimized(true)}
                    isOpen={true}
                    isGm={role === 'gm'}
                    campaignMembers={members as any[] || []}
                    onViewCharacter={(char: any) => {
                      if (char?.id) {
                        setOpenCharacterSheets(prev => {
                          if (prev.some(c => c.id === char.id)) return prev;
                          return [...prev, char];
                        });
                      }
                    }}
                    initialNoteId={sidePanelInitialNoteId || undefined}
                    hideCloseButton={true}
                    navOnly={true}
                    onOpenFloatingNote={(noteId) => {
                      openFloatingNote(noteId);
                    }}
                    onOpenEntityNote={handleOpenEntityNoteFromSidebar}
                    onOpenTimelines={() => {
                      setTimelinesFloatingOpen(true);
                      bringToFront('timelines');
                    }}
                  />
                  </div>
                </div>
              )}
              {activeSidePanel === 'soundscape' && effectiveCampaignId && (
                <div className="h-full overflow-y-auto">
                  <SoundscapeControls campaignId={effectiveCampaignId} isGM={role === 'gm'} />
                </div>
              )}

              {activeSidePanel === 'settings' && effectiveCampaignId && (
                <div className="h-full overflow-y-auto p-3">
                  <button
                    type="button"
                    onClick={() => setKeybindsOpen(true)}
                    className="w-full mb-3 flex items-center gap-2 rounded-lg border border-stone-700 bg-stone-900/70 px-3 py-2 text-left text-sm text-stone-200 hover:border-amber-500/60 hover:bg-stone-800"
                    data-testid="button-open-keybinds"
                  >
                    <Keyboard className="h-4 w-4 text-amber-400" />
                    <span className="flex-1">Keyboard shortcuts</span>
                    <span className="text-[11px] text-stone-500">{keybindsShortcut || 'Edit'}</span>
                  </button>

                  <CampaignMenu 
                    campaignId={effectiveCampaignId}
                    role={role} 
                    inviteCode={(campaign && typeof campaign === 'object' && 'inviteCode' in campaign ? campaign.inviteCode as string : "") || ""}
                    hotbarSlots={(campaign && typeof campaign === 'object' && 'hotbarSlots' in campaign ? (campaign as any).hotbarSlots as number : 5) || 5}
                    inspectedChar={inspectedChar}
                    onInspectChar={setInspectedChar}
                    onAddCharacterToken={handleAddCharacterToken}
                    onPlaceCharacterToken={(charId: string) => setPlacingCharacterId(charId)}
                    onChangeMap={handleChangeMap}
                    characters={characters as any[]}
                    members={(members as any[]) || []}
                    onAddCharacter={handleAddCharacter}
                    onViewCharacter={handleViewCharacter}
                    onLevelUpAll={handleLevelUpAll}
                    chatOpen={false}
                    onChatOpenChange={() => {}}
                    onAssignCharacter={handleAssignCharacter}
                    myPermissions={myPermissions}
                    onOpenCampaignSpecies={() => setCampaignSpeciesOpen(true)}
                    isOwner={!!(campaign && typeof campaign === 'object' && 'gmUserId' in campaign && (campaign as any).gmUserId === user?.id)}
                    gmUserId={(campaign && typeof campaign === 'object' && 'gmUserId' in campaign ? (campaign as any).gmUserId as string : undefined)}
                    beaconColor={myMembership?.beaconColor || '#FBB524'}
                    onChangeBeaconColor={() => {
                      setPendingBeaconColor(myMembership?.beaconColor || '#FBB524');
                      setBeaconColorDialogOpen(true);
                    }}
                    system={isSandbox ? 'sandbox' : ((campaign as any)?.system || 'arcana-adventure')}
                    defaultPanel={(campaign && typeof campaign === 'object' && 'defaultPanel' in campaign ? (campaign as any).defaultPanel as string : 'characters') || 'characters'}
                    onDefaultPanelChange={(panel: string) => {
                      if (effectiveCampaignId) {
                        api.updateCampaign(effectiveCampaignId, { defaultPanel: panel } as any);
                        queryClient.invalidateQueries({ queryKey: [`/api/campaigns/${effectiveCampaignId}`] });
                      }
                    }}
                    inline={true}
                    onReplayTutorial={replayTutorial}
                    tutorialCompletedSections={myMembership?.tutorialCompletedSections || []}
                    tutorialHasCASection={isCA}
                    onReplayWorkspaceTutorial={replayWorkspaceTutorial}
                    tutorialWorkspaceSeen={!!myMembership?.tutorialWorkspaceDismissedAt}
                    onReplayLibraryTutorial={() => setLocation(`/admin?personal=1&from=${encodeURIComponent(location)}&system=${encodeURIComponent(campaignSystemSlug || '')}&tutorial=replay`)}
                  />
                </div>
              )}
              {activeSidePanel === 'scene' && role === 'gm' && (
                <div className="h-full overflow-y-auto p-3 space-y-3">
                  <div className="space-y-2">
                    <Label className="text-stone-300 text-xs font-bold">New Scene</Label>
                    <div className="flex gap-2">
                      <Input
                        value={newSceneName}
                        onChange={(e) => setNewSceneName(e.target.value)}
                        placeholder="Scene name..."
                        className="flex-1 bg-stone-800 border-stone-700 text-stone-200 h-8 text-sm"
                        onKeyPress={(e) => e.key === 'Enter' && handleCreateScene()}
                        data-testid="input-side-new-scene-name"
                      />
                      <Button
                        size="sm"
                        onClick={handleCreateScene}
                        disabled={!newSceneName.trim() || createSceneMutation.isPending}
                        className="bg-amber-700 hover:bg-amber-600 h-8 px-2"
                        data-testid="button-side-create-scene"
                      >
                        <Plus className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-stone-300 text-xs font-bold">New Folder</Label>
                    <div className="flex gap-2">
                      <Input
                        value={newSceneFolderName}
                        onChange={(e) => setNewSceneFolderName(e.target.value)}
                        placeholder="Folder name..."
                        className="flex-1 bg-stone-800 border-stone-700 text-stone-200 h-8 text-sm"
                        onKeyPress={(e) => e.key === 'Enter' && newSceneFolderName.trim() && createSceneFolderMutation.mutate(newSceneFolderName.trim())}
                        data-testid="input-side-new-scene-folder"
                      />
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => { if (newSceneFolderName.trim()) createSceneFolderMutation.mutate(newSceneFolderName.trim()); }}
                        disabled={!newSceneFolderName.trim() || createSceneFolderMutation.isPending}
                        className="bg-stone-800 hover:bg-stone-700 h-8 px-2"
                        data-testid="button-side-create-scene-folder"
                      >
                        <FolderPlus className="h-3.5 w-3.5" />
                      </Button>
                    </div>
                  </div>

                  <div className="space-y-2">
                    <Label className="text-stone-300 text-xs font-bold">Scenes</Label>

                    {sceneFolders.map((folder: SceneFolder) => {
                      const folderScenes = getScenesInFolder(folder.id);
                      const isExpanded = expandedSceneFolders.has(folder.id);

                      return (
                        <div
                          key={folder.id}
                          className={`rounded-lg border border-stone-700 p-1.5 transition-colors ${draggingSceneId ? 'border-dashed' : ''}`}
                          onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('border-amber-500'); }}
                          onDragLeave={(e) => { e.currentTarget.classList.remove('border-amber-500'); }}
                          onDrop={(e) => {
                            e.preventDefault();
                            e.currentTarget.classList.remove('border-amber-500');
                            const sceneId = e.dataTransfer.getData('text/plain');
                            if (sceneId) {
                              moveSceneToFolderMutation.mutate({ sceneId, folderId: folder.id });
                              setDraggingSceneId(null);
                            }
                          }}
                          data-testid={`side-scene-folder-${folder.id}`}
                        >
                          <div
                            className="flex items-center justify-between p-1.5 cursor-pointer hover:bg-stone-800/50 rounded"
                            onClick={() => toggleSceneFolder(folder.id)}
                          >
                            <div className="flex items-center gap-1.5 flex-1 min-w-0">
                              {isExpanded ? <ChevronDown className="h-3.5 w-3.5 text-stone-400 shrink-0" /> : <ChevronRight className="h-3.5 w-3.5 text-stone-400 shrink-0" />}
                              <Folder className="h-3.5 w-3.5 text-amber-500 shrink-0" />
                              {editingSceneFolderId === folder.id ? (
                                <Input
                                  value={editingSceneFolderName}
                                  onChange={(e) => setEditingSceneFolderName(e.target.value)}
                                  onClick={(e) => e.stopPropagation()}
                                  onKeyDown={(e) => {
                                    if (e.key === 'Enter') updateSceneFolderMutation.mutate({ id: folder.id, name: editingSceneFolderName });
                                    else if (e.key === 'Escape') setEditingSceneFolderId(null);
                                  }}
                                  onBlur={() => {
                                    if (editingSceneFolderName.trim() && editingSceneFolderName !== folder.name) updateSceneFolderMutation.mutate({ id: folder.id, name: editingSceneFolderName });
                                    setEditingSceneFolderId(null);
                                  }}
                                  className="h-5 py-0 px-1 text-xs bg-stone-900 border-stone-600"
                                  autoFocus
                                />
                              ) : (
                                <span className="text-xs font-medium text-stone-200 truncate">{folder.name}</span>
                              )}
                              <span className="text-[10px] text-stone-500 shrink-0">({folderScenes.length})</span>
                            </div>
                            {editingSceneFolderId !== folder.id && (
                              <div className="flex items-center gap-0.5 shrink-0" onClick={(e) => e.stopPropagation()}>
                                <Button size="sm" variant="ghost" onClick={() => { setEditingSceneFolderId(folder.id); setEditingSceneFolderName(folder.name); }} className="h-5 w-5 p-0 text-stone-400 hover:text-stone-200">
                                  <Pencil className="h-2.5 w-2.5" />
                                </Button>
                                <Button size="sm" variant="ghost" onClick={() => deleteSceneFolderMutation.mutate(folder.id)} disabled={deleteSceneFolderMutation.isPending} className="h-5 w-5 p-0 text-red-400 hover:text-red-300">
                                  <Trash2 className="h-2.5 w-2.5" />
                                </Button>
                              </div>
                            )}
                          </div>

                          {isExpanded && (
                            <div className="mt-1 space-y-1 pl-4">
                              {folderScenes.length > 0 ? folderScenes.map((scene: Scene) => {
                                const isViewing = gmViewingSceneId === scene.id || (!gmViewingSceneId && scene.id === campaignActiveSceneId);
                                const isActive = scene.id === campaignActiveSceneId;
                                return (
                                  <div
                                    key={scene.id}
                                    className={`p-2 rounded border transition-all ${isViewing ? 'bg-blue-900/30 border-blue-700' : 'bg-stone-800 border-stone-700'}`}
                                    draggable
                                    onDragStart={(e) => { e.dataTransfer.setData('text/plain', scene.id); setDraggingSceneId(scene.id); }}
                                    onDragEnd={() => setDraggingSceneId(null)}
                                    data-testid={`side-scene-item-${scene.id}`}
                                  >
                                    <div className="flex items-center gap-1.5 mb-1">
                                      <GripVertical className="h-3 w-3 text-stone-500 cursor-grab shrink-0" />
                                      <div className="flex-1 min-w-0">
                                        <div className="text-xs font-bold text-stone-200 truncate">{scene.name}</div>
                                        <div className="text-[10px] text-stone-400">{scene.gridEnabled ? `${scene.gridType} grid` : 'No grid'}</div>
                                      </div>
                                    </div>
                                    <div className="flex items-center gap-1 flex-wrap">
                                      {isViewing && <span className="text-[10px] text-blue-400 font-bold px-1.5 py-0.5 bg-blue-900/30 rounded flex items-center gap-0.5"><Eye className="h-2.5 w-2.5" /> Viewing</span>}
                                      {isActive && <span className="text-[10px] text-amber-400 font-bold px-1.5 py-0.5 bg-amber-900/30 rounded flex items-center gap-0.5"><Radio className="h-2.5 w-2.5" /> Active</span>}
                                      <div className="flex-1" />
                                      <Button size="sm" variant="outline" onClick={() => handleViewScene(scene.id)} className="h-6 px-1.5 text-[10px] bg-blue-900/30 border-blue-700 hover:bg-blue-800/50 text-blue-200"><Eye className="h-2.5 w-2.5 mr-0.5" /> View</Button>
                                      {!isActive && <Button size="sm" variant="outline" onClick={() => handleActivateScene(scene.id)} disabled={setActiveSceneMutation.isPending} className="h-6 px-1.5 text-[10px] bg-amber-900/30 border-amber-700 hover:bg-amber-800/50 text-amber-200"><Radio className="h-2.5 w-2.5 mr-0.5" /> Set</Button>}
                                      {allScenes && allScenes.length > 1 && <Button size="sm" variant="ghost" onClick={() => handleDeleteScene(scene.id)} disabled={deleteSceneMutation.isPending} className="h-6 w-6 p-0 text-red-400 hover:text-red-300"><Trash2 className="h-2.5 w-2.5" /></Button>}
                                    </div>
                                  </div>
                                );
                              }) : (
                                <div className="p-2 text-center text-stone-500 text-[10px] border border-dashed border-stone-700 rounded">Drag scenes here</div>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    <div
                      className={`rounded-lg border border-stone-700 p-1.5 transition-colors ${draggingSceneId ? 'border-dashed' : ''}`}
                      onDragOver={(e) => { e.preventDefault(); e.currentTarget.classList.add('border-amber-500'); }}
                      onDragLeave={(e) => { e.currentTarget.classList.remove('border-amber-500'); }}
                      onDrop={(e) => {
                        e.preventDefault();
                        e.currentTarget.classList.remove('border-amber-500');
                        const sceneId = e.dataTransfer.getData('text/plain');
                        if (sceneId) {
                          moveSceneToFolderMutation.mutate({ sceneId, folderId: null });
                          setDraggingSceneId(null);
                        }
                      }}
                      data-testid="side-scene-folder-unfiled"
                    >
                      <div className="flex items-center gap-1.5 p-1.5 text-stone-400">
                        <Layers className="h-3.5 w-3.5" />
                        <span className="text-xs font-medium">Unfiled</span>
                        <span className="text-[10px] text-stone-500">({unfiledScenes.length})</span>
                      </div>
                      <div className="space-y-1 mt-1">
                        {unfiledScenes.length > 0 ? unfiledScenes.map((scene: Scene) => {
                          const isViewing = gmViewingSceneId === scene.id || (!gmViewingSceneId && scene.id === campaignActiveSceneId);
                          const isActive = scene.id === campaignActiveSceneId;
                          return (
                            <div
                              key={scene.id}
                              className={`p-2 rounded border transition-all ${isViewing ? 'bg-blue-900/30 border-blue-700' : 'bg-stone-800 border-stone-700'}`}
                              draggable
                              onDragStart={(e) => { e.dataTransfer.setData('text/plain', scene.id); setDraggingSceneId(scene.id); }}
                              onDragEnd={() => setDraggingSceneId(null)}
                              data-testid={`side-scene-item-${scene.id}`}
                            >
                              <div className="flex items-center gap-1.5 mb-1">
                                <GripVertical className="h-3 w-3 text-stone-500 cursor-grab shrink-0" />
                                <div className="flex-1 min-w-0">
                                  <div className="text-xs font-bold text-stone-200 truncate">{scene.name}</div>
                                  <div className="text-[10px] text-stone-400">{scene.gridEnabled ? `${scene.gridType} grid` : 'No grid'}</div>
                                </div>
                              </div>
                              <div className="flex items-center gap-1 flex-wrap">
                                {isViewing && <span className="text-[10px] text-blue-400 font-bold px-1.5 py-0.5 bg-blue-900/30 rounded flex items-center gap-0.5"><Eye className="h-2.5 w-2.5" /> Viewing</span>}
                                {isActive && <span className="text-[10px] text-amber-400 font-bold px-1.5 py-0.5 bg-amber-900/30 rounded flex items-center gap-0.5"><Radio className="h-2.5 w-2.5" /> Active</span>}
                                <div className="flex-1" />
                                <Button size="sm" variant="outline" onClick={() => handleViewScene(scene.id)} className="h-6 px-1.5 text-[10px] bg-blue-900/30 border-blue-700 hover:bg-blue-800/50 text-blue-200"><Eye className="h-2.5 w-2.5 mr-0.5" /> View</Button>
                                {!isActive && <Button size="sm" variant="outline" onClick={() => handleActivateScene(scene.id)} disabled={setActiveSceneMutation.isPending} className="h-6 px-1.5 text-[10px] bg-amber-900/30 border-amber-700 hover:bg-amber-800/50 text-amber-200"><Radio className="h-2.5 w-2.5 mr-0.5" /> Set</Button>}
                                {allScenes && allScenes.length > 1 && <Button size="sm" variant="ghost" onClick={() => handleDeleteScene(scene.id)} disabled={deleteSceneMutation.isPending} className="h-6 w-6 p-0 text-red-400 hover:text-red-300"><Trash2 className="h-2.5 w-2.5" /></Button>}
                              </div>
                            </div>
                          );
                        }) : (
                          <div className="p-2 text-center text-stone-500 text-[10px] border border-dashed border-stone-700 rounded">No unfiled scenes</div>
                        )}
                      </div>
                    </div>
                  </div>

                  {/* Map Pins and Fog of War each had their own heading and
                      one button under it, which is three headings' worth of
                      panel for three buttons. They're things you do to the
                      scene, so they sit with Levels under Tools. */}
                  <div className="border-t border-stone-700 pt-3">
                    {activeScene ? (
                      <SceneSettingsForm
                        scene={activeScene}
                        onUpdateScene={handleUpdateScene}
                        onCalibrateGrid={() => setGridCalibrationMode(true)}
                        onOpenLevels={role === 'gm' ? () => levelsPanelToggleRef.current?.() : undefined}
                        onSetDefaultView={handleSetDefaultView}
                        tools={<>
                          <Button
                            variant="outline"
                            onClick={() => { setShowMapPinEditor(prev => !prev); bringToFront('map-pins'); }}
                            className={`w-full h-8 text-xs ${showMapPinEditor ? 'bg-amber-900/30 border-amber-600 text-amber-300' : 'bg-stone-800 border-stone-700 text-stone-200 hover:bg-stone-700'}`}
                            data-testid="button-scene-map-pins"
                          >
                            <MapPin className="h-3.5 w-3.5 mr-1.5" />
                            {showMapPinEditor ? 'Close Map Pins' : 'Manage Map Pins'}
                          </Button>
                          <Button
                            variant="outline"
                            onClick={() => setFogToolActive(!fogToolActive)}
                            className={`w-full h-8 text-xs ${fogToolActive ? 'bg-cyan-900/30 border-cyan-600 text-cyan-300' : 'bg-stone-800 border-stone-700 text-stone-200 hover:bg-stone-700'}`}
                            data-testid="button-scene-fog-of-war"
                          >
                            <Layers className="h-3.5 w-3.5 mr-1.5" />
                            {fogToolActive ? 'Exit Fog Tool' : 'Open Fog Tool'}
                          </Button>
                        </>}
                      />
                    ) : (
                      <div className="text-stone-500 text-center italic text-xs pt-4">
                        No scene selected
                      </div>
                    )}
                  </div>
                </div>
              )}
            </div>
          </div>
          {!isMobile && (
            <div
              className="w-2 h-full cursor-ew-resize shrink-0 relative group"
              onPointerDown={handleNotesResizeStart}
              onPointerMove={handleNotesResizeMove}
              onPointerUp={handleNotesResizeEnd}
              onPointerCancel={handleNotesResizeEnd}
              data-testid="handle-resize-panel"
            >
              {/* Invisible until hovered/dragged - the panel's own left
                  edge is the grab target, not a persistent visible bar. */}
              <div className={`absolute inset-y-0 left-1/2 -translate-x-1/2 w-0.5 transition-colors ${isResizingNotes ? 'bg-amber-500' : 'bg-transparent group-hover:bg-amber-500/70'}`} />
            </div>
          )}
        </div>
      )}
      
      {/* Fear: the GM's half of the Duality Dice and the table's shared dread
          meter. Bottom right, sitting directly on top of the free hotbar: it
          belongs with the things you watch during play, not up with the party
          roster. Everyone sees it; only the GM spends it.

          The offsets track the hotbar's own height rather than a single number,
          because that height changes twice: the slot grid is 5 wide until xl
          (so two rows below it, one row at xl and up), and the slots themselves
          grow at sm. Below md the hotbar is pinned to the same right edge as
          this dock, so those two steps have to clear it outright; from md up it
          is centred and the offset is only about sitting just above it. */}
      {isSwampy && effectiveCampaignId && !isSandbox && !spectatorMode && (
        <div
          className="fixed right-2 sm:right-4 bottom-[6.75rem] sm:bottom-[10rem] xl:bottom-[6rem] z-30 pointer-events-auto rounded-lg border border-stone-700 bg-stone-900/90 backdrop-blur-sm px-2 py-1 shadow-lg"
          data-testid="swampy-fear-dock"
        >
          <SwampyFearTrack
            campaignId={effectiveCampaignId}
            fear={Number((campaign as any)?.swampyFear) || 0}
            isGm={role === 'gm'}
          />
        </div>
      )}

      {/* The week, top-centre, where the Soundscape tab used to be. What day
          it is gets looked at every few minutes of play; the music mixer gets
          opened about once an evening, so it gave up the spot. */}
      {/* On a phone an open side panel fills the screen, and the calendar
          would sit over its header, so it steps aside until the panel closes. */}
      {campaignId && <CalendarTracker campaignId={campaignId} isGM={role === 'gm'} hidden={spectatorMode || (isMobile && !!activeSidePanel && !sidePanelMinimized)} />}

      {/* Soundscape: the GM's shared music/ambience/effects mixer. Everyone
          mounts it (it's what plays the audio); spectator/cast views hear the
          mix without the controls. Opened from Scene Settings or Settings. */}
      {campaignId && (
        <SoundscapePanel
          campaignId={campaignId}
          isGM={role === 'gm'}
          hideControls={spectatorMode}
          open={activeSidePanel === 'soundscape' && !sidePanelMinimized}
          onOpenChange={(want) => {
            if (want) { setActiveSidePanel('soundscape'); setSidePanelMinimized(false); }
            else setSidePanelMinimized(true);
          }}
        />
      )}
      {/* The GM's last line, under the top bar, for everyone. */}
      {campaignId && isAgnostic && <GmSpeechBubble />}
      {/* Settings > Keyboard shortcuts (per user, same in every campaign). */}
      {keybindsOpen && <KeybindsPanel onClose={() => setKeybindsOpen(false)} isGM={role === 'gm'} canSmith={smithForKeybinds.available} />}

      {/* Free hotbar: replaces the V2-style battle/GM hotbars in V3, C.A. and
          Swampy campaigns. Swampy uses it for the same reason C.A. does: it has
          no per-character hotbar model of its own to slot into. */}
      {!spectatorMode && !isSandbox && (isAAV3 || isCA || isSwampy || isAgnostic) && (
        <V3FreeHotbar
          campaignId={campaignId!}
          isGM={role === 'gm'}
          campaignSystem={campaign?.system}
          agnostic={isAgnostic}
          onOpenCharacterSheet={(characterId, opts) => {
            if (opts?.toggle && openCharacterSheets.some((c: any) => c.id === characterId)) {
              closeCharacterSheet(characterId);
              return;
            }
            const char = (characters as any[] | undefined)?.find((c: any) => c.id === characterId);
            if (char) openCharacterSheet(char);
          }}
          onOpenItem={(item, sourceCharacterId) => {
            const owner = sourceCharacterId
              ? (characters as any[] | undefined)?.find((c: any) => c.id === sourceCharacterId)
              : null;
            // Mirror the inventory click behavior: spellbooks/scrolls open the
            // full spellbook panel (spells + spell crafter), not the plain item card.
            if (owner && (item.itemType === 'spellbook' || item.itemType === 'scroll')) {
              openDetachedSpellbook(owner, item);
              return;
            }
            openDetachedItemDetail(owner || { id: '', name: 'Library' }, item);
          }}
        />
      )}

      {/* The notes workspace, over everything. Same notes, same live edits -
          just the whole screen instead of a column, with as many open at once
          as you like. */}
      {notesWorkspaceOpen && effectiveCampaignId && (
        <NotesWorkspace
          campaignId={effectiveCampaignId}
          isGm={role === 'gm'}
          campaignMembers={members as any[] || []}
          initialNoteId={sidePanelInitialNoteId}
          onClose={() => setNotesWorkspaceOpen(false)}
        />
      )}

      {/* GM Character Hotbar - Bottom center of screen, desktop/tablet only */}
      {!spectatorMode && !isSandbox && !isAAV3 && !isCA && !isSwampy && !isAgnostic && role === 'gm' && !isMobile && (
        <div 
          ref={gmHotbarRef}
          className={`fixed bottom-[calc(1rem+var(--sa-b))] z-30 pointer-events-auto transition-all duration-300 ease-in-out ${gmHotbarHidden ? 'opacity-0 pointer-events-none' : 'opacity-100'}`}
          style={{ 
            left: sidePanelOpen ? `calc(50% - ${effectivePanelWidth / 2}px)` : '50%',
            transform: 'translateX(-50%)'
          }}
          data-testid="gm-character-hotbar"
        >
          <div className="flex items-center gap-2 bg-stone-900/95 border border-stone-700 rounded-xl p-2 shadow-xl backdrop-blur-sm">
            {/* Unassign button - only visible when a character is inspected */}
            {inspectedChar && (
              <TooltipProvider>
                <Tooltip>
                  <TooltipTrigger asChild>
                    <Button
                      variant="ghost"
                      size="icon"
                      onClick={() => setInspectedChar(null)}
                      className="w-10 h-10 rounded-lg border border-stone-600 bg-stone-800/50 hover:bg-red-900/50 hover:border-red-600 text-stone-400 hover:text-red-400 mr-2"
                      data-testid="button-unassign-character"
                    >
                      <X className="h-5 w-5" />
                    </Button>
                  </TooltipTrigger>
                  <TooltipContent side="top" className="bg-stone-800 border-stone-700 text-stone-200">
                    <p>Unassign {inspectedChar.name}</p>
                  </TooltipContent>
                </Tooltip>
              </TooltipProvider>
            )}
            {gmCharacterHotbar.map((characterId, index) => {
              const hotbarChar = getHotbarCharacter(index);
              const hpPercent = hotbarChar ? Math.max(0, Math.min(100, (hotbarChar.hp / hotbarChar.maxHp) * 100)) : 0;
              const energyPercent = hotbarChar ? Math.max(0, Math.min(100, (hotbarChar.energy / hotbarChar.maxEnergy) * 100)) : 0;
              return (
                <div key={index} className="relative group flex flex-col items-center">
                  <button
                    onPointerDown={(e) => { if (e.button === 0) handleHotbarPointerDown(index); }}
                    onPointerUp={(e) => { if (e.button === 0) handleHotbarPointerUp(index); }}
                    onPointerLeave={handleHotbarPointerLeave}
                    onPointerCancel={handleHotbarPointerLeave}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (hotbarLongPressRef.current.timer) {
                        clearTimeout(hotbarLongPressRef.current.timer);
                        hotbarLongPressRef.current.timer = null;
                      }
                      if (gmCharacterHotbar[index]) setHotbarLongPressSlot(index);
                    }}
                    className={`
                      w-14 h-14 rounded-lg border-2 flex items-center justify-center
                      transition-all duration-200 hover:scale-105 select-none
                      ${hotbarChar 
                        ? 'border-amber-600 bg-stone-800 hover:border-amber-500' 
                        : 'border-stone-600 bg-stone-800/50 hover:border-stone-500 hover:bg-stone-700/50'
                      }
                    `}
                    data-testid={`gm-hotbar-slot-${index}`}
                  >
                    {hotbarChar ? (
                      hotbarChar.portrait ? (
                        <img 
                          src={hotbarChar.portrait} 
                          alt={hotbarChar.name} 
                          className="w-12 h-12 rounded-md object-cover pointer-events-none"
                        />
                      ) : (
                        <div className="w-12 h-12 rounded-md bg-amber-900/50 flex items-center justify-center">
                          <User className="h-6 w-6 text-amber-500" />
                        </div>
                      )
                    ) : (
                      <Plus className="h-6 w-6 text-stone-500" />
                    )}
                  </button>
                  {hotbarChar && (
                    <>
                      {/* HP/Energy bars under portrait */}
                      <div className="w-14 mt-1 space-y-0.5">
                        <div className="h-1.5 bg-stone-700 rounded-full overflow-hidden" title={`HP: ${hotbarChar.hp}/${hotbarChar.maxHp}`}>
                          <div 
                            className="h-full bg-red-500 transition-all duration-300"
                            style={{ width: `${hpPercent}%` }}
                          />
                        </div>
                        <div className="h-1.5 bg-stone-700 rounded-full overflow-hidden" title={`Energy: ${hotbarChar.energy}/${hotbarChar.maxEnergy}`}>
                          <div 
                            className="h-full bg-blue-500 transition-all duration-300"
                            style={{ width: `${energyPercent}%` }}
                          />
                        </div>
                      </div>
                      <div className="text-[10px] text-stone-400 truncate max-w-[56px] text-center mt-0.5">
                        {hotbarChar.name}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
          <div className="text-center text-[10px] text-stone-500 mt-1">Hold to remove</div>
        </div>
      )}
      
      {/* GM Hotbar Remove Confirmation Dialog */}
      {!isSandbox && (<Dialog open={hotbarLongPressSlot !== null} onOpenChange={(open) => !open && setHotbarLongPressSlot(null)}>
        <DialogContent className="bg-stone-900 border-stone-700 text-stone-200 max-w-xs">
          <DialogHeader>
            <DialogTitle className="text-amber-500">Remove from Hotbar</DialogTitle>
            <DialogDescription className="text-stone-400">
              Remove {hotbarLongPressSlot !== null ? getHotbarCharacter(hotbarLongPressSlot)?.name : ''} from the hotbar?
            </DialogDescription>
          </DialogHeader>
          <div className="flex gap-2 justify-end mt-4">
            <Button
              variant="ghost"
              onClick={() => setHotbarLongPressSlot(null)}
              className="text-stone-400 hover:text-stone-200"
            >
              Cancel
            </Button>
            <Button
              variant="destructive"
              onClick={() => {
                if (hotbarLongPressSlot !== null) {
                  removeCharacterFromHotbar(hotbarLongPressSlot);
                  setHotbarLongPressSlot(null);
                }
              }}
              data-testid="confirm-remove-from-hotbar"
            >
              Remove
            </Button>
          </div>
        </DialogContent>
      </Dialog>)}
      
      {/* GM Character Hotbar Selector Dialog */}
      {!isSandbox && (<Dialog open={hotbarSelectorOpen !== null} onOpenChange={(open) => !open && setHotbarSelectorOpen(null)}>
        <DialogContent className="bg-stone-900 border-stone-700 text-stone-200 max-w-md max-h-[70vh] flex flex-col">
          <DialogHeader>
            <DialogTitle className="text-amber-500">Select Character</DialogTitle>
            <DialogDescription className="text-stone-400">
              Choose a character to add to the hotbar slot
            </DialogDescription>
          </DialogHeader>
          <ScrollArea className="flex-1 pr-4">
            <div className="space-y-3 py-2">
              {characterFolders.map((folder) => {
                const folderChars = getCharactersInFolder(folder.id);
                if (folderChars.length === 0) return null;
                return (
                  <div key={folder.id} className="space-y-1">
                    <div className="flex items-center gap-2 text-sm text-stone-400 font-medium px-1">
                      <Folder className="h-4 w-4" />
                      {folder.name}
                    </div>
                    <div className="grid grid-cols-2 gap-2 pl-6">
                      {folderChars.map((char: any) => (
                        <button
                          key={char.id}
                          onClick={() => hotbarSelectorOpen !== null && addCharacterToHotbar(hotbarSelectorOpen, char.id)}
                          className="flex items-center gap-2 p-2 bg-stone-800 hover:bg-stone-700 border border-stone-700 rounded-lg transition-colors"
                          data-testid={`hotbar-select-char-${char.id}`}
                        >
                          {char.portrait ? (
                            <img src={char.portrait} alt={char.name} className="w-8 h-8 rounded-full object-cover" />
                          ) : (
                            <div className="w-8 h-8 rounded-full bg-stone-700 flex items-center justify-center">
                              <User className="h-4 w-4 text-stone-500" />
                            </div>
                          )}
                          <span className="text-sm text-stone-200 truncate">{char.name}</span>
                        </button>
                      ))}
                    </div>
                  </div>
                );
              })}
              
              {unfiledCharacters.length > 0 && (
                <div className="space-y-1">
                  <div className="flex items-center gap-2 text-sm text-stone-400 font-medium px-1">
                    <Users className="h-4 w-4" />
                    Unfiled Characters
                  </div>
                  <div className="grid grid-cols-2 gap-2 pl-6">
                    {unfiledCharacters.map((char: any) => (
                      <button
                        key={char.id}
                        onClick={() => hotbarSelectorOpen !== null && addCharacterToHotbar(hotbarSelectorOpen, char.id)}
                        className="flex items-center gap-2 p-2 bg-stone-800 hover:bg-stone-700 border border-stone-700 rounded-lg transition-colors"
                        data-testid={`hotbar-select-char-${char.id}`}
                      >
                        {char.portrait ? (
                          <img src={char.portrait} alt={char.name} className="w-8 h-8 rounded-full object-cover" />
                        ) : (
                          <div className="w-8 h-8 rounded-full bg-stone-700 flex items-center justify-center">
                            <User className="h-4 w-4 text-stone-500" />
                          </div>
                        )}
                        <span className="text-sm text-stone-200 truncate">{char.name}</span>
                      </button>
                    ))}
                  </div>
                </div>
              )}
              
              {(!characters || (characters as any[]).length === 0) && (
                <div className="text-center py-8 text-stone-500">
                  <Users className="h-8 w-8 mx-auto mb-2 opacity-50" />
                  <p>No characters in this campaign</p>
                </div>
              )}
            </div>
          </ScrollArea>
        </DialogContent>
      </Dialog>)}
      
      {/* Sandbox Player Hotbar */}
      {!spectatorMode && isSandbox && sandboxHotbarVisible && (
        <div className="fixed bottom-[calc(1rem+var(--sa-b))] left-1/2 -translate-x-1/2 z-[60] flex items-center gap-1 bg-stone-900/95 border border-stone-700/60 rounded-xl px-2 py-1.5 backdrop-blur-sm shadow-xl"
          data-testid="sandbox-hotbar">
          {sandboxHotbar.map((slot, idx) => (
            <div key={idx} className="relative">
              {slot.type === 'empty' ? (
                <button
                  className="w-12 h-12 rounded-lg bg-stone-800/60 border border-stone-700/40 border-dashed flex items-center justify-center text-stone-600 hover:text-stone-400 hover:border-stone-500 transition-colors"
                  onClick={() => setHotbarConfigSlot(idx)}
                  data-testid={`hotbar-slot-empty-${idx}`}
                >
                  <Plus className="h-4 w-4" />
                </button>
              ) : slot.type === 'roll' ? (
                <button
                  className="w-12 h-12 rounded-lg border border-stone-600/50 flex flex-col items-center justify-center gap-0.5 hover:brightness-110 transition-all active:scale-95"
                  style={{ backgroundColor: slot.buttonColor || '#d97706' }}
                  onClick={() => handleSandboxHotbarAction(slot)}
                  onContextMenu={(e) => { e.preventDefault(); const newSlots = [...sandboxHotbar]; newSlots[idx] = { type: 'empty' }; saveSandboxHotbar(newSlots); }}
                  title={`${slot.actorName}: ${slot.buttonLabel || 'Roll'}`}
                  data-testid={`hotbar-slot-roll-${idx}`}
                >
                  <Dices className="h-4 w-4 text-white/90" />
                  <span className="text-[9px] text-white/80 font-medium leading-none truncate max-w-[40px]">{slot.buttonLabel || 'Roll'}</span>
                </button>
              ) : slot.type === 'sheet' ? (
                <button
                  className="w-12 h-12 rounded-lg bg-stone-800 border border-stone-600/50 flex flex-col items-center justify-center gap-0.5 hover:bg-stone-700 transition-colors active:scale-95"
                  onClick={() => handleSandboxHotbarAction(slot)}
                  onContextMenu={(e) => { e.preventDefault(); const newSlots = [...sandboxHotbar]; newSlots[idx] = { type: 'empty' }; saveSandboxHotbar(newSlots); }}
                  title={slot.actorName || 'Sheet'}
                  data-testid={`hotbar-slot-sheet-${idx}`}
                >
                  <User className="h-4 w-4 text-amber-400" />
                  <span className="text-[9px] text-stone-300 font-medium leading-none truncate max-w-[40px]">{slot.actorName || 'Sheet'}</span>
                </button>
              ) : null}
            </div>
          ))}
          <button
            className="ml-1 w-6 h-12 rounded-lg bg-stone-800/60 border border-stone-700/40 flex items-center justify-center text-stone-500 hover:text-stone-300 transition-colors"
            onClick={() => setSandboxHotbarVisible(false)}
            data-testid="hotbar-hide-button"
          >
            <ChevronDown className="h-3 w-3" />
          </button>
        </div>
      )}

      {isSandbox && !sandboxHotbarVisible && (
        <button
          className="fixed bottom-[calc(0.5rem+var(--sa-b))] left-1/2 -translate-x-1/2 z-[60] px-3 py-1 bg-stone-900/80 border border-stone-700/40 rounded-full text-stone-400 text-xs hover:text-stone-200 transition-colors backdrop-blur-sm"
          onClick={() => setSandboxHotbarVisible(true)}
          data-testid="hotbar-show-button"
        >
          Hotbar
        </button>
      )}

      {/* Hotbar Configuration Dialog */}
      {hotbarConfigSlot !== null && (
        <div className="fixed inset-0 z-[70] flex items-center justify-center bg-black/50" onClick={() => setHotbarConfigSlot(null)}>
          <div className="bg-stone-900 border border-stone-700 rounded-xl p-4 w-80 max-h-96 overflow-y-auto shadow-2xl" onClick={(e) => e.stopPropagation()}>
            <h3 className="text-sm font-medium text-stone-200 mb-3">Configure Hotbar Slot</h3>
            <div className="space-y-3">
              <div className="text-xs text-stone-400 font-medium">Actor Sheets</div>
              {(sandboxActorsForHotbar || []).map((actor: any) => (
                <button key={actor.id}
                  className="w-full text-left px-3 py-2 rounded-lg bg-stone-800/60 hover:bg-stone-800 border border-stone-700/40 transition-colors"
                  onClick={() => {
                    const newSlots = [...sandboxHotbar];
                    newSlots[hotbarConfigSlot] = { type: 'sheet', actorId: actor.id, actorName: actor.name };
                    saveSandboxHotbar(newSlots);
                    setHotbarConfigSlot(null);
                  }}
                  data-testid={`hotbar-add-sheet-${actor.id}`}
                >
                  <div className="flex items-center gap-2">
                    <User className="h-4 w-4 text-amber-400" />
                    <span className="text-xs text-stone-200">{actor.name}</span>
                  </div>
                </button>
              ))}
              <div className="text-xs text-stone-400 font-medium mt-3">Roll Buttons</div>
              {(sandboxActorsForHotbar || []).map((actor: any) => {
                let actorData: any = {};
                try { actorData = JSON.parse(actor.data || '{}'); } catch {}
                const template = (sandboxTemplatesForHotbar || []).find((t: any) => t.id === actor.templateId);
                if (!template) return null;
                let tData: any = null;
                try { tData = migrateTemplateData(JSON.parse(template.data || '{}')); } catch {}
                if (!tData) return null;
                const buttonProps = Object.values(tData.properties || {}).filter((p: any) => p.type === 'button' && p.metadata?.buttonConfig?.rollFormula);
                const embeddedButtons: any[] = [];
                if (actorData.embeddedItems) {
                  for (const embItem of actorData.embeddedItems) {
                    const embTemplate = (sandboxTemplatesForHotbar || []).find((t: any) => t.id === embItem.templateId);
                    if (!embTemplate) continue;
                    let embTData: any = null;
                    try { embTData = migrateTemplateData(JSON.parse(embTemplate.data || '{}')); } catch {}
                    if (!embTData) continue;
                    const embBtns = Object.values(embTData.properties || {}).filter((p: any) => p.type === 'button' && p.metadata?.buttonConfig?.rollFormula);
                    for (const btn of embBtns) {
                      embeddedButtons.push({ ...btn as any, embeddedItemId: embItem.id, embeddedItemName: embItem.name, embItemTemplateId: embItem.templateId });
                    }
                  }
                }
                if (buttonProps.length === 0 && embeddedButtons.length === 0) return null;
                return (
                  <div key={actor.id} className="space-y-1">
                    <div className="text-xs text-stone-500 pl-1">{actor.name}</div>
                    {buttonProps.map((bp: any) => (
                      <button key={bp.key}
                        className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-stone-800 border border-stone-700/30 transition-colors flex items-center gap-2"
                        onClick={() => {
                          const newSlots = [...sandboxHotbar];
                          newSlots[hotbarConfigSlot!] = {
                            type: 'roll',
                            actorId: actor.id,
                            actorName: actor.name,
                            propertyKey: bp.key,
                            rollFormula: bp.metadata?.buttonConfig?.rollFormula || '',
                            buttonLabel: bp.metadata?.buttonConfig?.label || bp.metadata?.label || bp.key,
                            buttonColor: bp.metadata?.buttonConfig?.color || '#d97706',
                            templateId: actor.templateId,
                          };
                          saveSandboxHotbar(newSlots);
                          setHotbarConfigSlot(null);
                        }}
                        data-testid={`hotbar-add-roll-${actor.id}-${bp.key}`}
                      >
                        <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: bp.metadata?.buttonConfig?.color || '#d97706' }} />
                        <span className="text-xs text-stone-300">{bp.metadata?.buttonConfig?.label || bp.metadata?.label || bp.key}</span>
                      </button>
                    ))}
                    {embeddedButtons.map((eb: any) => (
                      <button key={`${eb.embeddedItemId}-${eb.key}`}
                        className="w-full text-left px-3 py-1.5 rounded-lg hover:bg-stone-800 border border-stone-700/30 transition-colors flex items-center gap-2"
                        onClick={() => {
                          const newSlots = [...sandboxHotbar];
                          newSlots[hotbarConfigSlot!] = {
                            type: 'roll',
                            actorId: actor.id,
                            actorName: actor.name,
                            propertyKey: eb.key,
                            rollFormula: eb.metadata?.buttonConfig?.rollFormula || '',
                            buttonLabel: eb.metadata?.buttonConfig?.label || eb.metadata?.label || eb.key,
                            buttonColor: eb.metadata?.buttonConfig?.color || '#d97706',
                            embeddedItemId: eb.embeddedItemId,
                            embeddedItemName: eb.embeddedItemName,
                            templateId: actor.templateId,
                          };
                          saveSandboxHotbar(newSlots);
                          setHotbarConfigSlot(null);
                        }}
                        data-testid={`hotbar-add-embroll-${eb.embeddedItemId}-${eb.key}`}
                      >
                        <div className="w-3 h-3 rounded-sm" style={{ backgroundColor: eb.metadata?.buttonConfig?.color || '#d97706' }} />
                        <span className="text-xs text-stone-300">{eb.embeddedItemName}: {eb.metadata?.buttonConfig?.label || eb.key}</span>
                      </button>
                    ))}
                  </div>
                );
              })}
            </div>
            <button className="mt-3 w-full py-1.5 text-xs text-stone-500 hover:text-stone-300 transition-colors" onClick={() => setHotbarConfigSlot(null)} data-testid="hotbar-config-cancel">Cancel</button>
          </div>
        </div>
      )}

      {/* Beacon Color Picker Dialog */}
      <Dialog open={beaconColorDialogOpen} onOpenChange={setBeaconColorDialogOpen}>
        <DialogContent className="bg-stone-900 border-stone-700 text-stone-200 max-w-sm">
          <DialogHeader>
            <DialogTitle className="text-amber-500 font-display text-xl">Choose Your Beacon Color</DialogTitle>
            <DialogDescription className="text-stone-400">
              Select a color for your beacon clicks on the battle map. Other players will see your beacons in this color.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 mt-4">
            <div className="flex items-center gap-4">
              <div 
                className="w-16 h-16 rounded-full border-2 border-stone-600"
                style={{ backgroundColor: pendingBeaconColor }}
              />
              <div className="flex-1 space-y-2">
                <Label htmlFor="beacon-color" className="text-stone-300">Pick a color</Label>
                <Input
                  id="beacon-color"
                  type="color"
                  value={pendingBeaconColor}
                  onChange={(e) => setPendingBeaconColor(e.target.value.toUpperCase())}
                  className="h-10 p-1 bg-stone-800 border-stone-700 cursor-pointer"
                  data-testid="input-beacon-color"
                />
              </div>
            </div>
            <div className="grid grid-cols-8 gap-2">
              {['#FF5500', '#FF0000', '#00FF00', '#0000FF', '#FFFF00', '#FF00FF', '#00FFFF', '#FBB524',
                '#E11D48', '#7C3AED', '#2563EB', '#059669', '#D97706', '#EC4899', '#8B5CF6', '#FFFFFF'].map((color) => (
                <button
                  key={color}
                  onClick={() => setPendingBeaconColor(color)}
                  className={`w-8 h-8 rounded-full border-2 transition-transform hover:scale-110 ${pendingBeaconColor === color ? 'border-amber-500 ring-2 ring-amber-500/50' : 'border-stone-600'}`}
                  style={{ backgroundColor: color }}
                  data-testid={`preset-color-${color.replace('#', '')}`}
                />
              ))}
            </div>
          </div>
          <div className="flex gap-2 justify-end mt-6">
            <Button
              variant="ghost"
              onClick={() => setBeaconColorDialogOpen(false)}
              className="text-stone-400 hover:text-stone-200"
              data-testid="button-cancel-beacon-color"
            >
              Cancel
            </Button>
            <Button
              onClick={() => updateBeaconColorMutation.mutate(pendingBeaconColor)}
              disabled={updateBeaconColorMutation.isPending}
              className="bg-amber-600 hover:bg-amber-700 text-white"
              data-testid="button-save-beacon-color"
            >
              {updateBeaconColorMutation.isPending ? <LoadingLogo className="h-4 w-4 mr-2" /> : null}
              Save Color
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {longPressedToken && (() => {
        const tokenChar = characters?.find((c: any) => c.id === longPressedToken.characterId);
        if (!tokenChar) return null;
        
        return (
          <div className="fixed top-[calc(1rem+var(--sa-t))] left-[calc(1rem+var(--sa-l))] z-[70] bg-stone-900/95 border border-stone-700 rounded-lg p-3 w-64 shadow-xl backdrop-blur-sm" data-testid="token-fog-settings">
            <div className="flex items-center justify-between mb-3">
              <div className="flex items-center gap-2">
                <Layers className="h-4 w-4 text-cyan-400" />
                <span className="text-sm font-bold text-stone-200">{tokenChar.name} Vision</span>
              </div>
              <button onClick={() => { setLongPressedToken(null); }} className="text-stone-500 hover:text-stone-300">
                <X className="h-4 w-4" />
              </button>
            </div>
            
            <div className="space-y-2">
              <div>
                <Label className="text-[10px] text-stone-500">Vision Type</Label>
                <select
                  defaultValue={tokenChar.visionType || 'normal'}
                  onChange={(e) => {
                    handleUpdateCharacterById(tokenChar.id, { visionType: e.target.value });
                  }}
                  className="w-full h-7 px-2 text-xs rounded-md border border-stone-700 bg-stone-800 text-stone-200"
                  data-testid="select-token-vision-type"
                >
                  <option value="normal">Normal</option>
                  <option value="darkvision">Darkvision</option>
                  <option value="blindsight">Blindsight</option>
                  <option value="truesight">Truesight</option>
                  <option value="tremorsense">Tremorsense</option>
                </select>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <div>
                  <Label className="text-[10px] text-stone-500">Day Vision (ft)</Label>
                  <Input
                    type="number"
                    defaultValue={tokenChar.dayVisionDistance || 120}
                    onBlur={(e) => {
                      handleUpdateCharacterById(tokenChar.id, { dayVisionDistance: parseInt(e.target.value) || 120 });
                    }}
                    className="h-7 text-xs bg-stone-800 border-stone-700 text-stone-200"
                    data-testid="input-token-day-vision"
                  />
                </div>
                <div>
                  <Label className="text-[10px] text-stone-500">Night Vision (ft)</Label>
                  <Input
                    type="number"
                    defaultValue={tokenChar.nightVisionDistance || 60}
                    onBlur={(e) => {
                      handleUpdateCharacterById(tokenChar.id, { nightVisionDistance: parseInt(e.target.value) || 60 });
                    }}
                    className="h-7 text-xs bg-stone-800 border-stone-700 text-stone-200"
                    data-testid="input-token-night-vision"
                  />
                </div>
              </div>
              <span className="text-[10px] text-stone-500 italic">Each grid square = 5ft</span>
            </div>
          </div>
        );
      })()}

      {dcSavePrompt && (() => {
        const targetChar = (characters as any[])?.find((c: any) => c.id === dcSavePrompt.targetCharacterId);
        const isNoneAttr = dcSavePrompt.saveAttribute === 'none' || !dcSavePrompt.saveAttribute;
        const attrMod = isNoneAttr ? 0 : (targetChar?.[dcSavePrompt.saveAttribute] || 0);
        const attrLabel = isNoneAttr ? '' : dcSavePrompt.saveAttribute.charAt(0).toUpperCase() + dcSavePrompt.saveAttribute.slice(1);

        const handleDcSaveRoll = () => {
          let roll1 = Math.floor(Math.random() * 20) + 1;
          let roll2 = Math.floor(Math.random() * 20) + 1;
          let finalRoll = roll1;
          let advText = '';
          const saveExhaustion = targetChar?.exhaustion || 0;
          // V3 shifts saving-throw disadvantage to level 5 (was 4 in V2/V1).
          const saveDisThreshold = isAAV3 ? 5 : 4;
          const saveExhaustionForcesDis = saveExhaustion >= saveDisThreshold;
          let saveAdv = dcSaveAdvantage;
          let saveDis = dcSaveDisadvantage;
          if (saveExhaustionForcesDis) saveDis = true;
          if (saveAdv && !saveDis) {
            finalRoll = Math.max(roll1, roll2);
            advText = ` (Adv: ${roll1}, ${roll2})`;
          } else if (saveDis && !saveAdv) {
            finalRoll = Math.min(roll1, roll2);
            advText = ` (Dis: ${roll1}, ${roll2})`;
          }
          const totalMod = attrMod + dcSaveModifier;
          const saveTotal = finalRoll + totalMod;
          const saveSuccess = saveTotal >= dcSavePrompt.saveDc;

          const resolver = saveRollResolverRef.current.get(dcSavePrompt.saveRequestId);
          if (resolver) {
            resolver({ saved: saveSuccess, roll: finalRoll, total: saveTotal });
            saveRollResolverRef.current.delete(dcSavePrompt.saveRequestId);
            setDcSavePrompt(null);
            setDcSaveModifier(0);
            setDcSaveAdvantage(false);
            setDcSaveDisadvantage(false);
            return;
          }

          gameWs.send({
            type: 'save_roll_result',
            campaignId: effectiveCampaignId,
            targetCharacterId: dcSavePrompt.targetCharacterId,
            saveRequestId: dcSavePrompt.saveRequestId,
            saved: saveSuccess,
            roll: finalRoll,
            total: saveTotal,
          });

          const resultText = `${targetChar?.name || 'Unknown'} ${attrLabel ? attrLabel + ' ' : ''}save vs ${dcSavePrompt.spellName}: d20(${finalRoll})${advText} + ${totalMod} = ${saveTotal} vs DC ${dcSavePrompt.saveDc} → ${saveSuccess ? 'SAVED' : 'FAILED'}`;
          gameWs.sendChatMessage(user?.id || '', targetChar?.name || user?.username || '', resultText, 'roll');

          toast({
            title: saveSuccess ? `Save Succeeded!` : `Save Failed!`,
            description: `Rolled ${saveTotal} vs DC ${dcSavePrompt.saveDc}`,
          });

          setDcSavePrompt(null);
          setDcSaveModifier(0);
          setDcSaveAdvantage(false);
          setDcSaveDisadvantage(false);
          return;
        };

        return (
          <TopLayerOverlay className="fixed inset-0 flex items-center justify-center bg-black/70" data-testid="dc-save-popup">
            <div className="bg-stone-900 border-2 border-red-600 rounded-xl p-6 max-w-sm w-full mx-4 space-y-4 shadow-2xl">
              <div className="text-center">
                <h3 className="text-lg font-bold text-red-400">{dcSavePrompt.spellName}</h3>
                <p className="text-sm text-stone-400">Cast by {dcSavePrompt.casterName}</p>
              </div>

              <div className="bg-stone-800 rounded-lg p-3 space-y-1">
                {!isNoneAttr && (
                  <div className="flex justify-between text-sm">
                    <span className="text-stone-400">Save Attribute:</span>
                    <span className="text-amber-400 font-bold">{attrLabel}</span>
                  </div>
                )}
                <div className="flex justify-between text-sm">
                  <span className="text-stone-400">DC:</span>
                  <span className="text-red-400 font-bold">{dcSavePrompt.saveDc}</span>
                </div>
                {dcSavePrompt.damage > 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-stone-400">Potential Damage:</span>
                  <span className="text-orange-400 font-bold">{dcSavePrompt.damage} {dcSavePrompt.damageType}</span>
                </div>
                )}
                {dcSavePrompt.damage === 0 && (
                <div className="flex justify-between text-sm">
                  <span className="text-stone-400">Damage:</span>
                  <span className="text-stone-500 italic">Rolled after saves</span>
                </div>
                )}
                <div className="flex justify-between text-sm">
                  <span className="text-stone-400">On Success:</span>
                  <span className="text-green-400 font-bold">{dcSavePrompt.saveSuccessEffect === 'none' || dcSavePrompt.saveSuccessEffect === 'no_effect' ? 'No Damage' : dcSavePrompt.saveSuccessEffect === 'quarter' ? 'Quarter Damage' : 'Half Damage'}</span>
                </div>
                <div className="flex justify-between text-sm">
                  <span className="text-stone-400">Your Modifier:</span>
                  <span className="text-blue-400 font-bold">{attrMod >= 0 ? '+' : ''}{attrMod}</span>
                </div>
              </div>

              <div className="space-y-3">
                <div>
                  <label className="text-xs text-stone-400">Extra Modifier</label>
                  <NumberInput
                    value={dcSaveModifier} fallback={0}
                    onChange={(v) => setDcSaveModifier(v ?? 0)}
                    className="w-full bg-stone-800 border border-stone-600 rounded px-3 py-1.5 text-sm text-stone-200"
                    data-testid="dc-save-modifier-input"
                  />
                </div>
                <div className="flex gap-4">
                  <label className="flex items-center gap-2 text-sm text-stone-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dcSaveAdvantage}
                      onChange={(e) => { setDcSaveAdvantage(e.target.checked); if (e.target.checked) setDcSaveDisadvantage(false); }}
                      className="rounded"
                      data-testid="dc-save-advantage-checkbox"
                    />
                    Advantage
                  </label>
                  <label className="flex items-center gap-2 text-sm text-stone-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={dcSaveDisadvantage}
                      onChange={(e) => { setDcSaveDisadvantage(e.target.checked); if (e.target.checked) setDcSaveAdvantage(false); }}
                      className="rounded"
                      data-testid="dc-save-disadvantage-checkbox"
                    />
                    Disadvantage
                  </label>
                </div>
                {(targetChar?.exhaustion || 0) >= (isAAV3 ? 5 : 4) && (
                  <div className="text-[11px] text-red-400 bg-red-900/20 border border-red-800/30 rounded px-2 py-1" data-testid="save-exhaustion-warning">
                    Exhaustion Lv{targetChar?.exhaustion}: Disadvantage on Saving Throws
                  </div>
                )}
              </div>

              <button
                onClick={handleDcSaveRoll}
                className="w-full py-3 bg-red-600 hover:bg-red-500 text-white font-bold rounded-lg text-lg transition-colors"
                data-testid="dc-save-roll-button"
              >
                Roll {attrLabel ? `${attrLabel} ` : ''}Save
              </button>
            </div>
          </TopLayerOverlay>
        );
      })()}

      {tutorialPromptVisible && (
        <TutorialPrompt onStart={startFullTutorial} onSkip={dismissTutorialPrompt} onClose={dismissTutorialPrompt} />
      )}
      {tutorialRun && (
        <TutorialRunner
          sections={tutorialRun.sections}
          onFinish={endTutorialRun}
          onSkip={endTutorialRun}
          onSectionComplete={handleTutorialSectionComplete}
        />
      )}
      {workspaceTutorialPromptVisible && (
        <TutorialPrompt
          onStart={startWorkspaceTutorial}
          onSkip={dismissWorkspaceTutorialPrompt}
          onClose={dismissWorkspaceTutorialPrompt}
          title="New to the Workspace?"
          body="Want a quick tour of opening and arranging notes here?"
          testId="tutorial-prompt-workspace"
        />
      )}
      {workspaceTutorialRun && (
        <TutorialRunner
          sections={workspaceTutorialRun}
          onFinish={endWorkspaceTutorialRun}
          onSkip={endWorkspaceTutorialRun}
          onSectionComplete={() => {}}
        />
      )}
    </div>
    </AgRoot>
  );
}
