import { GAME_OBJECTS_BY_ID } from './objects.js';
import type {
  BattleResult,
  BattleRoundSummary,
  CombatantInput,
  Resources,
  SimulationBatchResult,
  UnitCounts,
} from './types.js';

interface LiveUnit {
  typeId: string;
  isDefense: boolean;
  maxHull: number;
  hull: number;
  maxShield: number;
  shield: number;
  attack: number;
  destroyed: boolean;
}

function expandUnits(input: CombatantInput): LiveUnit[] {
  const units: LiveUnit[] = [];
  const weaponMult = 1 + 0.1 * input.weaponsTech;
  const shieldMult = 1 + 0.1 * input.shieldingTech;
  const armourMult = 1 + 0.1 * input.armourTech;

  for (const [typeId, count] of Object.entries(input.units)) {
    const qty = Math.floor(count);
    if (qty <= 0) continue;
    const def = GAME_OBJECTS_BY_ID[typeId];
    if (!def?.combat) continue;

    // OGame hull integrity = structuralIntegrity / 10 * (1 + 0.1 * armourTech)
    const maxHull = Math.floor((def.combat.hull / 10) * armourMult);
    const maxShield = Math.floor(def.combat.shield * shieldMult);
    const attack = Math.floor(def.combat.attack * weaponMult);
    const isDefense = def.category === 'defense';

    for (let i = 0; i < qty; i++) {
      units.push({
        typeId,
        isDefense,
        maxHull,
        hull: maxHull,
        maxShield,
        shield: maxShield,
        attack,
        destroyed: false,
      });
    }
  }
  return units;
}

function summarizeCounts(units: LiveUnit[]): UnitCounts {
  const counts: UnitCounts = {};
  for (const u of units) {
    if (!u.destroyed) {
      counts[u.typeId] = (counts[u.typeId] ?? 0) + 1;
    }
  }
  return counts;
}

function fireSide(
  shooters: LiveUnit[],
  targets: LiveUnit[],
  rng: () => number,
): { shots: number; damage: number; absorbed: number } {
  if (targets.length === 0) return { shots: 0, damage: 0, absorbed: 0 };

  let shots = 0;
  let totalDamage = 0;
  let totalAbsorbed = 0;

  for (const shooter of shooters) {
    if (shooter.attack <= 0) continue;
    const shooterDef = GAME_OBJECTS_BY_ID[shooter.typeId];
    const rapidfire = shooterDef?.combat?.rapidfire;

    let keepFiring = true;
    while (keepFiring) {
      const target = targets[Math.floor(rng() * targets.length)];
      shots++;

      if (!target.destroyed) {
        // Shield bounce: if shot < 1% of maxShield, it bounces completely
        if (target.maxShield > 0 && shooter.attack < target.maxShield * 0.01) {
          totalAbsorbed += shooter.attack;
        } else {
          let remaining = shooter.attack;
          if (target.shield > 0) {
            const absorbed = Math.min(target.shield, remaining);
            target.shield -= absorbed;
            remaining -= absorbed;
            totalAbsorbed += absorbed;
          }
          if (remaining > 0) {
            target.hull -= remaining;
            totalDamage += remaining;
            if (target.hull <= 0) {
              target.hull = 0;
              target.destroyed = true;
            } else if (target.hull < target.maxHull * 0.7) {
              // OGame hull explosion chance = 1 - (hull / maxHull)
              const explodeChance = 1 - target.hull / target.maxHull;
              if (rng() < explodeChance) {
                target.hull = 0;
                target.destroyed = true;
              }
            }
          }
        }
      }

      // Rapidfire check
      const rfValue = rapidfire?.[target.typeId];
      if (rfValue && rfValue > 1) {
        const rfChance = (rfValue - 1) / rfValue;
        keepFiring = rng() < rfChance;
      } else {
        keepFiring = false;
      }
    }
  }

  return { shots, damage: totalDamage, absorbed: totalAbsorbed };
}

function computeLosses(start: UnitCounts, end: UnitCounts): { total: Resources; shipMetal: number; shipCrystal: number } {
  const total: Resources = { metal: 0, crystal: 0, deuterium: 0 };
  let shipMetal = 0;
  let shipCrystal = 0;

  for (const [id, startCount] of Object.entries(start)) {
    const lost = Math.max(0, startCount - (end[id] ?? 0));
    if (lost <= 0) continue;
    const def = GAME_OBJECTS_BY_ID[id];
    if (!def) continue;
    total.metal += def.baseCost.metal * lost;
    total.crystal += def.baseCost.crystal * lost;
    total.deuterium += def.baseCost.deuterium * lost;
    if (def.category === 'ship') {
      shipMetal += def.baseCost.metal * lost;
      shipCrystal += def.baseCost.crystal * lost;
    }
  }

  return { total, shipMetal, shipCrystal };
}

export function runBattle(
  attackerInput: CombatantInput,
  defenderInput: CombatantInput,
  options?: {
    defenderResources?: Resources;
    debrisRatio?: number;
    defenseRepairRate?: number;
    attackerHyperspaceTech?: number;
    rng?: () => number;
  },
): BattleResult {
  const rng = options?.rng ?? Math.random;
  const debrisRatio = options?.debrisRatio ?? 0.3;
  const defenseRepairRate = options?.defenseRepairRate ?? 0.7;
  const hyperBonus = 1 + 0.05 * (options?.attackerHyperspaceTech ?? 0);

  let attackers = expandUnits(attackerInput);
  let defenders = expandUnits(defenderInput);

  const attackerStart = summarizeCounts(attackers);
  const defenderStart = summarizeCounts(defenders);
  const rounds: BattleRoundSummary[] = [];

  for (let round = 1; round <= 6; round++) {
    if (attackers.length === 0 || defenders.length === 0) break;

    // Regenerate shields at start of each round
    for (const u of attackers) u.shield = u.maxShield;
    for (const u of defenders) u.shield = u.maxShield;

    const atkFire = fireSide(attackers, defenders, rng);
    const defFire = fireSide(defenders, attackers, rng);

    attackers = attackers.filter((u) => !u.destroyed);
    defenders = defenders.filter((u) => !u.destroyed);

    rounds.push({
      round,
      attackerShots: atkFire.shots,
      attackerDamage: atkFire.damage,
      attackerAbsorbed: atkFire.absorbed,
      defenderShots: defFire.shots,
      defenderDamage: defFire.damage,
      defenderAbsorbed: defFire.absorbed,
      attackerRemaining: summarizeCounts(attackers),
      defenderRemaining: summarizeCounts(defenders),
    });

    if (attackers.length === 0 || defenders.length === 0) break;
  }

  const attackerEnd = summarizeCounts(attackers);
  const defenderEnd = summarizeCounts(defenders);

  let winner: 'attacker' | 'defender' | 'draw' = 'draw';
  if (attackers.length > 0 && defenders.length === 0) winner = 'attacker';
  else if (defenders.length > 0 && attackers.length === 0) winner = 'defender';

  const atkLoss = computeLosses(attackerStart, attackerEnd);
  const defLoss = computeLosses(defenderStart, defenderEnd);

  const debris = {
    metal: Math.floor((atkLoss.shipMetal + defLoss.shipMetal) * debrisRatio),
    crystal: Math.floor((atkLoss.shipCrystal + defLoss.shipCrystal) * debrisRatio),
  };

  const moonChance = Math.min(20, Math.floor((debris.metal + debris.crystal) / 100000));

  // Loot (up to 50% of defender resources, capped by surviving attacker cargo)
  const loot: Resources = { metal: 0, crystal: 0, deuterium: 0 };
  if (winner === 'attacker' && options?.defenderResources) {
    let cargo = 0;
    for (const [id, count] of Object.entries(attackerEnd)) {
      const def = GAME_OBJECTS_BY_ID[id];
      if (def?.combat) cargo += Math.floor(def.combat.cargo * hyperBonus) * count;
    }

    const availM = Math.floor(options.defenderResources.metal * 0.5);
    const availC = Math.floor(options.defenderResources.crystal * 0.5);
    const availD = Math.floor(options.defenderResources.deuterium * 0.5);

    // Classic OGame 3-pass loot distribution
    const third = Math.floor(cargo / 3);
    loot.metal = Math.min(availM, third);
    loot.crystal = Math.min(availC, third);
    loot.deuterium = Math.min(availD, third);
    let rem = cargo - (loot.metal + loot.crystal + loot.deuterium);

    const addM = Math.min(availM - loot.metal, Math.floor(rem / 2));
    loot.metal += addM;
    rem -= addM;

    const addC = Math.min(availC - loot.crystal, rem);
    loot.crystal += addC;
    rem -= addC;

    const addD = Math.min(availD - loot.deuterium, rem);
    loot.deuterium += addD;
    rem -= addD;

    if (rem > 0) {
      const extraM = Math.min(availM - loot.metal, rem);
      loot.metal += extraM;
    }
  }

  // Defense repair
  const repairedDefenses: UnitCounts = {};
  for (const [id, startCount] of Object.entries(defenderStart)) {
    const def = GAME_OBJECTS_BY_ID[id];
    if (def?.category !== 'defense') continue;
    const lost = Math.max(0, startCount - (defenderEnd[id] ?? 0));
    if (lost <= 0) continue;
    let repaired = 0;
    for (let i = 0; i < lost; i++) {
      if (rng() < defenseRepairRate) repaired++;
    }
    if (repaired > 0) repairedDefenses[id] = repaired;
  }

  return {
    winner,
    rounds,
    attackerStart,
    defenderStart,
    attackerEnd,
    defenderEnd,
    attackerLosses: atkLoss.total,
    defenderLosses: defLoss.total,
    debris,
    loot,
    repairedDefenses,
    moonChance,
  };
}

export function simulateBattleBatch(
  attacker: CombatantInput,
  defender: CombatantInput,
  iterations = 25,
  options?: {
    defenderResources?: Resources;
    debrisRatio?: number;
    defenseRepairRate?: number;
    attackerHyperspaceTech?: number;
  },
): SimulationBatchResult {
  const count = Math.max(1, Math.min(200, Math.floor(iterations)));
  let atkWins = 0;
  let defWins = 0;
  let draws = 0;
  let totalRounds = 0;
  const atkLosses: Resources = { metal: 0, crystal: 0, deuterium: 0 };
  const defLosses: Resources = { metal: 0, crystal: 0, deuterium: 0 };
  const debris = { metal: 0, crystal: 0 };
  const loot: Resources = { metal: 0, crystal: 0, deuterium: 0 };

  let sampleBattle!: BattleResult;
  for (let i = 0; i < count; i++) {
    const res = runBattle(attacker, defender, options);
    if (i === 0) sampleBattle = res;
    if (res.winner === 'attacker') atkWins++;
    else if (res.winner === 'defender') defWins++;
    else draws++;
    totalRounds += res.rounds.length;
    atkLosses.metal += res.attackerLosses.metal;
    atkLosses.crystal += res.attackerLosses.crystal;
    atkLosses.deuterium += res.attackerLosses.deuterium;
    defLosses.metal += res.defenderLosses.metal;
    defLosses.crystal += res.defenderLosses.crystal;
    defLosses.deuterium += res.defenderLosses.deuterium;
    debris.metal += res.debris.metal;
    debris.crystal += res.debris.crystal;
    loot.metal += res.loot.metal;
    loot.crystal += res.loot.crystal;
    loot.deuterium += res.loot.deuterium;
  }

  return {
    iterations: count,
    attackerWinRate: atkWins / count,
    defenderWinRate: defWins / count,
    drawRate: draws / count,
    avgAttackerLosses: {
      metal: Math.round(atkLosses.metal / count),
      crystal: Math.round(atkLosses.crystal / count),
      deuterium: Math.round(atkLosses.deuterium / count),
    },
    avgDefenderLosses: {
      metal: Math.round(defLosses.metal / count),
      crystal: Math.round(defLosses.crystal / count),
      deuterium: Math.round(defLosses.deuterium / count),
    },
    avgDebris: {
      metal: Math.round(debris.metal / count),
      crystal: Math.round(debris.crystal / count),
    },
    avgLoot: {
      metal: Math.round(loot.metal / count),
      crystal: Math.round(loot.crystal / count),
      deuterium: Math.round(loot.deuterium / count),
    },
    avgRounds: Number((totalRounds / count).toFixed(2)),
    sampleBattle,
  };
}
