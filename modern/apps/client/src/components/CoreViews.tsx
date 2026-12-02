import { useEffect, useState } from 'react';
import {
  DEFAULT_PRODUCTION_PERCENTAGES,
  GAME_OBJECTS_BY_ID,
  calculateProduction,
  checkRequirements,
  getBuildingDurationSeconds,
  getEffectiveResearchLabLevel,
  getEnergyRequirement,
  getObjectsByCategory,
  getResearchDurationSeconds,
  getUnitBatchCost,
  getUnitDurationSeconds,
  getUpgradeCost,
  type ObjectCategory,
  type ProductionPercentages,
  type Resources,
} from '@ogamex/game-core';
import {
  AlertTriangle,
  ArrowUpCircle,
  ChevronDown,
  ChevronUp,
  Clock,
  Edit3,
  Hourglass,
  Lock,
  Navigation,
  RotateCcw,
  ShieldCheck,
  Sliders,
  Sparkles,
  Trash2,
  TrendingUp,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../api';
import { useGameStore, type GameStateData, type PlanetData } from '../store';
import { MissileLaunchCard } from './DeepMechanicsViews';
import { fmtDuration, fmtNum } from './format';

type AffordabilityEta =
  | { status: 'ready' }
  | { status: 'eta'; seconds: number; bottleneck: string }
  | { status: 'storage_cap'; resource: string }
  | { status: 'no_prod'; resource: string };

function getAffordabilityEta(
  cost: Resources,
  live: Resources,
  production: PlanetData['production'],
): AffordabilityEta {
  const checks: {
    label: string;
    need: number;
    have: number;
    perHour: number;
    cap: number;
  }[] = [
    {
      label: 'Metal',
      need: cost.metal,
      have: live.metal,
      perHour: production.metalPerHour,
      cap: production.storageCapacity.metal,
    },
    {
      label: 'Crystal',
      need: cost.crystal,
      have: live.crystal,
      perHour: production.crystalPerHour,
      cap: production.storageCapacity.crystal,
    },
    {
      label: 'Deut',
      need: cost.deuterium,
      have: live.deuterium,
      perHour: production.deuteriumPerHour,
      cap: production.storageCapacity.deuterium,
    },
  ];

  let maxSec = 0;
  let bottleneck = '';

  for (const c of checks) {
    if (c.have >= c.need) continue;
    if (c.need > c.cap) {
      return { status: 'storage_cap', resource: c.label };
    }
    if (c.perHour <= 0) {
      return { status: 'no_prod', resource: c.label };
    }
    const sec = Math.ceil(((c.need - c.have) / c.perHour) * 3600);
    if (sec > maxSec) {
      maxSec = sec;
      bottleneck = c.label;
    }
  }

  if (maxSec <= 0) return { status: 'ready' };
  return { status: 'eta', seconds: maxSec, bottleneck };
}

function AffordabilityClockBadge({ eta }: { eta: AffordabilityEta }) {
  if (eta.status === 'ready') return null;
  if (eta.status === 'storage_cap') {
    return (
      <div className="mt-2 flex items-center justify-between rounded-lg border border-amber-500/30 bg-amber-950/30 px-2.5 py-1 text-[11px] text-amber-200">
        <span className="flex items-center gap-1.5">
          <AlertTriangle className="h-3 w-3 text-amber-400" />
          Storage cap too low
        </span>
        <span className="font-mono text-[10px] text-amber-300">{eta.resource}</span>
      </div>
    );
  }
  if (eta.status === 'no_prod') {
    return (
      <div className="mt-2 flex items-center justify-between rounded-lg border border-rose-500/25 bg-rose-950/25 px-2.5 py-1 text-[11px] text-rose-200">
        <span className="flex items-center gap-1.5">
          <Hourglass className="h-3 w-3 text-rose-400" />
          No {eta.resource}/h income
        </span>
      </div>
    );
  }
  return (
    <div className="mt-2 flex items-center justify-between rounded-lg border border-cyan-500/25 bg-cyan-950/25 px-2.5 py-1 text-[11px] text-cyan-200 tabular-nums">
      <span className="flex items-center gap-1.5">
        <Hourglass className="h-3 w-3 text-cyan-400" />
        Ready in <strong className="font-mono text-white">{fmtDuration(eta.seconds)}</strong>
      </span>
      <span className="font-mono text-[10px] text-cyan-300/80">waiting: {eta.bottleneck}</span>
    </div>
  );
}

export function OverviewView({
  state,
  planet,
  now,
}: {
  state: GameStateData;
  planet: PlanetData;
  now: number;
}) {
  const { refreshState, pushToast, setActiveTab } = useGameStore();
  const [renaming, setRenaming] = useState(false);
  const [newName, setNewName] = useState(planet.name);
  const [relocateOpen, setRelocateOpen] = useState(false);
  const [relocateCoords, setRelocateCoords] = useState({
    galaxy: planet.galaxy,
    system: planet.system,
    position: planet.position,
  });
  const [confirmAbandon, setConfirmAbandon] = useState(false);

  async function handleRelocate() {
    try {
      await apiFetch(`/api/planets/${planet.id}/relocate`, {
        method: 'POST',
        body: relocateCoords,
      });
      setRelocateOpen(false);
      pushToast(
        `Relocated ${planet.name} to [${relocateCoords.galaxy}:${relocateCoords.system}:${relocateCoords.position}]!`,
        'success',
      );
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  async function handleAbandon() {
    try {
      await apiFetch(`/api/planets/${planet.id}`, { method: 'DELETE' });
      setConfirmAbandon(false);
      pushToast(`Abandoned colony ${planet.name}.`, 'info');
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  async function saveRename() {
    try {
      await apiFetch(`/api/planets/${planet.id}/rename`, {
        method: 'POST',
        body: { name: newName },
      });
      setRenaming(false);
      pushToast('Planet renamed.', 'success');
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  async function cancelBuild(queueId: number) {
    try {
      await apiFetch(`/api/planets/${planet.id}/build/${queueId}`, { method: 'DELETE' });
      pushToast('Construction cancelled & refunded.', 'info');
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  async function cancelResearch(queueId: number) {
    try {
      await apiFetch(`/api/research/${queueId}`, { method: 'DELETE' });
      pushToast('Research cancelled & refunded.', 'info');
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  async function recallFleet(fleetId: number) {
    try {
      await apiFetch(`/api/fleets/${fleetId}/recall`, { method: 'POST' });
      pushToast('Fleet recalled.', 'info');
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  async function handleEmergencyFleetSave() {
    try {
      const res = await apiFetch<{
        shipsSaved: number;
        cargoSaved: Resources;
        destination: string;
        missionType: string;
      }>(`/api/planets/${planet.id}/emergency-fleet-save`, { method: 'POST' });
      const totalCargo = res.cargoSaved.metal + res.cargoSaved.crystal + res.cargoSaved.deuterium;
      pushToast(
        `Emergency Fleet Save launched! Evacuated ${fmtNum(res.shipsSaved)} ships & ${fmtNum(totalCargo)} resources to ${res.destination} (${res.missionType}).`,
        'success',
      );
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  const flyableShipsCount = Object.entries(planet.ships).reduce(
    (sum, [id, cnt]) => (id === 'solar_satellite' ? sum : sum + cnt),
    0,
  );

  const activeBuild = planet.buildQueue[0];
  const activeResearch = state.researchQueue[0];

  return (
    <div className="space-y-6">
      {/* Active Galactic Event Banner */}
      {state.activeEvents && state.activeEvents.length > 0 && (
        <div
          onClick={() => setActiveTab('events')}
          className="cursor-pointer rounded-2xl border border-amber-500/40 bg-gradient-to-r from-amber-950/40 via-slate-900/90 to-rose-950/35 px-4 py-3 text-xs transition hover:border-amber-400/70"
        >
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <Sparkles className="h-4 w-4 text-amber-300" />
              <span className="font-semibold text-amber-200">
                LIVE GALACTIC EVENT: {state.activeEvents[0].title}
              </span>
              {state.activeEvents.length > 1 && (
                <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] text-amber-200">
                  +{state.activeEvents.length - 1} more
                </span>
              )}
            </div>
            <span className="font-semibold text-cyan-300 hover:underline">
              Open Event Command &rarr;
            </span>
          </div>
        </div>
      )}

      {/* Planet Hero — Living Orbital Diorama */}
      {(() => {
        const hasMoon = state.moons.some((m) => m.planetId === planet.id);
        const hasShield =
          (planet.defenses.small_shield_dome ?? 0) > 0 || (planet.defenses.large_shield_dome ?? 0) > 0;
        const satCount = planet.ships.solar_satellite ?? 0;
        return (
      <div className="hud-card starfield-bg relative overflow-hidden rounded-2xl border border-cyan-500/30 bg-gradient-to-br from-slate-950/90 via-slate-900/85 to-cyan-950/35 p-6 shadow-xl shadow-cyan-950/30">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="flex items-center gap-5">
            <div className="relative flex h-28 w-28 shrink-0 items-center justify-center">
              {/* Outer orbital ring (+ orbiting Moon if present) */}
              <div className="animate-orbit-slow pointer-events-none absolute inset-0 rounded-full border border-dashed border-cyan-400/35">
                {hasMoon && (
                  <span
                    className="absolute -top-1.5 left-1/2 h-3.5 w-3.5 -translate-x-1/2 rounded-full bg-gradient-to-br from-indigo-200 to-slate-400 shadow-md shadow-indigo-400/60 ring-1 ring-white/40"
                    title="Orbiting Moon"
                  />
                )}
              </div>
              {/* Inner orbital ring (+ Solar Satellite glints if built) */}
              <div className="animate-orbit-reverse pointer-events-none absolute inset-2 rounded-full border border-indigo-400/25">
                {satCount > 0 && (
                  <>
                    <span className="absolute top-1/2 -left-1 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-amber-300 shadow shadow-amber-400" />
                    {satCount >= 5 && (
                      <span className="absolute top-1/2 -right-1 h-1.5 w-1.5 -translate-y-1/2 rounded-full bg-amber-200 shadow shadow-amber-400" />
                    )}
                  </>
                )}
              </div>
              {/* Active construction glowing arc */}
              {activeBuild && (
                <div className="animate-orbit-slow pointer-events-none absolute -inset-1 rounded-full border-2 border-transparent border-t-emerald-400/80 border-r-cyan-400/50" />
              )}
              {/* Planetary Shield Dome halo */}
              {hasShield && (
                <div className="pointer-events-none absolute inset-3 rounded-full bg-cyan-400/10 ring-2 ring-cyan-400/50 blur-[1px]" />
              )}
              <img
                src={`/assets/planets/slot_${planet.position}.webp`}
                alt={planet.name}
                className="relative h-20 w-20 rounded-full object-cover shadow-lg shadow-cyan-500/30 ring-2 ring-cyan-400/40"
              />
            </div>
            <div>
              {renaming ? (
                <div className="flex items-center gap-2">
                  <input
                    value={newName}
                    onChange={(e) => setNewName(e.target.value)}
                    className="rounded-lg border border-cyan-500/40 bg-slate-950 px-2.5 py-1 text-sm text-white"
                  />
                  <button
                    type="button"
                    onClick={saveRename}
                    className="rounded-lg bg-cyan-600 px-3 py-1 text-xs font-medium text-white hover:bg-cyan-500"
                  >
                    Save
                  </button>
                  <button
                    type="button"
                    onClick={() => setRenaming(false)}
                    className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs text-slate-300"
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="flex items-center gap-2">
                  <h2 className="text-2xl font-bold text-white">{planet.name}</h2>
                  {state.user.activeTitle && (
                    <span className="rounded-full border border-amber-500/40 bg-amber-500/15 px-2.5 py-0.5 text-[11px] font-semibold text-amber-200">
                      ★ {state.user.activeTitle}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={() => {
                      setNewName(planet.name);
                      setRenaming(true);
                    }}
                    className="rounded-md p-1 text-slate-400 hover:bg-slate-800 hover:text-cyan-300"
                    title="Rename planet"
                  >
                    <Edit3 className="h-4 w-4" />
                  </button>
                </div>
              )}
              <div className="mt-1 flex flex-wrap gap-3 text-xs text-slate-400">
                <span className="font-mono text-cyan-300">
                  [{planet.galaxy}:{planet.system}:{planet.position}]
                </span>
                <span>
                  Fields: <strong className="text-slate-200">{planet.usedFields}</strong> /{' '}
                  {planet.maxFields}
                </span>
                <span>
                  Temp: <strong className="text-slate-200">{planet.tempMax - 40}°C</strong> to{' '}
                  <strong className="text-slate-200">{planet.tempMax}°C</strong>
                </span>
              </div>
              {state.settings.newbieProtectionPoints > 0 &&
                state.user.scoreTotal < state.settings.newbieProtectionPoints && (
                  <div className="mt-2 inline-flex items-center gap-1.5 rounded-full border border-emerald-500/35 bg-emerald-500/10 px-2.5 py-0.5 text-[11px] font-medium text-emerald-300">
                    <ShieldCheck className="h-3.5 w-3.5" />
                    Beginner Protection Active ({fmtNum(state.user.scoreTotal)} /{' '}
                    {fmtNum(state.settings.newbieProtectionPoints)} pts) — Immune to AI &amp; PvP
                    probes/raids
                  </div>
                )}
            </div>
          </div>

          <div className="grid grid-cols-3 gap-3 text-center">
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-2.5">
              <div className="text-[11px] text-slate-400">Economy</div>
              <div className="mt-0.5 font-mono text-base font-bold text-emerald-300">
                {fmtNum(state.user.scoreEconomy)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-2.5">
              <div className="text-[11px] text-slate-400">Research</div>
              <div className="mt-0.5 font-mono text-base font-bold text-cyan-300">
                {fmtNum(state.user.scoreResearch)}
              </div>
            </div>
            <div className="rounded-xl border border-slate-800 bg-slate-950/70 px-4 py-2.5">
              <div className="text-[11px] text-slate-400">Military</div>
              <div className="mt-0.5 font-mono text-base font-bold text-amber-300">
                {fmtNum(state.user.scoreMilitary)}
              </div>
            </div>
          </div>
        </div>

        {/* Colony Management Actions */}
        <div className="mt-4 flex flex-wrap items-center justify-between gap-2 border-t border-cyan-500/15 pt-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => {
                setRelocateCoords({
                  galaxy: planet.galaxy,
                  system: planet.system,
                  position: planet.position,
                });
                setRelocateOpen((v) => !v);
              }}
              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-500/15 px-3 py-1.5 font-medium text-indigo-200 ring-1 ring-indigo-500/35 hover:bg-indigo-500/25"
            >
              <Navigation className="h-3.5 w-3.5" /> Relocate Planet (2,500 DM)
            </button>

            {state.planets.length > 1 &&
              (!confirmAbandon ? (
                <button
                  type="button"
                  onClick={() => setConfirmAbandon(true)}
                  className="inline-flex items-center gap-1.5 rounded-lg bg-rose-500/10 px-3 py-1.5 font-medium text-rose-300 ring-1 ring-rose-500/30 hover:bg-rose-500/20"
                >
                  <Trash2 className="h-3.5 w-3.5" /> Abandon Colony
                </button>
              ) : (
                <div className="inline-flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={handleAbandon}
                    className="rounded-lg bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-500"
                  >
                    Confirm Abandon {planet.name}
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmAbandon(false)}
                    className="rounded-lg bg-slate-800 px-2.5 py-1.5 text-slate-300"
                  >
                    Cancel
                  </button>
                </div>
              ))}
          </div>
        </div>

        {relocateOpen && (
          <div className="mt-3 flex flex-wrap items-center gap-2 rounded-xl border border-indigo-500/30 bg-slate-950/80 p-3 text-xs">
            <span className="text-slate-300">Target Coords:</span>
            {(['galaxy', 'system', 'position'] as const).map((k) => (
              <input
                key={k}
                type="number"
                min={1}
                max={k === 'galaxy' ? state.settings.galaxies : k === 'system' ? state.settings.systems : 15}
                value={relocateCoords[k]}
                onChange={(e) =>
                  setRelocateCoords({
                    ...relocateCoords,
                    [k]: Math.max(1, Number(e.target.value) || 1),
                  })
                }
                className="w-16 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-white"
              />
            ))}
            <button
              type="button"
              onClick={handleRelocate}
              className="rounded-lg bg-indigo-600 px-3 py-1 font-semibold text-white hover:bg-indigo-500"
            >
              Confirm Relocation
            </button>
            <span className="text-[11px] text-slate-500">
              (Updates planet temperature &amp; moves Moon if present)
            </span>
          </div>
        )}
      </div>
        );
      })()}

      {/* Colonists & Planetary Specialization */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 backdrop-blur-sm">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <div className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
              Colony Population &amp; Specialization
            </div>
            <div className="mt-1 flex flex-wrap items-center gap-3 text-xs text-slate-300">
              <span className="font-mono font-bold text-white">
                {fmtNum(planet.population ?? 2500)} / {fmtNum(planet.maxPopulation ?? 10000)} Colonists
              </span>
              <span className="text-emerald-400">
                +{fmtNum(planet.populationGrowthPerHour ?? 0)}/h
              </span>
              <span className="rounded bg-cyan-500/15 px-2 py-0.5 text-[11px] text-cyan-200">
                +{Math.round((planet.workforceBonus ?? 0) * 100)}% Workforce Speed
              </span>
            </div>
          </div>
          <div className="flex flex-wrap gap-1.5 text-xs">
            {(
              [
                ['balanced', 'Balanced', 'Standard output'],
                ['mining', 'Mining World', '+15% All Mines & Solaris'],
                ['research', 'Research Hub', '+20% Research & +15% Growth'],
                ['fortress', 'Fortress World', '+20% Shipyard & Defense'],
              ] as const
            ).map(([id, label, tip]) => {
              const active = (planet.specialization ?? 'balanced') === id;
              const locked = id !== 'balanced' && (planet.population ?? 0) < 5000;
              return (
                <button
                  key={id}
                  type="button"
                  disabled={locked}
                  title={locked ? 'Requires 5,000 Colonists (build Habitat Dome)' : tip}
                  onClick={async () => {
                    try {
                      await apiFetch(`/api/planets/${planet.id}/specialization`, {
                        method: 'POST',
                        body: { specialization: id },
                      });
                      pushToast(`${planet.name} designated as ${label}!`, 'success');
                      refreshState();
                    } catch (err) {
                      pushToast((err as Error).message, 'error');
                    }
                  }}
                  className={`rounded-xl px-3 py-1.5 text-[11px] font-medium transition ${
                    active
                      ? 'bg-cyan-500/25 font-semibold text-cyan-100 ring-1 ring-cyan-400/60'
                      : 'bg-slate-950/75 text-slate-400 hover:bg-slate-800 hover:text-white disabled:opacity-40'
                  }`}
                >
                  {label}
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* AI Overseer (Away-Mode Guardian) — visible when Admin grants access */}
      {state.overseer?.granted && (
        <div
          className={`rounded-2xl border p-4 text-xs backdrop-blur-sm transition ${
            state.overseer.enabled
              ? 'border-emerald-500/45 bg-emerald-950/20'
              : 'border-slate-800 bg-slate-900/75'
          }`}
        >
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="flex items-center gap-2">
                <ShieldCheck
                  className={`h-4 w-4 ${state.overseer.enabled ? 'text-emerald-400' : 'text-slate-400'}`}
                />
                <span className="font-bold uppercase tracking-wider text-white">
                  AI{' '}
                  {state.overseer.role === 'general'
                    ? 'General (Guardian)'
                    : state.overseer.role === 'consultant'
                      ? 'Consultant (Economy)'
                      : 'Overseer (Full Autopilot)'}
                </span>
                <span
                  className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                    state.overseer.enabled
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : 'bg-slate-800 text-slate-400'
                  }`}
                >
                  {state.overseer.enabled ? 'Guarding Active' : 'Standby'}
                </span>
              </div>
              <p className="mt-1 text-[11px] text-slate-400">
                Away-mode guardian granted by Command Admin. Automatically protects your fleet &amp; colonies while you are offline.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-2">
              <select
                value={state.overseer.role}
                onChange={async (e) => {
                  try {
                    await apiFetch('/api/overseer', {
                      method: 'POST',
                      body: { role: e.target.value },
                    });
                    pushToast('AI Overseer directive updated.', 'info');
                    refreshState();
                  } catch (err) {
                    pushToast((err as Error).message, 'error');
                  }
                }}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
              >
                <option value="general">AI General (Fleet-Save + Defenses)</option>
                <option value="consultant">AI Consultant (Fleet-Save + Economy)</option>
                <option value="overseer">AI Overseer (Full Autopilot)</option>
              </select>
              <select
                value={state.overseer.scope}
                onChange={async (e) => {
                  try {
                    await apiFetch('/api/overseer', {
                      method: 'POST',
                      body: {
                        scope: e.target.value,
                        targetPlanetId: e.target.value === 'planet' ? planet.id : null,
                      },
                    });
                    refreshState();
                  } catch (err) {
                    pushToast((err as Error).message, 'error');
                  }
                }}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
              >
                <option value="empire">Guard All Colonies</option>
                <option value="planet">Guard {planet.name} Only</option>
              </select>
              <button
                type="button"
                onClick={async () => {
                  try {
                    const next = !state.overseer?.enabled;
                    await apiFetch('/api/overseer', {
                      method: 'POST',
                      body: { enabled: next },
                    });
                    pushToast(
                      next
                        ? 'AI Overseer activated! Your colonies are now guarded.'
                        : 'AI Overseer set to Standby (manual control restored).',
                      next ? 'success' : 'info',
                    );
                    refreshState();
                  } catch (err) {
                    pushToast((err as Error).message, 'error');
                  }
                }}
                className={`rounded-xl px-3.5 py-1.5 font-semibold transition ${
                  state.overseer.enabled
                    ? 'bg-rose-500/20 text-rose-200 ring-1 ring-rose-500/40 hover:bg-rose-500/30'
                    : 'bg-emerald-600 text-white hover:bg-emerald-500'
                }`}
              >
                {state.overseer.enabled ? 'Disengage' : 'Activate Guard'}
              </button>
            </div>
          </div>

          {state.overseer.logs.length > 0 && (
            <div className="mt-3 space-y-1 border-t border-slate-800/80 pt-2.5 text-[11px]">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Recent Overseer Actions
              </div>
              {state.overseer.logs.slice(0, 3).map((l) => (
                <div key={l.id} className="flex items-center justify-between gap-2 text-slate-300">
                  <span>
                    <strong className="text-emerald-300">[{l.role}]</strong> {l.actionText}
                  </span>
                  <span className="shrink-0 font-mono text-[10px] text-slate-500">
                    {new Date(l.createdAt).toLocaleTimeString()}
                  </span>
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Space Dock Wreck Field Banner */}
      {planet.wreckField && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-950/25 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <div className="font-semibold text-amber-300">
                Orbital Wreck Field Detected ({Object.values(planet.wreckField.ships).reduce((a, b) => a + b, 0)} salvageable ships)
              </div>
              <div className="mt-1 flex flex-wrap gap-2 font-mono text-[11px] text-slate-300">
                {Object.entries(planet.wreckField.ships).map(([id, cnt]) => (
                  <span key={id} className="rounded bg-slate-950/70 px-2 py-0.5">
                    {GAME_OBJECTS_BY_ID[id]?.name ?? id} ×{cnt}
                  </span>
                ))}
              </div>
            </div>
            <div className="flex items-center gap-2">
              {planet.wreckField.status === 'active' ? (
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch(`/api/planets/${planet.id}/wreck-field/repair`, { method: 'POST' });
                    pushToast('Space Dock repairs initiated!', 'success');
                    refreshState();
                  }}
                  className="rounded-xl bg-amber-500 px-3.5 py-1.5 font-semibold text-slate-950 hover:bg-amber-400"
                >
                  Start Space Dock Repairs
                </button>
              ) : (
                <span className="rounded-xl bg-slate-950/80 px-3 py-1.5 font-mono font-bold text-emerald-300 tabular-nums">
                  Repairing: {fmtDuration((planet.wreckField.completesAt - now) / 1000)}
                </span>
              )}
              <button
                type="button"
                onClick={async () => {
                  await apiFetch(`/api/planets/${planet.id}/wreck-field/burn`, { method: 'POST' });
                  pushToast('Wreck field scrapped.', 'info');
                  refreshState();
                }}
                className="rounded-xl bg-rose-500/15 px-3 py-1.5 text-rose-300 hover:bg-rose-500/25"
              >
                Burn
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Incoming Foreign Fleets Alert */}
      {state.incomingFleets.length > 0 && (() => {
        const hasHostile = state.incomingFleets.some((f) =>
          ['attack', 'acs_attack', 'moon_destruction'].includes(f.missionType),
        );
        return (
          <div
            className={`rounded-xl border p-4 ${
              hasHostile
                ? 'border-rose-500/40 bg-rose-950/30'
                : 'border-amber-500/30 bg-amber-950/20'
            }`}
          >
            <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
              <div
                className={`flex items-center gap-2 text-sm font-semibold ${
                  hasHostile ? 'text-rose-300' : 'text-amber-300'
                }`}
              >
                <AlertTriangle className="h-4 w-4" />
                {hasHostile
                  ? `Incoming Hostile Fleets (${state.incomingFleets.length})`
                  : `Incoming Non-Hostile Foreign Fleets (${state.incomingFleets.length})`}
              </div>
              {hasHostile && flyableShipsCount > 0 && (
                <button
                  type="button"
                  onClick={handleEmergencyFleetSave}
                  className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-3.5 py-1.5 text-xs font-semibold text-white shadow-lg shadow-rose-950/60 hover:bg-rose-500"
                >
                  <ShieldCheck className="h-3.5 w-3.5" />
                  Emergency Fleet Save ({fmtNum(flyableShipsCount)} ships)
                </button>
              )}
            </div>
            <div className="space-y-1.5 text-xs">
              {state.incomingFleets.map((f) => {
                const isHostile = ['attack', 'acs_attack', 'moon_destruction'].includes(f.missionType);
                return (
                  <div
                    key={f.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-950/60 px-3 py-2"
                  >
                    <span>
                      <strong className={isHostile ? 'text-rose-200' : 'text-amber-200'}>
                        {f.senderName}
                      </strong>{' '}
                      <span className={isHostile ? 'text-rose-300' : 'text-slate-400'}>
                        ({f.missionType === 'recycle' ? 'debris recycle — non-hostile' : f.missionType})
                      </span>{' '}
                      from [{f.originCoords.galaxy}:{f.originCoords.system}:{f.originCoords.position}] → [
                      {f.targetCoords.galaxy}:{f.targetCoords.system}:{f.targetCoords.position}]
                    </span>
                    <span
                      className={`font-mono tabular-nums ${isHostile ? 'text-rose-300' : 'text-amber-300'}`}
                    >
                      {fmtDuration((f.arrivesAt - now) / 1000)}
                    </span>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })()}

      {/* Active Queues Grid */}
      <div className="grid gap-4 md:grid-cols-3">
        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-2 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-400">
            <span>Construction Queue</span>
            <span className="font-mono text-[10px] text-cyan-400">{planet.buildQueue.length}/5</span>
          </div>
          {activeBuild ? (
            <div className="space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="font-semibold text-white">
                    {GAME_OBJECTS_BY_ID[activeBuild.object_id]?.name ?? activeBuild.object_id}{' '}
                    <span className="text-cyan-300">Lv.{activeBuild.target_level}</span>
                  </div>
                  <div className="mt-1 flex items-center gap-1.5 font-mono text-xs text-emerald-300 tabular-nums">
                    <Clock className="h-3.5 w-3.5" />
                    {fmtDuration((activeBuild.completes_at - now) / 1000)}
                  </div>
                </div>
                <button
                  type="button"
                  onClick={() => cancelBuild(activeBuild.id)}
                  className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                  title="Cancel & Refund"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </div>
              {planet.buildQueue.slice(1).map((q, idx) => (
                <div
                  key={q.id}
                  className="flex items-center justify-between rounded-lg bg-slate-950/60 px-2.5 py-1.5 text-[11px]"
                >
                  <span className="text-slate-300">
                    #{idx + 2} {GAME_OBJECTS_BY_ID[q.object_id]?.name ?? q.object_id} Lv.{q.target_level}
                  </span>
                  <button
                    type="button"
                    onClick={() => cancelBuild(q.id)}
                    className="text-slate-500 hover:text-rose-300"
                    title="Remove from queue"
                  >
                    <Trash2 className="h-3 w-3" />
                  </button>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-slate-500">No active construction on this planet.</div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Research Lab
          </div>
          {activeResearch ? (
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="font-semibold text-white">
                  {GAME_OBJECTS_BY_ID[activeResearch.object_id]?.name ?? activeResearch.object_id}{' '}
                  <span className="text-indigo-300">Lv.{activeResearch.target_level}</span>
                </div>
                <div className="mt-1 flex items-center gap-1.5 font-mono text-xs text-indigo-300 tabular-nums">
                  <Clock className="h-3.5 w-3.5" />
                  {fmtDuration((activeResearch.completes_at - now) / 1000)}
                </div>
              </div>
              <button
                type="button"
                onClick={() => cancelResearch(activeResearch.id)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                title="Cancel & Refund"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          ) : (
            <div className="text-xs text-slate-500">No active empire research.</div>
          )}
        </div>

        <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
          <div className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Shipyard Queue ({planet.unitQueue.length})
          </div>
          {planet.unitQueue.length > 0 ? (
            <div className="space-y-2">
              {planet.unitQueue.slice(0, 3).map((u) => (
                <div key={u.id} className="flex items-center justify-between text-xs">
                  <span className="text-slate-200">
                    {GAME_OBJECTS_BY_ID[u.object_id]?.name} ×{u.remaining}
                  </span>
                  <span className="font-mono text-amber-300 tabular-nums">
                    {fmtDuration((u.next_unit_at - now) / 1000)}
                  </span>
                </div>
              ))}
            </div>
          ) : (
            <div className="text-xs text-slate-500">Shipyard berths are idle.</div>
          )}
        </div>
      </div>

      {/* Active Fleets */}
      <div className="rounded-xl border border-slate-800 bg-slate-900/70 p-4">
        <div className="mb-3 flex items-center justify-between">
          <h3 className="text-xs font-semibold uppercase tracking-wider text-slate-400">
            Active Fleet Missions ({state.fleets.length})
          </h3>
          <span className="text-xs text-slate-500">
            Universe Speed: {state.settings.economySpeed}x Eco / {state.settings.fleetSpeed}x Fleet
          </span>
        </div>
        {state.fleets.length === 0 ? (
          <div className="text-xs text-slate-500">No fleets currently in flight.</div>
        ) : (
          <div className="space-y-2.5">
            {state.fleets.map((f) => {
              const targetTime =
                f.status === 'outbound'
                  ? f.arrives_at
                  : f.status === 'holding' && f.hold_until
                    ? f.hold_until
                    : f.return_at;
              const segStart =
                f.status === 'outbound'
                  ? f.departed_at
                  : f.status === 'holding'
                    ? f.arrives_at
                    : f.hold_until && f.hold_until > f.arrives_at
                      ? f.hold_until
                      : f.arrives_at;
              const pct = Math.max(
                2,
                Math.min(98, ((now - segStart) / Math.max(1, targetTime - segStart)) * 100),
              );
              const shipTotal = Object.values(f.ships).reduce((a, b) => a + b, 0);
              const isHostile =
                f.mission_type === 'attack' ||
                f.mission_type === 'acs_attack' ||
                f.mission_type === 'moon_destruction';
              const laneColor =
                f.status === 'returning' || f.mission_type === 'acs_defend'
                  ? 'bg-emerald-400'
                  : isHostile
                    ? 'bg-rose-400'
                    : f.mission_type === 'recycle'
                      ? 'bg-amber-400'
                      : 'bg-cyan-400';
              const fromLabel =
                f.status === 'returning'
                  ? `[${f.targetCoords.galaxy}:${f.targetCoords.system}:${f.targetCoords.position}]`
                  : `[${f.originCoords.galaxy}:${f.originCoords.system}:${f.originCoords.position}]`;
              const toLabel =
                f.status === 'returning'
                  ? `[${f.originCoords.galaxy}:${f.originCoords.system}:${f.originCoords.position}]`
                  : `[${f.targetCoords.galaxy}:${f.targetCoords.system}:${f.targetCoords.position}]`;

              return (
                <div
                  key={f.id}
                  className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/75 px-3.5 py-2.5 text-xs backdrop-blur-sm"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-md px-2 py-0.5 font-semibold uppercase ${
                          isHostile
                            ? 'bg-rose-500/20 text-rose-300'
                            : 'bg-cyan-500/15 text-cyan-300'
                        }`}
                      >
                        {f.mission_type.replace('_', ' ')}
                      </span>
                      <span className="text-slate-400">({shipTotal} ships)</span>
                      <span
                        className={`rounded px-1.5 py-0.5 text-[10px] uppercase ${
                          f.status === 'outbound'
                            ? 'bg-amber-500/15 text-amber-300'
                            : f.status === 'holding'
                              ? 'bg-indigo-500/20 text-indigo-200'
                              : 'bg-emerald-500/15 text-emerald-300'
                        }`}
                      >
                        {f.status}
                      </span>
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono text-cyan-200 tabular-nums">
                        {fmtDuration((targetTime - now) / 1000)}
                      </span>
                      {(f.status === 'outbound' || f.status === 'holding') && (
                        <button
                          type="button"
                          onClick={() => recallFleet(f.id)}
                          className="flex items-center gap-1 rounded-md bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                        >
                          <RotateCcw className="h-3 w-3" /> Recall
                        </button>
                      )}
                    </div>
                  </div>
                  {/* Animated Hyperspace Transit Bar */}
                  <div className="flex items-center gap-2.5 font-mono text-[10px] text-slate-400">
                    <span>{fromLabel}</span>
                    <div className="relative h-2 flex-1 rounded-full bg-slate-900">
                      <div className="absolute inset-y-0 left-0 right-0 my-auto h-[1px] border-t border-dashed border-slate-700" />
                      <div
                        className={`absolute top-1/2 h-1 -translate-y-1/2 rounded-full opacity-50 transition-all duration-700 ${laneColor}`}
                        style={{ width: `${pct}%` }}
                      />
                      <span
                        className={`absolute top-1/2 h-2.5 w-2.5 -translate-x-1/2 -translate-y-1/2 rounded-full shadow-md transition-all duration-700 ${laneColor}`}
                        style={{ left: `${pct}%` }}
                      />
                    </div>
                    <span className="text-slate-200">{toLabel}</span>
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
}

export function UpgradeGridView({
  category,
  state,
  planet,
  liveResources,
  now,
}: {
  category: Extract<ObjectCategory, 'resource' | 'facility' | 'research'>;
  state: GameStateData;
  planet: PlanetData;
  liveResources: Resources;
  now: number;
}) {
  const { refreshState, pushToast, setActiveTab } = useGameStore();
  const [busyId, setBusyId] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [pctForm, setPctForm] = useState<ProductionPercentages>(
    planet.productionPct ?? DEFAULT_PRODUCTION_PERCENTAGES,
  );

  useEffect(() => {
    setPctForm(planet.productionPct ?? DEFAULT_PRODUCTION_PERCENTAGES);
  }, [planet.id, planet.productionPct]);

  async function saveResourceSettings() {
    try {
      await apiFetch(`/api/planets/${planet.id}/production-settings`, {
        method: 'POST',
        body: pctForm,
      });
      pushToast('Resource production percentages updated.', 'success');
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  async function handleHalveActive() {
    if (!activeItem) return;
    try {
      const endpoint = isResearch
        ? `/api/research/${activeItem.id}/halve`
        : `/api/planets/${planet.id}/build/${activeItem.id}/halve`;
      await apiFetch(endpoint, { method: 'POST' });
      pushToast('Remaining time halved (-250 DM)!', 'success');
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }
  const objects = getObjectsByCategory(category).filter(
    (o) => !['lunar_base', 'sensor_phalanx', 'jump_gate'].includes(o.id),
  );
  const isResearch = category === 'research';
  const maxQueue = isResearch ? 1 : 5;
  const activeQueue = isResearch ? state.researchQueue : planet.buildQueue;
  const activeItem = activeQueue[0];
  const queueFull = activeQueue.length >= maxQueue;

  // Projected building levels including queued upgrades
  const projectedBuildings = { ...planet.buildings };
  if (!isResearch) {
    for (const q of planet.buildQueue) {
      projectedBuildings[q.object_id] = Math.max(projectedBuildings[q.object_id] ?? 0, q.target_level);
    }
  }

  async function handleUpgrade(objectId: string) {
    setBusyId(objectId);
    try {
      const endpoint = isResearch
        ? `/api/planets/${planet.id}/research`
        : `/api/planets/${planet.id}/build`;
      await apiFetch(endpoint, { method: 'POST', body: { objectId } });
      pushToast(
        activeItem
          ? `Queued ${GAME_OBJECTS_BY_ID[objectId]?.name} upgrade.`
          : `Started ${GAME_OBJECTS_BY_ID[objectId]?.name} upgrade.`,
        'success',
      );
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function handleCancelQueueItem(queueId: number) {
    try {
      const endpoint = isResearch
        ? `/api/research/${queueId}`
        : `/api/planets/${planet.id}/build/${queueId}`;
      await apiFetch(endpoint, { method: 'DELETE' });
      pushToast('Cancelled & refunded.', 'info');
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  async function handleReorderQueueItem(queueId: number, direction: 'up' | 'down') {
    try {
      await apiFetch(`/api/planets/${planet.id}/build/reorder`, {
        method: 'POST',
        body: { queueId, direction },
      });
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  const activeRemainingSec = activeItem ? Math.max(0, (activeItem.completes_at - now) / 1000) : 0;
  const activeTotalMs = activeItem ? Math.max(1000, activeItem.completes_at - activeItem.started_at) : 1000;
  const activeProgressPct = activeItem
    ? Math.min(100, Math.max(0, ((now - activeItem.started_at) / activeTotalMs) * 100))
    : 0;

  const previewProd =
    category === 'resource'
      ? calculateProduction(
          planet.buildings,
          state.user.techs,
          planet.ships.solar_satellite ?? 0,
          planet.tempMax,
          state.settings.economySpeed,
          pctForm,
          state.user.characterClass,
        )
      : null;

  // Mine ROI Advisor (3:2:1 Metal-Equivalent payback hours for Metal, Crystal, Deuterium mines)
  const roiRanking =
    category === 'resource'
      ? (['metal_mine', 'crystal_mine', 'deuterium_synthesizer'] as const)
          .map((mineId) => {
            const curLvl = projectedBuildings[mineId] ?? 0;
            const nextLvl = curLvl + 1;
            const cost = getUpgradeCost(mineId, nextLvl);
            const costME = cost.metal + cost.crystal * 1.5 + cost.deuterium * 3;
            const baseProd = calculateProduction(
              projectedBuildings,
              state.user.techs,
              planet.ships.solar_satellite ?? 0,
              planet.tempMax,
              state.settings.economySpeed,
              undefined,
              state.user.characterClass,
            );
            const nextProd = calculateProduction(
              { ...projectedBuildings, [mineId]: nextLvl, solar_plant: (projectedBuildings.solar_plant ?? 0) + 5 },
              state.user.techs,
              planet.ships.solar_satellite ?? 0,
              planet.tempMax,
              state.settings.economySpeed,
              undefined,
              state.user.characterClass,
            );
            const baseME =
              baseProd.metalPerHour + baseProd.crystalPerHour * 1.5 + baseProd.deuteriumPerHour * 3;
            const nextME =
              nextProd.metalPerHour + nextProd.crystalPerHour * 1.5 + nextProd.deuteriumPerHour * 3;
            const deltaME = Math.max(1, nextME - baseME);
            const paybackHours = costME / deltaME;
            return {
              id: mineId,
              name: GAME_OBJECTS_BY_ID[mineId]?.name ?? mineId,
              nextLvl,
              deltaME: Math.round(deltaME),
              paybackHours,
            };
          })
          .sort((a, b) => a.paybackHours - b.paybackHours)
      : [];
  const bestRoi = roiRanking[0] ?? null;

  function fmtHours(hrs: number): string {
    if (hrs < 1) return `${Math.max(1, Math.round(hrs * 60))}m`;
    const h = Math.floor(hrs);
    const m = Math.round((hrs - h) * 60);
    return `${h}h ${m}m`;
  }

  return (
    <div className="space-y-4">
      {category === 'resource' && bestRoi && (
        <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-emerald-500/30 bg-emerald-950/20 px-4 py-3 text-xs">
          <div className="flex items-center gap-2.5">
            <TrendingUp className="h-4 w-4 text-emerald-400" />
            <div>
              <span className="font-semibold text-emerald-300">Mine ROI Advisor:</span>{' '}
              <strong className="text-white">
                {bestRoi.name} Lv.{bestRoi.nextLvl}
              </strong>{' '}
              pays for itself in{' '}
              <strong className="font-mono text-emerald-300">{fmtHours(bestRoi.paybackHours)}</strong>{' '}
              <span className="text-slate-400">(+{fmtNum(bestRoi.deltaME)} ME/h)</span>
            </div>
          </div>
          <div className="flex flex-wrap gap-2 text-[11px] text-slate-400">
            {roiRanking.slice(1).map((r) => (
              <span key={r.id} className="rounded-lg bg-slate-950/70 px-2 py-0.5 font-mono">
                {r.name.split(' ')[0]} Lv.{r.nextLvl}: {fmtHours(r.paybackHours)}
              </span>
            ))}
          </div>
        </div>
      )}

      {category === 'resource' && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 text-xs">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setSettingsOpen((v) => !v)}
              className="inline-flex items-center gap-2 font-semibold text-cyan-300 hover:text-cyan-200"
            >
              <Sliders className="h-4 w-4" />
              Resource Settings (Mine &amp; Reactor Power %)
              <span className="text-[11px] font-normal text-slate-400">
                {settingsOpen ? '▲ Hide' : '▼ Adjust'}
              </span>
            </button>
            <div className="flex items-center gap-3 font-mono text-[11px]">
              <span className="text-slate-400">
                Efficiency:{' '}
                <strong
                  className={
                    planet.production.productionFactor < 1 ? 'text-amber-300' : 'text-emerald-300'
                  }
                >
                  {Math.round(planet.production.productionFactor * 100)}%
                </strong>
              </span>
              <span className="flex items-center gap-1">
                <Zap className="h-3.5 w-3.5 text-amber-400" />
                <strong
                  className={
                    planet.production.energyBalance < 0 ? 'text-rose-400' : 'text-amber-200'
                  }
                >
                  {planet.production.energyBalance >= 0 ? '+' : ''}
                  {fmtNum(planet.production.energyBalance)}
                </strong>
              </span>
            </div>
          </div>

          {settingsOpen && previewProd && (
            <div className="mt-4 space-y-3 border-t border-slate-800 pt-3">
              <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                {(
                  [
                    ['metal_mine', 'Metal Mine'],
                    ['crystal_mine', 'Crystal Mine'],
                    ['deuterium_synthesizer', 'Deuterium Synthesizer'],
                    ['solar_plant', 'Solar Plant'],
                    ['fusion_plant', 'Fusion Reactor'],
                    ['solar_satellite', 'Solar Satellites'],
                  ] as [keyof ProductionPercentages, string][]
                ).map(([key, label]) => (
                  <label
                    key={key}
                    className="flex flex-col gap-1 rounded-xl bg-slate-950/70 p-2.5"
                  >
                    <div className="flex justify-between">
                      <span className="text-slate-300">{label}</span>
                      <span className="font-mono font-bold text-cyan-300">{pctForm[key]}%</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={100}
                      step={10}
                      value={pctForm[key]}
                      onChange={(e) =>
                        setPctForm((p) => ({ ...p, [key]: Number(e.target.value) }))
                      }
                      className="accent-cyan-400"
                    />
                  </label>
                ))}
              </div>
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl bg-slate-950/80 px-3.5 py-2.5">
                <div className="flex flex-wrap gap-3 font-mono text-[11px]">
                  <span className="text-slate-300">
                    M: +{fmtNum(previewProd.metalPerHour)}/h
                  </span>
                  <span className="text-cyan-300">
                    C: +{fmtNum(previewProd.crystalPerHour)}/h
                  </span>
                  <span className="text-emerald-300">
                    D: +{fmtNum(previewProd.deuteriumPerHour)}/h
                  </span>
                  <span
                    className={
                      previewProd.energyBalance < 0 ? 'text-rose-400' : 'text-amber-300'
                    }
                  >
                    Energy: {previewProd.energyBalance >= 0 ? '+' : ''}
                    {fmtNum(previewProd.energyBalance)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={saveResourceSettings}
                  className="rounded-xl bg-cyan-600 px-4 py-1.5 font-semibold text-white hover:bg-cyan-500"
                >
                  Apply Settings
                </button>
              </div>
            </div>
          )}
        </div>
      )}

      {activeItem && (
        <div className="rounded-2xl border border-cyan-500/40 bg-gradient-to-r from-cyan-950/60 via-slate-900/90 to-indigo-950/60 p-4 shadow-lg shadow-cyan-950/30">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <img
                src={`/assets/objects/${activeItem.object_id}.webp`}
                alt={activeItem.object_id}
                className="h-11 w-11 rounded-xl border border-cyan-400/40 object-cover"
              />
              <div>
                <div className="text-[11px] font-semibold uppercase tracking-wider text-cyan-300">
                  {isResearch
                    ? 'Research In Progress'
                    : `Construction Queue (${activeQueue.length}/${maxQueue})`}
                </div>
                <div className="text-sm font-bold text-white">
                  {GAME_OBJECTS_BY_ID[activeItem.object_id]?.name ?? activeItem.object_id}{' '}
                  <span className="text-cyan-300">→ Lv.{activeItem.target_level}</span>
                </div>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <div className="flex items-center gap-1.5 rounded-xl bg-slate-950/80 px-3 py-1.5 font-mono text-sm font-bold text-emerald-300 tabular-nums ring-1 ring-emerald-500/30">
                <Clock className="h-4 w-4 text-emerald-400" />
                {activeRemainingSec <= 0 ? 'Finishing...' : fmtDuration(activeRemainingSec)}
              </div>
              <button
                type="button"
                onClick={handleHalveActive}
                className="inline-flex items-center gap-1 rounded-xl bg-indigo-500/20 px-2.5 py-1.5 text-xs font-semibold text-indigo-200 ring-1 ring-indigo-500/40 hover:bg-indigo-500/30"
                title="Halve remaining time (costs 250 Dark Matter)"
              >
                <Sparkles className="h-3.5 w-3.5" /> -50% (250 DM)
              </button>
              <button
                type="button"
                onClick={() => handleCancelQueueItem(activeItem.id)}
                className="rounded-xl bg-rose-500/15 p-2 text-rose-300 hover:bg-rose-500/25"
                title="Cancel & Refund"
              >
                <Trash2 className="h-4 w-4" />
              </button>
            </div>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-950">
            <div
              className="progress-shimmer h-full rounded-full transition-all duration-500"
              style={{ width: `${activeProgressPct}%` }}
            />
          </div>

          {activeQueue.length > 1 && (
            <div className="mt-3 space-y-1.5 border-t border-cyan-500/20 pt-3">
              <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
                Queued Next
              </div>
              <div className="grid gap-1.5 sm:grid-cols-2">
                {activeQueue.slice(1).map((q, idx) => (
                  <div
                    key={q.id}
                    className="flex items-center justify-between rounded-xl bg-slate-950/70 px-3 py-1.5 text-xs"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-[10px] text-cyan-400">#{idx + 2}</span>
                      <img
                        src={`/assets/objects/${q.object_id}.webp`}
                        alt={q.object_id}
                        className="h-6 w-6 rounded object-cover"
                      />
                      <span className="text-slate-200">
                        {GAME_OBJECTS_BY_ID[q.object_id]?.name ?? q.object_id}{' '}
                        <strong className="text-cyan-300">Lv.{q.target_level}</strong>
                      </span>
                    </div>
                    <div className="flex items-center gap-1">
                      <span className="mr-1 font-mono text-[11px] text-slate-400 tabular-nums">
                        {fmtDuration((q.completes_at - q.started_at) / 1000)}
                      </span>
                      {!isResearch && activeQueue.length > 2 && (
                        <>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => handleReorderQueueItem(q.id, 'up')}
                            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-cyan-300 disabled:opacity-30"
                            title="Move earlier in queue"
                          >
                            <ChevronUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === activeQueue.length - 2}
                            onClick={() => handleReorderQueueItem(q.id, 'down')}
                            className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-cyan-300 disabled:opacity-30"
                            title="Move later in queue"
                          >
                            <ChevronDown className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() => handleCancelQueueItem(q.id)}
                        className="rounded p-1 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                        title="Remove & Refund"
                      >
                        <Trash2 className="h-3.5 w-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {objects.map((obj) => {
        const currentLevel = isResearch
          ? (state.user.techs[obj.id] ?? 0)
          : (planet.buildings[obj.id] ?? 0);
        const projectedLevel = isResearch ? currentLevel : (projectedBuildings[obj.id] ?? 0);
        const nextLevel = projectedLevel + 1;
        const isUpgradingThis = activeItem?.object_id === obj.id;
        const queuedAheadCount = isResearch
          ? 0
          : planet.buildQueue.filter((q) => q.object_id === obj.id).length;
        const cost = getUpgradeCost(obj.id, nextLevel);
        const energyReq = getEnergyRequirement(obj.id, nextLevel);
        const req = checkRequirements(
          obj.id,
          isResearch ? planet.buildings : projectedBuildings,
          state.user.techs,
        );
        const canAfford =
          energyReq > 0
            ? planet.production.energyProduced >= energyReq
            : liveResources.metal >= cost.metal &&
              liveResources.crystal >= cost.crystal &&
              liveResources.deuterium >= cost.deuterium;
        const effectiveLab = Math.max(
          planet.buildings.research_lab ?? 1,
          getEffectiveResearchLabLevel(
            state.planets.map((p) => p.buildings.research_lab ?? 0),
            state.user.techs.intergalactic_research_network ?? 0,
          ),
        );
        const duration = isResearch
          ? energyReq > 0
            ? 1
            : getResearchDurationSeconds(
                cost,
                effectiveLab,
                state.settings.researchSpeed,
                state.user.characterClass,
              )
          : getBuildingDurationSeconds(
              cost,
              projectedBuildings.robot_factory ?? 0,
              projectedBuildings.nano_factory ?? 0,
              state.settings.economySpeed,
            );

        return (
          <div
            key={obj.id}
            className={`group flex flex-col justify-between overflow-hidden rounded-2xl border p-4 transition ${
              isUpgradingThis
                ? 'border-cyan-400/60 bg-cyan-950/25 shadow-lg shadow-cyan-950/40'
                : 'border-slate-800 bg-slate-900/80 hover:border-cyan-500/40 hover:shadow-lg hover:shadow-cyan-950/30'
            }`}
          >
            <div>
              <div className="flex items-start gap-3">
                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-slate-700/80 bg-slate-950">
                  <img
                    src={`/assets/objects/${obj.id}.webp`}
                    alt={obj.name}
                    loading="lazy"
                    onError={(e) => {
                      const img = e.currentTarget;
                      if (!img.dataset.fallback) {
                        img.dataset.fallback = '1';
                        img.src = `/assets/objects/${obj.id}.svg`;
                      }
                    }}
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                  />
                  <span className="absolute right-1 bottom-1 rounded bg-slate-950/85 px-1.5 py-0.5 font-mono text-[10px] font-bold text-cyan-300 ring-1 ring-cyan-500/40">
                    Lv.{currentLevel}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <h3 className="font-semibold text-white">{obj.name}</h3>
                    {bestRoi?.id === obj.id && (
                      <span className="rounded-full bg-emerald-500/20 px-2 py-0.5 text-[10px] font-semibold text-emerald-300">
                        ★ Best ROI
                      </span>
                    )}
                  </div>
                  <p className="mt-1 text-xs leading-relaxed text-slate-400">{obj.description}</p>
                </div>
              </div>

              {!req.met && (
                <div className="mt-3 rounded-lg border border-amber-500/20 bg-amber-500/5 p-2 text-[11px] text-amber-200">
                  <div className="mb-1 flex items-center gap-1 font-semibold">
                    <Lock className="h-3 w-3" /> Requirements
                  </div>
                  {req.missing.map((m) => (
                    <div key={m.id}>
                      • {m.name}: {m.current}/{m.required}
                    </div>
                  ))}
                </div>
              )}

              {energyReq > 0 ? (
                <div className="mt-3 flex items-center justify-between rounded-xl bg-slate-950/70 p-2.5 text-xs">
                  <span className="flex items-center gap-1.5 text-amber-300">
                    <Zap className="h-3.5 w-3.5" /> Energy Required
                  </span>
                  <span
                    className={`font-mono font-semibold ${
                      planet.production.energyProduced >= energyReq
                        ? 'text-emerald-300'
                        : 'text-rose-400'
                    }`}
                  >
                    {fmtNum(planet.production.energyProduced)} / {fmtNum(energyReq)}
                  </span>
                </div>
              ) : (
                <>
                  <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-slate-950/70 p-2.5 text-xs">
                    <div>
                      <div className="text-[10px] text-slate-500">Metal</div>
                      <div
                        className={`font-mono ${
                          liveResources.metal >= cost.metal ? 'text-slate-200' : 'text-rose-400'
                        }`}
                      >
                        {fmtNum(cost.metal)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Crystal</div>
                      <div
                        className={`font-mono ${
                          liveResources.crystal >= cost.crystal ? 'text-cyan-200' : 'text-rose-400'
                        }`}
                      >
                        {fmtNum(cost.crystal)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Deut</div>
                      <div
                        className={`font-mono ${
                          liveResources.deuterium >= cost.deuterium
                            ? 'text-emerald-200'
                            : 'text-rose-400'
                        }`}
                      >
                        {fmtNum(cost.deuterium)}
                      </div>
                    </div>
                  </div>
                  {req.met && !canAfford && (
                    <AffordabilityClockBadge
                      eta={getAffordabilityEta(cost, liveResources, planet.production)}
                    />
                  )}
                </>
              )}
            </div>

            <div className="mt-4 flex items-center justify-between gap-2">
              {isUpgradingThis ? (
                <>
                  <span className="flex items-center gap-1.5 font-mono text-xs font-bold text-emerald-300 tabular-nums">
                    <Clock className="h-3.5 w-3.5 text-emerald-400" />
                    {activeRemainingSec <= 0 ? 'Finishing...' : fmtDuration(activeRemainingSec)}
                  </span>
                  <div className="flex items-center gap-1.5">
                    {!isResearch && !queueFull && (
                      <button
                        type="button"
                        disabled={!req.met || !canAfford || busyId === obj.id}
                        onClick={() => handleUpgrade(obj.id)}
                        className="flex items-center gap-1 rounded-xl bg-cyan-600 px-2.5 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:bg-slate-800 disabled:text-slate-500"
                      >
                        <ArrowUpCircle className="h-3.5 w-3.5" /> Queue Lv.{nextLevel}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => handleCancelQueueItem(activeItem.id)}
                      className="flex items-center gap-1 rounded-xl bg-rose-500/15 px-2.5 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/25"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </>
              ) : (
                <>
                  <span className="flex items-center gap-1 font-mono text-xs text-slate-400">
                    <Clock className="h-3.5 w-3.5" /> {fmtDuration(duration)}
                    {queuedAheadCount > 0 && (
                      <span className="ml-1 rounded bg-cyan-500/15 px-1.5 py-0.5 text-[10px] text-cyan-300">
                        +{queuedAheadCount} queued
                      </span>
                    )}
                  </span>
                  <button
                    type="button"
                    disabled={!req.met || !canAfford || queueFull || busyId === obj.id}
                    onClick={() => handleUpgrade(obj.id)}
                    className="flex items-center gap-1.5 rounded-xl bg-cyan-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500 disabled:cursor-not-allowed disabled:bg-slate-800 disabled:text-slate-500"
                  >
                    <ArrowUpCircle className="h-3.5 w-3.5" />
                    {queueFull
                      ? isResearch
                        ? 'Research Busy'
                        : 'Queue Full (5/5)'
                      : activeItem && !isResearch
                        ? `Queue Lv.${nextLevel}`
                        : `Upgrade to ${nextLevel}`}
                  </button>
                </>
              )}
            </div>
          </div>
        );
      })}
      </div>
    </div>
  );
}

export function UnitBuildView({
  category,
  state,
  planet,
  liveResources,
  now,
}: {
  category: 'ship' | 'defense';
  state: GameStateData;
  planet: PlanetData;
  liveResources: Resources;
  now: number;
}) {
  const { refreshState, pushToast, setActiveTab } = useGameStore();
  const [quantities, setQuantities] = useState<Record<string, number>>({});
  const [busyId, setBusyId] = useState<string | null>(null);
  const objects = getObjectsByCategory(category).filter(
    (o) => !['lunar_base', 'sensor_phalanx', 'jump_gate'].includes(o.id),
  );
  const activeQueue = planet.unitQueue.filter(
    (u) => GAME_OBJECTS_BY_ID[u.object_id]?.category === category,
  );

  function getQueuedCount(objId: string): number {
    return planet.unitQueue
      .filter((u) => u.object_id === objId)
      .reduce((sum, u) => sum + u.remaining, 0);
  }

  function maxAffordable(objId: string): number {
    const def = GAME_OBJECTS_BY_ID[objId];
    if (!def) return 0;
    const limits: number[] = [];
    if (def.baseCost.metal > 0) limits.push(Math.floor(liveResources.metal / def.baseCost.metal));
    if (def.baseCost.crystal > 0)
      limits.push(Math.floor(liveResources.crystal / def.baseCost.crystal));
    if (def.baseCost.deuterium > 0)
      limits.push(Math.floor(liveResources.deuterium / def.baseCost.deuterium));
    const max = limits.length > 0 ? Math.min(...limits) : 0;
    if (def.maxCount) {
      const owned =
        category === 'ship' ? (planet.ships[objId] ?? 0) : (planet.defenses[objId] ?? 0);
      const remainingAllowed = Math.max(0, def.maxCount - owned - getQueuedCount(objId));
      return Math.min(remainingAllowed, Math.max(0, max));
    }
    return Math.max(0, max);
  }

  async function buildUnit(objectId: string) {
    const qty = Math.max(1, quantities[objectId] ?? 1);
    setBusyId(objectId);
    try {
      await apiFetch(`/api/planets/${planet.id}/units`, {
        method: 'POST',
        body: { objectId, quantity: qty },
      });
      pushToast(`Queued ${qty}× ${GAME_OBJECTS_BY_ID[objectId]?.name}.`, 'success');
      setQuantities((q) => ({ ...q, [objectId]: 1 }));
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function reorderUnitQueue(queueId: number, direction: 'up' | 'down') {
    try {
      await apiFetch(`/api/planets/${planet.id}/units/reorder`, {
        method: 'POST',
        body: { queueId, direction },
      });
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  return (
    <div className="space-y-4">
      {category === 'defense' && <MissileLaunchCard planet={planet} />}
      {activeQueue.length > 0 && (
        <div className="rounded-2xl border border-indigo-500/40 bg-indigo-950/30 p-4">
          <div className="mb-2 text-[11px] font-semibold uppercase tracking-wider text-indigo-300">
            Active Production Queue ({activeQueue.length})
          </div>
          <div className="space-y-2">
            {activeQueue.map((u, idx) => {
              const remSec = Math.max(0, (u.next_unit_at - now) / 1000);
              return (
                <div
                  key={u.id}
                  className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-950/75 px-3 py-2 text-xs"
                >
                  <div className="flex items-center gap-2.5">
                    <span className="font-mono text-[10px] text-indigo-400">
                      {idx === 0 ? 'Active' : `#${idx + 1}`}
                    </span>
                    <img
                      src={`/assets/objects/${u.object_id}.webp`}
                      alt={u.object_id}
                      className="h-8 w-8 rounded-lg object-cover"
                    />
                    <span className="font-semibold text-white">
                      {GAME_OBJECTS_BY_ID[u.object_id]?.name} ×{u.remaining} remaining
                    </span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    <span className="mr-1 flex items-center gap-1.5 font-mono font-bold text-amber-300 tabular-nums">
                      <Clock className="h-3.5 w-3.5" />
                      {idx === 0
                        ? `Next unit: ${remSec <= 0 ? 'Done' : fmtDuration(remSec)}`
                        : `Starts in: ${fmtDuration(Math.max(0, (u.next_unit_at - u.unit_duration_ms - now) / 1000))}`}
                    </span>
                    {idx >= 1 && activeQueue.length > 2 && (
                      <>
                        <button
                          type="button"
                          disabled={idx === 1}
                          onClick={() => reorderUnitQueue(u.id, 'up')}
                          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-cyan-300 disabled:opacity-30"
                          title="Move earlier in queue"
                        >
                          <ChevronUp className="h-3.5 w-3.5" />
                        </button>
                        <button
                          type="button"
                          disabled={idx === activeQueue.length - 1}
                          onClick={() => reorderUnitQueue(u.id, 'down')}
                          className="rounded p-1 text-slate-400 hover:bg-slate-800 hover:text-cyan-300 disabled:opacity-30"
                          title="Move later in queue"
                        >
                          <ChevronDown className="h-3.5 w-3.5" />
                        </button>
                      </>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
      {objects.map((obj) => {
        const owned =
          category === 'ship' ? (planet.ships[obj.id] ?? 0) : (planet.defenses[obj.id] ?? 0);
        const queuedCount = getQueuedCount(obj.id);
        const remainingAllowed = obj.maxCount != null ? Math.max(0, obj.maxCount - owned - queuedCount) : null;
        const isMaxed = remainingAllowed !== null && remainingAllowed <= 0;
        const qty = Math.max(1, remainingAllowed !== null ? Math.min(remainingAllowed || 1, quantities[obj.id] ?? 1) : (quantities[obj.id] ?? 1));
        const cost = getUnitBatchCost(obj.id, qty);
        const energyReq = 0;
        const req = checkRequirements(obj.id, planet.buildings, state.user.techs);
        const canAfford =
          liveResources.metal >= cost.metal &&
          liveResources.crystal >= cost.crystal &&
          liveResources.deuterium >= cost.deuterium;
        const unitDur = getUnitDurationSeconds(
          obj,
          planet.buildings.shipyard ?? 1,
          planet.buildings.nano_factory ?? 0,
          state.settings.economySpeed,
        );
        const maxQty = maxAffordable(obj.id);

        return (
          <div
            key={obj.id}
            className="group flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/80 p-4 transition hover:border-indigo-500/40 hover:shadow-lg hover:shadow-indigo-950/30"
          >
            <div>
              <div className="flex items-start gap-3">
                <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-slate-700/80 bg-slate-950">
                  <img
                    src={`/assets/objects/${obj.id}.webp`}
                    alt={obj.name}
                    loading="lazy"
                    onError={(e) => {
                      const img = e.currentTarget;
                      if (!img.dataset.fallback) {
                        img.dataset.fallback = '1';
                        img.src = `/assets/objects/${obj.id}.svg`;
                      }
                    }}
                    className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                  />
                  <span className="absolute right-1 bottom-1 rounded bg-slate-950/85 px-1.5 py-0.5 font-mono text-[10px] font-bold text-indigo-300 ring-1 ring-indigo-500/40">
                    {fmtNum(owned)}
                  </span>
                </div>
                <div className="min-w-0 flex-1">
                  <h3 className="font-semibold text-white">{obj.name}</h3>
                  <p className="mt-1 text-xs text-slate-400">{obj.description}</p>
                </div>
              </div>

              {obj.combat && (
                <div className="mt-2.5 flex flex-wrap gap-2 text-[11px] text-slate-400">
                  <span>ATK {fmtNum(obj.combat.attack)}</span>
                  <span>• SHD {fmtNum(obj.combat.shield)}</span>
                  <span>• HULL {fmtNum(obj.combat.hull)}</span>
                  {obj.combat.cargo > 0 && <span>• CARGO {fmtNum(obj.combat.cargo)}</span>}
                </div>
              )}

              {!req.met && (
                <div className="mt-2.5 rounded-lg border border-amber-500/20 bg-amber-500/5 p-2 text-[11px] text-amber-200">
                  {req.missing.map((m) => (
                    <div key={m.id}>
                      • {m.name}: {m.current}/{m.required}
                    </div>
                  ))}
                </div>
              )}

              {energyReq > 0 ? (
                <div className="mt-3 flex items-center justify-between rounded-xl bg-slate-950/70 p-2.5 text-xs">
                  <span className="flex items-center gap-1.5 text-amber-300">
                    <Zap className="h-3.5 w-3.5" /> Energy Required
                  </span>
                  <span
                    className={`font-mono font-semibold ${
                      planet.production.energyProduced >= energyReq
                        ? 'text-emerald-300'
                        : 'text-rose-400'
                    }`}
                  >
                    {fmtNum(planet.production.energyProduced)} / {fmtNum(energyReq)}
                  </span>
                </div>
              ) : (
                <>
                  <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-slate-950/70 p-2.5 text-xs">
                    <div>
                      <div className="text-[10px] text-slate-500">Metal</div>
                      <div
                        className={`font-mono ${
                          liveResources.metal >= cost.metal ? 'text-slate-200' : 'text-rose-400'
                        }`}
                      >
                        {fmtNum(cost.metal)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Crystal</div>
                      <div
                        className={`font-mono ${
                          liveResources.crystal >= cost.crystal ? 'text-cyan-200' : 'text-rose-400'
                        }`}
                      >
                        {fmtNum(cost.crystal)}
                      </div>
                    </div>
                    <div>
                      <div className="text-[10px] text-slate-500">Deut</div>
                      <div
                        className={`font-mono ${
                          liveResources.deuterium >= cost.deuterium
                            ? 'text-emerald-200'
                            : 'text-rose-400'
                        }`}
                      >
                        {fmtNum(cost.deuterium)}
                      </div>
                    </div>
                  </div>
                  {req.met && !canAfford && !isMaxed && (
                    <AffordabilityClockBadge
                      eta={getAffordabilityEta(cost, liveResources, planet.production)}
                    />
                  )}
                </>
              )}
            </div>

            {isMaxed ? (
              <div
                className={`mt-4 flex items-center justify-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold ${
                  owned >= (obj.maxCount ?? 1)
                    ? 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300'
                    : 'border-amber-500/30 bg-amber-500/10 text-amber-300'
                }`}
              >
                <ShieldCheck className="h-3.5 w-3.5" />
                {owned >= (obj.maxCount ?? 1)
                  ? `Built — Max Limit Reached (${owned}/${obj.maxCount})`
                  : `Queued — Max Limit Reached (${queuedCount}/${obj.maxCount})`}
              </div>
            ) : (
              <div className="mt-4 flex items-center gap-2">
                <input
                  type="number"
                  min={1}
                  max={remainingAllowed ?? 9999}
                  value={qty}
                  onChange={(e) => {
                    const next = Math.max(1, Number(e.target.value) || 1);
                    setQuantities((q) => ({
                      ...q,
                      [obj.id]: remainingAllowed !== null ? Math.min(remainingAllowed, next) : next,
                    }));
                  }}
                  className="w-20 rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-white"
                />
                <button
                  type="button"
                  onClick={() => setQuantities((q) => ({ ...q, [obj.id]: Math.max(1, maxQty) }))}
                  className="rounded-lg bg-slate-800 px-2 py-1.5 text-[11px] text-slate-300 hover:bg-slate-700"
                >
                  Max ({maxQty})
                </button>
                <button
                  type="button"
                  disabled={!req.met || !canAfford || busyId === obj.id}
                  onClick={() => buildUnit(obj.id)}
                  className="ml-auto rounded-xl bg-indigo-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-500"
                >
                  Build ({fmtDuration(unitDur * qty)})
                </button>
              </div>
            )}
          </div>
        );
      })}
      </div>
    </div>
  );
}
