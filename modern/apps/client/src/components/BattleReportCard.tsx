import { GAME_OBJECTS_BY_ID, type BattleResult } from '@ogamex/game-core';
import { Shield, Skull, Sparkles, Swords, Trophy } from 'lucide-react';
import { fmtNum } from './format';

export function BattleReportCard({
  battle,
  attackerLabel = 'Attacker',
  defenderLabel = 'Defender',
}: {
  battle: BattleResult;
  attackerLabel?: string;
  defenderLabel?: string;
}) {
  const maxRoundPower = Math.max(
    1,
    ...battle.rounds.map((r) =>
      Math.max(r.attackerDamage + r.attackerAbsorbed, r.defenderDamage + r.defenderAbsorbed),
    ),
  );

  const bannerTone =
    battle.winner === 'attacker'
      ? 'border-emerald-500/40 bg-emerald-950/30 text-emerald-200'
      : battle.winner === 'defender'
        ? 'border-rose-500/40 bg-rose-950/30 text-rose-200'
        : 'border-amber-500/40 bg-amber-950/30 text-amber-200';

  const allAtkTypes = Object.keys(battle.attackerStart);
  const allDefTypes = Object.keys(battle.defenderStart);

  return (
    <div className="mt-3 space-y-3 rounded-xl border border-slate-800 bg-slate-950/85 p-3.5 text-xs">
      {/* Winner & Key Metrics */}
      <div className={`flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-2 ${bannerTone}`}>
        <div className="flex items-center gap-2 font-semibold">
          <Trophy className="h-4 w-4" />
          <span>
            {battle.winner === 'attacker'
              ? `${attackerLabel} Victory`
              : battle.winner === 'defender'
                ? `${defenderLabel} Victory`
                : 'Battle Ended in a Draw'}{' '}
            ({battle.rounds.length} {battle.rounds.length === 1 ? 'round' : 'rounds'})
          </span>
        </div>
        {battle.moonChance > 0 && (
          <span className="inline-flex items-center gap-1 rounded bg-indigo-500/20 px-2 py-0.5 text-[11px] text-indigo-200">
            <Sparkles className="h-3 w-3" /> Moon Chance: {battle.moonChance}%
          </span>
        )}
      </div>

      {/* Loot / Losses / Debris Summary */}
      <div className="grid gap-2 sm:grid-cols-3">
        <div className="rounded-lg border border-slate-800/80 bg-slate-900/60 p-2.5">
          <div className="text-[10px] uppercase tracking-wider text-slate-500">Plundered Loot</div>
          <div className="mt-1 font-mono text-emerald-300">
            {fmtNum(battle.loot.metal)} M / {fmtNum(battle.loot.crystal)} C / {fmtNum(battle.loot.deuterium)} D
          </div>
        </div>
        <div className="rounded-lg border border-slate-800/80 bg-slate-900/60 p-2.5">
          <div className="text-[10px] uppercase tracking-wider text-slate-500">Debris Field</div>
          <div className="mt-1 font-mono text-amber-300">
            {fmtNum(battle.debris.metal)} M / {fmtNum(battle.debris.crystal)} C
          </div>
        </div>
        <div className="rounded-lg border border-slate-800/80 bg-slate-900/60 p-2.5">
          <div className="text-[10px] uppercase tracking-wider text-slate-500">Total Losses (M/C)</div>
          <div className="mt-1 font-mono text-slate-300">
            ATK <span className="text-rose-300">{fmtNum(battle.attackerLosses.metal + battle.attackerLosses.crystal)}</span> •
            DEF <span className="text-cyan-300">{fmtNum(battle.defenderLosses.metal + battle.defenderLosses.crystal)}</span>
          </div>
        </div>
      </div>

      {/* Round-by-Round Firepower Chart */}
      {battle.rounds.length > 0 && (
        <div className="space-y-2 rounded-lg border border-slate-800/80 bg-slate-900/50 p-3">
          <div className="flex items-center justify-between text-[11px] font-semibold text-slate-300">
            <span className="flex items-center gap-1.5">
              <Swords className="h-3.5 w-3.5 text-cyan-400" /> Round-by-Round Firepower & Shield Absorption
            </span>
            <span className="flex items-center gap-3 text-[10px] font-normal text-slate-400">
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-cyan-400" /> {attackerLabel}
              </span>
              <span className="inline-flex items-center gap-1">
                <span className="h-2 w-2 rounded-full bg-rose-400" /> {defenderLabel}
              </span>
            </span>
          </div>

          <div className="space-y-2">
            {battle.rounds.map((r) => {
              const atkTotal = r.attackerDamage + r.attackerAbsorbed;
              const defTotal = r.defenderDamage + r.defenderAbsorbed;
              const atkPct = Math.max(2, Math.round((atkTotal / maxRoundPower) * 100));
              const defPct = Math.max(2, Math.round((defTotal / maxRoundPower) * 100));
              return (
                <div key={r.round} className="space-y-1">
                  <div className="flex items-center justify-between text-[10px] text-slate-400">
                    <span className="font-mono font-semibold text-slate-300">Round {r.round}</span>
                    <span className="font-mono">
                      ATK {r.attackerShots} shots ({fmtNum(r.attackerDamage)} dmg, {fmtNum(r.attackerAbsorbed)} shd) •
                      DEF {r.defenderShots} shots ({fmtNum(r.defenderDamage)} dmg, {fmtNum(r.defenderAbsorbed)} shd)
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-sky-400"
                        style={{ width: `${atkPct}%` }}
                      />
                    </div>
                    <div className="h-2 overflow-hidden rounded-full bg-slate-800">
                      <div
                        className="h-full rounded-full bg-gradient-to-r from-rose-500 to-orange-400"
                        style={{ width: `${defPct}%` }}
                      />
                    </div>
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Fleet Casualties Table */}
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="rounded-lg border border-slate-800/80 bg-slate-900/50 p-2.5">
          <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-cyan-300">
            <Shield className="h-3.5 w-3.5" /> {attackerLabel} Units
          </div>
          <div className="space-y-1">
            {allAtkTypes.map((id) => {
              const start = battle.attackerStart[id] ?? 0;
              const end = battle.attackerEnd[id] ?? 0;
              const lost = start - end;
              return (
                <div key={id} className="flex items-center justify-between font-mono text-[11px]">
                  <span className="text-slate-300">{GAME_OBJECTS_BY_ID[id]?.name ?? id}</span>
                  <span>
                    {end}/{start}{' '}
                    {lost > 0 && <span className="text-rose-400">(-{lost})</span>}
                  </span>
                </div>
              );
            })}
          </div>
        </div>

        <div className="rounded-lg border border-slate-800/80 bg-slate-900/50 p-2.5">
          <div className="mb-1.5 flex items-center gap-1.5 font-semibold text-rose-300">
            <Skull className="h-3.5 w-3.5" /> {defenderLabel} Units
          </div>
          <div className="space-y-1">
            {allDefTypes.length === 0 ? (
              <div className="text-[11px] text-slate-500">Undefended planet</div>
            ) : (
              allDefTypes.map((id) => {
                const start = battle.defenderStart[id] ?? 0;
                const end = battle.defenderEnd[id] ?? 0;
                const lost = start - end;
                const repaired = battle.repairedDefenses[id] ?? 0;
                return (
                  <div key={id} className="flex items-center justify-between font-mono text-[11px]">
                    <span className="text-slate-300">{GAME_OBJECTS_BY_ID[id]?.name ?? id}</span>
                    <span>
                      {end}/{start}{' '}
                      {lost > 0 && <span className="text-rose-400">(-{lost})</span>}
                      {repaired > 0 && <span className="text-emerald-400"> +{repaired} rep</span>}
                    </span>
                  </div>
                );
              })
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
