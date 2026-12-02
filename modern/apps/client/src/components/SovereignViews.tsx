import { useEffect, useState } from 'react';
import {
  Bot,
  CheckCircle2,
  Clock,
  Compass,
  Crown,
  Flame,
  Gift,
  Handshake,
  Landmark,
  Rocket,
  ScrollText,
  Sparkles,
  Swords,
} from 'lucide-react';
import { apiFetch } from '../api';
import { useGameStore, type GameStateData, type PlanetData } from '../store';
import { fmtDuration, fmtNum } from './format';

interface SovereignOverviewData {
  streak: number;
  contracts: {
    id: number;
    title: string;
    description: string;
    target: number;
    progress: number;
    reward_dm: number;
    reward_solaris: number;
    reward_artifacts: number;
    claimed: number;
  }[];
  anomalies: {
    id: number;
    title: string;
    prompt: string;
    choices: { id: string; label: string; risk: 'low' | 'medium' | 'high'; hint: string }[];
    status: 'pending' | 'resolved';
    outcomeText: string;
    createdAt: number;
  }[];
  anomalyScan: {
    scansUsedToday: number;
    scansRemainingToday: number;
    maxDailyScans: number;
    cooldownEndsAt: number;
    cooldownMs: number;
  };
  flagship: {
    name: string;
    level: number;
    xp: number;
    xpNeeded: number;
    maxSlots: number;
    modules: string[];
  };
  flagshipModules: { id: string; name: string; bonus: string }[];
  megastructures: {
    id: string;
    name: string;
    image: string;
    description: string;
    maxStage: number;
    stage: number;
    status: string;
    completesAt: number;
    nextCost: { metal: number; crystal: number; deuterium: number; solaris: number };
  }[];
  diplomacy: {
    botId: number;
    username: string;
    personality: string;
    score: number;
    reputation: number;
    stance: 'hostile' | 'neutral' | 'friendly' | 'pact';
    tributeAvailable: boolean;
  }[];
}

export function SovereignHubView({
  planet,
  now,
}: {
  state: GameStateData;
  planet: PlanetData;
  now: number;
}) {
  const { pushToast, refreshState } = useGameStore();
  const [subTab, setSubTab] = useState<'contracts' | 'flagship' | 'megastructures' | 'diplomacy'>('contracts');
  const [data, setData] = useState<SovereignOverviewData | null>(null);
  const [shipName, setShipName] = useState('');
  const [busy, setBusy] = useState(false);

  async function load() {
    try {
      const res = await apiFetch<SovereignOverviewData>('/api/sovereign/overview');
      setData(res);
      setShipName(res.flagship.name);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    load();
  }, []);

  if (!data) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-8 text-center text-xs text-slate-400">
        Loading Sovereign Command Hub...
      </div>
    );
  }

  const pendingAnomalies = data.anomalies.filter((a) => a.status === 'pending');

  return (
    <div className="space-y-5">
      {/* Header + Sub-Tabs */}
      <div className="hud-card rounded-2xl border border-amber-500/35 bg-gradient-to-br from-slate-900/90 via-slate-900/80 to-amber-950/30 p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="flex items-center gap-2 text-base font-bold text-white">
              <Crown className="h-5 w-5 text-amber-400" /> Sovereign Command Hub
            </h2>
            <p className="mt-1 text-xs text-slate-400">
              Daily Contracts, Deep-Space Anomaly Encounters, your Flagship, Galactic Megastructures, and AI Diplomacy.
            </p>
          </div>
          <div className="flex items-center gap-2 rounded-xl border border-amber-500/30 bg-slate-950/80 px-3.5 py-2 text-xs">
            <Flame className="h-4 w-4 text-amber-400" />
            <span>
              Day <strong className="font-mono text-amber-300">{data.streak}/7</strong> Streak
              <span className="ml-1.5 text-[11px] text-emerald-300">
                (+{(data.streak - 1) * 10}% Rewards)
              </span>
            </span>
          </div>
        </div>

        <div className="mt-4 flex flex-wrap gap-2 border-t border-slate-800/80 pt-3 text-xs">
          {(
            [
              ['contracts', 'Contracts & Anomalies', ScrollText, pendingAnomalies.length || undefined],
              ['flagship', 'Empire Flagship', Rocket, undefined],
              ['megastructures', 'Megastructures', Landmark, undefined],
              ['diplomacy', 'AI Diplomacy', Handshake, undefined],
            ] as const
          ).map(([id, label, Icon, badge]) => (
            <button
              key={id}
              type="button"
              onClick={() => setSubTab(id)}
              className={`inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 font-medium transition ${
                subTab === id
                  ? 'bg-amber-500/20 text-amber-200 ring-1 ring-amber-400/50'
                  : 'bg-slate-950/70 text-slate-400 hover:bg-slate-800 hover:text-white'
              }`}
            >
              <Icon className="h-3.5 w-3.5" />
              {label}
              {badge !== undefined && (
                <span className="rounded-full bg-rose-500/25 px-1.5 py-0.5 font-mono text-[10px] text-rose-200">
                  {badge}
                </span>
              )}
            </button>
          ))}
        </div>
      </div>

      {/* SUBTAB 1: DAILY CONTRACTS & ANOMALIES */}
      {subTab === 'contracts' && (
        <div className="space-y-6">
          {/* Daily Contracts */}
          <div className="space-y-3">
            <h3 className="text-xs font-semibold uppercase tracking-wider text-amber-300">
              Daily Command Contracts
            </h3>
            <div className="grid gap-4 md:grid-cols-3">
              {data.contracts.map((c) => {
                const done = c.progress >= c.target;
                const pct = Math.min(100, Math.round((c.progress / Math.max(1, c.target)) * 100));
                return (
                  <div
                    key={c.id}
                    className={`flex flex-col justify-between rounded-2xl border p-4 backdrop-blur-sm ${
                      c.claimed
                        ? 'border-emerald-500/30 bg-emerald-950/15'
                        : done
                          ? 'border-amber-500/45 bg-amber-950/20'
                          : 'border-slate-800 bg-slate-900/75'
                    }`}
                  >
                    <div>
                      <h4 className="text-sm font-bold text-white">{c.title}</h4>
                      <p className="mt-1 text-xs text-slate-400">{c.description}</p>
                      <div className="mt-3 flex flex-wrap gap-1.5 font-mono text-[10px]">
                        <span className="rounded bg-indigo-500/15 px-1.5 py-0.5 text-indigo-200">
                          +{c.reward_dm} DM
                        </span>
                        <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-amber-200">
                          +{c.reward_solaris} Solaris
                        </span>
                        <span className="rounded bg-fuchsia-500/15 px-1.5 py-0.5 text-fuchsia-200">
                          +{c.reward_artifacts} Artifact
                        </span>
                      </div>
                      <div className="mt-3">
                        <div className="mb-1 flex justify-between font-mono text-[11px] text-slate-400">
                          <span>
                            {c.progress} / {c.target}
                          </span>
                          <span>{pct}%</span>
                        </div>
                        <div className="h-1.5 overflow-hidden rounded-full bg-slate-800">
                          <div
                            className={`h-full ${c.claimed ? 'bg-emerald-400' : 'bg-amber-400'}`}
                            style={{ width: `${pct}%` }}
                          />
                        </div>
                      </div>
                    </div>
                    <div className="mt-4 flex justify-end">
                      {c.claimed ? (
                        <span className="inline-flex items-center gap-1 text-xs text-emerald-300">
                          <CheckCircle2 className="h-4 w-4" /> Claimed
                        </span>
                      ) : done ? (
                        <button
                          type="button"
                          onClick={async () => {
                            try {
                              const res = await apiFetch<{ dm: number; solaris: number; artifacts: number }>(
                                `/api/sovereign/contracts/${c.id}/claim`,
                                { method: 'POST', body: { planetId: planet.id } },
                              );
                              pushToast(
                                `Contract claimed! +${res.dm} DM, +${res.solaris} Solaris, +${res.artifacts} Artifact!`,
                                'success',
                              );
                              await Promise.all([load(), refreshState()]);
                            } catch (err) {
                              pushToast((err as Error).message, 'error');
                            }
                          }}
                          className="rounded-xl bg-amber-500 px-3.5 py-1.5 text-xs font-semibold text-slate-950 hover:bg-amber-400"
                        >
                          Claim Reward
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

          {/* Interactive Deep-Space Anomalies */}
          <div className="space-y-3">
            {(() => {
              const scan = data.anomalyScan;
              const cooldownLeftSec = scan?.cooldownEndsAt
                ? Math.max(0, Math.ceil((scan.cooldownEndsAt - now) / 1000))
                : 0;
              const exhausted = (scan?.scansRemainingToday ?? 0) <= 0;
              const scanDisabled = busy || exhausted || cooldownLeftSec > 0 || pendingAnomalies.length >= 3;
              return (
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h3 className="text-xs font-semibold uppercase tracking-wider text-cyan-300">
                      Deep-Space Anomaly Encounters ({pendingAnomalies.length} Pending)
                    </h3>
                    <p className="mt-0.5 text-[11px] text-slate-400">
                      Manual scanner: {scan?.scansRemainingToday ?? 0}/{scan?.maxDailyScans ?? 3} daily scans remaining (30m cooldown). Expeditions to Slot 16 can also discover anomalies anytime.
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={scanDisabled}
                    onClick={async () => {
                      setBusy(true);
                      try {
                        await apiFetch('/api/sovereign/anomalies/scan', { method: 'POST' });
                        pushToast('Deep-space scanner detected a new Anomaly!', 'success');
                        await load();
                      } catch (err) {
                        pushToast((err as Error).message, 'error');
                      } finally {
                        setBusy(false);
                      }
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-cyan-600/20 px-3 py-1.5 text-xs font-semibold text-cyan-200 ring-1 ring-cyan-500/40 hover:bg-cyan-600/30 disabled:cursor-not-allowed disabled:bg-slate-800/80 disabled:text-slate-500 disabled:ring-slate-700"
                  >
                    {cooldownLeftSec > 0 ? (
                      <>
                        <Clock className="h-3.5 w-3.5" /> Recharging · {fmtDuration(cooldownLeftSec)}
                      </>
                    ) : exhausted ? (
                      <>
                        <Compass className="h-3.5 w-3.5" /> Daily Scans Used (0/{scan?.maxDailyScans ?? 3})
                      </>
                    ) : (
                      <>
                        <Compass className="h-3.5 w-3.5" /> Scan Deep Space ({scan?.scansRemainingToday ?? 0}/{scan?.maxDailyScans ?? 3})
                      </>
                    )}
                  </button>
                </div>
              );
            })()}

            {data.anomalies.length === 0 ? (
              <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-center text-xs text-slate-500">
                No anomalies logged yet. Click &ldquo;Scan Deep Space&rdquo; or send Expeditions to Slot 16!
              </div>
            ) : (
              <div className="space-y-3">
                {data.anomalies.map((a) => (
                  <div
                    key={a.id}
                    className={`rounded-2xl border p-4 text-xs ${
                      a.status === 'pending'
                        ? 'border-cyan-500/40 bg-cyan-950/20'
                        : 'border-slate-800 bg-slate-900/60 opacity-75'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <h4 className="text-sm font-bold text-white">{a.title}</h4>
                      <span className="rounded bg-slate-950 px-2 py-0.5 text-[10px] uppercase text-cyan-300">
                        {a.status}
                      </span>
                    </div>
                    <p className="mt-1.5 text-slate-300">{a.prompt}</p>
                    {a.status === 'pending' ? (
                      <div className="mt-3 grid gap-2 sm:grid-cols-3">
                        {a.choices.map((ch) => (
                          <button
                            key={ch.id}
                            type="button"
                            onClick={async () => {
                              try {
                                const res = await apiFetch<{ outcomeText: string }>(
                                  `/api/sovereign/anomalies/${a.id}/resolve`,
                                  { method: 'POST', body: { choiceId: ch.id, planetId: planet.id } },
                                );
                                pushToast(res.outcomeText, 'success');
                                await Promise.all([load(), refreshState()]);
                              } catch (err) {
                                pushToast((err as Error).message, 'error');
                              }
                            }}
                            className="rounded-xl border border-slate-700 bg-slate-950/80 p-3 text-left transition hover:border-cyan-400 hover:bg-slate-900"
                          >
                            <div className="font-semibold text-white">{ch.label}</div>
                            <div className="mt-1 text-[11px] text-slate-400">{ch.hint}</div>
                            <span
                              className={`mt-1.5 inline-block rounded px-1.5 py-0.5 text-[10px] uppercase ${
                                ch.risk === 'high'
                                  ? 'bg-rose-500/20 text-rose-300'
                                  : ch.risk === 'medium'
                                    ? 'bg-amber-500/20 text-amber-300'
                                    : 'bg-emerald-500/20 text-emerald-300'
                              }`}
                            >
                              {ch.risk} risk
                            </span>
                          </button>
                        ))}
                      </div>
                    ) : (
                      <div className="mt-2 rounded-xl bg-slate-950/70 px-3 py-2 text-emerald-300">
                        {a.outcomeText}
                      </div>
                    )}
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* SUBTAB 2: EMPIRE FLAGSHIP */}
      {subTab === 'flagship' && (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="hud-card rounded-2xl border border-cyan-500/35 bg-slate-900/80 p-5">
            <img
              src="/assets/objects/flagship_sovereign.webp"
              alt={data.flagship.name}
              className="aspect-square w-full rounded-xl border border-cyan-500/30 object-cover shadow-xl"
            />
            <div className="mt-4 space-y-2">
              <div className="flex gap-2">
                <input
                  value={shipName}
                  onChange={(e) => setShipName(e.target.value)}
                  className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-sm font-bold text-white"
                />
                <button
                  type="button"
                  onClick={async () => {
                    await apiFetch('/api/sovereign/flagship', {
                      method: 'POST',
                      body: { name: shipName, modules: data.flagship.modules },
                    });
                    pushToast('Flagship renamed!', 'success');
                    load();
                  }}
                  className="rounded-xl bg-cyan-600 px-3 py-1.5 text-xs font-semibold text-white hover:bg-cyan-500"
                >
                  Save
                </button>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-300">
                <span>
                  Level <strong className="font-mono text-amber-300">{data.flagship.level}</strong>
                </span>
                <span className="font-mono text-slate-400">
                  {data.flagship.xp} / {data.flagship.xpNeeded} XP
                </span>
              </div>
              <div className="h-2 overflow-hidden rounded-full bg-slate-950">
                <div
                  className="progress-shimmer h-full rounded-full"
                  style={{
                    width: `${Math.min(100, Math.round((data.flagship.xp / Math.max(1, data.flagship.xpNeeded)) * 100))}%`,
                  }}
                />
              </div>
              <p className="text-[11px] text-slate-400">
                Earn Flagship XP by claiming Daily Contracts, resolving Anomalies, and completing Megastructures.
                Unlocks additional module slots at Lv.2 and Lv.4!
              </p>
            </div>
          </div>

          <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/75 p-5 lg:col-span-2">
            <div className="flex items-center justify-between">
              <h3 className="text-sm font-bold text-white">
                Flagship Modular Loadout ({data.flagship.modules.length} / {data.flagship.maxSlots} Slots)
              </h3>
              <span className="text-xs text-cyan-300">Click modules to equip / unequip</span>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              {data.flagshipModules.map((m) => {
                const equipped = data.flagship.modules.includes(m.id);
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={async () => {
                      const next = equipped
                        ? data.flagship.modules.filter((x) => x !== m.id)
                        : [...data.flagship.modules, m.id].slice(0, data.flagship.maxSlots);
                      await apiFetch('/api/sovereign/flagship', {
                        method: 'POST',
                        body: { name: shipName, modules: next },
                      });
                      pushToast(equipped ? `Unequipped ${m.name}` : `Equipped ${m.name}!`, 'info');
                      load();
                    }}
                    className={`rounded-xl border p-3.5 text-left transition ${
                      equipped
                        ? 'border-cyan-400/70 bg-cyan-950/35 text-white'
                        : 'border-slate-800 bg-slate-950/60 text-slate-300 hover:border-slate-600'
                    }`}
                  >
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold">{m.name}</span>
                      {equipped && (
                        <span className="rounded bg-cyan-500/25 px-1.5 py-0.5 text-[10px] text-cyan-200">
                          EQUIPPED
                        </span>
                      )}
                    </div>
                    <div className="mt-1 text-[11px] text-emerald-300">{m.bonus}</div>
                  </button>
                );
              })}
            </div>
          </div>
        </div>
      )}

      {/* SUBTAB 3: GALACTIC MEGASTRUCTURES */}
      {subTab === 'megastructures' && (
        <div className="grid gap-4 lg:grid-cols-3">
          {data.megastructures.map((m) => {
            const building = m.status === 'building';
            const maxed = m.stage >= m.maxStage;
            const remSec = Math.max(0, (m.completesAt - now) / 1000);
            return (
              <div
                key={m.id}
                className="flex flex-col justify-between overflow-hidden rounded-2xl border border-slate-800 bg-slate-900/80 p-4 backdrop-blur-sm"
              >
                <div>
                  <img
                    src={m.image}
                    alt={m.name}
                    className="aspect-square w-full rounded-xl border border-slate-700/80 object-cover"
                  />
                  <div className="mt-3 flex items-center justify-between">
                    <h3 className="text-sm font-bold text-white">{m.name}</h3>
                    <span className="rounded-lg bg-amber-500/15 px-2 py-0.5 font-mono text-xs text-amber-300">
                      Stage {m.stage}/{m.maxStage}
                    </span>
                  </div>
                  <p className="mt-1 text-xs text-slate-400">{m.description}</p>
                  {!maxed && (
                    <div className="mt-3 grid grid-cols-2 gap-1.5 rounded-xl bg-slate-950/75 p-2.5 font-mono text-[11px]">
                      <span className="text-slate-300">M: {fmtNum(m.nextCost.metal)}</span>
                      <span className="text-cyan-300">C: {fmtNum(m.nextCost.crystal)}</span>
                      <span className="text-emerald-300">D: {fmtNum(m.nextCost.deuterium)}</span>
                      <span className="text-amber-300">S: {fmtNum(m.nextCost.solaris)}</span>
                    </div>
                  )}
                </div>
                <div className="mt-4">
                  {building ? (
                    <div className="flex items-center justify-center gap-1.5 rounded-xl bg-cyan-950/60 py-2 font-mono text-xs font-bold text-cyan-200 tabular-nums">
                      <Clock className="h-3.5 w-3.5" /> Stage {m.stage + 1}: {fmtDuration(remSec)}
                    </div>
                  ) : maxed ? (
                    <div className="rounded-xl bg-emerald-500/15 py-2 text-center text-xs font-semibold text-emerald-300">
                      ★ Wonder Completed
                    </div>
                  ) : (
                    <button
                      type="button"
                      onClick={async () => {
                        try {
                          await apiFetch('/api/sovereign/megastructures/start', {
                            method: 'POST',
                            body: { planetId: planet.id, structureType: m.id },
                          });
                          pushToast(`Started ${m.name} Stage ${m.stage + 1} on ${planet.name}!`, 'success');
                          await Promise.all([load(), refreshState()]);
                        } catch (err) {
                          pushToast((err as Error).message, 'error');
                        }
                      }}
                      className="flex w-full items-center justify-center gap-1.5 rounded-xl bg-gradient-to-r from-amber-500 to-orange-500 py-2 text-xs font-semibold text-slate-950 hover:from-amber-400 hover:to-orange-400"
                    >
                      <Sparkles className="h-3.5 w-3.5" /> Construct Stage {m.stage + 1}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      )}

      {/* SUBTAB 4: AI DIPLOMACY */}
      {subTab === 'diplomacy' && (
        <div className="grid gap-4 md:grid-cols-2">
          {data.diplomacy.map((d) => (
            <div
              key={d.botId}
              className="rounded-2xl border border-slate-800 bg-slate-900/80 p-4 text-xs backdrop-blur-sm"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <Bot className="h-4 w-4 text-amber-300" />
                  <span className="text-sm font-bold text-white">{d.username}</span>
                  <span className="rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-slate-400">
                    {d.personality}
                  </span>
                </div>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold uppercase ${
                    d.stance === 'pact'
                      ? 'bg-emerald-500/20 text-emerald-300'
                      : d.stance === 'friendly'
                        ? 'bg-cyan-500/20 text-cyan-300'
                        : d.stance === 'hostile'
                          ? 'bg-rose-500/20 text-rose-300'
                          : 'bg-slate-800 text-slate-300'
                  }`}
                >
                  {d.stance} ({d.reputation >= 0 ? '+' : ''}
                  {d.reputation})
                </span>
              </div>
              <div className="mt-1 text-[11px] text-slate-400">
                Empire Score: {fmtNum(d.score)} pts
              </div>
              <div className="mt-3 flex flex-wrap gap-2">
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await apiFetch<{ replyText: string }>(`/api/sovereign/diplomacy/${d.botId}`, {
                        method: 'POST',
                        body: { action: 'gift', planetId: planet.id },
                      });
                      pushToast(res.replyText, 'success');
                      await Promise.all([load(), refreshState()]);
                    } catch (err) {
                      pushToast((err as Error).message, 'error');
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-cyan-500/15 px-2.5 py-1.5 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/25"
                >
                  <Gift className="h-3.5 w-3.5" /> Gift (5k M / 3k C)
                </button>
                {d.stance !== 'pact' ? (
                  <button
                    type="button"
                    disabled={d.reputation < 50}
                    onClick={async () => {
                      try {
                        const res = await apiFetch<{ replyText: string }>(`/api/sovereign/diplomacy/${d.botId}`, {
                          method: 'POST',
                          body: { action: 'pact', planetId: planet.id },
                        });
                        pushToast(res.replyText, 'success');
                        load();
                      } catch (err) {
                        pushToast((err as Error).message, 'error');
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-emerald-500/15 px-2.5 py-1.5 text-[11px] font-medium text-emerald-200 hover:bg-emerald-500/25 disabled:opacity-40"
                    title="Requires +50 Reputation"
                  >
                    <Handshake className="h-3.5 w-3.5" /> Sign Trade Pact (+50 Rep)
                  </button>
                ) : (
                  <button
                    type="button"
                    disabled={!d.tributeAvailable}
                    onClick={async () => {
                      try {
                        const res = await apiFetch<{ replyText: string }>(`/api/sovereign/diplomacy/${d.botId}`, {
                          method: 'POST',
                          body: { action: 'tribute', planetId: planet.id },
                        });
                        pushToast(res.replyText, 'success');
                        await Promise.all([load(), refreshState()]);
                      } catch (err) {
                        pushToast((err as Error).message, 'error');
                      }
                    }}
                    className="inline-flex items-center gap-1 rounded-lg bg-amber-500/20 px-2.5 py-1.5 text-[11px] font-semibold text-amber-200 hover:bg-amber-500/30 disabled:opacity-40"
                  >
                    <Sparkles className="h-3.5 w-3.5" /> {d.tributeAvailable ? 'Claim Daily Tribute' : 'Tribute Claimed'}
                  </button>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    try {
                      const res = await apiFetch<{ replyText: string }>(`/api/sovereign/diplomacy/${d.botId}`, {
                        method: 'POST',
                        body: { action: 'taunt', planetId: planet.id },
                      });
                      pushToast(res.replyText, 'info');
                      load();
                    } catch (err) {
                      pushToast((err as Error).message, 'error');
                    }
                  }}
                  className="inline-flex items-center gap-1 rounded-lg bg-rose-500/15 px-2.5 py-1.5 text-[11px] font-medium text-rose-300 hover:bg-rose-500/25"
                >
                  <Swords className="h-3.5 w-3.5" /> Taunt
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
