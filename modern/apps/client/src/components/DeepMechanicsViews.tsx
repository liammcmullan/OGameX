import { useEffect, useState } from 'react';
import {
  CHARACTER_CLASSES,
  GAME_OBJECTS_BY_ID,
  getUpgradeCost,
  type CharacterClassId,
  type Coordinates,
  type UnitCounts,
} from '@ogamex/game-core';
import {
  ArrowLeftRight,
  Award,
  CheckCircle2,
  Crosshair,
  Moon,
  Orbit,
  Radar,
  Send,
  Sparkles,
  Users,
} from 'lucide-react';
import { apiFetch } from '../api';
import { useGameStore, type GameStateData, type PlanetData } from '../store';
import { fmtNum } from './format';

export function MoonsView({ state, planet }: { state: GameStateData; planet: PlanetData }) {
  const { refreshState, pushToast } = useGameStore();
  const [selectedMoonId, setSelectedMoonId] = useState<number>(state.moons[0]?.id ?? 0);
  const [scanTarget, setScanTarget] = useState<Coordinates>({
    galaxy: planet.galaxy,
    system: planet.system,
    position: 5,
  });
  const [scanResults, setScanResults] = useState<
    { id: number; owner: string; missionType: string; status: string; arrivesAt: number }[] | null
  >(null);
  const [jumpTargetMoonId, setJumpTargetMoonId] = useState<number>(0);

  const moon = state.moons.find((m) => m.id === selectedMoonId) ?? state.moons[0] ?? null;

  async function upgradeMoon(objectId: string) {
    if (!moon) return;
    try {
      await apiFetch(`/api/moons/${moon.id}/upgrade`, { method: 'POST', body: { objectId } });
      pushToast(`Upgraded ${GAME_OBJECTS_BY_ID[objectId]?.name} on ${moon.name}!`, 'success');
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  async function runPhalanx() {
    if (!moon) return;
    try {
      const res = await apiFetch<{
        detected: { id: number; owner: string; missionType: string; status: string; arrivesAt: number }[];
      }>(`/api/moons/${moon.id}/phalanx`, { method: 'POST', body: scanTarget });
      setScanResults(res.detected);
      pushToast(`Phalanx scan complete (${res.detected.length} fleets detected).`, 'info');
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  async function executeJump() {
    if (!moon || !jumpTargetMoonId) return;
    const parentPlanet = state.planets.find((p) => p.id === moon.planetId);
    const ships: UnitCounts = {};
    for (const [k, v] of Object.entries(parentPlanet?.ships ?? {})) {
      if (v > 0 && k !== 'solar_satellite') ships[k] = v;
    }
    try {
      const res = await apiFetch<{ moved: number }>(`/api/moons/${moon.id}/jump`, {
        method: 'POST',
        body: { targetMoonId: jumpTargetMoonId, ships },
      });
      pushToast(`Teleported ${res.moved} ships via Jump Gate!`, 'success');
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  async function adminCreateMoon() {
    try {
      await apiFetch('/api/admin/create-moon', { method: 'POST', body: { planetId: planet.id } });
      pushToast(`Moon formed around ${planet.name}!`, 'success');
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  if (state.moons.length === 0) {
    return (
      <div className="rounded-2xl border border-slate-800 bg-slate-900/75 p-8 text-center">
        <Moon className="mx-auto h-10 w-10 text-indigo-400" />
        <h2 className="mt-3 text-lg font-bold text-white">No Moons in Your Empire Yet</h2>
        <p className="mx-auto mt-2 max-w-md text-xs leading-relaxed text-slate-400">
          Moons form naturally when large space battles create orbital debris fields (1% chance per
          100,000 debris, up to 20%). Once formed, you can build a Lunar Base, Sensor Phalanx, and
          Jump Gate.
        </p>
        {state.user.isAdmin && (
          <button
            type="button"
            onClick={adminCreateMoon}
            className="mt-4 inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-4 py-2 text-xs font-semibold text-white hover:bg-indigo-500"
          >
            <Moon className="h-4 w-4" /> Admin: Form Moon Around {planet.name}
          </button>
        )}
      </div>
    );
  }

  const moonFacilities = ['lunar_base', 'sensor_phalanx', 'jump_gate'];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-indigo-500/30 bg-slate-900/80 p-4">
        <div className="flex flex-wrap gap-2">
          {state.moons.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => setSelectedMoonId(m.id)}
              className={`rounded-xl px-3 py-1.5 text-xs font-semibold ${
                moon?.id === m.id
                  ? 'bg-indigo-500/25 text-indigo-200 ring-1 ring-indigo-400/50'
                  : 'bg-slate-950 text-slate-400 hover:text-white'
              }`}
            >
              🌙 {m.name} [{m.galaxy}:{m.system}:{m.position}]
            </button>
          ))}
        </div>
        {moon && (
          <div className="text-xs text-slate-400">
            Diameter: <strong className="text-white">{fmtNum(moon.diameter)} km</strong> • Fields:{' '}
            <strong className="text-indigo-300">
              {(moon.buildings.sensor_phalanx ?? 0) + (moon.buildings.jump_gate ?? 0)}/{moon.maxFields}
            </strong>
          </div>
        )}
      </div>

      {moon && (
        <>
          <div className="grid gap-4 md:grid-cols-3">
            {moonFacilities.map((id) => {
              const def = GAME_OBJECTS_BY_ID[id];
              const lvl = moon.buildings[id] ?? 0;
              const cost = getUpgradeCost(id, lvl + 1);
              return (
                <div
                  key={id}
                  className="flex flex-col justify-between rounded-2xl border border-slate-800 bg-slate-900/80 p-4"
                >
                  <div>
                    <div className="flex items-start gap-3">
                      <img
                        src={`/assets/objects/${id}.webp`}
                        alt={def.name}
                        className="h-14 w-14 rounded-xl border border-slate-700 object-cover"
                      />
                      <div>
                        <h3 className="font-semibold text-white">
                          {def.name} <span className="text-indigo-300">Lv.{lvl}</span>
                        </h3>
                        <p className="mt-1 text-xs text-slate-400">{def.description}</p>
                      </div>
                    </div>
                    <div className="mt-3 grid grid-cols-3 gap-2 rounded-xl bg-slate-950/70 p-2 font-mono text-[11px]">
                      <span>M: {fmtNum(cost.metal)}</span>
                      <span className="text-cyan-300">C: {fmtNum(cost.crystal)}</span>
                      <span className="text-emerald-300">D: {fmtNum(cost.deuterium)}</span>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => upgradeMoon(id)}
                    className="mt-3 w-full rounded-xl bg-indigo-600 py-1.5 text-xs font-semibold text-white hover:bg-indigo-500"
                  >
                    Upgrade to Lv.{lvl + 1}
                  </button>
                </div>
              );
            })}
          </div>

          <div className="grid gap-4 md:grid-cols-2">
            {/* Sensor Phalanx */}
            <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/75 p-4 text-xs">
              <div className="flex items-center gap-2 font-semibold text-cyan-300">
                <Radar className="h-4 w-4" /> Sensor Phalanx Scanner (5,000 Deut / scan)
              </div>
              <div className="grid grid-cols-3 gap-2">
                {(['galaxy', 'system', 'position'] as const).map((k) => (
                  <input
                    key={k}
                    type="number"
                    min={1}
                    value={scanTarget[k]}
                    onChange={(e) =>
                      setScanTarget({ ...scanTarget, [k]: Math.max(1, Number(e.target.value) || 1) })
                    }
                    className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-white"
                  />
                ))}
              </div>
              <button
                type="button"
                onClick={runPhalanx}
                className="rounded-xl bg-cyan-600 px-4 py-2 font-semibold text-white hover:bg-cyan-500"
              >
                Scan Target Coordinates
              </button>
              {scanResults && (
                <div className="space-y-1 rounded-xl bg-slate-950/80 p-3">
                  {scanResults.length === 0 ? (
                    <div className="text-slate-500">No active fleet movements detected.</div>
                  ) : (
                    scanResults.map((r) => (
                      <div key={r.id} className="flex justify-between font-mono text-[11px]">
                        <span>
                          {r.owner} ({r.missionType} - {r.status})
                        </span>
                        <span className="text-cyan-300">
                          {new Date(r.arrivesAt).toLocaleTimeString()}
                        </span>
                      </div>
                    ))
                  )}
                </div>
              )}
            </div>

            {/* Jump Gate */}
            <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/75 p-4 text-xs">
              <div className="flex items-center gap-2 font-semibold text-indigo-300">
                <Orbit className="h-4 w-4" /> Quantum Jump Gate
              </div>
              <p className="text-slate-400">
                Instantly teleport all ships stationed at {moon.name}&apos;s parent planet to another
                of your moons equipped with a Jump Gate (15m cooldown).
              </p>
              <select
                value={jumpTargetMoonId}
                onChange={(e) => setJumpTargetMoonId(Number(e.target.value))}
                className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-white"
              >
                <option value={0}>Select destination moon...</option>
                {state.moons
                  .filter((m) => m.id !== moon.id)
                  .map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.name} [{m.galaxy}:{m.system}:{m.position}]
                    </option>
                  ))}
              </select>
              <button
                type="button"
                disabled={!jumpTargetMoonId}
                onClick={executeJump}
                className="rounded-xl bg-indigo-600 px-4 py-2 font-semibold text-white hover:bg-indigo-500 disabled:bg-slate-800 disabled:text-slate-500"
              >
                Teleport Fleet Now
              </button>
            </div>
          </div>
        </>
      )}
    </div>
  );
}

export function MerchantView({ state, planet }: { state: GameStateData; planet: PlanetData }) {
  const { refreshState, pushToast } = useGameStore();
  const [sellResource, setSellResource] = useState<'metal' | 'crystal' | 'deuterium'>('metal');
  const [buyResource, setBuyResource] = useState<'metal' | 'crystal' | 'deuterium'>('crystal');
  const [sellAmount, setSellAmount] = useState(10000);
  const [busy, setBusy] = useState(false);

  const values = { metal: 1, crystal: 1.5, deuterium: 3 };
  const previewReceive =
    sellResource === buyResource
      ? 0
      : Math.floor((sellAmount * values[sellResource]) / values[buyResource]);

  async function executeTrade() {
    setBusy(true);
    try {
      const res = await apiFetch<{ sold: number; received: number }>('/api/merchant/trade', {
        method: 'POST',
        body: { planetId: planet.id, sellResource, buyResource, sellAmount },
      });
      pushToast(
        `Traded ${fmtNum(res.sold)} ${sellResource} for ${fmtNum(res.received)} ${buyResource}!`,
        'success',
      );
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="mx-auto max-w-xl rounded-2xl border border-indigo-500/30 bg-slate-900/80 p-6">
      <div className="flex items-center justify-between">
        <div className="flex items-center gap-2.5">
          <ArrowLeftRight className="h-5 w-5 text-indigo-400" />
          <h2 className="text-base font-bold text-white">Intergalactic Resource Merchant</h2>
        </div>
        <span className="inline-flex items-center gap-1 rounded-lg bg-indigo-500/15 px-2.5 py-1 font-mono text-xs text-indigo-200">
          <Sparkles className="h-3.5 w-3.5" /> {fmtNum(state.user.darkMatter)} DM
        </span>
      </div>
      <p className="mt-2 text-xs text-slate-400">
        Exchange resources on <strong>{planet.name}</strong> at the classic 3 : 2 : 1 ratio
        (Metal : Crystal : Deuterium). Fee: <strong>500 Dark Matter</strong> (earned via Expeditions).
      </p>

      <div className="mt-5 grid gap-4 sm:grid-cols-2">
        <div>
          <label className="mb-1 block text-xs text-slate-400">Sell Resource</label>
          <select
            value={sellResource}
            onChange={(e) => setSellResource(e.target.value as 'metal' | 'crystal' | 'deuterium')}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          >
            <option value="metal">Metal ({fmtNum(planet.resources.metal)} avail)</option>
            <option value="crystal">Crystal ({fmtNum(planet.resources.crystal)} avail)</option>
            <option value="deuterium">Deuterium ({fmtNum(planet.resources.deuterium)} avail)</option>
          </select>
        </div>
        <div>
          <label className="mb-1 block text-xs text-slate-400">Receive Resource</label>
          <select
            value={buyResource}
            onChange={(e) => setBuyResource(e.target.value as 'metal' | 'crystal' | 'deuterium')}
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          >
            <option value="metal">Metal</option>
            <option value="crystal">Crystal</option>
            <option value="deuterium">Deuterium</option>
          </select>
        </div>
      </div>

      <div className="mt-4">
        <label className="mb-1 block text-xs text-slate-400">Amount to Sell</label>
        <input
          type="number"
          min={100}
          step={500}
          value={sellAmount}
          onChange={(e) => setSellAmount(Math.max(0, Number(e.target.value) || 0))}
          className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3.5 py-2 font-mono text-sm text-white"
        />
      </div>

      <div className="mt-4 flex items-center justify-between rounded-xl bg-slate-950/80 px-4 py-3 text-xs">
        <span className="text-slate-400">You will receive:</span>
        <strong className="font-mono text-base text-emerald-300">
          +{fmtNum(previewReceive)} {buyResource}
        </strong>
      </div>

      <button
        type="button"
        disabled={busy || sellResource === buyResource || sellAmount < 100}
        onClick={executeTrade}
        className="mt-4 w-full rounded-xl bg-gradient-to-r from-indigo-500 to-cyan-500 py-2.5 text-sm font-semibold text-white hover:from-indigo-400 hover:to-cyan-400 disabled:opacity-40"
      >
        Execute Trade (500 DM)
      </button>
    </div>
  );
}

interface AllianceSummary {
  id: number;
  tag: string;
  name: string;
  description: string;
  member_count: number;
  total_score: number;
}

interface MyAllianceDetail {
  id: number;
  tag: string;
  name: string;
  description: string;
  myRole: string;
  members: { id: number; username: string; role: string; score_total: number }[];
  chat: { id: number; username: string; body: string; created_at: number }[];
}

export function AlliancesView() {
  const { refreshState, pushToast, liveAllianceChat, setLiveAllianceChat } = useGameStore();
  const [alliances, setAlliances] = useState<AllianceSummary[]>([]);
  const [myAlliance, setMyAlliance] = useState<MyAllianceDetail | null>(null);
  const [tag, setTag] = useState('');
  const [name, setName] = useState('');
  const [desc, setDesc] = useState('');
  const [chatText, setChatText] = useState('');

  async function load() {
    const res = await apiFetch<{ alliances: AllianceSummary[]; myAlliance: MyAllianceDetail | null }>(
      '/api/alliances',
    );
    setAlliances(res.alliances);
    setMyAlliance(res.myAlliance);
    setLiveAllianceChat(res.myAlliance?.chat ?? []);
  }

  useEffect(() => {
    load();
  }, []);

  async function createAlliance(e: React.FormEvent) {
    e.preventDefault();
    try {
      await apiFetch('/api/alliances', { method: 'POST', body: { tag, name, description: desc } });
      pushToast(`Founded alliance [${tag.toUpperCase()}]!`, 'success');
      setTag('');
      setName('');
      setDesc('');
      await load();
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  async function joinAlliance(id: number) {
    try {
      await apiFetch(`/api/alliances/${id}/join`, { method: 'POST' });
      pushToast('Joined alliance!', 'success');
      await load();
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  async function leaveAlliance() {
    await apiFetch('/api/alliances/leave', { method: 'POST' });
    pushToast('Left alliance.', 'info');
    await load();
    refreshState();
  }

  async function sendAllianceChat(e: React.FormEvent) {
    e.preventDefault();
    if (!chatText.trim()) return;
    await apiFetch('/api/alliances/chat', { method: 'POST', body: { body: chatText } });
    setChatText('');
    await load();
  }

  return (
    <div className="space-y-6">
      {myAlliance ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <div className="space-y-4 rounded-2xl border border-cyan-500/30 bg-slate-900/80 p-5 lg:col-span-2">
            <div className="flex items-start justify-between gap-2">
              <div>
                <h2 className="text-lg font-bold text-white">
                  <span className="text-cyan-300">[{myAlliance.tag}]</span> {myAlliance.name}
                </h2>
                {myAlliance.description && (
                  <p className="mt-1 text-xs text-slate-400">{myAlliance.description}</p>
                )}
              </div>
              <button
                type="button"
                onClick={leaveAlliance}
                className="rounded-xl bg-rose-500/15 px-3 py-1.5 text-xs font-semibold text-rose-300 hover:bg-rose-500/25"
              >
                Leave Alliance
              </button>
            </div>
            <div className="space-y-1.5 text-xs">
              <div className="font-semibold text-slate-400">
                Members ({myAlliance.members.length})
              </div>
              {myAlliance.members.map((m) => (
                <div
                  key={m.id}
                  className="flex items-center justify-between rounded-xl bg-slate-950/70 px-3 py-2"
                >
                  <span className="font-medium text-white">
                    {m.username}{' '}
                    <span className="ml-1 rounded bg-slate-800 px-1.5 py-0.5 text-[10px] uppercase text-cyan-300">
                      {m.role}
                    </span>
                  </span>
                  <span className="font-mono text-slate-300">{fmtNum(m.score_total)} pts</span>
                </div>
              ))}
            </div>
          </div>

          <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
            <h3 className="mb-3 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-cyan-300">
              <span>Alliance Comms</span>
              <span className="inline-flex items-center gap-1 text-[10px] font-normal text-emerald-400">
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> Live
              </span>
            </h3>
            <div className="mb-3 flex-1 space-y-2 overflow-y-auto text-xs" style={{ maxHeight: 280 }}>
              {liveAllianceChat.length === 0 ? (
                <div className="text-slate-500">No alliance transmissions yet.</div>
              ) : (
                liveAllianceChat.map((c) => (
                  <div key={c.id} className="rounded-lg bg-slate-950/70 px-3 py-2">
                    <div className="flex justify-between text-[10px] text-slate-500">
                      <strong className="text-cyan-300">{c.username}</strong>
                      <span>{new Date(c.created_at).toLocaleTimeString()}</span>
                    </div>
                    <div className="mt-0.5 text-slate-200">{c.body}</div>
                  </div>
                ))
              )}
            </div>
            <form onSubmit={sendAllianceChat} className="flex gap-2">
              <input
                value={chatText}
                onChange={(e) => setChatText(e.target.value)}
                placeholder="Alliance message..."
                className="flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
              />
              <button
                type="submit"
                className="rounded-xl bg-cyan-600 px-3 py-2 text-white hover:bg-cyan-500"
              >
                <Send className="h-3.5 w-3.5" />
              </button>
            </form>
          </div>
        </div>
      ) : (
        <form
          onSubmit={createAlliance}
          className="grid gap-3 rounded-2xl border border-slate-800 bg-slate-900/75 p-5 sm:grid-cols-4"
        >
          <div className="sm:col-span-4 flex items-center gap-2 text-sm font-semibold text-white">
            <Users className="h-4 w-4 text-cyan-400" /> Found a New Alliance
          </div>
          <input
            required
            maxLength={8}
            value={tag}
            onChange={(e) => setTag(e.target.value)}
            placeholder="Tag (e.g. NOVA)"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          />
          <input
            required
            maxLength={30}
            value={name}
            onChange={(e) => setName(e.target.value)}
            placeholder="Alliance Name"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          />
          <input
            value={desc}
            onChange={(e) => setDesc(e.target.value)}
            placeholder="Motto / description"
            className="rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          />
          <button
            type="submit"
            className="rounded-xl bg-cyan-600 px-4 py-2 text-xs font-semibold text-white hover:bg-cyan-500"
          >
            Create Alliance
          </button>
        </form>
      )}

      {/* Directory */}
      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/75">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
            <tr>
              <th className="px-4 py-3">Tag</th>
              <th className="px-4 py-3">Alliance Name</th>
              <th className="px-4 py-3">Members</th>
              <th className="px-4 py-3 text-right">Total Score</th>
              <th className="px-4 py-3 text-right">Action</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {alliances.length === 0 ? (
              <tr>
                <td colSpan={5} className="px-4 py-6 text-center text-slate-500">
                  No alliances founded yet. Be the first!
                </td>
              </tr>
            ) : (
              alliances.map((a) => (
                <tr key={a.id} className="hover:bg-slate-800/30">
                  <td className="px-4 py-2.5 font-mono font-bold text-cyan-300">[{a.tag}]</td>
                  <td className="px-4 py-2.5 text-white">{a.name}</td>
                  <td className="px-4 py-2.5 font-mono">{a.member_count}</td>
                  <td className="px-4 py-2.5 text-right font-mono text-emerald-300">
                    {fmtNum(a.total_score)}
                  </td>
                  <td className="px-4 py-2.5 text-right">
                    {!myAlliance && (
                      <button
                        type="button"
                        onClick={() => joinAlliance(a.id)}
                        className="rounded-lg bg-cyan-500/20 px-3 py-1 text-[11px] font-semibold text-cyan-200 hover:bg-cyan-500/30"
                      >
                        Join
                      </button>
                    )}
                  </td>
                </tr>
              ))
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

export function CharacterClassView({ state }: { state: GameStateData }) {
  const { refreshState, pushToast } = useGameStore();
  const [busy, setBusy] = useState<string | null>(null);
  const current = state.user.characterClass;
  const switchCost = current === 'none' ? 0 : 1000;

  async function selectClass(id: Exclude<CharacterClassId, 'none'>) {
    setBusy(id);
    try {
      await apiFetch('/api/character-class', { method: 'POST', body: { characterClass: id } });
      pushToast(`Character Class set to ${id.toUpperCase()}!`, 'success');
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    } finally {
      setBusy(null);
    }
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-cyan-500/25 bg-slate-900/80 p-5">
        <div>
          <h2 className="flex items-center gap-2 text-base font-bold text-white">
            <Award className="h-5 w-5 text-amber-400" /> Commander Character Class
          </h2>
          <p className="mt-1 text-xs text-slate-400">
            Specialize your empire with permanent gameplay bonuses. First selection is{' '}
            <strong className="text-emerald-300">FREE</strong>; switching later costs 1,000 earned
            Dark Matter.
          </p>
        </div>
        <div className="rounded-xl bg-slate-950/80 px-3.5 py-2 text-xs">
          Active Class:{' '}
          <strong className="uppercase text-amber-300">
            {current === 'none' ? 'Unassigned' : current}
          </strong>
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-3">
        {CHARACTER_CLASSES.map((cls) => {
          const isCurrent = current === cls.id;
          return (
            <div
              key={cls.id}
              className={`flex flex-col justify-between rounded-2xl border p-5 transition ${
                isCurrent
                  ? 'border-amber-400/60 bg-amber-950/20 shadow-lg shadow-amber-950/30'
                  : 'border-slate-800 bg-slate-900/80 hover:border-cyan-500/40'
              }`}
            >
              <div>
                <div className="flex items-center justify-between">
                  <h3 className="text-lg font-bold text-white">{cls.name}</h3>
                  {isCurrent && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/20 px-2.5 py-0.5 text-[11px] font-semibold text-amber-300">
                      <CheckCircle2 className="h-3.5 w-3.5" /> Active
                    </span>
                  )}
                </div>
                <p className="mt-1.5 text-xs text-slate-400">{cls.tagline}</p>
                <ul className="mt-4 space-y-2 text-xs text-slate-200">
                  {cls.bonuses.map((b) => (
                    <li key={b} className="flex items-start gap-2">
                      <span className="mt-0.5 text-cyan-400">✦</span>
                      <span>{b}</span>
                    </li>
                  ))}
                </ul>
              </div>

              <button
                type="button"
                disabled={isCurrent || busy === cls.id}
                onClick={() => selectClass(cls.id)}
                className="mt-5 w-full rounded-xl bg-gradient-to-r from-cyan-500 to-indigo-500 py-2 text-xs font-semibold text-white hover:from-cyan-400 hover:to-indigo-400 disabled:bg-slate-800 disabled:from-slate-800 disabled:to-slate-800 disabled:text-slate-500"
              >
                {isCurrent
                  ? 'Currently Active'
                  : switchCost === 0
                    ? `Select ${cls.name} (Free)`
                    : `Switch to ${cls.name} (1,000 DM)`}
              </button>
            </div>
          );
        })}
      </div>
    </div>
  );
}

export function MissileLaunchCard({ planet }: { planet: PlanetData }) {
  const { refreshState, pushToast } = useGameStore();
  const ipms = planet.defenses.interplanetary_missile ?? 0;
  const [target, setTarget] = useState<Coordinates>({
    galaxy: planet.galaxy,
    system: planet.system,
    position: 5,
  });
  const [count, setCount] = useState(1);
  const [primaryTarget, setPrimaryTarget] = useState('plasma_turret');

  if (ipms <= 0) return null;

  async function launch() {
    try {
      const res = await apiFetch<{ intercepted: number; survivingIpms: number }>(
        '/api/missiles/launch',
        {
          method: 'POST',
          body: { originPlanetId: planet.id, target, count, primaryTarget },
        },
      );
      pushToast(
        `Launched ${count} IPMs! Intercepted: ${res.intercepted}, Impacted: ${res.survivingIpms}. Check Messages.`,
        'success',
      );
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  return (
    <div className="rounded-2xl border border-rose-500/35 bg-rose-950/20 p-4 text-xs">
      <div className="mb-3 flex items-center justify-between">
        <div className="flex items-center gap-2 font-semibold text-rose-300">
          <Crosshair className="h-4 w-4" /> Interplanetary Missile Strike ({ipms} IPMs Ready)
        </div>
      </div>
      <div className="grid gap-2 sm:grid-cols-6">
        {(['galaxy', 'system', 'position'] as const).map((k) => (
          <input
            key={k}
            type="number"
            min={1}
            value={target[k]}
            onChange={(e) => setTarget({ ...target, [k]: Math.max(1, Number(e.target.value) || 1) })}
            placeholder={k}
            className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-white"
          />
        ))}
        <input
          type="number"
          min={1}
          max={ipms}
          value={count}
          onChange={(e) => setCount(Math.min(ipms, Math.max(1, Number(e.target.value) || 1)))}
          className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1.5 font-mono text-white"
        />
        <select
          value={primaryTarget}
          onChange={(e) => setPrimaryTarget(e.target.value)}
          className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1.5 text-white"
        >
          <option value="plasma_turret">Plasma Turret</option>
          <option value="gauss_cannon">Gauss Cannon</option>
          <option value="heavy_laser">Heavy Laser</option>
          <option value="light_laser">Light Laser</option>
          <option value="rocket_launcher">Rocket Launcher</option>
        </select>
        <button
          type="button"
          onClick={launch}
          className="rounded-xl bg-rose-600 px-3 py-1.5 font-semibold text-white hover:bg-rose-500"
        >
          Fire IPMs
        </button>
      </div>
    </div>
  );
}
