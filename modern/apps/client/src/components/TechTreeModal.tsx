import { useEffect, useMemo, useRef, useState } from 'react';
import {
  GAME_OBJECTS,
  GAME_OBJECTS_BY_ID,
  checkRequirements,
  type ObjectCategory,
} from '@ogamex/game-core';
import { CheckCircle2, GitBranch, Lock, Search, X } from 'lucide-react';
import type { GameStateData, PlanetData } from '../store';

interface TechTreeModalProps {
  open: boolean;
  onClose: () => void;
  state: GameStateData;
  planet: PlanetData;
}

const CATEGORIES: { id: ObjectCategory; label: string }[] = [
  { id: 'resource', label: 'Resources' },
  { id: 'facility', label: 'Facilities' },
  { id: 'research', label: 'Research' },
  { id: 'ship', label: 'Ships' },
  { id: 'defense', label: 'Defenses' },
];

export function TechTreeModal({ open, onClose, state, planet }: TechTreeModalProps) {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [tab, setTab] = useState<ObjectCategory>('ship');
  const [query, setQuery] = useState('');
  const [highlightId, setHighlightId] = useState<string | null>(null);

  useEffect(() => {
    const d = dialogRef.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    else if (!open && d.open) d.close();
  }, [open]);

  // Reverse unlock map: objectId -> list of objects that depend on it
  const unlocksMap = useMemo(() => {
    const map: Record<string, { id: string; name: string; reqLevel: number }[]> = {};
    for (const obj of GAME_OBJECTS) {
      for (const req of obj.requirements) {
        if (!map[req.id]) map[req.id] = [];
        map[req.id].push({ id: obj.id, name: obj.name, reqLevel: req.level });
      }
    }
    return map;
  }, []);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    return GAME_OBJECTS.filter((o) => {
      if (q) return o.name.toLowerCase().includes(q) || o.id.includes(q);
      return o.category === tab;
    });
  }, [tab, query]);

  function getCurrentLevel(id: string): number {
    const def = GAME_OBJECTS_BY_ID[id];
    if (!def) return 0;
    if (def.category === 'research') return state.user.techs[id] ?? 0;
    if (def.category === 'ship') return planet.ships[id] ?? 0;
    if (def.category === 'defense') return planet.defenses[id] ?? 0;
    return planet.buildings[id] ?? 0;
  }

  function jumpToObject(id: string) {
    const def = GAME_OBJECTS_BY_ID[id];
    if (!def) return;
    setQuery('');
    setTab(def.category);
    setHighlightId(id);
    window.setTimeout(() => setHighlightId((cur) => (cur === id ? null : cur)), 2000);
  }

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="m-auto max-h-[88vh] w-full max-w-4xl overflow-hidden rounded-2xl border border-cyan-500/30 bg-slate-900 p-0 text-slate-100 shadow-2xl shadow-cyan-950/60"
    >
      <div className="flex items-center justify-between border-b border-slate-800 px-5 py-4">
        <div className="flex items-center gap-2 text-cyan-300">
          <GitBranch className="h-5 w-5" />
          <h2 className="text-base font-bold tracking-wide">Interactive Tech Tree</h2>
          <span className="rounded-md bg-slate-800 px-2 py-0.5 text-[11px] text-slate-400">
            {planet.name}
          </span>
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Category Tabs + Search */}
      <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-800 bg-slate-950/60 px-5 py-3">
        <div className="flex flex-wrap gap-1.5">
          {CATEGORIES.map((c) => (
            <button
              key={c.id}
              type="button"
              onClick={() => {
                setQuery('');
                setTab(c.id);
              }}
              className={`rounded-lg px-3 py-1.5 text-xs font-semibold transition ${
                !query && tab === c.id
                  ? 'bg-cyan-500/20 text-cyan-200 ring-1 ring-cyan-500/50'
                  : 'bg-slate-900 text-slate-400 hover:text-white'
              }`}
            >
              {c.label}
            </button>
          ))}
        </div>

        <div className="relative">
          <Search className="pointer-events-none absolute top-2 left-2.5 h-3.5 w-3.5 text-slate-500" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="Search any tech or ship..."
            className="w-52 rounded-lg border border-slate-700 bg-slate-900 py-1.5 pr-3 pl-8 text-xs text-white placeholder-slate-500 focus:border-cyan-400 focus:outline-none"
          />
        </div>
      </div>

      {/* Tree Grid */}
      <div className="max-h-[64vh] overflow-y-auto p-5">
        <div className="grid gap-3 sm:grid-cols-2">
          {filtered.map((obj) => {
            const reqStatus = checkRequirements(obj.id, planet.buildings, state.user.techs);
            const cur = getCurrentLevel(obj.id);
            const unlocks = unlocksMap[obj.id] ?? [];
            const isHighlighted = highlightId === obj.id;

            return (
              <div
                key={obj.id}
                className={`rounded-xl border p-3.5 text-xs transition ${
                  isHighlighted
                    ? 'border-cyan-400 bg-cyan-950/40 ring-2 ring-cyan-400/50'
                    : reqStatus.met
                      ? 'border-slate-800 bg-slate-950/70'
                      : 'border-amber-500/20 bg-slate-950/50'
                }`}
              >
                <div className="flex items-start gap-3">
                  <img
                    src={`/assets/objects/${obj.id}.webp`}
                    alt={obj.name}
                    className="h-12 w-12 shrink-0 rounded-lg border border-slate-700/80 object-cover"
                  />
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-semibold text-white">{obj.name}</span>
                      <span
                        className={`inline-flex items-center gap-1 rounded px-1.5 py-0.5 font-mono text-[10px] ${
                          reqStatus.met
                            ? 'bg-emerald-500/15 text-emerald-300'
                            : 'bg-amber-500/15 text-amber-300'
                        }`}
                      >
                        {reqStatus.met ? (
                          <CheckCircle2 className="h-3 w-3" />
                        ) : (
                          <Lock className="h-3 w-3" />
                        )}
                        {obj.category === 'ship' || obj.category === 'defense'
                          ? `Owned: ${cur}`
                          : `Lv.${cur}`}
                      </span>
                    </div>

                    {/* Prerequisites */}
                    <div className="mt-2">
                      <div className="text-[10px] uppercase tracking-wider text-slate-500">
                        Requires
                      </div>
                      {obj.requirements.length === 0 ? (
                        <div className="mt-0.5 text-[11px] text-slate-500">None (Base tier)</div>
                      ) : (
                        <div className="mt-1 flex flex-wrap gap-1">
                          {obj.requirements.map((r) => {
                            const have = getCurrentLevel(r.id);
                            const met = have >= r.level;
                            const rName = GAME_OBJECTS_BY_ID[r.id]?.name ?? r.id;
                            return (
                              <button
                                key={r.id}
                                type="button"
                                onClick={() => jumpToObject(r.id)}
                                className={`rounded-md px-2 py-0.5 text-[10px] font-medium transition hover:brightness-125 ${
                                  met
                                    ? 'bg-emerald-500/15 text-emerald-300 ring-1 ring-emerald-500/30'
                                    : 'bg-amber-500/15 text-amber-200 ring-1 ring-amber-500/30'
                                }`}
                                title="Click to inspect prerequisite"
                              >
                                {rName} {have}/{r.level}
                              </button>
                            );
                          })}
                        </div>
                      )}
                    </div>

                    {/* Unlocks */}
                    {unlocks.length > 0 && (
                      <div className="mt-2">
                        <div className="text-[10px] uppercase tracking-wider text-slate-500">
                          Unlocks
                        </div>
                        <div className="mt-1 flex flex-wrap gap-1">
                          {unlocks.slice(0, 6).map((u) => (
                            <button
                              key={u.id}
                              type="button"
                              onClick={() => jumpToObject(u.id)}
                              className="rounded-md bg-indigo-500/15 px-1.5 py-0.5 text-[10px] text-indigo-200 hover:bg-indigo-500/25"
                            >
                              {u.name} (Lv.{u.reqLevel})
                            </button>
                          ))}
                          {unlocks.length > 6 && (
                            <span className="text-[10px] text-slate-500">
                              +{unlocks.length - 6} more
                            </span>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </dialog>
  );
}
