import {
  GAME_OBJECTS_BY_ID,
  calculateFleetFlight,
  calculateProduction,
  checkRequirements,
  getBuildingDurationSeconds,
  getMaxFleetSlots,
  getUnitBatchCost,
  getUnitDurationSeconds,
  getUpgradeCost,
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
import { db, getUniverseSettings } from './db.js';
import { sendMessage, syncPlanetResources, type PlanetRow, type UserRow } from './engine.js';

export type OverseerRole = 'general' | 'consultant' | 'overseer';
export type OverseerScope = 'empire' | 'planet';

export interface OverseerRow {
  user_id: number;
  granted: number;
  enabled: number;
  role: OverseerRole;
  scope: OverseerScope;
  target_planet_id: number | null;
  auto_fleetsave: number;
  auto_defenses: number;
  auto_economy: number;
  last_action_at: number;
}

function logOverseer(userId: number, role: string, actionText: string, now = Date.now()): void {
  db.prepare('INSERT INTO overseer_logs (user_id, role, action_text, created_at) VALUES (?, ?, ?, ?)').run(
    userId,
    role,
    actionText,
    now,
  );
  db.prepare(
    `DELETE FROM overseer_logs WHERE user_id = ? AND id NOT IN (
       SELECT id FROM overseer_logs WHERE user_id = ? ORDER BY id DESC LIMIT 25
     )`,
  ).run(userId, userId);
  db.prepare('UPDATE ai_overseers SET last_action_at = ? WHERE user_id = ?').run(now, userId);
}

export function ensureOverseerRow(userId: number, isAdmin: boolean): OverseerRow {
  let row = db.prepare('SELECT * FROM ai_overseers WHERE user_id = ?').get(userId) as
    | OverseerRow
    | undefined;
  if (!row) {
    db.prepare(
      `INSERT INTO ai_overseers (user_id, granted, enabled, role, scope, target_planet_id, auto_fleetsave, auto_defenses, auto_economy, last_action_at)
       VALUES (?, ?, 0, 'general', 'empire', NULL, 1, 1, 0, 0)`,
    ).run(userId, isAdmin ? 1 : 0);
    row = db.prepare('SELECT * FROM ai_overseers WHERE user_id = ?').get(userId) as OverseerRow;
  } else if (isAdmin && row.granted === 0) {
    db.prepare('UPDATE ai_overseers SET granted = 1 WHERE user_id = ?').run(userId);
    row.granted = 1;
  }
  return row;
}

export function getOverseerConfig(userId: number, isAdmin: boolean) {
  const row = ensureOverseerRow(userId, isAdmin);
  const logs = db
    .prepare('SELECT id, role, action_text, created_at FROM overseer_logs WHERE user_id = ? ORDER BY id DESC LIMIT 12')
    .all(userId) as { id: number; role: string; action_text: string; created_at: number }[];

  return {
    granted: row.granted === 1 || isAdmin,
    enabled: row.enabled === 1,
    role: row.role,
    scope: row.scope,
    targetPlanetId: row.target_planet_id,
    autoFleetsave: row.auto_fleetsave === 1,
    autoDefenses: row.auto_defenses === 1,
    autoEconomy: row.auto_economy === 1,
    lastActionAt: row.last_action_at,
    logs: logs.map((l) => ({
      id: l.id,
      role: l.role,
      actionText: l.action_text,
      createdAt: l.created_at,
    })),
  };
}

export function listAllHumanOverseers() {
  const humans = db
    .prepare('SELECT id, username, is_admin, score_total FROM users WHERE is_bot = 0 ORDER BY id ASC')
    .all() as { id: number; username: string; is_admin: number; score_total: number }[];

  return humans.map((h) => {
    const cfg = getOverseerConfig(h.id, h.is_admin === 1);
    return {
      userId: h.id,
      username: h.username,
      isAdmin: h.is_admin === 1,
      score: h.score_total,
      ...cfg,
    };
  });
}

export function updateOverseerConfig(
  userId: number,
  isAdminTarget: boolean,
  partial: {
    granted?: boolean;
    enabled?: boolean;
    role?: OverseerRole;
    scope?: OverseerScope;
    targetPlanetId?: number | null;
    autoFleetsave?: boolean;
    autoDefenses?: boolean;
    autoEconomy?: boolean;
  },
  allowGrantChange: boolean,
) {
  const cur = ensureOverseerRow(userId, isAdminTarget);
  const nextGranted = allowGrantChange && partial.granted !== undefined ? (partial.granted ? 1 : 0) : cur.granted;
  if (!allowGrantChange && cur.granted === 0 && !isAdminTarget) {
    throw new Error('An Admin must grant you AI Overseer access before you can configure it.');
  }

  const nextRole: OverseerRole =
    partial.role && ['general', 'consultant', 'overseer'].includes(partial.role) ? partial.role : cur.role;
  const nextScope: OverseerScope =
    partial.scope && ['empire', 'planet'].includes(partial.scope) ? partial.scope : cur.scope;
  const nextEnabled = nextGranted === 0 ? 0 : partial.enabled !== undefined ? (partial.enabled ? 1 : 0) : cur.enabled;
  const nextTarget = partial.targetPlanetId !== undefined ? partial.targetPlanetId : cur.target_planet_id;

  // Smart defaults when switching role unless explicitly overridden
  let nextSave = partial.autoFleetsave !== undefined ? (partial.autoFleetsave ? 1 : 0) : cur.auto_fleetsave;
  let nextDef = partial.autoDefenses !== undefined ? (partial.autoDefenses ? 1 : 0) : cur.auto_defenses;
  let nextEco = partial.autoEconomy !== undefined ? (partial.autoEconomy ? 1 : 0) : cur.auto_economy;
  if (partial.role && partial.autoEconomy === undefined) {
    if (nextRole === 'general') {
      nextSave = 1;
      nextDef = 1;
      nextEco = 0;
    } else if (nextRole === 'consultant') {
      nextSave = 1;
      nextDef = 0;
      nextEco = 1;
    } else {
      nextSave = 1;
      nextDef = 1;
      nextEco = 1;
    }
  }

  db.prepare(
    `UPDATE ai_overseers
     SET granted = ?, enabled = ?, role = ?, scope = ?, target_planet_id = ?, auto_fleetsave = ?, auto_defenses = ?, auto_economy = ?
     WHERE user_id = ?`,
  ).run(nextGranted, nextEnabled, nextRole, nextScope, nextTarget, nextSave, nextDef, nextEco, userId);

  return getOverseerConfig(userId, isAdminTarget);
}

export function runAiOverseerTick(
  now = Date.now(),
  notifyUser?: (uid: number, event: string) => void,
): { actionsTaken: number } {
  const activeRows = db
    .prepare(
      `SELECT o.*, u.is_admin, u.username, u.techs_json, u.character_class, u.breakthroughs_json
       FROM ai_overseers o
       JOIN users u ON u.id = o.user_id
       WHERE o.enabled = 1 AND (o.granted = 1 OR u.is_admin = 1) AND u.is_bot = 0`,
    )
    .all() as (OverseerRow & {
    is_admin: number;
    username: string;
    techs_json: string;
    character_class?: string;
    breakthroughs_json?: string;
  })[];

  const settings = getUniverseSettings();
  let actionsTaken = 0;

  for (const ov of activeRows) {
    const techs: TechLevels = JSON.parse(ov.techs_json);
    const charClass = (ov.character_class ?? 'none') as CharacterClassId;
    const breakthroughs: ArtifactBreakthroughs = ov.breakthroughs_json
      ? JSON.parse(ov.breakthroughs_json)
      : {};
    const roleLabel =
      ov.role === 'general' ? 'AI General' : ov.role === 'consultant' ? 'AI Consultant' : 'AI Overseer';

    const planets = (
      ov.scope === 'planet' && ov.target_planet_id
        ? db.prepare('SELECT * FROM planets WHERE id = ? AND user_id = ?').all(ov.target_planet_id, ov.user_id)
        : db.prepare('SELECT * FROM planets WHERE user_id = ? ORDER BY id ASC').all(ov.user_id)
    ) as PlanetRow[];

    for (const rawP of planets) {
      const p = syncPlanetResources(rawP.id, now);
      if (!p) continue;
      const buildings: BuildingLevels = JSON.parse(p.buildings_json);
      const ships: UnitCounts = JSON.parse(p.ships_json);
      const defenses: UnitCounts = JSON.parse(p.defenses_json);
      const spec = (p.specialization ?? 'balanced') as PlanetSpecialization;
      const prod = calculateProduction(
        buildings,
        techs,
        ships.solar_satellite ?? 0,
        p.temp_max,
        settings.economySpeed,
        p.production_pct_json ? JSON.parse(p.production_pct_json) : undefined,
        charClass,
        ships.crawler ?? 0,
        spec,
        breakthroughs,
      );

      // 1. EMERGENCY FLEET SAVE ON INCOMING HOSTILE ATTACK (< 60s to impact)
      if (ov.auto_fleetsave === 1) {
        const coordKey = `${p.galaxy}:${p.system}:${p.position}`;
        const inboundAttacks = db
          .prepare(
            `SELECT id, target_coords_json, arrives_at FROM fleet_missions
             WHERE status = 'outbound' AND user_id != ? AND mission_type IN ('attack', 'acs_attack', 'moon_destruction')
               AND arrives_at > ? AND arrives_at <= ?`,
          )
          .all(ov.user_id, now, now + 60 * 1000) as {
          id: number;
          target_coords_json: string;
          arrives_at: number;
        }[];

        const threatened = inboundAttacks.some((f) => {
          const tc: Coordinates = JSON.parse(f.target_coords_json);
          return `${tc.galaxy}:${tc.system}:${tc.position}` === coordKey;
        });

        if (threatened) {
          const flyable: UnitCounts = {};
          let flyCount = 0;
          for (const [sid, cnt] of Object.entries(ships)) {
            if (sid === 'solar_satellite' || sid === 'crawler' || cnt <= 0) continue;
            flyable[sid] = cnt;
            flyCount += cnt;
          }
          const activeFleets = (
            db.prepare('SELECT COUNT(*) as c FROM fleet_missions WHERE user_id = ?').get(ov.user_id) as {
              c: number;
            }
          ).c;
          const maxSlots = getMaxFleetSlots(techs.computer_technology ?? 0, charClass);

          if (flyCount > 0 && activeFleets < maxSlots) {
            const otherColony = db
              .prepare('SELECT id, name, galaxy, system, position FROM planets WHERE user_id = ? AND id != ? LIMIT 1')
              .get(ov.user_id, p.id) as
              | { id: number; name: string; galaxy: number; system: number; position: number }
              | undefined;
            const originCoords: Coordinates = { galaxy: p.galaxy, system: p.system, position: p.position };
            const target: Coordinates = otherColony
              ? { galaxy: otherColony.galaxy, system: otherColony.system, position: otherColony.position }
              : { galaxy: p.galaxy, system: p.system, position: 16 };
            const missionType: MissionType = otherColony ? 'deploy' : 'expedition';

            let flight = calculateFleetFlight(
              originCoords,
              target,
              flyable,
              techs,
              settings.fleetSpeed,
              50,
              charClass,
              buildings.quantum_fuel_refinery ?? 0,
            );
            if (p.deuterium < flight.fuel) {
              flight = calculateFleetFlight(
                originCoords,
                target,
                flyable,
                techs,
                settings.fleetSpeed,
                10,
                charClass,
                buildings.quantum_fuel_refinery ?? 0,
              );
            }
            if (p.deuterium >= flight.fuel) {
              let remCap = flight.cargoCapacity;
              const loadD = Math.min(Math.max(0, Math.floor(p.deuterium - flight.fuel)), remCap);
              remCap -= loadD;
              const loadC = Math.min(Math.floor(p.crystal), remCap);
              remCap -= loadC;
              const loadM = Math.min(Math.floor(p.metal), remCap);
              const cargo: Resources = { metal: loadM, crystal: loadC, deuterium: loadD };

              const remShips: UnitCounts = {};
              if ((ships.solar_satellite ?? 0) > 0) remShips.solar_satellite = ships.solar_satellite;
              if ((ships.crawler ?? 0) > 0) remShips.crawler = ships.crawler;

              db.prepare(
                'UPDATE planets SET metal = ?, crystal = ?, deuterium = ?, ships_json = ? WHERE id = ?',
              ).run(
                Math.max(0, p.metal - loadM),
                Math.max(0, p.crystal - loadC),
                Math.max(0, p.deuterium - loadD - flight.fuel),
                JSON.stringify(remShips),
                p.id,
              );
              const arrivesAt = now + flight.durationSeconds * 1000;
              db.prepare(
                `INSERT INTO fleet_missions (user_id, origin_planet_id, origin_coords_json, target_coords_json, mission_type, ships_json, cargo_json, status, departed_at, arrives_at, return_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, 'outbound', ?, ?, ?)`,
              ).run(
                ov.user_id,
                p.id,
                JSON.stringify(originCoords),
                JSON.stringify(target),
                missionType,
                JSON.stringify(flyable),
                JSON.stringify(cargo),
                now,
                arrivesAt,
                arrivesAt + flight.durationSeconds * 1000,
              );
              const msg = `${roleLabel} evacuated ${flyCount} ships & ${(loadM + loadC + loadD).toLocaleString()} resources from ${p.name} ahead of an incoming attack!`;
              logOverseer(ov.user_id, roleLabel, msg, now);
              sendMessage(ov.user_id, 'fleet', `${roleLabel}: Emergency Fleet Save Executed`, msg);
              notifyUser?.(ov.user_id, 'state:update');
              actionsTaken++;
              continue;
            }
          }
        }
      }

      // 2. AUTO-START SPACE DOCK WRECK FIELD REPAIRS
      const activeWreck = db
        .prepare(`SELECT planet_id FROM wreck_fields WHERE planet_id = ? AND status = 'active'`)
        .get(p.id);
      if (activeWreck) {
        db.prepare(
          `UPDATE wreck_fields SET status = 'repairing', started_at = ?, completes_at = ? WHERE planet_id = ?`,
        ).run(now, now + 60 * 1000, p.id);
        logOverseer(ov.user_id, roleLabel, `Initiated Space Dock Wreck Field repairs on ${p.name}.`, now);
        notifyUser?.(ov.user_id, 'state:update');
        actionsTaken++;
      }

      // 3. AUTO-FORTIFY PLANETARY DEFENSES (if Shipyard >= 1 & unit queue idle)
      if (ov.auto_defenses === 1 && (buildings.shipyard ?? 0) >= 1) {
        const busyUnit = db.prepare('SELECT id FROM unit_queue WHERE planet_id = ? LIMIT 1').get(p.id);
        if (!busyUnit && p.metal >= 6000) {
          const candidates = ['small_shield_dome', 'gauss_cannon', 'heavy_laser', 'light_laser', 'rocket_launcher'];
          for (const defId of candidates) {
            const def = GAME_OBJECTS_BY_ID[defId];
            if (!def) continue;
            if (def.maxCount && (defenses[defId] ?? 0) >= def.maxCount) continue;
            if (!checkRequirements(defId, buildings, techs).met) continue;
            const qty = def.maxCount ? 1 : defId === 'rocket_launcher' || defId === 'light_laser' ? 3 : 1;
            const cost = getUnitBatchCost(defId, qty);
            if (p.metal >= cost.metal && p.crystal >= cost.crystal && p.deuterium >= cost.deuterium) {
              const unitDurMs =
                getUnitDurationSeconds(
                  def,
                  buildings.shipyard ?? 1,
                  buildings.nano_factory ?? 0,
                  settings.economySpeed,
                ) * 1000;
              db.prepare('UPDATE planets SET metal = ?, crystal = ?, deuterium = ? WHERE id = ?').run(
                p.metal - cost.metal,
                p.crystal - cost.crystal,
                p.deuterium - cost.deuterium,
                p.id,
              );
              db.prepare(
                `INSERT INTO unit_queue (planet_id, user_id, object_id, quantity, remaining, unit_duration_ms, next_unit_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
              ).run(p.id, ov.user_id, defId, qty, qty, unitDurMs, now + unitDurMs);
              logOverseer(
                ov.user_id,
                roleLabel,
                `Fortified ${p.name}: queued ${qty}× ${def.name}.`,
                now,
              );
              notifyUser?.(ov.user_id, 'state:update');
              actionsTaken++;
              break;
            }
          }
        }
      }

      // 4. AUTO-ECONOMY (Energy Protection, Storage Overflow Guard & Mine Upgrades)
      if (ov.auto_economy === 1) {
        const busyBuild = db.prepare('SELECT id FROM build_queue WHERE planet_id = ? LIMIT 1').get(p.id);
        if (!busyBuild) {
          const priorities: string[] = [];
          if (prod.energyBalance < 0) {
            priorities.push('solar_plant');
          }
          if (p.metal >= prod.storageCapacity.metal * 0.85) priorities.push('metal_store');
          if (p.crystal >= prod.storageCapacity.crystal * 0.85) priorities.push('crystal_store');
          if (p.deuterium >= prod.storageCapacity.deuterium * 0.85) priorities.push('deuterium_store');
          priorities.push('metal_mine', 'crystal_mine', 'deuterium_synthesizer');

          for (const bId of priorities) {
            const targetLvl = (buildings[bId] ?? 0) + 1;
            if (!checkRequirements(bId, buildings, techs).met) continue;
            const cost = getUpgradeCost(bId, targetLvl);
            if (p.metal >= cost.metal && p.crystal >= cost.crystal && p.deuterium >= cost.deuterium) {
              const durSec = getBuildingDurationSeconds(
                cost,
                buildings.robot_factory ?? 0,
                buildings.nano_factory ?? 0,
                settings.economySpeed,
              );
              db.prepare('UPDATE planets SET metal = ?, crystal = ?, deuterium = ? WHERE id = ?').run(
                p.metal - cost.metal,
                p.crystal - cost.crystal,
                p.deuterium - cost.deuterium,
                p.id,
              );
              db.prepare(
                `INSERT INTO build_queue (planet_id, user_id, object_id, target_level, started_at, completes_at)
                 VALUES (?, ?, ?, ?, ?, ?)`,
              ).run(p.id, ov.user_id, bId, targetLvl, now, now + durSec * 1000);
              logOverseer(
                ov.user_id,
                roleLabel,
                `Upgrading ${GAME_OBJECTS_BY_ID[bId]?.name ?? bId} → Lv.${targetLvl} on ${p.name}.`,
                now,
              );
              notifyUser?.(ov.user_id, 'state:update');
              actionsTaken++;
              break;
            }
          }
        }
      }
    }
  }

  return { actionsTaken };
}
