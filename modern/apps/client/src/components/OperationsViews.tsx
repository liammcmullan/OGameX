import { useEffect, useState } from 'react';
import {
  GAME_OBJECTS_BY_ID,
  calculateFleetFlight,
  calculateMoonDestructionChances,
  getObjectsByCategory,
  type Coordinates,
  type MissionType,
  type SimulationBatchResult,
  type UnitCounts,
} from '@ogamex/game-core';
import {
  Bot,
  ChevronLeft,
  ChevronRight,
  Compass,
  Crosshair,
  Eye,
  Map as MapIcon,
  Pause,
  Play,
  Recycle,
  Rocket,
  RotateCcw,
  Star,
  Swords,
  Table2,
  Trash2,
  TrendingUp,
  Truck,
} from 'lucide-react';
import { apiFetch } from '../api';
import { useGameStore, type GameStateData, type PlanetData } from '../store';
import { BattleReportCard } from './BattleReportCard';
import { fmtDuration, fmtNum } from './format';

export function FleetDispatchView({
  state,
  planet,
  now,
}: {
  state: GameStateData;
  planet: PlanetData;
  now: number;
}) {
  const { fleetPrefill, setFleetPrefill, refreshState, pushToast } = useGameStore();
  const [selectedShips, setSelectedShips] = useState<UnitCounts>({});
  const [target, setTarget] = useState<Coordinates>(
    fleetPrefill?.target ?? { galaxy: planet.galaxy, system: planet.system, position: 16 },
  );
  const [missionType, setMissionType] = useState<MissionType>(
    fleetPrefill?.missionType ?? 'expedition',
  );
  const [cargo, setCargo] = useState({ metal: 0, crystal: 0, deuterium: 0 });
  const [speedPercent, setSpeedPercent] = useState(100);
  const [templateName, setTemplateName] = useState('');
  const [holdSeconds, setHoldSeconds] = useState(120);
  const [unionName, setUnionName] = useState('');
  const [selectedUnionId, setSelectedUnionId] = useState<number | null>(null);
  const [acsUnions, setAcsUnions] = useState<
    {
      id: number;
      name: string;
      creatorName: string;
      targetCoords: Coordinates;
      arrivesAt: number;
      fleetCount: number;
      totalShips: number;
    }[]
  >([]);
  const [busy, setBusy] = useState(false);

  async function loadUnions() {
    try {
      const list = await apiFetch<typeof acsUnions>('/api/acs/unions');
      setAcsUnions(list);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadUnions();
  }, [state.fleets.length]);

  async function saveTemplate() {
    if (!templateName.trim()) return;
    try {
      await apiFetch('/api/fleet-templates', {
        method: 'POST',
        body: { name: templateName, ships: selectedShips },
      });
      setTemplateName('');
      pushToast('Fleet template saved!', 'success');
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  async function deleteTemplate(id: number) {
    await apiFetch(`/api/fleet-templates/${id}`, { method: 'DELETE' });
    refreshState();
  }

  useEffect(() => {
    if (fleetPrefill) {
      setTarget(fleetPrefill.target);
      setMissionType(fleetPrefill.missionType);
      if (fleetPrefill.ships) {
        const clamped: UnitCounts = {};
        for (const [k, v] of Object.entries(fleetPrefill.ships)) {
          const avail = planet.ships[k] ?? 0;
          if (avail > 0 && v > 0) clamped[k] = Math.min(avail, v);
        }
        setSelectedShips(clamped);
      }
      setFleetPrefill(null);
    }
  }, [fleetPrefill, setFleetPrefill, planet.ships]);

  const shipDefs = getObjectsByCategory('ship').filter(
    (s) => s.id !== 'solar_satellite' && s.id !== 'crawler',
  );
  const flight = calculateFleetFlight(
    { galaxy: planet.galaxy, system: planet.system, position: planet.position },
    target,
    selectedShips,
    state.user.techs,
    state.settings.fleetSpeed,
    speedPercent,
    state.user.characterClass,
    planet.buildings.quantum_fuel_refinery ?? 0,
  );

  async function dispatch() {
    setBusy(true);
    try {
      await apiFetch('/api/fleets/dispatch', {
        method: 'POST',
        body: {
          originPlanetId: planet.id,
          target,
          missionType,
          ships: selectedShips,
          cargo,
          speedPercent,
          unionId: missionType === 'acs_attack' && selectedUnionId ? selectedUnionId : undefined,
          unionName: missionType === 'acs_attack' && !selectedUnionId ? unionName : undefined,
          holdSeconds: missionType === 'acs_defend' ? holdSeconds : undefined,
        },
      });
      pushToast(`Fleet dispatched (${missionType.replace('_', ' ')})!`, 'success');
      setSelectedShips({});
      setCargo({ metal: 0, crystal: 0, deuterium: 0 });
      setSelectedUnionId(null);
      setUnionName('');
      refreshState();
      loadUnions();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    } finally {
      setBusy(false);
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

  return (
    <div className="space-y-6">
      {/* Live Active Fleets in Flight */}
      {state.fleets.length > 0 && (
        <div className="hud-card rounded-2xl border border-cyan-500/35 bg-slate-900/80 p-4">
          <div className="mb-3 flex items-center justify-between text-xs">
            <h2 className="flex items-center gap-2 font-semibold uppercase tracking-wider text-cyan-300">
              <Rocket className="h-4 w-4" /> Active Fleets in Flight ({state.fleets.length})
            </h2>
            <span className="text-[11px] text-slate-400">Live telemetry</span>
          </div>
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
              const cargoTotal = (f.cargo.metal ?? 0) + (f.cargo.crystal ?? 0) + (f.cargo.deuterium ?? 0);

              return (
                <div
                  key={f.id}
                  className="space-y-2 rounded-xl border border-slate-800 bg-slate-950/75 px-3.5 py-2.5 text-xs"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      <span
                        className={`rounded-md px-2 py-0.5 font-semibold uppercase ${
                          isHostile ? 'bg-rose-500/20 text-rose-300' : 'bg-cyan-500/15 text-cyan-300'
                        }`}
                      >
                        {f.mission_type.replace('_', ' ')}
                      </span>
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
                      <div className="flex flex-wrap gap-1">
                        {Object.entries(f.ships)
                          .filter(([, cnt]) => cnt > 0)
                          .map(([sid, cnt]) => (
                            <span
                              key={sid}
                              className="rounded bg-slate-900 px-1.5 py-0.5 font-mono text-[10px] text-slate-300"
                            >
                              {GAME_OBJECTS_BY_ID[sid]?.name ?? sid} ×{cnt}
                            </span>
                          ))}
                      </div>
                      {cargoTotal > 0 && (
                        <span className="font-mono text-[10px] text-amber-300">
                          Cargo: {fmtNum(f.cargo.metal)}M / {fmtNum(f.cargo.crystal)}C / {fmtNum(f.cargo.deuterium)}D
                        </span>
                      )}
                    </div>
                    <div className="flex items-center gap-3">
                      <span className="font-mono font-bold text-cyan-200 tabular-nums">
                        {fmtDuration(Math.max(0, (targetTime - now) / 1000))}
                      </span>
                      {(f.status === 'outbound' || f.status === 'holding') && (
                        <button
                          type="button"
                          onClick={() => recallFleet(f.id)}
                          className="inline-flex items-center gap-1 rounded-md bg-slate-800 px-2 py-1 text-[11px] text-slate-200 hover:bg-slate-700"
                        >
                          <RotateCcw className="h-3 w-3" /> Recall
                        </button>
                      )}
                    </div>
                  </div>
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
        </div>
      )}

      <div className="grid gap-6 lg:grid-cols-3">
      {/* Ship Selector */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5 lg:col-span-2">
        <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
          <h2 className="text-sm font-semibold text-white">Select Ships on {planet.name}</h2>
          <div className="flex flex-wrap items-center gap-2">
            <input
              value={templateName}
              onChange={(e) => setTemplateName(e.target.value)}
              placeholder="Save template..."
              className="w-32 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-xs text-white"
            />
            <button
              type="button"
              onClick={saveTemplate}
              className="rounded-lg bg-indigo-600/25 px-2.5 py-1 text-xs text-indigo-200 ring-1 ring-indigo-500/40 hover:bg-indigo-600/35"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => {
                const all: UnitCounts = {};
                for (const s of shipDefs) {
                  if ((planet.ships[s.id] ?? 0) > 0) all[s.id] = planet.ships[s.id];
                }
                setSelectedShips(all);
              }}
              className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs text-cyan-300 hover:bg-slate-700"
            >
              Select All
            </button>
            <button
              type="button"
              onClick={() => setSelectedShips({})}
              className="rounded-lg bg-slate-800 px-2.5 py-1 text-xs text-slate-300 hover:bg-slate-700"
            >
              Clear
            </button>
          </div>
        </div>

        {state.fleetTemplates.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-1.5">
            {state.fleetTemplates.map((tpl) => (
              <div
                key={tpl.id}
                className="inline-flex items-center gap-1 rounded-lg border border-indigo-500/30 bg-indigo-950/40 px-2 py-1 text-[11px]"
              >
                <button
                  type="button"
                  onClick={() => {
                    const clamped: UnitCounts = {};
                    for (const [k, v] of Object.entries(tpl.ships)) {
                      const avail = planet.ships[k] ?? 0;
                      if (avail > 0) clamped[k] = Math.min(avail, v);
                    }
                    setSelectedShips(clamped);
                  }}
                  className="font-medium text-indigo-200 hover:text-white"
                >
                  {tpl.name}
                </button>
                <button
                  type="button"
                  onClick={() => deleteTemplate(tpl.id)}
                  className="ml-1 text-slate-500 hover:text-rose-300"
                  title="Delete template"
                >
                  ×
                </button>
              </div>
            ))}
          </div>
        )}

        <div className="grid gap-2.5 sm:grid-cols-2">
          {shipDefs.map((s) => {
            const avail = planet.ships[s.id] ?? 0;
            const val = selectedShips[s.id] ?? 0;
            return (
              <div
                key={s.id}
                className={`flex items-center justify-between rounded-xl border px-3 py-2.5 ${avail > 0
                  ? 'border-slate-700/80 bg-slate-950/70'
                  : 'border-slate-800/60 bg-slate-950/30 opacity-50'
                  }`}
              >
                <div className="flex items-center gap-2.5">
                  <img
                    src={`/assets/objects/${s.id}.webp`}
                    alt={s.name}
                    loading="lazy"
                    className="h-9 w-9 rounded-lg border border-slate-700/70 object-cover"
                  />
                  <div>
                    <div className="text-xs font-medium text-white">{s.name}</div>
                    <div className="text-[11px] text-slate-400">Available: {fmtNum(avail)}</div>
                  </div>
                </div>
                <div className="flex items-center gap-1.5">
                  <input
                    type="number"
                    min={0}
                    max={avail}
                    disabled={avail === 0}
                    value={val || ''}
                    placeholder="0"
                    onChange={(e) =>
                      setSelectedShips((prev) => ({
                        ...prev,
                        [s.id]: Math.min(avail, Math.max(0, Number(e.target.value) || 0)),
                      }))
                    }
                    className="w-16 rounded-lg border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-white"
                  />
                  {avail > 0 && (
                    <button
                      type="button"
                      onClick={() => setSelectedShips((p) => ({ ...p, [s.id]: avail }))}
                      className="rounded bg-slate-800 px-1.5 py-1 text-[10px] text-cyan-300"
                    >
                      All
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Mission & Target Panel */}
      <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <h2 className="text-sm font-semibold text-white">Target & Mission</h2>

        <div className="grid grid-cols-3 gap-2">
          {(['galaxy', 'system', 'position'] as const).map((k) => (
            <div key={k}>
              <label className="mb-1 block text-[11px] capitalize text-slate-400">{k}</label>
              <input
                type="number"
                min={1}
                max={k === 'galaxy' ? state.settings.galaxies : k === 'system' ? state.settings.systems : 16}
                value={target[k]}
                onChange={(e) => setTarget({ ...target, [k]: Math.max(1, Number(e.target.value) || 1) })}
                className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-xs text-white"
              />
            </div>
          ))}
        </div>

        <div>
          <label className="mb-1.5 block text-[11px] text-slate-400">Mission Type</label>
          <div className="grid grid-cols-2 gap-1.5">
            {(
              [
                ['attack', 'Attack'],
                ['acs_attack', 'ACS Attack (Union)'],
                ['acs_defend', 'ACS Defend (Hold)'],
                ['moon_destruction', 'Moon Destruction'],
                ['espionage', 'Espionage'],
                ['transport', 'Transport'],
                ['deploy', 'Deploy'],
                ['colonize', 'Colonize'],
                ['recycle', 'Recycle'],
                ['expedition', 'Expedition (Pos 16)'],
              ] as [MissionType, string][]
            ).map(([m, label]) => (
              <button
                key={m}
                type="button"
                onClick={() => {
                  setMissionType(m);
                  if (m !== 'acs_attack') setSelectedUnionId(null);
                  if (m === 'expedition') setTarget((t) => ({ ...t, position: 16 }));
                }}
                className={`rounded-lg px-2.5 py-1.5 text-left text-xs font-medium transition ${missionType === m
                  ? m === 'moon_destruction'
                    ? 'bg-rose-500/25 text-rose-200 ring-1 ring-rose-500/50'
                    : m === 'acs_attack' || m === 'acs_defend'
                      ? 'bg-indigo-500/25 text-indigo-200 ring-1 ring-indigo-500/50'
                      : 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-500/50'
                  : 'bg-slate-950/70 text-slate-400 hover:text-slate-200'
                  }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {missionType === 'acs_attack' && (
          <div className="space-y-2 rounded-xl border border-indigo-500/30 bg-indigo-950/25 p-3 text-xs">
            <div className="font-semibold text-indigo-200">ACS Attack Union</div>
            {acsUnions.length > 0 && (
              <div className="space-y-1.5">
                <div className="text-[11px] text-slate-400">Join Active Union:</div>
                {acsUnions.map((u) => {
                  const active = selectedUnionId === u.id;
                  return (
                    <button
                      key={u.id}
                      type="button"
                      onClick={() => {
                        if (active) {
                          setSelectedUnionId(null);
                        } else {
                          setSelectedUnionId(u.id);
                          setTarget(u.targetCoords);
                        }
                      }}
                      className={`flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-left text-[11px] transition ${
                        active
                          ? 'bg-indigo-500/30 text-white ring-1 ring-indigo-400'
                          : 'bg-slate-950/70 text-slate-300 hover:bg-slate-900'
                      }`}
                    >
                      <span>
                        <strong>{u.name}</strong> ({u.fleetCount} fleets, {fmtNum(u.totalShips)} ships)
                      </span>
                      <span className="font-mono text-cyan-300">
                        [{u.targetCoords.galaxy}:{u.targetCoords.system}:{u.targetCoords.position}]
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            {!selectedUnionId && (
              <div>
                <label className="mb-1 block text-[11px] text-slate-400">
                  Or start a new ACS Union (allies &amp; your other colonies can join):
                </label>
                <input
                  value={unionName}
                  onChange={(e) => setUnionName(e.target.value)}
                  placeholder="Union name (optional)"
                  className="w-full rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 text-xs text-white"
                />
              </div>
            )}
          </div>
        )}

        {missionType === 'acs_defend' && (
          <div className="space-y-2 rounded-xl border border-emerald-500/30 bg-emerald-950/20 p-3 text-xs">
            <div className="font-semibold text-emerald-200">ACS Defend Orbital Hold</div>
            <div className="flex items-center justify-between gap-2">
              <span className="text-slate-400">Hold Duration:</span>
              <select
                value={holdSeconds}
                onChange={(e) => setHoldSeconds(Number(e.target.value))}
                className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs text-white"
              >
                <option value={120}>2 minutes</option>
                <option value={600}>10 minutes</option>
                <option value={1800}>30 minutes</option>
                <option value={3600}>1 hour</option>
                <option value={7200}>2 hours</option>
              </select>
            </div>
            <p className="text-[11px] text-slate-400">
              Your fleet will orbit the target allied/owned planet and automatically join defense against any attack.
            </p>
          </div>
        )}

        {missionType === 'moon_destruction' && (
          <div className="space-y-1.5 rounded-xl border border-rose-500/35 bg-rose-950/25 p-3 text-xs">
            <div className="font-semibold text-rose-200">Deathstar Moon Destruction</div>
            {(selectedShips.deathstar ?? 0) > 0 ? (
              (() => {
                const odds = calculateMoonDestructionChances(8500, selectedShips.deathstar ?? 0);
                return (
                  <div className="space-y-1 text-[11px] text-slate-300">
                    <div>
                      Est. Moon Destroy Chance (8,500 km moon):{' '}
                      <strong className="font-mono text-rose-300">{odds.moonDestroyChance}%</strong>
                    </div>
                    <div>
                      Graviton Backfire Fleet Loss Risk:{' '}
                      <strong className="font-mono text-amber-300">{odds.deathstarLossChance}%</strong>
                    </div>
                  </div>
                );
              })()
            ) : (
              <p className="text-[11px] text-rose-300">
                Select at least 1 Deathstar to launch a Moon Destruction graviton strike.
              </p>
            )}
          </div>
        )}

        {(missionType === 'transport' || missionType === 'deploy' || missionType === 'colonize') && (
          <div className="space-y-2 rounded-xl bg-slate-950/70 p-3">
            <div className="text-[11px] font-medium text-slate-400">
              Cargo (Cap: {fmtNum(flight.cargoCapacity)})
            </div>
            {(['metal', 'crystal', 'deuterium'] as const).map((r) => (
              <div key={r} className="flex items-center justify-between gap-2 text-xs">
                <span className="capitalize text-slate-300">{r}</span>
                <input
                  type="number"
                  min={0}
                  value={cargo[r] || ''}
                  placeholder="0"
                  onChange={(e) => setCargo({ ...cargo, [r]: Math.max(0, Number(e.target.value) || 0) })}
                  className="w-28 rounded border border-slate-700 bg-slate-900 px-2 py-1 font-mono text-xs text-white"
                />
              </div>
            ))}
          </div>
        )}

        <div className="space-y-1.5 rounded-xl border border-slate-800 bg-slate-950/80 p-3 text-xs">
          <div className="pb-1">
            <div className="mb-1 flex items-center justify-between">
              <span className="text-slate-400">Fleet Speed</span>
              <span className="font-mono font-semibold text-cyan-300">{speedPercent}%</span>
            </div>
            <input
              type="range"
              min={10}
              max={100}
              step={10}
              value={speedPercent}
              onChange={(e) => setSpeedPercent(Number(e.target.value))}
              className="w-full accent-cyan-400"
            />
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Distance</span>
            <span className="font-mono text-slate-200">{fmtNum(flight.distance)}</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Flight Time (one way)</span>
            <span className="font-mono text-cyan-300">
              {flight.durationSeconds > 0 ? fmtDuration(flight.durationSeconds) : '—'}
            </span>
          </div>
          {flight.durationSeconds > 0 && (
            <>
              <div className="flex justify-between">
                <span className="text-slate-400">Arrives At</span>
                <span className="font-mono text-slate-200">
                  {new Date(Date.now() + flight.durationSeconds * 1000).toLocaleTimeString()}
                </span>
              </div>
              <div className="flex justify-between">
                <span className="text-slate-400">Returns At</span>
                <span className="font-mono text-slate-400">
                  {new Date(Date.now() + flight.durationSeconds * 2000).toLocaleTimeString()}
                </span>
              </div>
            </>
          )}
          <div className="flex justify-between">
            <span className="text-slate-400">Fuel Required</span>
            <span className="font-mono text-emerald-300">{fmtNum(flight.fuel)} Deut</span>
          </div>
          <div className="flex justify-between">
            <span className="text-slate-400">Cargo Capacity</span>
            <span className="font-mono text-slate-200">{fmtNum(flight.cargoCapacity)}</span>
          </div>
        </div>

        <button
          type="button"
          disabled={busy || flight.durationSeconds <= 0}
          onClick={dispatch}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-500 py-2.5 text-sm font-semibold text-white hover:from-cyan-400 hover:to-indigo-400 disabled:opacity-40"
        >
          <Rocket className="h-4 w-4" /> Launch Fleet
        </button>
      </div>
      </div>
    </div>
  );
}

interface GalaxySlot {
  position: number;
  planet: {
    id: number;
    name: string;
    userId: number;
    username: string;
    isBot: boolean;
    botPersonality: string | null;
    score: number;
  } | null;
  moon: { name: string; diameter: number } | null;
  debris: { metal: number; crystal: number } | null;
}

interface SectorSystemNode {
  system: number;
  myPlanets: number;
  allyPlanets: number;
  rivalPlanets: number;
  hasMoon: boolean;
  debrisTotal: number;
  events: { id: number; eventType: string; title: string; position: number }[];
}

interface SectorTrajectory {
  id: number;
  fromSystem: number;
  toSystem: number;
  missionType: string;
  status: 'outbound' | 'returning';
  progress: number;
  isHostile: boolean;
}

function getSystemPos(sys: number): { x: number; y: number } {
  const idx = sys - 1;
  const col = idx % 10;
  const row = Math.floor(idx / 10);
  // Slight organic orbital offset so it feels like a real star sector rather than a rigid spreadsheet
  const jitterX = Math.sin(sys * 2.17) * 14;
  const jitterY = Math.cos(sys * 1.63) * 11;
  return {
    x: 62 + col * 74 + jitterX,
    y: 54 + row * 72 + jitterY,
  };
}

export function GalaxyView({
  state,
  planet,
}: {
  state: GameStateData;
  planet: PlanetData;
}) {
  const { setActiveTab, setFleetPrefill, pushToast } = useGameStore();
  const [galaxy, setGalaxy] = useState(planet.galaxy);
  const [system, setSystem] = useState(planet.system);
  const [viewMode, setViewMode] = useState<'table' | 'starmap'>('table');
  const [slots, setSlots] = useState<GalaxySlot[]>([]);
  const [sectorSystems, setSectorSystems] = useState<SectorSystemNode[]>([]);
  const [trajectories, setTrajectories] = useState<SectorTrajectory[]>([]);
  const [hoveredSys, setHoveredSys] = useState<SectorSystemNode | null>(null);

  useEffect(() => {
    apiFetch<{ slots: GalaxySlot[] }>(`/api/galaxy?galaxy=${galaxy}&system=${system}`)
      .then((res) => setSlots(res.slots))
      .catch(() => { });
  }, [galaxy, system]);

  useEffect(() => {
    if (viewMode !== 'starmap') return;
    let active = true;
    const loadMap = () => {
      apiFetch<{ systems: SectorSystemNode[]; trajectories: SectorTrajectory[] }>(
        `/api/galaxy/sector-map?galaxy=${galaxy}`,
      )
        .then((res) => {
          if (!active) return;
          setSectorSystems(res.systems);
          setTrajectories(res.trajectories);
        })
        .catch(() => { });
    };
    loadMap();
    const id = window.setInterval(loadMap, 4000);
    return () => {
      active = false;
      window.clearInterval(id);
    };
  }, [galaxy, viewMode]);

  function quickDispatch(pos: number, missionType: MissionType) {
    setFleetPrefill({ target: { galaxy, system, position: pos }, missionType });
    setActiveTab('fleet');
  }

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
        <div className="flex items-center gap-4">
          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-400">Galaxy</span>
            <button
              type="button"
              onClick={() => setGalaxy((g) => Math.max(1, g - 1))}
              className="rounded-lg bg-slate-800 p-1.5 hover:bg-slate-700"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <span className="w-8 text-center font-mono font-bold text-cyan-300">{galaxy}</span>
            <button
              type="button"
              onClick={() => setGalaxy((g) => Math.min(state.settings.galaxies, g + 1))}
              className="rounded-lg bg-slate-800 p-1.5 hover:bg-slate-700"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <span className="text-xs text-slate-400">System</span>
            <button
              type="button"
              onClick={() => setSystem((s) => Math.max(1, s - 1))}
              className="rounded-lg bg-slate-800 p-1.5 hover:bg-slate-700"
            >
              <ChevronLeft className="h-4 w-4" />
            </button>
            <input
              type="number"
              min={1}
              max={state.settings.systems}
              value={system}
              onChange={(e) =>
                setSystem(
                  Math.max(1, Math.min(state.settings.systems, Number(e.target.value) || 1)),
                )
              }
              className="w-14 rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-center font-mono text-sm font-bold text-cyan-300"
            />
            <button
              type="button"
              onClick={() => setSystem((s) => Math.min(state.settings.systems, s + 1))}
              className="rounded-lg bg-slate-800 p-1.5 hover:bg-slate-700"
            >
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <div className="inline-flex rounded-xl border border-slate-700 bg-slate-950 p-0.5 text-xs">
            <button
              type="button"
              onClick={() => setViewMode('table')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium transition ${
                viewMode === 'table'
                  ? 'bg-cyan-500/20 text-cyan-200'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <Table2 className="h-3.5 w-3.5" /> System View
            </button>
            <button
              type="button"
              onClick={() => setViewMode('starmap')}
              className={`inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 font-medium transition ${
                viewMode === 'starmap'
                  ? 'bg-cyan-500/20 text-cyan-200'
                  : 'text-slate-400 hover:text-white'
              }`}
            >
              <MapIcon className="h-3.5 w-3.5" /> 2D Sector Starmap
            </button>
          </div>
          <button
            type="button"
            onClick={() => quickDispatch(16, 'expedition')}
            className="flex items-center gap-1.5 rounded-xl bg-indigo-600/20 px-3 py-1.5 text-xs font-medium text-indigo-200 ring-1 ring-indigo-500/40 hover:bg-indigo-600/30"
          >
            <Compass className="h-3.5 w-3.5" /> Send Expedition (Slot 16)
          </button>
        </div>
      </div>

      {viewMode === 'starmap' ? (
        <div className="rounded-2xl border border-cyan-500/25 bg-slate-950/85 p-4 shadow-xl">
          <div className="mb-3 flex flex-wrap items-center justify-between gap-2 text-xs">
            <div>
              <h3 className="font-semibold text-cyan-300">
                Galaxy {galaxy} — Interactive 2D Sector Radar ({sectorSystems.length} Systems)
              </h3>
              <p className="text-[11px] text-slate-400">
                Click any star system to inspect its orbital slots. Live fleet trajectories update every 4s.
              </p>
            </div>
            <div className="flex flex-wrap items-center gap-3 text-[11px] text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-cyan-400" /> Yours
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-emerald-400" /> Ally
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-amber-400" /> Rival/AI
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2.5 w-2.5 rounded-full bg-rose-500" /> Event/Hostile
              </span>
            </div>
          </div>

          <div className="relative overflow-x-auto rounded-xl border border-slate-800/90 bg-slate-950/90">
            <svg viewBox="0 0 800 410" className="h-auto w-full min-w-[640px]">
              {/* Subtle radar rings */}
              <circle cx={400} cy={205} r={110} fill="none" stroke="rgba(34,211,238,0.08)" strokeDasharray="4 4" />
              <circle cx={400} cy={205} r={220} fill="none" stroke="rgba(34,211,238,0.07)" strokeDasharray="4 4" />
              <circle cx={400} cy={205} r={330} fill="none" stroke="rgba(99,102,241,0.07)" strokeDasharray="6 6" />

              {/* Live Fleet Trajectories */}
              {trajectories.map((tr) => {
                const a = getSystemPos(tr.fromSystem);
                const b = getSystemPos(tr.toSystem);
                const curX = a.x + (b.x - a.x) * tr.progress;
                const curY = a.y + (b.y - a.y) * tr.progress;
                const stroke = tr.isHostile
                  ? '#fb7185'
                  : tr.missionType === 'attack'
                    ? '#f43f5e'
                    : tr.status === 'returning'
                      ? '#34d399'
                      : '#38bdf8';
                return (
                  <g key={tr.id}>
                    <line
                      x1={a.x}
                      y1={a.y}
                      x2={b.x}
                      y2={b.y}
                      stroke={stroke}
                      strokeWidth={1.5}
                      strokeOpacity={0.55}
                      strokeDasharray="4 3"
                    />
                    <circle cx={curX} cy={curY} r={4} fill={stroke} />
                    <circle cx={curX} cy={curY} r={8} fill={stroke} fillOpacity={0.22} />
                  </g>
                );
              })}

              {/* 50 Star Systems */}
              {sectorSystems.map((s) => {
                const { x, y } = getSystemPos(s.system);
                const hasEvent = s.events.length > 0;
                const isSelected = s.system === system;
                const fill = hasEvent
                  ? '#f43f5e'
                  : s.myPlanets > 0
                    ? '#22d3ee'
                    : s.allyPlanets > 0
                      ? '#34d399'
                      : s.rivalPlanets > 0
                        ? '#fbbf24'
                        : '#334155';
                const r = s.myPlanets > 0 || hasEvent ? 7.5 : s.rivalPlanets > 0 || s.allyPlanets > 0 ? 5.8 : 3.5;

                return (
                  <g
                    key={s.system}
                    onClick={() => {
                      setSystem(s.system);
                      setViewMode('table');
                    }}
                    onMouseEnter={() => setHoveredSys(s)}
                    onMouseLeave={() => setHoveredSys(null)}
                    className="cursor-pointer"
                  >
                    {isSelected && (
                      <circle cx={x} cy={y} r={14} fill="none" stroke="#22d3ee" strokeWidth={1.5} strokeDasharray="3 2" />
                    )}
                    {s.hasMoon && (
                      <circle cx={x} cy={y} r={r + 4} fill="none" stroke="#a5b4fc" strokeWidth={1} strokeOpacity={0.75} />
                    )}
                    {s.debrisTotal > 0 && (
                      <circle cx={x + r + 3} cy={y - r - 2} r={2.3} fill="#fcd34d" />
                    )}
                    {hasEvent && (
                      <circle cx={x} cy={y} r={12} fill="#f43f5e" fillOpacity={0.2} />
                    )}
                    <circle cx={x} cy={y} r={r} fill={fill} />
                    <text
                      x={x}
                      y={y + r + 11}
                      textAnchor="middle"
                      fontSize="9"
                      fill={isSelected ? '#67e8f9' : '#94a3b8'}
                      className="pointer-events-none select-none font-mono"
                    >
                      S{s.system}
                    </text>
                  </g>
                );
              })}
            </svg>
          </div>

          <div className="mt-3 flex min-h-8 flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-900/70 px-3 py-2 text-xs">
            {hoveredSys ? (
              <>
                <div className="font-mono text-cyan-300">
                  Sector [{galaxy}:{hoveredSys.system}] —{' '}
                  <span className="text-slate-300">
                    {hoveredSys.myPlanets} yours, {hoveredSys.allyPlanets} ally, {hoveredSys.rivalPlanets} rival
                    {hoveredSys.hasMoon ? ' • 🌙 Moon' : ''}
                    {hoveredSys.debrisTotal > 0 ? ` • ♻️ ${fmtNum(hoveredSys.debrisTotal)} Debris` : ''}
                  </span>
                </div>
                {hoveredSys.events.length > 0 && (
                  <span className="rounded bg-rose-500/20 px-2 py-0.5 text-[11px] font-semibold text-rose-200">
                    ⚡ {hoveredSys.events[0].title}
                  </span>
                )}
              </>
            ) : (
              <span className="text-slate-400">
                Hover over a star system for telemetry, or click any node to open its planetary orbits.
              </span>
            )}
          </div>
        </div>
      ) : (
      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/75">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
            <tr>
              <th className="px-4 py-3">Pos</th>
              <th className="px-4 py-3">Planet</th>
              <th className="px-4 py-3">Commander</th>
              <th className="px-4 py-3">Debris Field</th>
              <th className="px-4 py-3 text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {slots.map((slot) => {
              const isMine = slot.planet?.userId === state.user.id;
              return (
                <tr key={slot.position} className="hover:bg-slate-800/30">
                  <td className="px-4 py-2.5 font-mono text-slate-400">{slot.position}</td>
                  <td className="px-4 py-2.5 font-medium text-white">
                    {slot.planet ? (
                      <div className="flex items-center gap-2.5">
                        <img
                          src={`/assets/planets/slot_${slot.position}.webp`}
                          alt={slot.planet.name}
                          loading="lazy"
                          className="h-7 w-7 rounded-full object-cover ring-1 ring-cyan-500/30"
                        />
                        <span className={isMine ? 'text-cyan-300' : 'text-slate-100'}>
                          {slot.planet.name}
                        </span>
                        {slot.moon && (
                          <span
                            title={`${slot.moon.name} (${slot.moon.diameter} km)`}
                            className="rounded bg-indigo-500/20 px-1.5 py-0.5 text-[10px] text-indigo-200"
                          >
                            🌙 Moon
                          </span>
                        )}
                      </div>
                    ) : (
                      <span className="text-slate-600">— Empty Orbit —</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5">
                    {slot.planet ? (
                      <div className="flex items-center gap-2">
                        <span className={isMine ? 'font-semibold text-cyan-300' : 'text-slate-300'}>
                          {slot.planet.username}
                        </span>
                        {slot.planet.isBot && (
                          <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                            <Bot className="h-3 w-3" /> AI {slot.planet.botPersonality}
                          </span>
                        )}
                        <span className="font-mono text-[11px] text-slate-500">
                          ({fmtNum(slot.planet.score)} pts)
                        </span>
                      </div>
                    ) : null}
                  </td>
                  <td className="px-4 py-2.5">
                    {slot.debris ? (
                      <span className="font-mono text-amber-300">
                        {fmtNum(slot.debris.metal)} M / {fmtNum(slot.debris.crystal)} C
                      </span>
                    ) : (
                      <span className="text-slate-600">—</span>
                    )}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    <div className="inline-flex gap-1.5">
                      {!slot.planet && (
                        <button
                          type="button"
                          onClick={() => quickDispatch(slot.position, 'colonize')}
                          className="rounded-lg bg-emerald-500/15 px-2.5 py-1 text-[11px] text-emerald-300 hover:bg-emerald-500/25"
                        >
                          Colonize
                        </button>
                      )}
                      {slot.planet && !isMine && (
                        <>
                          <button
                            type="button"
                            onClick={() => quickDispatch(slot.position, 'espionage')}
                            className="inline-flex items-center gap-1 rounded-lg bg-cyan-500/15 px-2 py-1 text-[11px] text-cyan-300 hover:bg-cyan-500/25"
                          >
                            <Eye className="h-3 w-3" /> Spy
                          </button>
                          <button
                            type="button"
                            onClick={() => quickDispatch(slot.position, 'attack')}
                            className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-2 py-1 text-[11px] text-rose-300 hover:bg-rose-500/25"
                          >
                            <Crosshair className="h-3 w-3" /> Attack
                          </button>
                          {slot.moon && (
                            <button
                              type="button"
                              onClick={() => quickDispatch(slot.position, 'moon_destruction')}
                              className="inline-flex items-center gap-1 rounded-lg bg-fuchsia-500/15 px-2 py-1 text-[11px] text-fuchsia-300 hover:bg-fuchsia-500/25"
                              title="Launch Deathstar Moon Destruction"
                            >
                              💥 Destroy Moon
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={async () => {
                              await apiFetch('/api/bookmarks', {
                                method: 'POST',
                                body: {
                                  label: `${slot.planet!.username} (${slot.planet!.name})`,
                                  galaxy,
                                  system,
                                  position: slot.position,
                                  note: '',
                                },
                              });
                              pushToast(`Bookmarked ${slot.planet!.name} [${galaxy}:${system}:${slot.position}]`, 'success');
                            }}
                            className="inline-flex items-center rounded-lg bg-amber-500/15 p-1 text-amber-300 hover:bg-amber-500/25"
                            title="Bookmark Target"
                          >
                            <Star className="h-3.5 w-3.5" />
                          </button>
                        </>
                      )}
                      {slot.debris && (
                        <button
                          type="button"
                          onClick={() => quickDispatch(slot.position, 'recycle')}
                          className="inline-flex items-center gap-1 rounded-lg bg-amber-500/15 px-2 py-1 text-[11px] text-amber-300 hover:bg-amber-500/25"
                        >
                          <Recycle className="h-3 w-3" /> Harvest
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
      )}
    </div>
  );
}

interface SupplyRouteRow {
  id: number;
  name: string;
  origin_planet_id: number;
  target_planet_id: number;
  interval_minutes: number;
  reserve_pct: number;
  enabled: number;
  last_run_at: number;
  next_run_at: number;
}

interface ScoreHistoryPoint {
  id: number;
  score_economy: number;
  score_research: number;
  score_military: number;
  score_total: number;
  recorded_at: number;
}

export function EmpireView({ state }: { state: GameStateData }) {
  const { setActivePlanet, setActiveTab, pushToast, refreshState } = useGameStore();
  const [routes, setRoutes] = useState<SupplyRouteRow[]>([]);
  const [history, setHistory] = useState<ScoreHistoryPoint[]>([]);
  const [originId, setOriginId] = useState<number>(state.planets[1]?.id ?? state.planets[0]?.id ?? 0);
  const [targetId, setTargetId] = useState<number>(state.planets[0]?.id ?? 0);
  const [intervalMin, setIntervalMin] = useState(15);
  const [reservePct, setReservePct] = useState(20);

  async function loadExtras() {
    const [r, h] = await Promise.all([
      apiFetch<SupplyRouteRow[]>('/api/supply-routes').catch(() => []),
      apiFetch<ScoreHistoryPoint[]>('/api/analytics/score-history').catch(() => []),
    ]);
    setRoutes(r);
    setHistory(h);
  }

  useEffect(() => {
    loadExtras();
  }, []);

  async function createRoute(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/supply-routes', {
        method: 'POST',
        body: {
          originPlanetId: originId,
          targetPlanetId: targetId,
          intervalMinutes: intervalMin,
          reservePct,
        },
      });
      pushToast('Automated Supply Route created!', 'success');
      loadExtras();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  async function toggleRoute(id: number) {
    await apiFetch(`/api/supply-routes/${id}/toggle`, { method: 'POST' });
    loadExtras();
  }

  async function runRouteNow(id: number) {
    try {
      await apiFetch(`/api/supply-routes/${id}/run-now`, { method: 'POST' });
      pushToast('Supply convoy dispatched!', 'success');
      refreshState();
      loadExtras();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  async function deleteRoute(id: number) {
    await apiFetch(`/api/supply-routes/${id}`, { method: 'DELETE' });
    setRoutes((r) => r.filter((x) => x.id !== id));
  }

  // Build SVG polyline helper for Score History Chart
  const chartPoints = history.length >= 2 ? history : history.length === 1 ? [history[0], history[0]] : [];
  const maxScore = Math.max(10, ...chartPoints.map((p) => p.score_total));
  const buildPolyline = (getter: (p: ScoreHistoryPoint) => number) =>
    chartPoints
      .map((p, i) => {
        const x = (i / Math.max(1, chartPoints.length - 1)) * 560 + 20;
        const y = 130 - (getter(p) / maxScore) * 110;
        return `${x.toFixed(1)},${y.toFixed(1)}`;
      })
      .join(' ');

  return (
    <div className="space-y-6">
      {/* Multi-Planet Table */}
      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/75">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
            <tr>
              <th className="px-4 py-3">Planet</th>
              <th className="px-4 py-3">Coords</th>
              <th className="px-4 py-3">Metal (+/h)</th>
              <th className="px-4 py-3">Crystal (+/h)</th>
              <th className="px-4 py-3">Deuterium (+/h)</th>
              <th className="px-4 py-3">Energy</th>
              <th className="px-4 py-3">Fields</th>
              <th className="px-4 py-3">Active Build</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {state.planets.map((p) => (
              <tr
                key={p.id}
                onClick={() => {
                  setActivePlanet(p.id);
                  setActiveTab('overview');
                }}
                className="cursor-pointer hover:bg-slate-800/40"
              >
                <td className="px-4 py-3 font-semibold text-cyan-300">{p.name}</td>
                <td className="px-4 py-3 font-mono text-slate-400">
                  [{p.galaxy}:{p.system}:{p.position}]
                </td>
                <td className="px-4 py-3 font-mono">
                  {fmtNum(p.resources.metal)}{' '}
                  <span className="text-emerald-400">(+{fmtNum(p.production.metalPerHour)})</span>
                </td>
                <td className="px-4 py-3 font-mono">
                  {fmtNum(p.resources.crystal)}{' '}
                  <span className="text-cyan-400">(+{fmtNum(p.production.crystalPerHour)})</span>
                </td>
                <td className="px-4 py-3 font-mono">
                  {fmtNum(p.resources.deuterium)}{' '}
                  <span className="text-indigo-400">
                    (+{fmtNum(p.production.deuteriumPerHour)})
                  </span>
                </td>
                <td
                  className={`px-4 py-3 font-mono ${p.production.energyBalance < 0 ? 'text-rose-400' : 'text-amber-300'
                    }`}
                >
                  {p.production.energyBalance >= 0 ? '+' : ''}
                  {fmtNum(p.production.energyBalance)}
                </td>
                <td className="px-4 py-3 font-mono text-slate-300">
                  {p.usedFields}/{p.maxFields}
                </td>
                <td className="px-4 py-3 text-slate-300">
                  {p.buildQueue[0]
                    ? `${GAME_OBJECTS_BY_ID[p.buildQueue[0].object_id]?.name} Lv.${p.buildQueue[0].target_level}`
                    : 'Idle'}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      {/* Empire Score Progression Chart */}
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-5">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
            <TrendingUp className="h-4 w-4 text-cyan-400" /> Empire Score Progression
          </h3>
          <div className="flex flex-wrap gap-3 text-[11px]">
            <span className="text-white">● Total ({fmtNum(state.user.scoreTotal)})</span>
            <span className="text-emerald-400">● Economy ({fmtNum(state.user.scoreEconomy)})</span>
            <span className="text-cyan-400">● Research ({fmtNum(state.user.scoreResearch)})</span>
            <span className="text-amber-400">● Military ({fmtNum(state.user.scoreMilitary)})</span>
          </div>
        </div>
        {chartPoints.length === 0 ? (
          <div className="py-8 text-center text-xs text-slate-500">
            Score history will populate automatically as your empire grows.
          </div>
        ) : (
          <svg viewBox="0 0 600 150" className="h-40 w-full rounded-xl bg-slate-950/70">
            {[30, 65, 100, 130].map((y) => (
              <line key={y} x1="20" y1={y} x2="580" y2={y} stroke="#1e293b" strokeWidth="1" />
            ))}
            <polyline
              fill="none"
              stroke="#34d399"
              strokeWidth="2"
              points={buildPolyline((p) => p.score_economy)}
            />
            <polyline
              fill="none"
              stroke="#22d3ee"
              strokeWidth="2"
              points={buildPolyline((p) => p.score_research)}
            />
            <polyline
              fill="none"
              stroke="#fbbf24"
              strokeWidth="2"
              points={buildPolyline((p) => p.score_military)}
            />
            <polyline
              fill="none"
              stroke="#f8fafc"
              strokeWidth="2.5"
              points={buildPolyline((p) => p.score_total)}
            />
          </svg>
        )}
      </div>

      {/* Automated Supply Routes (Cargo Convoys) */}
      <div className="space-y-4 rounded-2xl border border-slate-800 bg-slate-900/75 p-5 text-xs">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="flex items-center gap-2 text-sm font-semibold text-white">
              <Truck className="h-4 w-4 text-emerald-400" /> Automated Supply Routes (Cargo Convoys)
            </h3>
            <p className="mt-0.5 text-slate-400">
              Automatically dispatch stationed Large/Small Cargos to shuttle surplus Metal &amp;
              Crystal between your colonies on a schedule.
            </p>
          </div>
        </div>

        {state.planets.length < 2 ? (
          <div className="rounded-xl bg-slate-950/60 p-4 text-slate-400">
            Colonize at least one additional planet (via Colony Ship + Astrophysics) to schedule
            inter-colony supply convoys.
          </div>
        ) : (
          <form onSubmit={createRoute} className="grid gap-2 sm:grid-cols-5">
            <select
              value={originId}
              onChange={(e) => setOriginId(Number(e.target.value))}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
            >
              {state.planets.map((p) => (
                <option key={p.id} value={p.id}>
                  From: {p.name}
                </option>
              ))}
            </select>
            <select
              value={targetId}
              onChange={(e) => setTargetId(Number(e.target.value))}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
            >
              {state.planets.map((p) => (
                <option key={p.id} value={p.id}>
                  To: {p.name}
                </option>
              ))}
            </select>
            <select
              value={intervalMin}
              onChange={(e) => setIntervalMin(Number(e.target.value))}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
            >
              <option value={5}>Every 5 min</option>
              <option value={15}>Every 15 min</option>
              <option value={30}>Every 30 min</option>
              <option value={60}>Every 60 min</option>
            </select>
            <select
              value={reservePct}
              onChange={(e) => setReservePct(Number(e.target.value))}
              className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
            >
              <option value={0}>Keep 0% reserve</option>
              <option value={20}>Keep 20% reserve</option>
              <option value={50}>Keep 50% reserve</option>
            </select>
            <button
              type="submit"
              className="rounded-xl bg-emerald-600 px-4 py-2 font-semibold text-white hover:bg-emerald-500"
            >
              Add Convoy
            </button>
          </form>
        )}

        {routes.length > 0 && (
          <div className="space-y-2">
            {routes.map((r) => (
              <div
                key={r.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl bg-slate-950/75 px-3.5 py-2.5"
              >
                <div>
                  <span className="font-semibold text-white">{r.name}</span>
                  <span className="ml-2 text-slate-400">
                    Every {r.interval_minutes}m • Keep {r.reserve_pct}% •{' '}
                    {r.enabled === 1
                      ? `Next: ${new Date(r.next_run_at).toLocaleTimeString()}`
                      : 'Paused'}
                  </span>
                </div>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => runRouteNow(r.id)}
                    className="rounded-lg bg-cyan-500/20 px-2.5 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/30"
                  >
                    Run Now
                  </button>
                  <button
                    type="button"
                    onClick={() => toggleRoute(r.id)}
                    className="rounded-lg bg-slate-800 p-1.5 text-slate-300 hover:bg-slate-700"
                    title={r.enabled === 1 ? 'Pause Route' : 'Resume Route'}
                  >
                    {r.enabled === 1 ? <Pause className="h-3.5 w-3.5" /> : <Play className="h-3.5 w-3.5" />}
                  </button>
                  <button
                    type="button"
                    onClick={() => deleteRoute(r.id)}
                    className="rounded-lg p-1.5 text-slate-500 hover:bg-rose-500/20 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}

export function SimulatorView({ state }: { state: GameStateData }) {
  const { simPrefill, setSimPrefill } = useGameStore();
  const [atkUnits, setAtkUnits] = useState<UnitCounts>({ light_fighter: 25, cruiser: 8 });
  const [defUnits, setDefUnits] = useState<UnitCounts>(
    simPrefill?.defenderUnits ?? { rocket_launcher: 20, light_laser: 10 },
  );
  const [atkTech, setAtkTech] = useState({
    w: state.user.techs.weapon_technology ?? 0,
    s: state.user.techs.shielding_technology ?? 0,
    a: state.user.techs.armor_technology ?? 0,
  });
  const [defTech, setDefTech] = useState({
    w: simPrefill?.defenderTechs?.weapon_technology ?? 2,
    s: simPrefill?.defenderTechs?.shielding_technology ?? 2,
    a: simPrefill?.defenderTechs?.armor_technology ?? 2,
  });
  const [result, setResult] = useState<SimulationBatchResult | null>(null);
  const [running, setRunning] = useState(false);

  useEffect(() => {
    if (simPrefill) {
      setDefUnits(simPrefill.defenderUnits);
      if (simPrefill.defenderTechs) {
        setDefTech({
          w: simPrefill.defenderTechs.weapon_technology ?? 0,
          s: simPrefill.defenderTechs.shielding_technology ?? 0,
          a: simPrefill.defenderTechs.armor_technology ?? 0,
        });
      }
      setSimPrefill(null);
    }
  }, [simPrefill, setSimPrefill]);

  const combatShips = getObjectsByCategory('ship').filter((s) => s.id !== 'solar_satellite');
  const defenses = getObjectsByCategory('defense');

  async function runSim() {
    setRunning(true);
    try {
      const res = await apiFetch<SimulationBatchResult>('/api/simulator', {
        method: 'POST',
        body: {
          attacker: {
            units: atkUnits,
            weaponsTech: atkTech.w,
            shieldingTech: atkTech.s,
            armourTech: atkTech.a,
          },
          defender: {
            units: defUnits,
            weaponsTech: defTech.w,
            shieldingTech: defTech.s,
            armourTech: defTech.a,
          },
          defenderResources: { metal: 50000, crystal: 30000, deuterium: 10000 },
          iterations: 30,
        },
      });
      setResult(res);
    } finally {
      setRunning(false);
    }
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-2">
        <div className="rounded-2xl border border-cyan-500/20 bg-slate-900/75 p-4">
          <h3 className="mb-3 text-sm font-semibold text-cyan-300">Attacker Fleet</h3>
          <div className="mb-3 grid grid-cols-3 gap-2 text-xs">
            {(['w', 's', 'a'] as const).map((k) => (
              <label key={k} className="block">
                <span className="text-slate-400">
                  {k === 'w' ? 'Weapons' : k === 's' ? 'Shields' : 'Armour'}
                </span>
                <input
                  type="number"
                  min={0}
                  value={atkTech[k]}
                  onChange={(e) => setAtkTech({ ...atkTech, [k]: Number(e.target.value) || 0 })}
                  className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono"
                />
              </label>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            {combatShips.map((s) => (
              <label key={s.id} className="flex items-center justify-between gap-2">
                <span className="truncate text-slate-300">{s.name}</span>
                <input
                  type="number"
                  min={0}
                  value={atkUnits[s.id] ?? ''}
                  placeholder="0"
                  onChange={(e) =>
                    setAtkUnits({ ...atkUnits, [s.id]: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-16 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-white"
                />
              </label>
            ))}
          </div>
        </div>

        <div className="rounded-2xl border border-rose-500/20 bg-slate-900/75 p-4">
          <h3 className="mb-3 text-sm font-semibold text-rose-300">Defender Fleet & Defenses</h3>
          <div className="mb-3 grid grid-cols-3 gap-2 text-xs">
            {(['w', 's', 'a'] as const).map((k) => (
              <label key={k} className="block">
                <span className="text-slate-400">
                  {k === 'w' ? 'Weapons' : k === 's' ? 'Shields' : 'Armour'}
                </span>
                <input
                  type="number"
                  min={0}
                  value={defTech[k]}
                  onChange={(e) => setDefTech({ ...defTech, [k]: Number(e.target.value) || 0 })}
                  className="mt-1 w-full rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono"
                />
              </label>
            ))}
          </div>
          <div className="grid grid-cols-2 gap-2 text-xs">
            {[...combatShips.slice(0, 6), ...defenses].map((u) => (
              <label key={u.id} className="flex items-center justify-between gap-2">
                <span className="truncate text-slate-300">{u.name}</span>
                <input
                  type="number"
                  min={0}
                  value={defUnits[u.id] ?? ''}
                  placeholder="0"
                  onChange={(e) =>
                    setDefUnits({ ...defUnits, [u.id]: Math.max(0, Number(e.target.value) || 0) })
                  }
                  className="w-16 rounded border border-slate-700 bg-slate-950 px-2 py-1 font-mono text-white"
                />
              </label>
            ))}
          </div>
        </div>
      </div>

      <button
        type="button"
        disabled={running}
        onClick={runSim}
        className="flex items-center gap-2 rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-500 px-6 py-2.5 text-sm font-semibold text-white hover:from-cyan-400 hover:to-indigo-400"
      >
        <Swords className="h-4 w-4" />
        {running ? 'Simulating 30 Battles...' : 'Run 30× Monte Carlo Battle Simulation'}
      </button>

      {result && (
        <div className="space-y-4">
          <div className="grid gap-4 rounded-2xl border border-slate-800 bg-slate-900/80 p-5 sm:grid-cols-4">
            <div>
              <div className="text-xs text-slate-400">Win / Draw / Loss</div>
              <div className="mt-1 font-mono text-sm font-bold">
                <span className="text-emerald-300">{Math.round(result.attackerWinRate * 100)}%</span> /{' '}
                <span className="text-amber-300">{Math.round(result.drawRate * 100)}%</span> /{' '}
                <span className="text-rose-300">{Math.round(result.defenderWinRate * 100)}%</span>
              </div>
              <div className="mt-1 text-[11px] text-slate-500">Avg rounds: {result.avgRounds}</div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Avg Attacker Losses</div>
              <div className="mt-1 font-mono text-xs text-rose-300">
                {fmtNum(result.avgAttackerLosses.metal)} M / {fmtNum(result.avgAttackerLosses.crystal)}{' '}
                C
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Avg Defender Losses</div>
              <div className="mt-1 font-mono text-xs text-emerald-300">
                {fmtNum(result.avgDefenderLosses.metal)} M / {fmtNum(result.avgDefenderLosses.crystal)}{' '}
                C
              </div>
            </div>
            <div>
              <div className="text-xs text-slate-400">Avg Debris Field</div>
              <div className="mt-1 font-mono text-xs text-amber-300">
                {fmtNum(result.avgDebris.metal)} M / {fmtNum(result.avgDebris.crystal)} C
              </div>
            </div>
          </div>

          <BattleReportCard
            battle={result.sampleBattle}
            attackerLabel="Simulated Attacker"
            defenderLabel="Simulated Defender"
          />
        </div>
      )}
    </div>
  );
}
