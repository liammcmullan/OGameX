import { useEffect, useState } from 'react';
import { Bot, CheckCheck, Crosshair, FastForward, Mail, PlusCircle, Send, Swords, Trash2 } from 'lucide-react';
import { GAME_OBJECTS_BY_ID, type BattleResult, type UniverseSettings } from '@ogamex/game-core';
import { apiFetch } from '../api';
import { useGameStore, type GameStateData, type PlanetData } from '../store';
import { BattleReportCard } from './BattleReportCard';
import { fmtNum } from './format';

interface MessageItem {
  id: number;
  category: string;
  subject: string;
  body: string;
  payload: Record<string, unknown> | null;
  isRead: boolean;
  createdAt: number;
}

export function MessagesView() {
  const { refreshState, setActiveTab, setSimPrefill, setFleetPrefill, pushToast } = useGameStore();
  const [messages, setMessages] = useState<MessageItem[]>([]);
  const [dmTo, setDmTo] = useState('');
  const [dmBody, setDmBody] = useState('');

  async function sendDm(e: React.FormEvent) {
    e.preventDefault();
    if (!dmTo.trim() || !dmBody.trim()) return;
    try {
      const res = await apiFetch<{ recipient: string }>('/api/messages/dm', {
        method: 'POST',
        body: { toUsername: dmTo, body: dmBody },
      });
      pushToast(`Direct message sent to ${res.recipient}!`, 'success');
      setDmBody('');
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  async function load() {
    const list = await apiFetch<MessageItem[]>('/api/messages');
    setMessages(list);
  }

  useEffect(() => {
    load();
    apiFetch('/api/messages/mark-read', { method: 'POST' }).then(() => refreshState());
  }, [refreshState]);

  async function remove(id: number) {
    await apiFetch(`/api/messages/${id}`, { method: 'DELETE' });
    setMessages((m) => m.filter((x) => x.id !== id));
  }

  return (
    <div className="space-y-3">
      <div className="flex items-center justify-between">
        <h2 className="text-sm font-semibold text-white">Command Inbox ({messages.length})</h2>
        <button
          type="button"
          onClick={load}
          className="inline-flex items-center gap-1 rounded-lg bg-slate-800 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-700"
        >
          <CheckCheck className="h-3.5 w-3.5" /> Refresh
        </button>
      </div>

      {/* Compose 1-on-1 Direct Message */}
      <form
        onSubmit={sendDm}
        className="flex flex-wrap items-center gap-2 rounded-2xl border border-slate-800 bg-slate-900/75 p-3 text-xs"
      >
        <Mail className="h-4 w-4 text-cyan-400" />
        <input
          value={dmTo}
          onChange={(e) => setDmTo(e.target.value)}
          placeholder="Commander username..."
          className="w-44 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
        />
        <input
          value={dmBody}
          onChange={(e) => setDmBody(e.target.value)}
          placeholder="Send a private 1-on-1 direct message..."
          className="min-w-[200px] flex-1 rounded-xl border border-slate-700 bg-slate-950 px-3 py-1.5 text-xs text-white"
        />
        <button
          type="submit"
          className="inline-flex items-center gap-1 rounded-xl bg-cyan-600 px-3.5 py-1.5 font-semibold text-white hover:bg-cyan-500"
        >
          <Send className="h-3.5 w-3.5" /> Send DM
        </button>
      </form>

      {messages.length === 0 ? (
        <div className="rounded-2xl border border-slate-800 bg-slate-900/70 p-6 text-center text-xs text-slate-500">
          No messages yet.
        </div>
      ) : (
        messages.map((m) => (
          <div
            key={m.id}
            className="rounded-2xl border border-slate-800 bg-slate-900/75 p-4 text-xs"
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="mr-2 rounded bg-cyan-500/15 px-2 py-0.5 text-[10px] font-semibold uppercase text-cyan-300">
                  {m.category}
                </span>
                <strong className="text-sm text-white">{m.subject}</strong>
              </div>
              <div className="flex items-center gap-2 text-slate-500">
                <span>{new Date(m.createdAt).toLocaleTimeString()}</span>
                <button
                  type="button"
                  onClick={() => remove(m.id)}
                  className="rounded p-1 hover:bg-rose-500/20 hover:text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
            <p className="mt-2 leading-relaxed text-slate-300">{m.body}</p>
            {m.payload && typeof (m.payload as { dmFromUsername?: string }).dmFromUsername === 'string' && (
              <div className="mt-2 flex justify-end">
                <button
                  type="button"
                  onClick={() => setDmTo(String((m.payload as { dmFromUsername: string }).dmFromUsername))}
                  className="inline-flex items-center gap-1 rounded-lg bg-cyan-500/15 px-2.5 py-1 text-[11px] font-medium text-cyan-200 hover:bg-cyan-500/25"
                >
                  <Send className="h-3 w-3" /> Reply to {String((m.payload as { dmFromUsername: string }).dmFromUsername)}
                </button>
              </div>
            )}

            {m.category === 'combat' && m.payload && Boolean((m.payload as { battle?: BattleResult }).battle) && (
              <BattleReportCard
                battle={(m.payload as { battle: BattleResult }).battle}
                attackerLabel={String((m.payload as { attackerName?: string }).attackerName ?? 'Attacker')}
                defenderLabel={String((m.payload as { defenderName?: string }).defenderName ?? 'Defender')}
              />
            )}

            {m.category === 'espionage' && m.payload && (() => {
              const p = m.payload as {
                targetCoords?: { galaxy: number; system: number; position: number };
                resources?: { metal: number; crystal: number; deuterium: number };
                ships?: Record<string, number> | null;
                defenses?: Record<string, number> | null;
                buildings?: Record<string, number> | null;
                techs?: Record<string, number> | null;
              };
              const shipEntries = Object.entries(p.ships ?? {}).filter(([, c]) => c > 0);
              const defEntries = Object.entries(p.defenses ?? {}).filter(([, c]) => c > 0);
              const lootHalf = p.resources
                ? Math.ceil((p.resources.metal + p.resources.crystal + p.resources.deuterium) * 0.5)
                : 0;
              const lcNeeded = Math.max(1, Math.ceil(lootHalf / 25000));
              const scNeeded = Math.max(1, Math.ceil(lootHalf / 5000));
              return (
                <div className="mt-3 space-y-2.5 rounded-xl border border-slate-800 bg-slate-950/75 p-3">
                  {p.resources && (
                    <div className="flex flex-wrap gap-3 font-mono text-[11px]">
                      <span className="text-slate-300">Metal: {fmtNum(p.resources.metal)}</span>
                      <span className="text-cyan-300">Crystal: {fmtNum(p.resources.crystal)}</span>
                      <span className="text-emerald-300">Deut: {fmtNum(p.resources.deuterium)}</span>
                    </div>
                  )}
                  <div className="grid gap-2 sm:grid-cols-2">
                    {p.ships !== null && (
                      <div className="rounded-lg bg-slate-900/70 p-2">
                        <div className="mb-1 text-[10px] font-semibold uppercase text-cyan-400">Ships</div>
                        {shipEntries.length === 0 ? (
                          <div className="text-[11px] text-slate-500">None detected</div>
                        ) : (
                          shipEntries.map(([id, c]) => (
                            <div key={id} className="flex justify-between font-mono text-[11px]">
                              <span className="text-slate-300">{GAME_OBJECTS_BY_ID[id]?.name ?? id}</span>
                              <span>{fmtNum(c)}</span>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                    {p.defenses !== null && (
                      <div className="rounded-lg bg-slate-900/70 p-2">
                        <div className="mb-1 text-[10px] font-semibold uppercase text-amber-400">Defenses</div>
                        {defEntries.length === 0 ? (
                          <div className="text-[11px] text-slate-500">None detected</div>
                        ) : (
                          defEntries.map(([id, c]) => (
                            <div key={id} className="flex justify-between font-mono text-[11px]">
                              <span className="text-slate-300">{GAME_OBJECTS_BY_ID[id]?.name ?? id}</span>
                              <span>{fmtNum(c)}</span>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap justify-end gap-2">
                    {p.targetCoords && (
                      <button
                        type="button"
                        onClick={() => {
                          setFleetPrefill({
                            target: p.targetCoords!,
                            missionType: 'attack',
                            ships: { large_cargo: lcNeeded, small_cargo: scNeeded },
                          });
                          pushToast(
                            `Pre-filled raid for ~${fmtNum(lootHalf)} loot (${lcNeeded} LC / ${scNeeded} SC suggested).`,
                            'info',
                          );
                          setActiveTab('fleet');
                        }}
                        className="inline-flex items-center gap-1 rounded-lg bg-rose-600/80 px-3 py-1 text-xs font-medium text-white hover:bg-rose-500"
                      >
                        <Crosshair className="h-3.5 w-3.5" /> Auto-Cargo Raid ({lcNeeded} LC)
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => {
                        setSimPrefill({
                          defenderUnits: { ...(p.ships ?? {}), ...(p.defenses ?? {}) },
                          defenderTechs: p.techs ?? {},
                          defenderResources: p.resources,
                        });
                        setActiveTab('simulator');
                      }}
                      className="inline-flex items-center gap-1 rounded-lg bg-indigo-600 px-3 py-1 text-xs font-medium text-white hover:bg-indigo-500"
                    >
                      <Swords className="h-3.5 w-3.5" /> Simulate Battle
                    </button>
                  </div>
                </div>
              );
            })()}
          </div>
        ))
      )}
    </div>
  );
}

interface HighscoreRow {
  id: number;
  username: string;
  is_bot: number;
  bot_personality: string | null;
  score_economy: number;
  score_research: number;
  score_military: number;
  score_total: number;
}

interface ChatItem {
  id: number;
  username: string;
  body: string;
  created_at: number;
}

export function HighscoresChatView({ state }: { state: GameStateData }) {
  const { liveChat, setLiveChat, onlineUsers, pushToast } = useGameStore();
  const [scores, setScores] = useState<HighscoreRow[]>([]);
  const [text, setText] = useState('');
  const [dmTarget, setDmTarget] = useState<{ id: number; username: string } | null>(null);
  const [dmText, setDmText] = useState('');
  const onlineIds = new Set(onlineUsers.map((u) => u.id));

  async function sendQuickDm(e: React.FormEvent) {
    e.preventDefault();
    if (!dmTarget || !dmText.trim()) return;
    try {
      await apiFetch('/api/messages/dm', {
        method: 'POST',
        body: { toUserId: dmTarget.id, body: dmText },
      });
      pushToast(`DM sent to ${dmTarget.username}!`, 'success');
      setDmText('');
      setDmTarget(null);
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  useEffect(() => {
    apiFetch<HighscoreRow[]>('/api/highscores').then(setScores).catch(() => {});
    apiFetch<ChatItem[]>('/api/chat').then(setLiveChat).catch(() => {});
  }, [setLiveChat]);

  async function sendChat(e: React.FormEvent) {
    e.preventDefault();
    if (!text.trim()) return;
    const msg = await apiFetch<ChatItem>('/api/chat', {
      method: 'POST',
      body: { body: text },
    });
    if (!liveChat.some((c) => c.id === msg.id)) {
      setLiveChat([...liveChat, msg]);
    }
    setText('');
  }

  return (
    <div className="grid gap-6 lg:grid-cols-3">
      <div className="overflow-x-auto rounded-2xl border border-slate-800 bg-slate-900/75 lg:col-span-2">
        <table className="w-full text-left text-xs">
          <thead className="border-b border-slate-800 bg-slate-950/60 text-slate-400">
            <tr>
              <th className="px-4 py-3">#</th>
              <th className="px-4 py-3">Empire</th>
              <th className="px-4 py-3 text-right">Economy</th>
              <th className="px-4 py-3 text-right">Research</th>
              <th className="px-4 py-3 text-right">Military</th>
              <th className="px-4 py-3 text-right">Total</th>
            </tr>
          </thead>
          <tbody className="divide-y divide-slate-800/70">
            {scores.map((row, idx) => (
              <tr
                key={row.id}
                className={row.id === state.user.id ? 'bg-cyan-500/10' : 'hover:bg-slate-800/30'}
              >
                <td className="px-4 py-2.5 font-mono text-slate-400">{idx + 1}</td>
                <td className="px-4 py-2.5 font-medium text-white">
                  <div className="flex items-center gap-2">
                    {row.is_bot === 0 && (
                      <span
                        className={`h-2 w-2 rounded-full ${
                          onlineIds.has(row.id) ? 'bg-emerald-400 shadow-sm shadow-emerald-400/70' : 'bg-slate-700'
                        }`}
                        title={onlineIds.has(row.id) ? 'Online Now' : 'Offline'}
                      />
                    )}
                    <span>{row.username}</span>
                    {row.is_bot === 1 && (
                      <span className="inline-flex items-center gap-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                        <Bot className="h-3 w-3" /> AI
                      </span>
                    )}
                    {row.is_bot === 0 && row.id !== state.user.id && (
                      <button
                        type="button"
                        onClick={() => setDmTarget({ id: row.id, username: row.username })}
                        className="rounded p-1 text-slate-400 hover:bg-cyan-500/20 hover:text-cyan-300"
                        title={`Send Direct Message to ${row.username}`}
                      >
                        <Mail className="h-3 w-3" />
                      </button>
                    )}
                  </div>
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-emerald-300">
                  {fmtNum(row.score_economy)}
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-cyan-300">
                  {fmtNum(row.score_research)}
                </td>
                <td className="px-4 py-2.5 text-right font-mono text-amber-300">
                  {fmtNum(row.score_military)}
                </td>
                <td className="px-4 py-2.5 text-right font-mono font-bold text-white">
                  {fmtNum(row.score_total)}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="flex flex-col rounded-2xl border border-slate-800 bg-slate-900/75 p-4">
        <h3 className="mb-2 flex items-center justify-between text-xs font-semibold uppercase tracking-wider text-slate-400">
          <span>Universe Comms</span>
          <span className="inline-flex items-center gap-1 text-[10px] font-normal text-emerald-400">
            <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" /> {onlineUsers.length} Online
          </span>
        </h3>
        {onlineUsers.length > 0 && (
          <div className="mb-3 flex flex-wrap gap-1.5 border-b border-slate-800/80 pb-2.5">
            {onlineUsers.map((u) => (
              <button
                key={u.id}
                type="button"
                disabled={u.id === state.user.id}
                onClick={() => setDmTarget({ id: u.id, username: u.username })}
                className="inline-flex items-center gap-1 rounded-full border border-emerald-500/30 bg-emerald-950/30 px-2 py-0.5 text-[10px] text-emerald-200 hover:bg-emerald-900/40 disabled:cursor-default disabled:opacity-80"
                title={u.id === state.user.id ? 'You (Online)' : `Click to DM ${u.username}`}
              >
                <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                {u.username}
              </button>
            ))}
          </div>
        )}
        {dmTarget && (
          <form
            onSubmit={sendQuickDm}
            className="mb-3 flex items-center gap-1.5 rounded-xl border border-cyan-500/35 bg-cyan-950/30 p-2 text-xs"
          >
            <input
              value={dmText}
              onChange={(e) => setDmText(e.target.value)}
              placeholder={`DM to ${dmTarget.username}...`}
              className="min-w-0 flex-1 bg-transparent text-xs text-white placeholder-slate-400 focus:outline-none"
            />
            <button
              type="submit"
              className="rounded-lg bg-cyan-600 px-2 py-1 text-[11px] font-semibold text-white hover:bg-cyan-500"
            >
              Send
            </button>
            <button
              type="button"
              onClick={() => setDmTarget(null)}
              className="rounded-lg px-1.5 py-1 text-[11px] text-slate-400 hover:text-white"
            >
              ×
            </button>
          </form>
        )}
        <div className="mb-3 flex-1 space-y-2 overflow-y-auto pr-1 text-xs" style={{ maxHeight: 360 }}>
          {liveChat.length === 0 ? (
            <div className="text-slate-500">No transmissions yet.</div>
          ) : (
            liveChat.map((c) => (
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
        <form onSubmit={sendChat} className="flex gap-2">
          <input
            value={text}
            onChange={(e) => setText(e.target.value)}
            placeholder="Transmit message..."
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
  );
}

export function AdminView({
  state,
  planet,
}: {
  state: GameStateData;
  planet: PlanetData;
}) {
  const { refreshState, pushToast } = useGameStore();
  const [form, setForm] = useState<UniverseSettings>(state.settings);
  const [aiName, setAiName] = useState('');
  const [aiPersonality, setAiPersonality] = useState<'miner' | 'raider' | 'balanced'>('raider');
  const [aiTier, setAiTier] = useState<'starter' | 'midgame' | 'titan'>('midgame');
  const [confirmReset, setConfirmReset] = useState(false);
  const [overseers, setOverseers] = useState<
    {
      userId: number;
      username: string;
      isAdmin: boolean;
      score: number;
      granted: boolean;
      enabled: boolean;
      role: 'general' | 'consultant' | 'overseer';
      scope: 'empire' | 'planet';
    }[]
  >([]);

  async function loadOverseers() {
    try {
      const list = await apiFetch<typeof overseers>('/api/admin/overseers');
      setOverseers(list);
    } catch {
      // ignore
    }
  }

  useEffect(() => {
    loadOverseers();
  }, []);

  async function updatePlayerOverseer(
    userId: number,
    payload: {
      granted?: boolean;
      enabled?: boolean;
      role?: 'general' | 'consultant' | 'overseer';
    },
  ) {
    try {
      await apiFetch(`/api/admin/overseers/${userId}`, { method: 'POST', body: payload });
      pushToast('Updated commander AI Overseer settings.', 'success');
      await Promise.all([loadOverseers(), refreshState()]);
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  async function runOverseerTickNow() {
    const res = await apiFetch<{ actionsTaken: number }>('/api/admin/overseer-tick', { method: 'POST' });
    pushToast(`AI Overseers executed ${res.actionsTaken} guardian actions.`, 'info');
    refreshState();
  }

  async function saveSettings(next: UniverseSettings) {
    setForm(next);
    await apiFetch('/api/admin/settings', { method: 'POST', body: next });
    pushToast('Universe settings updated.', 'success');
    refreshState();
  }

  async function grantResources() {
    await apiFetch('/api/admin/grant', {
      method: 'POST',
      body: { planetId: planet.id, metal: 100000, crystal: 75000, deuterium: 40000 },
    });
    pushToast(`Granted 100k M / 75k C / 40k D to ${planet.name}.`, 'success');
    refreshState();
  }

  async function fastForward() {
    await apiFetch('/api/admin/fast-forward', { method: 'POST' });
    pushToast('All active queues completed!', 'success');
    refreshState();
  }

  async function spawnAi() {
    try {
      const res = await apiFetch<{ username: string; coords: { galaxy: number; system: number; position: number } }>(
        '/api/admin/spawn-ai',
        { method: 'POST', body: { username: aiName || undefined, personality: aiPersonality, tier: aiTier } },
      );
      setAiName('');
      pushToast(
        `Spawned ${res.username} at [${res.coords.galaxy}:${res.coords.system}:${res.coords.position}]!`,
        'success',
      );
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  async function triggerAiTick() {
    const res = await apiFetch<{ actionsTaken: number }>('/api/admin/ai-tick', { method: 'POST' });
    pushToast(`AI empires executed ${res.actionsTaken} actions.`, 'info');
    refreshState();
  }

  async function spawnEvent(eventType: 'pirate_boss' | 'gold_rush' | 'solar_flare') {
    try {
      await apiFetch('/api/admin/spawn-event', { method: 'POST', body: { eventType } });
      pushToast(`Spawned Galactic Event (${eventType.replace('_', ' ')})!`, 'success');
      refreshState();
    } catch (err) {
      pushToast((err as Error).message, 'error');
    }
  }

  async function resetUniverse() {
    await apiFetch('/api/admin/reset-universe', { method: 'POST' });
    setConfirmReset(false);
    pushToast('Universe reset complete! Fresh Homeworld assigned.', 'success');
    refreshState();
  }

  return (
    <div className="space-y-6">
      <div className="rounded-2xl border border-amber-500/30 bg-slate-900/80 p-5">
        <h2 className="mb-3 text-sm font-semibold text-amber-300">Quick Universe Presets</h2>
        <div className="flex flex-wrap gap-2">
          {[
            { label: 'Classic (1x)', eco: 1, flt: 1, res: 1 },
            { label: 'Relaxed (5x / 2x)', eco: 5, flt: 2, res: 5 },
            { label: 'Solo Sandbox (10x / 5x)', eco: 10, flt: 5, res: 10 },
            { label: 'Weekend Blitz (50x / 15x)', eco: 50, flt: 15, res: 50 },
          ].map((p) => (
            <button
              key={p.label}
              type="button"
              onClick={() =>
                saveSettings({
                  ...form,
                  economySpeed: p.eco,
                  fleetSpeed: p.flt,
                  researchSpeed: p.res,
                })
              }
              className="rounded-xl bg-slate-800 px-3.5 py-2 text-xs font-medium text-slate-200 hover:bg-amber-500/20 hover:text-amber-200"
            >
              {p.label}
            </button>
          ))}
        </div>
      </div>

      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/75 p-5 text-xs">
          <h3 className="text-sm font-semibold text-white">Live Speed & AI Tuning</h3>
          <label className="block">
            <span className="text-slate-400">Economy Speed: {form.economySpeed}x</span>
            <input
              type="range"
              min={1}
              max={100}
              value={form.economySpeed}
              onChange={(e) => setForm({ ...form, economySpeed: Number(e.target.value) })}
              className="mt-1 w-full accent-cyan-400"
            />
          </label>
          <label className="block">
            <span className="text-slate-400">Fleet Speed: {form.fleetSpeed}x</span>
            <input
              type="range"
              min={1}
              max={30}
              value={form.fleetSpeed}
              onChange={(e) => setForm({ ...form, fleetSpeed: Number(e.target.value) })}
              className="mt-1 w-full accent-cyan-400"
            />
          </label>
          <label className="block">
            <span className="text-slate-400">Research Speed: {form.researchSpeed}x</span>
            <input
              type="range"
              min={1}
              max={100}
              value={form.researchSpeed}
              onChange={(e) => setForm({ ...form, researchSpeed: Number(e.target.value) })}
              className="mt-1 w-full accent-cyan-400"
            />
          </label>
          <label className="block">
            <span className="text-slate-400">
              Beginner Immunity Threshold: {form.newbieProtectionPoints ?? 500} pts (0 = off)
            </span>
            <input
              type="range"
              min={0}
              max={5000}
              step={100}
              value={form.newbieProtectionPoints ?? 500}
              onChange={(e) =>
                setForm({ ...form, newbieProtectionPoints: Number(e.target.value) })
              }
              className="mt-1 w-full accent-emerald-400"
            />
          </label>
          <div className="flex items-center justify-between pt-2">
            <label className="flex items-center gap-2 text-slate-300">
              <input
                type="checkbox"
                checked={form.aiEnabled}
                onChange={(e) => setForm({ ...form, aiEnabled: e.target.checked })}
              />
              AI Bot Empires Active
            </label>
            <select
              value={form.aiAggression}
              onChange={(e) =>
                setForm({
                  ...form,
                  aiAggression: e.target.value as UniverseSettings['aiAggression'],
                })
              }
              className="rounded-lg border border-slate-700 bg-slate-950 px-2.5 py-1 text-xs"
            >
              <option value="passive">Passive AI</option>
              <option value="normal">Normal AI</option>
              <option value="aggressive">Aggressive AI</option>
            </select>
          </div>
          <button
            type="button"
            onClick={() => saveSettings(form)}
            className="mt-2 rounded-xl bg-cyan-600 px-4 py-2 font-semibold text-white hover:bg-cyan-500"
          >
            Save Universe Config
          </button>
        </div>

        <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/75 p-5 text-xs">
          <h3 className="text-sm font-semibold text-white">Sandbox Admin Tools</h3>
          <p className="text-slate-400">
            Test fleets, tech trees, or fast-forward builds on <strong>{planet.name}</strong>.
          </p>
          <div className="flex flex-col gap-2.5 pt-1">
            <button
              type="button"
              onClick={grantResources}
              className="flex items-center justify-center gap-2 rounded-xl bg-emerald-600/20 px-4 py-2.5 font-semibold text-emerald-200 ring-1 ring-emerald-500/40 hover:bg-emerald-600/30"
            >
              <PlusCircle className="h-4 w-4" /> Grant +100k M / +75k C / +40k D
            </button>
            <button
              type="button"
              onClick={fastForward}
              className="flex items-center justify-center gap-2 rounded-xl bg-indigo-600/20 px-4 py-2.5 font-semibold text-indigo-200 ring-1 ring-indigo-500/40 hover:bg-indigo-600/30"
            >
              <FastForward className="h-4 w-4" /> Complete All Active Queues Instantly
            </button>
            <button
              type="button"
              onClick={triggerAiTick}
              className="flex items-center justify-center gap-2 rounded-xl bg-amber-600/20 px-4 py-2.5 font-semibold text-amber-200 ring-1 ring-amber-500/40 hover:bg-amber-600/30"
            >
              <Bot className="h-4 w-4" /> Run AI Bot Decision Cycle Now
            </button>
            <div className="border-t border-slate-800 pt-2.5">
              <div className="mb-1.5 text-[11px] font-semibold text-slate-400">
                Trigger Dynamic Galactic Event
              </div>
              <div className="grid grid-cols-3 gap-1.5">
                <button
                  type="button"
                  onClick={() => spawnEvent('pirate_boss')}
                  className="rounded-lg bg-rose-500/15 px-2 py-1.5 text-[11px] font-medium text-rose-200 ring-1 ring-rose-500/30 hover:bg-rose-500/25"
                >
                  Pirate Boss
                </button>
                <button
                  type="button"
                  onClick={() => spawnEvent('gold_rush')}
                  className="rounded-lg bg-amber-500/15 px-2 py-1.5 text-[11px] font-medium text-amber-200 ring-1 ring-amber-500/30 hover:bg-amber-500/25"
                >
                  Gold Rush
                </button>
                <button
                  type="button"
                  onClick={() => spawnEvent('solar_flare')}
                  className="rounded-lg bg-cyan-500/15 px-2 py-1.5 text-[11px] font-medium text-cyan-200 ring-1 ring-cyan-500/30 hover:bg-cyan-500/25"
                >
                  Solar Flare
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Spawn AI & Reset Universe */}
      <div className="grid gap-4 md:grid-cols-2">
        <div className="space-y-3 rounded-2xl border border-slate-800 bg-slate-900/75 p-5 text-xs">
          <h3 className="text-sm font-semibold text-cyan-300">Spawn New AI Empire</h3>
          <input
            value={aiName}
            onChange={(e) => setAiName(e.target.value)}
            placeholder="Custom empire name (optional)"
            className="w-full rounded-xl border border-slate-700 bg-slate-950 px-3 py-2 text-xs text-white"
          />
          <div className="grid grid-cols-2 gap-2">
            <select
              value={aiPersonality}
              onChange={(e) => setAiPersonality(e.target.value as 'miner' | 'raider' | 'balanced')}
              className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
            >
              <option value="miner">Miner (Economic)</option>
              <option value="raider">Raider (Aggressive)</option>
              <option value="balanced">Balanced (Expansion)</option>
            </select>
            <select
              value={aiTier}
              onChange={(e) => setAiTier(e.target.value as 'starter' | 'midgame' | 'titan')}
              className="rounded-xl border border-slate-700 bg-slate-950 px-2.5 py-2 text-xs text-white"
            >
              <option value="starter">Starter Tier</option>
              <option value="midgame">Midgame Tier</option>
              <option value="titan">Titan Boss Tier</option>
            </select>
          </div>
          <button
            type="button"
            onClick={spawnAi}
            className="flex w-full items-center justify-center gap-2 rounded-xl bg-cyan-600 px-4 py-2 font-semibold text-white hover:bg-cyan-500"
          >
            <Bot className="h-4 w-4" /> Spawn AI Empire
          </button>
        </div>

        <div className="space-y-3 rounded-2xl border border-rose-500/30 bg-rose-950/15 p-5 text-xs">
          <h3 className="text-sm font-semibold text-rose-300">Danger Zone: Reset Universe</h3>
          <p className="text-slate-400">
            Wipes all planets, fleets, debris, and AI empires, then re-seeds a fresh galaxy while
            preserving human accounts and admin status.
          </p>
          {!confirmReset ? (
            <button
              type="button"
              onClick={() => setConfirmReset(true)}
              className="rounded-xl bg-rose-600/20 px-4 py-2 font-semibold text-rose-200 ring-1 ring-rose-500/40 hover:bg-rose-600/30"
            >
              Reset Universe...
            </button>
          ) : (
            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={resetUniverse}
                className="rounded-xl bg-rose-600 px-4 py-2 font-semibold text-white hover:bg-rose-500"
              >
                Confirm Full Reset
              </button>
              <button
                type="button"
                onClick={() => setConfirmReset(false)}
                className="rounded-xl bg-slate-800 px-3 py-2 text-slate-300 hover:bg-slate-700"
              >
                Cancel
              </button>
            </div>
          )}
        </div>
      </div>

      {/* Admin AI General / Consultant / Overseer Access Control */}
      <div className="rounded-2xl border border-emerald-500/35 bg-slate-900/80 p-5 text-xs">
        <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-emerald-300">
              AI General / Consultant / Overseer — Away-Mode Access Control
            </h3>
            <p className="mt-0.5 text-slate-400">
              Grant human commanders permission to delegate colony defense, auto fleet-saving, and economy upkeep to an AI guardian while away.
            </p>
          </div>
          <button
            type="button"
            onClick={runOverseerTickNow}
            className="rounded-xl bg-emerald-600/20 px-3 py-1.5 font-semibold text-emerald-200 ring-1 ring-emerald-500/40 hover:bg-emerald-600/30"
          >
            Run AI Overseer Cycle Now
          </button>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-slate-800 text-slate-400">
              <tr>
                <th className="py-2 pr-3">Commander</th>
                <th className="py-2 pr-3">Access</th>
                <th className="py-2 pr-3">Directive Role</th>
                <th className="py-2 pr-3">Status</th>
                <th className="py-2 text-right">Admin Actions</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800/70">
              {overseers.map((ov) => (
                <tr key={ov.userId}>
                  <td className="py-2.5 pr-3 font-semibold text-white">
                    {ov.username}{' '}
                    {ov.isAdmin && (
                      <span className="ml-1 rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] text-amber-300">
                        Admin
                      </span>
                    )}
                  </td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase ${
                        ov.granted ? 'bg-emerald-500/20 text-emerald-300' : 'bg-slate-800 text-slate-400'
                      }`}
                    >
                      {ov.granted ? 'Granted' : 'Not Granted'}
                    </span>
                  </td>
                  <td className="py-2.5 pr-3">
                    <select
                      value={ov.role}
                      disabled={!ov.granted}
                      onChange={(e) =>
                        updatePlayerOverseer(ov.userId, {
                          role: e.target.value as 'general' | 'consultant' | 'overseer',
                        })
                      }
                      className="rounded-lg border border-slate-700 bg-slate-950 px-2 py-1 text-[11px] text-white disabled:opacity-40"
                    >
                      <option value="general">AI General (Guardian)</option>
                      <option value="consultant">AI Consultant (Economy)</option>
                      <option value="overseer">AI Overseer (Full)</option>
                    </select>
                  </td>
                  <td className="py-2.5 pr-3">
                    <span
                      className={`text-[11px] font-medium ${
                        ov.enabled ? 'text-emerald-300' : 'text-slate-500'
                      }`}
                    >
                      {ov.enabled ? 'Guarding Active' : 'Standby'}
                    </span>
                  </td>
                  <td className="py-2.5 text-right">
                    <div className="inline-flex gap-1.5">
                      {!ov.isAdmin && (
                        <button
                          type="button"
                          onClick={() => updatePlayerOverseer(ov.userId, { granted: !ov.granted })}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-medium ${
                            ov.granted
                              ? 'bg-rose-500/15 text-rose-300 hover:bg-rose-500/25'
                              : 'bg-cyan-500/20 text-cyan-200 hover:bg-cyan-500/30'
                          }`}
                        >
                          {ov.granted ? 'Revoke' : 'Grant Access'}
                        </button>
                      )}
                      {ov.granted && (
                        <button
                          type="button"
                          onClick={() => updatePlayerOverseer(ov.userId, { enabled: !ov.enabled })}
                          className={`rounded-lg px-2.5 py-1 text-[11px] font-semibold ${
                            ov.enabled
                              ? 'bg-amber-500/20 text-amber-200 hover:bg-amber-500/30'
                              : 'bg-emerald-600 text-white hover:bg-emerald-500'
                          }`}
                        >
                          {ov.enabled ? 'Set Standby' : 'Engage Guard'}
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </div>
    </div>
  );
}
