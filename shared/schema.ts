import { sql } from "drizzle-orm";
import { pgTable, text, varchar, integer, bigint, timestamp, boolean, jsonb, real, doublePrecision, json, index, uniqueIndex, primaryKey, type AnyPgColumn } from "drizzle-orm/pg-core";
import { createInsertSchema } from "drizzle-zod";
import { z } from "zod";
import type { V3SpellComposition } from "./v3spells";
import type { CAWound, CAPhysiqueEffect, CARankScaling, CASocketedRune, CARuneBoost, CAConsumableWoundOption } from "./ca";

// Users table
// Express session store table (managed by connect-pg-simple). Defined here so
// drizzle-kit push does not drop it during schema syncs.
export const session = pgTable("session", {
  sid: varchar("sid").primaryKey().notNull(),
  sess: json("sess").notNull(),
  expire: timestamp("expire", { precision: 6, mode: "date" }).notNull(),
}, (table) => ({
  expireIdx: index("IDX_session_expire").on(table.expire),
}));

export const users = pgTable("users", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  email: text("email").notNull().unique(),
  username: text("username").notNull().unique(),
  name: text("name").notNull(),
  password: text("password").notNull(),
  avatarUrl: text("avatar_url"), // User profile picture
  bio: text("bio"), // Optional user bio
  theme: text("theme"), // Unused - the app now has a single fixed theme (Arcane Library), kept for backward compat
  isAdmin: boolean("is_admin").default(false), // Site administrator
  bannedAt: timestamp("banned_at"), // When user was banned (null = not banned)
  banExpiresAt: timestamp("ban_expires_at"), // When ban expires (null = permanent)
  banReason: text("ban_reason"), // Reason for the ban
  googleAccessToken: text("google_access_token"),
  googleRefreshToken: text("google_refresh_token"),
  googleTokenExpiry: timestamp("google_token_expiry"),
  googleEmail: text("google_email"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  // System slugs (e.g. "ca", "aa-v3") this user has already seen the My
  // Library guided tutorial for - My Library is account-wide, not scoped to
  // one campaign, so unlike the campaign tour this can't live on
  // campaignMembers.
  libraryTutorialSeenSystems: text("library_tutorial_seen_systems").array(),
  // The user's own keyboard shortcuts (action id -> key combos), the same in every campaign.
  keybinds: jsonb("keybinds").$type<Record<string, string[]>>(),
});

export const insertUserSchema = createInsertSchema(users).omit({
  id: true,
  createdAt: true,
});

export type InsertUser = z.infer<typeof insertUserSchema>;
export type User = typeof users.$inferSelect;

// Friend Requests table (pending friend requests)
export const friendRequests = pgTable("friend_requests", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  senderId: varchar("sender_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  recipientId: varchar("recipient_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  status: text("status").notNull().default("pending"), // "pending", "accepted", "declined"
  message: text("message"), // Optional message with request
  createdAt: timestamp("created_at").defaultNow().notNull(),
  respondedAt: timestamp("responded_at"),
}, (table) => ({
  uniqueRequest: uniqueIndex("friend_requests_sender_recipient_unique").on(
    table.senderId,
    table.recipientId
  ),
}));

export const insertFriendRequestSchema = createInsertSchema(friendRequests).omit({
  id: true,
  createdAt: true,
  respondedAt: true,
});

export type InsertFriendRequest = z.infer<typeof insertFriendRequestSchema>;
export type FriendRequest = typeof friendRequests.$inferSelect;

// Friendships table (confirmed friendships - bidirectional)
export const friendships = pgTable("friendships", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  friendId: varchar("friend_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  uniqueFriendship: uniqueIndex("friendships_user_friend_unique").on(
    table.userId,
    table.friendId
  ),
}));

export const insertFriendshipSchema = createInsertSchema(friendships).omit({
  id: true,
  createdAt: true,
});

export type InsertFriendship = z.infer<typeof insertFriendshipSchema>;
export type Friendship = typeof friendships.$inferSelect;

// Campaigns table
export const campaigns = pgTable("campaigns", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  inviteCode: text("invite_code").notNull().unique(),
  gmUserId: varchar("gm_user_id").notNull().references(() => users.id),
  gridSize: integer("grid_size").default(50).notNull(), // deprecated, kept for backward compat
  currentMap: text("current_map"), // deprecated, kept for backward compat
  activeSceneId: varchar("active_scene_id"),
  hotbarSlots: integer("hotbar_slots").default(5).notNull(), // Number of slots per hotbar (default 5)
  system: text("system").notNull().default("arcana-adventure"),
  defaultPanel: text("default_panel").default("characters"),
  is18Plus: boolean("is_18_plus").default(false).notNull(), // AA V3 mature-content gate; when off, profane spell names are censored
  inCombat: boolean("in_combat").default(false).notNull(),
  currentTurnCharacterId: varchar("current_turn_character_id"),
  // Recent dice-roll notifications for the pinned-roster player tracker
  // (most-recent-first, capped at 50). Persisted so the tracker's memory
  // survives a server restart/redeploy, not just a live in-memory cache -
  // it's cleared only when the GM clears chat.
  rollFeed: jsonb("roll_feed").$type<any[]>().notNull().default(sql`'[]'::jsonb`),
  // The Soundscape mix the GM last set — survives refreshes and restarts; only the GM stops it.
  soundscapeState: jsonb("soundscape_state").$type<any>(),
  // Which of this campaign's calendars the table is currently keeping time
  // on. Each calendar carries its own date, so switching between them and
  // back doesn't lose where you were on either.
  activeCalendarId: varchar("active_calendar_id"),
  // The table's one "now": a real-world day number with the time of day as a
  // fraction of it. A calendar is a way of reading this, not a place the date
  // lives, which is what lets the GM switch calendars without losing a day.
  calendarInstant: doublePrecision("calendar_instant"),
  // Swampy only: the GM's Fear pool, the other half of the Duality Dice. It
  // belongs to the table rather than to any character, so it lives here.
  swampyFear: integer("swampy_fear").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  lastPlayed: timestamp("last_played").defaultNow().notNull(),
});

export const insertCampaignSchema = createInsertSchema(campaigns).omit({
  id: true,
  createdAt: true,
  lastPlayed: true,
});

export type InsertCampaign = z.infer<typeof insertCampaignSchema>;
export type Campaign = typeof campaigns.$inferSelect;

// Scene Folders table (for organizing scenes within campaigns)
export const sceneFolders = pgTable("scene_folders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertSceneFolderSchema = createInsertSchema(sceneFolders).omit({
  id: true,
  createdAt: true,
});

export type InsertSceneFolder = z.infer<typeof insertSceneFolderSchema>;
export type SceneFolder = typeof sceneFolders.$inferSelect;

// Scenes table (for battlemap scenes within campaigns)
export const scenes = pgTable("scenes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  folderId: varchar("folder_id"), // Optional folder for organization
  name: text("name").notNull(),
  backgroundImage: text("background_image"),
  // Set when this Scene was auto-registered from a Map Maker map (via a Scene
  // note or the Map Maker toolbar) - lets us find an already-linked Scene for
  // that map instead of creating a duplicate on a second import. No DB FK
  // (mirrors the ammunitionTypeId/advancedItemTypeId convention elsewhere in
  // this schema) since maps aren't campaign-scoped and can be deleted independently.
  sourceMapId: varchar("source_map_id"),
  gridEnabled: boolean("grid_enabled").default(true).notNull(),
  gridType: text("grid_type").default("square").notNull(), // "square" or "hex"
  gridSize: integer("grid_size").default(50).notNull(),
  gridColor: text("grid_color").default("#ffffff").notNull(), // Hex color for grid lines
  gridThickness: real("grid_thickness").default(1).notNull(), // Line thickness in pixels
  gridOpacity: real("grid_opacity").default(0.4).notNull(), // 0.0 to 1.0
  gridOffsetX: integer("grid_offset_x").default(0).notNull(),
  gridOffsetY: integer("grid_offset_y").default(0).notNull(),
  defaultViewX: integer("default_view_x").default(0).notNull(),
  defaultViewY: integer("default_view_y").default(0).notNull(),
  defaultViewZoom: real("default_view_zoom").default(1).notNull(),
  defaultViewVersion: integer("default_view_version").default(0).notNull(), // 0 = legacy pixel offsets, 1 = world center coords
  inCombat: boolean("in_combat").default(false).notNull(), // Whether combat/initiative tracking is active
  currentTurnCharacterId: varchar("current_turn_character_id"), // Character whose turn it is
  // Fog of War settings
  fogEnabled: boolean("fog_enabled").default(false).notNull(),
  fogExploredMemory: boolean("fog_explored_memory").default(true).notNull(),
  fogTokenVision: boolean("fog_token_vision").default(true).notNull(),
  fogLightVision: boolean("fog_light_vision").default(true).notNull(),
  fogWallBlocking: boolean("fog_wall_blocking").default(true).notNull(),
  fogDoorBlocking: boolean("fog_door_blocking").default(true).notNull(),
  fogOpacity: real("fog_opacity").default(0.85).notNull(),
  fogExploredDimness: real("fog_explored_dimness").default(0.5).notNull(),
  fogTexture: text("fog_texture").default("solid").notNull(), // "solid", "clouds", "noise"
  fogState: text("fog_state"), // JSON string of grid-based fog state {cellSize, cells: {x_y: "hidden"|"explored"|"visible"}}
  feetPerCell: real("feet_per_cell").default(5).notNull(),
  // Day/Night system
  isDayTime: boolean("is_day_time").default(true).notNull(),
  globalLightLevel: real("global_light_level").default(1.0).notNull(), // 0.0 (pitch dark) to 1.0 (full daylight)
  // Stacked floors (see shared/battlemapLevels.ts). Empty = just the ground.
  levels: jsonb("levels").$type<import("./battlemapLevels").SceneLevel[]>().notNull().default(sql`'[]'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertSceneSchema = createInsertSchema(scenes).omit({
  id: true,
  createdAt: true,
});

export type InsertScene = z.infer<typeof insertSceneSchema>;
export type Scene = typeof scenes.$inferSelect;

// Campaign Members (players in campaigns)
export const campaignMembers = pgTable("campaign_members", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: text("role").notNull().default("player"), // "gm", "assistant_gm", or "player"
  trustedPlayer: boolean("trusted_player").default(false).notNull(), // Players with this flag can edit every field on their own character sheet that a GM can
  favorite: boolean("favorite").default(false).notNull(),
  assignedCharacterId: varchar("assigned_character_id"), // Character auto-assigned to player on load
  gmHotbar: text("gm_hotbar").array(), // Array of character IDs for GM's character hotbar
  beaconColor: text("beacon_color"), // RGB hex color for player's beacon clicks (e.g., "#FF5500")
  pinned: boolean("pinned").default(false).notNull(), // Shown in the top-of-screen party tracker bar (GM-controlled)
  joinedAt: timestamp("joined_at").defaultNow().notNull(),
  // Guided tutorial. Set the moment the intro prompt is skipped OR the tour
  // is finished - either way the prompt stops auto-showing for this
  // campaign. tutorialCompletedSections tracks which named sections (see
  // client/src/components/tutorial/tutorialSteps.ts) have been fully played
  // through at least once, purely so Settings can show per-section progress.
  tutorialDismissedAt: timestamp("tutorial_dismissed_at"),
  tutorialCompletedSections: text("tutorial_completed_sections").array(),
  // Same idea as tutorialDismissedAt, but for the separate Notes Workspace
  // mini-tutorial, which auto-shows the first time this member opens the
  // workspace rather than the campaign screen itself.
  tutorialWorkspaceDismissedAt: timestamp("tutorial_workspace_dismissed_at"),
});

export const insertCampaignMemberSchema = createInsertSchema(campaignMembers).omit({
  id: true,
  joinedAt: true,
});

export type InsertCampaignMember = z.infer<typeof insertCampaignMemberSchema>;
export type CampaignMember = typeof campaignMembers.$inferSelect;

// Campaign Bans (banned players who cannot rejoin)
export const campaignBans = pgTable("campaign_bans", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  bannedAt: timestamp("banned_at").defaultNow().notNull(),
  reason: text("reason"),
});

export const insertCampaignBanSchema = createInsertSchema(campaignBans).omit({
  id: true,
  bannedAt: true,
});

export type InsertCampaignBan = z.infer<typeof insertCampaignBanSchema>;
export type CampaignBan = typeof campaignBans.$inferSelect;

// Characters table (expanded for RPG features)
// Note: campaignId/userId are nullable to support admin character templates
export const characters = pgTable("characters", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }),
  userId: varchar("user_id").references(() => users.id, { onDelete: "cascade" }),
  worldId: varchar("world_id").references((): AnyPgColumn => worlds.id, { onDelete: "cascade" }), // World-scoped character (Task #120)
  isTemplate: boolean("is_template").notNull().default(false), // Admin character templates have this = true
  pinned: boolean("pinned").notNull().default(false), // GM-pinned directly to the top party tracker bar (for NPCs/characters with no owning player)
  name: text("name").notNull(),
  portrait: text("portrait"),
  class: text("class").default(""), // Kept for backward compat, not used in UI
  level: integer("level").default(1).notNull(),
  hp: integer("hp").notNull(),
  maxHp: integer("max_hp").notNull(),
  energy: integer("energy").notNull(),
  maxEnergy: integer("max_energy").notNull(),
  mana: integer("mana").notNull().default(0),
  maxMana: integer("max_mana").notNull().default(0),
  // C.A. only: Focus — spent to choose where a wound lands (see shared/ca.ts
  // CA_WOUND_LOCATION_FOCUS_COST). Max is formula-derived from Rank
  // (caMaxFocus) and kept in sync the same way maxHp is; current depletes
  // manually like Energy and resets to max on a long rest.
  focus: integer("focus").notNull().default(10),
  maxFocus: integer("max_focus").notNull().default(10),
  tempHp: integer("temp_hp").notNull().default(0),
  tempEnergy: integer("temp_energy").notNull().default(0),
  tempMana: integer("temp_mana").notNull().default(0),
  bonusMaxHp: integer("bonus_max_hp").notNull().default(0),
  bonusMaxEnergy: integer("bonus_max_energy").notNull().default(0),
  bonusMaxMana: integer("bonus_max_mana").notNull().default(0),
  // Race information
  race: text("race").notNull().default("Human"),
  size: text("size").notNull().default("Medium"),
  sizeBonus: integer("size_bonus").notNull().default(0),
  naturalArmor: integer("natural_armor").notNull().default(5),
  speed: integer("speed").notNull().default(30),
  flySpeed: integer("fly_speed").notNull().default(0),
  swimSpeed: integer("swim_speed").notNull().default(0),
  lifespan: integer("lifespan").notNull().default(100),
  // C.A. only, shown on the Overview tab: how much this character can carry,
  // set from their species and editable per-character afterward.
  carryWeight: integer("carry_weight").notNull().default(50),
  featTree: text("feat_tree").default(""), // Race-specific feat tree
  // Level-up HP tracking
  bonusHpFromLevelUps: integer("bonus_hp_from_level_ups").notNull().default(0), // Extra HP gained from level-up dice rolls
  lastLevelUpRolled: integer("last_level_up_rolled").notNull().default(1), // Last level at which HP was rolled
  // Level-up Energy tracking
  bonusEnergyFromLevelUps: integer("bonus_energy_from_level_ups").notNull().default(0), // Extra energy gained from level-up dice rolls
  lastEnergyLevelUpRolled: integer("last_energy_level_up_rolled").notNull().default(1), // Last level at which energy was rolled
  showHpBar: boolean("show_hp_bar").notNull().default(true),
  showEnergyBar: boolean("show_energy_bar").notNull().default(true),
  showManaBar: boolean("show_mana_bar").notNull().default(true),
  // GM-only toggle: when true, this character's real inventory is browsable
  // as a shop by other campaign members (Buy/Sell), using the same buy/sell
  // logic as a map-pin shop but sourced from real items instead of a curated
  // snapshot list. The shop's buying budget IS whatever currency-type items
  // this character actually holds - no separate tracked number.
  isShop: boolean("is_shop").notNull().default(false),
  classSkillPoints: integer("class_skill_points").notNull().default(0),
  ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  // New Attributes (range -2 to 5, mod equals value)
  might: integer("might").notNull().default(0),
  finesse: integer("finesse").notNull().default(0),
  wit: integer("wit").notNull().default(0),
  presence: integer("presence").notNull().default(0),
  will: integer("will").notNull().default(0),
  craft: integer("craft").notNull().default(0),
  // AA V3 attributes (might/finesse/will reuse the columns above)
  constitution: integer("constitution").notNull().default(0),
  anemos: integer("anemos").notNull().default(0),
  intelligence: integer("intelligence").notNull().default(0),
  // AA V3 fixed-list skills, stored as { [skillKey]: value }
  v3Skills: jsonb("v3_skills").$type<Record<string, number>>().notNull().default(sql`'{}'::jsonb`),
  // AA V3 permanent skill boosts granted by skill scrolls, stored as
  // { [skillKey]: amount }. These are FREE (excluded from the point budget);
  // they raise both the displayed/rolled modifier and the editor cap (5+boost),
  // so a boosted skill can exceed the normal +5 limit.
  v3SkillBoosts: jsonb("v3_skill_boosts").$type<Record<string, number>>().notNull().default(sql`'{}'::jsonb`),
  // C.A. only: freeform wounds pinned at a (x, y) position on the body
  // diagram, replacing HP entirely for this system. Purely descriptive/
  // GM-discretion — no mechanical stat derivation. See shared/ca.ts for the
  // CAWound shape.
  caWounds: jsonb("ca_wounds").$type<CAWound[]>().notNull().default(sql`'[]'::jsonb`),
  // C.A. only: which body diagram renders behind the wound markers. Defaults
  // to male; toggled from a subtle control shown only while editing the
  // Overview tab, never a prominent switch.
  caBodySex: text("ca_body_sex").notNull().default("male"),
  // C.A. only: a standalone numeric resource pool shown above the Energy
  // bar on the Overview tab. Just a bare number a player sets directly —
  // no current/max/temp split like Energy has.
  caEnergyPool: integer("ca_energy_pool").notNull().default(0),
  // C.A. only: how much energy the body is built to carry. It does NOT cap
  // the pool - a character can hold more, and being over it puts them in
  // overload, which the GM hangs effects off (caPhysiqueEffects below).
  // 0 means "not set", not a Physique of zero, so characters that predate the
  // field aren't permanently in overload. See caPhysiqueState in shared/ca.ts.
  caPhysique: integer("ca_physique").notNull().default(100),
  // C.A. only: what being over your Physique does to you. Same shape as a
  // wound's effects (a skill or movement target plus an amount) and applied
  // the same way, but only while the pool is actually over the Physique -
  // so they come and go on their own as the pool moves. GM-set.
  caPhysiqueEffects: jsonb("ca_physique_effects").$type<CAPhysiqueEffect[]>().notNull().default(sql`'[]'::jsonb`),
  // C.A. only: the bio block from the sheet. Birthday and languages are free
  // text on purpose - "February 11" and "English, Tana Ornis" are how players
  // write them, and neither wants a picker or a lookup table.
  caAge: integer("ca_age"),
  caBirthday: text("ca_birthday"),
  caLanguages: text("ca_languages"),
  // C.A. only: the character's Aura, which replaces the per-member beacon
  // colour everywhere C.A. used one - the battlemap ping, the tracker outline
  // and roll glow, the sheet's own outline. The shape is optional and is
  // animated in the aura colour; see CA_AURA_SHAPES in shared/ca.ts.
  caAuraColor: text("ca_aura_color"),
  caAuraShape: text("ca_aura_shape"),
  // The far end of the aura's gradient, and which way it runs. Null second
  // colour means the aura is a single colour.
  caAuraColor2: text("ca_aura_color2"),
  caAuraAngle: integer("ca_aura_angle"),
  // C.A. only: the name of this character's Ability - the one power that is
  // theirs alone. The Ability tab hangs off this: the character's ability
  // note is titled after it, and the ability's rolls are roll_entries rows
  // with ownerType 'ability' and this character's id as the owner.
  caAbilityName: text("ca_ability_name"),
  // A line or two under the name, on the tab itself - what the Ability is, in
  // short. The long write-up is the ability note; this is the label on the tin.
  caAbilityDescription: text("ca_ability_description"),
  // C.A. only: Cultivation - the Energy Type shown on the Ability tab. Null
  // means "use the species default" (systemSpecies/campaignSpecies.energyType);
  // once a player sets their own it overrides that default from then on.
  caEnergyType: text("ca_energy_type"),
  // --- Swampy ("The Lanterns Beyond the Veil") ---------------------------
  // Daggerheart's resource model: HP (the shared hp/maxHp columns) sits behind
  // two damage thresholds rather than absorbing damage directly, Armour Slots
  // are spent to step a hit down a tier, and Strain is one track covering
  // physical, mental, emotional and magical pressure. Hope is the player's
  // side of the Duality Dice; the GM's Fear pool lives on the campaign.
  swampyHope: integer("swampy_hope").notNull().default(2),
  swampyStrain: integer("swampy_strain").notNull().default(0),
  swampyMaxStrain: integer("swampy_max_strain").notNull().default(6),
  swampyArmourSlots: integer("swampy_armour_slots").notNull().default(0),
  swampyMaxArmourSlots: integer("swampy_max_armour_slots").notNull().default(0),
  swampyMajorThreshold: integer("swampy_major_threshold").notNull().default(8),
  swampySevereThreshold: integer("swampy_severe_threshold").notNull().default(16),
  // Freeform phrases the player can spend a Hope to add to a relevant roll,
  // in place of a fixed skill list. See SwampyExperience in shared/swampy.ts.
  swampyExperiences: jsonb("swampy_experiences").$type<{ id: string; name: string; modifier: number }[]>().notNull().default(sql`'[]'::jsonb`),
  // Warrens this character can currently reach and draw from. The Access
  // check is the first of the four run on every Status.
  swampyWarrenIds: text("swampy_warren_ids").array().notNull().default(sql`ARRAY[]::text[]`),
  // Left from when Swampy was a copy of C.A. and used its pinned-wound model.
  // Daggerheart HP replaced that; the columns stay so no data is dropped from
  // a character made before the change, but nothing reads them any more.
  swampyWounds: jsonb("swampy_wounds").$type<unknown[]>().notNull().default(sql`'[]'::jsonb`),
  swampyBodySex: text("swampy_body_sex").notNull().default("male"),
  swampyEnergyPool: integer("swampy_energy_pool").notNull().default(0),
  // AA V3 spell crafting: tokens spent to create spells; max = Anemos, refills on long rest
  spellCreationTokens: integer("spell_creation_tokens").notNull().default(0),
  // AA V3 weapon techniques: technique ids this character has unlocked by
  // spending class skill points on the weapon item's Unlock button. Unlocks are
  // GLOBAL per character — a technique unlocked on one weapon is usable from
  // every weapon that grants it.
  v3UnlockedTechniqueIds: text("v3_unlocked_technique_ids").array().notNull().default(sql`ARRAY[]::text[]`),
  // Legacy attributes (kept for backward compatibility)
  agility: integer("agility").notNull().default(0),
  charisma: integer("charisma").notNull().default(0),
  strength: integer("strength").notNull().default(0),
  wisdom: integer("wisdom").notNull().default(0),
  arcana: integer("arcana").notNull().default(0),
  concentration: integer("concentration").notNull().default(0),
  // Skills (range -2 to 5)
  skillAgility: integer("skill_agility").notNull().default(0),
  skillArcana: integer("skill_arcana").notNull().default(0),
  skillCharisma: integer("skill_charisma").notNull().default(0),
  skillConcentration: integer("skill_concentration").notNull().default(0),
  skillDeception: integer("skill_deception").notNull().default(0),
  skillHistory: integer("skill_history").notNull().default(0),
  skillIntimidation: integer("skill_intimidation").notNull().default(0),
  skillInvestigation: integer("skill_investigation").notNull().default(0),
  skillMedicine: integer("skill_medicine").notNull().default(0),
  skillPerception: integer("skill_perception").notNull().default(0),
  skillSleightOfHand: integer("skill_sleight_of_hand").notNull().default(0),
  skillStealth: integer("skill_stealth").notNull().default(0),
  skillStrength: integer("skill_strength").notNull().default(0),
  skillWisdom: integer("skill_wisdom").notNull().default(0),
  skillCulture: integer("skill_culture").notNull().default(0),
  skillSurvival: integer("skill_survival").notNull().default(0),
  skillBeastHandling: integer("skill_beast_handling").notNull().default(0),
  // Point cancellation settings (0-2 range, how many negative points are cancelled)
  cancelledAttrPoints: integer("cancelled_attr_points").notNull().default(0),
  cancelledSkillPoints: integer("cancelled_skill_points").notNull().default(0),
  // Exhaustion (0-7 scale)
  exhaustion: integer("exhaustion").notNull().default(0),
  // Vision settings
  visionType: text("vision_type").default("normal").notNull(), // "normal", "darkvision", "blindsight", "truesight", "tremorsense"
  dayVisionDistance: integer("day_vision_distance").default(60).notNull(), // Vision distance in feet during day
  nightVisionDistance: integer("night_vision_distance").default(30).notNull(), // Vision distance in feet during night/dark
  specialVisionNotes: text("special_vision_notes"), // Freeform notes about special vision abilities
  // Background/notes
  nickname: text("nickname"), // Optional nickname to display on tokens instead of character name
  hasMotivation: boolean("has_motivation").default(false).notNull(),
  biography: text("biography"),
  gmNotes: text("gm_notes"),
  // Folder organization
  folderId: varchar("folder_id"), // References characterFolders.id but nullable for unfiled characters
  // Legacy inventory (kept for backward compatibility, use items table for new features)
  inventory: text("inventory").array().default(sql`ARRAY[]::text[]`).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertCharacterSchema = createInsertSchema(characters).omit({
  id: true,
  createdAt: true,
});

export type InsertCharacter = z.infer<typeof insertCharacterSchema>;
export type Character = typeof characters.$inferSelect;

// Tokens table (for battlemap)
export const tokens = pgTable("tokens", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  sceneId: varchar("scene_id").references(() => scenes.id, { onDelete: "cascade" }),
  characterId: varchar("character_id").references(() => characters.id, { onDelete: "cascade" }),
  type: text("type").notNull(), // "player" or "enemy"
  x: real("x").notNull(),
  y: real("y").notNull(),
  image: text("image").notNull(),
  isInvisible: boolean("is_invisible").default(false).notNull(), // GM sees 40% opacity, non-edit users see nothing
  // Vision overrides
  isBlind: boolean("is_blind").default(false).notNull(), // Token cannot see anything
  visionOverrideDistance: integer("vision_override_distance"), // Temporary vision distance override (null = use character default)
  visionOverrideType: text("vision_override_type"), // Temporary vision type override (null = use character default)
  lightRadius: integer("light_radius"), // Light emitted by this token (e.g. torch)
  lightColor: text("light_color").default("#ffcc44"), // Color of token-emitted light
  lightIntensity: real("light_intensity").default(1.0), // 0.0-1.0 intensity of token light
  // Height above the ground in feet; decides which battlemap level the token stands on.
  elevation: real("elevation").default(0).notNull(),
  // Agnostic system: the note this token stands for (portrait + live resource bars).
  agnosticNoteId: varchar("agnostic_note_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertTokenSchema = createInsertSchema(tokens).omit({
  id: true,
  createdAt: true,
});

export type InsertToken = z.infer<typeof insertTokenSchema>;
export type Token = typeof tokens.$inferSelect;

// Thrown Items table (for throwable items placed on the battle map)
export const thrownItems = pgTable("thrown_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sceneId: varchar("scene_id").notNull().references(() => scenes.id, { onDelete: "cascade" }),
  itemId: varchar("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  characterId: varchar("character_id").notNull().references(() => characters.id, { onDelete: "cascade" }), // Who threw it
  x: real("x").notNull(), // Grid x position
  y: real("y").notNull(), // Grid y position
  attachedToTokenId: varchar("attached_to_token_id").references(() => tokens.id, { onDelete: "cascade" }), // If attached to a token
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertThrownItemSchema = createInsertSchema(thrownItems).omit({
  id: true,
  createdAt: true,
});

export type InsertThrownItem = z.infer<typeof insertThrownItemSchema>;
export type ThrownItem = typeof thrownItems.$inferSelect;

// Character Folders (for organizing characters in campaigns)
export const characterFolders = pgTable("character_folders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertCharacterFolderSchema = createInsertSchema(characterFolders).omit({
  id: true,
  createdAt: true,
});

export type InsertCharacterFolder = z.infer<typeof insertCharacterFolderSchema>;
export type CharacterFolder = typeof characterFolders.$inferSelect;

// Character Template Folders (for organizing admin character templates)
export const characterTemplateFolders = pgTable("character_template_folders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertCharacterTemplateFolderSchema = createInsertSchema(characterTemplateFolders).omit({
  id: true,
  createdAt: true,
});

export type InsertCharacterTemplateFolder = z.infer<typeof insertCharacterTemplateFolderSchema>;
export type CharacterTemplateFolder = typeof characterTemplateFolders.$inferSelect;

// Chat Messages table
export const chatMessages = pgTable("chat_messages", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  userId: varchar("user_id").references(() => users.id, { onDelete: "set null" }),
  sender: text("sender").notNull(), // Display name
  text: text("text").notNull(),
  type: text("type").notNull().default("chat"), // "chat" or "system" or "roll" or "whisper"
  recipientId: varchar("recipient_id").references(() => users.id, { onDelete: "set null" }),
  recipientName: text("recipient_name"),
  // The picture the sender wore at the time: the character they were playing
  // when they sent it, or their own if they weren't playing one. Stamped on
  // the way in rather than worked out on the way out, so reassigning a player
  // to another character doesn't go back and rewrite everything they ever
  // said. Null on anything sent before this existed and on messages with no
  // sender (system lines); the chat falls back to working it out live.
  senderAvatar: text("sender_avatar"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertChatMessageSchema = createInsertSchema(chatMessages).omit({
  id: true,
  createdAt: true,
});

export type InsertChatMessage = z.infer<typeof insertChatMessageSchema>;
export type ChatMessage = typeof chatMessages.$inferSelect;

// Character-to-character trades. Each row is one in-progress or completed
// trade session between exactly two characters. Both offer lists are edited
// freely until that side locks; once both are locked, both must accept
// before anything transfers - a deny (or an unlock) at any point ends the
// negotiation without moving a single item.
export const characterTrades = pgTable("character_trades", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  characterAId: varchar("character_a_id").notNull().references(() => characters.id, { onDelete: "cascade" }),
  characterBId: varchar("character_b_id").notNull().references(() => characters.id, { onDelete: "cascade" }),
  // `name` is a display-only snapshot taken when the offer was set - never
  // trusted for the actual transfer, which always re-reads the real item by
  // itemId. It exists so the OTHER side of the trade (who can't query this
  // character's inventory) can still see what's being offered by name.
  offerA: jsonb("offer_a").$type<{ itemId: string; quantity: number; name?: string }[]>().notNull().default(sql`'[]'::jsonb`),
  offerB: jsonb("offer_b").$type<{ itemId: string; quantity: number; name?: string }[]>().notNull().default(sql`'[]'::jsonb`),
  lockedA: boolean("locked_a").notNull().default(false),
  lockedB: boolean("locked_b").notNull().default(false),
  acceptedA: boolean("accepted_a").notNull().default(false),
  acceptedB: boolean("accepted_b").notNull().default(false),
  status: text("status").notNull().default("open"), // 'open' | 'completed' | 'denied' | 'cancelled'
  // Snapshot of exactly what changed hands, kept after completion so the GM
  // can reveal it later even though the live offer lists mean nothing once
  // items have already moved.
  completedSummary: jsonb("completed_summary").$type<{
    aGave: { name: string; quantity: number }[];
    bGave: { name: string; quantity: number }[];
  } | null>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertCharacterTradeSchema = createInsertSchema(characterTrades).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertCharacterTrade = z.infer<typeof insertCharacterTradeSchema>;
export type CharacterTrade = typeof characterTrades.$inferSelect;

// Password Reset Tokens table
export const passwordResetTokens = pgTable("password_reset_tokens", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  expiresAt: timestamp("expires_at").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertPasswordResetTokenSchema = createInsertSchema(passwordResetTokens).omit({
  id: true,
  createdAt: true,
});

export type InsertPasswordResetToken = z.infer<typeof insertPasswordResetTokenSchema>;
export type PasswordResetToken = typeof passwordResetTokens.$inferSelect;

// Items table (for inventory system)
export const items = pgTable("items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  characterId: varchar("character_id").references(() => characters.id, { onDelete: "cascade" }), // Null for campaign template items
  campaignId: varchar("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }), // For campaign template items
  worldId: varchar("world_id").references((): AnyPgColumn => worlds.id, { onDelete: "cascade" }), // World-scoped library item (Task #120)
  createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }), // Track which GM created this item (for GM library items)
  containerId: varchar("container_id").references((): AnyPgColumn => items.id, { onDelete: "cascade" }), // For nested inventories
  isTemplate: boolean("is_template").default(false).notNull(), // True for campaign item templates
  isLiveTemplate: boolean("is_live_template").default(false).notNull(), // True for admin-managed live templates whose roll edits propagate to all linked items
  // For live Roll Templates only: positions the entire template's inherited rolls
  // among the owner's other rolls (lower = higher up). Default 1.
  templatePriority: integer("template_priority").default(1).notNull(),
  // For live Roll Templates only: when true, the template's inherited rolls render
  // as one contiguous group ordered by their own per-roll priorities, anchored at
  // `templatePriority` in the owner's list. When false, inherited rolls participate
  // in the owner's overall priority sort like any other roll. Default false.
  templateUseOwnOrder: boolean("template_use_own_order").default(false).notNull(),
  name: text("name").notNull(),
  image: text("image"),
  description: text("description"), // GM only editable
  rules: text("rules"), // Rules text, GM only editable
  rulesVisible: boolean("rules_visible").default(true).notNull(), // Whether rules are visible to players
  // Section keys the GM has hidden on this item's own sheet (e.g. "when-used",
  // "effects", "rolls") - never "identity" or "handling", which always show.
  hiddenSections: text("hidden_sections").array().default(sql`ARRAY[]::text[]`).notNull(),
  damage: text("damage"), // Dice notation e.g. "1d8"
  damageType: text("damage_type"), // Sharp, Blunt, Piercing, Flame, Frost, Storm, Tide, Stone, Flux, Light, Dark, Sound, Health
  mod: integer("mod").default(0), // Flat bonus added after dice roll
  range: integer("range"), // In feet
  aoe: text("aoe"), // Area of effect type: cone, sphere, line, cube, cylinder, or null for none
  attribute: text("attribute"), // Attribute used for attack rolls (might, finesse, wit, presence, will, craft)
  size: text("size"), // Item size
  isHeavy: boolean("is_heavy").default(false).notNull(), // Heavy or Light - if heavy, cannot carry another weapon
  ammunitionType: text("ammunition_type"), // Type of ammunition: "arrow", "bolt", "bullet", "dart", etc. (only for itemType === 'ammunition')
  weaponCategory: text("weapon_category"), // Category for ranged weapons: "bow", "crossbow", "sling", "firearm", etc.
  breakChance: integer("break_chance").default(10).notNull(), // 0-100 percentage chance ammunition breaks on use
  // AA V3 only — references v3_ammunition_types.id. On an ammunition item this is
  // the type the item IS; on a weapon it's the type the weapon USES (a non-null
  // value marks the weapon as ranged / ammo-requiring). No DB FK (mirrors advancedItemTypeId).
  ammunitionTypeId: varchar("ammunition_type_id"),
  // Flat whole-number monetary value of this item. For an itemType:'currency'
  // item this IS its per-unit worth (e.g. a "Gold Coin" item has price: 100);
  // for any other item it's simply what it's worth, used by shops to compute
  // buy/sell cost. There is no denomination/currency multiplier anymore -
  // value is a single unified number across every currency a GM invents.
  price: integer("price").default(0).notNull(),
  itemWeight: real("item_weight").default(0).notNull(), // In pounds
  quantity: integer("quantity").default(1).notNull(),
  durability: integer("durability").default(10).notNull(), // 0-10
  // AA V3 only: an item's maximum durability. Removing a socketed rune
  // permanently lowers this by the rune's remove cost; current durability is
  // then clamped to it. Defaults to 10 to mirror the legacy 0-10 scale.
  maxDurability: integer("max_durability").default(10).notNull(),
  // AA V3 only: per-item repair cost. repairAmount is the durability restored
  // per repair (capped at maxDurability); repairIngredients are the inventory
  // items consumed each repair. The crafter's repair recipe only declares which
  // advanced item types it can repair — the cost lives here, on the item.
  repairAmount: integer("repair_amount").default(0).notNull(),
  repairIngredients: jsonb("repair_ingredients").$type<{ itemId: string | null; itemName: string; quantity: number }[]>().default(sql`'[]'::jsonb`).notNull(),
  itemType: text("item_type").notNull(), // "weapon", "armor", "consumable", "utility", "container", "currency", "rune" (aa-v3), "miscellaneous" (aa-v3), "beast_orb" (ca)
  rarity: text("rarity").default("common").notNull(), // "common", "uncommon", "rare", "epic", "legendary"
  isContainer: boolean("is_container").default(false).notNull(),
  carryCapacity: integer("carry_capacity").default(0), // Additional carry capacity if container, affects max carry weight
  isEquipped: boolean("is_equipped").default(false).notNull(),
  // C.A. only: a Beast Orb absorbed into the character's Ability page. The
  // item row is kept exactly as-is (nothing deleted) so its rolls and its
  // entity-note keep working unmodified - this flag just hides it from the
  // normal inventory list while it's "inside" the character, and un-setting
  // it is the entire undo (the item just reappears, unchanged).
  isAbsorbed: boolean("is_absorbed").default(false).notNull(),
  // GM-only: excludes this item from its owning character's shop listing
  // when that character has isShop enabled. The item stays real inventory
  // either way - this only controls whether it shows up for sale.
  hiddenFromShop: boolean("hidden_from_shop").default(false).notNull(),
  // Armor-specific fields
  armorSlot: text("armor_slot"), // "helm", "chest", "arm", "legs", "boots" - which body part the armor covers
  armorBonus: integer("armor_bonus").default(0), // Bonus to DC when equipped
  damageReduction: integer("damage_reduction").default(0), // Amount of damage reduction
  damageReductionType: text("damage_reduction_type"), // Damage type reduced: Sharp, Blunt, Piercing, Flame, Frost, Storm, Tide, Stone, Flux, Light, Dark, Sound
  grantsDcBonus: boolean("grants_dc_bonus").default(false).notNull(),
  dcBonusValue: integer("dc_bonus_value").default(0),
  // AA V3 only: armor boosts. List of {target, amount} where target is a V3
  // attribute key or V3 skill key. Equipping the armor adds the amount to that
  // attribute/skill. V3 armor uses this instead of armorBonus/damageReduction.
  v3ArmorBoosts: jsonb("v3_armor_boosts").$type<{ target: string; amount: number }[]>().default(sql`'[]'::jsonb`),
  weight: text("weight").default("light"), // Legacy field
  // Ration servings for consumables (used for rest mechanics)
  // null or 0 means not a ration, positive values indicate how many rations this item provides
  rationServings: integer("ration_servings").default(0),
  // Damaging consumable - when true, consumable can be rolled like a weapon (attack/damage rolls)
  isDamaging: boolean("is_damaging").default(false).notNull(),
  isDetonatable: boolean("is_detonatable").default(false).notNull(),
  detonateAoeShape: text("detonate_aoe_shape"),
  detonateAoeRange: integer("detonate_aoe_range").default(15),
  // AA V3 consumable "use effect" — signed deltas applied to the consumer when
  // the item is used (positive = gain, negative = loss). 0 = no change.
  consumableHpChange: integer("consumable_hp_change").default(0),
  consumableManaChange: integer("consumable_mana_change").default(0),
  consumableEnergyChange: integer("consumable_energy_change").default(0),
  consumableEffectDescription: text("consumable_effect_description"),
  // C.A. only: a menu of effect options this consumable offers when used -
  // see shared/ca.ts CAConsumableWoundOption. Each is either a wound heal/
  // deal or an HP heal (flat or dice). The player picks one on use, and for
  // a wound heal picks which of their own wounds it applies to. Empty for
  // every other system, and for a C.A. item that isn't one.
  consumableWoundOptions: jsonb("consumable_wound_options").$type<CAConsumableWoundOption[]>().default(sql`'[]'::jsonb`).notNull(),
  // Item effect toggle - when true, allows linking token effects to this weapon/item
  canApplyEffects: boolean("can_apply_effects").default(false).notNull(), // Enables item to apply token effects on hit
  // Modifiers the item grants its holder: {id, target, amount, trigger} where
  // trigger is "equipped" (live only while worn/wielded) or "carried" (live
  // for as long as it is in the inventory at all). Optional - most items have
  // none - and any number of them.
  effects: jsonb("effects").$type<{ id: string; target: string; amount: number; trigger: string }[]>().default(sql`'[]'::jsonb`).notNull(),
  // Spellbook capacity (AA V3 only): maximum number of crafted/pre-loaded spells
  // a spellbook item may hold. 0 means unlimited.
  maxSpells: integer("max_spells").default(10).notNull(),
  system: text("system").notNull().default("arcana-adventure"),
  isArchived: boolean("is_archived").default(false).notNull(),
  // AA V3 only: optional tag linking this item to one Advanced Item Type
  // (e.g. "Metal Weapon"). Used by crafter repair recipes to determine which
  // items a recipe may repair. Null = untagged.
  advancedItemTypeId: varchar("advanced_item_type_id"),
  templateItemId: varchar("template_item_id").references(() => items.id, { onDelete: "set null" }),
  // AA V3 only: technique groups assigned to a weapon. The weapon grants every
  // technique contained in these groups (subject to per-technique unlock
  // requirements). Stored as an array of v3_technique_groups ids; copies with
  // the item row when a template item is granted to a character.
  v3TechniqueGroupIds: text("v3_technique_group_ids").array().default(sql`ARRAY[]::text[]`),
  // ---- AA V3 scroll effect (scroll items only) -----------------------------
  // A V3 scroll does exactly ONE of three things when used; the scroll is
  // consumed in every case. Default 'spell' preserves the legacy behavior.
  scrollEffectMode: text("scroll_effect_mode").default("spell").notNull(), // 'spell' | 'knowledge' | 'skill'
  scrollKnowledgeName: text("scroll_knowledge_name"), // knowledge mode: Knowledge granted
  scrollKnowledgeAttribute: text("scroll_knowledge_attribute").default("intelligence"), // parent attr for the granted Knowledge
  scrollKnowledgeValue: integer("scroll_knowledge_value").default(0), // value for the granted Knowledge
  scrollSkillKey: text("scroll_skill_key"), // skill mode: which of the 14 V3 skills
  scrollSkillAmount: integer("scroll_skill_amount").default(1), // skill mode: boost amount (raises modifier AND cap)
  // ---- AA V3 rune config (rune items only) ---------------------------------
  runeTargetItemType: text("rune_target_item_type").default("any"), // host item type a rune can socket into ('any' = all)
  // Stat effects applied to the host while the rune is socketed. Each is a
  // {target, amount} where target is a host-item stat key (see V3_RUNE_STAT_TARGETS).
  runeStatEffects: jsonb("rune_stat_effects").$type<{ target: string; amount: number }[]>().default(sql`'[]'::jsonb`),
  runeRemoveDurabilityCost: integer("rune_remove_durability_cost").default(1), // max-durability lost when removed
  runeUnremovable: boolean("rune_unremovable").default(false).notNull(),
  runeUseMode: text("rune_use_mode").default("none"), // 'none' (RP only) | 'skill_check'
  runeSkillKey: text("rune_skill_key"), // skill_check mode: which V3 skill
  runeSkillAdjustment: integer("rune_skill_adjustment").default(0), // skill_check mode: +/- to the roll
  runeWeaponDamageLevelBonus: integer("rune_weapon_damage_level_bonus").default(0), // weapon-targeted: +base damage levels (stacks)
  // ---- AA V3 socketed runes (host items) -----------------------------------
  // Snapshotted runes currently socketed into THIS item. Snapshotting lets the
  // effects + use-panel work without the original rune item still existing.
  socketedRunes: jsonb("socketed_runes").$type<{
    slotIndex: number;
    runeItemId?: string | null;
    name: string;
    image?: string | null;
    description?: string | null;
    statEffects: { target: string; amount: number }[];
    useMode: string;
    skillKey?: string | null;
    skillAdjustment: number;
    weaponDamageLevelBonus: number;
    removable: boolean;
    removeDurabilityCost: number;
  }[]>().default(sql`'[]'::jsonb`),
  // ---- C.A. item rework ------------------------------------------------
  // Every item's Rank tag — an index into the same 25-rung ladder a
  // character's Rank reads (shared/ca.ts CA_RANK_LADDER). Null = unranked.
  // Only C.A. surfaces this; harmless/unused on any other system's items.
  itemRank: integer("item_rank"),
  // How a rank-scalable stat grows as itemRank climbs — one optional config
  // per scalable stat, authored by the GM (see shared/ca.ts CARankScaling).
  priceScaling: jsonb("price_scaling").$type<CARankScaling | null>().default(sql`null`),
  armorBonusScaling: jsonb("armor_bonus_scaling").$type<CARankScaling | null>().default(sql`null`),
  carryCapacityScaling: jsonb("carry_capacity_scaling").$type<CARankScaling | null>().default(sql`null`),
  // C.A. only: a weapon's own numeric base damage (distinct from the generic
  // dice-string `damage` column other systems use), rank-scalable.
  caBaseDamage: integer("ca_base_damage").default(0).notNull(),
  caBaseDamageScaling: jsonb("ca_base_damage_scaling").$type<CARankScaling | null>().default(sql`null`),
  // C.A. only: a weapon's handedness — melee one/two-handed, or ranged
  // (ranged weapons declare their required ammo type via ammunitionType).
  caWeaponHandedness: text("ca_weapon_handedness"), // 'one_handed' | 'two_handed' | 'ranged'
  // C.A. only: an armor's wound-reduction — how many severity steps (Severe
  // -> Moderate -> Minor -> none) it lowers a wound by. 0 (the default)
  // means the armor doesn't touch wound severity at all.
  caWoundReductionSteps: integer("ca_wound_reduction_steps").default(0).notNull(),
  caWoundReductionStepsScaling: jsonb("ca_wound_reduction_steps_scaling").$type<CARankScaling | null>().default(sql`null`),
  // C.A. only: an ammunition item's damage boost — only applies while both it
  // and a matching weapon are equipped (see shared/ca.ts; enforcement is a
  // player/GM call, not automated).
  ammoDamageBoost: integer("ammo_damage_boost").default(0).notNull(),
  ammoDamageBoostScaling: jsonb("ammo_damage_boost_scaling").$type<CARankScaling | null>().default(sql`null`),
  // C.A. only: which of the two container behaviors this item is — a
  // Backpack (raises the wearer's own carry limit while equipped, via the
  // generic `effects` column) or a Storage Ring (its own separate weight
  // limit via the existing isContainer/carryCapacity/containerId mechanic).
  caContainerKind: text("ca_container_kind").default("backpack").notNull(), // 'backpack' | 'storage_ring'
  // Deprecated: C.A. runes are no longer slot-limited - any number can be
  // attached (see caRuneSockets below). Column kept, unused, rather than
  // dropped outright.
  runeSlotCount: integer("rune_slot_count").default(0).notNull(),
  // C.A. only, rune items only: what THIS rune grants once socketed — the
  // GM-authored list (see shared/ca.ts CARuneBoost). Snapshotted into the
  // host's caRuneSockets entry at socket time, so editing a rune afterward
  // doesn't retroactively change what's already socketed elsewhere.
  caRuneBoosts: jsonb("ca_rune_boosts").$type<CARuneBoost[]>().default(sql`'[]'::jsonb`).notNull(),
  // C.A. only: runes currently socketed into this item — C.A.'s own
  // independent socketing model (see shared/ca.ts CASocketedRune), distinct
  // from AA-V3's `socketedRunes` column above.
  caRuneSockets: jsonb("ca_rune_sockets").$type<CASocketedRune[]>().default(sql`'[]'::jsonb`).notNull(),
  // Soundscape: a library sound (shared/soundscape.ts id) played for the
  // whole table when this item is used.
  useSoundId: text("use_sound_id"),
});

export const insertItemSchema = createInsertSchema(items).omit({
  id: true,
}).refine((data) => {
  // Validate breakChance is between 0 and 100
  const breakChance = data.breakChance as number | undefined | null;
  if (breakChance !== undefined && breakChance !== null) {
    if (breakChance < 0 || breakChance > 100) {
      return false;
    }
  }
  return true;
}, {
  message: "Break chance must be between 0 and 100",
  path: ["breakChance"],
});

export type InsertItem = z.infer<typeof insertItemSchema>;
export type Item = typeof items.$inferSelect;

// Many-to-many: an item may be linked to multiple item templates.
// When a template is linked, the template's rolls are copied onto the item with
// roll_entries.fromTemplateRollId pointing back at the template's roll for live propagation.
export const itemTemplateLinks = pgTable("item_template_links", {
  itemId: varchar("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  templateId: varchar("template_id").notNull().references(() => items.id, { onDelete: "cascade" }),
}, (t) => ({
  pk: primaryKey({ columns: [t.itemId, t.templateId] }),
}));

export const insertItemTemplateLinkSchema = createInsertSchema(itemTemplateLinks);
export type InsertItemTemplateLink = z.infer<typeof insertItemTemplateLinkSchema>;
export type ItemTemplateLink = typeof itemTemplateLinks.$inferSelect;

// Crafter Recipe Templates — admin-managed shared recipe lists that can be
// linked to multiple crafter items. Mirrors the roll-template pattern: when a
// template is linked to a crafter item, the template's recipes are copied
// onto the item with `from_template_recipe_id` provenance, and subsequent
// edits to the template fan out to every linked item automatically. AA V2 only.
export const crafterRecipeTemplates = pgTable("crafter_recipe_templates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description").default("").notNull(),
  system: text("system").default("aa-v2").notNull(),
  ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export const insertCrafterRecipeTemplateSchema = createInsertSchema(crafterRecipeTemplates).omit({ id: true, createdAt: true });
export type InsertCrafterRecipeTemplate = z.infer<typeof insertCrafterRecipeTemplateSchema>;
export type CrafterRecipeTemplate = typeof crafterRecipeTemplates.$inferSelect;

// Crafter item ↔ recipe template join (many-to-many).
export const crafterTemplateLinks = pgTable("crafter_template_links", {
  itemId: varchar("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  templateId: varchar("template_id").notNull().references(() => crafterRecipeTemplates.id, { onDelete: "cascade" }),
}, (t) => ({
  pk: primaryKey({ columns: [t.itemId, t.templateId] }),
}));
export const insertCrafterTemplateLinkSchema = createInsertSchema(crafterTemplateLinks);
export type InsertCrafterTemplateLink = z.infer<typeof insertCrafterTemplateLinkSchema>;
export type CrafterTemplateLink = typeof crafterTemplateLinks.$inferSelect;

// Crafter recipes — when an item's `itemType === 'crafter'`, GMs/admins
// attach one or more recipes to it. Each recipe describes ingredients
// required, the craft roll, and outcome rules keyed off the roll total.
// Recipes can also live on a Crafter Recipe Template (parentTemplateId)
// instead of an item; recipes copied from a template carry
// `fromTemplateRecipeId` provenance so template edits fan out.
// Used by AA V2, AA V3, and C.A.; other systems never read or write these tables.
export const craftRecipes = pgTable("craft_recipes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  parentItemId: varchar("parent_item_id").references(() => items.id, { onDelete: "cascade" }),
  parentTemplateId: varchar("parent_template_id").references(() => crafterRecipeTemplates.id, { onDelete: "cascade" }),
  fromTemplateRecipeId: varchar("from_template_recipe_id"),
  name: text("name").default("Recipe").notNull(),
  description: text("description").default("").notNull(),
  outputItemId: varchar("output_item_id").references(() => items.id, { onDelete: "set null" }),
  outputQuantity: integer("output_quantity").default(1).notNull(),
  noRoll: boolean("no_roll").default(false).notNull(),
  diceFormula: text("dice_formula").default("1d20").notNull(),
  attribute: text("attribute").default("none").notNull(),
  mod: integer("mod").default(0).notNull(),
  // Optional custom-skill restriction: blocks crafting unless the character
  // has a custom skill matching `requiredSkillName` with value >= min.
  requireCustomSkill: boolean("require_custom_skill").default(false).notNull(),
  requiredSkillName: text("required_skill_name").default("").notNull(),
  requiredSkillMinValue: integer("required_skill_min_value").default(0).notNull(),
  // When true (and a knowledge/skill requirement is set), this recipe is hidden
  // from players who don't meet the requirement. GMs always see every recipe.
  // Default false: all crafts are visible to everyone regardless of knowledge.
  hideWithoutKnowledge: boolean("hide_without_knowledge").default(false).notNull(),
  // Optional resource costs (disabled by default). When enabled, the cost
  // is required to be available, and is deducted on successful craft.
  costEnergyEnabled: boolean("cost_energy_enabled").default(false).notNull(),
  costEnergy: integer("cost_energy").default(0).notNull(),
  costManaEnabled: boolean("cost_mana_enabled").default(false).notNull(),
  costMana: integer("cost_mana").default(0).notNull(),
  costHpEnabled: boolean("cost_hp_enabled").default(false).notNull(),
  costHp: integer("cost_hp").default(0).notNull(),
  // AA V3 only: repair recipe support. When isRepairRecipe is true, the recipe
  // restores durability instead of producing an output item. It only DECLARES
  // which advanced item types it can repair (repairTargetTypeIds, multi-select);
  // the actual cost (ingredients consumed + durability restored) lives on each
  // target ITEM (items.repairIngredients / items.repairAmount). repairAmount
  // here is the recipe's DEFAULT durability restored, used when the target
  // item doesn't set its own repairAmount.
  // repairTargetTypeId is a legacy single-type column, kept for
  // back-compat but no longer used by the repair flow.
  isRepairRecipe: boolean("is_repair_recipe").default(false).notNull(),
  repairTargetTypeId: varchar("repair_target_type_id"),
  repairAmount: integer("repair_amount").default(1).notNull(),
  repairTargetTypeIds: text("repair_target_type_ids").array().default(sql`ARRAY[]::text[]`).notNull(),
  // Optional required inventory items to craft/repair. Each entry references an
  // admin/library item (itemId) plus a display name; `consumed: true` removes the
  // item on use (a spent reagent), `consumed: false` is a non-expended tool that
  // must merely be present. Matched in inventory by templateItemId then name.
  toolItems: jsonb("tool_items").$type<{ itemId: string | null; name: string; consumed: boolean }[]>().default([]).notNull(),
  // When true, this recipe is the item's OWN build recipe (the ingredients
  // needed to craft this item). It lives on parentItemId = the item itself
  // with outputItemId = the item itself, and is excluded from the crafter's
  // makeable-recipe list (getCraftRecipesByItem filters it out).
  isBuildRecipe: boolean("is_build_recipe").default(false).notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
});
export const insertCraftRecipeSchema = createInsertSchema(craftRecipes).omit({ id: true });
export type InsertCraftRecipe = z.infer<typeof insertCraftRecipeSchema>;
export type CraftRecipe = typeof craftRecipes.$inferSelect;

export const craftRecipeIngredients = pgTable("craft_recipe_ingredients", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  recipeId: varchar("recipe_id").notNull().references(() => craftRecipes.id, { onDelete: "cascade" }),
  itemId: varchar("item_id").references(() => items.id, { onDelete: "set null" }),
  itemName: text("item_name").default("").notNull(),
  quantity: integer("quantity").default(1).notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
});
export const insertCraftRecipeIngredientSchema = createInsertSchema(craftRecipeIngredients).omit({ id: true });
export type InsertCraftRecipeIngredient = z.infer<typeof insertCraftRecipeIngredientSchema>;
export type CraftRecipeIngredient = typeof craftRecipeIngredients.$inferSelect;

export const craftRecipeOutcomes = pgTable("craft_recipe_outcomes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  recipeId: varchar("recipe_id").notNull().references(() => craftRecipes.id, { onDelete: "cascade" }),
  triggerKind: text("trigger_kind").default("range").notNull(), // 'range' | 'nat1' | 'nat20'
  minTotal: integer("min_total"),
  maxTotal: integer("max_total"),
  overrideOutputItemId: varchar("override_output_item_id").references(() => items.id, { onDelete: "set null" }),
  overrideOutputQuantity: integer("override_output_quantity"),
  overrideDurability: integer("override_durability"),
  consumeIngredients: boolean("consume_ingredients").default(true).notNull(),
  label: text("label"),
  sortOrder: integer("sort_order").default(0).notNull(),
});
export const insertCraftRecipeOutcomeSchema = createInsertSchema(craftRecipeOutcomes).omit({ id: true });
export type InsertCraftRecipeOutcome = z.infer<typeof insertCraftRecipeOutcomeSchema>;
export type CraftRecipeOutcome = typeof craftRecipeOutcomes.$inferSelect;

// System Species table (for race/species definitions in game systems)
export const systemSpecies = pgTable("system_species", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  systemName: text("system_name").notNull().default("Arcana Adventure"), // Which game system this species belongs to
  name: text("name").notNull(),
  description: text("description"),
  defaultImage: text("default_image"), // Default token image for characters of this species
  lifespan: integer("lifespan").default(100).notNull(),
  speed: integer("speed").default(30).notNull(),
  flySpeed: integer("fly_speed").default(0).notNull(),
  // Null means "not set" - C.A. defaults this to half of Speed at read time
  // (see caEffectiveSwimSpeed) rather than storing a computed number.
  swimSpeed: integer("swim_speed"),
  size: text("size").default("Medium").notNull(), // Tiny, Small, Medium, Large, Huge, Gargantuan
  naturalArmor: integer("natural_armor").default(5).notNull(),
  sizeBonus: integer("size_bonus").default(0).notNull(),
  startingHp: integer("starting_hp").default(10).notNull(),
  startingMaxHp: integer("starting_max_hp").default(10).notNull(),
  hpPerLevel: integer("hp_per_level").default(5).notNull(),
  startingEnergy: integer("starting_energy").default(10).notNull(),
  startingMaxEnergy: integer("starting_max_energy").default(10).notNull(),
  energyPerLevel: integer("energy_per_level").default(6).notNull(), // Dice size for energy level-ups (d6 by default)
  startingMana: integer("starting_mana").default(0).notNull(),
  startingMaxMana: integer("starting_max_mana").default(0).notNull(),
  manaPerLevel: integer("mana_per_level").default(0).notNull(),
  carryWeight: integer("carry_weight").default(50).notNull(), // Base carry weight capacity
  featTree: text("feat_tree").default(""), // Reference to the feat tree for this species
  visionType: text("vision_type").default("normal").notNull(),
  dayVisionDistance: integer("day_vision_distance").default(60).notNull(),
  nightVisionDistance: integer("night_vision_distance").default(30).notNull(),
  ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  // AA V3 species fields (null/empty for non-V3 species)
  attributeBonuses: jsonb("attribute_bonuses").$type<Record<string, number>>().default(sql`'{}'::jsonb`),
  skillBonuses: jsonb("skill_bonuses").$type<Record<string, number>>().default(sql`'{}'::jsonb`),
  defaultCustomSkills: jsonb("default_custom_skills").$type<any[]>().default(sql`'[]'::jsonb`),
  defaultTraits: jsonb("default_traits").$type<any[]>().default(sql`'[]'::jsonb`),
  // C.A. only: the Cultivation Energy Type a character of this species starts
  // with on their Ability tab, changeable per-character afterward.
  energyType: text("energy_type"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertSystemSpeciesSchema = createInsertSchema(systemSpecies).omit({
  id: true,
  createdAt: true,
});

export type InsertSystemSpecies = z.infer<typeof insertSystemSpeciesSchema>;
export type SystemSpecies = typeof systemSpecies.$inferSelect;

// Campaign Species table (campaign-local race/species definitions created by GMs)
export const campaignSpecies = pgTable("campaign_species", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  defaultImage: text("default_image"),
  lifespan: integer("lifespan").default(100).notNull(),
  speed: integer("speed").default(30).notNull(),
  flySpeed: integer("fly_speed").default(0).notNull(),
  // Null means "not set" - C.A. defaults this to half of Speed at read time
  // (see caEffectiveSwimSpeed) rather than storing a computed number.
  swimSpeed: integer("swim_speed"),
  size: text("size").default("Medium").notNull(),
  naturalArmor: integer("natural_armor").default(5).notNull(),
  sizeBonus: integer("size_bonus").default(0).notNull(),
  startingHp: integer("starting_hp").default(10).notNull(),
  startingMaxHp: integer("starting_max_hp").default(10).notNull(),
  hpPerLevel: integer("hp_per_level").default(5).notNull(),
  startingEnergy: integer("starting_energy").default(10).notNull(),
  startingMaxEnergy: integer("starting_max_energy").default(10).notNull(),
  energyPerLevel: integer("energy_per_level").default(6).notNull(),
  startingMana: integer("starting_mana").default(0).notNull(),
  startingMaxMana: integer("starting_max_mana").default(0).notNull(),
  carryWeight: integer("carry_weight").default(50).notNull(),
  featTree: text("feat_tree").default(""),
  visionType: text("vision_type").default("normal").notNull(),
  dayVisionDistance: integer("day_vision_distance").default(60).notNull(),
  nightVisionDistance: integer("night_vision_distance").default(30).notNull(),
  // AA V3 species fields (null/empty for non-V3 species)
  attributeBonuses: jsonb("attribute_bonuses").$type<Record<string, number>>().default(sql`'{}'::jsonb`),
  skillBonuses: jsonb("skill_bonuses").$type<Record<string, number>>().default(sql`'{}'::jsonb`),
  defaultCustomSkills: jsonb("default_custom_skills").$type<any[]>().default(sql`'[]'::jsonb`),
  // C.A. only: the Cultivation Energy Type a character of this species starts
  // with on their Ability tab, changeable per-character afterward.
  energyType: text("energy_type"),
  defaultTraits: jsonb("default_traits").$type<any[]>().default(sql`'[]'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertCampaignSpeciesSchema = createInsertSchema(campaignSpecies).omit({
  id: true,
  createdAt: true,
});

export type InsertCampaignSpecies = z.infer<typeof insertCampaignSpeciesSchema>;
export type CampaignSpecies = typeof campaignSpecies.$inferSelect;

// System Skills table (admin-defined custom skills that can be added to characters)
export const systemSkills = pgTable("system_skills", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  parentAttribute: text("parent_attribute").notNull().default("wit"), // might, finesse, wit, presence, will, craft
  system: text("system").notNull().default("arcana-adventure"),
  ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertSystemSkillSchema = createInsertSchema(systemSkills).omit({
  id: true,
  createdAt: true,
});

export type InsertSystemSkill = z.infer<typeof insertSystemSkillSchema>;
export type SystemSkill = typeof systemSkills.$inferSelect;

// Character Custom Skills table (links characters to custom skills with values)
export const characterCustomSkills = pgTable("character_custom_skills", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  characterId: varchar("character_id").notNull().references(() => characters.id, { onDelete: "cascade" }),
  systemSkillId: varchar("system_skill_id").references(() => systemSkills.id, { onDelete: "cascade" }), // Links to system skill if from admin
  name: text("name").notNull(), // Skill name (can be custom if no systemSkillId)
  parentAttribute: text("parent_attribute").notNull().default("wit"), // might, finesse, wit, presence, will, craft
  value: integer("value").notNull().default(0), // Skill modifier value (-2 to 5)
  // For AA V3 species defaults: tracks which species sourced this skill so we
  // can wipe + re-apply when a character's species changes.
  fromSpeciesId: varchar("from_species_id"),
}, (table) => ({
  uniqueCharacterSkill: uniqueIndex("character_custom_skills_char_name_unique").on(
    table.characterId,
    table.name
  ),
}));

export const insertCharacterCustomSkillSchema = createInsertSchema(characterCustomSkills).omit({
  id: true,
});

export type InsertCharacterCustomSkill = z.infer<typeof insertCharacterCustomSkillSchema>;
export type CharacterCustomSkill = typeof characterCustomSkills.$inferSelect;

// System Traits table (admin-defined traits that can be added to characters)
export const systemTraits = pgTable("system_traits", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  parentAttribute: text("parent_attribute").notNull().default("will"), // might, finesse, wit, presence, will, craft
  system: text("system").notNull().default("arcana-adventure"),
  usesPerLongRest: integer("uses_per_long_rest").notNull().default(1),
  usesPerShortRest: integer("uses_per_short_rest").default(0), // Uses restored on short rest
  // Damage reduction/resistance/immunity
  damageModifierType: text("damage_modifier_type").default("none"), // "none", "reduce", "resistance", "immune"
  damageModifierDamageType: text("damage_modifier_damage_type"), // Damage type affected
  damageModifierValue: integer("damage_modifier_value").default(0), // Value for "reduce" type
  // Vision modifiers
  visionModifier: integer("vision_modifier").default(0), // +/- to vision distance
  visionModifierTime: text("vision_modifier_time").default("both"), // "day", "night", "both"
  visionOverrideType: text("vision_override_type"), // Override vision type (null = no override)
  visionOverrideToggle: boolean("vision_override_toggle").default(false), // If true, overrides rather than stacks
  ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertSystemTraitSchema = createInsertSchema(systemTraits).omit({
  id: true,
  createdAt: true,
});

export type InsertSystemTrait = z.infer<typeof insertSystemTraitSchema>;
export type SystemTrait = typeof systemTraits.$inferSelect;

// Character Traits table (links characters to traits with usage tracking)
export const characterTraits = pgTable("character_traits", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  characterId: varchar("character_id").notNull().references(() => characters.id, { onDelete: "cascade" }),
  systemTraitId: varchar("system_trait_id").references(() => systemTraits.id, { onDelete: "cascade" }), // Links to system trait if from admin
  name: text("name").notNull(), // Trait name (can be custom if no systemTraitId)
  description: text("description"),
  parentAttribute: text("parent_attribute").notNull().default("will"), // might, finesse, wit, presence, will, craft
  usesPerLongRest: integer("uses_per_long_rest").notNull().default(1),
  usesPerShortRest: integer("uses_per_short_rest").default(0), // Uses restored on short rest
  currentUses: integer("current_uses").notNull().default(0), // Current uses remaining
  // Damage reduction/resistance/immunity
  damageModifierType: text("damage_modifier_type").default("none"), // "none", "reduce", "resistance", "immune"
  damageModifierDamageType: text("damage_modifier_damage_type"), // Damage type affected
  damageModifierValue: integer("damage_modifier_value").default(0), // Value for "reduce" type
  // Vision modifiers
  visionModifier: integer("vision_modifier").default(0), // +/- to vision distance
  visionModifierTime: text("vision_modifier_time").default("both"), // "day", "night", "both"
  visionOverrideType: text("vision_override_type"), // Override vision type (null = no override)
  visionOverrideToggle: boolean("vision_override_toggle").default(false), // If true, overrides rather than stacks
  // For AA V3 species defaults: tracks which species sourced this trait so we
  // can wipe + re-apply when a character's species changes.
  fromSpeciesId: varchar("from_species_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertCharacterTraitSchema = createInsertSchema(characterTraits).omit({
  id: true,
  createdAt: true,
});

export type InsertCharacterTrait = z.infer<typeof insertCharacterTraitSchema>;
export type CharacterTrait = typeof characterTraits.$inferSelect;

// C.A. only: an admin/My-Library-authored Ability template. A GM assigns one
// to a character whose Ability is still blank (caAbilityName empty) -
// assigning copies the name/description onto the character, copies this
// template's roll entries (ownerType "ca-ability-template") into new rows
// owned by the character (ownerType "ability"), and seeds the character's
// own rich Ability note with this row's `note` text as starting content.
// Everything is copied, never referenced, so editing this template later
// never touches an already-assigned character.
export const caAbilities = pgTable("ca_abilities", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description").default("").notNull(),
  note: text("note").default("").notNull(),
  // Admin/global row when null; a personal "My Library" row when set,
  // matching systemTraits/systemSpells library scoping.
  ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertCaAbilitySchema = createInsertSchema(caAbilities).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertCaAbility = z.infer<typeof insertCaAbilitySchema>;
export type CaAbility = typeof caAbilities.$inferSelect;

// Spells table (for magic system) - MUST be before hotbars to avoid TDZ error
export const spells = pgTable("spells", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  characterId: varchar("character_id").references(() => characters.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  image: text("image"),
  description: text("description"),
  damage: text("damage"), // Dice notation (legacy)
  damageDice: text("damage_dice"), // Dice notation e.g. "2d6"
  healingDice: text("healing_dice"), // For healing spells
  damageType: text("damage_type"),
  range: integer("range"),
  rangeNum: integer("range_num").default(30), // Numeric range in feet for distance calculations
  aoe: text("aoe"),
  castingTime: text("casting_time"),
  duration: text("duration"),
  level: integer("level").default(0).notNull(), // Spell level 0-9
  school: text("school"), // e.g. "evocation", "abjuration"
  mod: integer("mod").default(0), // Flat bonus added after dice roll
  attribute: text("attribute"), // Attribute used for attack rolls (might, finesse, wit, presence, will, craft)
  energyCost: integer("energy_cost").default(1), // Energy cost to cast
  manaCost: integer("mana_cost").default(0), // Mana cost to cast (AA V2 only)
  isEquipped: boolean("is_equipped").default(false).notNull(),
  isAttack: boolean("is_attack").default(true).notNull(), // If true: Attack/Damage rolls, if false: Use/Effect rolls
  gainEnergy: boolean("gain_energy").default(false), // For Energy damage type: if true adds energy, if false subtracts
  isAoe: boolean("is_aoe").default(false),
  aoeRange: integer("aoe_range"),
  aoeShape: text("aoe_shape"),
  passesThroughWalls: boolean("passes_through_walls").default(false),
  requiresSave: boolean("requires_save").default(false),
  saveAttribute: text("save_attribute"),
  saveDc: integer("save_dc"),
  saveSuccessEffect: text("save_success_effect"),
  isTemplate: boolean("is_template").default(false).notNull(),
  isLiveTemplate: boolean("is_live_template").default(false).notNull(), // True for admin-managed live spell templates whose roll edits propagate to all linked spells
  campaignId: varchar("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }),
  templateSpellId: varchar("template_spell_id").references(() => spells.id, { onDelete: "set null" }),
  system: text("system"), // 'arcana-adventure' | 'aa-v2' — for admin-managed system spells / templates
});

export const insertSpellSchema = createInsertSchema(spells).omit({
  id: true,
});

export type InsertSpell = z.infer<typeof insertSpellSchema>;
export type Spell = typeof spells.$inferSelect;

// Spell ↔ template join table (many-to-many) for AAv2 multi-template links.
// Mirrors itemTemplateLinks. Unlike templateSpellId (legacy single-link), this
// table supports a spell inheriting rolls from multiple live spell templates.
// NOTE: spellId has no FK constraint so it can hold either a `spells.id` OR a
// `system_spells.id` (the AAv2 admin spell catalog lives in system_spells).
// Cleanup on owner-delete is handled explicitly by the relevant routes.
export const spellTemplateLinks = pgTable("spell_template_links", {
  spellId: varchar("spell_id").notNull(),
  // templateId references the unified roll-templates list, which lives in
  // items.id rows where is_live_template = true. Items + spells share the
  // same templates pool. Cascade delete cleans the join when a template is removed.
  templateId: varchar("template_id").notNull().references(() => items.id, { onDelete: "cascade" }),
}, (t) => ({
  pk: primaryKey({ columns: [t.spellId, t.templateId] }),
}));

export const insertSpellTemplateLinkSchema = createInsertSchema(spellTemplateLinks);
export type InsertSpellTemplateLink = z.infer<typeof insertSpellTemplateLinkSchema>;
export type SpellTemplateLink = typeof spellTemplateLinks.$inferSelect;

// Hotbars table (for quick access slots)
export const hotbars = pgTable("hotbars", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  characterId: varchar("character_id").notNull().references(() => characters.id, { onDelete: "cascade" }),
  hotbarType: text("hotbar_type").notNull(), // "weapons", "magic", "skills", "consumables", "utility", "armor"
  slotNumber: integer("slot_number").notNull(), // 0-4 for most, 0-2 for weapons, 0-1 for consumables, 0-4 for armor (helm/chest/arm/legs/boots)
  itemId: varchar("item_id").references(() => items.id, { onDelete: "set null" }), // For weapons, consumables, utility
  spellId: varchar("spell_id").references(() => spells.id, { onDelete: "set null" }), // For magic hotbar (V2 spells)
  v3SpellId: varchar("v3_spell_id").references((): any => v3Spells.id, { onDelete: "set null" }), // For magic hotbar (AA V3 crafted spells)
  skillName: text("skill_name"), // For skills hotbar
  traitId: varchar("trait_id").references(() => characterTraits.id, { onDelete: "set null" }), // For skills hotbar (traits)
}, (table) => ({
  uniqueSlot: uniqueIndex("hotbars_character_type_slot_unique").on(
    table.characterId,
    table.hotbarType,
    table.slotNumber
  ),
}));

export const insertHotbarSchema = createInsertSchema(hotbars).omit({
  id: true,
});

export type InsertHotbar = z.infer<typeof insertHotbarSchema>;
export type Hotbar = typeof hotbars.$inferSelect;

// AA V3 free hotbar (per-user, per-campaign quick-access loadouts).
// Each user has 9 loadouts (0-8) of 10 slots (0-9) per campaign. A slot holds
// a character (open sheet shortcut), a direct link to an item row — a
// character-owned inventory item, or an admin/My Library item (characterId
// null on the item) — or, in C.A., one roll off a character's Ability, or a
// C.A. skill (characterId + skillKey together) rolled directly off that
// character's current attribute/skill mods.
// Exactly one of itemId/rollEntryId/skillKey is set per row; skillKey always
// comes paired with characterId, while a bare characterId (no skillKey) is
// the plain character-shortcut slot.
export const freeHotbarEntries = pgTable("free_hotbar_entries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  loadoutIndex: integer("loadout_index").notNull(), // 0-8
  slotIndex: integer("slot_index").notNull(), // 0-9
  characterId: varchar("character_id").references(() => characters.id, { onDelete: "cascade" }),
  itemId: varchar("item_id").references(() => items.id, { onDelete: "cascade" }),
  // C.A.: a single roll off a character's Ability tab, so the roll a player
  // makes every turn is one press away instead of three panels deep.
  rollEntryId: varchar("roll_entry_id").references((): any => rollEntries.id, { onDelete: "cascade" }),
  // C.A.: one of that character's skills (a CA_SKILLS key), rolled with
  // whatever attribute die + skill mod the character currently has —
  // computed live client-side, not snapshotted here.
  skillKey: text("skill_key"),
  // Soundscape (GM): a library sound id — loops toggle in/out of the mix,
  // one-shots play for everyone.
  soundId: text("sound_id"),
  // Agnostic systems: "note:<id>" (opens that sheet), "action:<id>" (presses that button / roll)
  // or "item:<characterId>:<itemId>" (uses one item off that character — a forge opens its craft).
  agnosticRef: text("agnostic_ref"),
}, (table) => ({
  uniqueSlot: uniqueIndex("free_hotbar_user_campaign_loadout_slot_unique").on(
    table.userId,
    table.campaignId,
    table.loadoutIndex,
    table.slotIndex,
  ),
}));

// Soundscape: a GM's saved mix for a campaign (layers reference shared/soundscape.ts ids).
export const soundscapeScenes = pgTable("soundscape_scenes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  layers: jsonb("layers").$type<{ soundId: string; volume: number; loop: boolean }[]>().default(sql`'[]'::jsonb`).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  campaignIdx: index("soundscape_scenes_campaign_idx").on(table.campaignId),
}));

export type SoundscapeSceneRow = typeof soundscapeScenes.$inferSelect;

export const insertFreeHotbarEntrySchema = createInsertSchema(freeHotbarEntries).omit({
  id: true,
});

export type InsertFreeHotbarEntry = z.infer<typeof insertFreeHotbarEntrySchema>;
export type FreeHotbarEntry = typeof freeHotbarEntries.$inferSelect;

// Character Permissions table (for managing who can view/edit characters)
// Access level hierarchy:
// - "none": No access at all
// - "name": Can only see the character's name on tokens (token name only)
// - "view": Can see full stats, inventory, abilities (read-only access)
// - "edit": Can edit the character (full control)
export const characterPermissions = pgTable("character_permissions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  characterId: varchar("character_id").notNull().references(() => characters.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  accessLevel: text("access_level").notNull().default("none"), // "none", "name", "view", "edit"
}, (table) => ({
  uniqueCharacterUser: uniqueIndex("character_permissions_char_user_unique").on(
    table.characterId,
    table.userId
  ),
}));

export const insertCharacterPermissionSchema = createInsertSchema(characterPermissions).omit({
  id: true,
});

export type InsertCharacterPermission = z.infer<typeof insertCharacterPermissionSchema>;
export type CharacterPermission = typeof characterPermissions.$inferSelect;

// Initiative Entries table (for combat initiative tracking)
export const initiativeEntries = pgTable("initiative_entries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  sceneId: varchar("scene_id").references(() => scenes.id, { onDelete: "cascade" }),
  // Null for an Agnostic sheet (agnosticNoteId instead).
  characterId: varchar("character_id").references(() => characters.id, { onDelete: "cascade" }),
  value: integer("value").notNull(), // Initiative roll result (1d20 + Finesse)
  isHidden: boolean("is_hidden").default(false).notNull(), // GM can hide characters from players
  createdAt: timestamp("created_at").defaultNow().notNull(),
  // Agnostic systems: the sheet in the order, and its name/portrait when it joined.
  agnosticNoteId: varchar("agnostic_note_id"),
  agnosticName: text("agnostic_name"),
  agnosticPortrait: text("agnostic_portrait"),
}, (table) => ({
  uniqueCampaignCharacter: uniqueIndex("initiative_entries_campaign_char_unique").on(
    table.campaignId,
    table.characterId
  ),
  uniqueCampaignAgnostic: uniqueIndex("initiative_entries_campaign_agnostic_unique").on(
    table.campaignId,
    table.agnosticNoteId
  ),
}));

export const insertInitiativeEntrySchema = createInsertSchema(initiativeEntries).omit({
  id: true,
  createdAt: true,
});

export type InsertInitiativeEntry = z.infer<typeof insertInitiativeEntrySchema>;
export type InitiativeEntry = typeof initiativeEntries.$inferSelect;

// Feat Templates table (reusable feat definitions, like item templates)
export const featTemplates = pgTable("feat_templates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  icon: text("icon"), // Icon name or image URL
  tier: integer("tier").default(1).notNull(), // Tier level (for unlocking requirements)
  cost: integer("cost").default(1).notNull(), // Points required to unlock
  effects: jsonb("effects").default([]).notNull(), // Array of effect objects
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertFeatTemplateSchema = createInsertSchema(featTemplates).omit({
  id: true,
  createdAt: true,
});

export type InsertFeatTemplate = z.infer<typeof insertFeatTemplateSchema>;
export type FeatTemplate = typeof featTemplates.$inferSelect;

// Feat Trees table (for skill trees/talent trees)
export const featTrees = pgTable("feat_trees", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  system: text("system").notNull().default("arcana-adventure"),
  gridWidth: integer("grid_width").default(7).notNull(),
  gridHeight: integer("grid_height").default(10).notNull(),
  defaultViewX: integer("default_view_x"),
  defaultViewY: integer("default_view_y"),
  defaultViewZoom: real("default_view_zoom"),
  ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertFeatTreeSchema = createInsertSchema(featTrees).omit({
  id: true,
  createdAt: true,
});

export type InsertFeatTree = z.infer<typeof insertFeatTreeSchema>;
export type FeatTree = typeof featTrees.$inferSelect;

// Feats table (individual nodes in feat trees - can reference a template or have inline data)
export const feats = pgTable("feats", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  treeId: varchar("tree_id").notNull().references(() => featTrees.id, { onDelete: "cascade" }),
  templateId: varchar("template_id").references(() => featTemplates.id, { onDelete: "set null" }), // Optional reference to template
  // Inline data (used when no template, or for overrides)
  name: text("name").notNull(),
  description: text("description"),
  icon: text("icon"), // Icon name or image URL
  image: text("image"), // Profile picture image URL for visual display
  gridX: integer("grid_x").notNull().default(0), // X position in grid
  gridY: integer("grid_y").notNull().default(0), // Y position in grid
  tier: integer("tier").default(1).notNull(), // Tier level (for unlocking requirements)
  cost: integer("cost").default(1).notNull(), // Points required to unlock
  effects: jsonb("effects").default([]).notNull(), // Array of effect objects
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertFeatSchema = createInsertSchema(feats).omit({
  id: true,
  createdAt: true,
});

export type InsertFeat = z.infer<typeof insertFeatSchema>;
export type Feat = typeof feats.$inferSelect;

// Feat effect types for reference:
// { type: "hp_bonus", value: 5 }
// { type: "max_hp_bonus", value: 10 }
// { type: "dc_bonus", value: 2 }
// { type: "speed_bonus", value: 10 }
// { type: "attribute_bonus", attribute: "might", value: 1 }
// { type: "skill_bonus", skill: "perception", value: 1 }
// { type: "spell_grant", spellName: "Fireball", spellLevel: 3 }
// { type: "ability_grant", abilityName: "Dark Vision", description: "..." }

// Feat Connections table (lines between feats showing prerequisites)
export const featConnections = pgTable("feat_connections", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  treeId: varchar("tree_id").notNull().references(() => featTrees.id, { onDelete: "cascade" }),
  fromFeatId: varchar("from_feat_id").notNull().references(() => feats.id, { onDelete: "cascade" }),
  toFeatId: varchar("to_feat_id").notNull().references(() => feats.id, { onDelete: "cascade" }),
});

export const insertFeatConnectionSchema = createInsertSchema(featConnections).omit({
  id: true,
});

export type InsertFeatConnection = z.infer<typeof insertFeatConnectionSchema>;
export type FeatConnection = typeof featConnections.$inferSelect;

// Character Feats table (tracking which feats characters have unlocked)
export const characterFeats = pgTable("character_feats", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  characterId: varchar("character_id").notNull().references(() => characters.id, { onDelete: "cascade" }),
  featId: varchar("feat_id").notNull().references(() => feats.id, { onDelete: "cascade" }),
  unlockedAt: timestamp("unlocked_at").defaultNow().notNull(),
}, (table) => ({
  uniqueCharacterFeat: uniqueIndex("character_feats_char_feat_unique").on(
    table.characterId,
    table.featId
  ),
}));

export const insertCharacterFeatSchema = createInsertSchema(characterFeats).omit({
  id: true,
  unlockedAt: true,
});

export type InsertCharacterFeat = z.infer<typeof insertCharacterFeatSchema>;
export type CharacterFeat = typeof characterFeats.$inferSelect;

// System Spells table (global spell definitions that can be granted via feats, learned by characters)
export const systemSpells = pgTable("system_spells", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  icon: text("icon"),
  school: text("school").default("Evocation").notNull(),
  level: integer("level").default(1).notNull(),
  castingTime: text("casting_time").default("1 action").notNull(),
  range: text("range").default("30 ft").notNull(),
  rangeNum: integer("range_num").default(30), // Numeric range in feet for distance calculations
  duration: text("duration").default("Instantaneous").notNull(),
  components: text("components").default("V, S").notNull(),
  damageType: text("damage_type"), // Sharp, Blunt, Piercing, Flame, Frost, Storm, Tide, Stone, Flux, Light, Dark, Sound, Health, Energy
  damageDice: text("damage_dice"), // Dice notation e.g. "2d6"
  gainEnergy: boolean("gain_energy").default(false), // For Energy damage type: if true adds energy, if false subtracts
  mod: integer("mod").default(0), // Flat bonus added after dice roll (like weapons)
  attribute: text("attribute"), // Attribute used for attack rolls (might, finesse, wit, presence, will, craft)
  healingDice: text("healing_dice"),
  energyCost: integer("energy_cost").default(1).notNull(),
  manaCost: integer("mana_cost").default(0).notNull(),
  concentration: boolean("concentration").default(false).notNull(),
  ritual: boolean("ritual").default(false).notNull(),
  targetType: text("target_type").default("single").notNull(),
  areaSize: text("area_size"),
  aoe: text("aoe"), // Area of effect type: cone, sphere, line, cube, cylinder (like weapons)
  isAoe: boolean("is_aoe").default(false), // Whether the spell has an area of effect
  aoeRange: integer("aoe_range"), // Area of effect range in feet (optional, no default)
  aoeShape: text("aoe_shape"), // Shape of the area effect: circle, square, cone, line
  passesThroughWalls: boolean("passes_through_walls").default(false),
  requiresSave: boolean("requires_save").default(false),
  saveAttribute: text("save_attribute"),
  saveDc: integer("save_dc"),
  saveSuccessEffect: text("save_success_effect"),
  savingThrow: text("saving_throw"),
  effects: jsonb("effects").default([]).notNull(),
  isAttack: boolean("is_attack").default(true).notNull(), // If true: Attack/Damage rolls, if false: Use/Effect rolls
  system: text("system").notNull().default("arcana-adventure"),
  isArchived: boolean("is_archived").default(false).notNull(),
  ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  worldId: varchar("world_id").references((): AnyPgColumn => worlds.id, { onDelete: "cascade" }), // World-scoped spell (Task #120)
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertSystemSpellSchema = createInsertSchema(systemSpells).omit({
  id: true,
  createdAt: true,
});

export type InsertSystemSpell = z.infer<typeof insertSystemSpellSchema>;
export type SystemSpell = typeof systemSpells.$inferSelect;

// ============================================
// NOTES SYSTEM (Obsidian-like notes with sharing)
// ============================================

// Note Folders table (for organizing notes hierarchically)
export const noteFolders = pgTable("note_folders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  campaignId: varchar("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }), // null = personal folder
  parentId: varchar("parent_id").references((): any => noteFolders.id, { onDelete: "cascade" }), // For nested folders
  name: text("name").notNull(),
  color: text("color"), // Optional folder color
  sortOrder: integer("sort_order").default(0).notNull(),
  // Distinguishes the auto-provisioned campaign default folders (wiki/party/
  // players/gm-notes) from ordinary user-created ones ("custom"). A
  // "player" folder is one auto-created per campaign member under Players.
  kind: text("kind").default("custom").notNull(),
  // Campaign-scoped visibility - who can see this folder and its contents
  // by default (individual notes inside may still override their own).
  // 'gm' = GM/assistant-GMs only, 'party' = every campaign member,
  // 'players' = only the ids listed in visiblePlayerIds (plus GMs).
  visibility: text("visibility").default("gm").notNull(),
  visiblePlayerIds: jsonb("visible_player_ids").$type<string[]>(),
  // Whether the visibility grant above is 'view' or 'edit' for whoever it
  // covers - lets Wiki (view-only) and Party (edit) both use the same
  // visibility='party' mechanism while landing at different access levels.
  // Defaults to 'edit' to match every pre-existing 'party'/'players' row's
  // actual behavior before this column existed.
  visibilityPermission: text("visibility_permission").default("edit").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertNoteFolderSchema = createInsertSchema(noteFolders).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertNoteFolder = z.infer<typeof insertNoteFolderSchema>;
export type NoteFolder = typeof noteFolders.$inferSelect;

// Notes table (main note documents - can be regular notes or canvas pages)
export const notes = pgTable("notes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  campaignId: varchar("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }), // null = personal note
  folderId: varchar("folder_id").references(() => noteFolders.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  content: text("content").default("").notNull(), // Markdown content for regular notes
  type: text("type").default("note").notNull(), // "note", "canvas", "sheet", "scene" or "book"
  canvasData: jsonb("canvas_data"), // For canvas pages: nodes, positions, connections. For sheet pages: SheetData (rowCount/colCount/cells) from client/src/lib/sheetFormula.ts
  icon: text("icon"), // Optional custom icon
  coverImage: text("cover_image"), // Optional cover image
  isPinned: boolean("is_pinned").default(false).notNull(),
  isArchived: boolean("is_archived").default(false).notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  // Campaign-scoped visibility, same semantics as noteFolders.visibility -
  // defaults to 'gm' so every note is GM-only until someone opens it up,
  // matching the "all notes hidden by default" campaign knowledge rule.
  visibility: text("visibility").default("gm").notNull(),
  visiblePlayerIds: jsonb("visible_player_ids").$type<string[]>(),
  // See noteFolders.visibilityPermission - same meaning, same default.
  visibilityPermission: text("visibility_permission").default("edit").notNull(),
  // Free-form wiki-style tags, campaign-scoped (not shared across campaigns).
  tags: jsonb("tags").$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
  // Books only (type = "book"): whether each chapter reads and writes its
  // source note directly instead of keeping its own copy. Off by default -
  // see bookChapters.
  bookLiveSync: boolean("book_live_sync").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertNoteSchema = createInsertSchema(notes).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertNote = z.infer<typeof insertNoteSchema>;
export type Note = typeof notes.$inferSelect;

/**
 * A chapter of a Book.
 *
 * A Book is a note of type "book" that holds no text of its own - it is an
 * ordered list of these, each one pointing at a note or a character. The
 * point of it is sharing: whoever can read the book reads every chapter in
 * full, whether or not they could open the note the chapter came from, and
 * they are never told which note that was.
 *
 * A chapter keeps its own copy of the text (`content`), taken when it was
 * added. Turn the book's `bookLiveSync` on and the copy is set aside: the
 * chapter reads and writes the source note directly, so an edit in either
 * place is an edit in both. Off by default, because a book is usually a
 * fixed thing made from notes that keep moving.
 */
export const bookChapters = pgTable("book_chapters", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  bookNoteId: varchar("book_note_id").notNull().references((): any => notes.id, { onDelete: "cascade" }),
  // "note" or "character" - what was dropped in. A character chapter is
  // backed by that character's sheet note, so both kinds read the same way.
  sourceType: text("source_type").notNull(),
  sourceId: varchar("source_id").notNull(),
  // The note the text comes from when the book is in sync mode. Same as
  // sourceId for a note chapter; the character's sheet note for a character.
  sourceNoteId: varchar("source_note_id").references((): any => notes.id, { onDelete: "set null" }),
  title: text("title").notNull(),
  content: text("content").default("").notNull(),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertBookChapterSchema = createInsertSchema(bookChapters).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertBookChapter = z.infer<typeof insertBookChapterSchema>;
export type BookChapter = typeof bookChapters.$inferSelect;

// Note References table (links from notes to game entities)
export const noteReferences = pgTable("note_references", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  noteId: varchar("note_id").notNull().references(() => notes.id, { onDelete: "cascade" }),
  entityType: text("entity_type").notNull(), // "character", "item", "spell", "trait", "skill", "species", "campaign", "scene", "note"
  entityId: varchar("entity_id").notNull(), // ID of the referenced entity
  label: text("label"), // Optional display label (defaults to entity name)
  position: integer("position"), // Position in the note content (character offset)
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertNoteReferenceSchema = createInsertSchema(noteReferences).omit({
  id: true,
  createdAt: true,
});

export type InsertNoteReference = z.infer<typeof insertNoteReferenceSchema>;
export type NoteReference = typeof noteReferences.$inferSelect;

// Note Backlinks view (for finding notes that reference a specific entity)
// This is derived from noteReferences - use a query to find backlinks

// Note Shares table (sharing notes/folders with friends)
export const noteShares = pgTable("note_shares", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  noteId: varchar("note_id").references(() => notes.id, { onDelete: "cascade" }),
  folderId: varchar("folder_id").references(() => noteFolders.id, { onDelete: "cascade" }),
  ownerId: varchar("owner_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  sharedWithId: varchar("shared_with_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  permission: text("permission").default("view").notNull(), // "view" or "edit"
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertNoteShareSchema = createInsertSchema(noteShares).omit({
  id: true,
  createdAt: true,
});

export type InsertNoteShare = z.infer<typeof insertNoteShareSchema>;
export type NoteShare = typeof noteShares.$inferSelect;

// Timelines (a campaign may have several - lore history, session log, planned
// GM events, a character's personal arc, etc.)
export const timelines = pgTable("timelines", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description").default(""),
  // Optional custom calendar for settings that don't use real-world dates -
  // e.g. { eraNames: string[], monthNames: string[], daysPerMonth: number[] }.
  // Null means events use ordinary real-world year/month/day values.
  calendar: jsonb("calendar"),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertTimelineSchema = createInsertSchema(timelines).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertTimeline = z.infer<typeof insertTimelineSchema>;
export type Timeline = typeof timelines.$inferSelect;

export const timelineEvents = pgTable("timeline_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  timelineId: varchar("timeline_id").notNull().references(() => timelines.id, { onDelete: "cascade" }),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description").default(""),
  // "exact" | "range" | "uncertain" | "relative" | "era" | "ordered" - dateValue's
  // shape depends on this: exact/range use {year, month?, day?} (+ endYear/endMonth/
  // endDay for range), uncertain/relative/era store free text, ordered stores
  // nothing (position comes from sortOrder alone).
  dateType: text("date_type").default("ordered").notNull(),
  dateValue: jsonb("date_value"),
  endDateValue: jsonb("end_date_value"),
  sortOrder: integer("sort_order").default(0).notNull(),
  tags: jsonb("tags").$type<string[]>(),
  category: text("category"),
  color: text("color"),
  image: text("image"),
  // Links to notes/characters/items/scenes/other events - same shape as
  // noteReferences so the graph/backlinks code can treat them uniformly.
  links: jsonb("links").$type<{ entityType: string; entityId: string; label?: string }[]>(),
  // Same visibility model as notes: 'gm' (default, hidden until revealed),
  // 'party' (every campaign member), 'players' (only visiblePlayerIds).
  visibility: text("visibility").default("gm").notNull(),
  visiblePlayerIds: jsonb("visible_player_ids").$type<string[]>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertTimelineEventSchema = createInsertSchema(timelineEvents).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertTimelineEvent = z.infer<typeof insertTimelineEventSchema>;
export type TimelineEvent = typeof timelineEvents.$inferSelect;

// Knowledge revisions (change history / audit log for the Campaign Knowledge
// System - notes, folders, timelines, and their visibility/link changes).
// Collaborative keystrokes are coalesced server-side into one revision per
// debounced save rather than logged per character.
export const knowledgeRevisions = pgTable("knowledge_revisions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  actorUserId: varchar("actor_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  // "note" | "note_folder" | "timeline" | "timeline_event"
  entityType: text("entity_type").notNull(),
  entityId: varchar("entity_id").notNull(),
  // "content" | "visibility" | "move" | "link" | "create" | "delete" | "import" | "scene_link" | "restore"
  action: text("action").notNull(),
  // Snapshot of the fields that changed, before/after - e.g. { title, content,
  // visibility, visiblePlayerIds, folderId }. Only fields the actor is
  // recording are present; readers still get server-side visibility
  // filtering on top of this (see the history route).
  before: jsonb("before"),
  after: jsonb("after"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertKnowledgeRevisionSchema = createInsertSchema(knowledgeRevisions).omit({
  id: true,
  createdAt: true,
});

export type InsertKnowledgeRevision = z.infer<typeof insertKnowledgeRevisionSchema>;
export type KnowledgeRevision = typeof knowledgeRevisions.$inferSelect;

// Canvas Node data structure (stored in canvasData jsonb)
// {
//   nodes: [
//     { id: string, type: "text" | "note" | "entity", x: number, y: number, width: number, height: number, content?: string, noteId?: string, entityType?: string, entityId?: string }
//   ],
//   connections: [
//     { id: string, fromNodeId: string, toNodeId: string, label?: string, color?: string }
//   ]
// }

// ============================================
// TOKEN EFFECTS SYSTEM (Status effects for combat)
// ============================================

// Token Effects table (admin-defined status effects)
export const tokenEffects = pgTable("token_effects", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  imageUrl: text("image_url"),
  description: text("description"),
  timing: text("timing").notNull().default("start_of_turn"), // "start_of_round" or "start_of_turn"
  causesDamage: boolean("causes_damage").default(false).notNull(),
  damageType: text("damage_type"), // Sharp, Blunt, Piercing, Flame, Frost, Storm, Tide, Stone, Flux, Light, Dark, Sound, Health
  diceAmount: text("dice_amount"), // Dice notation e.g. "1d6", "2d4"
  hasDuration: boolean("has_duration").default(false).notNull(), // Whether this effect expires after a set time
  defaultDuration: integer("default_duration"), // Default number of rounds/turns until effect expires
  durationType: text("duration_type").default("turns"), // "turns" (player's turn) or "rounds" (full combat round)
  ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  system: text("system").notNull().default("arcana-adventure"), // system tag: 'arcana-adventure' | 'aa-v2' | 'aa-v3'
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertTokenEffectSchema = createInsertSchema(tokenEffects).omit({
  id: true,
  createdAt: true,
});

export type InsertTokenEffect = z.infer<typeof insertTokenEffectSchema>;
export type TokenEffect = typeof tokenEffects.$inferSelect;

// Spell Effects junction table (linking effects to spells with trigger conditions)
export const spellEffects = pgTable("spell_effects", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  spellId: varchar("spell_id").notNull().references(() => systemSpells.id, { onDelete: "cascade" }),
  effectId: varchar("effect_id").notNull().references(() => tokenEffects.id, { onDelete: "cascade" }),
  triggerCondition: text("trigger_condition").notNull().default("always"), // "success", "failure", "always"
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertSpellEffectSchema = createInsertSchema(spellEffects).omit({
  id: true,
  createdAt: true,
});

export type InsertSpellEffect = z.infer<typeof insertSpellEffectSchema>;
export type SpellEffect = typeof spellEffects.$inferSelect;

// Item Effects junction table (linking effects to items/weapons with trigger conditions)
export const itemEffects = pgTable("item_effects", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  itemId: varchar("item_id").notNull().references(() => items.id, { onDelete: "cascade" }),
  effectId: varchar("effect_id").notNull().references(() => tokenEffects.id, { onDelete: "cascade" }),
  triggerCondition: text("trigger_condition").notNull().default("always"), // "success", "failure", "always"
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertItemEffectSchema = createInsertSchema(itemEffects).omit({
  id: true,
  createdAt: true,
});

export type InsertItemEffect = z.infer<typeof insertItemEffectSchema>;
export type ItemEffect = typeof itemEffects.$inferSelect;

// Token Active Effects table (tracking active effects on tokens in combat)
export const tokenActiveEffects = pgTable("token_active_effects", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  tokenId: varchar("token_id").notNull().references(() => tokens.id, { onDelete: "cascade" }),
  effectId: varchar("effect_id").notNull().references(() => tokenEffects.id, { onDelete: "cascade" }),
  sourceType: text("source_type"), // "spell", "item", "manual" - how the effect was applied
  sourceId: varchar("source_id"), // ID of the spell or item that applied the effect
  appliedAt: timestamp("applied_at").defaultNow().notNull(),
  duration: integer("duration"), // Number of rounds remaining, null = permanent until removed
});

export const insertTokenActiveEffectSchema = createInsertSchema(tokenActiveEffects).omit({
  id: true,
  appliedAt: true,
});

export type InsertTokenActiveEffect = z.infer<typeof insertTokenActiveEffectSchema>;
export type TokenActiveEffect = typeof tokenActiveEffects.$inferSelect;

// Admin Notifications table (for broadcasting push notifications to all users)
export const adminNotifications = pgTable("admin_notifications", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  title: text("title").notNull(),
  message: text("message").notNull(),
  patchNotes: text("patch_notes"), // Optional, for site update patch notes
  createdBy: varchar("created_by").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertAdminNotificationSchema = createInsertSchema(adminNotifications).omit({
  id: true,
  createdAt: true,
});

export type InsertAdminNotification = z.infer<typeof insertAdminNotificationSchema>;
export type AdminNotification = typeof adminNotifications.$inferSelect;

// User Notifications table (for friend requests, system notifications, etc.)
export const userNotifications = pgTable("user_notifications", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  type: text("type").notNull(), // "friend_request", "friend_accepted", "system"
  title: text("title").notNull(),
  message: text("message"),
  referenceId: varchar("reference_id"), // ID of related entity (e.g., friend request ID)
  isRead: boolean("is_read").default(false).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertUserNotificationSchema = createInsertSchema(userNotifications).omit({
  id: true,
  createdAt: true,
});

export type InsertUserNotification = z.infer<typeof insertUserNotificationSchema>;
export type UserNotification = typeof userNotifications.$inferSelect;

// Terms and Conditions table
export const termsAndConditions = pgTable("terms_and_conditions", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  version: integer("version").notNull(),
  content: text("content").notNull(),
  updatedBy: varchar("updated_by").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertTermsAndConditionsSchema = createInsertSchema(termsAndConditions).omit({
  id: true,
  createdAt: true,
});

export type InsertTermsAndConditions = z.infer<typeof insertTermsAndConditionsSchema>;
export type TermsAndConditions = typeof termsAndConditions.$inferSelect;

// User Terms Acceptance tracking
export const userTermsAcceptance = pgTable("user_terms_acceptance", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  termsVersion: integer("terms_version").notNull(),
  acceptedAt: timestamp("accepted_at").defaultNow().notNull(),
}, (table) => ({
  uniqueUserVersion: uniqueIndex("user_terms_unique").on(table.userId, table.termsVersion),
}));

export const insertUserTermsAcceptanceSchema = createInsertSchema(userTermsAcceptance).omit({
  id: true,
  acceptedAt: true,
});

export type InsertUserTermsAcceptance = z.infer<typeof insertUserTermsAcceptanceSchema>;
export type UserTermsAcceptance = typeof userTermsAcceptance.$inferSelect;

// Sandbox Folders table
export const sandboxFolders = pgTable("sandbox_folders", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  parentId: varchar("parent_id").references((): AnyPgColumn => sandboxFolders.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  color: varchar("color", { length: 20 }),
  sortOrder: integer("sort_order").default(0).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertSandboxFolderSchema = createInsertSchema(sandboxFolders).omit({
  id: true,
  createdAt: true,
});
export type InsertSandboxFolder = z.infer<typeof insertSandboxFolderSchema>;
export type SandboxFolder = typeof sandboxFolders.$inferSelect;

// Sandbox Templates table
export const sandboxTemplates = pgTable("sandbox_templates", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  folderId: varchar("folder_id").references(() => sandboxFolders.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  data: text("data").default("{}"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertSandboxTemplateSchema = createInsertSchema(sandboxTemplates).omit({
  id: true,
  createdAt: true,
});
export type InsertSandboxTemplate = z.infer<typeof insertSandboxTemplateSchema>;
export type SandboxTemplate = typeof sandboxTemplates.$inferSelect;

// Sandbox Actors table
export const sandboxActors = pgTable("sandbox_actors", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  templateId: varchar("template_id").references(() => sandboxTemplates.id, { onDelete: "set null" }),
  folderId: varchar("folder_id").references(() => sandboxFolders.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  data: text("data").default("{}"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertSandboxActorSchema = createInsertSchema(sandboxActors).omit({
  id: true,
  createdAt: true,
});
export type InsertSandboxActor = z.infer<typeof insertSandboxActorSchema>;
export type SandboxActor = typeof sandboxActors.$inferSelect;

// Roll Entries table (multiple roll definitions per item or spell)
export const rollEntries = pgTable("roll_entries", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  ownerType: text("owner_type").notNull(), // "item" or "spell"
  ownerId: varchar("owner_id").notNull(), // references items.id or spells.id
  name: text("name").notNull(), // e.g. "Attack Roll", "Damage Roll", "Heal"
  description: text("description"), // optional description explaining what this roll does
  rollType: text("roll_type").notNull(), // "attack", "damage", "heal", "effect"
  diceFormula: text("dice_formula"), // e.g. "1d20", "2d6+3", "1d8"
  mod: integer("mod").default(0),
  damageType: text("damage_type"), // "Sharp", "Blunt", "Piercing", "Flame", etc.
  attribute: text("attribute"), // "might", "finesse", "wit", "presence", "will", "craft" - adds attribute mod
  applyToStat: text("apply_to_stat").default("none"), // "hp", "energy", "none" - what stat to affect on target
  sortOrder: integer("sort_order").default(0).notNull(),
  // Optional folder name for visually grouping rolls in the editor/character sheet.
  // Null/empty = ungrouped (rendered at the top level). Folder strings are case-sensitive.
  folder: text("folder"),
  // Sort priority: lower numbers render higher up. Default 1; can be negative.
  // Mixed with `sortOrder` as a tiebreak so manual reorder still works inside a priority bucket.
  priority: integer("priority").default(1).notNull(),
  range: integer("range"),
  aoeShape: text("aoe_shape"), // "cone", "sphere", "line", "cube", "cylinder"
  aoeRange: integer("aoe_range"),
  requiresSave: boolean("requires_save").default(false),
  saveAttribute: text("save_attribute"),
  saveDc: integer("save_dc"),
  saveSuccessEffect: text("save_success_effect"),
  saveDcType: text("save_dc_type").default("value"),
  saveDcAttribute: text("save_dc_attribute"),
  statDirection: text("stat_direction").default("subtract"),
  gainEnergy: boolean("gain_energy").default(false),
  isAttack: boolean("is_attack").default(true),
  isAoe: boolean("is_aoe").default(false),
  passesThroughWalls: boolean("passes_through_walls").default(false),
  primaryColor: text("primary_color"),
  requiresEnergy: boolean("requires_energy").default(false),
  energyCost: integer("energy_cost"),
  requiresMana: boolean("requires_mana").default(false),
  manaCost: integer("mana_cost"),
  noRoll: boolean("no_roll").default(false),
  enableChatMessage: boolean("enable_chat_message").default(false),
  chatMessage: text("chat_message"),
  // Soundscape: a library sound played for the whole table on this roll.
  soundId: text("sound_id"),
  applyTokenEffects: boolean("apply_token_effects").default(false),
  tokenEffectIds: text("token_effect_ids").array(),
  effectTriggerCondition: text("effect_trigger_condition").default("always"),
  isHidden: boolean("is_hidden").default(false),
  requiredSkillId: varchar("required_skill_id"),
  requiredSkillValue: integer("required_skill_value").default(1),
  hasDcCheck: boolean("has_dc_check").default(false),
  dcToSucceed: integer("dc_to_succeed"),
  // When dcCheckRollMode='separate', this attribute's mod is added to the
  // dedicated d20 the system rolls for the DC check. When 'main', the DC
  // check just compares the main roll's total against the DC and this field
  // is unused.
  dcToSucceedAttribute: text("dc_to_succeed_attribute"),
  dcToSucceedType: text("dc_to_succeed_type").default("value"),
  // Only meaningful when dcToSucceedType='caster'. For type='target' the
  // target's own DC value (naturalArmor) is used directly. For 'value' the
  // static `dcToSucceed` is used.
  dcToSucceedDcAttribute: text("dc_to_succeed_dc_attribute"),
  dcToSucceedSuccessEffect: text("dc_to_succeed_success_effect"),
  // 'main' (default) -> compare the main roll's total against the DC.
  // 'separate' -> roll a fresh 1d20 + dcToSucceedAttribute mod and compare
  // that against the DC, leaving the main roll untouched.
  dcCheckRollMode: text("dc_check_roll_mode").default("main"),
  // When true, this roll requires the player to have the listed admin items
  // in their inventory before it can be triggered. Each entry has shape
  // { itemId: string, name: string, consumed: boolean }. Items where
  // `consumed=true` are removed from the player's inventory after the roll
  // executes. The `name` is denormalised so non-admin players can render
  // the required-items list without needing access to the admin items API.
  hasItemCost: boolean("has_item_cost").default(false).notNull(),
  itemCosts: jsonb("item_costs").default([]).notNull(),
  fromTemplateRollId: varchar("from_template_roll_id").references(() => rollEntries.id, { onDelete: "set null" }),
  // When an inherited roll (one with fromTemplateRollId set) is edited on the
  // owning item/spell, the server flips this flag to true. Subsequent
  // template-roll edits and template-roll deletions skip overridden copies so
  // the user's customisation is preserved. Reset clears the flag and re-syncs
  // the row from the source template roll.
  isOverridden: boolean("is_overridden").default(false),
  // C.A. only: links this roll's mod to a shared/ca.ts CA_SKILLS key instead
  // of (or alongside) a flat `mod`/`attribute`. Null for all other systems.
  linkedSkillKey: text("linked_skill_key"),
});

export const insertRollEntrySchema = createInsertSchema(rollEntries).omit({
  id: true,
});
export type InsertRollEntry = z.infer<typeof insertRollEntrySchema>;
export type RollEntry = typeof rollEntries.$inferSelect;

// Scene Walls table (for fog of war line-of-sight)
export const sceneWalls = pgTable("scene_walls", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sceneId: varchar("scene_id").notNull().references(() => scenes.id, { onDelete: "cascade" }),
  levelId: varchar("level_id"), // battlemap level (null = ground)
  x1: real("x1").notNull(),
  y1: real("y1").notNull(),
  x2: real("x2").notNull(),
  y2: real("y2").notNull(),
  wallType: text("wall_type").default("solid").notNull(), // "solid" (blocks movement+vision), "transparent" (blocks movement only), "one_way" (blocks vision from one side), "invisible" (blocks movement only, not rendered)
  oneWayDirection: text("one_way_direction"), // "left" or "right" - which side blocks vision for one-way walls
  snapToGrid: boolean("snap_to_grid").default(true).notNull(),
  playerVisible: boolean("player_visible").default(true).notNull(), // Whether players see the wall line
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertSceneWallSchema = createInsertSchema(sceneWalls).omit({
  id: true,
  createdAt: true,
});
export type InsertSceneWall = z.infer<typeof insertSceneWallSchema>;
export type SceneWall = typeof sceneWalls.$inferSelect;

// Scene Doors table
export const sceneDoors = pgTable("scene_doors", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sceneId: varchar("scene_id").notNull().references(() => scenes.id, { onDelete: "cascade" }),
  levelId: varchar("level_id"), // battlemap level (null = ground)
  x1: real("x1").notNull(),
  y1: real("y1").notNull(),
  x2: real("x2").notNull(),
  y2: real("y2").notNull(),
  isOpen: boolean("is_open").default(false).notNull(),
  isLocked: boolean("is_locked").default(false).notNull(),
  blocksVisionWhenClosed: boolean("blocks_vision_when_closed").default(true).notNull(),
  blocksMovementWhenClosed: boolean("blocks_movement_when_closed").default(true).notNull(),
  snapToGrid: boolean("snap_to_grid").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertSceneDoorSchema = createInsertSchema(sceneDoors).omit({
  id: true,
  createdAt: true,
});
export type InsertSceneDoor = z.infer<typeof insertSceneDoorSchema>;
export type SceneDoor = typeof sceneDoors.$inferSelect;

// Scene Windows table
export const sceneWindows = pgTable("scene_windows", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sceneId: varchar("scene_id").notNull().references(() => scenes.id, { onDelete: "cascade" }),
  levelId: varchar("level_id"), // battlemap level (null = ground)
  x1: real("x1").notNull(),
  y1: real("y1").notNull(),
  x2: real("x2").notNull(),
  y2: real("y2").notNull(),
  shutterClosed: boolean("shutter_closed").default(false).notNull(), // Shutter blocks vision when closed
  snapToGrid: boolean("snap_to_grid").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertSceneWindowSchema = createInsertSchema(sceneWindows).omit({
  id: true,
  createdAt: true,
});
export type InsertSceneWindow = z.infer<typeof insertSceneWindowSchema>;
export type SceneWindow = typeof sceneWindows.$inferSelect;

// Scene Lights table
export const sceneLights = pgTable("scene_lights", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sceneId: varchar("scene_id").notNull().references(() => scenes.id, { onDelete: "cascade" }),
  levelId: varchar("level_id"), // battlemap level (null = ground)
  x: real("x").notNull(),
  y: real("y").notNull(),
  radius: integer("radius").default(30).notNull(), // Light radius in feet
  color: text("color").default("#ffcc44").notNull(), // Light color hex
  intensity: real("intensity").default(1.0).notNull(), // 0.0-1.0
  softEdge: boolean("soft_edge").default(true).notNull(), // Soft vs hard edge
  flicker: boolean("flicker").default(false).notNull(),
  flickerSpeed: real("flicker_speed").default(1.0).notNull(), // 0.5-3.0 flicker animation speed
  attachmentType: text("attachment_type").default("static").notNull(), // "static", "token", "item"
  attachedTokenId: varchar("attached_token_id").references(() => tokens.id, { onDelete: "cascade" }),
  attachedItemId: varchar("attached_item_id"), // references items.id but not FK constrained for flexibility
  enabled: boolean("enabled").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertSceneLightSchema = createInsertSchema(sceneLights).omit({
  id: true,
  createdAt: true,
});
export type InsertSceneLight = z.infer<typeof insertSceneLightSchema>;
export type SceneLight = typeof sceneLights.$inferSelect;

export const sceneVisionZones = pgTable("scene_vision_zones", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sceneId: varchar("scene_id").notNull().references(() => scenes.id, { onDelete: "cascade" }),
  levelId: varchar("level_id"), // battlemap level (null = ground)
  name: text("name").default("Zone"),
  mode: text("mode").notNull().default("indoor"), // "indoor" or "outdoor"
  points: text("points").notNull(), // JSON array of {x, y} points defining the polygon
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertSceneVisionZoneSchema = createInsertSchema(sceneVisionZones).omit({
  id: true,
  createdAt: true,
});

export type InsertSceneVisionZone = z.infer<typeof insertSceneVisionZoneSchema>;
export type SceneVisionZone = typeof sceneVisionZones.$inferSelect;

export const sceneMapPins = pgTable("scene_map_pins", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sceneId: varchar("scene_id").notNull().references(() => scenes.id, { onDelete: "cascade" }),
  levelId: varchar("level_id"), // battlemap level (null = ground)
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  x: integer("x").notNull().default(0),
  y: integer("y").notNull().default(0),
  pinType: text("pin_type").notNull().default("text_bubble"),
  label: text("label").default(""),
  icon: text("icon").default("pin"),
  color: text("color").default("#e74c3c"),
  targetSceneId: varchar("target_scene_id"),
  textContent: text("text_content").default(""),
  cameraX: integer("camera_x"),
  cameraY: integer("camera_y"),
  cameraZoom: real("camera_zoom"),
});


// ============================================
// WORLDBUILDING ENTITY SYSTEM
// ============================================

export const worlds = pgTable("worlds", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  image: text("image"),
  homeContent: text("home_content"),
  customTags: text("custom_tags").array().default(sql`ARRAY[]::text[]`),
  system: text("system").default("arcana-adventure"),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  campaignId: varchar("campaign_id").references(() => campaigns.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertWorldSchema = createInsertSchema(worlds).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertWorld = z.infer<typeof insertWorldSchema>;
export type World = typeof worlds.$inferSelect;

export const ENTITY_TYPES = [
  "article", "canvas"
] as const;
export type EntityType = typeof ENTITY_TYPES[number];

export const PREDEFINED_TAGS = [
  "Building/Landmark", "Character", "God/Deity", "Condition", "Conflict",
  "Article", "Ethnicity/Species", "Geographic Location", "Item", "Language",
  "Material", "Military", "Myth/Legend", "Natural Law", "Organization",
  "Faction/Sect", "Plot", "Profession", "Session Report", "Settlement",
  "Spell", "Technology", "Title/Rank", "Tradition/Ritual", "Religions/Cults", "Vehicle"
] as const;

export const OLD_ENTITY_TYPE_TO_TAG: Record<string, string> = {
  character: "Character",
  location: "Geographic Location",
  faction: "Faction/Sect",
  quest: "Plot",
  event: "Conflict",
  lore: "Article",
  item: "Item",
  encounter: "Conflict",
  clue: "Plot",
  magic: "Spell",
  timeline: "Article",
};

export const VISIBILITY_LEVELS = ["gm_only", "shared", "player_visible"] as const;
export type VisibilityLevel = typeof VISIBILITY_LEVELS[number];

export const entities = pgTable("entities", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }),
  worldId: varchar("world_id").references(() => worlds.id, { onDelete: "cascade" }),
  entityType: text("entity_type").notNull(),
  displayName: text("display_name").notNull(),
  description: text("description"),
  articleContent: text("article_content"),
  image: text("image"),
  sheetId: varchar("sheet_id").references(() => characters.id, { onDelete: "set null" }),
  notePageId: varchar("note_page_id").references(() => notes.id, { onDelete: "set null" }),
  visibility: text("visibility").notNull().default("gm_only"),
  tags: text("tags").array().default(sql`ARRAY[]::text[]`),
  loreFields: jsonb("lore_fields").default({}),
  questData: jsonb("quest_data"),
  eventData: jsonb("event_data"),
  clueData: jsonb("clue_data"),
  locationData: jsonb("location_data"),
  factionData: jsonb("faction_data"),
  encounterData: jsonb("encounter_data"),
  magicData: jsonb("magic_data"),
  timelineData: jsonb("timeline_data"),
  isDeleted: boolean("is_deleted").default(false).notNull(),
  deletedAt: timestamp("deleted_at"),
  createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertEntitySchema = createInsertSchema(entities).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
  isDeleted: true,
  deletedAt: true,
});

export type InsertEntity = z.infer<typeof insertEntitySchema>;
export type Entity = typeof entities.$inferSelect;

export const LINK_TYPES = [
  "ally", "enemy", "member_of", "located_in", "related_to", "quest_target",
  "quest_giver", "owns", "controls", "parent_of", "child_of", "employs",
  "guards", "trades_with", "worships", "rivals", "mentor_of", "student_of",
  "found_at", "found_from", "related_quest", "custom"
] as const;
export type LinkType = typeof LINK_TYPES[number];

export const entityLinks = pgTable("entity_links", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }),
  worldId: varchar("world_id").references(() => worlds.id, { onDelete: "cascade" }),
  fromEntityId: varchar("from_entity_id").notNull().references(() => entities.id, { onDelete: "cascade" }),
  toEntityId: varchar("to_entity_id").notNull().references(() => entities.id, { onDelete: "cascade" }),
  linkType: text("link_type").notNull(),
  label: text("label"),
  metadata: jsonb("metadata").default({}),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertEntityLinkSchema = createInsertSchema(entityLinks).omit({
  id: true,
  createdAt: true,
});

export type InsertEntityLink = z.infer<typeof insertEntityLinkSchema>;
export type EntityLink = typeof entityLinks.$inferSelect;

// Canvas Realms: persisted spatial placement (position/size/z-order) of a world's
// nodes on the infinite worldbuilding canvas. A node references either a wiki
// entity or a world-scoped functional object (item / spell / character).
export const worldCanvasNodes = pgTable("world_canvas_nodes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  worldId: varchar("world_id").notNull().references(() => worlds.id, { onDelete: "cascade" }),
  refType: text("ref_type").notNull(), // "entity" | "item" | "spell" | "character"
  refId: varchar("ref_id").notNull(),
  x: real("x").notNull().default(0),
  y: real("y").notNull().default(0),
  width: real("width").notNull().default(280),
  height: real("height").notNull().default(200),
  z: integer("z").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (table) => ({
  uniqueWorldRef: uniqueIndex("world_canvas_nodes_world_ref_unique").on(table.worldId, table.refType, table.refId),
}));

export const insertWorldCanvasNodeSchema = createInsertSchema(worldCanvasNodes).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});

export type InsertWorldCanvasNode = z.infer<typeof insertWorldCanvasNodeSchema>;
export type WorldCanvasNode = typeof worldCanvasNodes.$inferSelect;

export const worldShareLinks = pgTable("world_share_links", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }),
  worldId: varchar("world_id").references(() => worlds.id, { onDelete: "cascade" }),
  token: text("token").notNull().unique(),
  createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
  isActive: boolean("is_active").default(true).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertWorldShareLinkSchema = createInsertSchema(worldShareLinks).omit({
  id: true,
  createdAt: true,
});
export type InsertWorldShareLink = z.infer<typeof insertWorldShareLinkSchema>;
export type WorldShareLink = typeof worldShareLinks.$inferSelect;

export const worldMaps = pgTable("world_maps", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }),
  worldId: varchar("world_id").references(() => worlds.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  imageUrl: text("image_url"),
  description: text("description"),
  parentMapId: varchar("parent_map_id").references((): AnyPgColumn => worldMaps.id, { onDelete: "set null" }),
  visibility: text("visibility").notNull().default("gm_only"),
  sortOrder: integer("sort_order").default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertWorldMapSchema = createInsertSchema(worldMaps).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertWorldMap = z.infer<typeof insertWorldMapSchema>;
export type WorldMap = typeof worldMaps.$inferSelect;

export const MAP_PIN_TYPES = ["text_reveal", "map_link", "entity_link"] as const;
export type MapPinType = typeof MAP_PIN_TYPES[number];

export const worldMapPins = pgTable("world_map_pins", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  mapId: varchar("map_id").notNull().references(() => worldMaps.id, { onDelete: "cascade" }),
  x: real("x").notNull(),
  y: real("y").notNull(),
  label: text("label"),
  icon: text("icon"),
  color: text("color").default("#f59e0b"),
  pinType: text("pin_type").notNull().default("text_reveal"),
  textContent: text("text_content"),
  targetMapId: varchar("target_map_id").references(() => worldMaps.id, { onDelete: "set null" }),
  targetEntityId: varchar("target_entity_id").references(() => entities.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertWorldMapPinSchema = createInsertSchema(worldMapPins).omit({
  id: true,
  createdAt: true,
});
export type InsertWorldMapPin = z.infer<typeof insertWorldMapPinSchema>;
export type WorldMapPin = typeof worldMapPins.$inferSelect;

export const worldCalendars = pgTable("world_calendars", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }),
  worldId: varchar("world_id").references(() => worlds.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  monthNames: jsonb("month_names").notNull().default(sql`'[]'::jsonb`),
  daysPerMonth: jsonb("days_per_month").notNull().default(sql`'[]'::jsonb`),
  weekDayNames: jsonb("week_day_names").notNull().default(sql`'[]'::jsonb`),
  currentYear: integer("current_year").default(1),
  currentMonth: integer("current_month").default(0),
  currentDay: integer("current_day").default(1),
  // The clock, and how long a day is on this calendar. A made-up world is
  // under no obligation to have twenty-four hours in a day, so the length is
  // the calendar's business and the current hour is read against it.
  currentHour: integer("current_hour").default(0).notNull(),
  hoursPerDay: integer("hours_per_day").default(24).notNull(),
  // Optional names for stretches of the day — Dawn, High Sun, Dark — shown
  // instead of a clock when the calendar has them. [{ name, from }].
  dayParts: jsonb("day_parts").notNull().default(sql`'[]'::jsonb`),
  // Which weekday the first day of year 1 lands on, so a GM can line the
  // week up with whatever their world already says it is.
  firstWeekday: integer("first_weekday").default(0).notNull(),
  // What this calendar is pinned to, so two of them can agree on when "now"
  // is: a real date, and the date on this calendar that falls on it. A real
  // date is the baseline because it's the one everybody already has.
  anchorIso: text("anchor_iso").default("2000-01-01").notNull(),
  anchorDate: jsonb("anchor_date").notNull().default(sql`'{"year":1,"month":0,"day":0,"hour":0}'::jsonb`),
  // A year that's one day longer now and then, as the rule rather than a
  // list. Null on a made-up calendar, which is most of them; the Earth
  // calendar needs it or it slips a day against reality every four years.
  leap: jsonb("leap"),
  // Days that come round every year by rule: a fixed date, or the nth
  // weekday of a month. They belong to the calendar, so importing one brings
  // its holidays and nobody ends up with a second copy to maintain.
  holidays: jsonb("holidays").notNull().default(sql`'[]'::jsonb`),
  yearSuffix: text("year_suffix").default(""),
  notes: jsonb("notes").default(sql`'{}'::jsonb`),
  events: jsonb("events").default(sql`'[]'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});

export const insertWorldCalendarSchema = createInsertSchema(worldCalendars).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertWorldCalendar = z.infer<typeof insertWorldCalendarSchema>;
export type WorldCalendar = typeof worldCalendars.$inferSelect;

export const worldTimelines = pgTable("world_timelines", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  worldId: varchar("world_id").references(() => worlds.id, { onDelete: "cascade" }),
  campaignId: varchar("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  color: text("color"),
  sortOrder: integer("sort_order").default(0),
  visibility: text("visibility").notNull().default("gm_only"),
  eras: jsonb("eras").default(sql`'[]'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertWorldTimelineSchema = createInsertSchema(worldTimelines).omit({
  id: true,
  createdAt: true,
});
export type InsertWorldTimeline = z.infer<typeof insertWorldTimelineSchema>;
export type WorldTimeline = typeof worldTimelines.$inferSelect;

export const worldTimelineEvents = pgTable("world_timeline_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }),
  worldId: varchar("world_id").references(() => worlds.id, { onDelete: "cascade" }),
  timelineId: varchar("timeline_id").references(() => worldTimelines.id, { onDelete: "cascade" }),
  title: text("title").notNull(),
  description: text("description"),
  date: text("date"),
  endDate: text("end_date"),
  era: text("era"),
  entityId: varchar("entity_id").references(() => entities.id, { onDelete: "set null" }),
  calendarId: varchar("calendar_id").references(() => worldCalendars.id, { onDelete: "set null" }),
  color: text("color"),
  icon: text("icon"),
  sortOrder: integer("sort_order").default(0),
  visibility: text("visibility").notNull().default("gm_only"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertWorldTimelineEventSchema = createInsertSchema(worldTimelineEvents).omit({
  id: true,
  createdAt: true,
});
export type InsertWorldTimelineEvent = z.infer<typeof insertWorldTimelineEventSchema>;
export type WorldTimelineEvent = typeof worldTimelineEvents.$inferSelect;

/**
 * Something that happens on a date.
 *
 * Dated by the shared instant rather than by a year/month/day, for the same
 * reason the campaign's clock is: an event has to stay on the same morning
 * when the GM switches calendars, not move because the new calendar counts
 * its months differently. `calendarId` records which calendar it was written
 * on, which is what a yearly festival needs — "the 3rd of Frostfall" only
 * means anything against the calendar that has a Frostfall.
 *
 * Character birthdays are NOT in here. They are read off the sheets of
 * whoever is on the player tracker and worked out on the spot, so changing a
 * birthday changes the calendar at once and there is nothing to keep in step.
 */
export const calendarEvents = pgTable("calendar_events", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  /** Which calendar it was written on; null if that calendar has since gone. */
  calendarId: varchar("calendar_id"),
  /** Real-world day number, time of day as a fraction. See shared/calendar.ts. */
  instant: doublePrecision("instant").notNull(),
  title: text("title").notNull(),
  body: text("body"),
  /** An Agnostic note this event is about: the session's log, an NPC, a place. */
  noteId: varchar("note_id"),
  color: text("color"),
  /** The GM's own notes on the calendar, which players never see. */
  gmOnly: boolean("gm_only").default(false).notNull(),
  /** Comes round every year: a festival, a founding, an anniversary. */
  yearly: boolean("yearly").default(false).notNull(),
  createdBy: varchar("created_by"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  campaignIdx: index("calendar_events_campaign_idx").on(table.campaignId, table.instant),
}));

export type CalendarEvent = typeof calendarEvents.$inferSelect;

export const worldCalendarSyncs = pgTable("world_calendar_syncs", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  worldId: varchar("world_id").notNull().references(() => worlds.id, { onDelete: "cascade" }),
  sourceCalendarId: varchar("source_calendar_id").notNull().references(() => worldCalendars.id, { onDelete: "cascade" }),
  targetCalendarId: varchar("target_calendar_id").notNull().references(() => worldCalendars.id, { onDelete: "cascade" }),
  epochOffset: integer("epoch_offset").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertWorldCalendarSyncSchema = createInsertSchema(worldCalendarSyncs).omit({
  id: true,
  createdAt: true,
});
export type InsertWorldCalendarSync = z.infer<typeof insertWorldCalendarSyncSchema>;
export type WorldCalendarSync = typeof worldCalendarSyncs.$inferSelect;

// ============================================
// CAMPAIGN MAP PINS (replaces scene_map_pins)
// ============================================

export const campaignMapPins = pgTable("campaign_map_pins", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  sceneId: varchar("scene_id").notNull().references(() => scenes.id, { onDelete: "cascade" }),
  levelId: varchar("level_id"), // battlemap level (null = ground)
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  x: real("x").notNull().default(0),
  y: real("y").notNull().default(0),
  label: text("label").default(""),
  icon: text("icon").default("pin"),
  color: text("color").default("#f59e0b"),
  pinType: text("pin_type").notNull().default("text_reveal"),
  textContent: text("text_content"),
  targetSceneId: varchar("target_scene_id"),
  isShop: boolean("is_shop").default(false),
  // The shop's running budget for BUYING items from players (paid out on a
  // sell-to-shop transaction), in the same flat whole-number monetary unit as
  // item `price`. A sale pays out of this and it goes down; the GM tops it
  // back up by editing it directly. <= 0 or null means unlimited (no cap) -
  // this covers every pre-existing shop, whose value defaulted to 0 back when
  // this column was unused dead weight.
  shopkeeperMoney: integer("shopkeeper_money").default(0),
  shopkeeperCharacterId: varchar("shopkeeper_character_id"),
  defaultSellPercentage: integer("default_sell_percentage").default(80),
  // Snapshot of the currency items (from admin/My Library) this shop accepts
  // as payment and pays out with, captured at pick-time like `shopItems.itemData`
  // so a later edit/delete of the source item never breaks an existing shop.
  // Buying requires the player's held total across ONLY these names to cover
  // the cost; selling pays out in whichever of these the player chooses,
  // falling back across the rest of the list to cover what one alone can't.
  acceptedCurrencies: jsonb("accepted_currencies").$type<{ name: string; price: number; image?: string | null }[]>().default(sql`'[]'::jsonb`).notNull(),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertCampaignMapPinSchema = createInsertSchema(campaignMapPins).omit({
  id: true,
  createdAt: true,
});
export type InsertCampaignMapPin = z.infer<typeof insertCampaignMapPinSchema>;
export type CampaignMapPin = typeof campaignMapPins.$inferSelect;

// ============================================
// SHOP ITEMS (attached to campaign map pins)
// ============================================

export const shopItems = pgTable("shop_items", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  pinId: varchar("pin_id").notNull().references(() => campaignMapPins.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  image: text("image"),
  price: integer("price").notNull().default(0), // Flat whole-number monetary value
  itemType: text("item_type"),
  quantity: integer("quantity").notNull().default(-1),
  itemData: jsonb("item_data"),
  createdAt: timestamp("created_at").defaultNow(),
});

export const insertShopItemSchema = createInsertSchema(shopItems).omit({
  id: true,
  createdAt: true,
});
export type InsertShopItem = z.infer<typeof insertShopItemSchema>;
export type ShopItem = typeof shopItems.$inferSelect;

export const shopHaggleRolls = pgTable("shop_haggle_rolls", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  pinId: varchar("pin_id").notNull().references(() => campaignMapPins.id, { onDelete: "cascade" }),
  characterId: varchar("character_id").notNull(),
  characterName: text("character_name").default(""),
  roll: integer("roll").notNull(),
  sellPercentage: integer("sell_percentage").notNull(),
  d20Result: integer("d20_result").notNull(),
  charismaMod: integer("charisma_mod").default(0),
  createdAt: timestamp("created_at").defaultNow(),
}, (table) => [
  uniqueIndex("shop_haggle_rolls_pin_character_unique").on(table.pinId, table.characterId),
]);

export const insertShopHaggleRollSchema = createInsertSchema(shopHaggleRolls).omit({
  id: true,
  createdAt: true,
});
export type InsertShopHaggleRoll = z.infer<typeof insertShopHaggleRollSchema>;
export type ShopHaggleRoll = typeof shopHaggleRolls.$inferSelect;

export const classes = pgTable("classes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  description: text("description"),
  image: text("image"),
  system: text("system").notNull().default("aa-v2"),
  // AA V3 only: when true this class is "universal" — auto-assigned to every
  // V3 character on creation and backfilled onto existing V3 characters when
  // the flag is turned on. Ignored for V2/other systems.
  applyToAll: boolean("apply_to_all").default(false).notNull(),
  // AA V3 only: per-class visibility gating. 'all' = visible to everyone (default).
  // 'item' = hidden unless the character owns the item named by requiredItemId.
  // 'knowledge' = hidden unless the character has the knowledge named by requiredKnowledgeName.
  // Progression already made in a now-locked class is preserved and shown read-only.
  visibilityMode: text("visibility_mode").default("all").notNull(),
  requiredItemId: text("required_item_id"),
  requiredKnowledgeName: text("required_knowledge_name"),
  skillTreeId: text("skill_tree_id"),
  gridWidth: integer("grid_width").default(7).notNull(),
  gridHeight: integer("grid_height").default(10).notNull(),
  defaultViewX: integer("default_view_x"),
  defaultViewY: integer("default_view_y"),
  defaultViewZoom: real("default_view_zoom"),
  ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertClassSchema = createInsertSchema(classes).omit({
  id: true,
  createdAt: true,
});
export type InsertClass = z.infer<typeof insertClassSchema>;
export type GameClass = typeof classes.$inferSelect;

export const classSkillNodes = pgTable("class_skill_nodes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  classId: varchar("class_id").notNull().references(() => classes.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description"),
  icon: text("icon"),
  image: text("image"),
  gridX: integer("grid_x").notNull().default(0),
  gridY: integer("grid_y").notNull().default(0),
  tier: integer("tier").default(1).notNull(),
  cost: integer("cost").default(1).notNull(),
  effects: jsonb("effects").default([]).notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertClassSkillNodeSchema = createInsertSchema(classSkillNodes).omit({
  id: true,
  createdAt: true,
});
export type InsertClassSkillNode = z.infer<typeof insertClassSkillNodeSchema>;
export type ClassSkillNode = typeof classSkillNodes.$inferSelect;

export const classSkillConnections = pgTable("class_skill_connections", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  classId: varchar("class_id").notNull().references(() => classes.id, { onDelete: "cascade" }),
  fromNodeId: varchar("from_node_id").notNull().references(() => classSkillNodes.id, { onDelete: "cascade" }),
  toNodeId: varchar("to_node_id").notNull().references(() => classSkillNodes.id, { onDelete: "cascade" }),
});

export const insertClassSkillConnectionSchema = createInsertSchema(classSkillConnections).omit({
  id: true,
});
export type InsertClassSkillConnection = z.infer<typeof insertClassSkillConnectionSchema>;
export type ClassSkillConnection = typeof classSkillConnections.$inferSelect;

export const characterClasses = pgTable("character_classes", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  characterId: varchar("character_id").notNull().references(() => characters.id, { onDelete: "cascade" }),
  classId: varchar("class_id").notNull().references(() => classes.id, { onDelete: "cascade" }),
  classLevel: integer("class_level").notNull().default(1),
  classPoints: integer("class_points").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  uniqueCharacterClass: uniqueIndex("character_classes_char_class_unique").on(
    table.characterId,
    table.classId
  ),
}));

export const insertCharacterClassSchema = createInsertSchema(characterClasses).omit({
  id: true,
  createdAt: true,
});
export type InsertCharacterClass = z.infer<typeof insertCharacterClassSchema>;
export type CharacterClass = typeof characterClasses.$inferSelect;

export const characterClassSkills = pgTable("character_class_skills", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  characterId: varchar("character_id").notNull().references(() => characters.id, { onDelete: "cascade" }),
  classId: varchar("class_id").notNull().references(() => classes.id, { onDelete: "cascade" }),
  nodeId: varchar("node_id").notNull().references(() => classSkillNodes.id, { onDelete: "cascade" }),
  unlockedAt: timestamp("unlocked_at").defaultNow().notNull(),
}, (table) => ({
  uniqueCharacterClassSkill: uniqueIndex("character_class_skills_unique").on(
    table.characterId,
    table.nodeId
  ),
}));

export const insertCharacterClassSkillSchema = createInsertSchema(characterClassSkills).omit({
  id: true,
  unlockedAt: true,
});
export type InsertCharacterClassSkill = z.infer<typeof insertCharacterClassSkillSchema>;
export type CharacterClassSkill = typeof characterClassSkills.$inferSelect;

export const worldCollaborators = pgTable("world_collaborators", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  worldId: varchar("world_id").notNull().references(() => worlds.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  role: text("role").notNull().default("editor"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  uniqueWorldUser: uniqueIndex("world_collaborators_unique").on(table.worldId, table.userId),
}));

export const insertWorldCollaboratorSchema = createInsertSchema(worldCollaborators).omit({
  id: true,
  createdAt: true,
});
export type InsertWorldCollaborator = z.infer<typeof insertWorldCollaboratorSchema>;
export type WorldCollaborator = typeof worldCollaborators.$inferSelect;

export const entityAccess = pgTable("entity_access", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  entityId: varchar("entity_id").notNull().references(() => entities.id, { onDelete: "cascade" }),
  userId: varchar("user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  accessLevel: text("access_level").notNull().default("view"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (table) => ({
  uniqueEntityUser: uniqueIndex("entity_access_unique").on(table.entityId, table.userId),
}));

export const insertEntityAccessSchema = createInsertSchema(entityAccess).omit({
  id: true,
  createdAt: true,
});
export type InsertEntityAccess = z.infer<typeof insertEntityAccessSchema>;
export type EntityAccess = typeof entityAccess.$inferSelect;

export const spectatorTokens = pgTable("spectator_tokens", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }).unique(),
  token: text("token").notNull().unique(),
  createdBy: varchar("created_by").references(() => users.id, { onDelete: "set null" }),
  expiresAt: timestamp("expires_at"), // Null = never expires
  createdAt: timestamp("created_at").defaultNow().notNull(),
});

export const insertSpectatorTokenSchema = createInsertSchema(spectatorTokens).omit({
  id: true,
  createdAt: true,
});
export type InsertSpectatorToken = z.infer<typeof insertSpectatorTokenSchema>;
export type SpectatorToken = typeof spectatorTokens.$inferSelect;

// AA V3 crafted spells. Each craft attempt that succeeds creates a row.
// GM authors name/description/image; admin approval marks a composition canonical.
export const v3Spells = pgTable("v3_spells", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }),
  // Spellbook item this spell lives in (null for canonical/template rows). When the
  // spellbook item is deleted the crafted spell rows are removed with it.
  spellbookItemId: varchar("spellbook_item_id").references((): any => items.id, { onDelete: "cascade" }),
  // Full composition snapshot { core, secondaries:[{element,role}], intent, delivery, reach, duration }
  composition: jsonb("composition").$type<V3SpellComposition>().notNull(),
  // Order-independent canonical hash of the composition (for canonical matching)
  compositionHash: text("composition_hash").notNull(),
  name: text("name").notNull().default(""),
  description: text("description").notNull().default(""),
  image: text("image"),
  manaCost: integer("mana_cost").notNull().default(0),
  craftDc: integer("craft_dc").notNull().default(0),
  createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdByCharacterId: varchar("created_by_character_id").references(() => characters.id, { onDelete: "set null" }),
  authoredByUserId: varchar("authored_by_user_id").references(() => users.id, { onDelete: "set null" }), // GM who authored flavor
  // Personal-library owner for canonical/template rows (NULL = global/admin row).
  ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  status: text("status").notNull().default("awaiting_gm"), // awaiting_gm|ready|approved|rejected
  isCanonical: boolean("is_canonical").notNull().default(false),
  flagged: boolean("flagged").notNull().default(false), // name contains profanity; censored in non-18+ campaigns
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => ({
  hashIdx: index("v3_spells_hash_idx").on(t.compositionHash),
  campaignIdx: index("v3_spells_campaign_idx").on(t.campaignId),
}));
export const insertV3SpellSchema = createInsertSchema(v3Spells, {
  composition: z.custom<V3SpellComposition>(),
}).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertV3Spell = z.infer<typeof insertV3SpellSchema>;
export type V3Spell = typeof v3Spells.$inferSelect;

// AA V3 only: admin-configurable unlock conditions gating which of the 17 V3
// elements a player may use when crafting a spell. Each row is one OR'd
// condition for an element: a required Knowledge (custom skill, matched by name)
// OR a required item (matched by template/name; optionally consumed on craft).
// An element with zero rows is freely usable by everyone (current behavior).
export const v3ElementRequirements = pgTable("v3_element_requirements", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  element: text("element").notNull(), // one of the 17 V3 element keys
  conditionType: text("condition_type").notNull(), // 'knowledge' | 'item'
  knowledgeName: text("knowledge_name"), // for knowledge conditions (matched case-insensitively by name)
  itemId: varchar("item_id").references((): any => items.id, { onDelete: "cascade" }), // admin system item id (item conditions)
  itemName: text("item_name"), // denormalized item name for display + name fallback match
  consumed: boolean("consumed").notNull().default(false), // item consumed on successful craft (item conditions only)
  // Personal-library owner (NULL = global/admin row).
  ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  elementIdx: index("v3_element_requirements_element_idx").on(t.element),
}));
export const insertV3ElementRequirementSchema = createInsertSchema(v3ElementRequirements).omit({
  id: true,
  createdAt: true,
});
export type InsertV3ElementRequirement = z.infer<typeof insertV3ElementRequirementSchema>;
export type V3ElementRequirement = typeof v3ElementRequirements.$inferSelect;

// AA V3 only: admin-authored weapon Techniques. A technique has a profile
// image, description, flat energy cost, optional unlock requirements (same OR'd
// knowledge/item conditions as element requirements, stored inline as jsonb),
// and a roll mode: "base_damage" rolls the weapon's base-attack level dice;
// "skill_check" rolls 1d{attrDie}+skillMod for `skillKey` (a V3 skill key).
export const v3Techniques = pgTable("v3_techniques", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  image: text("image"),
  description: text("description"),
  energyCost: integer("energy_cost").notNull().default(0),
  rollMode: text("roll_mode").notNull().default("base_damage"), // 'base_damage' | 'skill_check'
  skillKey: text("skill_key"), // V3 skill key, used when rollMode === 'skill_check'
  // OR'd unlock conditions (V3ElementCondition[] from shared/v3spells.ts). Empty
  // array => the technique is unlocked for everyone who owns the weapon.
  requirements: jsonb("requirements").$type<{ conditionType: "knowledge" | "item"; knowledgeName?: string | null; itemId?: string | null; itemName?: string | null; consumed?: boolean | null }[]>().default(sql`'[]'::jsonb`),
  system: text("system").notNull().default("aa-v3"),
  ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export const insertV3TechniqueSchema = createInsertSchema(v3Techniques).omit({
  id: true,
  createdAt: true,
});
export type InsertV3Technique = z.infer<typeof insertV3TechniqueSchema>;
export type V3Technique = typeof v3Techniques.$inferSelect;

// AA V3 only: admin-defined Action Token types. Each type has a name, a
// profile image, and a description. GMs can assign these to specific characters.
export const v3ActionTokenTypes = pgTable("v3_action_token_types", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  image: text("image"),
  description: text("description"),
  system: text("system").notNull().default("aa-v3"),
  ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export const insertV3ActionTokenTypeSchema = createInsertSchema(v3ActionTokenTypes).omit({
  id: true,
  createdAt: true,
});
export type InsertV3ActionTokenType = z.infer<typeof insertV3ActionTokenTypeSchema>;
export type V3ActionTokenType = typeof v3ActionTokenTypes.$inferSelect;

// AA V3 only: admin/GM-defined "Advanced Item Types" (e.g. "Metal Weapon").
// Items may be tagged with one of these, and crafter repair recipes target one
// to determine which items they can repair.
export const advancedItemTypes = pgTable("advanced_item_types", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  system: text("system").notNull().default("aa-v3"),
  sortOrder: integer("sort_order").default(0).notNull(),
  ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export const insertAdvancedItemTypeSchema = createInsertSchema(advancedItemTypes).omit({
  id: true,
  createdAt: true,
});
export type InsertAdvancedItemType = z.infer<typeof insertAdvancedItemTypeSchema>;
export type AdvancedItemType = typeof advancedItemTypes.$inferSelect;

// Per-character action token assignments: a character can have zero or more
// Action Token types assigned by a GM. Using a token does NOT remove it.
export const characterActionTokens = pgTable("character_action_tokens", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  characterId: varchar("character_id").notNull().references(() => characters.id, { onDelete: "cascade" }),
  tokenTypeId: varchar("token_type_id").notNull().references(() => v3ActionTokenTypes.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  charIdx: index("character_action_tokens_char_idx").on(t.characterId),
}));
export type CharacterActionToken = typeof characterActionTokens.$inferSelect;

// AA V3 ammunition type definitions (admin-managed). A ranged weapon declares
// which type it uses; an ammunition item declares which type it is.
export const v3AmmunitionTypes = pgTable("v3_ammunition_types", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  system: text("system").notNull().default("aa-v3"),
  ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export const insertV3AmmunitionTypeSchema = createInsertSchema(v3AmmunitionTypes).omit({
  id: true,
  createdAt: true,
});
export type InsertV3AmmunitionType = z.infer<typeof insertV3AmmunitionTypeSchema>;
export type V3AmmunitionType = typeof v3AmmunitionTypes.$inferSelect;

// AA V3 only: a named group/bundle of techniques. Weapons assign one or more
// groups (items.v3TechniqueGroupIds) and thereby grant all member techniques.
export const v3TechniqueGroups = pgTable("v3_technique_groups", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  system: text("system").notNull().default("aa-v3"),
  ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export const insertV3TechniqueGroupSchema = createInsertSchema(v3TechniqueGroups).omit({
  id: true,
  createdAt: true,
});
export type InsertV3TechniqueGroup = z.infer<typeof insertV3TechniqueGroupSchema>;
export type V3TechniqueGroup = typeof v3TechniqueGroups.$inferSelect;

// Join: which techniques belong to which group (many-to-many).
export const v3TechniqueGroupMembers = pgTable("v3_technique_group_members", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  groupId: varchar("group_id").notNull().references((): any => v3TechniqueGroups.id, { onDelete: "cascade" }),
  techniqueId: varchar("technique_id").notNull().references((): any => v3Techniques.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  groupIdx: index("v3_technique_group_members_group_idx").on(t.groupId),
  uniqueMember: index("v3_technique_group_members_unique_idx").on(t.groupId, t.techniqueId),
}));
export type V3TechniqueGroupMember = typeof v3TechniqueGroupMembers.$inferSelect;

// ---------------------------------------------------------------------------
// Map Maker
// ---------------------------------------------------------------------------
// A user-authored map: a painted terrain raster (freehand brush, or a
// procedurally generated fill) plus a layer of placed stamp instances. Maps
// are owned by whoever created them and can be imported into any campaign as
// a new Scene (a flattened snapshot — the Map stays independently editable
// afterward, it isn't linked back to the Scene it produced).
export const maps = pgTable("maps", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  ownerUserId: varchar("owner_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  name: text("name").notNull().default("Untitled Map"),
  width: integer("width").notNull().default(2000),
  height: integer("height").notNull().default(1500),
  gridSize: integer("grid_size").notNull().default(50),
  // "regional" (world/continent-scale) or "battle" (tactical encounter
  // scale) — purely a UI/default hint (battle maps default their grid
  // overlay on); nothing else in the data model branches on it.
  mapType: text("map_type").notNull().default("regional"),
  // The painted/procedurally-generated terrain layer, flattened to a single
  // raster image (data URL uploaded through the existing image pipeline).
  // Null until the author paints or generates something.
  terrainImage: text("terrain_image"),
  thumbnail: text("thumbnail"),
  // Which variant "state" every placed stamp on this map currently renders
  // in — see stampAssetVariants below. A stamp with fewer variants than
  // this index just clamps to its last one, so the map-wide hotkey can
  // step past an object's variant count with no per-object bookkeeping.
  activeVariantIndex: integer("active_variant_index").notNull().default(0),
  // Which of MAP_STYLES this map was started from. A style picks the canvas,
  // the grid and which asset packs come to hand; it does not change what the
  // file is, so one editor serves world maps and battlemaps alike.
  style: text("style").notNull().default("blank"),
  // The grid, in full: type, size, offset, colour, and what one cell is worth
  // in the world. Kept here rather than as loose columns because it travels to
  // the campaign as a unit - see MapGrid in shared/mapDoc.ts.
  grid: jsonb("grid").$type<Record<string, any>>(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
export const insertMapSchema = createInsertSchema(maps).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertMap = z.infer<typeof insertMapSchema>;
// Named GameMap, not Map — the bare name would shadow the built-in generic
// `Map` type wherever this is imported unqualified.
export type GameMap = typeof maps.$inferSelect;

// A logical stamp ("Carriage", "Pine Tree") — admin-authored, shared across
// every map. The asset itself has no image; its variants do (see below).
export const stampAssets = pgTable("stamp_assets", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  name: text("name").notNull(),
  category: text("category").notNull().default("misc"),
  createdByUserId: varchar("created_by_user_id").notNull().references(() => users.id, { onDelete: "cascade" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export const insertStampAssetSchema = createInsertSchema(stampAssets).omit({
  id: true,
  createdAt: true,
});
export type InsertStampAsset = z.infer<typeof insertStampAssetSchema>;
export type StampAsset = typeof stampAssets.$inferSelect;

// One image variant of a stamp asset ("Normal", "On Fire", ...), ordered by
// sortOrder. A map's activeVariantIndex picks which variant every placed
// instance of this asset renders as — so swapping "state" for a whole map
// (e.g. a village catching fire) is one number changing, not a per-object edit.
export const stampAssetVariants = pgTable("stamp_asset_variants", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  stampAssetId: varchar("stamp_asset_id").notNull().references(() => stampAssets.id, { onDelete: "cascade" }),
  label: text("label").notNull().default("Default"),
  image: text("image").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  assetIdx: index("stamp_asset_variants_asset_idx").on(t.stampAssetId),
}));
export const insertStampAssetVariantSchema = createInsertSchema(stampAssetVariants).omit({
  id: true,
  createdAt: true,
});
export type InsertStampAssetVariant = z.infer<typeof insertStampAssetVariantSchema>;
export type StampAssetVariant = typeof stampAssetVariants.$inferSelect;

// A placed stamp instance on a map. width/height is the instance's footprint
// in map pixels at rotation 0 — fixed at placement/resize time, independent
// of which variant is currently showing, so swapping variants (per-map,
// via activeVariantIndex) never shifts an object's position or size.
export const mapObjects = pgTable("map_objects", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  mapId: varchar("map_id").notNull().references(() => maps.id, { onDelete: "cascade" }),
  stampAssetId: varchar("stamp_asset_id").notNull().references(() => stampAssets.id, { onDelete: "cascade" }),
  x: real("x").notNull(),
  y: real("y").notNull(),
  rotation: real("rotation").notNull().default(0),
  width: real("width").notNull().default(100),
  height: real("height").notNull().default(100),
  zIndex: integer("z_index").notNull().default(0),
  // Per-map grouping for the Layers panel (visibility toggling / where a
  // new placement lands) — independent of stampAssets.category, which is
  // just the asset library's own browsing organization.
  layer: text("layer").notNull().default("structures"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  mapIdx: index("map_objects_map_idx").on(t.mapId),
}));
export const insertMapObjectSchema = createInsertSchema(mapObjects).omit({
  id: true,
  createdAt: true,
});
export type InsertMapObject = z.infer<typeof insertMapObjectSchema>;
export type MapObject = typeof mapObjects.$inferSelect;

// ---------------------------------------------------------------------------
// The map document
//
// A map is a structured document, not a picture: layers holding independent
// elements over a terrain mask. See shared/mapDoc.ts for what each kind of
// element is. The two tables below are that document; `terrainImage` above is
// a rendering of part of it, and the PNG export is a rendering of all of it.
// ---------------------------------------------------------------------------

// One layer of a map. Art layers are drawn; VTT layers carry the data a
// campaign needs to make the map playable and are left out of the art; GM
// layers are both hidden from players and left out of a player-facing export.
export const mapLayers = pgTable("map_layers", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  mapId: varchar("map_id").notNull().references(() => maps.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  // "art" | "vtt" | "gm" — see MAP_LAYER_KINDS.
  kind: text("kind").notNull().default("art"),
  // Bottom of the stack first, the way the map is drawn.
  sortOrder: integer("sort_order").notNull().default(0),
  visible: boolean("visible").notNull().default(true),
  locked: boolean("locked").notNull().default(false),
  opacity: real("opacity").notNull().default(1),
  // Layer folders: a layer with a parent is nested inside it in the panel.
  parentId: varchar("parent_id"),
  createdAt: timestamp("created_at").defaultNow().notNull(),
}, (t) => ({
  mapIdx: index("map_layers_map_idx").on(t.mapId, t.sortOrder),
}));
export const insertMapLayerSchema = createInsertSchema(mapLayers).omit({
  id: true,
  createdAt: true,
});
export type InsertMapLayer = z.infer<typeof insertMapLayerSchema>;
export type MapLayer = typeof mapLayers.$inferSelect;

// Every non-terrain thing on a map: stamps, paths, walls, shapes, text,
// lights, regions, doors and links. One table rather than nine because every
// one of them is selected, moved, ordered, locked, hidden and grouped the same
// way; only what is INSIDE `data` differs, and that is typed in shared/mapDoc.
export const mapElements = pgTable("map_elements", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  mapId: varchar("map_id").notNull().references(() => maps.id, { onDelete: "cascade" }),
  layerId: varchar("layer_id").references(() => mapLayers.id, { onDelete: "cascade" }),
  // One of MAP_ELEMENT_KINDS.
  kind: text("kind").notNull(),
  // Optional author-given name, shown in the layers panel instead of "Stamp".
  name: text("name"),
  // The element's own box in map pixels, before rotation. Point-and-line
  // kinds (paths, walls, regions) keep their geometry in `data` and use this
  // as the bounding box the selection handles work from.
  x: real("x").notNull().default(0),
  y: real("y").notNull().default(0),
  width: real("width").notNull().default(100),
  height: real("height").notNull().default(100),
  rotation: real("rotation").notNull().default(0),
  flipX: boolean("flip_x").notNull().default(false),
  flipY: boolean("flip_y").notNull().default(false),
  opacity: real("opacity").notNull().default(1),
  zIndex: integer("z_index").notNull().default(0),
  locked: boolean("locked").notNull().default(false),
  hidden: boolean("hidden").notNull().default(false),
  // Elements sharing a group id move, scale and rotate together.
  groupId: varchar("group_id"),
  data: jsonb("data").$type<Record<string, any>>().notNull().default(sql`'{}'::jsonb`),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
}, (t) => ({
  mapIdx: index("map_elements_map_idx").on(t.mapId),
  layerIdx: index("map_elements_layer_idx").on(t.layerId, t.zIndex),
}));
export const insertMapElementSchema = createInsertSchema(mapElements).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertMapElement = z.infer<typeof insertMapElementSchema>;
export type MapElement = typeof mapElements.$inferSelect;

// ===========================================================================
// Swampy — "The Lanterns Beyond the Veil"
//
// Three tables, all scoped by `system = 'swampy'` (or by campaign) so nothing
// here is visible to any other system's library. See shared/swampy.ts for the
// rules these carry.
// ===========================================================================

// Warrens: real, living worlds beyond the Veil. Authored in the admin/personal
// library like any other system content, then reachable per character.
// A Warren's condition is the single biggest lever on magic drawn from it.
export const swampyWarrens = pgTable("swampy_warrens", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  system: text("system").notNull().default("swampy"),
  // Null for a global admin row; set for a personal ("My Library") row.
  ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  // Set when a GM authors a Warren inside one campaign rather than the library.
  campaignId: varchar("campaign_id").references(() => campaigns.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  description: text("description").default("").notNull(),
  image: text("image"),
  // One of SWAMPY_WARREN_CONDITIONS.
  condition: text("condition").notNull().default("flourishing"),
  // Free text: what this Warren is like, so the Nature check has something to
  // check against.
  nature: text("nature").default("").notNull(),
  // Literal routes through the Warren's lands - roads, rivers, passes, root
  // bridges, sea routes, tunnels. [{ id, name, description }]
  paths: jsonb("paths").$type<{ id: string; name: string; description: string }[]>().notNull().default(sql`'[]'::jsonb`),
  // Houses connected to this Warren. A god can be connected to a Warren but
  // does not own it, so this is a loose association, not ownership.
  houses: jsonb("houses").$type<{ id: string; name: string; description: string }[]>().notNull().default(sql`'[]'::jsonb`),
  // Lasting damage from Overdrawing or from the story.
  scars: jsonb("scars").$type<{ id: string; name: string; description: string }[]>().notNull().default(sql`'[]'::jsonb`),
  gmNotes: text("gm_notes").default("").notNull(),
  createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
export const insertSwampyWarrenSchema = createInsertSchema(swampyWarrens).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertSwampyWarren = z.infer<typeof insertSwampyWarrenSchema>;
export type SwampyWarren = typeof swampyWarrens.$inferSelect;

// The Working Ledger: a log of precedents created during play, NOT a
// prewritten spell list. Campaign-scoped, because a precedent is set at a
// particular table. Every field the brief lists is recorded so an established
// technique can be relied on, learned, copied, countered, altered, or improved.
export const swampyWorkings = pgTable("swampy_workings", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  campaignId: varchar("campaign_id").notNull().references(() => campaigns.id, { onDelete: "cascade" }),
  name: text("name").notNull(),
  warrenId: varchar("warren_id").references(() => swampyWarrens.id, { onDelete: "set null" }),
  // Kept alongside warrenId so a ledger entry still reads correctly if the
  // Warren row is later removed - a precedent shouldn't lose its history.
  warrenName: text("warren_name").default("").notNull(),
  method: text("method").default("").notNull(),
  effect: text("effect").default("").notNull(),
  cost: text("cost").default("").notNull(),
  limits: text("limits").default("").notNull(),
  conditionInteraction: text("condition_interaction").default("").notNull(),
  risk: text("risk").default("").notNull(),
  // Who established it, and which character was Drawing at the time.
  createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  characterId: varchar("character_id").references(() => characters.id, { onDelete: "set null" }),
  characterName: text("character_name").default("").notNull(),
  createdAt: timestamp("created_at").defaultNow().notNull(),
  updatedAt: timestamp("updated_at").defaultNow().notNull(),
});
export const insertSwampyWorkingSchema = createInsertSchema(swampyWorkings).omit({
  id: true,
  createdAt: true,
  updatedAt: true,
});
export type InsertSwampyWorking = z.infer<typeof insertSwampyWorkingSchema>;
export type SwampyWorking = typeof swampyWorkings.$inferSelect;

// Deck of Houses: the cards a reading is drawn from. Authored in the library
// like Warrens are; a reading itself is transient and isn't stored.
export const swampyHouseCards = pgTable("swampy_house_cards", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  system: text("system").notNull().default("swampy"),
  ownerUserId: varchar("owner_user_id").references(() => users.id, { onDelete: "set null" }),
  name: text("name").notNull(),
  // Which House / god / Seat the card belongs to, if any.
  house: text("house").default("").notNull(),
  image: text("image"),
  // A reading reveals movement and pressure, so each card reads two ways.
  uprightMeaning: text("upright_meaning").default("").notNull(),
  reversedMeaning: text("reversed_meaning").default("").notNull(),
  sortOrder: integer("sort_order").notNull().default(0),
  createdByUserId: varchar("created_by_user_id").references(() => users.id, { onDelete: "set null" }),
  createdAt: timestamp("created_at").defaultNow().notNull(),
});
export const insertSwampyHouseCardSchema = createInsertSchema(swampyHouseCards).omit({
  id: true,
  createdAt: true,
});
export type InsertSwampyHouseCard = z.infer<typeof insertSwampyHouseCardSchema>;
export type SwampyHouseCard = typeof swampyHouseCards.$inferSelect;

// ---------------------------------------------------------------------------
// Tables that are created by hand at boot (see server/app.ts), declared here
// so they survive a deploy.
//
// This is not decoration. The build runs `drizzle-kit push --force`, which
// makes the database match this file and DROPS anything that is not in it.
// These four were created by raw SQL and never declared, so every single
// deploy wiped them: the picture captions went back to nothing and a scan
// that had run for hours started again from zero, the smith's spend for the
// month reset, and the owner's choice of brain and their paused scan were
// forgotten. It looked like a bug in the scan and it was a bug in the build.
//
// Each one matches the CREATE TABLE in server/app.ts exactly. Change one and
// change the other, or push will quietly alter the table on the next deploy.
// ---------------------------------------------------------------------------

/** What every picture in the image library shows. See server/imageIndex.ts. */
export const agImageIndex = pgTable("ag_image_index", {
  fileId: text("file_id").primaryKey(),
  name: text("name").notNull().default(""),
  folder: text("folder").notNull().default(""),
  caption: text("caption").notNull().default(""),
  indexedAt: timestamp("indexed_at").notNull().defaultNow(),
});

/** What the item smith has spent, per call. See server/itemSmithBudget.ts. */
export const itemSmithSpend = pgTable("item_smith_spend", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  month: text("month").notNull(),
  model: text("model").notNull(),
  inputTokens: integer("input_tokens").notNull().default(0),
  outputTokens: integer("output_tokens").notNull().default(0),
  cacheWriteTokens: integer("cache_write_tokens").notNull().default(0),
  cacheReadTokens: integer("cache_read_tokens").notNull().default(0),
  microUsd: bigint("micro_usd", { mode: "number" }).notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ monthIdx: index("item_smith_spend_month_idx").on(t.month) }));

/** The smith's owner: which brain, and whether the picture scan is paused. */
export const itemSmithPrefs = pgTable("item_smith_prefs", {
  ownerEmail: text("owner_email").primaryKey(),
  prefer: text("prefer").notNull().default("pc"),
  updatedAt: timestamp("updated_at").notNull().defaultNow(),
  scanPaused: boolean("scan_paused").notNull().default(false),
});

/**
 * Library pictures the smith has already put on a sheet.
 *
 * A trail, not a single value. "Give me a different one" has to keep
 * meaning something the fourth time it is asked, and knowing only the
 * picture that is on there now makes the search flip between the best
 * two for ever.
 */
export const agPicturePicks = pgTable("ag_picture_picks", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  noteId: varchar("note_id").notNull(),
  source: text("source").notNull(),
  createdAt: timestamp("created_at").notNull().defaultNow(),
}, (t) => ({ noteIdx: index("ag_picture_picks_note_idx").on(t.noteId) }));

/** Extra blocks somebody added to a sheet by hand. */
export const customFields = pgTable("custom_fields", {
  id: varchar("id").primaryKey().default(sql`gen_random_uuid()`),
  ownerType: text("owner_type").notNull(),
  ownerId: varchar("owner_id").notNull(),
  header: text("header").notNull(),
  body: text("body").default(""),
  gmOnly: boolean("gm_only").notNull().default(false),
  gmNotes: text("gm_notes").default(""),
  sortOrder: integer("sort_order").notNull().default(0),
  createdAt: timestamp("created_at").notNull().defaultNow(),
});
