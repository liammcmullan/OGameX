import Fastify from 'fastify';
import cors from '@fastify/cors';
import websocket from '@fastify/websocket';

interface WsClient {
  readyState: number;
  send(data: string): void;
  close(code?: number, reason?: string): void;
  on(event: string, listener: () => void): void;
}
import {
  ALL_ARTIFACT_BREAKTHROUGHS,
  ARTIFACT_BREAKTHROUGHS,
  DEFAULT_PRODUCTION_PERCENTAGES,
  GAME_OBJECTS_BY_ID,
  calculateFleetFlight,
  calculateProduction,
  checkRequirements,
  getBreakthroughCost,
  getBuildingDurationSeconds,
  getDarkMatterPerHour,
  getEffectiveResearchLabLevel,
  getEnergyRequirement,
  getMaxFleetSlots,
  getMaxPopulation,
  getMaxSupplyRoutes,
  getPlanetTempRange,
  getPopulationGrowthPerHour,
  getResearchDurationSeconds,
  getUnitBatchCost,
  getUnitDurationSeconds,
  getUpgradeCost,
  getWorkforceBonus,
  isCoreBreakthroughsMaxed,
  simulateBattleBatch,
  type ArtifactBreakthroughs,
  type BuildingLevels,
  type CharacterClassId,
  type Coordinates,
  type MissionType,
  type PlanetSpecialization,
  type ProductionPercentages,
  type Resources,
  type TechLevels,
  type UnitCounts,
  type UniverseSettings,
} from '@ogamex/game-core';
import { createSession, deleteSession, getUserIdFromToken, hashPassword, verifyPassword } from './auth.js';
import {
  createPlanetForUser,
  db,
  findFreeCoordinates,
  getUniverseSettings,
  initDatabase,
  saveUniverseSettings,
  seedAiBots,
} from './db.js';
import {
  engagePirateBoss,
  executeSupplyRoute,
  hasActiveSolarFlare,
  processFleetMissions,
  processGalacticEvents,
  processQueues,
  processSupplyRoutes,
  recalculateHighscores,
  runAiBotTick,
  sendMessage,
  setNotifier,
  spawnAiEmpire,
  spawnGalacticEvent,
  syncPlanetResources,
  type GalacticEventRow,
  type PlanetRow,
  type UserRow,
} from './engine.js';
import {
  FLAGSHIP_MODULES,
  awardFlagshipXp,
  claimDailyContract,
  ensureDailyContracts,
  getAiDiplomacy,
  getAnomalyScanStatus,
  getOrCreateFlagship,
  getUserMegastructures,
  incrementContractProgress,
  performDiplomacyAction,
  processMegastructures,
  resolveAnomaly,
  scanForAnomaly,
  startMegastructureStage,
  touchLoginStreak,
  updateFlagship,
} from './sovereign.js';
import {
  getOverseerConfig,
  listAllHumanOverseers,
  runAiOverseerTick,
  updateOverseerConfig,
  type OverseerRole,
  type OverseerScope,
} from './overseer.js';

initDatabase();
recalculateHighscores();
processGalacticEvents(Date.now());

const fastify = Fastify({ logger: false });
await fastify.register(cors, { origin: true, credentials: true });
await fastify.register(websocket);

// WebSocket connections per user
const socketsByUser = new Map<number, Set<WsClient>>();

function notifyUser(userId: number, event: string, payload?: unknown): void {
  const set = socketsByUser.get(userId);
  if (!set) return;
  const msg = JSON.stringify({ event, payload, ts: Date.now() });
  for (const ws of set) {
    if (ws.readyState === 1) {
      ws.send(msg);
    }
  }
}

function broadcastChat(chatMsg: unknown): void {
  const msg = JSON.stringify({ event: 'chat:new', payload: chatMsg, ts: Date.now() });
  for (const set of socketsByUser.values()) {
    for (const ws of set) {
      if (ws.readyState === 1) ws.send(msg);
    }
  }
}

function getOnlineUsers(): { id: number; username: string; activeTitle: string }[] {
  const ids = Array.from(socketsByUser.keys());
  if (ids.length === 0) return [];
  const placeholders = ids.map(() => '?').join(',');
  const rows = db
    .prepare(`SELECT id, username, active_title FROM users WHERE id IN (${placeholders}) AND is_bot = 0`)
    .all(...ids) as { id: number; username: string; active_title?: string }[];
  return rows.map((r) => ({ id: r.id, username: r.username, activeTitle: r.active_title ?? '' }));
}

function broadcastPresence(): void {
  const online = getOnlineUsers();
  const msg = JSON.stringify({ event: 'presence:update', payload: online, ts: Date.now() });
  for (const set of socketsByUser.values()) {
    for (const ws of set) {
      if (ws.readyState === 1) ws.send(msg);
    }
  }
}

setNotifier(notifyUser);

function extractToken(req: { headers: Record<string, unknown> }): string | undefined {
  const auth = req.headers.authorization;
  if (typeof auth === 'string' && auth.startsWith('Bearer ')) {
    return auth.slice(7).trim();
  }
  return undefined;
}

function requireUser(req: { headers: Record<string, unknown> }): UserRow {
  const userId = getUserIdFromToken(extractToken(req));
  if (!userId) {
    const err = new Error('Unauthorized') as Error & { statusCode?: number };
    err.statusCode = 401;
    throw err;
  }
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  if (!user) {
    const err = new Error('Unauthorized') as Error & { statusCode?: number };
    err.statusCode = 401;
    throw err;
  }
  return user;
}

// ===================== HEALTH =====================
fastify.get('/api/health', async () => {
  const usersCount = (db.prepare('SELECT COUNT(*) as c FROM users').get() as { c: number }).c;
  const planetsCount = (db.prepare('SELECT COUNT(*) as c FROM planets').get() as { c: number }).c;
  const fleetsCount = (db.prepare('SELECT COUNT(*) as c FROM fleet_missions').get() as { c: number }).c;
  return {
    ok: true,
    version: '1.5.0',
    uptimeSeconds: Math.floor(process.uptime()),
    usersCount,
    planetsCount,
    activeFleets: fleetsCount,
    settings: getUniverseSettings(),
  };
});

// ===================== AUTH =====================
fastify.post('/api/auth/register', async (req, reply) => {
  const body = req.body as { username?: string; password?: string };
  const username = (body.username ?? '').trim();
  const password = body.password ?? '';
  if (username.length < 3 || username.length > 24) {
    return reply.code(400).send({ error: 'Username must be 3-24 characters.' });
  }
  if (password.length < 4) {
    return reply.code(400).send({ error: 'Password must be at least 4 characters.' });
  }
  const exists = db.prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)').get(username);
  if (exists) {
    return reply.code(409).send({ error: 'Username already taken.' });
  }

  const humanCount = (
    db.prepare('SELECT COUNT(*) as c FROM users WHERE is_bot = 0').get() as { c: number }
  ).c;
  const isAdmin = humanCount === 0 ? 1 : 0;

  const res = db
    .prepare(
      `INSERT INTO users (username, password_hash, is_admin, is_bot, dark_matter, techs_json, created_at)
       VALUES (?, ?, ?, 0, 5000, '{}', ?)`,
    )
    .run(username, hashPassword(password), isAdmin, Date.now());
  const userId = Number(res.lastInsertRowid);
  const coords = findFreeCoordinates(1);
  createPlanetForUser(userId, 'Homeworld', coords, {
    metal: 3000,
    crystal: 1800,
    deuterium: 500,
    buildings: { metal_mine: 2, crystal_mine: 1, solar_plant: 2 },
  });

  sendMessage(
    userId,
    'system',
    'Welcome to OGameX Command!',
    `Commander ${username}, your Homeworld has been commissioned at [${coords.galaxy}:${coords.system}:${coords.position}]. Upgrade your Metal & Crystal mines, build a Robotics Factory & Shipyard, and scout neighboring AI empires in the Galaxy view!`,
  );
  recalculateHighscores();
  const token = createSession(userId);
  return { token, userId, username, isAdmin: isAdmin === 1 };
});

fastify.post('/api/auth/login', async (req, reply) => {
  const body = req.body as { username?: string; password?: string };
  const username = (body.username ?? '').trim();
  const password = body.password ?? '';
  const user = db
    .prepare('SELECT * FROM users WHERE LOWER(username) = LOWER(?) AND is_bot = 0')
    .get(username) as (UserRow & { password_hash: string }) | undefined;
  if (!user || !verifyPassword(password, user.password_hash)) {
    return reply.code(401).send({ error: 'Invalid username or password.' });
  }
  const token = createSession(user.id);
  return { token, userId: user.id, username: user.username, isAdmin: user.is_admin === 1 };
});

fastify.post('/api/auth/logout', async (req) => {
  const token = extractToken(req);
  if (token) deleteSession(token);
  return { ok: true };
});

// ===================== FULL PLAYER STATE =====================
fastify.get('/api/state', async (req) => {
  const user = requireUser(req);
  const now = Date.now();
  processQueues(now);
  processFleetMissions(now);

  const settings = getUniverseSettings();
  const freshUser = db.prepare('SELECT * FROM users WHERE id = ?').get(user.id) as UserRow;
  const charClass = (freshUser.character_class ?? 'none') as CharacterClassId;
  const techs: TechLevels = JSON.parse(freshUser.techs_json);

  const rawPlanets = db
    .prepare('SELECT * FROM planets WHERE user_id = ? ORDER BY id ASC')
    .all(user.id) as PlanetRow[];

  const planets = rawPlanets.map((p) => {
    const synced = syncPlanetResources(p.id, now)!;
    const buildings: BuildingLevels = JSON.parse(synced.buildings_json);
    const ships: UnitCounts = JSON.parse(synced.ships_json);
    const defenses: UnitCounts = JSON.parse(synced.defenses_json);
    const productionPct: ProductionPercentages = {
      ...DEFAULT_PRODUCTION_PERCENTAGES,
      ...(synced.production_pct_json ? JSON.parse(synced.production_pct_json) : {}),
    };
    const flareMult = hasActiveSolarFlare(now) ? 1.35 : 1.0;
    const spec = (synced.specialization ?? 'balanced') as PlanetSpecialization;
    const breakthroughs: ArtifactBreakthroughs = freshUser.breakthroughs_json
      ? JSON.parse(freshUser.breakthroughs_json)
      : {};
    const overdriveActive = (freshUser.artifact_overdrive_until ?? 0) > now;
    const production = calculateProduction(
      buildings,
      techs,
      ships.solar_satellite ?? 0,
      synced.temp_max,
      settings.economySpeed * flareMult,
      productionPct,
      charClass,
      ships.crawler ?? 0,
      spec,
      breakthroughs,
      overdriveActive,
    );
    const population = Math.floor(synced.population ?? 2500);
    const maxPopulation = getMaxPopulation(buildings.habitat_dome ?? 0);
    const populationGrowthPerHour = getPopulationGrowthPerHour(
      buildings.habitat_dome ?? 0,
      settings.economySpeed,
      spec,
      breakthroughs.xenobiology_archive ?? 0,
    );
    const workforceBonus = getWorkforceBonus(population);
    const wfRow = db
      .prepare('SELECT * FROM wreck_fields WHERE planet_id = ?')
      .get(p.id) as
      | { ships_json: string; status: 'active' | 'repairing'; started_at: number; completes_at: number; expires_at: number }
      | undefined;
    const buildQueue = db
      .prepare('SELECT * FROM build_queue WHERE planet_id = ? ORDER BY started_at ASC')
      .all(p.id);
    const unitQueue = db
      .prepare('SELECT * FROM unit_queue WHERE planet_id = ? ORDER BY next_unit_at ASC, id ASC')
      .all(p.id);
    const usedFields = Object.entries(buildings).reduce((sum, [id, lvl]) => {
      const def = GAME_OBJECTS_BY_ID[id];
      return def?.consumesField === false ? sum : sum + lvl;
    }, 0);

    return {
      id: synced.id,
      name: synced.name,
      galaxy: synced.galaxy,
      system: synced.system,
      position: synced.position,
      tempMax: synced.temp_max,
      maxFields: synced.max_fields,
      usedFields,
      resources: {
        metal: synced.metal,
        crystal: synced.crystal,
        deuterium: synced.deuterium,
        solaris: synced.solaris ?? 0,
      },
      population,
      maxPopulation,
      populationGrowthPerHour,
      workforceBonus,
      specialization: spec,
      buildings,
      ships,
      defenses,
      productionPct,
      production,
      wreckField: wfRow
        ? {
          ships: JSON.parse(wfRow.ships_json) as UnitCounts,
          status: wfRow.status,
          startedAt: wfRow.started_at,
          completesAt: wfRow.completes_at,
          expiresAt: wfRow.expires_at,
        }
        : null,
      buildQueue,
      unitQueue,
      lastUpdatedMs: synced.last_updated_ms,
    };
  });

  const researchQueue = db
    .prepare('SELECT * FROM research_queue WHERE user_id = ? ORDER BY started_at ASC')
    .all(user.id);

  // Fleets owned by user + incoming hostile fleets
  const ownedFleets = db
    .prepare('SELECT * FROM fleet_missions WHERE user_id = ? ORDER BY arrives_at ASC')
    .all(user.id) as Record<string, unknown>[];

  const myCoordKeys = new Set(planets.map((p) => `${p.galaxy}:${p.system}:${p.position}`));
  const allOutbound = db
    .prepare(`SELECT fm.*, u.username as sender_name FROM fleet_missions fm JOIN users u ON u.id = fm.user_id WHERE fm.status = 'outbound' AND fm.user_id != ?`)
    .all(user.id) as (Record<string, unknown> & { target_coords_json: string })[];

  const incomingFleets = allOutbound.filter((f) => {
    const c: Coordinates = JSON.parse(f.target_coords_json);
    return myCoordKeys.has(`${c.galaxy}:${c.system}:${c.position}`);
  });

  const unreadMessages = (
    db
      .prepare('SELECT COUNT(*) as c FROM messages WHERE user_id = ? AND is_read = 0')
      .get(user.id) as { c: number }
  ).c;

  const moons = (
    db.prepare('SELECT * FROM moons WHERE user_id = ? ORDER BY id ASC').all(user.id) as {
      id: number;
      planet_id: number;
      name: string;
      galaxy: number;
      system: number;
      position: number;
      diameter: number;
      max_fields: number;
      buildings_json: string;
      last_jump_at: number;
    }[]
  ).map((m) => ({
    id: m.id,
    planetId: m.planet_id,
    name: m.name,
    galaxy: m.galaxy,
    system: m.system,
    position: m.position,
    diameter: m.diameter,
    maxFields: m.max_fields,
    buildings: JSON.parse(m.buildings_json) as BuildingLevels,
    lastJumpAt: m.last_jump_at,
  }));

  const fleetTemplates = (
    db.prepare('SELECT * FROM fleet_templates WHERE user_id = ? ORDER BY id DESC').all(user.id) as {
      id: number;
      name: string;
      ships_json: string;
    }[]
  ).map((t) => ({
    id: t.id,
    name: t.name,
    ships: JSON.parse(t.ships_json) as UnitCounts,
  }));

  const myAllianceRow = db
    .prepare(
      `SELECT a.id, a.tag, a.name, am.role FROM alliance_members am
       JOIN alliances a ON a.id = am.alliance_id WHERE am.user_id = ?`,
    )
    .get(user.id) as { id: number; tag: string; name: string; role: string } | undefined;

  const activeEvents = (
    db
      .prepare(`SELECT * FROM galactic_events WHERE status = 'active' AND expires_at > ? ORDER BY id DESC`)
      .all(now) as GalacticEventRow[]
  ).map((ev) => ({
    id: ev.id,
    eventType: ev.event_type,
    title: ev.title,
    description: ev.description,
    galaxy: ev.galaxy,
    system: ev.system,
    position: ev.position,
    bossShips: JSON.parse(ev.boss_ships_json) as UnitCounts,
    rewardDm: ev.reward_dm,
    rewardMetal: ev.reward_metal,
    rewardCrystal: ev.reward_crystal,
    rewardDeuterium: ev.reward_deuterium,
    status: ev.status,
    winnerUsername: ev.winner_username,
    startedAt: ev.started_at,
    expiresAt: ev.expires_at,
  }));

  return {
    serverTime: now,
    settings,
    user: {
      id: freshUser.id,
      username: freshUser.username,
      characterClass: charClass,
      activeTitle: freshUser.active_title ?? '',
      isAdmin: freshUser.is_admin === 1,
      darkMatter: freshUser.dark_matter,
      artifacts: freshUser.artifacts ?? 0,
      breakthroughs: freshUser.breakthroughs_json ? JSON.parse(freshUser.breakthroughs_json) : {},
      ascended: isCoreBreakthroughsMaxed(
        freshUser.breakthroughs_json ? JSON.parse(freshUser.breakthroughs_json) : {},
      ),
      artifactOverdriveUntil: freshUser.artifact_overdrive_until ?? 0,
      techs,
      scoreEconomy: freshUser.score_economy,
      scoreResearch: freshUser.score_research,
      scoreMilitary: freshUser.score_military,
      scoreTotal: freshUser.score_total,
      alliance: myAllianceRow ?? null,
    },
    planets,
    moons,
    fleetTemplates,
    researchQueue,
    fleets: ownedFleets.map((f) => ({
      ...f,
      originCoords: JSON.parse(String(f.origin_coords_json)),
      targetCoords: JSON.parse(String(f.target_coords_json)),
      ships: JSON.parse(String(f.ships_json)),
      cargo: JSON.parse(String(f.cargo_json)),
    })),
    incomingFleets: incomingFleets.map((f) => ({
      id: f.id,
      senderName: f.sender_name,
      missionType: f.mission_type,
      originCoords: JSON.parse(String(f.origin_coords_json)),
      targetCoords: JSON.parse(String(f.target_coords_json)),
      arrivesAt: f.arrives_at,
    })),
    activeEvents,
    overseer: getOverseerConfig(freshUser.id, freshUser.is_admin === 1),
    unreadMessages,
  };
});

// ===================== BUILDING / RESEARCH / UNITS =====================
const MAX_BUILD_QUEUE = 5;

fastify.post('/api/planets/:id/build', async (req, reply) => {
  const user = requireUser(req);
  const planetId = Number((req.params as { id: string }).id);
  const { objectId } = req.body as { objectId: string };
  const def = GAME_OBJECTS_BY_ID[objectId];
  if (!def || (def.category !== 'resource' && def.category !== 'facility')) {
    return reply.code(400).send({ error: 'Invalid building type.' });
  }

  const now = Date.now();
  const planet = syncPlanetResources(planetId, now);
  if (!planet || planet.user_id !== user.id) {
    return reply.code(404).send({ error: 'Planet not found.' });
  }

  const existingQueue = db
    .prepare('SELECT * FROM build_queue WHERE planet_id = ? ORDER BY completes_at ASC, id ASC')
    .all(planetId) as {
      id: number;
      object_id: string;
      target_level: number;
      started_at: number;
      completes_at: number;
    }[];

  if (existingQueue.length >= MAX_BUILD_QUEUE) {
    return reply.code(409).send({ error: `Construction queue is full (max ${MAX_BUILD_QUEUE}).` });
  }

  const buildings: BuildingLevels = JSON.parse(planet.buildings_json);
  const projectedBuildings: BuildingLevels = { ...buildings };
  for (const q of existingQueue) {
    projectedBuildings[q.object_id] = Math.max(projectedBuildings[q.object_id] ?? 0, q.target_level);
  }

  const techs: TechLevels = JSON.parse(user.techs_json);
  const reqCheck = checkRequirements(objectId, projectedBuildings, techs);
  if (!reqCheck.met) {
    return reply.code(400).send({ error: 'Tech requirements not met.', missing: reqCheck.missing });
  }

  const targetLevel = (projectedBuildings[objectId] ?? 0) + 1;
  const cost = getUpgradeCost(objectId, targetLevel);
  if (planet.metal < cost.metal || planet.crystal < cost.crystal || planet.deuterium < cost.deuterium) {
    return reply.code(400).send({ error: 'Insufficient resources.' });
  }

  const settings = getUniverseSettings();
  const durSec = getBuildingDurationSeconds(
    cost,
    projectedBuildings.robot_factory ?? 0,
    projectedBuildings.nano_factory ?? 0,
    settings.economySpeed,
  );

  const startedAt =
    existingQueue.length > 0
      ? Math.max(now, existingQueue[existingQueue.length - 1].completes_at)
      : now;
  const completesAt = startedAt + durSec * 1000;

  db.prepare('UPDATE planets SET metal = ?, crystal = ?, deuterium = ? WHERE id = ?').run(
    planet.metal - cost.metal,
    planet.crystal - cost.crystal,
    planet.deuterium - cost.deuterium,
    planetId,
  );
  db.prepare(
    `INSERT INTO build_queue (planet_id, user_id, object_id, target_level, started_at, completes_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(planetId, user.id, objectId, targetLevel, startedAt, completesAt);
  incrementContractProgress(user.id, 'build', 1);

  return { ok: true, startedAt, completesAt, targetLevel };
});

fastify.delete('/api/planets/:id/build/:queueId', async (req, reply) => {
  const user = requireUser(req);
  const { id, queueId } = req.params as { id: string; queueId: string };
  const planetId = Number(id);
  const qId = Number(queueId);
  const queue = db
    .prepare('SELECT * FROM build_queue WHERE planet_id = ? AND user_id = ? ORDER BY completes_at ASC, id ASC')
    .all(planetId, user.id) as {
      id: number;
      planet_id: number;
      object_id: string;
      target_level: number;
      started_at: number;
      completes_at: number;
    }[];

  const targetIdx = queue.findIndex((q) => q.id === qId);
  if (targetIdx === -1) return reply.code(404).send({ error: 'Queue item not found.' });

  const cancelled = queue[targetIdx];
  const now = Date.now();
  const planet = syncPlanetResources(planetId, now)!;

  // Refund this item + any higher-level queued copies of the same building
  const toRemoveIds = new Set<number>([cancelled.id]);
  let refundM = 0;
  let refundC = 0;
  let refundD = 0;

  for (let i = targetIdx; i < queue.length; i++) {
    const item = queue[i];
    if (item.id === cancelled.id || item.object_id === cancelled.object_id) {
      toRemoveIds.add(item.id);
      const c = getUpgradeCost(item.object_id, item.target_level);
      refundM += c.metal;
      refundC += c.crystal;
      refundD += c.deuterium;
    }
  }

  db.prepare('UPDATE planets SET metal = ?, crystal = ?, deuterium = ? WHERE id = ?').run(
    planet.metal + refundM,
    planet.crystal + refundC,
    planet.deuterium + refundD,
    planet.id,
  );

  for (const remId of toRemoveIds) {
    db.prepare('DELETE FROM build_queue WHERE id = ?').run(remId);
  }

  // Re-pack timestamps for remaining queued items so there are no gaps
  const remaining = queue.filter((q) => !toRemoveIds.has(q.id));
  let cursor = now;
  const updateTiming = db.prepare('UPDATE build_queue SET started_at = ?, completes_at = ? WHERE id = ?');
  for (let i = 0; i < remaining.length; i++) {
    const item = remaining[i];
    if (i === 0 && item.started_at <= now) {
      cursor = item.completes_at;
      continue;
    }
    const dur = Math.max(1000, item.completes_at - item.started_at);
    const nextStart = Math.max(now, cursor);
    const nextEnd = nextStart + dur;
    updateTiming.run(nextStart, nextEnd, item.id);
    cursor = nextEnd;
  }

  return { ok: true };
});

fastify.post('/api/planets/:id/build/reorder', async (req, reply) => {
  const user = requireUser(req);
  const planetId = Number((req.params as { id: string }).id);
  const { queueId, direction } = req.body as { queueId: number; direction: 'up' | 'down' };

  const planet = db
    .prepare('SELECT id, buildings_json FROM planets WHERE id = ? AND user_id = ?')
    .get(planetId, user.id) as { id: number; buildings_json: string } | undefined;
  if (!planet) return reply.code(404).send({ error: 'Planet not found.' });

  const queue = db
    .prepare('SELECT * FROM build_queue WHERE planet_id = ? AND user_id = ? ORDER BY started_at ASC, id ASC')
    .all(planetId, user.id) as {
      id: number;
      object_id: string;
      target_level: number;
      started_at: number;
      completes_at: number;
    }[];

  const idx = queue.findIndex((q) => q.id === Number(queueId));
  if (idx <= 0) {
    return reply.code(400).send({ error: 'Only pending queued buildings (#2–#5) can be reordered.' });
  }
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 1 || swapIdx >= queue.length) {
    return reply.code(400).send({ error: 'Cannot move further in that direction.' });
  }
  if (queue[idx].object_id === queue[swapIdx].object_id) {
    return reply.code(400).send({ error: 'Levels of the same building must stay in sequential order.' });
  }

  // Simulate swapped order and verify tech/building prerequisites still hold
  const reordered = [...queue];
  [reordered[idx], reordered[swapIdx]] = [reordered[swapIdx], reordered[idx]];

  const simBuildings: BuildingLevels = JSON.parse(planet.buildings_json);
  const techs: TechLevels = JSON.parse(user.techs_json);
  for (const item of reordered) {
    const reqCheck = checkRequirements(item.object_id, simBuildings, techs);
    if (!reqCheck.met) {
      const objName = GAME_OBJECTS_BY_ID[item.object_id]?.name ?? item.object_id;
      return reply.code(400).send({
        error: `Cannot reorder: ${objName} Lv.${item.target_level} depends on an earlier queued building.`,
      });
    }
    simBuildings[item.object_id] = Math.max(simBuildings[item.object_id] ?? 0, item.target_level);
  }

  // Re-chain timestamps starting after active slot #1
  let cursor = reordered[0].completes_at;
  const updateTiming = db.prepare('UPDATE build_queue SET started_at = ?, completes_at = ? WHERE id = ?');
  for (let i = 1; i < reordered.length; i++) {
    const item = reordered[i];
    const dur = Math.max(1000, item.completes_at - item.started_at);
    const nextStart = cursor;
    const nextEnd = nextStart + dur;
    updateTiming.run(nextStart, nextEnd, item.id);
    cursor = nextEnd;
  }

  notifyUser(user.id, 'state:update');
  return { ok: true };
});

fastify.post('/api/planets/:id/research', async (req, reply) => {
  const user = requireUser(req);
  const planetId = Number((req.params as { id: string }).id);
  const { objectId } = req.body as { objectId: string };
  const def = GAME_OBJECTS_BY_ID[objectId];
  if (!def || def.category !== 'research') {
    return reply.code(400).send({ error: 'Invalid research type.' });
  }

  const now = Date.now();
  const planet = syncPlanetResources(planetId, now);
  if (!planet || planet.user_id !== user.id) {
    return reply.code(404).send({ error: 'Planet not found.' });
  }

  const existing = db.prepare('SELECT id FROM research_queue WHERE user_id = ?').get(user.id);
  if (existing) {
    return reply.code(409).send({ error: 'Another research is already underway.' });
  }

  const buildings: BuildingLevels = JSON.parse(planet.buildings_json);
  const techs: TechLevels = JSON.parse(user.techs_json);
  const reqCheck = checkRequirements(objectId, buildings, techs);
  if (!reqCheck.met) {
    return reply.code(400).send({ error: 'Requirements not met.', missing: reqCheck.missing });
  }

  const targetLevel = (techs[objectId] ?? 0) + 1;
  const cost = getUpgradeCost(objectId, targetLevel);
  const energyReq = getEnergyRequirement(objectId, targetLevel);
  const settings = getUniverseSettings();
  const charClass = (user.character_class ?? 'none') as CharacterClassId;

  if (energyReq > 0) {
    const pShips: UnitCounts = JSON.parse(planet.ships_json);
    const pPct = planet.production_pct_json ? JSON.parse(planet.production_pct_json) : undefined;
    const prod = calculateProduction(
      buildings,
      techs,
      pShips.solar_satellite ?? 0,
      planet.temp_max,
      settings.economySpeed,
      pPct,
      charClass,
      pShips.crawler ?? 0,
    );
    if (prod.energyProduced < energyReq) {
      return reply.code(400).send({
        error: `Requires ${energyReq.toLocaleString()} planetary Energy produced (currently ${prod.energyProduced.toLocaleString()}).`,
      });
    }
  } else if (
    planet.metal < cost.metal ||
    planet.crystal < cost.crystal ||
    planet.deuterium < cost.deuterium
  ) {
    return reply.code(400).send({ error: 'Insufficient resources.' });
  }

  // Intergalactic Research Network: pool top (IRN + 1) colony research labs
  const allUserPlanets = db
    .prepare('SELECT buildings_json FROM planets WHERE user_id = ?')
    .all(user.id) as { buildings_json: string }[];
  const labLevels = allUserPlanets.map(
    (p) => (JSON.parse(p.buildings_json) as BuildingLevels).research_lab ?? 0,
  );
  const effectiveLab = Math.max(
    buildings.research_lab ?? 1,
    getEffectiveResearchLabLevel(labLevels, techs.intergalactic_research_network ?? 0),
  );
  const breakthroughs: ArtifactBreakthroughs = user.breakthroughs_json
    ? JSON.parse(user.breakthroughs_json)
    : {};
  const researchSpeedMult =
    (1 + 0.1 * (breakthroughs.xenobiology_archive ?? 0)) *
    ((user.artifact_overdrive_until ?? 0) > now ? 1.25 : 1.0);
  const durSec =
    energyReq > 0
      ? 1
      : getResearchDurationSeconds(
          cost,
          effectiveLab,
          settings.researchSpeed * researchSpeedMult,
          charClass,
        );

  db.prepare('UPDATE planets SET metal = ?, crystal = ?, deuterium = ? WHERE id = ?').run(
    planet.metal - cost.metal,
    planet.crystal - cost.crystal,
    planet.deuterium - cost.deuterium,
    planetId,
  );
  db.prepare(
    `INSERT INTO research_queue (user_id, planet_id, object_id, target_level, started_at, completes_at)
     VALUES (?, ?, ?, ?, ?, ?)`,
  ).run(user.id, planetId, objectId, targetLevel, now, now + durSec * 1000);
  incrementContractProgress(user.id, 'research', 1);

  return { ok: true, completesAt: now + durSec * 1000 };
});

fastify.delete('/api/research/:queueId', async (req, reply) => {
  const user = requireUser(req);
  const queueId = Number((req.params as { queueId: string }).queueId);
  const item = db
    .prepare('SELECT * FROM research_queue WHERE id = ? AND user_id = ?')
    .get(queueId, user.id) as
    | { id: number; planet_id: number; object_id: string; target_level: number }
    | undefined;
  if (!item) return reply.code(404).send({ error: 'Research item not found.' });

  const cost = getUpgradeCost(item.object_id, item.target_level);
  const planet = syncPlanetResources(item.planet_id, Date.now());
  if (planet) {
    db.prepare('UPDATE planets SET metal = ?, crystal = ?, deuterium = ? WHERE id = ?').run(
      planet.metal + cost.metal,
      planet.crystal + cost.crystal,
      planet.deuterium + cost.deuterium,
      planet.id,
    );
  }
  db.prepare('DELETE FROM research_queue WHERE id = ?').run(item.id);
  return { ok: true };
});

fastify.post('/api/planets/:id/units', async (req, reply) => {
  const user = requireUser(req);
  const planetId = Number((req.params as { id: string }).id);
  const { objectId, quantity } = req.body as { objectId: string; quantity: number };
  const qty = Math.max(1, Math.min(10000, Math.floor(Number(quantity) || 0)));
  const def = GAME_OBJECTS_BY_ID[objectId];
  if (!def || (def.category !== 'ship' && def.category !== 'defense')) {
    return reply.code(400).send({ error: 'Invalid unit type.' });
  }

  const now = Date.now();
  const planet = syncPlanetResources(planetId, now);
  if (!planet || planet.user_id !== user.id) {
    return reply.code(404).send({ error: 'Planet not found.' });
  }

  const buildings: BuildingLevels = JSON.parse(planet.buildings_json);
  const techs: TechLevels = JSON.parse(user.techs_json);
  const reqCheck = checkRequirements(objectId, buildings, techs);
  if (!reqCheck.met) {
    return reply.code(400).send({ error: 'Requirements not met.', missing: reqCheck.missing });
  }

  if (def.maxCount) {
    const defenses: UnitCounts = JSON.parse(planet.defenses_json);
    const queued = (
      db
        .prepare('SELECT COALESCE(SUM(remaining), 0) as s FROM unit_queue WHERE planet_id = ? AND object_id = ?')
        .get(planetId, objectId) as { s: number }
    ).s;
    if ((defenses[objectId] ?? 0) + queued + qty > def.maxCount) {
      return reply.code(400).send({ error: `Maximum ${def.maxCount} allowed per planet.` });
    }
  }

  // Missile Silo capacity check (10 slots per level; IPM = 2, ABM = 1)
  if (objectId === 'anti_ballistic_missile' || objectId === 'interplanetary_missile') {
    const siloCap = (buildings.missile_silo ?? 0) * 10;
    const defenses: UnitCounts = JSON.parse(planet.defenses_json);
    const curUsed =
      (defenses.anti_ballistic_missile ?? 0) + (defenses.interplanetary_missile ?? 0) * 2;
    const addSlots = objectId === 'interplanetary_missile' ? qty * 2 : qty;
    if (curUsed + addSlots > siloCap) {
      return reply
        .code(400)
        .send({ error: `Missile Silo capacity exceeded (${curUsed}/${siloCap} slots used).` });
    }
  }

  const cost = getUnitBatchCost(objectId, qty);
  if (planet.metal < cost.metal || planet.crystal < cost.crystal || planet.deuterium < cost.deuterium) {
    return reply.code(400).send({ error: 'Insufficient resources.' });
  }

  const settings = getUniverseSettings();
  const unitDurMs =
    getUnitDurationSeconds(
      def,
      buildings.shipyard ?? 1,
      buildings.nano_factory ?? 0,
      settings.economySpeed,
    ) * 1000;

  db.prepare('UPDATE planets SET metal = ?, crystal = ?, deuterium = ? WHERE id = ?').run(
    planet.metal - cost.metal,
    planet.crystal - cost.crystal,
    planet.deuterium - cost.deuterium,
    planetId,
  );

  // Chain sequentially after the last existing batch of the same category (ship vs defense)
  const existingUnits = db
    .prepare('SELECT object_id, remaining, unit_duration_ms, next_unit_at FROM unit_queue WHERE planet_id = ? ORDER BY next_unit_at ASC, id ASC')
    .all(planetId) as { object_id: string; remaining: number; unit_duration_ms: number; next_unit_at: number }[];
  const sameCat = existingUnits.filter((u) => GAME_OBJECTS_BY_ID[u.object_id]?.category === def.category);
  let startBase = now;
  if (sameCat.length > 0) {
    const last = sameCat[sameCat.length - 1];
    const lastEnd = last.next_unit_at + Math.max(0, last.remaining - 1) * last.unit_duration_ms;
    startBase = Math.max(now, lastEnd);
  }

  db.prepare(
    `INSERT INTO unit_queue (planet_id, user_id, object_id, quantity, remaining, unit_duration_ms, next_unit_at)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
  ).run(planetId, user.id, objectId, qty, qty, unitDurMs, startBase + unitDurMs);
  incrementContractProgress(user.id, 'units', qty);

  return { ok: true };
});

fastify.post('/api/planets/:id/units/reorder', async (req, reply) => {
  const user = requireUser(req);
  const planetId = Number((req.params as { id: string }).id);
  const { queueId, direction } = req.body as { queueId: number; direction: 'up' | 'down' };

  const planet = db
    .prepare('SELECT id FROM planets WHERE id = ? AND user_id = ?')
    .get(planetId, user.id);
  if (!planet) return reply.code(404).send({ error: 'Planet not found.' });

  const allRows = db
    .prepare('SELECT * FROM unit_queue WHERE planet_id = ? AND user_id = ? ORDER BY next_unit_at ASC, id ASC')
    .all(planetId, user.id) as {
      id: number;
      object_id: string;
      remaining: number;
      unit_duration_ms: number;
      next_unit_at: number;
    }[];

  const targetRow = allRows.find((r) => r.id === Number(queueId));
  if (!targetRow) return reply.code(404).send({ error: 'Queue item not found.' });
  const targetCat = GAME_OBJECTS_BY_ID[targetRow.object_id]?.category;
  const catQueue = allRows.filter((r) => GAME_OBJECTS_BY_ID[r.object_id]?.category === targetCat);

  const idx = catQueue.findIndex((r) => r.id === targetRow.id);
  if (idx <= 0) {
    return reply.code(400).send({ error: 'Only pending queued batches (#2+) can be reordered.' });
  }
  const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
  if (swapIdx < 1 || swapIdx >= catQueue.length) {
    return reply.code(400).send({ error: 'Cannot move further in that direction.' });
  }

  const reordered = [...catQueue];
  [reordered[idx], reordered[swapIdx]] = [reordered[swapIdx], reordered[idx]];

  // Re-chain next_unit_at sequentially starting after active slot #1 finishes
  const now = Date.now();
  let cursor = Math.max(
    now,
    reordered[0].next_unit_at + Math.max(0, reordered[0].remaining - 1) * reordered[0].unit_duration_ms,
  );
  const updateTiming = db.prepare('UPDATE unit_queue SET next_unit_at = ? WHERE id = ?');
  for (let i = 1; i < reordered.length; i++) {
    const item = reordered[i];
    const nextUnitAt = cursor + item.unit_duration_ms;
    updateTiming.run(nextUnitAt, item.id);
    cursor = nextUnitAt + Math.max(0, item.remaining - 1) * item.unit_duration_ms;
  }

  notifyUser(user.id, 'state:update');
  return { ok: true };
});

fastify.post('/api/planets/:id/rename', async (req, reply) => {
  const user = requireUser(req);
  const planetId = Number((req.params as { id: string }).id);
  const name = ((req.body as { name?: string }).name ?? '').trim();
  if (name.length < 2 || name.length > 24) {
    return reply.code(400).send({ error: 'Planet name must be 2-24 characters.' });
  }
  const res = db
    .prepare('UPDATE planets SET name = ? WHERE id = ? AND user_id = ?')
    .run(name, planetId, user.id);
  if (res.changes === 0) return reply.code(404).send({ error: 'Planet not found.' });
  return { ok: true };
});

fastify.post('/api/planets/:id/production-settings', async (req, reply) => {
  const user = requireUser(req);
  const planetId = Number((req.params as { id: string }).id);
  const planet = syncPlanetResources(planetId, Date.now());
  if (!planet || planet.user_id !== user.id) {
    return reply.code(404).send({ error: 'Planet not found.' });
  }
  const body = req.body as Partial<ProductionPercentages>;
  const clampPct = (v: unknown) => {
    const n = Math.round((Number(v) || 0) / 10) * 10;
    return Math.max(0, Math.min(100, n));
  };
  const next: ProductionPercentages = {
    metal_mine: clampPct(body.metal_mine ?? 100),
    crystal_mine: clampPct(body.crystal_mine ?? 100),
    deuterium_synthesizer: clampPct(body.deuterium_synthesizer ?? 100),
    solar_plant: clampPct(body.solar_plant ?? 100),
    fusion_plant: clampPct(body.fusion_plant ?? 100),
    solar_satellite: clampPct(body.solar_satellite ?? 100),
  };
  db.prepare('UPDATE planets SET production_pct_json = ? WHERE id = ?').run(
    JSON.stringify(next),
    planetId,
  );
  return { ok: true, productionPct: next };
});

fastify.post('/api/planets/:id/build/:queueId/halve', async (req, reply) => {
  const user = requireUser(req);
  const { id, queueId } = req.params as { id: string; queueId: string };
  const planetId = Number(id);
  const qId = Number(queueId);
  const DM_COST = 250;
  if (user.dark_matter < DM_COST) {
    return reply.code(400).send({ error: `Halving requires ${DM_COST} Dark Matter.` });
  }
  const queue = db
    .prepare('SELECT * FROM build_queue WHERE planet_id = ? AND user_id = ? ORDER BY completes_at ASC, id ASC')
    .all(planetId, user.id) as { id: number; started_at: number; completes_at: number }[];
  const active = queue[0];
  if (!active || active.id !== qId) {
    return reply.code(400).send({ error: 'Only the currently constructing building can be halved.' });
  }
  const now = Date.now();
  const remMs = Math.max(0, active.completes_at - now);
  const cutMs = remMs <= 30000 ? remMs : Math.floor(remMs / 2);
  const newEnd = Math.max(now, active.completes_at - cutMs);

  db.prepare('UPDATE users SET dark_matter = dark_matter - ? WHERE id = ?').run(DM_COST, user.id);
  db.prepare('UPDATE build_queue SET completes_at = ? WHERE id = ?').run(newEnd, active.id);

  // Shift subsequent queued items forward by the saved time
  const shiftStmt = db.prepare('UPDATE build_queue SET started_at = ?, completes_at = ? WHERE id = ?');
  for (let i = 1; i < queue.length; i++) {
    shiftStmt.run(
      Math.max(now, queue[i].started_at - cutMs),
      Math.max(now + 1000, queue[i].completes_at - cutMs),
      queue[i].id,
    );
  }
  processQueues(now);
  return { ok: true, dmCost: DM_COST };
});

fastify.post('/api/research/:queueId/halve', async (req, reply) => {
  const user = requireUser(req);
  const qId = Number((req.params as { queueId: string }).queueId);
  const DM_COST = 250;
  if (user.dark_matter < DM_COST) {
    return reply.code(400).send({ error: `Halving requires ${DM_COST} Dark Matter.` });
  }
  const item = db
    .prepare('SELECT * FROM research_queue WHERE id = ? AND user_id = ?')
    .get(qId, user.id) as { id: number; completes_at: number } | undefined;
  if (!item) return reply.code(404).send({ error: 'Active research not found.' });

  const now = Date.now();
  const remMs = Math.max(0, item.completes_at - now);
  const cutMs = remMs <= 30000 ? remMs : Math.floor(remMs / 2);
  db.prepare('UPDATE users SET dark_matter = dark_matter - ? WHERE id = ?').run(DM_COST, user.id);
  db.prepare('UPDATE research_queue SET completes_at = ? WHERE id = ?').run(
    Math.max(now, item.completes_at - cutMs),
    item.id,
  );
  processQueues(now);
  return { ok: true, dmCost: DM_COST };
});

fastify.post('/api/planets/:id/relocate', async (req, reply) => {
  const user = requireUser(req);
  const planetId = Number((req.params as { id: string }).id);
  const { galaxy, system, position } = req.body as Coordinates;
  const DM_COST = 2500;
  if (user.dark_matter < DM_COST) {
    return reply.code(400).send({ error: `Planet Relocation requires ${DM_COST} Dark Matter.` });
  }
  const settings = getUniverseSettings();
  if (
    galaxy < 1 ||
    galaxy > settings.galaxies ||
    system < 1 ||
    system > settings.systems ||
    position < 1 ||
    position > 15
  ) {
    return reply.code(400).send({ error: 'Invalid target coordinates.' });
  }
  const planet = syncPlanetResources(planetId, Date.now());
  if (!planet || planet.user_id !== user.id) {
    return reply.code(404).send({ error: 'Planet not found.' });
  }
  const occupied = db
    .prepare('SELECT id FROM planets WHERE galaxy = ? AND system = ? AND position = ?')
    .get(galaxy, system, position);
  if (occupied) return reply.code(409).send({ error: 'Target coordinates are already occupied.' });

  const activeFleet = db
    .prepare('SELECT id FROM fleet_missions WHERE origin_planet_id = ?')
    .get(planetId);
  if (activeFleet) {
    return reply.code(400).send({ error: 'Cannot relocate while fleets from this planet are in flight.' });
  }

  const { max: newTempMax } = getPlanetTempRange(position);
  db.prepare(
    'UPDATE planets SET galaxy = ?, system = ?, position = ?, temp_max = ? WHERE id = ?',
  ).run(galaxy, system, position, newTempMax, planetId);
  db.prepare('UPDATE moons SET galaxy = ?, system = ?, position = ? WHERE planet_id = ?').run(
    galaxy,
    system,
    position,
    planetId,
  );
  db.prepare('UPDATE users SET dark_matter = dark_matter - ? WHERE id = ?').run(DM_COST, user.id);
  return { ok: true, coords: { galaxy, system, position }, newTempMax };
});

fastify.delete('/api/planets/:id', async (req, reply) => {
  const user = requireUser(req);
  const planetId = Number((req.params as { id: string }).id);
  const planetCount = (
    db.prepare('SELECT COUNT(*) as c FROM planets WHERE user_id = ?').get(user.id) as { c: number }
  ).c;
  if (planetCount <= 1) {
    return reply.code(400).send({ error: 'You cannot abandon your last remaining planet.' });
  }
  const activeFleet = db
    .prepare('SELECT id FROM fleet_missions WHERE origin_planet_id = ?')
    .get(planetId);
  if (activeFleet) {
    return reply.code(400).send({ error: 'Recall or wait for fleets from this planet before abandoning.' });
  }
  const res = db
    .prepare('DELETE FROM planets WHERE id = ? AND user_id = ?')
    .run(planetId, user.id);
  if (res.changes === 0) return reply.code(404).send({ error: 'Planet not found.' });
  recalculateHighscores();
  return { ok: true };
});

// ===================== GALAXY =====================
fastify.get('/api/galaxy', async (req) => {
  requireUser(req);
  const settings = getUniverseSettings();
  const query = req.query as { galaxy?: string; system?: string };
  const galaxy = Math.max(1, Math.min(settings.galaxies, Number(query.galaxy) || 1));
  const system = Math.max(1, Math.min(settings.systems, Number(query.system) || 1));

  const rows = db
    .prepare(
      `SELECT p.id, p.name, p.position, p.user_id, u.username, u.is_bot, u.bot_personality, u.score_total
       FROM planets p JOIN users u ON u.id = p.user_id
       WHERE p.galaxy = ? AND p.system = ?`,
    )
    .all(galaxy, system) as {
      id: number;
      name: string;
      position: number;
      user_id: number;
      username: string;
      is_bot: number;
      bot_personality: string | null;
      score_total: number;
    }[];

  const debrisRows = db
    .prepare('SELECT position, metal, crystal FROM debris_fields WHERE galaxy = ? AND system = ?')
    .all(galaxy, system) as { position: number; metal: number; crystal: number }[];

  const moonRows = db
    .prepare('SELECT position, name, diameter FROM moons WHERE galaxy = ? AND system = ?')
    .all(galaxy, system) as { position: number; name: string; diameter: number }[];

  const byPos = new Map(rows.map((r) => [r.position, r]));
  const debrisByPos = new Map(debrisRows.map((d) => [d.position, d]));
  const moonByPos = new Map(moonRows.map((m) => [m.position, m]));

  const slots = [];
  for (let pos = 1; pos <= 15; pos++) {
    const p = byPos.get(pos);
    const d = debrisByPos.get(pos);
    const mn = moonByPos.get(pos);
    slots.push({
      position: pos,
      planet: p
        ? {
          id: p.id,
          name: p.name,
          userId: p.user_id,
          username: p.username,
          isBot: p.is_bot === 1,
          botPersonality: p.bot_personality,
          score: p.score_total,
        }
        : null,
      moon: mn ? { name: mn.name, diameter: mn.diameter } : null,
      debris: d ? { metal: Math.floor(d.metal), crystal: Math.floor(d.crystal) } : null,
    });
  }
  return { galaxy, system, maxGalaxies: settings.galaxies, maxSystems: settings.systems, slots };
});

// ===================== FLEET DISPATCH =====================
fastify.post('/api/fleets/dispatch', async (req, reply) => {
  const user = requireUser(req);
  const body = req.body as {
    originPlanetId: number;
    target: Coordinates;
    missionType: MissionType;
    ships: UnitCounts;
    cargo?: Resources;
    speedPercent?: number;
    unionId?: number;
    unionName?: string;
    holdSeconds?: number;
  };

  const now = Date.now();
  const origin = syncPlanetResources(body.originPlanetId, now);
  if (!origin || origin.user_id !== user.id) {
    return reply.code(404).send({ error: 'Origin planet not found.' });
  }

  const techs: TechLevels = JSON.parse(user.techs_json);
  const activeFleets = (
    db.prepare('SELECT COUNT(*) as c FROM fleet_missions WHERE user_id = ?').get(user.id) as {
      c: number;
    }
  ).c;
  const charClass = (user.character_class ?? 'none') as CharacterClassId;
  const maxSlots = getMaxFleetSlots(techs.computer_technology ?? 0, charClass);
  if (activeFleets >= maxSlots) {
    return reply.code(400).send({ error: `Max fleet slots (${maxSlots}) reached. Upgrade Computer Tech.` });
  }

  const planetShips: UnitCounts = JSON.parse(origin.ships_json);
  const cleanShips: UnitCounts = {};
  let totalShips = 0;
  for (const [id, rawCount] of Object.entries(body.ships ?? {})) {
    const cnt = Math.floor(Number(rawCount) || 0);
    if (cnt <= 0) continue;
    if (id === 'solar_satellite' || id === 'crawler') continue;
    if ((planetShips[id] ?? 0) < cnt) {
      return reply.code(400).send({ error: `Not enough ${id} on planet.` });
    }
    cleanShips[id] = cnt;
    totalShips += cnt;
  }
  if (totalShips <= 0) {
    return reply.code(400).send({ error: 'Select at least one ship.' });
  }

  const settings = getUniverseSettings();
  if (
    body.missionType === 'attack' ||
    body.missionType === 'acs_attack' ||
    body.missionType === 'moon_destruction' ||
    body.missionType === 'espionage'
  ) {
    const targetP = db
      .prepare(
        `SELECT u.id, u.is_bot, u.score_total FROM planets p JOIN users u ON u.id = p.user_id
         WHERE p.galaxy = ? AND p.system = ? AND p.position = ?`,
      )
      .get(body.target.galaxy, body.target.system, body.target.position) as
      | { id: number; is_bot: number; score_total: number }
      | undefined;
    if (
      targetP &&
      targetP.id !== user.id &&
      targetP.is_bot === 0 &&
      targetP.score_total < settings.newbieProtectionPoints
    ) {
      return reply.code(403).send({
        error: `Target commander is under Beginner Protection (< ${settings.newbieProtectionPoints} pts).`,
      });
    }
  }

  if (body.missionType === 'moon_destruction') {
    if ((cleanShips.deathstar ?? 0) < 1) {
      return reply.code(400).send({ error: 'Moon Destruction requires at least 1 Deathstar.' });
    }
    const targetMoon = db
      .prepare('SELECT id FROM moons WHERE galaxy = ? AND system = ? AND position = ?')
      .get(body.target.galaxy, body.target.system, body.target.position);
    if (!targetMoon) {
      return reply.code(400).send({ error: 'No Moon exists at the target coordinates.' });
    }
  }

  if (body.missionType === 'acs_defend') {
    const targetP = db
      .prepare('SELECT user_id FROM planets WHERE galaxy = ? AND system = ? AND position = ?')
      .get(body.target.galaxy, body.target.system, body.target.position) as { user_id: number } | undefined;
    if (!targetP) {
      return reply.code(400).send({ error: 'No planet at target coordinates to defend.' });
    }
    if (targetP.user_id !== user.id) {
      const myAlly = db
        .prepare('SELECT alliance_id FROM alliance_members WHERE user_id = ?')
        .get(user.id) as { alliance_id: number } | undefined;
      const theirAlly = db
        .prepare('SELECT alliance_id FROM alliance_members WHERE user_id = ?')
        .get(targetP.user_id) as { alliance_id: number } | undefined;
      if (!myAlly || !theirAlly || myAlly.alliance_id !== theirAlly.alliance_id) {
        return reply.code(403).send({ error: 'ACS Defend can only target your own or an Alliance member\'s planet.' });
      }
    }
  }
  const originCoords: Coordinates = {
    galaxy: origin.galaxy,
    system: origin.system,
    position: origin.position,
  };
  const originBuildings: BuildingLevels = JSON.parse(origin.buildings_json);
  const flight = calculateFleetFlight(
    originCoords,
    body.target,
    cleanShips,
    techs,
    settings.fleetSpeed,
    body.speedPercent ?? 100,
    charClass,
    originBuildings.quantum_fuel_refinery ?? 0,
  );

  const cargo: Resources = {
    metal: Math.max(0, Math.floor(body.cargo?.metal ?? 0)),
    crystal: Math.max(0, Math.floor(body.cargo?.crystal ?? 0)),
    deuterium: Math.max(0, Math.floor(body.cargo?.deuterium ?? 0)),
  };

  if (cargo.metal + cargo.crystal + cargo.deuterium > flight.cargoCapacity) {
    return reply.code(400).send({ error: 'Cargo exceeds fleet capacity.' });
  }
  if (
    origin.metal < cargo.metal ||
    origin.crystal < cargo.crystal ||
    origin.deuterium < cargo.deuterium + flight.fuel
  ) {
    return reply.code(400).send({ error: `Insufficient resources or fuel (needs ${flight.fuel} Deuterium).` });
  }

  for (const [id, cnt] of Object.entries(cleanShips)) {
    planetShips[id] = (planetShips[id] ?? 0) - cnt;
    if (planetShips[id] <= 0) delete planetShips[id];
  }

  db.prepare('UPDATE planets SET metal = ?, crystal = ?, deuterium = ?, ships_json = ? WHERE id = ?').run(
    origin.metal - cargo.metal,
    origin.crystal - cargo.crystal,
    origin.deuterium - cargo.deuterium - flight.fuel,
    JSON.stringify(planetShips),
    origin.id,
  );

  let arrivesAt = now + flight.durationSeconds * 1000;
  let holdUntil = 0;
  let returnAt = arrivesAt + flight.durationSeconds * 1000;
  let unionId: number | null = null;

  if (body.missionType === 'acs_defend') {
    const targetP = db
      .prepare('SELECT buildings_json FROM planets WHERE galaxy = ? AND system = ? AND position = ?')
      .get(body.target.galaxy, body.target.system, body.target.position) as
      | { buildings_json: string }
      | undefined;
    const depotLvl = targetP ? ((JSON.parse(targetP.buildings_json) as BuildingLevels).alliance_depot ?? 0) : 0;
    const maxHoldSec = (4 + depotLvl) * 3600;
    const holdSec = Math.max(30, Math.min(maxHoldSec, Math.floor(body.holdSeconds ?? 120)));
    holdUntil = arrivesAt + holdSec * 1000;
    returnAt = holdUntil + flight.durationSeconds * 1000;
  } else if (body.missionType === 'acs_attack') {
    const myAlly = db
      .prepare('SELECT alliance_id FROM alliance_members WHERE user_id = ?')
      .get(user.id) as { alliance_id: number } | undefined;

    if (body.unionId) {
      const union = db
        .prepare('SELECT * FROM acs_unions WHERE id = ? AND arrives_at > ?')
        .get(body.unionId, now) as
        | { id: number; creator_user_id: number; alliance_id: number | null; target_coords_json: string; arrives_at: number }
        | undefined;
      if (!union) {
        return reply.code(404).send({ error: 'ACS Union not found or already arrived.' });
      }
      const allowed =
        union.creator_user_id === user.id ||
        (myAlly && union.alliance_id && myAlly.alliance_id === union.alliance_id);
      if (!allowed) {
        return reply.code(403).send({ error: 'You cannot join this ACS Union.' });
      }
      unionId = union.id;
      const remUnion = union.arrives_at - now;
      if (arrivesAt > union.arrives_at) {
        // Classic OGame: joining fleet can delay union by up to +30% of remaining time
        if (arrivesAt - union.arrives_at > Math.max(30000, remUnion * 0.3)) {
          return reply.code(400).send({
            error: 'Fleet is too slow to join this ACS Union (exceeds +30% arrival delay window).',
          });
        }
        const delta = arrivesAt - union.arrives_at;
        db.prepare('UPDATE acs_unions SET arrives_at = ? WHERE id = ?').run(arrivesAt, union.id);
        db.prepare(
          `UPDATE fleet_missions SET arrives_at = arrives_at + ?, return_at = return_at + ? WHERE union_id = ? AND status = 'outbound'`,
        ).run(delta, delta, union.id);
      } else {
        // Match the union's synchronized arrival time
        arrivesAt = union.arrives_at;
        returnAt = arrivesAt + flight.durationSeconds * 1000;
      }
    } else {
      const uName =
        (body.unionName ?? '').trim() ||
        `Strike [${body.target.galaxy}:${body.target.system}:${body.target.position}]`;
      const info = db
        .prepare(
          `INSERT INTO acs_unions (name, creator_user_id, alliance_id, target_coords_json, arrives_at, created_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        )
        .run(uName, user.id, myAlly?.alliance_id ?? null, JSON.stringify(body.target), arrivesAt, now);
      unionId = Number(info.lastInsertRowid);
    }
  }

  db.prepare(
    `INSERT INTO fleet_missions (user_id, origin_planet_id, origin_coords_json, target_coords_json, mission_type, ships_json, cargo_json, status, departed_at, arrives_at, return_at, union_id, hold_until)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'outbound', ?, ?, ?, ?, ?)`,
  ).run(
    user.id,
    origin.id,
    JSON.stringify(originCoords),
    JSON.stringify(body.target),
    body.missionType,
    JSON.stringify(cleanShips),
    JSON.stringify(cargo),
    now,
    arrivesAt,
    returnAt,
    unionId,
    holdUntil,
  );

  incrementContractProgress(user.id, 'fleet', 1);
  return { ok: true, arrivesAt, returnAt, fuel: flight.fuel, unionId };
});

fastify.get('/api/acs/unions', async (req) => {
  const user = requireUser(req);
  const now = Date.now();
  const myAlly = db
    .prepare('SELECT alliance_id FROM alliance_members WHERE user_id = ?')
    .get(user.id) as { alliance_id: number } | undefined;

  const unions = (
    myAlly
      ? db
        .prepare(
          `SELECT u.*, usr.username as creator_name FROM acs_unions u
             JOIN users usr ON usr.id = u.creator_user_id
             WHERE u.arrives_at > ? AND (u.creator_user_id = ? OR u.alliance_id = ?)
             ORDER BY u.arrives_at ASC`,
        )
        .all(now, user.id, myAlly.alliance_id)
      : db
        .prepare(
          `SELECT u.*, usr.username as creator_name FROM acs_unions u
             JOIN users usr ON usr.id = u.creator_user_id
             WHERE u.arrives_at > ? AND u.creator_user_id = ?
             ORDER BY u.arrives_at ASC`,
        )
        .all(now, user.id)
  ) as {
    id: number;
    name: string;
    creator_user_id: number;
    creator_name: string;
    target_coords_json: string;
    arrives_at: number;
  }[];

  return unions.map((u) => {
    const memberFleets = db
      .prepare(`SELECT ships_json FROM fleet_missions WHERE union_id = ? AND status = 'outbound'`)
      .all(u.id) as { ships_json: string }[];
    let totalShips = 0;
    for (const mf of memberFleets) {
      const s: UnitCounts = JSON.parse(mf.ships_json);
      totalShips += Object.values(s).reduce((a, b) => a + b, 0);
    }
    return {
      id: u.id,
      name: u.name,
      creatorName: u.creator_name,
      targetCoords: JSON.parse(u.target_coords_json) as Coordinates,
      arrivesAt: u.arrives_at,
      fleetCount: memberFleets.length,
      totalShips,
    };
  });
});

fastify.post('/api/fleets/:id/recall', async (req, reply) => {
  const user = requireUser(req);
  const fleetId = Number((req.params as { id: string }).id);
  const mission = db
    .prepare(`SELECT * FROM fleet_missions WHERE id = ? AND user_id = ? AND status IN ('outbound', 'holding')`)
    .get(fleetId, user.id) as { id: number; departed_at: number; arrives_at: number; status: string } | undefined;
  if (!mission) return reply.code(404).send({ error: 'Outbound or holding fleet not found.' });

  const now = Date.now();
  const elapsed =
    mission.status === 'holding'
      ? Math.max(2000, mission.arrives_at - mission.departed_at)
      : Math.max(2000, now - mission.departed_at);
  db.prepare(`UPDATE fleet_missions SET status = 'returning', return_at = ?, union_id = NULL WHERE id = ?`).run(
    now + elapsed,
    fleetId,
  );
  return { ok: true, returnAt: now + elapsed };
});

// ===================== ONE-CLICK EMERGENCY FLEET SAVE =====================
fastify.post('/api/planets/:id/emergency-fleet-save', async (req, reply) => {
  const user = requireUser(req);
  const planetId = Number((req.params as { id: string }).id);
  const now = Date.now();
  const origin = syncPlanetResources(planetId, now);
  if (!origin || origin.user_id !== user.id) {
    return reply.code(404).send({ error: 'Planet not found.' });
  }

  const techs: TechLevels = JSON.parse(user.techs_json);
  const charClass = (user.character_class ?? 'none') as CharacterClassId;
  const activeFleets = (
    db.prepare('SELECT COUNT(*) as c FROM fleet_missions WHERE user_id = ?').get(user.id) as { c: number }
  ).c;
  const maxSlots = getMaxFleetSlots(techs.computer_technology ?? 0, charClass);
  if (activeFleets >= maxSlots) {
    return reply.code(400).send({ error: `All fleet slots (${maxSlots}) are busy! Recall a fleet first.` });
  }

  const planetShips: UnitCounts = JSON.parse(origin.ships_json);
  const saveShips: UnitCounts = {};
  let totalShips = 0;
  for (const [id, cnt] of Object.entries(planetShips)) {
    if (id === 'solar_satellite' || id === 'crawler' || cnt <= 0) continue;
    saveShips[id] = cnt;
    totalShips += cnt;
  }
  if (totalShips <= 0) {
    return reply.code(400).send({ error: 'No flyable ships stationed on this planet to evacuate.' });
  }

  // Pick safest destination: another owned colony (Deploy) or Sector Slot 16 (Expedition)
  const otherColony = db
    .prepare('SELECT id, name, galaxy, system, position FROM planets WHERE user_id = ? AND id != ? ORDER BY id ASC LIMIT 1')
    .get(user.id, origin.id) as
    | { id: number; name: string; galaxy: number; system: number; position: number }
    | undefined;

  const target: Coordinates = otherColony
    ? { galaxy: otherColony.galaxy, system: otherColony.system, position: otherColony.position }
    : { galaxy: origin.galaxy, system: origin.system, position: 16 };
  const missionType: MissionType = otherColony ? 'deploy' : 'expedition';

  const settings = getUniverseSettings();
  const originCoords: Coordinates = {
    galaxy: origin.galaxy,
    system: origin.system,
    position: origin.position,
  };

  // Try 50% speed for lower fuel & safer flight window; fall back to 100% if needed
  let flight = calculateFleetFlight(originCoords, target, saveShips, techs, settings.fleetSpeed, 50, charClass);
  if (origin.deuterium < flight.fuel) {
    flight = calculateFleetFlight(originCoords, target, saveShips, techs, settings.fleetSpeed, 10, charClass);
  }
  if (origin.deuterium < flight.fuel) {
    return reply.code(400).send({
      error: `Not enough Deuterium for emergency launch (need ${flight.fuel} Deut).`,
    });
  }

  // Pack max resources into cargo capacity (Deuterium -> Crystal -> Metal)
  let remCap = flight.cargoCapacity;
  const availDeut = Math.max(0, Math.floor(origin.deuterium - flight.fuel));
  const loadD = Math.min(availDeut, remCap);
  remCap -= loadD;
  const loadC = Math.min(Math.floor(origin.crystal), remCap);
  remCap -= loadC;
  const loadM = Math.min(Math.floor(origin.metal), remCap);

  const cargo: Resources = { metal: loadM, crystal: loadC, deuterium: loadD };
  const remainingShips: UnitCounts = {};
  if ((planetShips.solar_satellite ?? 0) > 0) {
    remainingShips.solar_satellite = planetShips.solar_satellite;
  }
  if ((planetShips.crawler ?? 0) > 0) {
    remainingShips.crawler = planetShips.crawler;
  }

  db.prepare('UPDATE planets SET metal = ?, crystal = ?, deuterium = ?, ships_json = ? WHERE id = ?').run(
    Math.max(0, origin.metal - loadM),
    Math.max(0, origin.crystal - loadC),
    Math.max(0, origin.deuterium - loadD - flight.fuel),
    JSON.stringify(remainingShips),
    origin.id,
  );

  const arrivesAt = now + flight.durationSeconds * 1000;
  const returnAt = arrivesAt + flight.durationSeconds * 1000;
  db.prepare(
    `INSERT INTO fleet_missions (user_id, origin_planet_id, origin_coords_json, target_coords_json, mission_type, ships_json, cargo_json, status, departed_at, arrives_at, return_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 'outbound', ?, ?, ?)`,
  ).run(
    user.id,
    origin.id,
    JSON.stringify(originCoords),
    JSON.stringify(target),
    missionType,
    JSON.stringify(saveShips),
    JSON.stringify(cargo),
    now,
    arrivesAt,
    returnAt,
  );

  notifyUser(user.id, 'state:update');
  return {
    ok: true,
    shipsSaved: totalShips,
    cargoSaved: cargo,
    missionType,
    destination: otherColony ? `${otherColony.name} [${target.galaxy}:${target.system}:${target.position}]` : `[${target.galaxy}:${target.system}:16]`,
    arrivesAt,
  };
});

// ===================== MESSAGES, HIGHSCORES, CHAT, SIMULATOR =====================
fastify.get('/api/messages', async (req) => {
  const user = requireUser(req);
  const rows = db
    .prepare('SELECT * FROM messages WHERE user_id = ? ORDER BY created_at DESC LIMIT 80')
    .all(user.id) as {
      id: number;
      category: string;
      subject: string;
      body: string;
      payload_json: string | null;
      is_read: number;
      created_at: number;
    }[];
  return rows.map((r) => ({
    id: r.id,
    category: r.category,
    subject: r.subject,
    body: r.body,
    payload: r.payload_json ? JSON.parse(r.payload_json) : null,
    isRead: r.is_read === 1,
    createdAt: r.created_at,
  }));
});

fastify.post('/api/messages/mark-read', async (req) => {
  const user = requireUser(req);
  db.prepare('UPDATE messages SET is_read = 1 WHERE user_id = ?').run(user.id);
  return { ok: true };
});

fastify.delete('/api/messages/:id', async (req) => {
  const user = requireUser(req);
  const id = Number((req.params as { id: string }).id);
  db.prepare('DELETE FROM messages WHERE id = ? AND user_id = ?').run(id, user.id);
  return { ok: true };
});

fastify.get('/api/highscores', async (req) => {
  requireUser(req);
  recalculateHighscores();
  const rows = db
    .prepare(
      `SELECT id, username, is_bot, bot_personality, score_economy, score_research, score_military, score_total
       FROM users ORDER BY score_total DESC`,
    )
    .all();
  return rows;
});

fastify.get('/api/chat', async (req) => {
  requireUser(req);
  return db.prepare('SELECT * FROM chat_messages ORDER BY id DESC LIMIT 50').all().reverse();
});

fastify.post('/api/chat', async (req, reply) => {
  const user = requireUser(req);
  const body = ((req.body as { body?: string }).body ?? '').trim();
  if (!body || body.length > 400) {
    return reply.code(400).send({ error: 'Message must be 1-400 characters.' });
  }
  const now = Date.now();
  const res = db
    .prepare('INSERT INTO chat_messages (user_id, username, body, created_at) VALUES (?, ?, ?, ?)')
    .run(user.id, user.username, body, now);
  const msg = { id: Number(res.lastInsertRowid), user_id: user.id, username: user.username, body, created_at: now };
  broadcastChat(msg);
  return msg;
});

fastify.post('/api/simulator', async (req) => {
  requireUser(req);
  const body = req.body as {
    attacker: { units: UnitCounts; weaponsTech: number; shieldingTech: number; armourTech: number };
    defender: { units: UnitCounts; weaponsTech: number; shieldingTech: number; armourTech: number };
    defenderResources?: Resources;
    iterations?: number;
  };
  const settings = getUniverseSettings();
  return simulateBattleBatch(body.attacker, body.defender, body.iterations ?? 25, {
    defenderResources: body.defenderResources,
    debrisRatio: settings.debrisRatio,
    defenseRepairRate: settings.defenseRepairRate,
  });
});

// ===================== MOONS (LUNAR BASE, PHALANX, JUMP GATE) =====================
fastify.post('/api/moons/:id/upgrade', async (req, reply) => {
  const user = requireUser(req);
  const moonId = Number((req.params as { id: string }).id);
  const { objectId } = req.body as { objectId: string };
  if (!['lunar_base', 'sensor_phalanx', 'jump_gate'].includes(objectId)) {
    return reply.code(400).send({ error: 'Only Lunar Base, Sensor Phalanx, and Jump Gate can be built on Moons.' });
  }
  const moon = db.prepare('SELECT * FROM moons WHERE id = ? AND user_id = ?').get(moonId, user.id) as
    | { id: number; planet_id: number; max_fields: number; buildings_json: string }
    | undefined;
  if (!moon) return reply.code(404).send({ error: 'Moon not found.' });

  const planet = syncPlanetResources(moon.planet_id, Date.now());
  if (!planet) return reply.code(404).send({ error: 'Parent planet not found.' });

  const mBuildings: BuildingLevels = JSON.parse(moon.buildings_json);
  const techs: TechLevels = JSON.parse(user.techs_json);
  const reqCheck = checkRequirements(objectId, mBuildings, techs);
  if (!reqCheck.met) {
    return reply.code(400).send({ error: 'Requirements not met.', missing: reqCheck.missing });
  }

  const usedFields = (mBuildings.sensor_phalanx ?? 0) + (mBuildings.jump_gate ?? 0);
  if (objectId !== 'lunar_base' && usedFields >= moon.max_fields) {
    return reply.code(400).send({ error: 'No free moon fields left. Upgrade Lunar Base first.' });
  }

  const nextLevel = (mBuildings[objectId] ?? 0) + 1;
  const cost = getUpgradeCost(objectId, nextLevel);
  if (planet.metal < cost.metal || planet.crystal < cost.crystal || planet.deuterium < cost.deuterium) {
    return reply.code(400).send({ error: 'Insufficient resources on parent planet.' });
  }

  db.prepare('UPDATE planets SET metal = ?, crystal = ?, deuterium = ? WHERE id = ?').run(
    planet.metal - cost.metal,
    planet.crystal - cost.crystal,
    planet.deuterium - cost.deuterium,
    planet.id,
  );
  mBuildings[objectId] = nextLevel;
  const nextMaxFields = objectId === 'lunar_base' ? moon.max_fields + 3 : moon.max_fields;
  db.prepare('UPDATE moons SET buildings_json = ?, max_fields = ? WHERE id = ?').run(
    JSON.stringify(mBuildings),
    nextMaxFields,
    moon.id,
  );
  recalculateHighscores();
  return { ok: true, level: nextLevel };
});

fastify.post('/api/moons/:id/phalanx', async (req, reply) => {
  const user = requireUser(req);
  const moonId = Number((req.params as { id: string }).id);
  const { galaxy, system, position } = req.body as Coordinates;
  const moon = db.prepare('SELECT * FROM moons WHERE id = ? AND user_id = ?').get(moonId, user.id) as
    | { id: number; planet_id: number; galaxy: number; system: number; buildings_json: string }
    | undefined;
  if (!moon) return reply.code(404).send({ error: 'Moon not found.' });

  const b: BuildingLevels = JSON.parse(moon.buildings_json);
  const phalanxLvl = b.sensor_phalanx ?? 0;
  if (phalanxLvl < 1) return reply.code(400).send({ error: 'Build Sensor Phalanx Lv.1 first.' });

  const range = phalanxLvl * phalanxLvl - 1;
  if (galaxy !== moon.galaxy || Math.abs(system - moon.system) > range) {
    return reply.code(400).send({ error: `Target out of Sensor Phalanx range (±${range} systems in Galaxy ${moon.galaxy}).` });
  }

  const planet = syncPlanetResources(moon.planet_id, Date.now());
  if (!planet || planet.deuterium < 5000) {
    return reply.code(400).send({ error: 'Sensor Phalanx scan requires 5,000 Deuterium on parent planet.' });
  }
  db.prepare('UPDATE planets SET deuterium = ? WHERE id = ?').run(planet.deuterium - 5000, planet.id);

  const allFleets = db
    .prepare(`SELECT fm.*, u.username FROM fleet_missions fm JOIN users u ON u.id = fm.user_id`)
    .all() as (Record<string, unknown> & { origin_coords_json: string; target_coords_json: string; ships_json: string })[];

  const detected = allFleets
    .filter((f) => {
      const o: Coordinates = JSON.parse(f.origin_coords_json);
      const t: Coordinates = JSON.parse(f.target_coords_json);
      return (
        (o.galaxy === galaxy && o.system === system && o.position === position) ||
        (t.galaxy === galaxy && t.system === system && t.position === position)
      );
    })
    .map((f) => ({
      id: f.id,
      owner: f.username,
      missionType: f.mission_type,
      status: f.status,
      originCoords: JSON.parse(f.origin_coords_json),
      targetCoords: JSON.parse(f.target_coords_json),
      ships: JSON.parse(f.ships_json),
      arrivesAt: f.arrives_at,
      returnAt: f.return_at,
    }));

  return { ok: true, scanned: { galaxy, system, position }, detected };
});

fastify.post('/api/moons/:id/jump', async (req, reply) => {
  const user = requireUser(req);
  const sourceMoonId = Number((req.params as { id: string }).id);
  const { targetMoonId, ships } = req.body as { targetMoonId: number; ships: UnitCounts };
  const srcMoon = db.prepare('SELECT * FROM moons WHERE id = ? AND user_id = ?').get(sourceMoonId, user.id) as
    | { id: number; planet_id: number; buildings_json: string; last_jump_at: number }
    | undefined;
  const dstMoon = db.prepare('SELECT * FROM moons WHERE id = ? AND user_id = ?').get(targetMoonId, user.id) as
    | { id: number; planet_id: number; buildings_json: string }
    | undefined;
  if (!srcMoon || !dstMoon || srcMoon.id === dstMoon.id) {
    return reply.code(400).send({ error: 'Select two different moons you own.' });
  }
  const srcB: BuildingLevels = JSON.parse(srcMoon.buildings_json);
  const dstB: BuildingLevels = JSON.parse(dstMoon.buildings_json);
  if ((srcB.jump_gate ?? 0) < 1 || (dstB.jump_gate ?? 0) < 1) {
    return reply.code(400).send({ error: 'Both moons require Jump Gate Lv.1.' });
  }
  const cooldownMs = 15 * 60 * 1000;
  const now = Date.now();
  if (now - srcMoon.last_jump_at < cooldownMs) {
    const waitSec = Math.ceil((cooldownMs - (now - srcMoon.last_jump_at)) / 1000);
    return reply.code(429).send({ error: `Jump Gate recharging (${waitSec}s remaining).` });
  }

  const srcPlanet = db.prepare('SELECT id, ships_json FROM planets WHERE id = ?').get(srcMoon.planet_id) as { id: number; ships_json: string };
  const dstPlanet = db.prepare('SELECT id, ships_json FROM planets WHERE id = ?').get(dstMoon.planet_id) as { id: number; ships_json: string };
  const srcShips: UnitCounts = JSON.parse(srcPlanet.ships_json);
  const dstShips: UnitCounts = JSON.parse(dstPlanet.ships_json);
  let moved = 0;
  for (const [id, raw] of Object.entries(ships ?? {})) {
    const cnt = Math.floor(Number(raw) || 0);
    if (cnt <= 0 || id === 'solar_satellite') continue;
    if ((srcShips[id] ?? 0) < cnt) return reply.code(400).send({ error: `Not enough ${id}.` });
    srcShips[id] -= cnt;
    if (srcShips[id] <= 0) delete srcShips[id];
    dstShips[id] = (dstShips[id] ?? 0) + cnt;
    moved += cnt;
  }
  if (moved <= 0) return reply.code(400).send({ error: 'Select at least one ship to teleport.' });

  db.prepare('UPDATE planets SET ships_json = ? WHERE id = ?').run(JSON.stringify(srcShips), srcPlanet.id);
  db.prepare('UPDATE planets SET ships_json = ? WHERE id = ?').run(JSON.stringify(dstShips), dstPlanet.id);
  db.prepare('UPDATE moons SET last_jump_at = ? WHERE id = ?').run(now, srcMoon.id);
  return { ok: true, moved };
});

// ===================== ALLIANCES =====================
fastify.get('/api/alliances', async (req) => {
  const user = requireUser(req);
  const list = db
    .prepare(
      `SELECT a.*, COUNT(am.user_id) as member_count, COALESCE(SUM(u.score_total), 0) as total_score
       FROM alliances a
       LEFT JOIN alliance_members am ON am.alliance_id = a.id
       LEFT JOIN users u ON u.id = am.user_id
       GROUP BY a.id ORDER BY total_score DESC`,
    )
    .all();

  const myMember = db
    .prepare('SELECT alliance_id, role FROM alliance_members WHERE user_id = ?')
    .get(user.id) as { alliance_id: number; role: string } | undefined;

  let myAlliance = null;
  if (myMember) {
    const alliance = db.prepare('SELECT * FROM alliances WHERE id = ?').get(myMember.alliance_id);
    const members = db
      .prepare(
        `SELECT u.id, u.username, am.role, u.score_total FROM alliance_members am
         JOIN users u ON u.id = am.user_id WHERE am.alliance_id = ? ORDER BY u.score_total DESC`,
      )
      .all(myMember.alliance_id);
    const chat = db
      .prepare('SELECT * FROM alliance_chat WHERE alliance_id = ? ORDER BY id DESC LIMIT 40')
      .all(myMember.alliance_id)
      .reverse();
    myAlliance = { ...(alliance as Record<string, unknown>), myRole: myMember.role, members, chat };
  }
  return { alliances: list, myAlliance };
});

fastify.post('/api/alliances', async (req, reply) => {
  const user = requireUser(req);
  const { tag, name, description } = req.body as { tag?: string; name?: string; description?: string };
  const cleanTag = (tag ?? '').trim().toUpperCase();
  const cleanName = (name ?? '').trim();
  if (cleanTag.length < 2 || cleanTag.length > 8) return reply.code(400).send({ error: 'Tag must be 2-8 characters.' });
  if (cleanName.length < 3 || cleanName.length > 30) return reply.code(400).send({ error: 'Name must be 3-30 characters.' });

  const existingMember = db.prepare('SELECT alliance_id FROM alliance_members WHERE user_id = ?').get(user.id);
  if (existingMember) return reply.code(400).send({ error: 'Leave your current alliance first.' });

  try {
    const now = Date.now();
    const res = db
      .prepare('INSERT INTO alliances (tag, name, founder_id, description, created_at) VALUES (?, ?, ?, ?, ?)')
      .run(cleanTag, cleanName, user.id, (description ?? '').trim(), now);
    const allianceId = Number(res.lastInsertRowid);
    db.prepare('INSERT INTO alliance_members (alliance_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(
      allianceId,
      user.id,
      'founder',
      now,
    );
    return { ok: true, id: allianceId };
  } catch {
    return reply.code(409).send({ error: 'Alliance tag or name already exists.' });
  }
});

fastify.post('/api/alliances/:id/join', async (req, reply) => {
  const user = requireUser(req);
  const allianceId = Number((req.params as { id: string }).id);
  const exists = db.prepare('SELECT id FROM alliances WHERE id = ?').get(allianceId);
  if (!exists) return reply.code(404).send({ error: 'Alliance not found.' });
  const inAny = db.prepare('SELECT alliance_id FROM alliance_members WHERE user_id = ?').get(user.id);
  if (inAny) return reply.code(400).send({ error: 'Already in an alliance.' });
  db.prepare('INSERT INTO alliance_members (alliance_id, user_id, role, joined_at) VALUES (?, ?, ?, ?)').run(
    allianceId,
    user.id,
    'member',
    Date.now(),
  );
  return { ok: true };
});

fastify.post('/api/alliances/leave', async (req) => {
  const user = requireUser(req);
  const mem = db.prepare('SELECT alliance_id, role FROM alliance_members WHERE user_id = ?').get(user.id) as
    | { alliance_id: number; role: string }
    | undefined;
  if (!mem) return { ok: true };
  db.prepare('DELETE FROM alliance_members WHERE user_id = ?').run(user.id);
  const leftCount = (
    db.prepare('SELECT COUNT(*) as c FROM alliance_members WHERE alliance_id = ?').get(mem.alliance_id) as { c: number }
  ).c;
  if (leftCount === 0) {
    db.prepare('DELETE FROM alliances WHERE id = ?').run(mem.alliance_id);
  }
  return { ok: true };
});

fastify.post('/api/alliances/chat', async (req, reply) => {
  const user = requireUser(req);
  const mem = db.prepare('SELECT alliance_id FROM alliance_members WHERE user_id = ?').get(user.id) as
    | { alliance_id: number }
    | undefined;
  if (!mem) return reply.code(400).send({ error: 'Not in an alliance.' });
  const body = ((req.body as { body?: string }).body ?? '').trim();
  if (!body || body.length > 400) return reply.code(400).send({ error: 'Invalid message.' });
  const now = Date.now();
  const res = db
    .prepare('INSERT INTO alliance_chat (alliance_id, user_id, username, body, created_at) VALUES (?, ?, ?, ?, ?)')
    .run(mem.alliance_id, user.id, user.username, body, now);
  const msg = {
    id: Number(res.lastInsertRowid),
    alliance_id: mem.alliance_id,
    user_id: user.id,
    username: user.username,
    body,
    created_at: now,
  };
  const memberIds = db
    .prepare('SELECT user_id FROM alliance_members WHERE alliance_id = ?')
    .all(mem.alliance_id) as { user_id: number }[];
  for (const m of memberIds) {
    notifyUser(m.user_id, 'alliance_chat:new', msg);
  }
  return msg;
});

// ===================== MERCHANT (DARK MATTER TRADER) =====================
fastify.post('/api/merchant/trade', async (req, reply) => {
  const user = requireUser(req);
  const { planetId, sellResource, buyResource, sellAmount } = req.body as {
    planetId: number;
    sellResource: 'metal' | 'crystal' | 'deuterium';
    buyResource: 'metal' | 'crystal' | 'deuterium';
    sellAmount: number;
  };
  const DM_FEE = 500;
  if (sellResource === buyResource) return reply.code(400).send({ error: 'Pick two different resources.' });
  const amt = Math.floor(Number(sellAmount) || 0);
  if (amt < 100) return reply.code(400).send({ error: 'Minimum trade amount is 100.' });
  if (user.dark_matter < DM_FEE) {
    return reply.code(400).send({ error: `Merchant requires ${DM_FEE} Dark Matter (earned from Expeditions).` });
  }

  const planet = syncPlanetResources(planetId, Date.now());
  if (!planet || planet.user_id !== user.id) return reply.code(404).send({ error: 'Planet not found.' });
  if (planet[sellResource] < amt) return reply.code(400).send({ error: `Insufficient ${sellResource} on planet.` });

  // Classic 3:2:1 OGame ratio
  const values = { metal: 1, crystal: 1.5, deuterium: 3 };
  const received = Math.floor((amt * values[sellResource]) / values[buyResource]);

  const next = { metal: planet.metal, crystal: planet.crystal, deuterium: planet.deuterium };
  next[sellResource] -= amt;
  next[buyResource] += received;

  db.prepare('UPDATE planets SET metal = ?, crystal = ?, deuterium = ? WHERE id = ?').run(
    next.metal,
    next.crystal,
    next.deuterium,
    planet.id,
  );
  db.prepare('UPDATE users SET dark_matter = dark_matter - ? WHERE id = ?').run(DM_FEE, user.id);
  return { ok: true, sold: amt, received, dmFee: DM_FEE };
});

// ===================== FLEET TEMPLATES =====================
fastify.post('/api/fleet-templates', async (req, reply) => {
  const user = requireUser(req);
  const { name, ships } = req.body as { name?: string; ships?: UnitCounts };
  const cleanName = (name ?? '').trim();
  if (cleanName.length < 2 || cleanName.length > 24) {
    return reply.code(400).send({ error: 'Template name must be 2-24 characters.' });
  }
  const cleanShips: UnitCounts = {};
  for (const [k, v] of Object.entries(ships ?? {})) {
    const n = Math.floor(Number(v) || 0);
    if (n > 0) cleanShips[k] = n;
  }
  if (Object.keys(cleanShips).length === 0) {
    return reply.code(400).send({ error: 'Select at least one ship.' });
  }
  const res = db
    .prepare('INSERT INTO fleet_templates (user_id, name, ships_json, created_at) VALUES (?, ?, ?, ?)')
    .run(user.id, cleanName, JSON.stringify(cleanShips), Date.now());
  return { ok: true, id: Number(res.lastInsertRowid) };
});

fastify.delete('/api/fleet-templates/:id', async (req) => {
  const user = requireUser(req);
  db.prepare('DELETE FROM fleet_templates WHERE id = ? AND user_id = ?').run(
    Number((req.params as { id: string }).id),
    user.id,
  );
  return { ok: true };
});

// ===================== MISSILE STRIKE =====================
fastify.post('/api/missiles/launch', async (req, reply) => {
  const user = requireUser(req);
  const { originPlanetId, target, count, primaryTarget } = req.body as {
    originPlanetId: number;
    target: Coordinates;
    count: number;
    primaryTarget?: string;
  };
  const qty = Math.floor(Number(count) || 0);
  if (qty < 1) return reply.code(400).send({ error: 'Launch at least 1 Interplanetary Missile.' });

  const origin = syncPlanetResources(originPlanetId, Date.now());
  if (!origin || origin.user_id !== user.id) return reply.code(404).send({ error: 'Origin planet not found.' });

  const techs: TechLevels = JSON.parse(user.techs_json);
  const range = Math.max(0, (techs.impulse_drive ?? 0) * 5 - 1);
  if (target.galaxy !== origin.galaxy || Math.abs(target.system - origin.system) > range) {
    return reply.code(400).send({ error: `Target out of IPM range (±${range} systems, requires Impulse Drive).` });
  }

  const originDefs: UnitCounts = JSON.parse(origin.defenses_json);
  if ((originDefs.interplanetary_missile ?? 0) < qty) {
    return reply.code(400).send({ error: 'Not enough Interplanetary Missiles in Missile Silo.' });
  }

  const targetPlanet = db
    .prepare('SELECT * FROM planets WHERE galaxy = ? AND system = ? AND position = ?')
    .get(target.galaxy, target.system, target.position) as PlanetRow | undefined;
  if (!targetPlanet) return reply.code(404).send({ error: 'No planet at target coordinates.' });

  const settings = getUniverseSettings();
  const defender = db.prepare('SELECT * FROM users WHERE id = ?').get(targetPlanet.user_id) as UserRow;
  if (defender.id !== user.id && defender.is_bot === 0 && defender.score_total < settings.newbieProtectionPoints) {
    return reply.code(403).send({ error: 'Target is under Beginner Protection.' });
  }

  // Deduct launched IPMs
  originDefs.interplanetary_missile -= qty;
  if (originDefs.interplanetary_missile <= 0) delete originDefs.interplanetary_missile;
  db.prepare('UPDATE planets SET defenses_json = ? WHERE id = ?').run(JSON.stringify(originDefs), origin.id);

  const defUnits: UnitCounts = JSON.parse(targetPlanet.defenses_json);
  const abms = defUnits.anti_ballistic_missile ?? 0;
  const intercepted = Math.min(qty, abms);
  const survivingIpms = qty - intercepted;

  if (intercepted > 0) {
    defUnits.anti_ballistic_missile = abms - intercepted;
    if (defUnits.anti_ballistic_missile <= 0) delete defUnits.anti_ballistic_missile;
  }

  const defTechs: TechLevels = JSON.parse(defender.techs_json);
  let remainingDamage = survivingIpms * 12000 * (1 + 0.1 * (techs.weapon_technology ?? 0));
  const armourMult = 1 + 0.1 * (defTechs.armor_technology ?? 0);
  const destroyed: UnitCounts = {};

  const defenseOrder = [
    ...(primaryTarget ? [primaryTarget] : []),
    'plasma_turret',
    'gauss_cannon',
    'heavy_laser',
    'ion_cannon',
    'light_laser',
    'rocket_launcher',
    'large_shield_dome',
    'small_shield_dome',
  ];

  for (const defId of new Set(defenseOrder)) {
    const owned = defUnits[defId] ?? 0;
    if (owned <= 0 || remainingDamage <= 0) continue;
    const obj = GAME_OBJECTS_BY_ID[defId];
    if (!obj?.combat) continue;
    const unitHp = (obj.combat.hull / 10) * armourMult;
    const killed = Math.min(owned, Math.floor(remainingDamage / Math.max(1, unitHp)));
    if (killed > 0) {
      defUnits[defId] = owned - killed;
      if (defUnits[defId] <= 0) delete defUnits[defId];
      destroyed[defId] = killed;
      remainingDamage -= killed * unitHp;
    }
  }

  db.prepare('UPDATE planets SET defenses_json = ? WHERE id = ?').run(
    JSON.stringify(defUnits),
    targetPlanet.id,
  );
  recalculateHighscores();

  const summaryDestroyed =
    Object.entries(destroyed)
      .map(([k, v]) => `${v}× ${GAME_OBJECTS_BY_ID[k]?.name ?? k}`)
      .join(', ') || 'None';
  const coordStr = `[${target.galaxy}:${target.system}:${target.position}]`;
  sendMessage(
    user.id,
    'combat',
    `Missile Strike Report: ${targetPlanet.name} ${coordStr}`,
    `Launched ${qty} IPMs. Intercepted by ABMs: ${intercepted}. Defenses destroyed: ${summaryDestroyed}.`,
  );
  if (defender.id !== user.id) {
    sendMessage(
      defender.id,
      'combat',
      `Missile Attack at ${targetPlanet.name} ${coordStr}`,
      `${user.username} launched ${qty} IPMs. Your ABMs intercepted ${intercepted}. Defenses lost: ${summaryDestroyed}.`,
    );
    notifyUser(defender.id, 'state:update');
  }
  return { ok: true, intercepted, survivingIpms, destroyed };
});

// ===================== CHARACTER CLASSES & WRECK FIELDS =====================
fastify.post('/api/character-class', async (req, reply) => {
  const user = requireUser(req);
  const { characterClass } = req.body as { characterClass?: string };
  if (!['collector', 'general', 'discoverer'].includes(characterClass ?? '')) {
    return reply.code(400).send({ error: 'Choose collector, general, or discoverer.' });
  }
  const current = user.character_class ?? 'none';
  if (current === characterClass) {
    return { ok: true, characterClass };
  }
  const SWITCH_COST = current === 'none' ? 0 : 1000;
  if (user.dark_matter < SWITCH_COST) {
    return reply
      .code(400)
      .send({ error: `Switching Character Class requires ${SWITCH_COST} Dark Matter.` });
  }
  db.prepare('UPDATE users SET character_class = ?, dark_matter = dark_matter - ? WHERE id = ?').run(
    characterClass,
    SWITCH_COST,
    user.id,
  );
  return { ok: true, characterClass, dmCost: SWITCH_COST };
});

fastify.post('/api/planets/:id/wreck-field/repair', async (req, reply) => {
  const user = requireUser(req);
  const planetId = Number((req.params as { id: string }).id);
  const wf = db
    .prepare(`SELECT * FROM wreck_fields WHERE planet_id = ? AND user_id = ? AND status = 'active'`)
    .get(planetId, user.id) as { ships_json: string } | undefined;
  if (!wf) return reply.code(404).send({ error: 'No active wreck field on this planet.' });

  const ships: UnitCounts = JSON.parse(wf.ships_json);
  const totalCount = Object.values(ships).reduce((a, b) => a + b, 0);
  const settings = getUniverseSettings();
  const durSec = Math.max(15, Math.min(300, Math.round((totalCount * 10) / Math.max(1, settings.economySpeed))));
  const now = Date.now();
  db.prepare(
    `UPDATE wreck_fields SET status = 'repairing', started_at = ?, completes_at = ? WHERE planet_id = ?`,
  ).run(now, now + durSec * 1000, planetId);
  return { ok: true, completesAt: now + durSec * 1000 };
});

fastify.post('/api/planets/:id/wreck-field/burn', async (req) => {
  const user = requireUser(req);
  const planetId = Number((req.params as { id: string }).id);
  db.prepare('DELETE FROM wreck_fields WHERE planet_id = ? AND user_id = ?').run(planetId, user.id);
  return { ok: true };
});

// ===================== NOTES, BOOKMARKS & UNIVERSE SEARCH =====================
fastify.get('/api/notes', async (req) => {
  const user = requireUser(req);
  return db
    .prepare('SELECT * FROM commander_notes WHERE user_id = ? ORDER BY updated_at DESC')
    .all(user.id);
});

fastify.post('/api/notes', async (req, reply) => {
  const user = requireUser(req);
  const { id, title, body, priority } = req.body as {
    id?: number;
    title?: string;
    body?: string;
    priority?: string;
  };
  const cleanTitle = (title ?? '').trim();
  const cleanBody = (body ?? '').trim();
  const cleanPrio = ['normal', 'important', 'urgent'].includes(priority ?? '')
    ? priority!
    : 'normal';
  if (!cleanTitle || cleanTitle.length > 80) {
    return reply.code(400).send({ error: 'Title must be 1-80 characters.' });
  }
  const now = Date.now();
  if (id) {
    db.prepare(
      'UPDATE commander_notes SET title = ?, body = ?, priority = ?, updated_at = ? WHERE id = ? AND user_id = ?',
    ).run(cleanTitle, cleanBody, cleanPrio, now, id, user.id);
    return { ok: true, id };
  }
  const res = db
    .prepare(
      'INSERT INTO commander_notes (user_id, title, body, priority, updated_at) VALUES (?, ?, ?, ?, ?)',
    )
    .run(user.id, cleanTitle, cleanBody, cleanPrio, now);
  return { ok: true, id: Number(res.lastInsertRowid) };
});

fastify.delete('/api/notes/:id', async (req) => {
  const user = requireUser(req);
  db.prepare('DELETE FROM commander_notes WHERE id = ? AND user_id = ?').run(
    Number((req.params as { id: string }).id),
    user.id,
  );
  return { ok: true };
});

fastify.get('/api/bookmarks', async (req) => {
  const user = requireUser(req);
  return db
    .prepare('SELECT * FROM target_bookmarks WHERE user_id = ? ORDER BY created_at DESC')
    .all(user.id);
});

fastify.post('/api/bookmarks', async (req, reply) => {
  const user = requireUser(req);
  const { label, galaxy, system, position, note } = req.body as {
    label?: string;
    galaxy: number;
    system: number;
    position: number;
    note?: string;
  };
  const cleanLabel = (label ?? '').trim() || `Target [${galaxy}:${system}:${position}]`;
  const res = db
    .prepare(
      `INSERT INTO target_bookmarks (user_id, label, galaxy, system, position, note, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    )
    .run(user.id, cleanLabel.slice(0, 48), galaxy, system, position, (note ?? '').trim().slice(0, 160), Date.now());
  return { ok: true, id: Number(res.lastInsertRowid) };
});

fastify.delete('/api/bookmarks/:id', async (req) => {
  const user = requireUser(req);
  db.prepare('DELETE FROM target_bookmarks WHERE id = ? AND user_id = ?').run(
    Number((req.params as { id: string }).id),
    user.id,
  );
  return { ok: true };
});

fastify.get('/api/search', async (req) => {
  requireUser(req);
  const q = (((req.query as { q?: string }).q ?? '').trim()).toLowerCase();
  if (!q) return { players: [], planets: [], alliances: [] };
  const like = `%${q}%`;

  const players = db
    .prepare(
      `SELECT u.id, u.username, u.is_bot, u.bot_personality, u.score_total,
              p.galaxy, p.system, p.position, p.name as planet_name
       FROM users u
       LEFT JOIN planets p ON p.user_id = u.id
       WHERE LOWER(u.username) LIKE ?
       GROUP BY u.id
       ORDER BY u.score_total DESC LIMIT 20`,
    )
    .all(like);

  const planets = db
    .prepare(
      `SELECT p.id, p.name, p.galaxy, p.system, p.position, u.username, u.is_bot, u.score_total
       FROM planets p JOIN users u ON u.id = p.user_id
       WHERE LOWER(p.name) LIKE ? OR LOWER(u.username) LIKE ?
       ORDER BY u.score_total DESC LIMIT 25`,
    )
    .all(like, like);

  const alliances = db
    .prepare(
      `SELECT a.id, a.tag, a.name, COUNT(am.user_id) as member_count
       FROM alliances a LEFT JOIN alliance_members am ON am.alliance_id = a.id
       WHERE LOWER(a.name) LIKE ? OR LOWER(a.tag) LIKE ?
       GROUP BY a.id LIMIT 15`,
    )
    .all(like, like);

  return { players, planets, alliances };
});

// ===================== AUTOMATED SUPPLY ROUTES & ANALYTICS =====================
fastify.get('/api/supply-routes', async (req) => {
  const user = requireUser(req);
  return db
    .prepare('SELECT * FROM supply_routes WHERE user_id = ? ORDER BY id DESC')
    .all(user.id);
});

fastify.post('/api/supply-routes', async (req, reply) => {
  const user = requireUser(req);
  const { name, originPlanetId, targetPlanetId, intervalMinutes, reservePct } = req.body as {
    name?: string;
    originPlanetId: number;
    targetPlanetId: number;
    intervalMinutes?: number;
    reservePct?: number;
  };
  if (originPlanetId === targetPlanetId) {
    return reply.code(400).send({ error: 'Origin and destination planets must be different.' });
  }
  const orig = db.prepare('SELECT id, name FROM planets WHERE id = ? AND user_id = ?').get(originPlanetId, user.id) as
    | { id: number; name: string }
    | undefined;
  const dst = db.prepare('SELECT id, name FROM planets WHERE id = ? AND user_id = ?').get(targetPlanetId, user.id) as
    | { id: number; name: string }
    | undefined;
  if (!orig || !dst) return reply.code(404).send({ error: 'Select two planets you own.' });

  const interval = Math.max(5, Math.min(240, Math.floor(Number(intervalMinutes) || 15)));
  const reserve = Math.max(0, Math.min(80, Math.floor(Number(reservePct) ?? 20)));
  const label = (name ?? '').trim() || `${orig.name} → ${dst.name}`;
  const now = Date.now();
  const res = db
    .prepare(
      `INSERT INTO supply_routes (user_id, name, origin_planet_id, target_planet_id, interval_minutes, reserve_pct, enabled, last_run_at, next_run_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, 1, 0, ?, ?)`,
    )
    .run(user.id, label.slice(0, 48), orig.id, dst.id, interval, reserve, now + interval * 60 * 1000, now);
  return { ok: true, id: Number(res.lastInsertRowid) };
});

fastify.post('/api/supply-routes/:id/toggle', async (req, reply) => {
  const user = requireUser(req);
  const id = Number((req.params as { id: string }).id);
  const row = db.prepare('SELECT enabled FROM supply_routes WHERE id = ? AND user_id = ?').get(id, user.id) as
    | { enabled: number }
    | undefined;
  if (!row) return reply.code(404).send({ error: 'Route not found.' });
  const next = row.enabled === 1 ? 0 : 1;
  db.prepare('UPDATE supply_routes SET enabled = ? WHERE id = ?').run(next, id);
  return { ok: true, enabled: next === 1 };
});

fastify.post('/api/supply-routes/:id/run-now', async (req, reply) => {
  const user = requireUser(req);
  const id = Number((req.params as { id: string }).id);
  const row = db.prepare('SELECT id FROM supply_routes WHERE id = ? AND user_id = ?').get(id, user.id);
  if (!row) return reply.code(404).send({ error: 'Route not found.' });
  const result = executeSupplyRoute(id, Date.now());
  if (!result.dispatched) return reply.code(400).send({ error: result.reason ?? 'Could not dispatch convoy.' });
  return { ok: true };
});

fastify.delete('/api/supply-routes/:id', async (req) => {
  const user = requireUser(req);
  db.prepare('DELETE FROM supply_routes WHERE id = ? AND user_id = ?').run(
    Number((req.params as { id: string }).id),
    user.id,
  );
  return { ok: true };
});

fastify.get('/api/analytics/score-history', async (req) => {
  const user = requireUser(req);
  return db
    .prepare('SELECT * FROM score_history WHERE user_id = ? ORDER BY recorded_at ASC')
    .all(user.id);
});

// ===================== 2D SECTOR STARMAP =====================
fastify.get('/api/galaxy/sector-map', async (req) => {
  const user = requireUser(req);
  const settings = getUniverseSettings();
  const q = req.query as { galaxy?: string };
  const galaxy = Math.max(1, Math.min(settings.galaxies, Number(q.galaxy) || 1));
  const now = Date.now();

  const myAlliance = db
    .prepare('SELECT alliance_id FROM alliance_members WHERE user_id = ?')
    .get(user.id) as { alliance_id: number } | undefined;
  const allyIds = new Set<number>();
  if (myAlliance) {
    const members = db
      .prepare('SELECT user_id FROM alliance_members WHERE alliance_id = ?')
      .all(myAlliance.alliance_id) as { user_id: number }[];
    for (const m of members) allyIds.add(m.user_id);
  }

  const planets = db
    .prepare('SELECT system, user_id FROM planets WHERE galaxy = ?')
    .all(galaxy) as { system: number; user_id: number }[];
  const moons = db
    .prepare('SELECT system FROM moons WHERE galaxy = ?')
    .all(galaxy) as { system: number }[];
  const debris = db
    .prepare('SELECT system, metal, crystal FROM debris_fields WHERE galaxy = ? AND (metal > 0 OR crystal > 0)')
    .all(galaxy) as { system: number; metal: number; crystal: number }[];
  const events = db
    .prepare(`SELECT id, event_type, title, system, position FROM galactic_events WHERE status = 'active' AND expires_at > ? AND galaxy = ?`)
    .all(now, galaxy) as { id: number; event_type: string; title: string; system: number; position: number }[];

  const systems = Array.from({ length: settings.systems }, (_, idx) => ({
    system: idx + 1,
    myPlanets: 0,
    allyPlanets: 0,
    rivalPlanets: 0,
    hasMoon: false,
    debrisTotal: 0,
    events: [] as { id: number; eventType: string; title: string; position: number }[],
  }));

  for (const p of planets) {
    const s = systems[p.system - 1];
    if (!s) continue;
    if (p.user_id === user.id) s.myPlanets++;
    else if (allyIds.has(p.user_id)) s.allyPlanets++;
    else s.rivalPlanets++;
  }
  for (const m of moons) {
    const s = systems[m.system - 1];
    if (s) s.hasMoon = true;
  }
  for (const d of debris) {
    const s = systems[d.system - 1];
    if (s) s.debrisTotal += Math.floor(d.metal + d.crystal);
  }
  for (const ev of events) {
    const s = systems[ev.system - 1];
    if (s) s.events.push({ id: ev.id, eventType: ev.event_type, title: ev.title, position: ev.position });
  }

  // Active fleet trajectories within this galaxy (owned + incoming hostile)
  const myPlanetCoords = new Set(
    (db.prepare('SELECT galaxy, system, position FROM planets WHERE user_id = ?').all(user.id) as Coordinates[]).map(
      (c) => `${c.galaxy}:${c.system}:${c.position}`,
    ),
  );
  const rawFleets = db
    .prepare('SELECT id, user_id, origin_coords_json, target_coords_json, mission_type, status, departed_at, arrives_at, return_at FROM fleet_missions')
    .all() as {
      id: number;
      user_id: number;
      origin_coords_json: string;
      target_coords_json: string;
      mission_type: string;
      status: 'outbound' | 'returning';
      departed_at: number;
      arrives_at: number;
      return_at: number;
    }[];

  const trajectories: {
    id: number;
    fromSystem: number;
    toSystem: number;
    missionType: string;
    status: 'outbound' | 'returning';
    progress: number;
    isHostile: boolean;
  }[] = [];

  for (const f of rawFleets) {
    const origin: Coordinates = JSON.parse(f.origin_coords_json);
    const target: Coordinates = JSON.parse(f.target_coords_json);
    const isMine = f.user_id === user.id;
    const isIncoming = !isMine && f.status === 'outbound' && myPlanetCoords.has(`${target.galaxy}:${target.system}:${target.position}`);
    if (!isMine && !isIncoming) continue;
    if (origin.galaxy !== galaxy || target.galaxy !== galaxy) continue;

    const fromSys = f.status === 'outbound' ? origin.system : target.system;
    const toSys = f.status === 'outbound' ? target.system : origin.system;
    const startMs = f.status === 'outbound' ? f.departed_at : f.arrives_at;
    const endMs = f.status === 'outbound' ? f.arrives_at : f.return_at;
    const progress = Math.max(0, Math.min(1, (now - startMs) / Math.max(1, endMs - startMs)));
    trajectories.push({
      id: f.id,
      fromSystem: fromSys,
      toSystem: toSys,
      missionType: f.mission_type,
      status: f.status,
      progress,
      isHostile: isIncoming,
    });
  }

  return { galaxy, maxSystems: settings.systems, systems, trajectories };
});

// ===================== GALACTIC EVENTS & PIRATE BOSSES =====================
fastify.get('/api/events', async (req) => {
  requireUser(req);
  const now = Date.now();
  processGalacticEvents(now);
  const rows = db
    .prepare('SELECT * FROM galactic_events ORDER BY id DESC LIMIT 12')
    .all() as GalacticEventRow[];
  return rows.map((ev) => ({
    id: ev.id,
    eventType: ev.event_type,
    title: ev.title,
    description: ev.description,
    galaxy: ev.galaxy,
    system: ev.system,
    position: ev.position,
    bossShips: JSON.parse(ev.boss_ships_json) as UnitCounts,
    rewardDm: ev.reward_dm,
    rewardMetal: ev.reward_metal,
    rewardCrystal: ev.reward_crystal,
    rewardDeuterium: ev.reward_deuterium,
    status: ev.status,
    winnerUsername: ev.winner_username,
    startedAt: ev.started_at,
    expiresAt: ev.expires_at,
  }));
});

fastify.post('/api/events/:id/engage', async (req, reply) => {
  const user = requireUser(req);
  const eventId = Number((req.params as { id: string }).id);
  const body = req.body as { planetId: number; ships: UnitCounts };
  try {
    const result = engagePirateBoss(user.id, eventId, body.planetId, body.ships ?? {});
    return { ok: true, ...result };
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

fastify.post('/api/admin/spawn-event', async (req, reply) => {
  const user = requireUser(req);
  if (user.is_admin !== 1) return reply.code(403).send({ error: 'Admin only.' });
  const body = (req.body ?? {}) as { eventType?: 'pirate_boss' | 'gold_rush' | 'solar_flare' };
  const ev = spawnGalacticEvent(body.eventType);
  return { ok: true, event: ev };
});

// ===================== IMPERIAL DIRECTIVES (ACHIEVEMENTS & TITLES) =====================
interface DirectiveDef {
  id: string;
  name: string;
  description: string;
  category: 'economy' | 'military' | 'exploration' | 'command';
  target: number;
  rewardDm: number;
  titleReward: string;
}

const DIRECTIVES: DirectiveDef[] = [
  {
    id: 'industrialist_1',
    name: 'Industrial Foundations',
    description: 'Upgrade your Metal Mine to Level 8 on any colony.',
    category: 'economy',
    target: 8,
    rewardDm: 300,
    titleReward: 'Foreman',
  },
  {
    id: 'colonizer_1',
    name: 'Stellar Expansion',
    description: 'Control at least 2 planets in your empire.',
    category: 'exploration',
    target: 2,
    rewardDm: 500,
    titleReward: 'Pioneer',
  },
  {
    id: 'tech_pioneer',
    name: 'Galactic Scholar',
    description: 'Accumulate 15 total Research levels across all technologies.',
    category: 'exploration',
    target: 15,
    rewardDm: 450,
    titleReward: 'Archivist',
  },
  {
    id: 'fleet_admiral',
    name: 'Armada Commissioning',
    description: 'Maintain at least 25 spacecraft across your colonies.',
    category: 'military',
    target: 25,
    rewardDm: 500,
    titleReward: 'Fleet Admiral',
  },
  {
    id: 'fortress_world',
    name: 'Orbital Bastion',
    description: 'Construct at least 30 defensive turrets across your empire.',
    category: 'military',
    target: 30,
    rewardDm: 400,
    titleReward: 'Warden',
  },
  {
    id: 'logistics_hub',
    name: 'Logistics Magnate',
    description: 'Establish at least 1 Automated Supply Route between colonies.',
    category: 'economy',
    target: 1,
    rewardDm: 350,
    titleReward: 'Quartermaster',
  },
  {
    id: 'lunar_architect',
    name: 'Lunar Architect',
    description: 'Possess at least 1 Moon orbiting one of your worlds.',
    category: 'command',
    target: 1,
    rewardDm: 750,
    titleReward: 'Lunar Sovereign',
  },
  {
    id: 'boss_slayer',
    name: 'Dreadnought Slayer',
    description: 'Defeat a Pirate Boss during a Dynamic Galactic Event.',
    category: 'military',
    target: 1,
    rewardDm: 800,
    titleReward: 'Corsair Bane',
  },
  {
    id: 'alliance_pact',
    name: 'Diplomatic Corps',
    description: 'Found or join a Galactic Alliance.',
    category: 'command',
    target: 1,
    rewardDm: 300,
    titleReward: 'Consul',
  },
  {
    id: 'empire_ascendant',
    name: 'Ascendant Imperium',
    description: 'Reach 1,000 Total Empire Score.',
    category: 'command',
    target: 1000,
    rewardDm: 1000,
    titleReward: 'Grand Imperator',
  },
];

function evaluateDirectives(user: UserRow) {
  const planets = db
    .prepare('SELECT buildings_json, ships_json, defenses_json FROM planets WHERE user_id = ?')
    .all(user.id) as { buildings_json: string; ships_json: string; defenses_json: string }[];
  const techs: TechLevels = JSON.parse(user.techs_json);
  const totalTechLevels = Object.values(techs).reduce((a, b) => a + (b || 0), 0);

  let maxMetalMine = 0;
  let totalShips = 0;
  let totalDefenses = 0;
  for (const p of planets) {
    const b: BuildingLevels = JSON.parse(p.buildings_json);
    const s: UnitCounts = JSON.parse(p.ships_json);
    const d: UnitCounts = JSON.parse(p.defenses_json);
    maxMetalMine = Math.max(maxMetalMine, b.metal_mine ?? 0);
    totalShips += Object.values(s).reduce((a, v) => a + (v || 0), 0);
    totalDefenses += Object.values(d).reduce((a, v) => a + (v || 0), 0);
  }

  const moonsCount = (db.prepare('SELECT COUNT(*) as c FROM moons WHERE user_id = ?').get(user.id) as { c: number }).c;
  const routesCount = (db.prepare('SELECT COUNT(*) as c FROM supply_routes WHERE user_id = ?').get(user.id) as { c: number }).c;
  const inAlliance = (db.prepare('SELECT COUNT(*) as c FROM alliance_members WHERE user_id = ?').get(user.id) as { c: number }).c > 0 ? 1 : 0;
  const claimedSet = new Set(
    (db.prepare('SELECT directive_id FROM user_directives WHERE user_id = ?').all(user.id) as { directive_id: string }[]).map(
      (r) => r.directive_id,
    ),
  );

  const progressMap: Record<string, number> = {
    industrialist_1: maxMetalMine,
    colonizer_1: planets.length,
    tech_pioneer: totalTechLevels,
    fleet_admiral: totalShips,
    fortress_world: totalDefenses,
    logistics_hub: routesCount,
    lunar_architect: moonsCount,
    boss_slayer: user.bosses_defeated ?? 0,
    alliance_pact: inAlliance,
    empire_ascendant: user.score_total,
  };

  return DIRECTIVES.map((def) => {
    const progress = progressMap[def.id] ?? 0;
    const completed = progress >= def.target;
    const claimed = claimedSet.has(def.id);
    return { ...def, progress, completed, claimed };
  });
}

fastify.get('/api/directives', async (req) => {
  const user = requireUser(req);
  const items = evaluateDirectives(user);
  const unlockedTitles = items.filter((d) => d.claimed).map((d) => d.titleReward);
  const breakthroughs: ArtifactBreakthroughs = user.breakthroughs_json
    ? JSON.parse(user.breakthroughs_json)
    : {};
  if ((user.ascension_claimed === 1 || isCoreBreakthroughsMaxed(breakthroughs)) && !unlockedTitles.includes('Precursor Ascendant')) {
    unlockedTitles.unshift('Precursor Ascendant');
  }
  return {
    activeTitle: user.active_title ?? '',
    unlockedTitles,
    directives: items,
  };
});

fastify.post('/api/directives/:id/claim', async (req, reply) => {
  const user = requireUser(req);
  const directiveId = (req.params as { id: string }).id;
  const items = evaluateDirectives(user);
  const target = items.find((d) => d.id === directiveId);
  if (!target) return reply.code(404).send({ error: 'Directive not found.' });
  if (!target.completed) return reply.code(400).send({ error: 'Directive objective not yet completed.' });
  if (target.claimed) return reply.code(400).send({ error: 'Reward already claimed.' });

  db.prepare('INSERT INTO user_directives (user_id, directive_id, claimed_at) VALUES (?, ?, ?)').run(
    user.id,
    directiveId,
    Date.now(),
  );
  db.prepare(
    'UPDATE users SET dark_matter = dark_matter + ?, artifacts = COALESCE(artifacts, 0) + 1 WHERE id = ?',
  ).run(target.rewardDm, user.id);
  notifyUser(user.id, 'state:update');
  return { ok: true, rewardDm: target.rewardDm, titleReward: target.titleReward };
});

fastify.post('/api/profile/title', async (req, reply) => {
  const user = requireUser(req);
  const { title } = req.body as { title: string };
  const clean = (title ?? '').trim();
  if (clean !== '') {
    const items = evaluateDirectives(user);
    const unlocked = new Set(items.filter((d) => d.claimed).map((d) => d.titleReward));
    const breakthroughs: ArtifactBreakthroughs = user.breakthroughs_json
      ? JSON.parse(user.breakthroughs_json)
      : {};
    if (user.ascension_claimed === 1 || isCoreBreakthroughsMaxed(breakthroughs)) {
      unlocked.add('Precursor Ascendant');
    }
    if (!unlocked.has(clean)) {
      return reply.code(400).send({ error: 'You have not unlocked this Commander Title yet.' });
    }
  }
  db.prepare('UPDATE users SET active_title = ? WHERE id = ?').run(clean, user.id);
  notifyUser(user.id, 'state:update');
  return { ok: true, activeTitle: clean };
});

// ===================== ADMIN CONTROLS =====================
fastify.post('/api/admin/create-moon', async (req, reply) => {
  const user = requireUser(req);
  if (user.is_admin !== 1) return reply.code(403).send({ error: 'Admin only.' });
  const { planetId } = req.body as { planetId: number };
  const p = db.prepare('SELECT * FROM planets WHERE id = ?').get(planetId) as PlanetRow | undefined;
  if (!p) return reply.code(404).send({ error: 'Planet not found.' });
  const existing = db.prepare('SELECT id FROM moons WHERE planet_id = ?').get(p.id);
  if (existing) return reply.code(409).send({ error: 'Planet already has a moon.' });
  const diameter = 8200 + Math.floor(Math.random() * 800);
  db.prepare(
    `INSERT INTO moons (user_id, planet_id, name, galaxy, system, position, diameter, max_fields, buildings_json, last_jump_at, created_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, 1, '{}', 0, ?)`,
  ).run(p.user_id, p.id, `${p.name} Moon`, p.galaxy, p.system, p.position, diameter, Date.now());
  return { ok: true, diameter };
});
fastify.post('/api/admin/settings', async (req, reply) => {
  const user = requireUser(req);
  if (user.is_admin !== 1) return reply.code(403).send({ error: 'Admin only.' });
  const partial = req.body as Partial<UniverseSettings>;
  const updated = saveUniverseSettings(partial);
  return { ok: true, settings: updated };
});

fastify.post('/api/admin/grant', async (req, reply) => {
  const user = requireUser(req);
  if (user.is_admin !== 1) return reply.code(403).send({ error: 'Admin only.' });
  const { planetId, metal, crystal, deuterium } = req.body as {
    planetId: number;
    metal?: number;
    crystal?: number;
    deuterium?: number;
  };
  const p = syncPlanetResources(planetId, Date.now());
  if (!p) return reply.code(404).send({ error: 'Planet not found.' });
  db.prepare('UPDATE planets SET metal = ?, crystal = ?, deuterium = ?, solaris = COALESCE(solaris, 0) + 25000 WHERE id = ?').run(
    p.metal + (metal ?? 0),
    p.crystal + (crystal ?? 0),
    p.deuterium + (deuterium ?? 0),
    planetId,
  );
  db.prepare('UPDATE users SET artifacts = COALESCE(artifacts, 0) + 10 WHERE id = ?').run(p.user_id);
  return { ok: true };
});

// ===================== PLANET SPECIALIZATION & ARTIFACT LAB =====================
fastify.post('/api/planets/:id/specialization', async (req, reply) => {
  const user = requireUser(req);
  const planetId = Number((req.params as { id: string }).id);
  const { specialization } = req.body as { specialization: PlanetSpecialization };
  if (!['balanced', 'mining', 'research', 'fortress'].includes(specialization)) {
    return reply.code(400).send({ error: 'Invalid specialization.' });
  }
  const planet = syncPlanetResources(planetId, Date.now());
  if (!planet || planet.user_id !== user.id) {
    return reply.code(404).send({ error: 'Planet not found.' });
  }
  if (specialization !== 'balanced' && (planet.population ?? 0) < 5000) {
    return reply.code(400).send({
      error: 'Planet Specialization requires at least 5,000 Colonists. Build a Habitat Dome to grow population!',
    });
  }
  db.prepare('UPDATE planets SET specialization = ? WHERE id = ?').run(specialization, planetId);
  notifyUser(user.id, 'state:update');
  return { ok: true, specialization };
});

fastify.post('/api/artifacts/breakthrough', async (req, reply) => {
  const user = requireUser(req);
  const { breakthroughId } = req.body as { breakthroughId: keyof ArtifactBreakthroughs };
  const def = ALL_ARTIFACT_BREAKTHROUGHS.find((b) => b.id === breakthroughId);
  if (!def) return reply.code(404).send({ error: 'Breakthrough not found.' });

  const current: ArtifactBreakthroughs = user.breakthroughs_json
    ? JSON.parse(user.breakthroughs_json)
    : {};
  if (breakthroughId === 'precursor_singularity' && !isCoreBreakthroughsMaxed(current)) {
    return reply.code(400).send({
      error: 'Precursor Singularity unlocks only after all 5 core breakthroughs reach Lv.5 (25/25).',
    });
  }
  const curLvl = current[breakthroughId] ?? 0;
  if (curLvl >= def.maxLevel) {
    return reply.code(400).send({ error: `${def.name} is already at maximum level (${def.maxLevel}).` });
  }
  const cost = getBreakthroughCost(def, curLvl);
  const avail = user.artifacts ?? 0;
  if (avail < cost) {
    return reply.code(400).send({
      error: `Needs ${cost} Ancient Artifacts (you have ${avail}). Earn more via Expeditions, Pirate Bosses, and Directives!`,
    });
  }

  current[breakthroughId] = curLvl + 1;
  const nowAscended = isCoreBreakthroughsMaxed(current);
  let ascensionTriggered = false;
  if (nowAscended && (user.ascension_claimed ?? 0) === 0) {
    ascensionTriggered = true;
    db.prepare(
      `UPDATE users
       SET artifacts = COALESCE(artifacts, 0) - ?,
           breakthroughs_json = ?,
           ascension_claimed = 1,
           dark_matter = dark_matter + 5000
       WHERE id = ?`,
    ).run(cost, JSON.stringify(current), user.id);
    sendMessage(
      user.id,
      'system',
      'Precursor Ascension Achieved!',
      'All 5 Ancient Artifact breakthroughs have reached Lv.5/5! You have achieved Precursor Ascension: +5,000 Dark Matter awarded, permanent +10% All-Yield & Fleet Combat synergy activated, Commander Title "Precursor Ascendant" unlocked, and both the Precursor Singularity capstone and Artifact Overcharge Chamber are now open!',
    );
  } else {
    db.prepare('UPDATE users SET artifacts = COALESCE(artifacts, 0) - ?, breakthroughs_json = ? WHERE id = ?').run(
      cost,
      JSON.stringify(current),
      user.id,
    );
  }
  notifyUser(user.id, 'state:update');
  return { ok: true, level: curLvl + 1, breakthroughs: current, ascensionTriggered };
});

fastify.post('/api/artifacts/overdrive', async (req, reply) => {
  const user = requireUser(req);
  const current: ArtifactBreakthroughs = user.breakthroughs_json
    ? JSON.parse(user.breakthroughs_json)
    : {};
  if (!isCoreBreakthroughsMaxed(current)) {
    return reply.code(400).send({
      error: 'Artifact Overdrive unlocks once all 5 core breakthroughs reach Lv.5 (25/25).',
    });
  }
  const cost = 2;
  if ((user.artifacts ?? 0) < cost) {
    return reply.code(400).send({ error: `Requires ${cost} Ancient Artifacts to ignite Empire Overdrive.` });
  }
  const now = Date.now();
  const base = Math.max(now, user.artifact_overdrive_until ?? 0);
  const maxUntil = now + 72 * 3600 * 1000;
  const nextUntil = Math.min(maxUntil, base + 24 * 3600 * 1000);
  if (nextUntil <= base + 60 * 1000) {
    return reply.code(400).send({ error: 'Empire Overdrive is already at maximum 72-hour charge.' });
  }
  db.prepare(
    'UPDATE users SET artifacts = COALESCE(artifacts, 0) - ?, artifact_overdrive_until = ? WHERE id = ?',
  ).run(cost, nextUntil, user.id);
  notifyUser(user.id, 'state:update');
  return { ok: true, artifactOverdriveUntil: nextUntil };
});

fastify.post('/api/artifacts/transmute', async (req, reply) => {
  const user = requireUser(req);
  const { planetId } = (req.body ?? {}) as { planetId?: number };
  const current: ArtifactBreakthroughs = user.breakthroughs_json
    ? JSON.parse(user.breakthroughs_json)
    : {};
  if (!isCoreBreakthroughsMaxed(current)) {
    return reply.code(400).send({
      error: 'Artifact Transmutation unlocks once all 5 core breakthroughs reach Lv.5 (25/25).',
    });
  }
  if ((user.artifacts ?? 0) < 1) {
    return reply.code(400).send({ error: 'Requires at least 1 Ancient Artifact to transmute.' });
  }
  const planet = planetId
    ? syncPlanetResources(planetId, Date.now())
    : (db.prepare('SELECT * FROM planets WHERE user_id = ? ORDER BY id ASC LIMIT 1').get(user.id) as
        | PlanetRow
        | undefined);
  if (!planet || planet.user_id !== user.id) {
    return reply.code(404).send({ error: 'Target colony not found.' });
  }
  const dmGain = 500;
  const solarisGain = 2500;
  const xpGain = 150;
  db.prepare(
    'UPDATE users SET artifacts = COALESCE(artifacts, 0) - 1, dark_matter = dark_matter + ? WHERE id = ?',
  ).run(dmGain, user.id);
  db.prepare('UPDATE planets SET solaris = COALESCE(solaris, 0) + ? WHERE id = ?').run(solarisGain, planet.id);
  awardFlagshipXp(user.id, xpGain);
  notifyUser(user.id, 'state:update');
  return { ok: true, dmGain, solarisGain, xpGain, planetName: planet.name };
});

fastify.post('/api/admin/fast-forward', async (req, reply) => {
  const user = requireUser(req);
  if (user.is_admin !== 1) return reply.code(403).send({ error: 'Admin only.' });
  const now = Date.now();
  db.prepare('UPDATE build_queue SET completes_at = ? WHERE user_id = ?').run(now, user.id);
  db.prepare('UPDATE research_queue SET completes_at = ? WHERE user_id = ?').run(now, user.id);
  db.prepare('UPDATE unit_queue SET next_unit_at = ?, remaining = 1 WHERE user_id = ?').run(now, user.id);
  processQueues(now);
  return { ok: true };
});

fastify.post('/api/admin/spawn-ai', async (req, reply) => {
  const user = requireUser(req);
  if (user.is_admin !== 1) return reply.code(403).send({ error: 'Admin only.' });
  const body = req.body as {
    username?: string;
    personality?: 'miner' | 'raider' | 'balanced';
    tier?: 'starter' | 'midgame' | 'titan';
  };
  const spawned = spawnAiEmpire({
    username: body.username,
    personality: body.personality ?? 'balanced',
    tier: body.tier ?? 'midgame',
  });
  return { ok: true, ...spawned };
});

fastify.post('/api/admin/ai-tick', async (req, reply) => {
  const user = requireUser(req);
  if (user.is_admin !== 1) return reply.code(403).send({ error: 'Admin only.' });
  const res = runAiBotTick(Date.now());
  return { ok: true, ...res };
});

fastify.post('/api/admin/reset-universe', async (req, reply) => {
  const user = requireUser(req);
  if (user.is_admin !== 1) return reply.code(403).send({ error: 'Admin only.' });

  const humans = db
    .prepare('SELECT id, username FROM users WHERE is_bot = 0')
    .all() as { id: number; username: string }[];

  db.exec(`
    DELETE FROM build_queue;
    DELETE FROM research_queue;
    DELETE FROM unit_queue;
    DELETE FROM fleet_missions;
    DELETE FROM debris_fields;
    DELETE FROM messages;
    DELETE FROM chat_messages;
    DELETE FROM planets;
    DELETE FROM users WHERE is_bot = 1;
  `);

  db.prepare(
    `UPDATE users SET techs_json = '{}', dark_matter = 5000, score_economy = 0, score_research = 0, score_military = 0, score_total = 0 WHERE is_bot = 0`,
  ).run();

  seedAiBots();

  for (const h of humans) {
    const coords = findFreeCoordinates(1);
    createPlanetForUser(h.id, 'Homeworld', coords, {
      metal: 3000,
      crystal: 1800,
      deuterium: 500,
      buildings: { metal_mine: 2, crystal_mine: 1, solar_plant: 2 },
    });
    sendMessage(
      h.id,
      'system',
      'Universe Reset Complete',
      `Commander ${h.username}, a fresh universe has been initialized! Your new Homeworld is at [${coords.galaxy}:${coords.system}:${coords.position}].`,
    );
    notifyUser(h.id, 'state:update');
  }
  recalculateHighscores();
  return { ok: true };
});

// ===================== SOVEREIGN HUB (CONTRACTS, ANOMALIES, FLAGSHIP, MEGASTRUCTURES, DIPLOMACY) =====================
fastify.get('/api/sovereign/overview', async (req) => {
  const user = requireUser(req);
  const now = Date.now();
  const streak = touchLoginStreak(user.id, now);
  const contracts = ensureDailyContracts(user.id, now);
  const anomalies = db
    .prepare('SELECT * FROM anomalies WHERE user_id = ? ORDER BY id DESC LIMIT 10')
    .all(user.id) as {
      id: number;
      title: string;
      prompt: string;
      choices_json: string;
      status: string;
      outcome_text: string;
      created_at: number;
    }[];
  const flagship = getOrCreateFlagship(user.id);
  const megastructures = getUserMegastructures(user.id);
  const diplomacy = getAiDiplomacy(user.id);

  return {
    streak,
    contracts,
    anomalies: anomalies.map((a) => ({
      id: a.id,
      title: a.title,
      prompt: a.prompt,
      choices: JSON.parse(a.choices_json),
      status: a.status,
      outcomeText: a.outcome_text,
      createdAt: a.created_at,
    })),
    anomalyScan: getAnomalyScanStatus(user.id),
    flagship,
    flagshipModules: FLAGSHIP_MODULES,
    megastructures,
    diplomacy,
  };
});

fastify.post('/api/sovereign/contracts/:id/claim', async (req, reply) => {
  const user = requireUser(req);
  const id = Number((req.params as { id: string }).id);
  const { planetId } = req.body as { planetId: number };
  try {
    const res = claimDailyContract(user.id, id, planetId);
    notifyUser(user.id, 'state:update');
    return { ok: true, ...res };
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

fastify.post('/api/sovereign/anomalies/scan', async (req, reply) => {
  const user = requireUser(req);
  try {
    const res = scanForAnomaly(user.id);
    return { ok: true, scanStatus: res.scanStatus };
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

fastify.post('/api/sovereign/anomalies/:id/resolve', async (req, reply) => {
  const user = requireUser(req);
  const id = Number((req.params as { id: string }).id);
  const { choiceId, planetId } = req.body as { choiceId: string; planetId: number };
  try {
    const res = resolveAnomaly(user.id, id, choiceId, planetId);
    notifyUser(user.id, 'state:update');
    return { ok: true, ...res };
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

fastify.post('/api/sovereign/flagship', async (req) => {
  const user = requireUser(req);
  const { name, modules } = req.body as { name?: string; modules?: string[] };
  const flagship = updateFlagship(user.id, name, modules);
  return { ok: true, flagship };
});

fastify.post('/api/sovereign/megastructures/start', async (req, reply) => {
  const user = requireUser(req);
  const { planetId, structureType } = req.body as { planetId: number; structureType: string };
  try {
    const res = startMegastructureStage(user.id, planetId, structureType);
    notifyUser(user.id, 'state:update');
    return res;
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

fastify.post('/api/sovereign/diplomacy/:botId', async (req, reply) => {
  const user = requireUser(req);
  const botId = Number((req.params as { botId: string }).botId);
  const { action, planetId } = req.body as {
    action: 'gift' | 'pact' | 'taunt' | 'tribute';
    planetId: number;
  };
  try {
    const res = performDiplomacyAction(user.id, botId, action, planetId);
    notifyUser(user.id, 'state:update');
    return { ok: true, ...res };
  } catch (err) {
    return reply.code(400).send({ error: (err as Error).message });
  }
});

// ===================== AI OVERSEER (ADMIN-GRANTED AWAY-MODE GUARDIAN) =====================
fastify.get('/api/overseer', async (req) => {
  const user = requireUser(req);
  return getOverseerConfig(user.id, user.is_admin === 1);
});

fastify.post('/api/overseer', async (req, reply) => {
  const user = requireUser(req);
  const body = (req.body ?? {}) as {
    enabled?: boolean;
    role?: OverseerRole;
    scope?: OverseerScope;
    targetPlanetId?: number | null;
    autoFleetsave?: boolean;
    autoDefenses?: boolean;
    autoEconomy?: boolean;
  };
  try {
    const cfg = updateOverseerConfig(user.id, user.is_admin === 1, body, false);
    notifyUser(user.id, 'state:update');
    return { ok: true, overseer: cfg };
  } catch (err) {
    return reply.code(403).send({ error: (err as Error).message });
  }
});

fastify.get('/api/admin/overseers', async (req, reply) => {
  const user = requireUser(req);
  if (user.is_admin !== 1) return reply.code(403).send({ error: 'Admin only.' });
  return listAllHumanOverseers();
});

fastify.post('/api/admin/overseers/:userId', async (req, reply) => {
  const admin = requireUser(req);
  if (admin.is_admin !== 1) return reply.code(403).send({ error: 'Admin only.' });
  const targetUserId = Number((req.params as { userId: string }).userId);
  const targetUser = db
    .prepare('SELECT id, is_admin, is_bot FROM users WHERE id = ?')
    .get(targetUserId) as { id: number; is_admin: number; is_bot: number } | undefined;
  if (!targetUser || targetUser.is_bot === 1) {
    return reply.code(404).send({ error: 'Human commander not found.' });
  }
  const body = (req.body ?? {}) as {
    granted?: boolean;
    enabled?: boolean;
    role?: OverseerRole;
    scope?: OverseerScope;
    targetPlanetId?: number | null;
  };
  const cfg = updateOverseerConfig(targetUser.id, targetUser.is_admin === 1, body, true);
  notifyUser(targetUser.id, 'state:update');
  return { ok: true, overseer: cfg };
});

fastify.post('/api/admin/overseer-tick', async (req, reply) => {
  const admin = requireUser(req);
  if (admin.is_admin !== 1) return reply.code(403).send({ error: 'Admin only.' });
  const res = runAiOverseerTick(Date.now(), notifyUser);
  return { ok: true, ...res };
});

// ===================== ONLINE PRESENCE & DIRECT MESSAGES =====================
fastify.get('/api/presence', async (req) => {
  requireUser(req);
  return getOnlineUsers();
});

fastify.post('/api/messages/dm', async (req, reply) => {
  const user = requireUser(req);
  const { toUserId, toUsername, body } = req.body as {
    toUserId?: number;
    toUsername?: string;
    body: string;
  };
  const cleanBody = (body ?? '').trim().slice(0, 600);
  if (!cleanBody) return reply.code(400).send({ error: 'Message cannot be empty.' });

  const recipient = (
    toUserId
      ? db.prepare('SELECT id, username, is_bot FROM users WHERE id = ?').get(Number(toUserId))
      : db.prepare('SELECT id, username, is_bot FROM users WHERE LOWER(username) = LOWER(?)').get((toUsername ?? '').trim())
  ) as { id: number; username: string; is_bot: number } | undefined;

  if (!recipient) return reply.code(404).send({ error: 'Commander not found.' });
  if (recipient.id === user.id) return reply.code(400).send({ error: 'Cannot send a direct message to yourself.' });
  if (recipient.is_bot === 1) return reply.code(400).send({ error: 'AI bot empires do not answer direct messages.' });

  sendMessage(
    recipient.id,
    'system',
    `Direct Message from ${user.username}`,
    cleanBody,
    { dmFromId: user.id, dmFromUsername: user.username },
  );
  return { ok: true, recipient: recipient.username };
});

// ===================== WEBSOCKET =====================
fastify.get('/ws', { websocket: true }, (socket, req) => {
  const query = req.query as { token?: string };
  const userId = getUserIdFromToken(query.token);
  if (!userId) {
    socket.close(4001, 'Unauthorized');
    return;
  }
  let set = socketsByUser.get(userId);
  if (!set) {
    set = new Set();
    socketsByUser.set(userId, set);
  }
  set.add(socket);
  broadcastPresence();

  socket.on('close', () => {
    set?.delete(socket);
    if (set && set.size === 0) socketsByUser.delete(userId);
    broadcastPresence();
  });
});

// Background game loops
setInterval(() => {
  try {
    const now = Date.now();
    processQueues(now);
    processFleetMissions(now);
    processSupplyRoutes(now);
    processGalacticEvents(now);
    processMegastructures(now);
  } catch (err) {
    console.error('Tick error:', err);
  }
}, 1000);

setInterval(() => {
  try {
    runAiOverseerTick(Date.now(), notifyUser);
  } catch (err) {
    console.error('AI Overseer tick error:', err);
  }
}, 10000);

setInterval(() => {
  try {
    runAiBotTick(Date.now());
  } catch (err) {
    console.error('AI tick error:', err);
  }
}, 45000);

// Passive Dark Matter Synthesizer production tick (every 60s, exact +5 DM/hr per level)
const dmSynthFracByUser = new Map<number, number>();
setInterval(() => {
  try {
    const rows = db
      .prepare('SELECT user_id, buildings_json FROM planets')
      .all() as { user_id: number; buildings_json: string }[];
    const dmPerMinByUser = new Map<number, number>();
    for (const r of rows) {
      const b: BuildingLevels = JSON.parse(r.buildings_json);
      const lvl = b.dark_matter_synthesizer ?? 0;
      if (lvl > 0) {
        dmPerMinByUser.set(r.user_id, (dmPerMinByUser.get(r.user_id) ?? 0) + getDarkMatterPerHour(lvl) / 60);
      }
    }
    for (const [uid, addFrac] of dmPerMinByUser.entries()) {
      const total = (dmSynthFracByUser.get(uid) ?? 0) + addFrac;
      const whole = Math.floor(total);
      dmSynthFracByUser.set(uid, total - whole);
      if (whole > 0) {
        db.prepare('UPDATE users SET dark_matter = dark_matter + ? WHERE id = ?').run(whole, uid);
        notifyUser(uid, 'state:update');
      }
    }
  } catch (err) {
    console.error('DM synthesizer tick error:', err);
  }
}, 60000);

const PORT = Number(process.env.PORT ?? 3004);
const HOST = process.env.HOST ?? '0.0.0.0';

await fastify.listen({ port: PORT, host: HOST });
console.log(`OGameX Modern Server listening on http://${HOST}:${PORT}`);
