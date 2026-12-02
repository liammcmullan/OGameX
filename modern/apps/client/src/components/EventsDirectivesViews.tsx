import { useEffect, useState } from 'react';
import {
  ARTIFACT_BREAKTHROUGHS,
  GAME_OBJECTS_BY_ID,
  PRECURSOR_SINGULARITY_DEF,
  getBreakthroughCost,
  getCoreBreakthroughProgress,
  isCoreBreakthroughsMaxed,
  type ArtifactBreakthroughs,
  type UnitCounts,
} from '@ogamex/game-core';
import {
  Atom,
  Award,
  CheckCircle2,
  Clock,
  Crosshair,
  Crown,
  Flame,
  Gem,
  Lock,
  Medal,
  Recycle,
  Skull,
  Sparkles,
  Sun,
  Zap,
} from 'lucide-react';
import { apiFetch } from '../api';
import {
  useGameStore,
  type GalacticEventData,
  type GameStateData,
  type PlanetData,
} from '../store';
import { fmtDuration, fmtNum } from './format';

const COMBAT_SHIP_IDS = [
  'light_fighter',
  'heavy_fighter',
  'cruiser',
  'battleship',
  'battlecruiser',
  'bomber',
  'destroyer',
  'deathstar',
];

function EventEmblem({ type }: { type: GalacticEventData['eventType'] }) {
  if (type === 'pirate_boss') {
    return (
      <svg viewBox="0 0 64 64" className="h-12 w-12 shrink-0 rounded-xl border border-rose-500/40 bg-slate-950/90 p-1.5 shadow-lg shadow-rose-950/60">
        <circle cx="32" cy="32" r="24" fill="none" stroke="rgba(244,63,94,0.35)" strokeDasharray="4 3" />
        <path d="M32 8 L46 28 L56 38 L42 42 L38 54 L32 46 L26 54 L22 42 L8 38 L18 28 Z" fill="rgba(244,63,94,0.85)" stroke="#fda4af" strokeWidth="1.5" />
        <circle cx="32" cy="30" r="4" fill="#fef08a" />
      </svg>
    );
  }
  if (type === 'gold_rush') {
    return (
      <svg viewBox="0 0 64 64" className="h-12 w-12 shrink-0 rounded-xl border border-amber-500/40 bg-slate-950/90 p-1.5 shadow-lg shadow-amber-950/60">
        <path d="M12 50 L36 26" stroke="rgba(251,191,36,0.45)" strokeWidth="6" strokeLinecap="round" />
        <polygon points="40,12 52,24 46,38 30,36 26,20" fill="#f59e0b" stroke="#fde68a" strokeWidth="1.5" />
        <circle cx="20" cy="46" r="3" fill="#fcd34d" />
        <circle cx="50" cy="46" r="2.5" fill="#fef08a" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 64" className="h-12 w-12 shrink-0 rounded-xl border border-cyan-500/40 bg-slate-950/90 p-1.5 shadow-lg shadow-cyan-950/60">
      <circle cx="32" cy="32" r="14" fill="#38bdf8" opacity="0.9" />
      <circle cx="32" cy="32" r="21" fill="none" stroke="#67e8f9" strokeWidth="2" strokeDasharray="6 4" opacity="0.7" />
      <path d="M32 6 V13 M32 51 V58 M6 32 H13 M51 32 H58 M13 13 L18 18 M46 46 L51 51 M51 13 L46 18 M18 46 L13 51" stroke="#fde047" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

export function GalacticEventsView({
  planet,
  now,
}: {
  state: GameStateData;
  planet: PlanetData;
  now: number;
}) {
  const { setFleetPrefill, setActiveTab, pushToast, refreshState } = useGameStore();
  const [events, setEvents] = useState<GalacticEventData[]>([]);
  const [selectedShips, setSelectedShips] = useState<UnitCounts>({});
  const [busyId, setBusyId] = useState<number | null>(null);

  async function loadEvents() {
    try {
      const list = await apiFetch<GalacticEventData[]>('/api/events');
      setEvents(list);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadEvents();
  }, []);

  const activeEvents = events.filter((e) => e.status === 'active' && e.expiresAt > now);
  const pastEvents = events.filter((e) => e.status !== 'active' || e.expiresAt <= now);

  function selectAllCombat() {
    const next: UnitCounts = {};
    for (const id of COMBAT_SHIP_IDS) {
      if ((planet.ships[id] ?? 0) > 0) next[id] = planet.ships[id];
    }
    setSelectedShips(next);
  }

  async function engageBoss(eventId: number) {
    setBusyId(eventId);
    try {
      const res = await apiFetch<{ won: boolean; summary: string }>(`/api/events/${eventId}/engage`, {
        method: 'POST',
        body: { planetId: planet.id, ships: selectedShips },
      });
      pushToast(res.summary, res.won ? 'success' : 'info');
      setSelectedShips({});
      await Promise.all([refreshState(), loadEvents()]);
    } catch (err) {
      pushToast((err as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-amber-500/30 bg-gradient-to-br from-slate-900/90 via-slate-900/80 to-amber-950/30 p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-white">
              <Flame className="h-5 w-5 text-amber-400" /> Dynamic Galactic Events
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Timed sector anomalies, Asteroid Gold Rushes, Solar Flares, and Pirate Dreadnought raids.
              Events spawn automatically across the universe and broadcast to Galactic News.
            </p>
          </div>
          <span className="rounded-full bg-amber-500/15 px-3 py-1 font-mono text-xs text-amber-200 ring-1 ring-amber-500/30">
            {activeEvents.length} Active Now
          </span>
        </div>
      </div>

      {activeEvents.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-8 text-center text-xs text-slate-400">
          Deep-space sensors are scanning the sector. A new Galactic Event will materialize shortly.
        </div>
      ) : (
        <div className="space-y-4">
          {activeEvents.map((ev) => {
            const remSec = Math.max(0, Math.floor((ev.expiresAt - now) / 1000));
            const isBoss = ev.eventType === 'pirate_boss';
            const isGold = ev.eventType === 'gold_rush';
            const isFlare = ev.eventType === 'solar_flare';

            return (
              <div
                key={ev.id}
                className={`rounded-2xl border p-5 ${isBoss
                  ? 'border-rose-500/40 bg-rose-950/20'
                  : isGold
                    ? 'border-amber-500/40 bg-amber-950/20'
                    : 'border-cyan-500/40 bg-cyan-950/20'
                  }`}
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div className="flex items-start gap-3">
                    <EventEmblem type={ev.eventType} />
                    <div className="space-y-1">
                      <div className="flex items-center gap-2">
                        {isBoss && <Skull className="h-4 w-4 text-rose-400" />}
                        {isGold && <Gem className="h-4 w-4 text-amber-400" />}
                        {isFlare && <Sun className="h-4 w-4 text-cyan-300" />}
                        <h3 className="text-sm font-bold text-white">{ev.title}</h3>
                        {!isFlare && (
                          <span className="rounded bg-slate-950/80 px-2 py-0.5 font-mono text-[11px] text-cyan-300">
                            [{ev.galaxy}:{ev.system}:{ev.position}]
                          </span>
                        )}
                      </div>
                      <p className="text-xs text-slate-300">{ev.description}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 rounded-xl bg-slate-950/70 px-3 py-1.5 font-mono text-xs text-amber-300">
                    <Clock className="h-3.5 w-3.5" /> {fmtDuration(remSec)} left
                  </div>
                </div>

                {isGold && (
                  <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-amber-500/20 bg-slate-950/60 p-3 text-xs">
                    <div className="text-amber-200">
                      Floating Debris: <strong>{fmtNum(ev.rewardMetal)} M</strong> /{' '}
                      <strong>{fmtNum(ev.rewardCrystal)} C</strong>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setFleetPrefill({
                          target: { galaxy: ev.galaxy, system: ev.system, position: ev.position },
                          missionType: 'recycle',
                        });
                        setActiveTab('fleet');
                      }}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/20 px-3.5 py-1.5 font-semibold text-amber-200 ring-1 ring-amber-500/40 hover:bg-amber-500/30"
                    >
                      <Recycle className="h-3.5 w-3.5" /> Dispatch Recyclers
                    </button>
                  </div>
                )}

                {isFlare && (
                  <div className="mt-4 rounded-xl border border-cyan-500/20 bg-slate-950/60 p-3 text-xs text-cyan-200">
                    ⚡ Active Universe Buff: <strong>+35% Economy Production</strong> automatically
                    applied to all Metal Mines, Crystal Mines, and Deuterium Synthesizers!
                  </div>
                )}

                {isBoss && (
                  <div className="mt-4 space-y-3 rounded-xl border border-rose-500/25 bg-slate-950/70 p-4 text-xs">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-[11px] font-semibold uppercase tracking-wider text-rose-300">
                          Remaining Pirate Armada
                        </div>
                        <div className="mt-1 flex flex-wrap gap-2">
                          {Object.entries(ev.bossShips)
                            .filter(([, cnt]) => cnt > 0)
                            .map(([id, cnt]) => (
                              <span
                                key={id}
                                className="rounded-lg bg-rose-500/15 px-2 py-0.5 font-mono text-[11px] text-rose-200"
                              >
                                {GAME_OBJECTS_BY_ID[id]?.name ?? id}: {cnt}
                              </span>
                            ))}
                        </div>
                      </div>
                      <div className="text-right">
                        <div className="text-[11px] text-slate-400">Victory Bounty</div>
                        <div className="font-mono font-semibold text-indigo-300">
                          +{fmtNum(ev.rewardDm)} DM &bull; {fmtNum(ev.rewardMetal)}M / {fmtNum(ev.rewardCrystal)}C
                        </div>
                      </div>
                    </div>

                    <div className="border-t border-slate-800 pt-3">
                      <div className="mb-2 flex items-center justify-between">
                        <span className="text-slate-300">
                          Launch Strike Fleet from <strong className="text-cyan-300">{planet.name}</strong>:
                        </span>
                        <button
                          type="button"
                          onClick={selectAllCombat}
                          className="rounded-lg bg-slate-800 px-2.5 py-1 text-[11px] text-cyan-300 hover:bg-slate-700"
                        >
                          Select All Combat Ships
                        </button>
                      </div>
                      <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                        {COMBAT_SHIP_IDS.map((id) => {
                          const avail = planet.ships[id] ?? 0;
                          if (avail <= 0) return null;
                          return (
                            <label
                              key={id}
                              className="flex items-center justify-between rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1.5"
                            >
                              <span className="truncate text-[11px] text-slate-300">
                                {GAME_OBJECTS_BY_ID[id]?.name ?? id}{' '}
                                <span className="text-slate-500">({avail})</span>
                              </span>
                              <input
                                type="number"
                                min={0}
                                max={avail}
                                value={selectedShips[id] ?? 0}
                                onChange={(e) =>
                                  setSelectedShips((prev) => ({
                                    ...prev,
                                    [id]: Math.max(0, Math.min(avail, Number(e.target.value) || 0)),
                                  }))
                                }
                                className="w-16 rounded border border-slate-700 bg-slate-950 px-1.5 py-0.5 text-right font-mono text-xs text-white"
                              />
                            </label>
                          );
                        })}
                      </div>
                      {COMBAT_SHIP_IDS.every((id) => (planet.ships[id] ?? 0) <= 0) && (
                        <p className="text-[11px] text-slate-500">
                          No combat ships stationed on {planet.name}. Build fighters or cruisers in the Shipyard!
                        </p>
                      )}
                      <div className="mt-3 flex justify-end">
                        <button
                          type="button"
                          disabled={busyId === ev.id}
                          onClick={() => engageBoss(ev.id)}
                          className="inline-flex items-center gap-1.5 rounded-xl bg-rose-600 px-4 py-2 font-semibold text-white hover:bg-rose-500 disabled:opacity-50"
                        >
                          <Crosshair className="h-4 w-4" />
                          {busyId === ev.id ? 'Engaging...' : 'Engage Pirate Boss'}
                        </button>
                      </div>
                    </div>
                  </div>
                )}
              </div>
            );
          })}
        </div>
      )}

      {pastEvents.length > 0 && (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-4">
          <h3 className="mb-3 text-xs font-semibold uppercase tracking-wider text-slate-400">
            Recent Sector Event Log
          </h3>
          <div className="space-y-2 text-xs">
            {pastEvents.slice(0, 8).map((ev) => (
              <div
                key={ev.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-slate-800/80 bg-slate-950/60 px-3 py-2"
              >
                <div className="text-slate-300">{ev.title}</div>
                <div className="flex items-center gap-2 text-[11px]">
                  {ev.winnerUsername && (
                    <span className="rounded bg-emerald-500/15 px-2 py-0.5 text-emerald-300">
                      Won by {ev.winnerUsername}
                    </span>
                  )}
                  <span className="text-slate-500 uppercase">{ev.status}</span>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
    </div>
  );
}

interface DirectiveItem {
  id: string;
  name: string;
  description: string;
  category: 'economy' | 'military' | 'exploration' | 'command';
  target: number;
  progress: number;
  completed: boolean;
  claimed: boolean;
  rewardDm: number;
  titleReward: string;
}

export function DirectivesView() {
  const { pushToast, refreshState } = useGameStore();
  const [directives, setDirectives] = useState<DirectiveItem[]>([]);
  const [activeTitle, setActiveTitle] = useState('');
  const [unlockedTitles, setUnlockedTitles] = useState<string[]>([]);
  const [busyId, setBusyId] = useState<string | null>(null);

  async function loadDirectives() {
    try {
      const res = await apiFetch<{
        activeTitle: string;
        unlockedTitles: string[];
        directives: DirectiveItem[];
      }>('/api/directives');
      setDirectives(res.directives);
      setActiveTitle(res.activeTitle);
      setUnlockedTitles(res.unlockedTitles);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadDirectives();
  }, []);

  async function claim(id: string) {
    setBusyId(id);
    try {
      const res = await apiFetch<{ rewardDm: number; titleReward: string }>(
        `/api/directives/${id}/claim`,
        { method: 'POST' },
      );
      pushToast(
        `Claimed +${fmtNum(res.rewardDm)} DM & unlocked title "${res.titleReward}"!`,
        'success',
      );
      await Promise.all([loadDirectives(), refreshState()]);
    } catch (err) {
      pushToast((err as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function equipTitle(title: string) {
    try {
      await apiFetch('/api/profile/title', { method: 'POST', body: { title } });
      setActiveTitle(title);
      pushToast(title ? `Equipped title "${title}"!` : 'Cleared active title.', 'success');
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  const claimedCount = directives.filter((d) => d.claimed).length;

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-indigo-500/30 bg-gradient-to-br from-slate-900/90 via-slate-900/80 to-indigo-950/35 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-white">
              <Medal className="h-5 w-5 text-indigo-300" /> Imperial Directives &amp; Commander Titles
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Complete strategic milestones to earn Dark Matter bounties and unlock prestigious Commander Titles.
            </p>
          </div>
          <div className="rounded-xl border border-indigo-500/30 bg-slate-950/70 px-3.5 py-2 text-xs">
            <div className="text-[10px] uppercase text-slate-400">Completed Directives</div>
            <div className="font-mono text-sm font-bold text-indigo-300">
              {claimedCount} / {directives.length}
            </div>
          </div>
        </div>

        {/* Title Selector */}
        <div className="mt-4 flex flex-wrap items-center gap-2 border-t border-slate-800/80 pt-3 text-xs">
          <span className="flex items-center gap-1.5 text-slate-400">
            <Award className="h-4 w-4 text-amber-300" /> Active Title:
          </span>
          <button
            type="button"
            onClick={() => equipTitle('')}
            className={`rounded-lg px-2.5 py-1 text-[11px] ${activeTitle === ''
              ? 'bg-cyan-500/20 font-semibold text-cyan-200 ring-1 ring-cyan-500/40'
              : 'bg-slate-800 text-slate-400 hover:text-white'
              }`}
          >
            None
          </button>
          {unlockedTitles.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => equipTitle(t)}
              className={`rounded-lg px-2.5 py-1 text-[11px] ${activeTitle === t
                ? 'bg-amber-500/20 font-semibold text-amber-200 ring-1 ring-amber-500/40'
                : 'bg-slate-800 text-slate-300 hover:bg-slate-700'
                }`}
            >
              {t}
            </button>
          ))}
          {unlockedTitles.length === 0 && (
            <span className="text-[11px] text-slate-500">
              Claim any directive below to unlock your first title.
            </span>
          )}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        {directives.map((d) => {
          const pct = Math.min(100, Math.round((d.progress / Math.max(1, d.target)) * 100));
          return (
            <div
              key={d.id}
              className={`rounded-2xl border p-4 ${d.claimed
                ? 'border-emerald-500/30 bg-emerald-950/15'
                : d.completed
                  ? 'border-amber-500/40 bg-amber-950/20'
                  : 'border-slate-800 bg-slate-900/75'
                }`}
            >
              <div className="flex items-start justify-between gap-2">
                <div>
                  <div className="flex items-center gap-2">
                    <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-slate-400">
                      {d.category}
                    </span>
                    <h3 className="text-sm font-semibold text-white">{d.name}</h3>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">{d.description}</p>
                </div>
                <div className="shrink-0 text-right">
                  <div className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 px-2 py-0.5 font-mono text-[11px] text-indigo-200">
                    <Sparkles className="h-3 w-3" /> +{fmtNum(d.rewardDm)} DM
                  </div>
                  <div className="mt-1 text-[10px] text-amber-300">Title: {d.titleReward}</div>
                </div>
              </div>

              <div className="mt-3">
                <div className="mb-1 flex justify-between font-mono text-[11px] text-slate-400">
                  <span>
                    Progress: {fmtNum(Math.min(d.progress, d.target))} / {fmtNum(d.target)}
                  </span>
                  <span>{pct}%</span>
                </div>
                <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                  <div
                    className={`h-full transition-all ${d.claimed ? 'bg-emerald-400' : d.completed ? 'bg-amber-400' : 'bg-cyan-400'
                      }`}
                    style={{ width: `${pct}%` }}
                  />
                </div>
              </div>

              <div className="mt-3 flex justify-end">
                {d.claimed ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-300">
                    <CheckCircle2 className="h-4 w-4" /> Claimed
                  </span>
                ) : d.completed ? (
                  <button
                    type="button"
                    disabled={busyId === d.id}
                    onClick={() => claim(d.id)}
                    className="rounded-xl bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:opacity-50"
                  >
                    {busyId === d.id ? 'Claiming...' : 'Claim Reward'}
                  </button>
                ) : (
                  <span className="text-[11px] text-slate-500">In Progress</span>
                )}
              </div>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function ArtifactLabView({
  state,
  planet,
  now,
}: {
  state: GameStateData;
  planet: PlanetData;
  now: number;
}) {
  const { pushToast, refreshState } = useGameStore();
  const [busyId, setBusyId] = useState<string | null>(null);
  const artifacts = state.user.artifacts ?? 0;
  const breakthroughs: ArtifactBreakthroughs = state.user.breakthroughs ?? {};
  const coreProgress = getCoreBreakthroughProgress(breakthroughs);
  const ascended = state.user.ascended ?? isCoreBreakthroughsMaxed(breakthroughs);
  const overdriveUntil = state.user.artifactOverdriveUntil ?? 0;
  const overdriveLeftSec = Math.max(0, Math.ceil((overdriveUntil - now) / 1000));
  const overdriveActive = overdriveLeftSec > 0;
  const singLvl = breakthroughs.precursor_singularity ?? 0;
  const singMaxed = singLvl >= PRECURSOR_SINGULARITY_DEF.maxLevel;
  const singCost = getBreakthroughCost(PRECURSOR_SINGULARITY_DEF, singLvl);

  async function unlock(breakthroughId: keyof ArtifactBreakthroughs) {
    setBusyId(breakthroughId);
    try {
      const res = await apiFetch<{ level: number; ascensionTriggered?: boolean }>(
        '/api/artifacts/breakthrough',
        {
          method: 'POST',
          body: { breakthroughId },
        },
      );
      if (res.ascensionTriggered) {
        pushToast(
          'PRECURSOR ASCENSION ACHIEVED! +5,000 DM, +10% Empire Yield & Combat, Title "Precursor Ascendant", and Secret Capstone unlocked!',
          'success',
        );
      } else {
        pushToast(`Breakthrough upgraded to Lv.${res.level}!`, 'success');
      }
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function activateOverdrive() {
    setBusyId('overdrive');
    try {
      await apiFetch('/api/artifacts/overdrive', { method: 'POST' });
      pushToast('Empire Overdrive ignited! +25% Resource Production & Research Speed for +24h!', 'success');
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  }

  async function transmuteArtifact() {
    setBusyId('transmute');
    try {
      const res = await apiFetch<{ dmGain: number; solarisGain: number; xpGain: number; planetName: string }>(
        '/api/artifacts/transmute',
        { method: 'POST', body: { planetId: planet.id } },
      );
      pushToast(
        `Transmuted 1 Artifact → +${fmtNum(res.dmGain)} DM, +${fmtNum(res.solarisGain)} Solaris on ${res.planetName}, and +${res.xpGain} Flagship XP!`,
        'success',
      );
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    } finally {
      setBusyId(null);
    }
  }

  const ascensionPct = Math.round((coreProgress.current / Math.max(1, coreProgress.total)) * 100);

  return (
    <div className="space-y-6">
      <div className="hud-card rounded-2xl border border-fuchsia-500/35 bg-gradient-to-br from-slate-900/90 via-slate-900/80 to-fuchsia-950/35 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-white">
              <Atom className="h-5 w-5 text-fuchsia-400" /> Ancient Artifact Lab
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Ancient Artifacts cannot be mined — recover them from Deep-Space Expeditions (Slot 16),
              Pirate Boss victories (+3), Daily Contracts, and Imperial Directives (+1) to unlock permanent empire breakthroughs.
            </p>
          </div>
          <div className="rounded-xl border border-fuchsia-500/40 bg-slate-950/80 px-4 py-2 text-center">
            <div className="text-[10px] uppercase text-slate-400">Available Artifacts</div>
            <div className="font-mono text-lg font-bold text-fuchsia-300">{fmtNum(artifacts)}</div>
          </div>
        </div>
      </div>

      {/* Precursor Ascension Capstone Banner */}
      <div
        className={`relative overflow-hidden rounded-2xl border p-5 backdrop-blur-sm ${
          ascended
            ? 'border-amber-400/55 bg-gradient-to-r from-amber-950/45 via-fuchsia-950/40 to-slate-900/90 shadow-lg shadow-amber-950/30'
            : 'border-amber-500/25 bg-gradient-to-r from-slate-900/90 via-slate-900/80 to-amber-950/20'
        }`}
      >
        <div className="flex flex-col gap-4 sm:flex-row sm:items-center">
          <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl border border-amber-400/45 bg-slate-950 shadow-lg shadow-amber-950/40">
            <img
              src="/assets/objects/precursor_ascension.webp"
              alt="Precursor Ascension"
              className={`h-full w-full object-cover ${ascended ? '' : 'opacity-70 saturate-50'}`}
            />
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Crown className="h-4 w-4 text-amber-300" />
              <h3 className="text-sm font-bold text-white">
                Precursor Ascension Capstone
              </h3>
              <span
                className={`rounded-full px-2.5 py-0.5 font-mono text-[10px] font-bold uppercase ${
                  ascended
                    ? 'bg-amber-400/20 text-amber-200 ring-1 ring-amber-400/50'
                    : 'bg-slate-800 text-slate-300'
                }`}
              >
                {ascended ? 'Ascended · 25/25 Active' : `${coreProgress.current} / ${coreProgress.total} Core Levels`}
              </span>
            </div>
            <p className="mt-1 text-xs text-slate-300">
              {ascended
                ? 'Your empire has transcended! Permanent +10% All-Resource Yield, +1 effective Fleet Combat level, "Precursor Ascendant" Title, Precursor Singularity capstone, and the Artifact Overcharge Chamber are active.'
                : 'Max all 5 core breakthroughs to Lv.5 (25/25) to trigger Precursor Ascension: +5,000 Dark Matter, permanent +10% All-Yield & Fleet Combat synergy, "Precursor Ascendant" Title, the secret Precursor Singularity capstone, and Artifact Overcharge/Transmutation.'}
            </p>
            <div className="mt-3 flex items-center gap-3">
              <div className="h-2 flex-1 overflow-hidden rounded-full bg-slate-800">
                <div
                  className={`h-full transition-all ${
                    ascended
                      ? 'bg-gradient-to-r from-amber-400 via-fuchsia-400 to-amber-300'
                      : 'bg-gradient-to-r from-fuchsia-500 to-amber-400'
                  }`}
                  style={{ width: `${ascensionPct}%` }}
                />
              </div>
              <span className="font-mono text-xs font-bold text-amber-300">{ascensionPct}%</span>
            </div>
          </div>
        </div>
      </div>

      {/* 5 Core Breakthroughs */}
      <div className="grid gap-4 md:grid-cols-2">
        {ARTIFACT_BREAKTHROUGHS.map((b) => {
          const lvl = breakthroughs[b.id] ?? 0;
          const maxed = lvl >= b.maxLevel;
          const cost = getBreakthroughCost(b, lvl);
          const canAfford = artifacts >= cost;

          return (
            <div
              key={b.id}
              className="group flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/80 p-4 backdrop-blur-sm transition hover:border-fuchsia-500/40"
            >
              <div>
                <div className="flex items-start gap-3.5">
                  <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-fuchsia-500/35 bg-slate-950 shadow-lg shadow-fuchsia-950/40">
                    <img
                      src={`/assets/objects/artifact_${b.id}.webp`}
                      alt={b.name}
                      loading="lazy"
                      className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                    />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-sm font-bold text-white">{b.name}</h3>
                      <span className="shrink-0 rounded-lg bg-fuchsia-500/15 px-2 py-0.5 font-mono text-xs font-semibold text-fuchsia-300">
                        Lv.{lvl} / {b.maxLevel}
                      </span>
                    </div>
                    <p className="mt-1 text-xs leading-relaxed text-slate-400">{b.description}</p>
                  </div>
                </div>
                <div className="mt-3 flex gap-1.5">
                  {Array.from({ length: b.maxLevel }, (_, i) => (
                    <span
                      key={i}
                      className={`h-1.5 flex-1 rounded-full ${
                        i < lvl ? 'bg-fuchsia-400' : 'bg-slate-800'
                      }`}
                    />
                  ))}
                </div>
              </div>

              <div className="mt-4 flex items-center justify-between">
                <span className="font-mono text-xs text-fuchsia-200">
                  {maxed ? 'MAX LEVEL' : `Cost: ${cost} Artifacts`}
                </span>
                {!maxed && (
                  <button
                    type="button"
                    disabled={!canAfford || busyId === b.id}
                    onClick={() => unlock(b.id)}
                    className="rounded-xl bg-fuchsia-600 px-3.5 py-1.5 text-xs font-semibold text-white hover:bg-fuchsia-500 disabled:bg-slate-800 disabled:text-slate-500"
                  >
                    {busyId === b.id ? 'Synthesizing...' : lvl === 0 ? 'Unlock Lv.1' : `Upgrade Lv.${lvl + 1}`}
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {/* Secret 6th Breakthrough: Precursor Singularity */}
        <div
          className={`group flex flex-col justify-between rounded-2xl border p-4 backdrop-blur-sm transition ${
            ascended
              ? 'border-amber-400/50 bg-gradient-to-br from-slate-900/90 via-fuchsia-950/30 to-amber-950/30 hover:border-amber-300/70'
              : 'border-slate-800/90 bg-slate-950/75 opacity-85'
          }`}
        >
          <div>
            <div className="flex items-start gap-3.5">
              <div className="relative h-16 w-16 shrink-0 overflow-hidden rounded-xl border border-amber-400/40 bg-slate-950 shadow-lg shadow-amber-950/40">
                <img
                  src="/assets/objects/artifact_precursor_singularity.webp"
                  alt={PRECURSOR_SINGULARITY_DEF.name}
                  loading="lazy"
                  className={`h-full w-full object-cover transition duration-300 ${
                    ascended ? 'group-hover:scale-105' : 'blur-[1px] grayscale opacity-55'
                  }`}
                />
                {!ascended && (
                  <span className="absolute inset-0 flex items-center justify-center bg-slate-950/45">
                    <Lock className="h-5 w-5 text-amber-300" />
                  </span>
                )}
              </div>
              <div className="min-w-0 flex-1">
                <div className="flex items-center justify-between gap-2">
                  <h3 className="flex items-center gap-1.5 text-sm font-bold text-amber-200">
                    {PRECURSOR_SINGULARITY_DEF.name}
                  </h3>
                  <span className="shrink-0 rounded-lg bg-amber-500/15 px-2 py-0.5 font-mono text-xs font-semibold text-amber-300">
                    {ascended ? `Lv.${singLvl} / ${PRECURSOR_SINGULARITY_DEF.maxLevel}` : 'SECRET'}
                  </span>
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-400">
                  {PRECURSOR_SINGULARITY_DEF.description}
                </p>
              </div>
            </div>
            <div className="mt-3 flex gap-1.5">
              {Array.from({ length: PRECURSOR_SINGULARITY_DEF.maxLevel }, (_, i) => (
                <span
                  key={i}
                  className={`h-1.5 flex-1 rounded-full ${
                    i < singLvl ? 'bg-amber-400' : 'bg-slate-800'
                  }`}
                />
              ))}
            </div>
          </div>

          <div className="mt-4 flex items-center justify-between">
            <span className="font-mono text-xs text-amber-200">
              {!ascended
                ? 'Requires 25/25 Core Breakthroughs'
                : singMaxed
                  ? 'MAX SINGULARITY'
                  : `Cost: ${singCost} Artifacts`}
            </span>
            {ascended && !singMaxed && (
              <button
                type="button"
                disabled={artifacts < singCost || busyId === 'precursor_singularity'}
                onClick={() => unlock('precursor_singularity')}
                className="rounded-xl bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400 disabled:bg-slate-800 disabled:text-slate-500"
              >
                {busyId === 'precursor_singularity'
                  ? 'Igniting...'
                  : singLvl === 0
                    ? 'Unlock Lv.1'
                    : `Upgrade Lv.${singLvl + 1}`}
              </button>
            )}
          </div>
        </div>
      </div>

      {/* Artifact Overcharge & Transmutation Chamber (Endgame Artifact Sink) */}
      <div
        className={`rounded-2xl border p-5 backdrop-blur-sm ${
          ascended
            ? 'border-fuchsia-500/40 bg-gradient-to-br from-slate-900/90 via-fuchsia-950/25 to-slate-900/90'
            : 'border-slate-800 bg-slate-950/60 opacity-75'
        }`}
      >
        <div className="flex flex-col gap-4 md:flex-row md:items-center">
          <div className="relative h-20 w-20 shrink-0 overflow-hidden rounded-2xl border border-fuchsia-400/40 bg-slate-950">
            <img
              src="/assets/objects/artifact_overdrive.webp"
              alt="Artifact Overcharge Chamber"
              className={`h-full w-full object-cover ${ascended ? '' : 'grayscale opacity-55'}`}
            />
            {!ascended && (
              <span className="absolute inset-0 flex items-center justify-center bg-slate-950/45">
                <Lock className="h-5 w-5 text-fuchsia-300" />
              </span>
            )}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex flex-wrap items-center gap-2">
              <Zap className="h-4 w-4 text-fuchsia-300" />
              <h3 className="text-sm font-bold text-white">Artifact Overcharge &amp; Transmutation Chamber</h3>
              {overdriveActive && (
                <span className="inline-flex items-center gap-1 rounded-full bg-emerald-500/20 px-2.5 py-0.5 font-mono text-[11px] font-semibold text-emerald-300 ring-1 ring-emerald-500/40">
                  <Clock className="h-3 w-3" /> OVERDRIVE ACTIVE · {fmtDuration(overdriveLeftSec)}
                </span>
              )}
            </div>
            <p className="mt-1 text-xs text-slate-400">
              {ascended
                ? 'Channel surplus Ancient Artifacts into a 24h Empire Overdrive (+25% Resource Production & Research Speed, stackable to 72h) or transmute them directly into Dark Matter, Solaris Alloy, and Flagship XP.'
                : 'Unlocks upon achieving Precursor Ascension (25/25 Core Breakthroughs) so surplus Artifacts remain valuable forever.'}
            </p>
            <div className="mt-3 flex flex-wrap gap-3">
              <button
                type="button"
                disabled={!ascended || artifacts < 2 || busyId === 'overdrive'}
                onClick={activateOverdrive}
                className="inline-flex items-center gap-1.5 rounded-xl bg-fuchsia-600 px-3.5 py-2 text-xs font-semibold text-white hover:bg-fuchsia-500 disabled:bg-slate-800 disabled:text-slate-500"
              >
                <Zap className="h-3.5 w-3.5" />
                {busyId === 'overdrive'
                  ? 'Charging...'
                  : overdriveActive
                    ? 'Extend +24h Overdrive (2 Artifacts)'
                    : 'Activate 24h Overdrive (2 Artifacts)'}
              </button>
              <button
                type="button"
                disabled={!ascended || artifacts < 1 || busyId === 'transmute'}
                onClick={transmuteArtifact}
                className="inline-flex items-center gap-1.5 rounded-xl bg-amber-500/20 px-3.5 py-2 text-xs font-semibold text-amber-200 ring-1 ring-amber-400/40 hover:bg-amber-500/30 disabled:bg-slate-800 disabled:text-slate-500 disabled:ring-slate-700"
              >
                <Sparkles className="h-3.5 w-3.5" />
                {busyId === 'transmute'
                  ? 'Transmuting...'
                  : `Transmute 1 Artifact → +500 DM, +2.5K Solaris (${planet.name}), +150 Flagship XP`}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
