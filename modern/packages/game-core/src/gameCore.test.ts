import { describe, expect, it } from 'vitest';
import {
  calculateFleetFlight,
  calculateMoonDestructionChances,
  calculateProduction,
  checkRequirements,
  getEffectiveResearchLabLevel,
  getEnergyRequirement,
  getStorageCapacity,
  getUpgradeCost,
  runBattle,
  simulateBattleBatch,
} from './index.js';

describe('@ogamex/game-core formulas', () => {
  it('computes authentic OGame metal mine upgrade costs', () => {
    expect(getUpgradeCost('metal_mine', 1)).toEqual({ metal: 60, crystal: 15, deuterium: 0, solaris: 0 });
    expect(getUpgradeCost('metal_mine', 2)).toEqual({ metal: 90, crystal: 22, deuterium: 0, solaris: 0 });
    expect(getUpgradeCost('metal_mine', 5)).toEqual({ metal: 303, crystal: 75, deuterium: 0, solaris: 0 });
  });

  it('computes storage capacity scaling', () => {
    expect(getStorageCapacity(0)).toBe(10000);
    expect(getStorageCapacity(1)).toBe(20000);
    expect(getStorageCapacity(2)).toBe(40000);
  });

  it('scales resource production with energy balance and economy speed', () => {
    const powered = calculateProduction(
      { metal_mine: 5, crystal_mine: 3, solar_plant: 6 },
      { plasma_technology: 0 },
      0,
      50,
      10,
    );
    expect(powered.productionFactor).toBe(1);
    expect(powered.metalPerHour).toBeGreaterThan(2000);

    const unpowered = calculateProduction(
      { metal_mine: 5, crystal_mine: 3, solar_plant: 0 },
      {},
      0,
      50,
      10,
    );
    expect(unpowered.productionFactor).toBe(0);
    expect(unpowered.metalPerHour).toBe(300); // base planetary metal * 10x

    const throttled = calculateProduction(
      { metal_mine: 5, crystal_mine: 3, solar_plant: 6 },
      {},
      0,
      50,
      10,
      { metal_mine: 50 },
    );
    expect(throttled.metalPerHour).toBeLessThan(powered.metalPerHour);
    expect(throttled.energyConsumed).toBeLessThan(powered.energyConsumed);
  });

  it('validates tech tree requirements', () => {
    const missing = checkRequirements('cruiser', { shipyard: 3 }, { impulse_drive: 2 });
    expect(missing.met).toBe(false);
    expect(missing.missing.length).toBe(3);

    const met = checkRequirements(
      'cruiser',
      { shipyard: 5 },
      { impulse_drive: 4, ion_technology: 2 },
    );
    expect(met.met).toBe(true);
  });

  it('calculates fleet flight duration, fuel, and cargo', () => {
    const flight = calculateFleetFlight(
      { galaxy: 1, system: 10, position: 4 },
      { galaxy: 1, system: 12, position: 8 },
      { light_fighter: 10, small_cargo: 5 },
      { combustion_drive: 4, hyperspace_technology: 2 },
      5,
    );
    expect(flight.distance).toBe(2 * 95 + 2700);
    expect(flight.durationSeconds).toBeGreaterThan(5);
    expect(flight.fuel).toBeGreaterThan(0);
    expect(flight.cargoCapacity).toBeGreaterThan(25000);
  });
  it('calculates authentic OGame moon destruction and deathstar loss chances', () => {
    const single = calculateMoonDestructionChances(8100, 1);
    // (100 - 90) * 1 = 10%, sqrt(8100)/2 = 45%
    expect(single.moonDestroyChance).toBe(10);
    expect(single.deathstarLossChance).toBe(45);

    const swarm = calculateMoonDestructionChances(8100, 100);
    expect(swarm.moonDestroyChance).toBe(100);
    expect(swarm.deathstarLossChance).toBe(45);
  });

  it('computes IRN pooled labs, Graviton energy requirement, Crawler boost, and Fuel Refinery discount', () => {
    expect(getEffectiveResearchLabLevel([12, 10, 8, 4], 0)).toBe(12);
    expect(getEffectiveResearchLabLevel([12, 10, 8, 4], 2)).toBe(30); // top 3 labs
    expect(getEnergyRequirement('graviton_technology', 1)).toBe(300000);
    expect(getEnergyRequirement('graviton_technology', 2)).toBe(900000);

    const noCrawl = calculateProduction({ metal_mine: 10, solar_plant: 25 }, {}, 0, 50, 10, undefined, 'collector', 0);
    const withCrawl = calculateProduction({ metal_mine: 10, solar_plant: 25 }, {}, 0, 50, 10, undefined, 'collector', 50);
    expect(withCrawl.metalPerHour).toBeGreaterThan(noCrawl.metalPerHour);

    const baseFlight = calculateFleetFlight(
      { galaxy: 1, system: 1, position: 4 },
      { galaxy: 1, system: 10, position: 4 },
      { cruiser: 10 },
      { impulse_drive: 5 },
      5,
      100,
      'none',
      0,
    );
    const refinedFlight = calculateFleetFlight(
      { galaxy: 1, system: 1, position: 4 },
      { galaxy: 1, system: 10, position: 4 },
      { cruiser: 10 },
      { impulse_drive: 5 },
      5,
      100,
      'none',
      5,
    );
    expect(refinedFlight.fuel).toBeLessThan(baseFlight.fuel);
  });
});

describe('@ogamex/game-core battle engine', () => {
  it('resolves decisive attacker victory with loot and debris', () => {
    const res = runBattle(
      { units: { cruiser: 20, large_cargo: 5 }, weaponsTech: 5, shieldingTech: 5, armourTech: 5 },
      { units: { light_fighter: 15, rocket_launcher: 10 }, weaponsTech: 1, shieldingTech: 1, armourTech: 1 },
      { defenderResources: { metal: 100000, crystal: 50000, deuterium: 20000 } },
    );
    expect(res.winner).toBe('attacker');
    expect(res.loot.metal).toBeGreaterThan(0);
    expect(res.debris.metal).toBeGreaterThan(0);
  });

  it('runs Monte Carlo batch simulation', () => {
    const sim = simulateBattleBatch(
      { units: { battle_ship: 10 }, weaponsTech: 6, shieldingTech: 6, armourTech: 6 },
      { units: { cruiser: 15, light_laser: 20 }, weaponsTech: 4, shieldingTech: 4, armourTech: 4 },
      15,
    );
    expect(sim.iterations).toBe(15);
    expect(sim.attackerWinRate + sim.defenderWinRate + sim.drawRate).toBeCloseTo(1, 5);
  });
});
