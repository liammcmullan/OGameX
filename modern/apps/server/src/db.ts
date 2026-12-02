import Database from 'better-sqlite3';
import { mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  DEFAULT_UNIVERSE_SETTINGS,
  getPlanetMaxFields,
  getPlanetTempRange,
  type UniverseSettings,
} from '@ogamex/game-core';

const __dirname = dirname(fileURLToPath(import.meta.url));
const dataDir = resolve(__dirname, '../../../data');
mkdirSync(dataDir, { recursive: true });
const dbPath = resolve(dataDir, 'ogamex.db');

export const db = new Database(dbPath);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

export function initDatabase(): void {
  db.exec(`
    CREATE TABLE IF NOT EXISTS universe_settings (
      id INTEGER PRIMARY KEY CHECK (id = 1),
      settings_json TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS users (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      username TEXT NOT NULL UNIQUE,
      password_hash TEXT NOT NULL,
      is_admin INTEGER NOT NULL DEFAULT 0,
      is_bot INTEGER NOT NULL DEFAULT 0,
      bot_personality TEXT,
      dark_matter INTEGER NOT NULL DEFAULT 5000,
      techs_json TEXT NOT NULL DEFAULT '{}',
      score_economy INTEGER NOT NULL DEFAULT 0,
      score_research INTEGER NOT NULL DEFAULT 0,
      score_military INTEGER NOT NULL DEFAULT 0,
      score_total INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS sessions (
      token TEXT PRIMARY KEY,
      user_id INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS planets (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      galaxy INTEGER NOT NULL,
      system INTEGER NOT NULL,
      position INTEGER NOT NULL,
      temp_max INTEGER NOT NULL,
      max_fields INTEGER NOT NULL,
      metal REAL NOT NULL DEFAULT 1500,
      crystal REAL NOT NULL DEFAULT 1000,
      deuterium REAL NOT NULL DEFAULT 250,
      buildings_json TEXT NOT NULL DEFAULT '{}',
      ships_json TEXT NOT NULL DEFAULT '{}',
      defenses_json TEXT NOT NULL DEFAULT '{}',
      last_updated_ms INTEGER NOT NULL,
      UNIQUE(galaxy, system, position),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS build_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      planet_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      object_id TEXT NOT NULL,
      target_level INTEGER NOT NULL,
      started_at INTEGER NOT NULL,
      completes_at INTEGER NOT NULL,
      FOREIGN KEY (planet_id) REFERENCES planets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS research_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      planet_id INTEGER NOT NULL,
      object_id TEXT NOT NULL,
      target_level INTEGER NOT NULL,
      started_at INTEGER NOT NULL,
      completes_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS unit_queue (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      planet_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      object_id TEXT NOT NULL,
      quantity INTEGER NOT NULL,
      remaining INTEGER NOT NULL,
      unit_duration_ms INTEGER NOT NULL,
      next_unit_at INTEGER NOT NULL,
      FOREIGN KEY (planet_id) REFERENCES planets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS fleet_missions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      origin_planet_id INTEGER NOT NULL,
      origin_coords_json TEXT NOT NULL,
      target_coords_json TEXT NOT NULL,
      mission_type TEXT NOT NULL,
      ships_json TEXT NOT NULL,
      cargo_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'outbound',
      departed_at INTEGER NOT NULL,
      arrives_at INTEGER NOT NULL,
      return_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS debris_fields (
      galaxy INTEGER NOT NULL,
      system INTEGER NOT NULL,
      position INTEGER NOT NULL,
      metal REAL NOT NULL DEFAULT 0,
      crystal REAL NOT NULL DEFAULT 0,
      PRIMARY KEY (galaxy, system, position)
    );

    CREATE TABLE IF NOT EXISTS messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      category TEXT NOT NULL,
      subject TEXT NOT NULL,
      body TEXT NOT NULL,
      payload_json TEXT,
      is_read INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      username TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS moons (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      planet_id INTEGER NOT NULL UNIQUE,
      name TEXT NOT NULL,
      galaxy INTEGER NOT NULL,
      system INTEGER NOT NULL,
      position INTEGER NOT NULL,
      diameter INTEGER NOT NULL,
      max_fields INTEGER NOT NULL DEFAULT 1,
      buildings_json TEXT NOT NULL DEFAULT '{}',
      last_jump_at INTEGER NOT NULL DEFAULT 0,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (planet_id) REFERENCES planets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS alliances (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      tag TEXT NOT NULL UNIQUE,
      name TEXT NOT NULL UNIQUE,
      founder_id INTEGER NOT NULL,
      description TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      FOREIGN KEY (founder_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS alliance_members (
      alliance_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL UNIQUE,
      role TEXT NOT NULL DEFAULT 'member',
      joined_at INTEGER NOT NULL,
      PRIMARY KEY (alliance_id, user_id),
      FOREIGN KEY (alliance_id) REFERENCES alliances(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS alliance_chat (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      alliance_id INTEGER NOT NULL,
      user_id INTEGER NOT NULL,
      username TEXT NOT NULL,
      body TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (alliance_id) REFERENCES alliances(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS fleet_templates (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      ships_json TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS wreck_fields (
      planet_id INTEGER PRIMARY KEY,
      user_id INTEGER NOT NULL,
      ships_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'active',
      started_at INTEGER NOT NULL DEFAULT 0,
      completes_at INTEGER NOT NULL DEFAULT 0,
      expires_at INTEGER NOT NULL,
      FOREIGN KEY (planet_id) REFERENCES planets(id) ON DELETE CASCADE,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS commander_notes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      body TEXT NOT NULL,
      priority TEXT NOT NULL DEFAULT 'normal',
      updated_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS target_bookmarks (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      label TEXT NOT NULL,
      galaxy INTEGER NOT NULL,
      system INTEGER NOT NULL,
      position INTEGER NOT NULL,
      note TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS supply_routes (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      name TEXT NOT NULL,
      origin_planet_id INTEGER NOT NULL,
      target_planet_id INTEGER NOT NULL,
      interval_minutes INTEGER NOT NULL DEFAULT 15,
      reserve_pct INTEGER NOT NULL DEFAULT 20,
      enabled INTEGER NOT NULL DEFAULT 1,
      last_run_at INTEGER NOT NULL DEFAULT 0,
      next_run_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (origin_planet_id) REFERENCES planets(id) ON DELETE CASCADE,
      FOREIGN KEY (target_planet_id) REFERENCES planets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS score_history (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      score_economy INTEGER NOT NULL,
      score_research INTEGER NOT NULL,
      score_military INTEGER NOT NULL,
      score_total INTEGER NOT NULL,
      recorded_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS galactic_events (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      event_type TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      galaxy INTEGER NOT NULL DEFAULT 1,
      system INTEGER NOT NULL DEFAULT 1,
      position INTEGER NOT NULL DEFAULT 16,
      boss_ships_json TEXT NOT NULL DEFAULT '{}',
      reward_dm INTEGER NOT NULL DEFAULT 0,
      reward_metal INTEGER NOT NULL DEFAULT 0,
      reward_crystal INTEGER NOT NULL DEFAULT 0,
      reward_deuterium INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'active',
      winner_username TEXT,
      started_at INTEGER NOT NULL,
      expires_at INTEGER NOT NULL
    );

    CREATE TABLE IF NOT EXISTS user_directives (
      user_id INTEGER NOT NULL,
      directive_id TEXT NOT NULL,
      claimed_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, directive_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS acs_unions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      name TEXT NOT NULL,
      creator_user_id INTEGER NOT NULL,
      alliance_id INTEGER,
      target_coords_json TEXT NOT NULL,
      arrives_at INTEGER NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (creator_user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS daily_contracts (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      day_key TEXT NOT NULL,
      contract_type TEXT NOT NULL,
      title TEXT NOT NULL,
      description TEXT NOT NULL,
      target INTEGER NOT NULL,
      progress INTEGER NOT NULL DEFAULT 0,
      reward_dm INTEGER NOT NULL DEFAULT 0,
      reward_solaris INTEGER NOT NULL DEFAULT 0,
      reward_artifacts INTEGER NOT NULL DEFAULT 0,
      claimed INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS anomalies (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      title TEXT NOT NULL,
      prompt TEXT NOT NULL,
      choices_json TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'pending',
      outcome_text TEXT NOT NULL DEFAULT '',
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS flagships (
      user_id INTEGER PRIMARY KEY,
      name TEXT NOT NULL DEFAULT 'INS Sovereign',
      level INTEGER NOT NULL DEFAULT 1,
      xp INTEGER NOT NULL DEFAULT 0,
      modules_json TEXT NOT NULL DEFAULT '["graviton_cannon"]',
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS megastructures (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      planet_id INTEGER NOT NULL,
      structure_type TEXT NOT NULL,
      stage INTEGER NOT NULL DEFAULT 0,
      status TEXT NOT NULL DEFAULT 'idle',
      completes_at INTEGER NOT NULL DEFAULT 0,
      UNIQUE(user_id, structure_type),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (planet_id) REFERENCES planets(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ai_diplomacy (
      user_id INTEGER NOT NULL,
      bot_id INTEGER NOT NULL,
      reputation INTEGER NOT NULL DEFAULT 0,
      stance TEXT NOT NULL DEFAULT 'neutral',
      last_tribute_day TEXT NOT NULL DEFAULT '',
      updated_at INTEGER NOT NULL,
      PRIMARY KEY (user_id, bot_id),
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE,
      FOREIGN KEY (bot_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS ai_overseers (
      user_id INTEGER PRIMARY KEY,
      granted INTEGER NOT NULL DEFAULT 0,
      enabled INTEGER NOT NULL DEFAULT 0,
      role TEXT NOT NULL DEFAULT 'general',
      scope TEXT NOT NULL DEFAULT 'empire',
      target_planet_id INTEGER,
      auto_fleetsave INTEGER NOT NULL DEFAULT 1,
      auto_defenses INTEGER NOT NULL DEFAULT 1,
      auto_economy INTEGER NOT NULL DEFAULT 0,
      last_action_at INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS overseer_logs (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      user_id INTEGER NOT NULL,
      role TEXT NOT NULL,
      action_text TEXT NOT NULL,
      created_at INTEGER NOT NULL,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );

    CREATE TABLE IF NOT EXISTS anomaly_scan_limits (
      user_id INTEGER PRIMARY KEY,
      scan_day TEXT NOT NULL DEFAULT '',
      scans_today INTEGER NOT NULL DEFAULT 0,
      last_scan_at INTEGER NOT NULL DEFAULT 0,
      FOREIGN KEY (user_id) REFERENCES users(id) ON DELETE CASCADE
    );
  `);

  const existing = db.prepare('SELECT id FROM universe_settings WHERE id = 1').get();
  if (!existing) {
    db.prepare('INSERT INTO universe_settings (id, settings_json) VALUES (1, ?)').run(
      JSON.stringify(DEFAULT_UNIVERSE_SETTINGS),
    );
  }

  // Safe schema migration: add production_pct_json, solaris, population, specialization columns to planets if missing
  const planetCols = db.prepare('PRAGMA table_info(planets)').all() as { name: string }[];
  if (!planetCols.some((c) => c.name === 'production_pct_json')) {
    db.exec(`ALTER TABLE planets ADD COLUMN production_pct_json TEXT NOT NULL DEFAULT '{}'`);
  }
  if (!planetCols.some((c) => c.name === 'solaris')) {
    db.exec(`ALTER TABLE planets ADD COLUMN solaris REAL NOT NULL DEFAULT 0`);
  }
  if (!planetCols.some((c) => c.name === 'population')) {
    db.exec(`ALTER TABLE planets ADD COLUMN population REAL NOT NULL DEFAULT 2500`);
  }
  if (!planetCols.some((c) => c.name === 'specialization')) {
    db.exec(`ALTER TABLE planets ADD COLUMN specialization TEXT NOT NULL DEFAULT 'balanced'`);
  }

  // Safe schema migration: add character_class, active_title, bosses_defeated, artifacts, breakthroughs_json columns to users if missing
  const userCols = db.prepare('PRAGMA table_info(users)').all() as { name: string }[];
  if (!userCols.some((c) => c.name === 'character_class')) {
    db.exec(`ALTER TABLE users ADD COLUMN character_class TEXT NOT NULL DEFAULT 'none'`);
  }
  if (!userCols.some((c) => c.name === 'active_title')) {
    db.exec(`ALTER TABLE users ADD COLUMN active_title TEXT NOT NULL DEFAULT ''`);
  }
  if (!userCols.some((c) => c.name === 'bosses_defeated')) {
    db.exec(`ALTER TABLE users ADD COLUMN bosses_defeated INTEGER NOT NULL DEFAULT 0`);
  }
  if (!userCols.some((c) => c.name === 'artifacts')) {
    db.exec(`ALTER TABLE users ADD COLUMN artifacts INTEGER NOT NULL DEFAULT 0`);
  }
  if (!userCols.some((c) => c.name === 'breakthroughs_json')) {
    db.exec(`ALTER TABLE users ADD COLUMN breakthroughs_json TEXT NOT NULL DEFAULT '{}'`);
  }
  if (!userCols.some((c) => c.name === 'login_streak')) {
    db.exec(`ALTER TABLE users ADD COLUMN login_streak INTEGER NOT NULL DEFAULT 1`);
  }
  if (!userCols.some((c) => c.name === 'last_login_day')) {
    db.exec(`ALTER TABLE users ADD COLUMN last_login_day TEXT NOT NULL DEFAULT ''`);
  }
  if (!userCols.some((c) => c.name === 'ascension_claimed')) {
    db.exec(`ALTER TABLE users ADD COLUMN ascension_claimed INTEGER NOT NULL DEFAULT 0`);
  }
  if (!userCols.some((c) => c.name === 'artifact_overdrive_until')) {
    db.exec(`ALTER TABLE users ADD COLUMN artifact_overdrive_until INTEGER NOT NULL DEFAULT 0`);
  }

  // Safe schema migration: add union_id and hold_until columns to fleet_missions if missing
  const fleetCols = db.prepare('PRAGMA table_info(fleet_missions)').all() as { name: string }[];
  if (!fleetCols.some((c) => c.name === 'union_id')) {
    db.exec(`ALTER TABLE fleet_missions ADD COLUMN union_id INTEGER`);
  }
  if (!fleetCols.some((c) => c.name === 'hold_until')) {
    db.exec(`ALTER TABLE fleet_missions ADD COLUMN hold_until INTEGER NOT NULL DEFAULT 0`);
  }

  seedAiBots();
}

export function getUniverseSettings(): UniverseSettings {
  const row = db
    .prepare('SELECT settings_json FROM universe_settings WHERE id = 1')
    .get() as { settings_json: string } | undefined;
  if (!row) return { ...DEFAULT_UNIVERSE_SETTINGS };
  return { ...DEFAULT_UNIVERSE_SETTINGS, ...JSON.parse(row.settings_json) };
}

export function saveUniverseSettings(partial: Partial<UniverseSettings>): UniverseSettings {
  const merged: UniverseSettings = { ...getUniverseSettings(), ...partial };
  db.prepare('UPDATE universe_settings SET settings_json = ? WHERE id = 1').run(
    JSON.stringify(merged),
  );
  return merged;
}

export function findFreeCoordinates(preferredGalaxy?: number): {
  galaxy: number;
  system: number;
  position: number;
} {
  const settings = getUniverseSettings();
  for (let attempt = 0; attempt < 200; attempt++) {
    const galaxy = preferredGalaxy ?? (1 + Math.floor(Math.random() * settings.galaxies));
    const system = 1 + Math.floor(Math.random() * settings.systems);
    const position = 4 + Math.floor(Math.random() * 9); // habitable mid-slots 4..12
    const occupied = db
      .prepare('SELECT id FROM planets WHERE galaxy = ? AND system = ? AND position = ?')
      .get(galaxy, system, position);
    if (!occupied) return { galaxy, system, position };
  }
  // Fallback sequential scan
  for (let g = 1; g <= settings.galaxies; g++) {
    for (let s = 1; s <= settings.systems; s++) {
      for (let p = 1; p <= 15; p++) {
        const occupied = db
          .prepare('SELECT id FROM planets WHERE galaxy = ? AND system = ? AND position = ?')
          .get(g, s, p);
        if (!occupied) return { galaxy: g, system: s, position: p };
      }
    }
  }
  throw new Error('No free coordinates left in universe');
}

export function createPlanetForUser(
  userId: number,
  name: string,
  coords: { galaxy: number; system: number; position: number },
  starter?: {
    metal?: number;
    crystal?: number;
    deuterium?: number;
    buildings?: Record<string, number>;
    ships?: Record<string, number>;
    defenses?: Record<string, number>;
  },
): number {
  const { max } = getPlanetTempRange(coords.position);
  const maxFields = getPlanetMaxFields(coords.position);
  const now = Date.now();
  const res = db
    .prepare(
      `INSERT INTO planets (user_id, name, galaxy, system, position, temp_max, max_fields, metal, crystal, deuterium, buildings_json, ships_json, defenses_json, last_updated_ms)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(
      userId,
      name,
      coords.galaxy,
      coords.system,
      coords.position,
      max,
      maxFields,
      starter?.metal ?? 2500,
      starter?.crystal ?? 1500,
      starter?.deuterium ?? 500,
      JSON.stringify(starter?.buildings ?? { metal_mine: 2, crystal_mine: 1, solar_plant: 2 }),
      JSON.stringify(starter?.ships ?? {}),
      JSON.stringify(starter?.defenses ?? {}),
      now,
    );
  return Number(res.lastInsertRowid);
}

export function seedAiBots(): void {
  const botCount = (
    db.prepare('SELECT COUNT(*) as c FROM users WHERE is_bot = 1').get() as { c: number }
  ).c;
  if (botCount > 0) return;

  const bots: Array<{
    username: string;
    personality: string;
    planet: string;
    coords: { galaxy: number; system: number; position: number };
    buildings: Record<string, number>;
    ships: Record<string, number>;
    defenses: Record<string, number>;
    techs: Record<string, number>;
  }> = [
      {
        username: 'Helios Miners',
        personality: 'miner',
        planet: 'Helios Prime',
        coords: { galaxy: 1, system: 4, position: 6 },
        buildings: { metal_mine: 8, crystal_mine: 7, deuterium_synthesizer: 5, solar_plant: 9, robot_factory: 3, shipyard: 2, research_lab: 2 },
        ships: { small_cargo: 8, solar_satellite: 4 },
        defenses: { rocket_launcher: 12, light_laser: 6 },
        techs: { energy_technology: 3, combustion_drive: 3, armor_technology: 2 },
      },
      {
        username: 'Crimson Corsairs',
        personality: 'raider',
        planet: 'Red Ravine',
        coords: { galaxy: 1, system: 8, position: 5 },
        buildings: { metal_mine: 7, crystal_mine: 6, deuterium_synthesizer: 5, solar_plant: 8, robot_factory: 4, shipyard: 5, research_lab: 4 },
        ships: { light_fighter: 18, heavy_fighter: 6, cruiser: 4, small_cargo: 6, espionage_probe: 5 },
        defenses: { rocket_launcher: 15, light_laser: 10 },
        techs: { combustion_drive: 4, impulse_drive: 4, ion_technology: 2, weapon_technology: 3, shielding_technology: 2, armor_technology: 3, espionage_technology: 3 },
      },
      {
        username: 'Aegis Collective',
        personality: 'balanced',
        planet: 'Aegis Citadel',
        coords: { galaxy: 1, system: 12, position: 8 },
        buildings: { metal_mine: 9, crystal_mine: 8, deuterium_synthesizer: 6, solar_plant: 10, robot_factory: 5, shipyard: 5, research_lab: 5 },
        ships: { light_fighter: 12, cruiser: 3, large_cargo: 4, recycler: 2 },
        defenses: { rocket_launcher: 25, light_laser: 15, heavy_laser: 5, small_shield_dome: 1 },
        techs: { energy_technology: 4, laser_technology: 6, combustion_drive: 6, impulse_drive: 4, shielding_technology: 3, weapon_technology: 3 },
      },
      {
        username: 'Void Drifters',
        personality: 'raider',
        planet: 'Drift Outpost',
        coords: { galaxy: 1, system: 18, position: 10 },
        buildings: { metal_mine: 6, crystal_mine: 5, deuterium_synthesizer: 6, solar_plant: 8, robot_factory: 3, shipyard: 4, research_lab: 3 },
        ships: { light_fighter: 10, heavy_fighter: 4, small_cargo: 5, espionage_probe: 4 },
        defenses: { rocket_launcher: 8, light_laser: 4 },
        techs: { combustion_drive: 3, impulse_drive: 3, armor_technology: 2, espionage_technology: 2 },
      },
      {
        username: 'Iron Bastion',
        personality: 'miner',
        planet: 'Ferrum IV',
        coords: { galaxy: 2, system: 5, position: 7 },
        buildings: { metal_mine: 10, crystal_mine: 8, deuterium_synthesizer: 6, solar_plant: 11, robot_factory: 4, shipyard: 4, research_lab: 4 },
        ships: { large_cargo: 5, small_cargo: 10 },
        defenses: { rocket_launcher: 30, light_laser: 20, heavy_laser: 6, small_shield_dome: 1 },
        techs: { energy_technology: 4, laser_technology: 6, shielding_technology: 3, armor_technology: 4 },
      },
      {
        username: 'Vanguard Syndicate',
        personality: 'balanced',
        planet: 'Vanguard Nexus',
        coords: { galaxy: 2, system: 14, position: 6 },
        buildings: { metal_mine: 8, crystal_mine: 7, deuterium_synthesizer: 6, solar_plant: 9, robot_factory: 5, shipyard: 6, research_lab: 5 },
        ships: { light_fighter: 20, cruiser: 6, battle_ship: 2, large_cargo: 4, recycler: 3 },
        defenses: { rocket_launcher: 20, light_laser: 12, gauss_cannon: 2 },
        techs: { energy_technology: 6, laser_technology: 6, ion_technology: 3, combustion_drive: 6, impulse_drive: 5, hyperspace_drive: 4, hyperspace_technology: 3, weapon_technology: 4, shielding_technology: 4, armor_technology: 4 },
      },
    ];

  const now = Date.now();
  for (const bot of bots) {
    const res = db
      .prepare(
        `INSERT INTO users (username, password_hash, is_admin, is_bot, bot_personality, dark_matter, techs_json, created_at)
         VALUES (?, 'BOT_LOCKED', 0, 1, ?, 0, ?, ?)`,
      )
      .run(bot.username, bot.personality, JSON.stringify(bot.techs), now);
    const botId = Number(res.lastInsertRowid);
    createPlanetForUser(botId, bot.planet, bot.coords, {
      metal: 18000,
      crystal: 12000,
      deuterium: 5000,
      buildings: bot.buildings,
      ships: bot.ships,
      defenses: bot.defenses,
    });
  }
}
