export type CharacterClassId = 'none' | 'collector' | 'general' | 'discoverer';

export interface CharacterClassDef {
  id: Exclude<CharacterClassId, 'none'>;
  name: string;
  tagline: string;
  bonuses: string[];
}

export type ObjectCategory =
  | 'resource'
  | 'facility'
  | 'research'
  | 'ship'
  | 'defense';

export interface Resources {
  metal: number;
  crystal: number;
  deuterium: number;
  solaris?: number;
}

export type PlanetSpecialization = 'balanced' | 'mining' | 'research' | 'fortress';

export interface ArtifactBreakthroughs {
  overclocked_reactors?: number;
  hyper_alloy_hulls?: number;
  subspace_slipstream?: number;
  quantum_assembly?: number;
  xenobiology_archive?: number;
  precursor_singularity?: number;
}

export interface Coordinates {
  galaxy: number;
  system: number;
  position: number;
}

export interface Requirement {
  id: string;
  level: number;
}

export interface SpeedUpgrade {
  driveId: 'impulse_drive' | 'hyperspace_drive';
  minLevel: number;
  newBaseSpeed?: number;
}

export interface CombatStats {
  hull: number; // structural integrity (metal + crystal)
  shield: number;
  attack: number;
  speed: number;
  cargo: number;
  fuel: number;
  baseDrive: 'combustion_drive' | 'impulse_drive' | 'hyperspace_drive' | 'none';
  speedUpgrades?: SpeedUpgrade[];
  rapidfire?: Record<string, number>;
}

export interface GameObjectDef {
  id: string;
  numericId: number;
  name: string;
  category: ObjectCategory;
  description: string;
  baseCost: Resources;
  costFactor: number; // 1 for ships/defenses
  energyRequirementBase?: number; // e.g. 300000 for Graviton Technology
  requirements: Requirement[];
  combat?: CombatStats;
  maxCount?: number; // e.g. 1 for shield domes
  consumesField?: boolean;
}

export interface UniverseSettings {
  universeName: string;
  galaxies: number;
  systems: number;
  economySpeed: number;
  fleetSpeed: number;
  researchSpeed: number;
  debrisRatio: number; // 0.3 = 30%
  defenseRepairRate: number; // 0.7 = 70%
  aiEnabled: boolean;
  aiAggression: 'passive' | 'normal' | 'aggressive';
  newbieProtectionPoints: number;
}

export interface TechLevels {
  [researchId: string]: number;
}

export interface BuildingLevels {
  [buildingId: string]: number;
}

export interface UnitCounts {
  [unitId: string]: number;
}

export interface ProductionPercentages {
  metal_mine: number;
  crystal_mine: number;
  deuterium_synthesizer: number;
  solar_plant: number;
  fusion_plant: number;
  solar_satellite: number;
}

export interface ProductionBreakdown {
  metalPerHour: number;
  crystalPerHour: number;
  deuteriumPerHour: number;
  solarisPerHour: number;
  energyProduced: number;
  energyConsumed: number;
  energyBalance: number;
  productionFactor: number; // 0..1
  storageCapacity: Resources & { solaris: number };
}

export type MissionType =
  | 'attack'
  | 'acs_attack'
  | 'acs_defend'
  | 'moon_destruction'
  | 'espionage'
  | 'transport'
  | 'deploy'
  | 'colonize'
  | 'recycle'
  | 'expedition';

export interface CombatantInput {
  units: UnitCounts;
  weaponsTech: number;
  shieldingTech: number;
  armourTech: number;
}

export interface BattleRoundSummary {
  round: number;
  attackerShots: number;
  attackerDamage: number;
  attackerAbsorbed: number;
  defenderShots: number;
  defenderDamage: number;
  defenderAbsorbed: number;
  attackerRemaining: UnitCounts;
  defenderRemaining: UnitCounts;
}

export interface BattleResult {
  winner: 'attacker' | 'defender' | 'draw';
  rounds: BattleRoundSummary[];
  attackerStart: UnitCounts;
  defenderStart: UnitCounts;
  attackerEnd: UnitCounts;
  defenderEnd: UnitCounts;
  attackerLosses: Resources;
  defenderLosses: Resources;
  debris: { metal: number; crystal: number };
  loot: Resources;
  repairedDefenses: UnitCounts;
  moonChance: number;
}

export interface SimulationBatchResult {
  iterations: number;
  attackerWinRate: number;
  defenderWinRate: number;
  drawRate: number;
  avgAttackerLosses: Resources;
  avgDefenderLosses: Resources;
  avgDebris: { metal: number; crystal: number };
  avgLoot: Resources;
  avgRounds: number;
  sampleBattle: BattleResult;
}
