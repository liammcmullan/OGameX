import {
  GAME_OBJECTS_BY_ID,
  calculateFleetFlight,
  calculateMoonDestructionChances,
  calculateProduction,
  checkRequirements,
  getBuildingDurationSeconds,
  getMaxFleetSlots,
  getMaxPlanets,
  getMaxPopulation,
  getPopulationGrowthPerHour,
  getResearchDurationSeconds,
  getSpaceDockRepairRate,
  getUnitDurationSeconds,
  getUpgradeCost,
  isCoreBreakthroughsMaxed,
  runBattle,
  type ArtifactBreakthroughs,
  type BuildingLevels,
  type CharacterClassId,
  type Coordinates,
  type MissionType,
  type PlanetSpecialization,
  type Resources,
  type TechLevels,
  type UnitCounts,
} from '@ogamex/game-core';
import { createPlanetForUser, db, findFreeCoordinates, getUniverseSettings } from './db.js';

export interface PlanetRow {
  id: number;
  user_id: number;
  name: string;
  galaxy: number;
  system: number;
  position: number;
  temp_max: number;
  max_fields: number;
  metal: number;
  crystal: number;
  deuterium: number;
  solaris?: number;
  population?: number;
  specialization?: string;
  buildings_json: string;
  ships_json: string;
  defenses_json: string;
  production_pct_json?: string;
  last_updated_ms: number;
}

export interface UserRow {
  id: number;
  username: string;
  character_class?: string;
  active_title?: string;
  bosses_defeated?: number;
  artifacts?: number;
  breakthroughs_json?: string;
  ascension_claimed?: number;
  artifact_overdrive_until?: number;
  is_admin: number;
  is_bot: number;
  bot_personality: string | null;
  dark_matter: number;
  techs_json: string;
  score_economy: number;
  score_research: number;
  score_military: number;
  score_total: number;
}

type NotifyFn = (userId: number, event: string, payload?: unknown) => void;
let notifier: NotifyFn = () => { };

export function setNotifier(fn: NotifyFn): void {
  notifier = fn;
}

export function sendMessage(
  userId: number,
  category: 'combat' | 'espionage' | 'expedition' | 'fleet' | 'system',
  subject: string,
  body: string,
  payload?: unknown,
): void {
  db.prepare(
    `INSERT INTO messages (user_id, category, subject, body, payload_json, is_read, created_at)
     VALUES (?, ?, ?, ?, ?, 0, ?)`,
  ).run(userId, category, subject, body, payload ? JSON.stringify(payload) : null, Date.now());
  notifier(userId, 'message:new', { category, subject });
}

export function syncPlanetResources(planetId: number, now = Date.now()): PlanetRow | null {
  const planet = db.prepare('SELECT * FROM planets WHERE id = ?').get(planetId) as
    | PlanetRow
    | undefined;
  if (!planet) return null;

  const elapsedSec = Math.max(0, (now - planet.last_updated_ms) / 1000);
  if (elapsedSec < 0.2) return planet;

  const user = db
    .prepare('SELECT techs_json, character_class, breakthroughs_json, artifact_overdrive_until FROM users WHERE id = ?')
    .get(planet.user_id) as
    | { techs_json: string; character_class?: string; breakthroughs_json?: string; artifact_overdrive_until?: number }
    | undefined;
  const techs: TechLevels = user ? JSON.parse(user.techs_json) : {};
  const charClass = (user?.character_class ?? 'none') as CharacterClassId;
  const breakthroughs: ArtifactBreakthroughs = user?.breakthroughs_json
    ? JSON.parse(user.breakthroughs_json)
    : {};
  const overdriveActive = (user?.artifact_overdrive_until ?? 0) > now;
  const buildings: BuildingLevels = JSON.parse(planet.buildings_json);
  const ships: UnitCounts = JSON.parse(planet.ships_json);
  const pct = planet.production_pct_json ? JSON.parse(planet.production_pct_json) : undefined;
  const spec = (planet.specialization ?? 'balanced') as PlanetSpecialization;
  const settings = getUniverseSettings();

  const flareMult = hasActiveSolarFlare(now) ? 1.35 : 1.0;
  const prod = calculateProduction(
    buildings,
    techs,
    ships.solar_satellite ?? 0,
    planet.temp_max,
    settings.economySpeed * flareMult,
    pct,
    charClass,
    ships.crawler ?? 0,
    spec,
    breakthroughs,
    overdriveActive,
  );

  const hours = elapsedSec / 3600;
  const nextMetal =
    planet.metal >= prod.storageCapacity.metal
      ? planet.metal
      : Math.min(prod.storageCapacity.metal, planet.metal + prod.metalPerHour * hours);
  const nextCrystal =
    planet.crystal >= prod.storageCapacity.crystal
      ? planet.crystal
      : Math.min(prod.storageCapacity.crystal, planet.crystal + prod.crystalPerHour * hours);
  const nextDeut =
    planet.deuterium >= prod.storageCapacity.deuterium
      ? planet.deuterium
      : Math.min(prod.storageCapacity.deuterium, planet.deuterium + prod.deuteriumPerHour * hours);
  const curSolaris = planet.solaris ?? 0;
  const nextSolaris =
    curSolaris >= prod.storageCapacity.solaris
      ? curSolaris
      : Math.min(prod.storageCapacity.solaris, curSolaris + prod.solarisPerHour * hours);
  const maxPop = getMaxPopulation(buildings.habitat_dome ?? 0);
  const growthPerHr = getPopulationGrowthPerHour(
    buildings.habitat_dome ?? 0,
    settings.economySpeed,
    spec,
    breakthroughs.xenobiology_archive ?? 0,
  );
  const curPop = planet.population ?? 2500;
  const nextPop = Math.min(maxPop, curPop + growthPerHr * hours);

  db.prepare(
    'UPDATE planets SET metal = ?, crystal = ?, deuterium = ?, solaris = ?, population = ?, last_updated_ms = ? WHERE id = ?',
  ).run(nextMetal, nextCrystal, nextDeut, nextSolaris, nextPop, now, planetId);

  return {
    ...planet,
    metal: nextMetal,
    crystal: nextCrystal,
    deuterium: nextDeut,
    solaris: nextSolaris,
    population: nextPop,
    last_updated_ms: now,
  };
}

export function processQueues(now = Date.now()): void {
  const touchedUsers = new Set<number>();

  // 1. Building Queue completions
  const doneBuilds = db
    .prepare('SELECT * FROM build_queue WHERE completes_at <= ? ORDER BY completes_at ASC')
    .all(now) as {
      id: number;
      planet_id: number;
      user_id: number;
      object_id: string;
      target_level: number;
    }[];

  for (const item of doneBuilds) {
    syncPlanetResources(item.planet_id, now);
    const planet = db.prepare('SELECT buildings_json, max_fields FROM planets WHERE id = ?').get(
      item.planet_id,
    ) as { buildings_json: string; max_fields: number } | undefined;
    if (planet) {
      const buildings: BuildingLevels = JSON.parse(planet.buildings_json);
      buildings[item.object_id] = item.target_level;
      let maxFields = planet.max_fields;
      if (item.object_id === 'terraformer') maxFields += 5;
      db.prepare('UPDATE planets SET buildings_json = ?, max_fields = ? WHERE id = ?').run(
        JSON.stringify(buildings),
        maxFields,
        item.planet_id,
      );
      touchedUsers.add(item.user_id);
    }
    db.prepare('DELETE FROM build_queue WHERE id = ?').run(item.id);
  }

  // 2. Research Queue completions
  const doneResearch = db
    .prepare('SELECT * FROM research_queue WHERE completes_at <= ? ORDER BY completes_at ASC')
    .all(now) as {
      id: number;
      user_id: number;
      object_id: string;
      target_level: number;
    }[];

  for (const item of doneResearch) {
    const user = db.prepare('SELECT techs_json FROM users WHERE id = ?').get(item.user_id) as
      | { techs_json: string }
      | undefined;
    if (user) {
      const techs: TechLevels = JSON.parse(user.techs_json);
      techs[item.object_id] = item.target_level;
      db.prepare('UPDATE users SET techs_json = ? WHERE id = ?').run(
        JSON.stringify(techs),
        item.user_id,
      );
      touchedUsers.add(item.user_id);
    }
    db.prepare('DELETE FROM research_queue WHERE id = ?').run(item.id);
  }

  // 3. Shipyard & Defense Unit Queue completions
  const activeUnits = db
    .prepare('SELECT * FROM unit_queue WHERE next_unit_at <= ? ORDER BY id ASC')
    .all(now) as {
      id: number;
      planet_id: number;
      user_id: number;
      object_id: string;
      remaining: number;
      unit_duration_ms: number;
      next_unit_at: number;
    }[];

  for (const item of activeUnits) {
    const def = GAME_OBJECTS_BY_ID[item.object_id];
    if (!def) {
      db.prepare('DELETE FROM unit_queue WHERE id = ?').run(item.id);
      continue;
    }
    const elapsedAfterFirst = now - item.next_unit_at;
    const completedNow = Math.min(
      item.remaining,
      1 + Math.floor(elapsedAfterFirst / Math.max(250, item.unit_duration_ms)),
    );

    const planet = db.prepare('SELECT ships_json, defenses_json FROM planets WHERE id = ?').get(
      item.planet_id,
    ) as { ships_json: string; defenses_json: string } | undefined;
    if (planet) {
      const col = def.category === 'defense' ? 'defenses_json' : 'ships_json';
      const current: UnitCounts = JSON.parse(
        def.category === 'defense' ? planet.defenses_json : planet.ships_json,
      );
      current[item.object_id] = (current[item.object_id] ?? 0) + completedNow;
      db.prepare(`UPDATE planets SET ${col} = ? WHERE id = ?`).run(
        JSON.stringify(current),
        item.planet_id,
      );
      touchedUsers.add(item.user_id);
    }

    const left = item.remaining - completedNow;
    if (left <= 0) {
      db.prepare('DELETE FROM unit_queue WHERE id = ?').run(item.id);
    } else {
      const nextAt = item.next_unit_at + completedNow * item.unit_duration_ms;
      db.prepare('UPDATE unit_queue SET remaining = ?, next_unit_at = ? WHERE id = ?').run(
        left,
        nextAt,
        item.id,
      );
    }
  }

  // 4. Space Dock Wreck Field repair completions & expiry cleanup
  db.prepare(`DELETE FROM wreck_fields WHERE status = 'active' AND expires_at <= ?`).run(now);
  const doneWrecks = db
    .prepare(`SELECT * FROM wreck_fields WHERE status = 'repairing' AND completes_at <= ?`)
    .all(now) as { planet_id: number; user_id: number; ships_json: string }[];

  for (const wf of doneWrecks) {
    const planet = db.prepare('SELECT id, name, ships_json FROM planets WHERE id = ?').get(
      wf.planet_id,
    ) as { id: number; name: string; ships_json: string } | undefined;
    if (planet) {
      const pShips: UnitCounts = JSON.parse(planet.ships_json);
      const recovered: UnitCounts = JSON.parse(wf.ships_json);
      for (const [id, cnt] of Object.entries(recovered)) {
        pShips[id] = (pShips[id] ?? 0) + cnt;
      }
      db.prepare('UPDATE planets SET ships_json = ? WHERE id = ?').run(
        JSON.stringify(pShips),
        planet.id,
      );
      sendMessage(
        wf.user_id,
        'fleet',
        `Space Dock Repairs Complete on ${planet.name}`,
        `Your Space Dock restored ${Object.values(recovered).reduce((a, b) => a + b, 0)} salvaged ships to active duty!`,
      );
      touchedUsers.add(wf.user_id);
    }
    db.prepare('DELETE FROM wreck_fields WHERE planet_id = ?').run(wf.planet_id);
  }

  if (touchedUsers.size > 0) {
    recalculateHighscores();
    for (const uid of touchedUsers) {
      notifier(uid, 'state:update');
    }
  }
}

export function processFleetMissions(now = Date.now()): void {
  const settings = getUniverseSettings();

  // Release holding ACS Defend fleets whose hold timer expired
  const expiredHolds = db
    .prepare(
      `SELECT id, user_id, target_coords_json FROM fleet_missions WHERE status = 'holding' AND hold_until <= ?`,
    )
    .all(now) as { id: number; user_id: number; target_coords_json: string }[];
  for (const h of expiredHolds) {
    db.prepare(`UPDATE fleet_missions SET status = 'returning' WHERE id = ?`).run(h.id);
    const tc: Coordinates = JSON.parse(h.target_coords_json);
    sendMessage(
      h.user_id,
      'fleet',
      `ACS Defend hold complete at [${tc.galaxy}:${tc.system}:${tc.position}]`,
      `Your defending fleet has completed its orbital patrol at [${tc.galaxy}:${tc.system}:${tc.position}] and is returning home.`,
    );
    notifier(h.user_id, 'state:update');
  }

  // Outbound arrivals
  const arrivedOutbound = db
    .prepare(
      `SELECT * FROM fleet_missions WHERE status = 'outbound' AND arrives_at <= ? ORDER BY arrives_at ASC`,
    )
    .all(now) as {
      id: number;
      user_id: number;
      origin_planet_id: number;
      origin_coords_json: string;
      target_coords_json: string;
      mission_type: MissionType;
      ships_json: string;
      cargo_json: string;
      departed_at: number;
      arrives_at: number;
      return_at: number;
      union_id?: number | null;
      hold_until?: number;
    }[];

  const processedFleetIds = new Set<number>();

  for (const m of arrivedOutbound) {
    if (processedFleetIds.has(m.id)) continue;
    processedFleetIds.add(m.id);

    const target: Coordinates = JSON.parse(m.target_coords_json);
    const ships: UnitCounts = JSON.parse(m.ships_json);
    const cargo: Resources = JSON.parse(m.cargo_json);
    const coordStr = `[${target.galaxy}:${target.system}:${target.position}]`;

    const targetPlanet = db
      .prepare('SELECT * FROM planets WHERE galaxy = ? AND system = ? AND position = ?')
      .get(target.galaxy, target.system, target.position) as PlanetRow | undefined;

    if (m.mission_type === 'transport') {
      if (targetPlanet) {
        const synced = syncPlanetResources(targetPlanet.id, now)!;
        db.prepare('UPDATE planets SET metal = ?, crystal = ?, deuterium = ? WHERE id = ?').run(
          synced.metal + cargo.metal,
          synced.crystal + cargo.crystal,
          synced.deuterium + cargo.deuterium,
          targetPlanet.id,
        );
        sendMessage(
          m.user_id,
          'fleet',
          `Transport delivered to ${coordStr}`,
          `Delivered ${Math.floor(cargo.metal)} Metal, ${Math.floor(cargo.crystal)} Crystal, ${Math.floor(cargo.deuterium)} Deuterium to ${targetPlanet.name}.`,
        );
        if (targetPlanet.user_id !== m.user_id) {
          sendMessage(
            targetPlanet.user_id,
            'fleet',
            `Resources received at ${coordStr}`,
            `An allied fleet delivered ${Math.floor(cargo.metal)} Metal, ${Math.floor(cargo.crystal)} Crystal, ${Math.floor(cargo.deuterium)} Deuterium.`,
          );
          notifier(targetPlanet.user_id, 'state:update');
        }
      }
      db.prepare(
        `UPDATE fleet_missions SET status = 'returning', cargo_json = '{"metal":0,"crystal":0,"deuterium":0}' WHERE id = ?`,
      ).run(m.id);
    } else if (m.mission_type === 'deploy') {
      if (targetPlanet && targetPlanet.user_id === m.user_id) {
        const synced = syncPlanetResources(targetPlanet.id, now)!;
        const pShips: UnitCounts = JSON.parse(synced.ships_json);
        for (const [id, c] of Object.entries(ships)) {
          pShips[id] = (pShips[id] ?? 0) + c;
        }
        db.prepare(
          'UPDATE planets SET metal = ?, crystal = ?, deuterium = ?, ships_json = ? WHERE id = ?',
        ).run(
          synced.metal + cargo.metal,
          synced.crystal + cargo.crystal,
          synced.deuterium + cargo.deuterium,
          JSON.stringify(pShips),
          targetPlanet.id,
        );
        sendMessage(
          m.user_id,
          'fleet',
          `Fleet deployed to ${targetPlanet.name} ${coordStr}`,
          `Your fleet and cargo have stationed permanently on ${targetPlanet.name}.`,
        );
        db.prepare('DELETE FROM fleet_missions WHERE id = ?').run(m.id);
      } else {
        db.prepare(`UPDATE fleet_missions SET status = 'returning' WHERE id = ?`).run(m.id);
      }
    } else if (m.mission_type === 'colonize') {
      const user = db.prepare('SELECT techs_json FROM users WHERE id = ?').get(m.user_id) as {
        techs_json: string;
      };
      const techs: TechLevels = JSON.parse(user.techs_json);
      const planetCount = (
        db.prepare('SELECT COUNT(*) as c FROM planets WHERE user_id = ?').get(m.user_id) as {
          c: number;
        }
      ).c;
      const maxPlanets = getMaxPlanets(techs.astrophysics ?? 0);

      if (!targetPlanet && (ships.colony_ship ?? 0) >= 1 && planetCount < maxPlanets) {
        const remainingShips = { ...ships };
        remainingShips.colony_ship = (remainingShips.colony_ship ?? 1) - 1;
        if (remainingShips.colony_ship <= 0) delete remainingShips.colony_ship;

        createPlanetForUser(m.user_id, `Colony ${target.galaxy}:${target.system}:${target.position}`, target, {
          metal: 1000 + cargo.metal,
          crystal: 500 + cargo.crystal,
          deuterium: cargo.deuterium,
          buildings: {},
          ships: remainingShips,
          defenses: {},
        });
        sendMessage(
          m.user_id,
          'fleet',
          `Colony established at ${coordStr}`,
          `Your Colony Ship has founded a new world at ${coordStr}!`,
        );
        db.prepare('DELETE FROM fleet_missions WHERE id = ?').run(m.id);
      } else {
        sendMessage(
          m.user_id,
          'fleet',
          `Colonisation failed at ${coordStr}`,
          targetPlanet
            ? `Coordinates ${coordStr} are already occupied. Fleet is returning.`
            : `Astrophysics limit (${maxPlanets} planets) reached. Fleet is returning.`,
        );
        db.prepare(`UPDATE fleet_missions SET status = 'returning' WHERE id = ?`).run(m.id);
      }
    } else if (m.mission_type === 'espionage') {
      if (targetPlanet) {
        const synced = syncPlanetResources(targetPlanet.id, now)!;
        const defender = db.prepare('SELECT username, techs_json FROM users WHERE id = ?').get(
          targetPlanet.user_id,
        ) as { username: string; techs_json: string };
        const attacker = db.prepare('SELECT username, techs_json FROM users WHERE id = ?').get(
          m.user_id,
        ) as { username: string; techs_json: string };

        const defTechs: TechLevels = JSON.parse(defender.techs_json);
        const atkTechs: TechLevels = JSON.parse(attacker.techs_json);
        const probeCount = ships.espionage_probe ?? 1;
        const espDiff = (atkTechs.espionage_technology ?? 0) - (defTechs.espionage_technology ?? 0);
        const infoLevel = probeCount + espDiff * 2;

        const reportPayload = {
          targetCoords: target,
          planetName: synced.name,
          defenderName: defender.username,
          resources: {
            metal: Math.floor(synced.metal),
            crystal: Math.floor(synced.crystal),
            deuterium: Math.floor(synced.deuterium),
          },
          ships: infoLevel >= 1 ? JSON.parse(synced.ships_json) : null,
          defenses: infoLevel >= 2 ? JSON.parse(synced.defenses_json) : null,
          buildings: infoLevel >= 3 ? JSON.parse(synced.buildings_json) : null,
          techs: infoLevel >= 4 ? defTechs : null,
        };

        sendMessage(
          m.user_id,
          'espionage',
          `Espionage Report: ${synced.name} ${coordStr}`,
          `Probes scanned ${defender.username}'s planet ${synced.name} (${Math.floor(synced.metal)} M / ${Math.floor(synced.crystal)} C / ${Math.floor(synced.deuterium)} D).`,
          reportPayload,
        );
        if (targetPlanet.user_id !== m.user_id) {
          sendMessage(
            targetPlanet.user_id,
            'espionage',
            `Espionage activity detected at ${synced.name} ${coordStr}`,
            `Foreign probes from ${attacker.username} scanned your planet.`,
          );
        }
      }
      db.prepare(`UPDATE fleet_missions SET status = 'returning' WHERE id = ?`).run(m.id);
    } else if (m.mission_type === 'acs_defend') {
      if (targetPlanet) {
        const holdUntil = m.hold_until && m.hold_until > now ? m.hold_until : now + 120 * 1000;
        db.prepare(`UPDATE fleet_missions SET status = 'holding', hold_until = ? WHERE id = ?`).run(
          holdUntil,
          m.id,
        );
        sendMessage(
          m.user_id,
          'fleet',
          `ACS Defend arrived at ${targetPlanet.name} ${coordStr}`,
          `Your defending fleet has entered orbital defense around ${targetPlanet.name} ${coordStr}.`,
        );
        if (targetPlanet.user_id !== m.user_id) {
          const sender = db.prepare('SELECT username FROM users WHERE id = ?').get(m.user_id) as
            | { username: string }
            | undefined;
          sendMessage(
            targetPlanet.user_id,
            'fleet',
            `Allied ACS Defend fleet arrived at ${targetPlanet.name} ${coordStr}`,
            `Commander ${sender?.username ?? 'Ally'} stationed a defending fleet in orbit around ${targetPlanet.name}.`,
          );
          notifier(targetPlanet.user_id, 'state:update');
        }
      } else {
        db.prepare(`UPDATE fleet_missions SET status = 'returning' WHERE id = ?`).run(m.id);
      }
    } else if (
      m.mission_type === 'attack' ||
      m.mission_type === 'acs_attack' ||
      m.mission_type === 'moon_destruction'
    ) {
      if (!targetPlanet) {
        db.prepare(`UPDATE fleet_missions SET status = 'returning' WHERE id = ?`).run(m.id);
        if (m.union_id) db.prepare('DELETE FROM acs_unions WHERE id = ?').run(m.union_id);
      } else {
        const synced = syncPlanetResources(targetPlanet.id, now)!;

        // Gather all attacking fleets (single fleet OR all members of an ACS Union)
        const unionFleets = m.union_id
          ? (db
            .prepare(
              `SELECT * FROM fleet_missions WHERE union_id = ? AND status = 'outbound' ORDER BY id ASC`,
            )
            .all(m.union_id) as typeof arrivedOutbound)
          : [m];
        for (const uf of unionFleets) processedFleetIds.add(uf.id);

        const combinedAtkShips: UnitCounts = {};
        let bestAtkWeap = 0;
        let bestAtkShd = 0;
        let bestAtkArm = 0;
        let bestAtkHyper = 0;
        const atkNames: string[] = [];

        for (const uf of unionFleets) {
          const uRow = db
            .prepare('SELECT username, techs_json, character_class, breakthroughs_json FROM users WHERE id = ?')
            .get(uf.user_id) as {
            username: string;
            techs_json: string;
            character_class?: string;
            breakthroughs_json?: string;
          };
          if (uRow && !atkNames.includes(uRow.username)) atkNames.push(uRow.username);
          const uTechs: TechLevels = uRow ? JSON.parse(uRow.techs_json) : {};
          const uBt: ArtifactBreakthroughs = uRow?.breakthroughs_json ? JSON.parse(uRow.breakthroughs_json) : {};
          const uGen =
            (uRow?.character_class === 'general' ? 2 : 0) +
            (uBt.hyper_alloy_hulls ?? 0) +
            (isCoreBreakthroughsMaxed(uBt) ? 1 : 0);
          bestAtkWeap = Math.max(bestAtkWeap, (uTechs.weapon_technology ?? 0) + uGen);
          bestAtkShd = Math.max(bestAtkShd, (uTechs.shielding_technology ?? 0) + uGen);
          bestAtkArm = Math.max(bestAtkArm, (uTechs.armor_technology ?? 0) + uGen);
          bestAtkHyper = Math.max(bestAtkHyper, uTechs.hyperspace_technology ?? 0);

          const uShips: UnitCounts = JSON.parse(uf.ships_json);
          for (const [sid, cnt] of Object.entries(uShips)) {
            combinedAtkShips[sid] = (combinedAtkShips[sid] ?? 0) + cnt;
          }
        }

        const defender = db
          .prepare('SELECT username, techs_json, character_class, breakthroughs_json FROM users WHERE id = ?')
          .get(targetPlanet.user_id) as {
          username: string;
          techs_json: string;
          character_class?: string;
          breakthroughs_json?: string;
        };
        const defTechs: TechLevels = JSON.parse(defender.techs_json);
        const defBt: ArtifactBreakthroughs = defender.breakthroughs_json
          ? JSON.parse(defender.breakthroughs_json)
          : {};
        const defGeneralBonus =
          (defender.character_class === 'general' ? 2 : 0) +
          (defBt.hyper_alloy_hulls ?? 0) +
          (isCoreBreakthroughsMaxed(defBt) ? 1 : 0);
        const defShips: UnitCounts = JSON.parse(synced.ships_json);
        const defDefs: UnitCounts = JSON.parse(synced.defenses_json);

        // Include any holding ACS Defend fleets at this coordinate
        const holdingDefenders = db
          .prepare(
            `SELECT * FROM fleet_missions WHERE status = 'holding' AND target_coords_json = ?`,
          )
          .all(m.target_coords_json) as typeof arrivedOutbound;

        const combinedDefUnits: UnitCounts = { ...defShips, ...defDefs };
        let bestDefWeap = (defTechs.weapon_technology ?? 0) + defGeneralBonus;
        let bestDefShd = (defTechs.shielding_technology ?? 0) + defGeneralBonus;
        let bestDefArm = (defTechs.armor_technology ?? 0) + defGeneralBonus;
        const defNames: string[] = [defender.username];

        for (const hf of holdingDefenders) {
          const hUser = db
            .prepare('SELECT username, techs_json, character_class FROM users WHERE id = ?')
            .get(hf.user_id) as { username: string; techs_json: string; character_class?: string } | undefined;
          if (hUser && !defNames.includes(hUser.username)) defNames.push(hUser.username);
          const hTechs: TechLevels = hUser ? JSON.parse(hUser.techs_json) : {};
          const hGen = hUser?.character_class === 'general' ? 2 : 0;
          bestDefWeap = Math.max(bestDefWeap, (hTechs.weapon_technology ?? 0) + hGen);
          bestDefShd = Math.max(bestDefShd, (hTechs.shielding_technology ?? 0) + hGen);
          bestDefArm = Math.max(bestDefArm, (hTechs.armor_technology ?? 0) + hGen);
          const hShips: UnitCounts = JSON.parse(hf.ships_json);
          for (const [sid, cnt] of Object.entries(hShips)) {
            combinedDefUnits[sid] = (combinedDefUnits[sid] ?? 0) + cnt;
          }
        }

        const battle = runBattle(
          {
            units: combinedAtkShips,
            weaponsTech: bestAtkWeap,
            shieldingTech: bestAtkShd,
            armourTech: bestAtkArm,
          },
          {
            units: combinedDefUnits,
            weaponsTech: bestDefWeap,
            shieldingTech: bestDefShd,
            armourTech: bestDefArm,
          },
          {
            defenderResources: {
              metal: synced.metal,
              crystal: synced.crystal,
              deuterium: synced.deuterium,
            },
            debrisRatio: settings.debrisRatio,
            defenseRepairRate: settings.defenseRepairRate,
            attackerHyperspaceTech: bestAtkHyper,
          },
        );

        // Apportion surviving defender ships proportionally between planet and holding ACS Defend fleets
        const nextDefShips: UnitCounts = {};
        const nextDefDefs: UnitCounts = {};
        const totalStartDefShipByType: Record<string, number> = {};
        for (const [sid, cnt] of Object.entries(defShips)) {
          totalStartDefShipByType[sid] = (totalStartDefShipByType[sid] ?? 0) + cnt;
        }
        for (const hf of holdingDefenders) {
          const hShips: UnitCounts = JSON.parse(hf.ships_json);
          for (const [sid, cnt] of Object.entries(hShips)) {
            totalStartDefShipByType[sid] = (totalStartDefShipByType[sid] ?? 0) + cnt;
          }
        }

        for (const [id, count] of Object.entries(battle.defenderEnd)) {
          const def = GAME_OBJECTS_BY_ID[id];
          if (def?.category === 'defense') {
            nextDefDefs[id] = count;
          } else if (def?.category === 'ship') {
            const totalStart = totalStartDefShipByType[id] ?? 0;
            const planetShare = totalStart > 0 ? Math.round((count * (defShips[id] ?? 0)) / totalStart) : 0;
            if (planetShare > 0) nextDefShips[id] = planetShare;
          }
        }
        for (const [id, rep] of Object.entries(battle.repairedDefenses)) {
          nextDefDefs[id] = (nextDefDefs[id] ?? 0) + rep;
        }

        // Update holding ACS Defend fleets with their surviving ships
        for (const hf of holdingDefenders) {
          const hStart: UnitCounts = JSON.parse(hf.ships_json);
          const hSurvived: UnitCounts = {};
          let hTotal = 0;
          for (const [sid, cnt] of Object.entries(hStart)) {
            const totalStart = totalStartDefShipByType[sid] ?? 0;
            const endCount = battle.defenderEnd[sid] ?? 0;
            const share = totalStart > 0 ? Math.floor((endCount * cnt) / totalStart) : 0;
            if (share > 0) {
              hSurvived[sid] = share;
              hTotal += share;
            }
          }
          if (hTotal <= 0) {
            db.prepare('DELETE FROM fleet_missions WHERE id = ?').run(hf.id);
          } else {
            db.prepare('UPDATE fleet_missions SET ships_json = ? WHERE id = ?').run(
              JSON.stringify(hSurvived),
              hf.id,
            );
          }
        }

        db.prepare(
          'UPDATE planets SET metal = ?, crystal = ?, deuterium = ?, ships_json = ?, defenses_json = ? WHERE id = ?',
        ).run(
          Math.max(0, synced.metal - battle.loot.metal),
          Math.max(0, synced.crystal - battle.loot.crystal),
          Math.max(0, synced.deuterium - battle.loot.deuterium),
          JSON.stringify(nextDefShips),
          JSON.stringify(nextDefDefs),
          targetPlanet.id,
        );

        // Spawn Wreck Field for defender if Space Dock >= 1 and ships were lost
        const defBuildings: BuildingLevels = JSON.parse(synced.buildings_json);
        const dockLvl = defBuildings.space_dock ?? 0;
        if (dockLvl >= 1) {
          const repairRate = getSpaceDockRepairRate(
            dockLvl,
            (defender.character_class ?? 'none') as CharacterClassId,
          );
          const wreckShips: UnitCounts = {};
          let totalWreck = 0;
          for (const [id, startCnt] of Object.entries(defShips)) {
            if (id === 'solar_satellite') continue;
            const lost = Math.max(0, startCnt - (nextDefShips[id] ?? 0));
            const salvaged = Math.floor(lost * repairRate);
            if (salvaged > 0) {
              wreckShips[id] = salvaged;
              totalWreck += salvaged;
            }
          }
          if (totalWreck > 0) {
            db.prepare(
              `INSERT INTO wreck_fields (planet_id, user_id, ships_json, status, started_at, completes_at, expires_at)
               VALUES (?, ?, ?, 'active', 0, 0, ?)
               ON CONFLICT(planet_id) DO UPDATE SET
                 ships_json = excluded.ships_json,
                 status = 'active',
                 expires_at = excluded.expires_at`,
            ).run(targetPlanet.id, targetPlanet.user_id, JSON.stringify(wreckShips), now + 72 * 3600 * 1000);
          }
        }

        // Update debris field
        if (battle.debris.metal > 0 || battle.debris.crystal > 0) {
          db.prepare(
            `INSERT INTO debris_fields (galaxy, system, position, metal, crystal)
             VALUES (?, ?, ?, ?, ?)
             ON CONFLICT(galaxy, system, position) DO UPDATE SET
               metal = metal + excluded.metal,
               crystal = crystal + excluded.crystal`,
          ).run(target.galaxy, target.system, target.position, battle.debris.metal, battle.debris.crystal);
        }

        // Moon formation roll from battle debris (skip if this was already a Moon Destruction mission)
        if (m.mission_type !== 'moon_destruction' && battle.moonChance > 0) {
          const existingMoon = db
            .prepare('SELECT id FROM moons WHERE planet_id = ?')
            .get(targetPlanet.id);
          if (!existingMoon && Math.random() * 100 < battle.moonChance) {
            const diameter = 3000 + Math.floor(battle.moonChance * 250 + Math.random() * 1500);
            db.prepare(
              `INSERT INTO moons (user_id, planet_id, name, galaxy, system, position, diameter, max_fields, buildings_json, last_jump_at, created_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, 1, '{}', 0, ?)`,
            ).run(
              targetPlanet.user_id,
              targetPlanet.id,
              `${synced.name} Moon`,
              target.galaxy,
              target.system,
              target.position,
              diameter,
              now,
            );
            sendMessage(
              targetPlanet.user_id,
              'system',
              `A Moon has formed at ${coordStr}!`,
              `The massive debris field around ${synced.name} coalesced into a new Moon (diameter ${diameter} km)!`,
            );
            postGalaxyNews(`A new Moon formed in orbit around ${synced.name} ${coordStr}!`);
          }
        }

        // Moon Destruction Graviton Roll
        let moonDestructionNote = '';
        let fleetObliteratedByGraviton = false;
        if (
          m.mission_type === 'moon_destruction' &&
          battle.winner === 'attacker' &&
          (battle.attackerEnd.deathstar ?? 0) > 0
        ) {
          const targetMoon = db
            .prepare('SELECT * FROM moons WHERE galaxy = ? AND system = ? AND position = ?')
            .get(target.galaxy, target.system, target.position) as
            | { id: number; name: string; diameter: number; user_id: number }
            | undefined;
          if (targetMoon) {
            const { moonDestroyChance, deathstarLossChance } = calculateMoonDestructionChances(
              targetMoon.diameter,
              battle.attackerEnd.deathstar,
            );
            const destroyedMoon = Math.random() * 100 < moonDestroyChance;
            const lostFleet = Math.random() * 100 < deathstarLossChance;

            if (destroyedMoon) {
              db.prepare('DELETE FROM moons WHERE id = ?').run(targetMoon.id);
              postGalaxyNews(
                `💥 Moon ${targetMoon.name} ${coordStr} was obliterated by a Deathstar graviton beam!`,
              );
            }
            if (lostFleet) {
              fleetObliteratedByGraviton = true;
            }
            moonDestructionNote = ` [MOON DESTRUCTION (${moonDestroyChance}% chance): ${destroyedMoon ? `MOON ${targetMoon.name} DESTROYED!` : 'Moon survived the graviton shockwave.'
              } Backfire (${deathstarLossChance}%): ${lostFleet ? 'Graviton backlash annihilated the attacking Deathstar fleet!' : 'Attacking fleet escaped intact.'
              }]`;
          }
        }

        const atkLabel = atkNames.join(' + ');
        const defLabel = defNames.join(' + ');
        const missionTag =
          m.mission_type === 'moon_destruction'
            ? 'Moon Destruction'
            : unionFleets.length > 1
              ? 'ACS Joint Combat'
              : 'Combat';
        const reportSubject = `${missionTag} Report ${coordStr} — ${battle.winner === 'attacker'
          ? 'Attacker Victory'
          : battle.winner === 'defender'
            ? 'Defender Victory'
            : 'Draw'
          }`;
        const reportSummary = `${atkLabel} attacked ${defLabel} at ${synced.name} ${coordStr}. Loot: ${battle.loot.metal} M, ${battle.loot.crystal} C, ${battle.loot.deuterium} D. Debris: ${battle.debris.metal} M, ${battle.debris.crystal} C.${moonDestructionNote}`;

        const reportPayload = {
          attackerName: atkLabel,
          defenderName: defLabel,
          planetName: synced.name,
          coords: target,
          battle,
        };

        const notifiedUsers = new Set<number>();
        for (const uf of unionFleets) {
          if (!notifiedUsers.has(uf.user_id)) {
            sendMessage(uf.user_id, 'combat', reportSubject, reportSummary, reportPayload);
            notifier(uf.user_id, 'state:update');
            notifiedUsers.add(uf.user_id);
          }
        }
        if (!notifiedUsers.has(targetPlanet.user_id)) {
          sendMessage(targetPlanet.user_id, 'combat', reportSubject, reportSummary, reportPayload);
          notifier(targetPlanet.user_id, 'state:update');
          notifiedUsers.add(targetPlanet.user_id);
        }
        for (const hf of holdingDefenders) {
          if (!notifiedUsers.has(hf.user_id)) {
            sendMessage(hf.user_id, 'combat', reportSubject, reportSummary, reportPayload);
            notifier(hf.user_id, 'state:update');
            notifiedUsers.add(hf.user_id);
          }
        }

        // Apportion surviving attacker ships & loot back to each attacking fleet
        const totalAtkStartCount = Object.values(combinedAtkShips).reduce((a, b) => a + b, 0);
        for (const uf of unionFleets) {
          if (fleetObliteratedByGraviton) {
            db.prepare('DELETE FROM fleet_missions WHERE id = ?').run(uf.id);
            continue;
          }
          const uStart: UnitCounts = JSON.parse(uf.ships_json);
          const uCargo: Resources = JSON.parse(uf.cargo_json);
          const uStartTotal = Object.values(uStart).reduce((a, b) => a + b, 0);
          const shareRatio = totalAtkStartCount > 0 ? uStartTotal / totalAtkStartCount : 1;

          const uSurvived: UnitCounts = {};
          let uSurvCount = 0;
          if (unionFleets.length === 1) {
            for (const [sid, cnt] of Object.entries(battle.attackerEnd)) {
              if (cnt > 0) {
                uSurvived[sid] = cnt;
                uSurvCount += cnt;
              }
            }
          } else {
            for (const [sid, cnt] of Object.entries(uStart)) {
              const totalOfType = combinedAtkShips[sid] ?? 0;
              const endOfType = battle.attackerEnd[sid] ?? 0;
              const sCnt = totalOfType > 0 ? Math.round((endOfType * cnt) / totalOfType) : 0;
              if (sCnt > 0) {
                uSurvived[sid] = sCnt;
                uSurvCount += sCnt;
              }
            }
          }

          if (uSurvCount <= 0) {
            db.prepare('DELETE FROM fleet_missions WHERE id = ?').run(uf.id);
          } else {
            const returnCargo: Resources = {
              metal: uCargo.metal + Math.floor(battle.loot.metal * shareRatio),
              crystal: uCargo.crystal + Math.floor(battle.loot.crystal * shareRatio),
              deuterium: uCargo.deuterium + Math.floor(battle.loot.deuterium * shareRatio),
            };
            db.prepare(
              `UPDATE fleet_missions SET status = 'returning', ships_json = ?, cargo_json = ?, union_id = NULL WHERE id = ?`,
            ).run(JSON.stringify(uSurvived), JSON.stringify(returnCargo), uf.id);
          }
        }

        if (m.union_id) {
          db.prepare('DELETE FROM acs_unions WHERE id = ?').run(m.union_id);
        }
        recalculateHighscores();
      }
    } else if (m.mission_type === 'recycle') {
      const df = db
        .prepare('SELECT metal, crystal FROM debris_fields WHERE galaxy = ? AND system = ? AND position = ?')
        .get(target.galaxy, target.system, target.position) as
        | { metal: number; crystal: number }
        | undefined;
      const recyclers = ships.recycler ?? 0;
      const cap = recyclers * 20000;
      let harvestedM = 0;
      let harvestedC = 0;
      if (df && cap > 0) {
        const half = Math.floor(cap / 2);
        harvestedM = Math.min(Math.floor(df.metal), half);
        harvestedC = Math.min(Math.floor(df.crystal), cap - harvestedM);
        const remCap = cap - harvestedM - harvestedC;
        if (remCap > 0) {
          const extraM = Math.min(Math.floor(df.metal) - harvestedM, remCap);
          harvestedM += extraM;
        }
        const newM = Math.max(0, df.metal - harvestedM);
        const newC = Math.max(0, df.crystal - harvestedC);
        if (newM <= 0 && newC <= 0) {
          db.prepare('DELETE FROM debris_fields WHERE galaxy = ? AND system = ? AND position = ?').run(
            target.galaxy,
            target.system,
            target.position,
          );
        } else {
          db.prepare(
            'UPDATE debris_fields SET metal = ?, crystal = ? WHERE galaxy = ? AND system = ? AND position = ?',
          ).run(newM, newC, target.galaxy, target.system, target.position);
        }
      }
      sendMessage(
        m.user_id,
        'fleet',
        `Debris harvested at ${coordStr}`,
        `Recyclers collected ${harvestedM} Metal and ${harvestedC} Crystal.`,
      );
      db.prepare(`UPDATE fleet_missions SET status = 'returning', cargo_json = ? WHERE id = ?`).run(
        JSON.stringify({
          metal: cargo.metal + harvestedM,
          crystal: cargo.crystal + harvestedC,
          deuterium: cargo.deuterium,
        }),
        m.id,
      );
    } else if (m.mission_type === 'expedition') {
      const expUser = db.prepare('SELECT character_class FROM users WHERE id = ?').get(m.user_id) as
        | { character_class?: string }
        | undefined;
      const expMult = expUser?.character_class === 'discoverer' ? 1.5 : 1.0;
      const roll = Math.random();
      let newCargo = { ...cargo };
      let newShips = { ...ships };
      if (roll < 0.4) {
        const metalGain = Math.floor((5000 + Math.random() * 15000) * settings.economySpeed * 0.4 * expMult);
        const crystalGain = Math.floor((3000 + Math.random() * 8000) * settings.economySpeed * 0.4 * expMult);
        newCargo.metal += metalGain;
        newCargo.crystal += crystalGain;
        sendMessage(
          m.user_id,
          'expedition',
          `Expedition Discovery ${coordStr}`,
          `Your expedition salvaged an abandoned asteroid freighter containing ${metalGain} Metal and ${crystalGain} Crystal!`,
        );
      } else if (roll < 0.65) {
        const dmGain = Math.floor((250 + Math.random() * 750) * expMult);
        const artGain = Math.random() < 0.6 ? (Math.random() < 0.3 ? 2 : 1) : 0;
        db.prepare(
          'UPDATE users SET dark_matter = dark_matter + ?, artifacts = COALESCE(artifacts, 0) + ? WHERE id = ?',
        ).run(dmGain, artGain, m.user_id);
        sendMessage(
          m.user_id,
          'expedition',
          `Dark Matter & Artifact Anomaly ${coordStr}`,
          `Your science officers harvested ${dmGain} Dark Matter${
            artGain > 0 ? ` and recovered ${artGain} Ancient Artifact${artGain > 1 ? 's' : ''}` : ''
          } from a subspace anomaly!`,
        );
      } else if (roll < 0.82) {
        const bonusShips = Math.floor((2 + Math.random() * 6) * expMult);
        newShips.light_fighter = (newShips.light_fighter ?? 0) + bonusShips;
        sendMessage(
          m.user_id,
          'expedition',
          `Derelict Ships Recovered ${coordStr}`,
          `Your expedition repaired and recruited ${bonusShips} Light Fighters from a drifting hull.`,
        );
      } else {
        sendMessage(
          m.user_id,
          'expedition',
          `Expedition Log ${coordStr}`,
          `Deep space sensors detected only stellar dust. Your fleet is returning safely.`,
        );
      }
      db.prepare(
        `UPDATE fleet_missions SET status = 'returning', ships_json = ?, cargo_json = ? WHERE id = ?`,
      ).run(JSON.stringify(newShips), JSON.stringify(newCargo), m.id);
    }

    notifier(m.user_id, 'state:update');
  }

  // Returning arrivals
  const arrivedReturning = db
    .prepare(
      `SELECT * FROM fleet_missions WHERE status = 'returning' AND return_at <= ? ORDER BY return_at ASC`,
    )
    .all(now) as {
      id: number;
      user_id: number;
      origin_planet_id: number;
      ships_json: string;
      cargo_json: string;
    }[];

  for (const m of arrivedReturning) {
    const origin = syncPlanetResources(m.origin_planet_id, now);
    if (origin) {
      const pShips: UnitCounts = JSON.parse(origin.ships_json);
      const retShips: UnitCounts = JSON.parse(m.ships_json);
      const retCargo: Resources = JSON.parse(m.cargo_json);
      for (const [id, c] of Object.entries(retShips)) {
        pShips[id] = (pShips[id] ?? 0) + c;
      }
      db.prepare(
        'UPDATE planets SET metal = ?, crystal = ?, deuterium = ?, ships_json = ? WHERE id = ?',
      ).run(
        origin.metal + retCargo.metal,
        origin.crystal + retCargo.crystal,
        origin.deuterium + retCargo.deuterium,
        JSON.stringify(pShips),
        origin.id,
      );
    }
    db.prepare('DELETE FROM fleet_missions WHERE id = ?').run(m.id);
    notifier(m.user_id, 'state:update');
  }
}

export function recalculateHighscores(): void {
  const users = db.prepare('SELECT id, techs_json FROM users').all() as {
    id: number;
    techs_json: string;
  }[];

  const updateStmt = db.prepare(
    'UPDATE users SET score_economy = ?, score_research = ?, score_military = ?, score_total = ? WHERE id = ?',
  );

  for (const u of users) {
    const techs: TechLevels = JSON.parse(u.techs_json);
    let researchPts = 0;
    for (const [id, lvl] of Object.entries(techs)) {
      for (let l = 1; l <= lvl; l++) {
        const c = getUpgradeCost(id, l);
        researchPts += (c.metal + c.crystal + c.deuterium) / 1000;
      }
    }

    const planets = db
      .prepare('SELECT buildings_json, ships_json, defenses_json FROM planets WHERE user_id = ?')
      .all(u.id) as { buildings_json: string; ships_json: string; defenses_json: string }[];

    let ecoPts = 0;
    let milPts = 0;

    for (const p of planets) {
      const buildings: BuildingLevels = JSON.parse(p.buildings_json);
      for (const [id, lvl] of Object.entries(buildings)) {
        for (let l = 1; l <= lvl; l++) {
          const c = getUpgradeCost(id, l);
          ecoPts += (c.metal + c.crystal + c.deuterium) / 1000;
        }
      }
      const ships: UnitCounts = JSON.parse(p.ships_json);
      for (const [id, cnt] of Object.entries(ships)) {
        const def = GAME_OBJECTS_BY_ID[id];
        if (!def) continue;
        const pts = ((def.baseCost.metal + def.baseCost.crystal + def.baseCost.deuterium) * cnt) / 1000;
        if (id === 'small_cargo' || id === 'large_cargo' || id === 'colony_ship' || id === 'recycler' || id === 'solar_satellite') {
          ecoPts += pts * 0.5;
          milPts += pts * 0.5;
        } else {
          milPts += pts;
        }
      }
      const defs: UnitCounts = JSON.parse(p.defenses_json);
      for (const [id, cnt] of Object.entries(defs)) {
        const def = GAME_OBJECTS_BY_ID[id];
        if (!def) continue;
        milPts += ((def.baseCost.metal + def.baseCost.crystal + def.baseCost.deuterium) * cnt) / 1000;
      }
    }

    const eco = Math.floor(ecoPts);
    const res = Math.floor(researchPts);
    const mil = Math.floor(milPts);
    const total = eco + res + mil;
    updateStmt.run(eco, res, mil, total, u.id);

    // Record score history snapshot at most once every 5 minutes (or first entry)
    const lastHist = db
      .prepare('SELECT recorded_at, score_total FROM score_history WHERE user_id = ? ORDER BY id DESC LIMIT 1')
      .get(u.id) as { recorded_at: number; score_total: number } | undefined;
    const now = Date.now();
    if (!lastHist || now - lastHist.recorded_at >= 5 * 60 * 1000 || lastHist.score_total !== total) {
      if (!lastHist || now - lastHist.recorded_at >= 60 * 1000) {
        db.prepare(
          `INSERT INTO score_history (user_id, score_economy, score_research, score_military, score_total, recorded_at)
           VALUES (?, ?, ?, ?, ?, ?)`,
        ).run(u.id, eco, res, mil, total, now);
        // Keep last 72 snapshots per user
        db.prepare(
          `DELETE FROM score_history WHERE user_id = ? AND id NOT IN (
             SELECT id FROM score_history WHERE user_id = ? ORDER BY id DESC LIMIT 72
           )`,
        ).run(u.id, u.id);
      }
    }
  }
}

export function executeSupplyRoute(routeId: number, now = Date.now()): { dispatched: boolean; reason?: string } {
  const route = db
    .prepare('SELECT * FROM supply_routes WHERE id = ?')
    .get(routeId) as
    | {
      id: number;
      user_id: number;
      name: string;
      origin_planet_id: number;
      target_planet_id: number;
      interval_minutes: number;
      reserve_pct: number;
    }
    | undefined;
  if (!route) return { dispatched: false, reason: 'Route not found.' };

  const nextRunAt = now + Math.max(1, route.interval_minutes) * 60 * 1000;
  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(route.user_id) as UserRow | undefined;
  const origin = syncPlanetResources(route.origin_planet_id, now);
  const target = db.prepare('SELECT * FROM planets WHERE id = ?').get(route.target_planet_id) as
    | PlanetRow
    | undefined;

  if (!user || !origin || !target) {
    db.prepare('UPDATE supply_routes SET next_run_at = ? WHERE id = ?').run(nextRunAt, route.id);
    return { dispatched: false, reason: 'Origin or target planet missing.' };
  }

  const techs: TechLevels = JSON.parse(user.techs_json);
  const charClass = (user.character_class ?? 'none') as CharacterClassId;
  const activeFleets = (
    db.prepare('SELECT COUNT(*) as c FROM fleet_missions WHERE user_id = ?').get(user.id) as {
      c: number;
    }
  ).c;
  if (activeFleets >= getMaxFleetSlots(techs.computer_technology ?? 0, charClass)) {
    db.prepare('UPDATE supply_routes SET next_run_at = ? WHERE id = ?').run(nextRunAt, route.id);
    return { dispatched: false, reason: 'All fleet slots busy.' };
  }

  const pShips: UnitCounts = JSON.parse(origin.ships_json);
  const largeAvail = pShips.large_cargo ?? 0;
  const smallAvail = pShips.small_cargo ?? 0;
  if (largeAvail + smallAvail <= 0) {
    db.prepare('UPDATE supply_routes SET next_run_at = ? WHERE id = ?').run(nextRunAt, route.id);
    return { dispatched: false, reason: 'No cargo ships stationed on origin planet.' };
  }

  const keepRatio = Math.max(0, Math.min(90, route.reserve_pct)) / 100;
  const sendableM = Math.floor(origin.metal * (1 - keepRatio));
  const sendableC = Math.floor(origin.crystal * (1 - keepRatio));
  const totalWanted = sendableM + sendableC;
  if (totalWanted < 500) {
    db.prepare('UPDATE supply_routes SET next_run_at = ? WHERE id = ?').run(nextRunAt, route.id);
    return { dispatched: false, reason: 'Surplus resources below 500.' };
  }

  // Pick minimum cargo ships needed (prefer Large Cargo first)
  const hyperBonus = (1 + 0.05 * (techs.hyperspace_technology ?? 0)) * (charClass === 'collector' ? 1.25 : 1.0);
  const lcCap = Math.floor(25000 * hyperBonus);
  const scCap = Math.floor(5000 * hyperBonus);

  const chosenShips: UnitCounts = {};
  let remNeed = totalWanted;
  const useLc = Math.min(largeAvail, Math.ceil(remNeed / Math.max(1, lcCap)));
  if (useLc > 0) {
    chosenShips.large_cargo = useLc;
    remNeed = Math.max(0, remNeed - useLc * lcCap);
  }
  if (remNeed > 0 && smallAvail > 0) {
    const useSc = Math.min(smallAvail, Math.ceil(remNeed / Math.max(1, scCap)));
    if (useSc > 0) chosenShips.small_cargo = useSc;
  }

  const settings = getUniverseSettings();
  const originCoords = { galaxy: origin.galaxy, system: origin.system, position: origin.position };
  const targetCoords = { galaxy: target.galaxy, system: target.system, position: target.position };
  const flight = calculateFleetFlight(
    originCoords,
    targetCoords,
    chosenShips,
    techs,
    settings.fleetSpeed,
    100,
    charClass,
  );

  if (origin.deuterium < flight.fuel) {
    db.prepare('UPDATE supply_routes SET next_run_at = ? WHERE id = ?').run(nextRunAt, route.id);
    return { dispatched: false, reason: `Insufficient Deuterium for fuel (${flight.fuel} needed).` };
  }

  const cargoM = Math.min(sendableM, flight.cargoCapacity);
  const cargoC = Math.min(sendableC, Math.max(0, flight.cargoCapacity - cargoM));

  for (const [id, cnt] of Object.entries(chosenShips)) {
    pShips[id] = (pShips[id] ?? 0) - cnt;
    if (pShips[id] <= 0) delete pShips[id];
  }

  db.prepare('UPDATE planets SET metal = ?, crystal = ?, deuterium = ?, ships_json = ? WHERE id = ?').run(
    origin.metal - cargoM,
    origin.crystal - cargoC,
    origin.deuterium - flight.fuel,
    JSON.stringify(pShips),
    origin.id,
  );

  const arrivesAt = now + flight.durationSeconds * 1000;
  const returnAt = arrivesAt + flight.durationSeconds * 1000;
  db.prepare(
    `INSERT INTO fleet_missions (user_id, origin_planet_id, origin_coords_json, target_coords_json, mission_type, ships_json, cargo_json, status, departed_at, arrives_at, return_at)
     VALUES (?, ?, ?, ?, 'transport', ?, ?, 'outbound', ?, ?, ?)`,
  ).run(
    user.id,
    origin.id,
    JSON.stringify(originCoords),
    JSON.stringify(targetCoords),
    JSON.stringify(chosenShips),
    JSON.stringify({ metal: cargoM, crystal: cargoC, deuterium: 0 }),
    now,
    arrivesAt,
    returnAt,
  );

  db.prepare('UPDATE supply_routes SET last_run_at = ?, next_run_at = ? WHERE id = ?').run(
    now,
    nextRunAt,
    route.id,
  );
  notifier(user.id, 'state:update');
  return { dispatched: true };
}

export function processSupplyRoutes(now = Date.now()): void {
  const due = db
    .prepare('SELECT id FROM supply_routes WHERE enabled = 1 AND next_run_at <= ?')
    .all(now) as { id: number }[];
  for (const r of due) {
    executeSupplyRoute(r.id, now);
  }
}

function postGalaxyNews(body: string): void {
  db.prepare(
    'INSERT INTO chat_messages (user_id, username, body, created_at) VALUES (0, ?, ?, ?)',
  ).run('[GALAXY NEWS]', body, Date.now());
}

export function spawnAiEmpire(options: {
  username?: string;
  personality: 'miner' | 'raider' | 'balanced';
  tier: 'starter' | 'midgame' | 'titan';
}): { userId: number; username: string; coords: Coordinates } {
  const prefixes = ['Nova', 'Orion', 'Kestrel', 'Solaris', 'Hyperion', 'Valhalla', 'Obsidian', 'Zenith', 'Draco', 'Cygnus'];
  const suffixes = ['Dominion', 'Cartel', 'Armada', 'Coalition', 'Consortium', 'Legion', 'Republic', 'Vanguard'];

  let name = (options.username ?? '').trim();
  if (!name) {
    for (let i = 0; i < 20; i++) {
      const candidate = `${prefixes[Math.floor(Math.random() * prefixes.length)]} ${suffixes[Math.floor(Math.random() * suffixes.length)]}`;
      const exists = db.prepare('SELECT id FROM users WHERE LOWER(username) = LOWER(?)').get(candidate);
      if (!exists) {
        name = candidate;
        break;
      }
    }
    if (!name) name = `AI Empire ${Math.floor(100 + Math.random() * 900)}`;
  }

  const tierPresets = {
    starter: {
      res: { metal: 8000, crystal: 5000, deuterium: 2000 },
      buildings: { metal_mine: 5, crystal_mine: 4, deuterium_synthesizer: 3, solar_plant: 6, robot_factory: 2, shipyard: 2, research_lab: 2 },
      ships: { light_fighter: 6, small_cargo: 4, espionage_probe: 2 },
      defenses: { rocket_launcher: 8, light_laser: 4 },
      techs: { energy_technology: 2, combustion_drive: 2, armor_technology: 2, espionage_technology: 2 },
    },
    midgame: {
      res: { metal: 45000, crystal: 30000, deuterium: 15000 },
      buildings: { metal_mine: 10, crystal_mine: 9, deuterium_synthesizer: 7, solar_plant: 12, robot_factory: 5, shipyard: 6, research_lab: 6 },
      ships: { light_fighter: 30, heavy_fighter: 10, cruiser: 8, large_cargo: 6, recycler: 3, espionage_probe: 6 },
      defenses: { rocket_launcher: 30, light_laser: 20, heavy_laser: 8, small_shield_dome: 1 },
      techs: { energy_technology: 6, laser_technology: 6, ion_technology: 3, combustion_drive: 6, impulse_drive: 5, weapon_technology: 5, shielding_technology: 4, armor_technology: 5, espionage_technology: 4, astrophysics: 2 },
    },
    titan: {
      res: { metal: 250000, crystal: 180000, deuterium: 90000 },
      buildings: { metal_mine: 16, crystal_mine: 14, deuterium_synthesizer: 12, solar_plant: 18, robot_factory: 8, shipyard: 9, research_lab: 8 },
      ships: { light_fighter: 90, cruiser: 25, battle_ship: 15, battlecruiser: 8, destroyer: 4, large_cargo: 15, recycler: 10, espionage_probe: 10 },
      defenses: { rocket_launcher: 80, light_laser: 50, heavy_laser: 20, gauss_cannon: 8, plasma_turret: 3, small_shield_dome: 1, large_shield_dome: 1 },
      techs: { energy_technology: 8, laser_technology: 12, ion_technology: 5, plasma_technology: 7, hyperspace_technology: 5, combustion_drive: 8, impulse_drive: 7, hyperspace_drive: 6, weapon_technology: 8, shielding_technology: 8, armor_technology: 8, espionage_technology: 6, astrophysics: 4 },
    },
  };

  const preset = tierPresets[options.tier];
  const res = db
    .prepare(
      `INSERT INTO users (username, password_hash, is_admin, is_bot, bot_personality, dark_matter, techs_json, created_at)
       VALUES (?, 'BOT_LOCKED', 0, 1, ?, 0, ?, ?)`,
    )
    .run(name, options.personality, JSON.stringify(preset.techs), Date.now());
  const userId = Number(res.lastInsertRowid);
  const coords = findFreeCoordinates();
  createPlanetForUser(userId, `${name.split(' ')[0]} Prime`, coords, {
    metal: preset.res.metal,
    crystal: preset.res.crystal,
    deuterium: preset.res.deuterium,
    buildings: preset.buildings,
    ships: preset.ships,
    defenses: preset.defenses,
  });
  recalculateHighscores();
  postGalaxyNews(`New ${options.tier.toUpperCase()} AI empire "${name}" (${options.personality}) entered the sector at [${coords.galaxy}:${coords.system}:${coords.position}].`);
  return { userId, username: name, coords };
}

export function runAiBotTick(now = Date.now()): { actionsTaken: number } {
  const settings = getUniverseSettings();
  if (!settings.aiEnabled) return { actionsTaken: 0 };

  let actionsTaken = 0;
  const bots = db.prepare('SELECT * FROM users WHERE is_bot = 1').all() as UserRow[];

  for (const bot of bots) {
    const planets = db.prepare('SELECT id FROM planets WHERE user_id = ?').all(bot.id) as {
      id: number;
    }[];
    const techs: TechLevels = JSON.parse(bot.techs_json);

    // 1. Empire-wide Research decision (if idle)
    const hasResearch = db.prepare('SELECT id FROM research_queue WHERE user_id = ?').get(bot.id);
    if (!hasResearch && planets.length > 0) {
      const home = syncPlanetResources(planets[0].id, now);
      if (home) {
        const homeBuildings: BuildingLevels = JSON.parse(home.buildings_json);
        const researchPool =
          bot.bot_personality === 'raider'
            ? ['weapon_technology', 'shielding_technology', 'armor_technology', 'combustion_drive', 'impulse_drive', 'espionage_technology', 'hyperspace_drive', 'ion_technology']
            : bot.bot_personality === 'miner'
              ? ['energy_technology', 'plasma_technology', 'astrophysics', 'computer_technology', 'laser_technology', 'ion_technology']
              : ['energy_technology', 'combustion_drive', 'impulse_drive', 'weapon_technology', 'shielding_technology', 'armor_technology', 'astrophysics', 'espionage_technology'];
        const pickId = researchPool[Math.floor(Math.random() * researchPool.length)];
        const nextLvl = (techs[pickId] ?? 0) + 1;
        const req = checkRequirements(pickId, homeBuildings, techs);
        const cost = getUpgradeCost(pickId, nextLvl);
        if (
          req.met &&
          home.metal >= cost.metal &&
          home.crystal >= cost.crystal &&
          home.deuterium >= cost.deuterium
        ) {
          const durSec = getResearchDurationSeconds(
            cost,
            homeBuildings.research_lab ?? 1,
            settings.researchSpeed,
          );
          db.prepare('UPDATE planets SET metal = ?, crystal = ?, deuterium = ? WHERE id = ?').run(
            home.metal - cost.metal,
            home.crystal - cost.crystal,
            home.deuterium - cost.deuterium,
            home.id,
          );
          db.prepare(
            `INSERT INTO research_queue (user_id, planet_id, object_id, target_level, started_at, completes_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
          ).run(bot.id, home.id, pickId, nextLvl, now, now + durSec * 1000);
          actionsTaken++;
        }
      }
    }

    for (const { id: planetId } of planets) {
      const planet = syncPlanetResources(planetId, now);
      if (!planet) continue;
      const buildings: BuildingLevels = JSON.parse(planet.buildings_json);
      const ships: UnitCounts = JSON.parse(planet.ships_json);

      // 2. Building upgrade decision
      const hasBuild = db.prepare('SELECT id FROM build_queue WHERE planet_id = ?').get(planetId);
      if (!hasBuild) {
        const prod = calculateProduction(
          buildings,
          techs,
          ships.solar_satellite ?? 0,
          planet.temp_max,
          settings.economySpeed,
        );
        let targetId = 'metal_mine';
        if (prod.energyBalance < 0) {
          targetId = 'solar_plant';
        } else if (planet.metal > prod.storageCapacity.metal * 0.85) {
          targetId = 'metal_store';
        } else if (planet.crystal > prod.storageCapacity.crystal * 0.85) {
          targetId = 'crystal_store';
        } else {
          const priority =
            bot.bot_personality === 'raider'
              ? ['shipyard', 'robot_factory', 'metal_mine', 'crystal_mine', 'deuterium_synthesizer', 'research_lab']
              : ['metal_mine', 'crystal_mine', 'deuterium_synthesizer', 'solar_plant', 'robot_factory', 'research_lab'];
          targetId = priority[Math.floor(Math.random() * priority.length)];
        }
        const nextLevel = (buildings[targetId] ?? 0) + 1;
        const req = checkRequirements(targetId, buildings, techs);
        const cost = getUpgradeCost(targetId, nextLevel);
        if (
          req.met &&
          planet.metal >= cost.metal &&
          planet.crystal >= cost.crystal &&
          planet.deuterium >= cost.deuterium
        ) {
          const durSec = getBuildingDurationSeconds(
            cost,
            buildings.robot_factory ?? 0,
            buildings.nano_factory ?? 0,
            settings.economySpeed,
          );
          db.prepare('UPDATE planets SET metal = ?, crystal = ?, deuterium = ? WHERE id = ?').run(
            planet.metal - cost.metal,
            planet.crystal - cost.crystal,
            planet.deuterium - cost.deuterium,
            planetId,
          );
          db.prepare(
            `INSERT INTO build_queue (planet_id, user_id, object_id, target_level, started_at, completes_at)
             VALUES (?, ?, ?, ?, ?, ?)`,
          ).run(planetId, bot.id, targetId, nextLevel, now, now + durSec * 1000);
          actionsTaken++;
        }
      }

      // 3. Shipyard / Defense production
      const hasUnit = db.prepare('SELECT id FROM unit_queue WHERE planet_id = ?').get(planetId);
      if (!hasUnit && Math.random() < 0.5) {
        const unitPool =
          bot.bot_personality === 'raider'
            ? ['light_fighter', 'heavy_fighter', 'cruiser', 'battle_ship', 'small_cargo', 'espionage_probe', 'recycler']
            : bot.bot_personality === 'miner'
              ? ['rocket_launcher', 'light_laser', 'heavy_laser', 'small_cargo', 'large_cargo', 'colony_ship', 'recycler']
              : ['light_fighter', 'cruiser', 'rocket_launcher', 'light_laser', 'gauss_cannon', 'colony_ship', 'recycler'];
        const unitId = unitPool[Math.floor(Math.random() * unitPool.length)];
        const req = checkRequirements(unitId, buildings, techs);
        const def = GAME_OBJECTS_BY_ID[unitId];
        const qty = unitId === 'colony_ship' || unitId === 'recycler' ? 1 : 2;
        if (
          req.met &&
          def &&
          planet.metal >= def.baseCost.metal * qty &&
          planet.crystal >= def.baseCost.crystal * qty &&
          planet.deuterium >= def.baseCost.deuterium * qty
        ) {
          const unitDurMs =
            getUnitDurationSeconds(
              def,
              buildings.shipyard ?? 1,
              buildings.nano_factory ?? 0,
              settings.economySpeed,
            ) * 1000;
          db.prepare('UPDATE planets SET metal = ?, crystal = ?, deuterium = ? WHERE id = ?').run(
            planet.metal - def.baseCost.metal * qty,
            planet.crystal - def.baseCost.crystal * qty,
            planet.deuterium - def.baseCost.deuterium * qty,
            planetId,
          );
          db.prepare(
            `INSERT INTO unit_queue (planet_id, user_id, object_id, quantity, remaining, unit_duration_ms, next_unit_at)
             VALUES (?, ?, ?, ?, ?, ?, ?)`,
          ).run(planetId, bot.id, unitId, qty, qty, unitDurMs, now + unitDurMs);
          actionsTaken++;
        }
      }

      // 4. Autonomous Colonization (up to 3 planets per bot)
      const maxBotPlanets = Math.min(3, getMaxPlanets(techs.astrophysics ?? 0));
      if (planets.length < maxBotPlanets && (ships.colony_ship ?? 0) >= 1) {
        const target = findFreeCoordinates(planet.galaxy);
        const originCoords = { galaxy: planet.galaxy, system: planet.system, position: planet.position };
        const flight = calculateFleetFlight(originCoords, target, { colony_ship: 1 }, techs, settings.fleetSpeed);
        if (planet.deuterium >= flight.fuel) {
          ships.colony_ship -= 1;
          if (ships.colony_ship <= 0) delete ships.colony_ship;
          db.prepare('UPDATE planets SET deuterium = ?, ships_json = ? WHERE id = ?').run(
            planet.deuterium - flight.fuel,
            JSON.stringify(ships),
            planetId,
          );
          const arrivesAt = now + flight.durationSeconds * 1000;
          db.prepare(
            `INSERT INTO fleet_missions (user_id, origin_planet_id, origin_coords_json, target_coords_json, mission_type, ships_json, cargo_json, status, departed_at, arrives_at, return_at)
             VALUES (?, ?, ?, ?, 'colonize', '{"colony_ship":1}', '{"metal":0,"crystal":0,"deuterium":0}', 'outbound', ?, ?, ?)`,
          ).run(bot.id, planetId, JSON.stringify(originCoords), JSON.stringify(target), now, arrivesAt, arrivesAt + flight.durationSeconds * 1000);
          postGalaxyNews(`${bot.username} dispatched a Colony Ship toward [${target.galaxy}:${target.system}:${target.position}].`);
          actionsTaken++;
          continue;
        }
      }

      // 5. Autonomous Debris Harvesting (max 1 outbound recycle fleet per bot per debris field)
      if ((ships.recycler ?? 0) >= 1 && Math.random() < 0.35) {
        const df = db
          .prepare('SELECT * FROM debris_fields WHERE galaxy = ? AND (metal + crystal) >= 5000 ORDER BY (metal + crystal) DESC LIMIT 1')
          .get(planet.galaxy) as { galaxy: number; system: number; position: number } | undefined;
        if (df) {
          const targetCoords = { galaxy: df.galaxy, system: df.system, position: df.position };
          const targetJson = JSON.stringify(targetCoords);
          const alreadyRecycling = db
            .prepare(
              `SELECT id FROM fleet_missions
               WHERE user_id = ? AND mission_type = 'recycle' AND status = 'outbound' AND target_coords_json = ?
               LIMIT 1`,
            )
            .get(bot.id, targetJson);
          if (!alreadyRecycling) {
            const sendRec = Math.min(ships.recycler, 3);
            const originCoords = { galaxy: planet.galaxy, system: planet.system, position: planet.position };
            const flight = calculateFleetFlight(originCoords, targetCoords, { recycler: sendRec }, techs, settings.fleetSpeed);
            if (planet.deuterium >= flight.fuel) {
              ships.recycler -= sendRec;
              if (ships.recycler <= 0) delete ships.recycler;
              db.prepare('UPDATE planets SET deuterium = ?, ships_json = ? WHERE id = ?').run(
                planet.deuterium - flight.fuel,
                JSON.stringify(ships),
                planetId,
              );
              const arrivesAt = now + flight.durationSeconds * 1000;
              db.prepare(
                `INSERT INTO fleet_missions (user_id, origin_planet_id, origin_coords_json, target_coords_json, mission_type, ships_json, cargo_json, status, departed_at, arrives_at, return_at)
                 VALUES (?, ?, ?, ?, 'recycle', ?, '{"metal":0,"crystal":0,"deuterium":0}', 'outbound', ?, ?, ?)`,
              ).run(bot.id, planetId, JSON.stringify(originCoords), targetJson, JSON.stringify({ recycler: sendRec }), now, arrivesAt, arrivesAt + flight.durationSeconds * 1000);
              actionsTaken++;
              continue;
            }
          }
        }
      }

      // 6. Raider Espionage & Scaled Fair Raids (respects Beginner Protection & AI Diplomacy Pacts)
      if (bot.bot_personality === 'raider' && settings.aiAggression !== 'passive') {
        const probeChance = settings.aiAggression === 'aggressive' ? 0.14 : 0.05;
        const raidChance = settings.aiAggression === 'aggressive' ? 0.08 : 0.025;
        const minScore = Math.max(0, settings.newbieProtectionPoints ?? 500);

        if ((ships.espionage_probe ?? 0) >= 1 && Math.random() < probeChance) {
          const targetPlanet = db
            .prepare(
              `SELECT p.* FROM planets p JOIN users u ON u.id = p.user_id
               WHERE u.is_bot = 0 AND u.score_total >= ?
                 AND NOT EXISTS (
                   SELECT 1 FROM ai_diplomacy d
                   WHERE d.user_id = u.id AND d.bot_id = ? AND d.stance = 'pact'
                 )
               ORDER BY RANDOM() LIMIT 1`,
            )
            .get(minScore, bot.id) as PlanetRow | undefined;
          if (targetPlanet) {
            const originCoords = { galaxy: planet.galaxy, system: planet.system, position: planet.position };
            const targetCoords = { galaxy: targetPlanet.galaxy, system: targetPlanet.system, position: targetPlanet.position };
            const flight = calculateFleetFlight(originCoords, targetCoords, { espionage_probe: 1 }, techs, settings.fleetSpeed);
            ships.espionage_probe -= 1;
            if (ships.espionage_probe <= 0) delete ships.espionage_probe;
            db.prepare('UPDATE planets SET ships_json = ? WHERE id = ?').run(JSON.stringify(ships), planetId);
            const arrivesAt = now + flight.durationSeconds * 1000;
            db.prepare(
              `INSERT INTO fleet_missions (user_id, origin_planet_id, origin_coords_json, target_coords_json, mission_type, ships_json, cargo_json, status, departed_at, arrives_at, return_at)
               VALUES (?, ?, ?, ?, 'espionage', '{"espionage_probe":1}', '{"metal":0,"crystal":0,"deuterium":0}', 'outbound', ?, ?, ?)`,
            ).run(bot.id, planetId, JSON.stringify(originCoords), JSON.stringify(targetCoords), now, arrivesAt, arrivesAt + flight.durationSeconds * 1000);
            notifier(targetPlanet.user_id, 'state:update');
            actionsTaken++;
          }
        } else if (Math.random() < raidChance) {
          // Only raid human players above Beginner Protection, at least 35% of bot's score, and without a Non-Aggression Pact
          const minRaidScore = Math.max(minScore, Math.floor(bot.score_total * 0.35));
          const targetPlanet = db
            .prepare(
              `SELECT p.*, u.score_total as target_score FROM planets p
               JOIN users u ON u.id = p.user_id
               WHERE u.is_bot = 0 AND u.score_total >= ?
                 AND NOT EXISTS (
                   SELECT 1 FROM ai_diplomacy d
                   WHERE d.user_id = u.id AND d.bot_id = ? AND d.stance = 'pact'
                 )
               ORDER BY RANDOM() LIMIT 1`,
            )
            .get(minRaidScore, bot.id) as (PlanetRow & { target_score: number }) | undefined;

          if (targetPlanet) {
            const raidShips: UnitCounts = {};
            const combatIds = ['light_fighter', 'heavy_fighter', 'cruiser', 'battle_ship', 'small_cargo'];
            let totalRaid = 0;
            for (const cid of combatIds) {
              const avail = ships[cid] ?? 0;
              const send = Math.floor(avail * 0.4);
              if (send > 0) {
                raidShips[cid] = send;
                totalRaid += send;
              }
            }
            if (totalRaid >= 4) {
              const originCoords = { galaxy: planet.galaxy, system: planet.system, position: planet.position };
              const targetCoords = { galaxy: targetPlanet.galaxy, system: targetPlanet.system, position: targetPlanet.position };
              const flight = calculateFleetFlight(originCoords, targetCoords, raidShips, techs, settings.fleetSpeed);
              if (planet.deuterium >= flight.fuel) {
                for (const [cid, cnt] of Object.entries(raidShips)) {
                  ships[cid] = (ships[cid] ?? 0) - cnt;
                  if (ships[cid] <= 0) delete ships[cid];
                }
                db.prepare('UPDATE planets SET deuterium = ?, ships_json = ? WHERE id = ?').run(
                  planet.deuterium - flight.fuel,
                  JSON.stringify(ships),
                  planetId,
                );
                const arrivesAt = now + flight.durationSeconds * 1000;
                db.prepare(
                  `INSERT INTO fleet_missions (user_id, origin_planet_id, origin_coords_json, target_coords_json, mission_type, ships_json, cargo_json, status, departed_at, arrives_at, return_at)
                   VALUES (?, ?, ?, ?, 'attack', ?, '{"metal":0,"crystal":0,"deuterium":0}', 'outbound', ?, ?, ?)`,
                ).run(bot.id, planetId, JSON.stringify(originCoords), JSON.stringify(targetCoords), JSON.stringify(raidShips), now, arrivesAt, arrivesAt + flight.durationSeconds * 1000);
                sendMessage(
                  targetPlanet.user_id,
                  'fleet',
                  `WARNING: Incoming Raid from ${bot.username}!`,
                  `Long-range sensors detected ${totalRaid} hostile ships from ${bot.username} heading toward ${targetPlanet.name} [${targetCoords.galaxy}:${targetCoords.system}:${targetCoords.position}].`,
                );
                notifier(targetPlanet.user_id, 'state:update');
                actionsTaken++;
              }
            }
          }
        }
      }
    }
  }

  if (actionsTaken > 0) recalculateHighscores();
  return { actionsTaken };
}

export interface GalacticEventRow {
  id: number;
  event_type: 'pirate_boss' | 'gold_rush' | 'solar_flare';
  title: string;
  description: string;
  galaxy: number;
  system: number;
  position: number;
  boss_ships_json: string;
  reward_dm: number;
  reward_metal: number;
  reward_crystal: number;
  reward_deuterium: number;
  status: 'active' | 'completed' | 'expired';
  winner_username: string | null;
  started_at: number;
  expires_at: number;
}

export function spawnGalacticEvent(
  forcedType?: 'pirate_boss' | 'gold_rush' | 'solar_flare',
  now = Date.now(),
): GalacticEventRow {
  const settings = getUniverseSettings();
  const types: ('pirate_boss' | 'gold_rush' | 'solar_flare')[] = ['pirate_boss', 'gold_rush', 'solar_flare'];
  const eventType = forcedType ?? types[Math.floor(Math.random() * types.length)];
  const galaxy = 1 + Math.floor(Math.random() * settings.galaxies);
  const system = 1 + Math.floor(Math.random() * settings.systems);
  const position = eventType === 'gold_rush' ? 4 + Math.floor(Math.random() * 9) : 16;

  let title = '';
  let description = '';
  let bossShips: UnitCounts = {};
  let rewardDm = 0;
  let rewardMetal = 0;
  let rewardCrystal = 0;
  let rewardDeuterium = 0;
  let durationMs = 45 * 60 * 1000;

  if (eventType === 'pirate_boss') {
    const names = [
      'Dreadnought "Iron Leviathan"',
      'Corsair Flagship "Void Reaver"',
      'Syndicate Carrier "Crimson Eclipse"',
      'Rogue Battleship "Nebula Fang"',
    ];
    title = `Pirate Boss: ${names[Math.floor(Math.random() * names.length)]}`;
    bossShips = {
      light_fighter: 18,
      heavy_fighter: 6,
      cruiser: 4,
      battleship: 2,
    };
    rewardDm = 500;
    rewardMetal = 45000;
    rewardCrystal = 30000;
    rewardDeuterium = 15000;
    durationMs = 60 * 60 * 1000;
    description = `A heavily armed pirate armada has dropped out of hyperspace at [${galaxy}:${system}:16]. Destroy it to claim ${rewardDm} DM and ${rewardMetal.toLocaleString()} M / ${rewardCrystal.toLocaleString()} C / ${rewardDeuterium.toLocaleString()} D!`;
  } else if (eventType === 'gold_rush') {
    title = `Asteroid Gold Rush at [${galaxy}:${system}:${position}]`;
    rewardMetal = 65000;
    rewardCrystal = 45000;
    durationMs = 45 * 60 * 1000;
    description = `A mineral-rich comet shattered in orbit at [${galaxy}:${system}:${position}], leaving ${rewardMetal.toLocaleString()} Metal & ${rewardCrystal.toLocaleString()} Crystal in floating debris. Dispatch Recyclers!`;
    // Inject actual debris field into the galaxy
    const existingDebris = db
      .prepare('SELECT metal, crystal FROM debris_fields WHERE galaxy = ? AND system = ? AND position = ?')
      .get(galaxy, system, position) as { metal: number; crystal: number } | undefined;
    if (existingDebris) {
      db.prepare('UPDATE debris_fields SET metal = ?, crystal = ? WHERE galaxy = ? AND system = ? AND position = ?').run(
        existingDebris.metal + rewardMetal,
        existingDebris.crystal + rewardCrystal,
        galaxy,
        system,
        position,
      );
    } else {
      db.prepare('INSERT INTO debris_fields (galaxy, system, position, metal, crystal) VALUES (?, ?, ?, ?, ?)').run(
        galaxy,
        system,
        position,
        rewardMetal,
        rewardCrystal,
      );
    }
  } else {
    title = 'Solar Flare: +35% Production Surge';
    durationMs = 30 * 60 * 1000;
    description = 'A coronal mass ejection across the sector is supercharging orbital solar arrays and mine output (+35% economy boost across all colonies for 30 minutes)!';
  }

  const expiresAt = now + durationMs;
  const info = db
    .prepare(
      `INSERT INTO galactic_events
       (event_type, title, description, galaxy, system, position, boss_ships_json, reward_dm, reward_metal, reward_crystal, reward_deuterium, status, started_at, expires_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?)`,
    )
    .run(
      eventType,
      title,
      description,
      galaxy,
      system,
      position,
      JSON.stringify(bossShips),
      rewardDm,
      rewardMetal,
      rewardCrystal,
      rewardDeuterium,
      now,
      expiresAt,
    );

  // Broadcast to Galactic News chat
  const newsBody = `[GALAXY NEWS] ⚡ ${title} — ${description}`;
  db.prepare('INSERT INTO chat_messages (user_id, username, body, created_at) VALUES (?, ?, ?, ?)').run(
    0,
    'GALACTIC COMMAND',
    newsBody,
    now,
  );

  // Notify all human users
  const humans = db.prepare('SELECT id FROM users WHERE is_bot = 0').all() as { id: number }[];
  for (const h of humans) {
    notifier(h.id, 'state:update');
  }

  return db.prepare('SELECT * FROM galactic_events WHERE id = ?').get(info.lastInsertRowid) as GalacticEventRow;
}

export function processGalacticEvents(now = Date.now()): void {
  db.prepare(`UPDATE galactic_events SET status = 'expired' WHERE status = 'active' AND expires_at <= ?`).run(now);

  const activeCount = (
    db.prepare(`SELECT COUNT(*) as c FROM galactic_events WHERE status = 'active'`).get() as { c: number }
  ).c;
  if (activeCount === 0) {
    const last = db
      .prepare('SELECT started_at FROM galactic_events ORDER BY id DESC LIMIT 1')
      .get() as { started_at: number } | undefined;
    // Spawn a fresh event on first boot or every 25 minutes after previous event
    if (!last || now - last.started_at >= 25 * 60 * 1000) {
      spawnGalacticEvent(undefined, now);
    }
  }
}

export function hasActiveSolarFlare(now = Date.now()): boolean {
  const row = db
    .prepare(`SELECT id FROM galactic_events WHERE event_type = 'solar_flare' AND status = 'active' AND expires_at > ? LIMIT 1`)
    .get(now);
  return Boolean(row);
}

export function engagePirateBoss(
  userId: number,
  eventId: number,
  planetId: number,
  shipsToSend: UnitCounts,
): { won: boolean; rounds: number; rewardDm: number; summary: string } {
  const now = Date.now();
  const ev = db
    .prepare(`SELECT * FROM galactic_events WHERE id = ? AND event_type = 'pirate_boss' AND status = 'active' AND expires_at > ?`)
    .get(eventId, now) as GalacticEventRow | undefined;
  if (!ev) throw new Error('Pirate Boss event is no longer active.');

  const user = db.prepare('SELECT * FROM users WHERE id = ?').get(userId) as UserRow | undefined;
  const planet = syncPlanetResources(planetId, now);
  if (!user || !planet || planet.user_id !== userId) throw new Error('Planet not found.');

  const pShips: UnitCounts = JSON.parse(planet.ships_json);
  const cleanShips: UnitCounts = {};
  let totalSent = 0;
  for (const [id, raw] of Object.entries(shipsToSend)) {
    const cnt = Math.floor(Number(raw) || 0);
    if (cnt <= 0 || id === 'solar_satellite') continue;
    if ((pShips[id] ?? 0) < cnt) throw new Error(`Not enough ${id} on ${planet.name}.`);
    cleanShips[id] = cnt;
    totalSent += cnt;
  }
  if (totalSent <= 0) throw new Error('Select at least one combat ship to engage the Pirate Boss.');

  const techs: TechLevels = JSON.parse(user.techs_json);
  const bossShips: UnitCounts = JSON.parse(ev.boss_ships_json);

  const settings = getUniverseSettings();
  const atkGeneralBonus = user.character_class === 'general' ? 2 : 0;

  // Run authentic 6-round OGameX battle
  const battle = runBattle(
    {
      units: cleanShips,
      weaponsTech: (techs.weapon_technology ?? 0) + atkGeneralBonus,
      shieldingTech: (techs.shielding_technology ?? 0) + atkGeneralBonus,
      armourTech: (techs.armor_technology ?? 0) + atkGeneralBonus,
    },
    {
      units: bossShips,
      weaponsTech: 3,
      shieldingTech: 3,
      armourTech: 3,
    },
    {
      defenderResources: {
        metal: ev.reward_metal * 2,
        crystal: ev.reward_crystal * 2,
        deuterium: ev.reward_deuterium * 2,
      },
      debrisRatio: settings.debrisRatio,
      defenseRepairRate: 0,
      attackerHyperspaceTech: techs.hyperspace_technology ?? 0,
    },
  );

  // Update planet ships: remove sent ships, return surviving attacker ships
  for (const [id, cnt] of Object.entries(cleanShips)) {
    pShips[id] = (pShips[id] ?? 0) - cnt;
    if (pShips[id] <= 0) delete pShips[id];
  }
  for (const [id, cnt] of Object.entries(battle.attackerEnd)) {
    if (cnt > 0) pShips[id] = (pShips[id] ?? 0) + cnt;
  }

  const won = battle.winner === 'attacker';
  let rewardDm = 0;
  if (won) {
    rewardDm = ev.reward_dm;
    db.prepare(
      'UPDATE planets SET metal = ?, crystal = ?, deuterium = ?, ships_json = ? WHERE id = ?',
    ).run(
      planet.metal + ev.reward_metal,
      planet.crystal + ev.reward_crystal,
      planet.deuterium + ev.reward_deuterium,
      JSON.stringify(pShips),
      planet.id,
    );
    db.prepare(
      'UPDATE users SET dark_matter = dark_matter + ?, artifacts = COALESCE(artifacts, 0) + 3, bosses_defeated = COALESCE(bosses_defeated, 0) + 1 WHERE id = ?',
    ).run(rewardDm, user.id);
    db.prepare(`UPDATE galactic_events SET status = 'completed', winner_username = ? WHERE id = ?`).run(
      user.username,
      ev.id,
    );
    db.prepare('INSERT INTO chat_messages (user_id, username, body, created_at) VALUES (?, ?, ?, ?)').run(
      0,
      'GALACTIC COMMAND',
      `[GALAXY NEWS] 🏆 Commander ${user.username} destroyed ${ev.title} and claimed the ${rewardDm} DM bounty!`,
      now,
    );
  } else {
    // Update remaining boss ships so players can chip away at the boss!
    db.prepare('UPDATE planets SET ships_json = ? WHERE id = ?').run(JSON.stringify(pShips), planet.id);
    db.prepare('UPDATE galactic_events SET boss_ships_json = ? WHERE id = ?').run(
      JSON.stringify(battle.defenderEnd),
      ev.id,
    );
  }

  const summary = won
    ? `Victory against ${ev.title} in ${battle.rounds.length} rounds! Claimed ${rewardDm} DM + ${ev.reward_metal.toLocaleString()} M / ${ev.reward_crystal.toLocaleString()} C / ${ev.reward_deuterium.toLocaleString()} D.`
    : `Fleet repelled by ${ev.title} after ${battle.rounds.length} rounds (${battle.winner}). Boss hull weakened for follow-up strikes!`;

  sendMessage(
    user.id,
    'combat',
    `Boss Engagement: ${ev.title} (${won ? 'VICTORY' : 'REPELLED'})`,
    summary,
    {
      battle,
      attackerName: user.username,
      defenderName: ev.title,
      coords: { galaxy: ev.galaxy, system: ev.system, position: ev.position },
    },
  );
  recalculateHighscores();
  notifier(user.id, 'state:update');
  return { won, rounds: battle.rounds.length, rewardDm, summary };
}
