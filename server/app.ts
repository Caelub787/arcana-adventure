import { type Server } from "node:http";
import { DEFAULT_BATTLEMAP, PAST_DEFAULT_BATTLEMAPS } from "@shared/battlemapDefaults";
import { GREGORIAN_NAME, PAST_GREGORIAN_NAMES } from "@shared/calendar";
import path from "node:path";

import express, { type Express, type Request, Response, NextFunction } from "express";
import session from "express-session";
import ConnectPgSimple from "connect-pg-simple";
import { Pool, neonConfig } from "@neondatabase/serverless";
import ws from "ws";
import { registerRoutes } from "./routes";
import { pool as dbPool } from "./db";
import { AGNOSTIC_SCHEMA_STATEMENTS } from "@shared/agnostic-schema";
import { runAgnosticProvisioning } from "./agnostic/provision";

export function log(message: string, source = "express") {
  const formattedTime = new Date().toLocaleTimeString("en-US", {
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hour12: true,
  });

  console.log(`${formattedTime} [${source}] ${message}`);
}

export const app = express();

declare module 'http' {
  interface IncomingMessage {
    rawBody: unknown
  }
}

// Trust proxy for production (Replit uses reverse proxy)
const isProduction = process.env.NODE_ENV === 'production';
if (isProduction) {
  app.set('trust proxy', 1);
}

// Configure Neon to use WebSocket for connections (required for Node.js)
neonConfig.webSocketConstructor = ws;

// PostgreSQL session store for persistence across server restarts
const PgStore = ConnectPgSimple(session);
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  max: 10
});

app.use(session({
  store: new PgStore({
    pool,
    createTableIfMissing: true,
    tableName: 'session',
    pruneSessionInterval: 900 // Prune expired sessions every 15 minutes
  }),
  secret: process.env.SESSION_SECRET || 'arcana-adventures-secret-key',
  resave: false,
  saveUninitialized: false,
  proxy: isProduction, // Trust the reverse proxy in production
  cookie: { 
    secure: isProduction, // Use secure cookies in production (HTTPS)
    maxAge: 1000 * 60 * 60 * 24 * 7, // 7 days
    httpOnly: true,
    sameSite: 'lax' // 'lax' works for same-site requests including custom domains
  }
}));

app.use(express.json({
  limit: '100mb',
  verify: (req, _res, buf) => {
    req.rawBody = buf;
  }
}));
app.use(express.urlencoded({ extended: false, limit: '100mb' }));

// Serve attached_assets directory for uploaded images and default assets
const attachedAssetsPath = path.resolve(import.meta.dirname, '..', 'attached_assets');
app.use('/attached_assets', express.static(attachedAssetsPath));

// Serve uploads directory for user-uploaded images (scene backgrounds, etc.)
const uploadsPath = path.resolve(import.meta.dirname, '..', 'uploads');
app.use('/uploads', express.static(uploadsPath, {
  maxAge: '7d',
  immutable: true,
}));

app.use((req, res, next) => {
  const start = Date.now();
  const path = req.path;
  let capturedJsonResponse: Record<string, any> | undefined = undefined;

  const originalResJson = res.json;
  res.json = function (bodyJson, ...args) {
    capturedJsonResponse = bodyJson;
    return originalResJson.apply(res, [bodyJson, ...args]);
  };

  res.on("finish", () => {
    const duration = Date.now() - start;
    if (path.startsWith("/api")) {
      let logLine = `${req.method} ${path} ${res.statusCode} in ${duration}ms`;
      if (capturedJsonResponse) {
        logLine += ` :: ${JSON.stringify(capturedJsonResponse)}`;
      }

      if (logLine.length > 80) {
        logLine = logLine.slice(0, 79) + "…";
      }

      log(logLine);
    }
  });

  next();
});

// Self-healing guard for a couple of Map Maker columns: the build-time
// `drizzle-kit push --force` step (render.yaml) has not been reliably
// picking these specific additions up in production even though they
// apply cleanly in isolation, so this runs the same idempotent ALTERs
// directly against the app's own DB connection on every boot. A no-op
// once a column exists; safe to leave in permanently.
/**
 * Lets boot carry on when a piece of start-up work takes too long.
 *
 * The work is not cancelled - it keeps running, and finishes when it finishes.
 * What changes is that nothing downstream waits on it. Binding the port is the
 * one thing that must happen on time: a service that never opens its port is
 * failed and replaced, and then whatever it was waiting on never gets done
 * either.
 */
function withDeadline<T>(label: string, ms: number, work: Promise<T>, fallback: T): Promise<T> {
  return Promise.race([
    work,
    new Promise<T>((resolve) =>
      setTimeout(() => {
        console.error(`${label} has not finished after ${ms}ms; booting without waiting for it`);
        resolve(fallback);
      }, ms),
    ),
  ]);
}

/**
 * Runs the boot-time schema guards without being able to hold the deploy up.
 *
 * `ALTER TABLE ... ADD COLUMN` needs an ACCESS EXCLUSIVE lock even when it is
 * a no-op, and a deploy is exactly when that lock is hardest to get: the old
 * instance is still serving while the new one boots, so it holds live
 * connections to the very tables being altered. Without a lock timeout the
 * ALTER waits forever, the new instance never reaches `listen`, the platform
 * never retires the old one, and the deploy times out with no error in the
 * log at all - which is precisely what happened. Worse, a waiting ALTER
 * queues ahead of everything else, so the old instance's own reads on that
 * table stall behind it too.
 *
 * `SET LOCAL` inside a transaction rather than `SET` on the connection: this
 * client goes back to a shared pool afterwards, and a leaked lock_timeout
 * would apply to whatever ran on it next.
 *
 * Returns the statements that did not apply, for the caller to retry once the
 * port is open and the old instance has gone.
 */
/** A string as a Postgres literal. Only ever used on constants from our own source. */
const sqlText = (v: string) => `'${v.replace(/'/g, "''")}'`;

async function runSchemaGuard(label: string, statements: string[]): Promise<string[]> {
  const failed: string[] = [];
  const client = await dbPool.connect();
  try {
    for (const sql of statements) {
      try {
        await client.query("BEGIN");
        await client.query("SET LOCAL lock_timeout = '5s'");
        await client.query("SET LOCAL statement_timeout = '30s'");
        await client.query(sql);
        await client.query("COMMIT");
      } catch (err) {
        await client.query("ROLLBACK").catch(() => {});
        failed.push(sql);
        console.error(`Failed to run startup schema guard [${label}] (${sql}):`, err);
      }
    }
  } finally {
    client.release();
  }
  return failed;
}

/**
 * Anything the guard could not apply, tried again in the background. By the
 * time the port is open the old instance is on its way out, so the lock it was
 * holding is about to be free - and a column that is late by a few seconds is
 * a great deal better than a deploy that never lands.
 */
async function retrySchemaGuard(pending: string[]) {
  let remaining = pending;
  for (const waitMs of [5_000, 15_000, 30_000, 60_000, 120_000]) {
    if (remaining.length === 0) return;
    await new Promise((resolve) => setTimeout(resolve, waitMs));
    remaining = await runSchemaGuard("retry", remaining);
  }
  if (remaining.length > 0) {
    console.error(`Startup schema guard gave up on ${remaining.length} statement(s):`, remaining);
  }
}

async function ensureMapMakerColumns() {
  const statements = [
    `ALTER TABLE IF EXISTS map_objects ADD COLUMN IF NOT EXISTS layer text NOT NULL DEFAULT 'structures'`,
    `ALTER TABLE IF EXISTS maps ADD COLUMN IF NOT EXISTS map_type text NOT NULL DEFAULT 'regional'`,
  ];
  return runSchemaGuard("map-maker", statements);
}

// Same self-healing pattern as ensureMapMakerColumns, extended to every
// table/column the Campaign Knowledge System (notes visibility/folders/
// timelines/history) and the C.A. ruleset (wounds/custom fields/linked
// skill rolls) added - all of it landed after the Map Maker columns above
// turned up unreliably applied by the build-time db:push, so it gets the
// same boot-time guard rather than waiting to find each gap one bug report
// at a time. Every statement is idempotent (IF NOT EXISTS) and safe to
// leave here permanently, including after a build-time push starts
// reliably picking these up too.
async function ensureKnowledgeSystemSchema() {
  const statements = [
    `ALTER TABLE IF EXISTS note_folders ADD COLUMN IF NOT EXISTS kind text NOT NULL DEFAULT 'custom'`,
    `ALTER TABLE IF EXISTS note_folders ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'gm'`,
    `ALTER TABLE IF EXISTS note_folders ADD COLUMN IF NOT EXISTS visible_player_ids jsonb`,
    `ALTER TABLE IF EXISTS notes ADD COLUMN IF NOT EXISTS visibility text NOT NULL DEFAULT 'gm'`,
    `ALTER TABLE IF EXISTS notes ADD COLUMN IF NOT EXISTS visible_player_ids jsonb`,
    `ALTER TABLE IF EXISTS notes ADD COLUMN IF NOT EXISTS tags jsonb NOT NULL DEFAULT '[]'::jsonb`,
    `ALTER TABLE IF EXISTS scenes ADD COLUMN IF NOT EXISTS source_map_id varchar`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS ca_wounds jsonb NOT NULL DEFAULT '[]'::jsonb`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS ca_body_sex text NOT NULL DEFAULT 'male'`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS ca_energy_pool integer NOT NULL DEFAULT 0`,
    // C.A. ranks, Physique and auras. Physique is 0 = "not set" rather than a
    // Physique of zero, so the default is safe for existing characters; the
    // overload effects it triggers use the wound effect shape.
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS ca_physique integer NOT NULL DEFAULT 100`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS ca_physique_effects jsonb NOT NULL DEFAULT '[]'::jsonb`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS ca_age integer`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS ca_birthday text`,
    // Calendars grew a clock, parts of the day, and a choice of which
    // weekday the world starts on. Campaigns grew a pointer at whichever of
    // their calendars the table is keeping time on.
    `ALTER TABLE IF EXISTS world_calendars ADD COLUMN IF NOT EXISTS current_hour integer NOT NULL DEFAULT 0`,
    `ALTER TABLE IF EXISTS world_calendars ADD COLUMN IF NOT EXISTS hours_per_day integer NOT NULL DEFAULT 24`,
    `ALTER TABLE IF EXISTS world_calendars ADD COLUMN IF NOT EXISTS day_parts jsonb NOT NULL DEFAULT '[]'::jsonb`,
    `ALTER TABLE IF EXISTS world_calendars ADD COLUMN IF NOT EXISTS first_weekday integer NOT NULL DEFAULT 0`,
    `ALTER TABLE IF EXISTS campaigns ADD COLUMN IF NOT EXISTS active_calendar_id varchar`,
    // Calendars pin themselves to a real date, and the campaign keeps one
    // instant that every calendar reads. Without it, switching calendars
    // showed each one's own remembered date and the table lost a day.
    `ALTER TABLE IF EXISTS world_calendars ADD COLUMN IF NOT EXISTS anchor_iso text NOT NULL DEFAULT '2000-01-01'`,
    `ALTER TABLE IF EXISTS world_calendars ADD COLUMN IF NOT EXISTS anchor_date jsonb NOT NULL DEFAULT '{"year":1,"month":0,"day":0,"hour":0}'::jsonb`,
    `ALTER TABLE IF EXISTS campaigns ADD COLUMN IF NOT EXISTS calendar_instant double precision`,
    `ALTER TABLE IF EXISTS world_calendars ADD COLUMN IF NOT EXISTS leap jsonb`,
    `ALTER TABLE IF EXISTS world_calendars ADD COLUMN IF NOT EXISTS holidays jsonb NOT NULL DEFAULT '[]'::jsonb`,
    `CREATE TABLE IF NOT EXISTS calendar_events (
       id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
       campaign_id varchar NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
       calendar_id varchar,
       instant double precision NOT NULL,
       title text NOT NULL,
       body text,
       note_id varchar,
       color text,
       gm_only boolean NOT NULL DEFAULT false,
       yearly boolean NOT NULL DEFAULT false,
       created_by varchar,
       created_at timestamp NOT NULL DEFAULT now()
     )`,
    `CREATE INDEX IF NOT EXISTS calendar_events_campaign_idx ON calendar_events (campaign_id, instant)`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS ca_languages text`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS ca_aura_color text`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS ca_aura_shape text`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS ca_aura_color2 text`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS ca_aura_angle integer`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS ca_ability_name text`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS ca_ability_description text`,
    // C.A. Ability template library (admin/My Library rows a GM assigns to a
    // character's blank Ability) - same build-time db:push unreliability as
    // every other C.A./Swampy table here.
    `CREATE TABLE IF NOT EXISTS ca_abilities (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      name text NOT NULL,
      description text NOT NULL DEFAULT '',
      note text NOT NULL DEFAULT '',
      owner_user_id varchar REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )`,
    `ALTER TABLE IF EXISTS free_hotbar_entries ADD COLUMN IF NOT EXISTS roll_entry_id varchar REFERENCES roll_entries(id) ON DELETE CASCADE`,
    // C.A. Beast Orbs (absorbed into the Ability tab) and the hotbar's Skill
    // slot type - same build-time db:push unreliability as roll_entry_id
    // above hit these too: every INSERT/RETURNING against `items` or
    // `free_hotbar_entries` references every schema-declared column, so a
    // missing one here throws on EVERY item create and EVERY hotbar
    // assignment, not just the C.A.-specific ones.
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS is_absorbed boolean NOT NULL DEFAULT false`,
    `ALTER TABLE IF EXISTS free_hotbar_entries ADD COLUMN IF NOT EXISTS skill_key text`,
    // Guided tutorial dismissal/progress, per (campaign, user).
    `ALTER TABLE IF EXISTS campaign_members ADD COLUMN IF NOT EXISTS tutorial_dismissed_at timestamp`,
    `ALTER TABLE IF EXISTS campaign_members ADD COLUMN IF NOT EXISTS tutorial_completed_sections text[]`,
    `ALTER TABLE IF EXISTS campaign_members ADD COLUMN IF NOT EXISTS tutorial_workspace_dismissed_at timestamp`,
    // My Library's tutorial is account-wide (not per campaign), keyed by
    // which system slugs it's already been seen for.
    `ALTER TABLE IF EXISTS users ADD COLUMN IF NOT EXISTS library_tutorial_seen_systems text[]`,
    // Books: a note that is an ordered list of other notes and characters.
    `ALTER TABLE IF EXISTS notes ADD COLUMN IF NOT EXISTS book_live_sync boolean NOT NULL DEFAULT false`,
    `CREATE TABLE IF NOT EXISTS book_chapters (
       id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
       book_note_id varchar NOT NULL REFERENCES notes(id) ON DELETE CASCADE,
       source_type text NOT NULL,
       source_id varchar NOT NULL,
       source_note_id varchar REFERENCES notes(id) ON DELETE SET NULL,
       title text NOT NULL,
       content text NOT NULL DEFAULT '',
       sort_order integer NOT NULL DEFAULT 0,
       created_at timestamp NOT NULL DEFAULT now(),
       updated_at timestamp NOT NULL DEFAULT now()
     )`,
    `CREATE INDEX IF NOT EXISTS book_chapters_book_idx ON book_chapters (book_note_id, sort_order)`,
    // What the item smith has spent, one row per call to the API. The month's
    // total is added up before every call and the smith stops at the cap, so
    // this table is the thing that makes "it cannot run the budget dry" true
    // rather than hopeful. Money is whole millionths of a dollar: a month of
    // fractions of a cent added up as floating point drifts.
    // The default battlemap moved. A scene still showing one of the pictures
    // that used to be the default is a scene nobody chose a picture for, so
    // it follows; one somebody picked themselves is theirs and is left alone.
    // A no-op on every boot after the first, and on a boot where the default
    // has not changed.
    `UPDATE scenes SET background_image = ${sqlText(DEFAULT_BATTLEMAP)}
      WHERE background_image IN (${PAST_DEFAULT_BATTLEMAPS.map(sqlText).join(", ")})
        AND background_image <> ${sqlText(DEFAULT_BATTLEMAP)}`,
    `CREATE TABLE IF NOT EXISTS item_smith_spend (
       id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
       month text NOT NULL,
       model text NOT NULL,
       input_tokens integer NOT NULL DEFAULT 0,
       output_tokens integer NOT NULL DEFAULT 0,
       cache_write_tokens integer NOT NULL DEFAULT 0,
       cache_read_tokens integer NOT NULL DEFAULT 0,
       micro_usd bigint NOT NULL DEFAULT 0,
       created_at timestamp NOT NULL DEFAULT now()
     )`,
    `CREATE INDEX IF NOT EXISTS item_smith_spend_month_idx ON item_smith_spend (month)`,
    // Which brain the smith uses: the owner's own computer, or the API. One
    // row per owner rather than per campaign, because it is a fact about
    // where the owner is sitting, not about the campaign.
    // What each picture in the image library shows, written down once after
    // looking at it. The filenames are not reliable, so this is the only way
    // to find a picture by what is in it. See server/imageIndex.
    `CREATE TABLE IF NOT EXISTS ag_image_index (
       file_id text PRIMARY KEY,
       name text NOT NULL DEFAULT '',
       folder text NOT NULL DEFAULT '',
       caption text NOT NULL DEFAULT '',
       indexed_at timestamp NOT NULL DEFAULT now()
     )`,
    `CREATE TABLE IF NOT EXISTS item_smith_prefs (
       owner_email text PRIMARY KEY,
       prefer text NOT NULL DEFAULT 'pc',
       updated_at timestamp NOT NULL DEFAULT now()
     )`,
    // Looking at the library stopped on purpose. Here rather than in the
    // process, because the reason to stop it is usually that the computer
    // doing the looking is about to be turned off, and a deploy in the
    // night should not quietly start it up again against an absent
    // computer.
    `ALTER TABLE IF EXISTS item_smith_prefs ADD COLUMN IF NOT EXISTS scan_paused boolean NOT NULL DEFAULT false`,
    // The map document: layers, and every non-terrain thing on the map.
    `ALTER TABLE IF EXISTS maps ADD COLUMN IF NOT EXISTS style text NOT NULL DEFAULT 'blank'`,
    `ALTER TABLE IF EXISTS maps ADD COLUMN IF NOT EXISTS grid jsonb`,
    `CREATE TABLE IF NOT EXISTS map_layers (
       id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
       map_id varchar NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
       name text NOT NULL,
       kind text NOT NULL DEFAULT 'art',
       sort_order integer NOT NULL DEFAULT 0,
       visible boolean NOT NULL DEFAULT true,
       locked boolean NOT NULL DEFAULT false,
       opacity real NOT NULL DEFAULT 1,
       parent_id varchar,
       created_at timestamp NOT NULL DEFAULT now()
     )`,
    `CREATE INDEX IF NOT EXISTS map_layers_map_idx ON map_layers (map_id, sort_order)`,
    `CREATE TABLE IF NOT EXISTS map_elements (
       id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
       map_id varchar NOT NULL REFERENCES maps(id) ON DELETE CASCADE,
       layer_id varchar REFERENCES map_layers(id) ON DELETE CASCADE,
       kind text NOT NULL,
       name text,
       x real NOT NULL DEFAULT 0,
       y real NOT NULL DEFAULT 0,
       width real NOT NULL DEFAULT 100,
       height real NOT NULL DEFAULT 100,
       rotation real NOT NULL DEFAULT 0,
       flip_x boolean NOT NULL DEFAULT false,
       flip_y boolean NOT NULL DEFAULT false,
       opacity real NOT NULL DEFAULT 1,
       z_index integer NOT NULL DEFAULT 0,
       locked boolean NOT NULL DEFAULT false,
       hidden boolean NOT NULL DEFAULT false,
       group_id varchar,
       data jsonb NOT NULL DEFAULT '{}'::jsonb,
       created_at timestamp NOT NULL DEFAULT now(),
       updated_at timestamp NOT NULL DEFAULT now()
     )`,
    `CREATE INDEX IF NOT EXISTS map_elements_map_idx ON map_elements (map_id)`,
    `CREATE INDEX IF NOT EXISTS map_elements_layer_idx ON map_elements (layer_id, z_index)`,
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS effects jsonb NOT NULL DEFAULT '[]'::jsonb`,
    // Swampy keeps its own copies of the three C.A.-shaped columns so the two
    // systems' wound/body/pool mechanics can diverge independently.
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS swampy_wounds jsonb NOT NULL DEFAULT '[]'::jsonb`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS swampy_body_sex text NOT NULL DEFAULT 'male'`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS swampy_energy_pool integer NOT NULL DEFAULT 0`,
    `ALTER TABLE IF EXISTS roll_entries ADD COLUMN IF NOT EXISTS linked_skill_key text`,
    // Swampy runs Daggerheart's resource model: HP behind two damage
    // thresholds, Armour Slots, one Strain track, and the player's half of the
    // Duality Dice. The GM's Fear pool belongs to the campaign.
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS swampy_hope integer NOT NULL DEFAULT 2`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS swampy_strain integer NOT NULL DEFAULT 0`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS swampy_max_strain integer NOT NULL DEFAULT 6`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS swampy_armour_slots integer NOT NULL DEFAULT 0`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS swampy_max_armour_slots integer NOT NULL DEFAULT 0`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS swampy_major_threshold integer NOT NULL DEFAULT 8`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS swampy_severe_threshold integer NOT NULL DEFAULT 16`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS swampy_experiences jsonb NOT NULL DEFAULT '[]'::jsonb`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS swampy_warren_ids text[] NOT NULL DEFAULT ARRAY[]::text[]`,
    `ALTER TABLE IF EXISTS campaigns ADD COLUMN IF NOT EXISTS swampy_fear integer NOT NULL DEFAULT 0`,
    `CREATE TABLE IF NOT EXISTS swampy_warrens (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      system text NOT NULL DEFAULT 'swampy',
      owner_user_id varchar REFERENCES users(id) ON DELETE SET NULL,
      campaign_id varchar REFERENCES campaigns(id) ON DELETE CASCADE,
      name text NOT NULL,
      description text NOT NULL DEFAULT '',
      image text,
      condition text NOT NULL DEFAULT 'flourishing',
      nature text NOT NULL DEFAULT '',
      paths jsonb NOT NULL DEFAULT '[]'::jsonb,
      houses jsonb NOT NULL DEFAULT '[]'::jsonb,
      scars jsonb NOT NULL DEFAULT '[]'::jsonb,
      gm_notes text NOT NULL DEFAULT '',
      created_by_user_id varchar REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS swampy_workings (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      campaign_id varchar NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      name text NOT NULL,
      warren_id varchar REFERENCES swampy_warrens(id) ON DELETE SET NULL,
      warren_name text NOT NULL DEFAULT '',
      method text NOT NULL DEFAULT '',
      effect text NOT NULL DEFAULT '',
      cost text NOT NULL DEFAULT '',
      limits text NOT NULL DEFAULT '',
      condition_interaction text NOT NULL DEFAULT '',
      risk text NOT NULL DEFAULT '',
      created_by_user_id varchar REFERENCES users(id) ON DELETE SET NULL,
      character_id varchar REFERENCES characters(id) ON DELETE SET NULL,
      character_name text NOT NULL DEFAULT '',
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS swampy_house_cards (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      system text NOT NULL DEFAULT 'swampy',
      owner_user_id varchar REFERENCES users(id) ON DELETE SET NULL,
      name text NOT NULL,
      house text NOT NULL DEFAULT '',
      image text,
      upright_meaning text NOT NULL DEFAULT '',
      reversed_meaning text NOT NULL DEFAULT '',
      sort_order integer NOT NULL DEFAULT 0,
      created_by_user_id varchar REFERENCES users(id) ON DELETE SET NULL,
      created_at timestamp NOT NULL DEFAULT now()
    )`,
    `ALTER TABLE IF EXISTS campaigns ADD COLUMN IF NOT EXISTS roll_feed jsonb NOT NULL DEFAULT '[]'::jsonb`,
    `ALTER TABLE IF EXISTS campaigns ADD COLUMN IF NOT EXISTS soundscape_state jsonb`,
    `CREATE TABLE IF NOT EXISTS timelines (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      campaign_id varchar NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      name text NOT NULL,
      description text DEFAULT '',
      calendar jsonb,
      sort_order integer NOT NULL DEFAULT 0,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS timeline_events (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      timeline_id varchar NOT NULL REFERENCES timelines(id) ON DELETE CASCADE,
      campaign_id varchar NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      title text NOT NULL,
      description text DEFAULT '',
      date_type text NOT NULL DEFAULT 'ordered',
      date_value jsonb,
      end_date_value jsonb,
      sort_order integer NOT NULL DEFAULT 0,
      tags jsonb,
      category text,
      color text,
      image text,
      links jsonb,
      visibility text NOT NULL DEFAULT 'gm',
      visible_player_ids jsonb,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS knowledge_revisions (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      campaign_id varchar NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      actor_user_id varchar NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      entity_type text NOT NULL,
      entity_id varchar NOT NULL,
      action text NOT NULL,
      before jsonb,
      after jsonb,
      created_at timestamp NOT NULL DEFAULT now()
    )`,
    `CREATE TABLE IF NOT EXISTS custom_fields (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      owner_type text NOT NULL,
      owner_id varchar NOT NULL,
      header text NOT NULL,
      body text DEFAULT '',
      gm_only boolean NOT NULL DEFAULT false,
      gm_notes text DEFAULT '',
      sort_order integer NOT NULL DEFAULT 0,
      created_at timestamp NOT NULL DEFAULT now()
    )`,
    // C.A. Species/Races: Size, Lifespan, Speed, Fly/Swim Speed and Carry
    // Weight are Race, not Rank, so they stay on the species rows; HP/Energy/
    // Mana are Rank instead and were never read from species for C.A. Swim
    // Speed and Carry Weight are new to characters (species already had
    // them), so the same every-read-breaks-every-system risk applies here.
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS carry_weight integer NOT NULL DEFAULT 50`,
    // Cultivation - the Ability tab's Energy Type. Null defers to the
    // species' own default (see caEffectiveEnergyType).
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS ca_energy_type text`,
    `ALTER TABLE IF EXISTS system_species ADD COLUMN IF NOT EXISTS energy_type text`,
    `ALTER TABLE IF EXISTS campaign_species ADD COLUMN IF NOT EXISTS energy_type text`,
    // swim_speed already existed NOT NULL DEFAULT 0 on both species tables;
    // C.A. now stores an explicit null there to mean "not set" (defaults to
    // half of Speed on read - see caEffectiveSwimSpeed), so the constraint
    // has to come off or every species save that leaves it blank 500s.
    `ALTER TABLE IF EXISTS system_species ALTER COLUMN swim_speed DROP NOT NULL`,
    `ALTER TABLE IF EXISTS campaign_species ALTER COLUMN swim_speed DROP NOT NULL`,
    // Lets a broad visibility grant (Wiki/Party folders, or a "players" list)
    // be view-only or edit - same build-time db:push unreliability as
    // everything else in this list, and every notes/note_folders read
    // selects every declared column, so a missing one here 500s all of them.
    `ALTER TABLE IF EXISTS note_folders ADD COLUMN IF NOT EXISTS visibility_permission text NOT NULL DEFAULT 'edit'`,
    `ALTER TABLE IF EXISTS notes ADD COLUMN IF NOT EXISTS visibility_permission text NOT NULL DEFAULT 'edit'`,
    // Token Shop + character trading. isShop/hiddenFromShop hit the same
    // every-read-selects-every-column problem as everything else in this
    // list: a missing hidden_from_shop 500s EVERY item read/write (not just
    // shop-related ones), and a missing is_shop 500s EVERY characters read -
    // including the character list a campaign loads on open, so a build-time
    // db:push miss here doesn't just break the shop, it breaks entering any
    // campaign at all.
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS is_shop boolean NOT NULL DEFAULT false`,
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS hidden_from_shop boolean NOT NULL DEFAULT false`,
    `CREATE TABLE IF NOT EXISTS character_trades (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      campaign_id varchar NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      character_a_id varchar NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
      character_b_id varchar NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
      offer_a jsonb NOT NULL DEFAULT '[]'::jsonb,
      offer_b jsonb NOT NULL DEFAULT '[]'::jsonb,
      locked_a boolean NOT NULL DEFAULT false,
      locked_b boolean NOT NULL DEFAULT false,
      accepted_a boolean NOT NULL DEFAULT false,
      accepted_b boolean NOT NULL DEFAULT false,
      status text NOT NULL DEFAULT 'open',
      completed_summary jsonb,
      created_at timestamp NOT NULL DEFAULT now(),
      updated_at timestamp NOT NULL DEFAULT now()
    )`,
    // Per-item GM toggles for which optional sheet sections show (Identity
    // and Handling always do). Same every-read-selects-every-column risk as
    // everything else here: a missing column 500s every item read/write.
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS hidden_sections text[] NOT NULL DEFAULT ARRAY[]::text[]`,
    // C.A. consumable wound heal/deal options (see shared/ca.ts).
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS consumable_wound_options jsonb NOT NULL DEFAULT '[]'::jsonb`,
    // C.A. item rework: rank tag + rank-scaling configs, weapon/armor/ammo/
    // container fields, and C.A.'s own (AA-V3-independent) rune socketing.
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS item_rank integer`,
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS price_scaling jsonb`,
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS armor_bonus_scaling jsonb`,
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS carry_capacity_scaling jsonb`,
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS ca_base_damage integer NOT NULL DEFAULT 0`,
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS ca_base_damage_scaling jsonb`,
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS ca_weapon_handedness text`,
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS ca_wound_reduction_steps integer NOT NULL DEFAULT 0`,
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS ca_wound_reduction_steps_scaling jsonb`,
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS ammo_damage_boost integer NOT NULL DEFAULT 0`,
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS ammo_damage_boost_scaling jsonb`,
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS ca_container_kind text NOT NULL DEFAULT 'backpack'`,
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS rune_slot_count integer NOT NULL DEFAULT 0`,
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS ca_rune_boosts jsonb NOT NULL DEFAULT '[]'::jsonb`,
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS ca_rune_sockets jsonb NOT NULL DEFAULT '[]'::jsonb`,
    // C.A. wound/HP/Focus rework: Focus is a new resource alongside HP/Energy/Mana.
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS focus integer NOT NULL DEFAULT 10`,
    `ALTER TABLE IF EXISTS characters ADD COLUMN IF NOT EXISTS max_focus integer NOT NULL DEFAULT 10`,
    // Soundscape: sounds on hotbar slots, rolls and item uses, plus saved GM mixes.
    `ALTER TABLE IF EXISTS free_hotbar_entries ADD COLUMN IF NOT EXISTS sound_id text`,
    `ALTER TABLE IF EXISTS roll_entries ADD COLUMN IF NOT EXISTS sound_id text`,
    `ALTER TABLE IF EXISTS items ADD COLUMN IF NOT EXISTS use_sound_id text`,
    `CREATE TABLE IF NOT EXISTS soundscape_scenes (
      id varchar PRIMARY KEY DEFAULT gen_random_uuid(),
      campaign_id varchar NOT NULL REFERENCES campaigns(id) ON DELETE CASCADE,
      name text NOT NULL,
      layers jsonb NOT NULL DEFAULT '[]'::jsonb,
      created_at timestamp NOT NULL DEFAULT now()
    )`,
    `CREATE INDEX IF NOT EXISTS soundscape_scenes_campaign_idx ON soundscape_scenes (campaign_id)`,
    // Battlemap levels + token elevation (shared/battlemapLevels.ts), per-user keybinds.
    `ALTER TABLE IF EXISTS scenes ADD COLUMN IF NOT EXISTS levels jsonb NOT NULL DEFAULT '[]'::jsonb`,
    `ALTER TABLE IF EXISTS tokens ADD COLUMN IF NOT EXISTS elevation real NOT NULL DEFAULT 0`,
    `ALTER TABLE IF EXISTS scene_walls ADD COLUMN IF NOT EXISTS level_id varchar`,
    `ALTER TABLE IF EXISTS scene_doors ADD COLUMN IF NOT EXISTS level_id varchar`,
    `ALTER TABLE IF EXISTS scene_windows ADD COLUMN IF NOT EXISTS level_id varchar`,
    `ALTER TABLE IF EXISTS scene_lights ADD COLUMN IF NOT EXISTS level_id varchar`,
    `ALTER TABLE IF EXISTS scene_vision_zones ADD COLUMN IF NOT EXISTS level_id varchar`,
    `ALTER TABLE IF EXISTS scene_map_pins ADD COLUMN IF NOT EXISTS level_id varchar`,
    `ALTER TABLE IF EXISTS campaign_map_pins ADD COLUMN IF NOT EXISTS level_id varchar`,
    `ALTER TABLE IF EXISTS users ADD COLUMN IF NOT EXISTS keybinds jsonb`,
    // The picture a chat message was sent under (shared/schema.ts).
    `ALTER TABLE IF EXISTS chat_messages ADD COLUMN IF NOT EXISTS sender_avatar text`,
    // A picture can be stored spelled out in full as a `data:` URL rather than
    // as a link. Those are never stamped — a few megabytes copied onto every
    // line someone ever said, and sent again every time the log is opened —
    // so any that an earlier run of this put there come back off.
    `UPDATE chat_messages SET sender_avatar = NULL
      WHERE sender_avatar LIKE 'data:%'`,
    // Everything said before that column existed, stamped as though it had
    // been said now: the character the sender is playing, else their own
    // picture. Only rows that resolve to a link are touched, so this does no
    // work on the second run and none at all once chat has caught up.
    `UPDATE chat_messages m SET sender_avatar = v.avatar
       FROM (
         SELECT c.id,
                COALESCE(
                  (SELECT ch.portrait FROM campaign_members cm
                     JOIN characters ch ON ch.id = cm.assigned_character_id
                    WHERE cm.user_id = c.user_id AND cm.campaign_id = c.campaign_id),
                  (SELECT u.avatar_url FROM users u WHERE u.id = c.user_id)
                ) AS avatar
           FROM chat_messages c
          WHERE c.user_id IS NOT NULL AND c.sender_avatar IS NULL
       ) v
      WHERE m.id = v.id AND v.avatar IS NOT NULL AND v.avatar NOT LIKE 'data:%'`,
    // The real calendar used to be added to a campaign under the name "Earth
    // Calendar", which is a silly thing to have sitting on top of a table
    // playing somewhere that hasn't got an Earth. Every campaign that was
    // given one before this gets it renamed, as long as it still looks like
    // the one we made: the Gregorian months and a leap rule. A calendar a GM named
    // that themselves and built themselves keeps its name.
    `UPDATE world_calendars SET name = ${sqlText(GREGORIAN_NAME)}
      WHERE name IN (${PAST_GREGORIAN_NAMES.map(sqlText).join(", ")})
        AND leap IS NOT NULL
        AND month_names @> '["January", "December"]'::jsonb`,
    // Agnostic system tables (+ tokens.agnostic_note_id) — see shared/agnostic-schema.ts.
    ...AGNOSTIC_SCHEMA_STATEMENTS,
  ];
  return runSchemaGuard("knowledge", statements);
}

// Compact inline SVG placeholders — just enough to try out placement,
// scatter, and the variant-swap hotkey before real art exists. Encoded as
// data: URIs so no upload/storage step is needed to seed them.
function svgDataUri(svg: string): string {
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}
const TEST_STAMP_SVGS = {
  treeNormal: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="44" y="62" width="12" height="26" fill="#5c4033"/><polygon points="50,8 22,52 78,52" fill="#2d5016"/><polygon points="50,26 27,64 73,64" fill="#3f7024"/></svg>`,
  treeAutumn: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="44" y="62" width="12" height="26" fill="#5c4033"/><polygon points="50,8 22,52 78,52" fill="#c2410c"/><polygon points="50,26 27,64 73,64" fill="#ea580c"/></svg>`,
  mountain: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><polygon points="50,10 10,88 90,88" fill="#6b6b6b"/><polygon points="50,10 38,42 62,42" fill="#e8e8e8"/></svg>`,
  house: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect x="22" y="46" width="56" height="42" fill="#8b7355"/><polygon points="50,14 14,50 86,50" fill="#7f1d1d"/><rect x="44" y="64" width="14" height="24" fill="#3f2a1a"/></svg>`,
  rock: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><path d="M20 75 Q10 50 32 40 Q48 20 65 32 Q90 35 82 60 Q88 82 60 80 Q30 92 20 75 Z" fill="#7a7a7a"/><path d="M32 40 Q48 20 65 32 Q55 45 40 50 Q30 46 32 40 Z" fill="#969696"/></svg>`,
};
async function ensureTestStampAssets() {
  try {
    const existing = await dbPool.query(`SELECT COUNT(*)::int AS count FROM stamp_assets`);
    if ((existing.rows?.[0]?.count ?? 0) > 0) return;
    const admin = await dbPool.query(`SELECT id FROM users WHERE is_admin = true ORDER BY created_at ASC LIMIT 1`);
    const adminId = admin.rows?.[0]?.id;
    if (!adminId) return; // nothing to attribute the seed to yet

    const seedAsset = async (name: string, category: string, variants: { label: string; image: string }[]) => {
      const asset = await dbPool.query(
        `INSERT INTO stamp_assets (name, category, created_by_user_id) VALUES ($1, $2, $3) RETURNING id`,
        [name, category, adminId]
      );
      const assetId = asset.rows[0].id;
      for (let i = 0; i < variants.length; i++) {
        await dbPool.query(
          `INSERT INTO stamp_asset_variants (stamp_asset_id, label, image, sort_order) VALUES ($1, $2, $3, $4)`,
          [assetId, variants[i].label, variants[i].image, i]
        );
      }
    };

    await seedAsset('Tree', 'Nature', [
      { label: 'Normal', image: svgDataUri(TEST_STAMP_SVGS.treeNormal) },
      { label: 'Autumn', image: svgDataUri(TEST_STAMP_SVGS.treeAutumn) },
    ]);
    await seedAsset('Mountain', 'Nature', [{ label: 'Normal', image: svgDataUri(TEST_STAMP_SVGS.mountain) }]);
    await seedAsset('Rock', 'Nature', [{ label: 'Normal', image: svgDataUri(TEST_STAMP_SVGS.rock) }]);
    await seedAsset('House', 'Structures', [{ label: 'Normal', image: svgDataUri(TEST_STAMP_SVGS.house) }]);
  } catch (err) {
    console.error("Failed to seed test stamp assets:", err);
  }
}

// C.A.-only crafting materials: generic, blank raw components a GM can drop
// straight into a crafter item's recipe as ingredients (craft_recipe_ingredients
// matches by itemId, falling back to itemName). Gated on the first material's
// own presence rather than "any C.A. item exists" - these are meant to sit
// alongside whatever a GM has already authored themselves, not stand in for it,
// so a GM with existing CA items still gets this assortment exactly once.
// This used to seed a fixed list of 18 C.A. "crafting material" library
// items (Iron Ore, Refined Iron, ...) on every boot. The GM deleted them on
// purpose and they kept coming back on the next deploy, because this ran
// unconditionally and re-inserted them whenever "Iron Ore" was missing.
// Removed the seeding entirely and turned this into a one-time cleanup that
// deletes any of those rows still sitting in the library - safe to run every
// boot: once none remain, this is a no-op.
async function removeSeededCaCraftingMaterials() {
  try {
    const materialNames = [
      'Iron Ore', 'Refined Iron', 'Copper Ore', 'Silver Ore', 'Hardwood Timber',
      'Raw Hide', 'Tanned Leather', 'Spun Thread', 'Woven Cloth', 'Beast Fang',
      'Beast Claw', 'Monster Essence', 'Raw Gemstone', 'Cut Gemstone',
      'Crystal Shard', 'Bone Fragment', 'Purified Water', 'Alchemical Reagent',
    ];
    const result = await dbPool.query(
      `DELETE FROM items WHERE system = 'ca' AND is_template = true AND campaign_id IS NULL
         AND character_id IS NULL AND name = ANY($1::text[])`,
      [materialNames],
    );
    if ((result.rowCount ?? 0) > 0) {
      console.log(`[startup] Removed ${result.rowCount} previously-seeded C.A. crafting material item(s)`);
    }
  } catch (err) {
    console.error("Failed to remove seeded C.A. crafting materials:", err);
  }
}

// One-time cleanup for a real bug now fixed at its source (see the auto-save
// guard in server/routes.ts, POST /api/characters/:characterId/items):
// clicking "Create New Item" on a character sheet used to immediately
// publish a real "Untitled Item" into the campaign's SHARED template
// library the moment it was created, before the GM had touched a single
// field. Because that library lookup matches by createdByUserId with no
// system filter, one abandoned clone then surfaced in the "Add from
// Library" picker of every campaign that GM runs, of any system - looking
// exactly like a stray blank item nobody could find to delete (My
// Library/Admin only ever show campaign-less items, and this orphan
// always has a campaignId). Removes only that orphaned LIBRARY clone
// (campaignId set, no characterId) - never a still-untitled item sitting
// in someone's own inventory, which they may still be mid-edit on. Safe
// to run every boot: once no such rows remain, this is a no-op.
async function ensureNoOrphanedUntitledTemplateItems() {
  try {
    const result = await dbPool.query(
      `DELETE FROM items WHERE name = 'Untitled Item' AND is_template = true AND character_id IS NULL AND campaign_id IS NOT NULL`,
    );
    if ((result.rowCount ?? 0) > 0) {
      console.log(`[startup] Removed ${result.rowCount} orphaned "Untitled Item" campaign template(s)`);
    }
  } catch (err) {
    console.error("Failed to clean up orphaned template items:", err);
  }
}

export default async function runApp(
  setup: (app: Express, server: Server) => Promise<void>,
) {
  // Bounded twice over: each statement has its own lock and statement
  // timeouts, and the lot has a deadline in case something outside them - the
  // pool handing out a connection, say - is what stalls.
  const pendingSchema = await withDeadline(
    "Startup schema guard",
    45_000,
    (async () => [
      ...(await ensureMapMakerColumns()),
      ...(await ensureKnowledgeSystemSchema()),
    ])(),
    [] as string[],
  );
  await withDeadline("Test stamp asset seeding", 20_000, ensureTestStampAssets(), undefined);
  await withDeadline("C.A. crafting material seed removal", 20_000, removeSeededCaCraftingMaterials(), undefined);
  await withDeadline("Orphaned template item cleanup", 20_000, ensureNoOrphanedUntitledTemplateItems(), undefined);
  const server = await registerRoutes(app);

  app.use((err: any, _req: Request, res: Response, _next: NextFunction) => {
    const status = err.status || err.statusCode || 500;
    const message = err.message || "Internal Server Error";

    res.status(status).json({ message });
    throw err;
  });

  // importantly run the final setup after setting up all the other routes so
  // the catch-all route doesn't interfere with the other routes
  await setup(app, server);

  // ALWAYS serve the app on the port specified in the environment variable PORT
  // Other ports are firewalled. Default to 5000 if not specified.
  // this serves both the API and the client.
  // It is the only port that is not firewalled.
  const port = parseInt(process.env.PORT || '5000', 10);
  server.listen({
    port,
    host: "0.0.0.0",
    reusePort: true,
  }, () => {
    log(`serving on port ${port}`);
    // Only once the port is open: a retry that runs before it would be back
    // to holding the deploy up, which is the thing this is here to avoid.
    if (pendingSchema.length > 0) {
      log(`${pendingSchema.length} schema statement(s) did not apply; retrying in the background`);
      void retrySchemaGuard(pendingSchema);
    }
    // Agnostic campaigns set up for particular accounts (each runs once).
    void runAgnosticProvisioning();
    // And carry on looking at the picture library, if there is any left.
    void keepLookingAtPictures();
  });
}

/**
 * Pick the picture library back up where the last run left it.
 *
 * This is the whole reason the item smith could not find a picture. The
 * pass was only ever started by somebody opening a conversation, and it
 * lives in this process, so every deploy killed it halfway. On a day with
 * ten deploys it never got near the end of eight thousand pictures, so
 * "has everything been looked at" was never true, so nothing it made ever
 * got one. Each run did real work and threw none of it away, and each run
 * also started from further along than the last; it simply never arrived.
 *
 * So the server starts it itself, and after a restart it carries on. A
 * minute in, because a deploy is the busiest the box ever is and this is
 * not urgent, and quietly: it costs nothing when there is nothing to do,
 * since a caption already written is never written twice.
 */
const UPKEEP_EVERY = 5 * 60_000;

async function keepLookingAtPictures(): Promise<void> {
  await new Promise((r) => setTimeout(r, 60_000));
  // Over and over, not once. The computer that does the looking is a
  // laptop: asleep at the one moment this used to run meant nothing ran
  // for the rest of the day, and the only way out was a button. A pass
  // takes hours, so this comes round every few minutes and almost always
  // finds one already going, which costs nothing.
  for (;;) {
    try {
      await onePass();
    } catch (e: any) {
      console.error("[images] couldn't carry on looking at the library:", e?.message || e);
    }
    await new Promise((r) => setTimeout(r, UPKEEP_EVERY));
  }
}

/** One go at starting, or carrying on with, the pass. */
async function onePass(): Promise<void> {
  const { itemSmith } = await import("./itemSmith");
  const smith = itemSmith();
  // Not `!smith?.api`. The key and the owner's computer are two ways of
  // answering and neither is required — that is the whole point of the
  // PC-only setup. Asking for an API client here meant that on a
  // deployment with no key this never ran at all, not once, and the only
  // thing that ever started a pass was the owner pressing a button.
  if (!smith) return;
  const imageIndex = await import("./imageIndex");
  if (imageIndex.indexState().working) return;
  if (!(await imageIndex.libraryUsable())) {
    imageIndex.notStarting("This server can't reach your picture library.");
    return;
  }
  const pc = await import("./itemSmithPc");
  // Stopped on purpose stays stopped, however many times this comes round.
  if (await pc.scanPaused(smith.ownerEmail).catch(() => false)) {
    imageIndex.setPaused(true);
    return;
  }
  const left = await imageIndex.notLookedAt();
  // Null is "couldn't tell", which is not the same as "nothing to do"
  // and must not be treated as it: a walk Drive refused counts zero,
  // and going quiet on that is how a deploy ended with no pass running
  // and nothing on screen saying why.
  if (left === null) {
    log(`[images] couldn't tell how many are left${imageIndex.indexState().lastError ? `: ${imageIndex.indexState().lastError}` : ""}; trying a pass anyway`);
  } else if (left <= 0) {
    imageIndex.notStarting(null);
    return;
  }
  // The owner's own computer does the looking, through the subscription
  // they already pay for. The API only if they have asked for it.
  const prefer = await pc.preferred(smith.ownerEmail).catch(() => "pc" as const);
  const pick = await imageIndex.lookerNow(pc, smith.api, prefer);
  if ("why" in pick) {
    // On screen, not only in the log. This is the state that read as
    // "carrying on by itself" for an hour while nothing was happening.
    imageIndex.notStarting(pick.why);
    log(`[images] ${left} to look at, but: ${pick.why}`);
    return;
  }
  imageIndex.notStarting(null);
  log(`[images] ${left} picture(s) still to look at; carrying on on the ${pick.looker.where === "pc" ? "owner's computer" : "API"}`);
  await imageIndex.indexLibrary(pick.looker);
  const after = imageIndex.indexState();
  log(`[images] looked at ${after.indexed} of ${after.total ?? "?"}${after.lastError ? `; stopped: ${after.lastError}` : ""}`);
}
