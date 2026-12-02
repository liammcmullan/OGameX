import { GAME_OBJECTS_BY_ID } from './objects.js';
import type {
  ArtifactBreakthroughs,
  BuildingLevels,
  CharacterClassId,
  Coordinates,
  GameObjectDef,
  PlanetSpecialization,
  ProductionBreakdown,
  ProductionPercentages,
  Resources,
  TechLevels,
  UnitCounts,
  UniverseSettings,
} from './types.js';

export const DEFAULT_PRODUCTION_PERCENTAGES: ProductionPercentages = {
  metal_mine: 100,
  crystal_mine: 100,
  deuterium_synthesizer: 100,
  solar_plant: 100,
  fusion_plant: 100,
  solar_satellite: 100,
};

export const DEFAULT_UNIVERSE_SETTINGS: UniverseSettings = {
  universeName: 'DevBox Nexus',
  galaxies: 2,
  systems: 50,
  economySpeed: 10,
  fleetSpeed: 5,
  researchSpeed: 10,
  debrisRatio: 0.3,
  defenseRepairRate: 0.7,
  aiEnabled: true,
  aiAggression: 'normal',
  newbieProtectionPoints: 500,
};

export function getUpgradeCost(objectId: string, targetLevel: number): Resources {
  const def = GAME_OBJECTS_BY_ID[objectId];
  if (!def) throw new Error(`Unknown game object: ${objectId}`);
  if (def.costFactor === 1) {
    return { ...def.baseCost };
  }
  const mult = Math.pow(def.costFactor, Math.max(0, targetLevel - 1));
  return {
    metal: Math.floor(def.baseCost.metal * mult),
    crystal: Math.floor(def.baseCost.crystal * mult),
    deuterium: Math.floor(def.baseCost.deuterium * mult),
    solaris: Math.floor((def.baseCost.solaris ?? 0) * mult),
  };
}

export function getUnitBatchCost(objectId: string, quantity: number): Resources {
  const def = GAME_OBJECTS_BY_ID[objectId];
  if (!def) throw new Error(`Unknown game object: ${objectId}`);
  const qty = Math.max(1, Math.floor(quantity));
  return {
    metal: def.baseCost.metal * qty,
    crystal: def.baseCost.crystal * qty,
    deuterium: def.baseCost.deuterium * qty,
    solaris: (def.baseCost.solaris ?? 0) * qty,
  };
}

export function getStorageCapacity(level: number): number {
  if (level <= 0) return 10000;
  return 5000 * Math.floor(2.5 * Math.exp((20 * level) / 33));
}

export function calculateProduction(
  buildings: BuildingLevels,
  techs: TechLevels,
  solarSatellites: number,
  tempMax: number,
  economySpeed: number,
  percentages?: Partial<ProductionPercentages>,
  characterClass: CharacterClassId = 'none',
  crawlers = 0,
  specialization: PlanetSpecialization = 'balanced',
  breakthroughs?: ArtifactBreakthroughs,
  overdriveActive = false,
): ProductionBreakdown {
  const metalLvl = buildings.metal_mine ?? 0;
  const crystalLvl = buildings.crystal_mine ?? 0;
  const deutLvl = buildings.deuterium_synthesizer ?? 0;
  const solarisLvl = buildings.solaris_extractor ?? 0;
  const solarLvl = buildings.solar_plant ?? 0;
  const fusionLvl = buildings.fusion_plant ?? 0;

  const pct = (k: keyof ProductionPercentages) =>
    Math.max(0, Math.min(100, percentages?.[k] ?? 100)) / 100;

  const metalPct = pct('metal_mine');
  const crystalPct = pct('crystal_mine');
  const deutPct = pct('deuterium_synthesizer');
  const solarPct = pct('solar_plant');
  const fusionPct = pct('fusion_plant');
  const satPct = pct('solar_satellite');

  const energyTech = techs.energy_technology ?? 0;
  const plasmaTech = techs.plasma_technology ?? 0;
  const tempAvg = tempMax - 20;
  const collectorMineBonus = characterClass === 'collector' ? 1.25 : 1.0;
  const collectorEnergyBonus = characterClass === 'collector' ? 1.1 : 1.0;

  // Energy produced
  const solarEnergy = Math.floor(20 * solarLvl * Math.pow(1.1, solarLvl) * solarPct);
  const fusionEnergy = Math.floor(
    30 * fusionLvl * Math.pow(1.05 + energyTech * 0.01, fusionLvl) * fusionPct,
  );
  const satEnergy = Math.floor(
    Math.max(0, Math.floor((tempMax + 140) / 6)) * Math.max(0, solarSatellites) * satPct,
  );
  const energyProduced = Math.floor((solarEnergy + fusionEnergy + satEnergy) * collectorEnergyBonus);

  // Energy consumed
  const metalEnergy = Math.ceil(10 * metalLvl * Math.pow(1.1, metalLvl) * metalPct);
  const crystalEnergy = Math.ceil(10 * crystalLvl * Math.pow(1.1, crystalLvl) * crystalPct);
  const deutEnergy = Math.ceil(20 * deutLvl * Math.pow(1.1, deutLvl) * deutPct);
  const solarisEnergy = Math.ceil(18 * solarisLvl * Math.pow(1.1, solarisLvl));
  const maxEffectiveCrawlers = (metalLvl + crystalLvl + deutLvl) * 8;
  const activeCrawlers = Math.min(Math.max(0, Math.floor(crawlers)), maxEffectiveCrawlers);
  const crawlerEnergy = activeCrawlers * 50;
  const energyConsumed = metalEnergy + crystalEnergy + deutEnergy + solarisEnergy + crawlerEnergy;

  const energyBalance = energyProduced - energyConsumed;
  const productionFactor =
    energyConsumed <= 0
      ? 1
      : energyProduced >= energyConsumed
        ? 1
        : Math.max(0, energyProduced / energyConsumed);

  const crawlerBonus = 1 + activeCrawlers * (characterClass === 'collector' ? 0.0003 : 0.0002);
  const specMineMult =
    specialization === 'mining' ? 1.15 : specialization === 'research' || specialization === 'fortress' ? 0.9 : 1.0;
  const reactorMult = 1 + 0.06 * (breakthroughs?.overclocked_reactors ?? 0);
  const ascensionMult = isCoreBreakthroughsMaxed(breakthroughs) ? 1.1 : 1.0;
  const singularityMult = 1 + 0.05 * (breakthroughs?.precursor_singularity ?? 0);
  const overdriveMult = overdriveActive ? 1.25 : 1.0;
  const globalMineMult =
    collectorMineBonus * crawlerBonus * specMineMult * reactorMult * ascensionMult * singularityMult * overdriveMult;

  // Base planetary income (scales with economy speed)
  const baseMetal = 30 * economySpeed;
  const baseCrystal = 15 * economySpeed;

  const rawMetal =
    30 *
    metalLvl *
    Math.pow(1.1, metalLvl) *
    metalPct *
    economySpeed *
    productionFactor *
    (1 + 0.01 * plasmaTech) *
    globalMineMult;
  const rawCrystal =
    20 *
    crystalLvl *
    Math.pow(1.1, crystalLvl) *
    crystalPct *
    economySpeed *
    productionFactor *
    (1 + 0.0066 * plasmaTech) *
    globalMineMult;
  const rawDeut =
    10 *
    deutLvl *
    Math.pow(1.1, deutLvl) *
    deutPct *
    Math.max(0.1, 1.44 - 0.004 * tempAvg) *
    economySpeed *
    productionFactor *
    (1 + 0.0033 * plasmaTech) *
    globalMineMult;

  // Hot-orbit specialization: scorching inner worlds (tempAvg 200+) yield up to 2.5x Solaris Alloy!
  const hotTempFactor = Math.max(0.25, 0.7 + tempAvg * 0.008);
  const rawSolaris =
    8 *
    solarisLvl *
    Math.pow(1.1, solarisLvl) *
    hotTempFactor *
    economySpeed *
    productionFactor *
    globalMineMult;

  const fusionDeutUse = Math.floor(10 * fusionLvl * Math.pow(1.1, fusionLvl) * fusionPct * economySpeed);

  return {
    metalPerHour: Math.floor(baseMetal + rawMetal),
    crystalPerHour: Math.floor(baseCrystal + rawCrystal),
    deuteriumPerHour: Math.floor(Math.max(0, rawDeut - fusionDeutUse)),
    solarisPerHour: Math.floor(rawSolaris),
    energyProduced,
    energyConsumed,
    energyBalance,
    productionFactor,
    storageCapacity: {
      metal: getStorageCapacity(buildings.metal_store ?? 0),
      crystal: getStorageCapacity(buildings.crystal_store ?? 0),
      deuterium: getStorageCapacity(buildings.deuterium_store ?? 0),
      solaris: Math.floor(5000 * Math.pow(2, buildings.solaris_vault ?? 0)),
    },
  };
}

export function getBuildingDurationSeconds(
  cost: Resources,
  robotFactoryLevel: number,
  naniteFactoryLevel: number,
  economySpeed: number,
): number {
  const denom = 2500 * (1 + robotFactoryLevel) * Math.pow(2, naniteFactoryLevel) * economySpeed;
  const hours = (cost.metal + cost.crystal) / Math.max(1, denom);
  return Math.max(1, Math.floor(hours * 3600));
}

export function getResearchDurationSeconds(
  cost: Resources,
  researchLabLevel: number,
  researchSpeed: number,
  characterClass: CharacterClassId = 'none',
): number {
  const classMult = characterClass === 'discoverer' ? 1.25 : 1.0;
  const denom = 1000 * (1 + researchLabLevel) * researchSpeed * classMult;
  const hours = (cost.metal + cost.crystal) / Math.max(1, denom);
  return Math.max(1, Math.floor(hours * 3600));
}

export function getUnitDurationSeconds(
  unitDef: GameObjectDef,
  shipyardLevel: number,
  naniteFactoryLevel: number,
  economySpeed: number,
): number {
  const denom = 2500 * (1 + shipyardLevel) * Math.pow(2, naniteFactoryLevel) * economySpeed;
  const hours = (unitDef.baseCost.metal + unitDef.baseCost.crystal) / Math.max(1, denom);
  return Math.max(1, Math.floor(hours * 3600));
}

export function checkRequirements(
  objectId: string,
  buildings: BuildingLevels,
  techs: TechLevels,
): { met: boolean; missing: { id: string; name: string; required: number; current: number }[] } {
  const def = GAME_OBJECTS_BY_ID[objectId];
  if (!def) return { met: false, missing: [] };
  const missing: { id: string; name: string; required: number; current: number }[] = [];
  for (const req of def.requirements) {
    const reqDef = GAME_OBJECTS_BY_ID[req.id];
    const current =
      reqDef?.category === 'research' ? (techs[req.id] ?? 0) : (buildings[req.id] ?? 0);
    if (current < req.level) {
      missing.push({
        id: req.id,
        name: reqDef?.name ?? req.id,
        required: req.level,
        current,
      });
    }
  }
  return { met: missing.length === 0, missing };
}

export function getShipSpeed(shipId: string, techs: TechLevels): number {
  const def = GAME_OBJECTS_BY_ID[shipId];
  if (!def?.combat || def.combat.speed <= 0) return 0;

  let drive = def.combat.baseDrive;
  let baseSpeed = def.combat.speed;

  if (def.combat.speedUpgrades) {
    for (const upg of def.combat.speedUpgrades) {
      if ((techs[upg.driveId] ?? 0) >= upg.minLevel) {
        drive = upg.driveId;
        if (upg.newBaseSpeed) baseSpeed = upg.newBaseSpeed;
      }
    }
  }

  let bonus = 0;
  if (drive === 'combustion_drive') bonus = 0.1 * (techs.combustion_drive ?? 0);
  else if (drive === 'impulse_drive') bonus = 0.2 * (techs.impulse_drive ?? 0);
  else if (drive === 'hyperspace_drive') bonus = 0.3 * (techs.hyperspace_drive ?? 0);

  return Math.floor(baseSpeed * (1 + bonus));
}

export function calculateDistance(origin: Coordinates, target: Coordinates): number {
  if (origin.galaxy !== target.galaxy) {
    return Math.abs(origin.galaxy - target.galaxy) * 20000;
  }
  if (origin.system !== target.system) {
    return Math.abs(origin.system - target.system) * 95 + 2700;
  }
  if (origin.position !== target.position) {
    return Math.abs(origin.position - target.position) * 5 + 1000;
  }
  return 5;
}

export function calculateFleetFlight(
  origin: Coordinates,
  target: Coordinates,
  ships: UnitCounts,
  techs: TechLevels,
  fleetSpeed: number,
  speedPercent = 100,
  characterClass: CharacterClassId = 'none',
  fuelRefineryLevel = 0,
): { distance: number; slowestSpeed: number; durationSeconds: number; fuel: number; cargoCapacity: number } {
  const distance = calculateDistance(origin, target);
  let slowestSpeed = Infinity;
  let cargoCapacity = 0;
  const hyperBonus = (1 + 0.05 * (techs.hyperspace_technology ?? 0)) * (characterClass === 'collector' ? 1.25 : 1.0);
  const cargoIds = new Set(['small_cargo', 'large_cargo']);
  const combatIds = new Set(['light_fighter', 'heavy_fighter', 'cruiser', 'battle_ship', 'battlecruiser', 'bomber', 'destroyer']);
  const logisticsSpeedBonus = 1 + 0.05 * (techs.automated_logistics_tech ?? 0);

  const effectiveSpeed = (shipId: string) => {
    let s = getShipSpeed(shipId, techs);
    if (cargoIds.has(shipId)) {
      if (characterClass === 'collector') s = Math.floor(s * 1.5);
      s = Math.floor(s * logisticsSpeedBonus);
    }
    if (characterClass === 'general' && combatIds.has(shipId)) s = Math.floor(s * 1.25);
    return s;
  };

  for (const [shipId, count] of Object.entries(ships)) {
    if (count <= 0) continue;
    const def = GAME_OBJECTS_BY_ID[shipId];
    if (!def?.combat || def.combat.speed <= 0) continue;
    const speed = effectiveSpeed(shipId);
    if (speed > 0 && speed < slowestSpeed) slowestSpeed = speed;
    cargoCapacity += Math.floor(def.combat.cargo * hyperBonus) * count;
  }

  if (!Number.isFinite(slowestSpeed) || slowestSpeed <= 0) {
    return { distance, slowestSpeed: 0, durationSeconds: 0, fuel: 0, cargoCapacity: 0 };
  }

  const speedFactor = Math.max(0.1, Math.min(1, speedPercent / 100));
  const durationSeconds = Math.max(
    5,
    Math.round((10 + (3500 / speedFactor) * Math.sqrt((10 * distance) / slowestSpeed)) / fleetSpeed),
  );

  const refineryMult = Math.max(0.6, 1 - 0.04 * Math.max(0, fuelRefineryLevel));
  const fuelMult = (characterClass === 'discoverer' ? 0.75 : 1.0) * refineryMult;
  let totalFuel = 0;
  for (const [shipId, count] of Object.entries(ships)) {
    if (count <= 0) continue;
    const def = GAME_OBJECTS_BY_ID[shipId];
    if (!def?.combat || def.combat.fuel <= 0) continue;
    const shipSpeed = effectiveSpeed(shipId);
    const spdVal = (35000 / Math.max(1, durationSeconds * fleetSpeed - 10)) * Math.sqrt((distance * 10) / Math.max(1, shipSpeed));
    const basicConsumption = def.combat.fuel * count * fuelMult;
    totalFuel += 1 + Math.round((basicConsumption * distance) / 35000 * Math.pow(spdVal / 10 + 1, 2));
  }

  return {
    distance,
    slowestSpeed,
    durationSeconds,
    fuel: Math.max(1, Math.floor(totalFuel)),
    cargoCapacity,
  };
}

export function getMaxPlanets(astrophysicsLevel: number): number {
  return Math.floor((astrophysicsLevel + 1) / 2) + 1;
}

export function getEnergyRequirement(objectId: string, targetLevel: number): number {
  const def = GAME_OBJECTS_BY_ID[objectId];
  if (!def?.energyRequirementBase) return 0;
  return Math.floor(def.energyRequirementBase * Math.pow(def.costFactor, Math.max(0, targetLevel - 1)));
}

export function getEffectiveResearchLabLevel(
  allPlanetLabLevels: number[],
  irnLevel: number,
): number {
  const sorted = [...allPlanetLabLevels].filter((l) => l > 0).sort((a, b) => b - a);
  const linked = Math.max(1, 1 + Math.max(0, irnLevel));
  return sorted.slice(0, linked).reduce((sum, l) => sum + l, 0);
}

export function getMaxSupplyRoutes(logisticsTechLevel: number): number {
  return 3 + Math.max(0, logisticsTechLevel) * 2;
}

export function getDarkMatterPerHour(synthesizerLevel: number): number {
  return Math.max(0, synthesizerLevel) * 5;
}

export function getMaxPopulation(habitatDomeLevel: number): number {
  return 10000 + Math.max(0, habitatDomeLevel) * 15000;
}

export function getPopulationGrowthPerHour(
  habitatDomeLevel: number,
  economySpeed: number,
  specialization: PlanetSpecialization = 'balanced',
  xenobiologyLevel = 0,
): number {
  const base = 180 + Math.max(0, habitatDomeLevel) * 240;
  const specMult = specialization === 'research' ? 1.15 : 1.0;
  const xenoMult = 1 + 0.12 * Math.max(0, xenobiologyLevel);
  return Math.floor(base * Math.max(1, economySpeed * 0.25) * specMult * xenoMult);
}

export function getWorkforceBonus(population: number): number {
  // +1% Shipyard & Research efficiency per 10,000 colonists, up to +25%
  return Math.min(0.25, Math.floor(Math.max(0, population) / 10000) * 0.01);
}

export interface ArtifactBreakthroughDef {
  id: keyof ArtifactBreakthroughs;
  name: string;
  description: string;
  maxLevel: number;
  baseArtifactCost: number;
}

export const ARTIFACT_BREAKTHROUGHS: readonly ArtifactBreakthroughDef[] = [
  {
    id: 'overclocked_reactors',
    name: 'Overclocked Reactors',
    description: '+6% Metal, Crystal, Deuterium & Solaris production across all colonies per level.',
    maxLevel: 5,
    baseArtifactCost: 2,
  },
  {
    id: 'hyper_alloy_hulls',
    name: 'Hyper-Alloy Hulls',
    description: '+1 effective Weapons, Shielding & Armour combat level across all fleets per level.',
    maxLevel: 5,
    baseArtifactCost: 2,
  },
  {
    id: 'subspace_slipstream',
    name: 'Subspace Slipstream',
    description: '+8% flight speed across all ships per level.',
    maxLevel: 5,
    baseArtifactCost: 2,
  },
  {
    id: 'quantum_assembly',
    name: 'Quantum Assembly',
    description: '-8% building & shipyard construction time across your empire per level.',
    maxLevel: 5,
    baseArtifactCost: 2,
  },
  {
    id: 'xenobiology_archive',
    name: 'Xenobiology Archive',
    description: '+12% Colonist growth rate and +10% Research speed per level.',
    maxLevel: 5,
    baseArtifactCost: 2,
  },
];

export const PRECURSOR_SINGULARITY_DEF: ArtifactBreakthroughDef = {
  id: 'precursor_singularity',
  name: 'Precursor Singularity',
  description:
    'Secret Capstone (requires 25/25 Core Breakthroughs): +1 Flagship Module Slot (4 total), -20% Megastructure build time & +5% All-Resource Yield per level.',
  maxLevel: 3,
  baseArtifactCost: 10,
};

export const ALL_ARTIFACT_BREAKTHROUGHS: ArtifactBreakthroughDef[] = [
  ...ARTIFACT_BREAKTHROUGHS,
  PRECURSOR_SINGULARITY_DEF,
];

export function isCoreBreakthroughsMaxed(breakthroughs?: ArtifactBreakthroughs): boolean {
  if (!breakthroughs) return false;
  return ARTIFACT_BREAKTHROUGHS.every((b) => (breakthroughs[b.id] ?? 0) >= b.maxLevel);
}

export function getCoreBreakthroughProgress(breakthroughs?: ArtifactBreakthroughs): {
  current: number;
  total: number;
} {
  let current = 0;
  let total = 0;
  for (const b of ARTIFACT_BREAKTHROUGHS) {
    current += Math.min(b.maxLevel, breakthroughs?.[b.id] ?? 0);
    total += b.maxLevel;
  }
  return { current, total };
}

export function getBreakthroughCost(def: ArtifactBreakthroughDef, currentLevel: number): number {
  return def.baseArtifactCost + currentLevel * 2;
}

export function getMaxFleetSlots(
  computerTechLevel: number,
  characterClass: CharacterClassId = 'none',
): number {
  const bonus = characterClass === 'general' || characterClass === 'discoverer' ? 2 : 0;
  return 1 + Math.max(0, computerTechLevel) + bonus;
}

export function getSpaceDockRepairRate(
  spaceDockLevel: number,
  characterClass: CharacterClassId = 'none',
): number {
  if (spaceDockLevel <= 0) return 0;
  const base = Math.min(0.4, 0.22 + spaceDockLevel * 0.02);
  return Math.min(0.55, base + (characterClass === 'general' ? 0.1 : 0));
}

export function getPlanetTempRange(position: number): { min: number; max: number } {
  const ranges: Record<number, [number, number]> = {
    1: [220, 260],
    2: [170, 210],
    3: [120, 160],
    4: [70, 110],
    5: [60, 100],
    6: [50, 90],
    7: [40, 80],
    8: [30, 70],
    9: [20, 60],
    10: [10, 50],
    11: [0, 40],
    12: [-10, 30],
    13: [-50, -10],
    14: [-90, -50],
    15: [-130, -90],
  };
  const [min, max] = ranges[position] ?? [20, 60];
  return { min, max };
}

export function getPlanetMaxFields(position: number, terraformerLevel = 0): number {
  const baseByPos: Record<number, number> = {
    1: 102, 2: 112, 3: 138, 4: 174, 5: 190,
    6: 204, 7: 215, 8: 228, 9: 215, 10: 196,
    11: 178, 12: 158, 13: 132, 14: 114, 15: 98,
  };
  return (baseByPos[position] ?? 180) + terraformerLevel * 5;
}

/**
 * Authentic OGame Moon Destruction probabilities:
 * - Moon destruction chance (%): (100 - sqrt(diameter)) * sqrt(deathstars)
 * - Deathstar loss (graviton backfire) chance (%): sqrt(diameter) / 2
 */
export function calculateMoonDestructionChances(
  moonDiameter: number,
  deathstarCount: number,
): { moonDestroyChance: number; deathstarLossChance: number } {
  const d = Math.max(1, moonDiameter);
  const rips = Math.max(0, deathstarCount);
  if (rips === 0) return { moonDestroyChance: 0, deathstarLossChance: 0 };
  const rawDestroy = (100 - Math.sqrt(d)) * Math.sqrt(rips);
  const rawLoss = Math.sqrt(d) / 2;
  return {
    moonDestroyChance: Math.max(0, Math.min(100, Number(rawDestroy.toFixed(2)))),
    deathstarLossChance: Math.max(0, Math.min(100, Number(rawLoss.toFixed(2)))),
  };
}
