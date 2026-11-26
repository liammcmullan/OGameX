import { useEffect, useMemo, useRef, useState } from 'react';
import { Globe2, Orbit, Rocket, Search, ShieldAlert, Terminal, Volume2, X } from 'lucide-react';
import { apiFetch } from '../api';
import { useGameStore, type GameStateData, type NavTab, type PlanetData } from '../store';

interface PaletteAction {
  id: string;
  group: 'Navigation' | 'Colonies' | 'Quick Actions' | 'Universe Search';
  label: string;
  hint?: string;
  run: () => void;
}

const NAV_COMMANDS: { tab: NavTab; label: string; keywords: string }[] = [
  { tab: 'overview', label: 'Overview', keywords: 'home dashboard planet' },
  { tab: 'resources', label: 'Resources', keywords: 'mines metal crystal deuterium solar roi' },
  { tab: 'facilities', label: 'Facilities', keywords: 'robotics shipyard lab nanite silo space dock' },
  { tab: 'research', label: 'Research', keywords: 'tech energy laser weapons drives astrophysics' },
  { tab: 'shipyard', label: 'Shipyard', keywords: 'ships cruiser fighter cargo recycler deathstar' },
  { tab: 'defense', label: 'Defense', keywords: 'turrets plasma rocket shield missiles' },
  { tab: 'fleet', label: 'Fleet Dispatch', keywords: 'attack acs moon destruction expedition transport' },
  { tab: 'galaxy', label: 'Galaxy Map & 2D Starmap', keywords: 'radar systems sector stars' },
  { tab: 'events', label: 'Galactic Events & Pirate Bosses', keywords: 'boss gold rush solar flare' },
  { tab: 'directives', label: 'Imperial Directives & Titles', keywords: 'achievements milestones dm' },
  { tab: 'moons', label: 'Moons', keywords: 'phalanx jump gate lunar base' },
  { tab: 'classes', label: 'Character Classes', keywords: 'collector general discoverer' },
  { tab: 'merchant', label: 'Merchant', keywords: 'trade resources dark matter' },
  { tab: 'alliances', label: 'Alliances', keywords: 'clan guild diplomacy' },
  { tab: 'empire', label: 'Empire View & Supply Routes', keywords: 'convoys score graph analytics' },
  { tab: 'simulator', label: 'Combat Simulator', keywords: 'sim battle monte carlo' },
  { tab: 'messages', label: 'Messages & Reports', keywords: 'inbox combat espionage mail' },
  { tab: 'utilities', label: 'Intel, Notes & Bookmarks', keywords: 'search notes targets' },
  { tab: 'highscores', label: 'Rankings & Galactic Chat', keywords: 'leaderboard comms' },
];

export function CommandPaletteModal({
  open,
  onClose,
  state,
  planet,
  onOpenTechTree,
}: {
  open: boolean;
  onClose: () => void;
  state: GameStateData;
  planet: PlanetData;
  onOpenTechTree: () => void;
}) {
  const {
    setActiveTab,
    setActivePlanet,
    toggleDynamicBg,
    toggleSound,
    pushToast,
    refreshState,
    setFleetPrefill,
  } = useGameStore();
  const dialogRef = useRef<HTMLDialogElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [query, setQuery] = useState('');
  const [activeIdx, setActiveIdx] = useState(0);
  const [searchResults, setSearchResults] = useState<{
    users: { id: number; username: string; score_total: number }[];
    planets: { id: number; name: string; galaxy: number; system: number; position: number; username: string }[];
  }>({ users: [], planets: [] });

  useEffect(() => {
    const dlg = dialogRef.current;
    if (!dlg) return;
    if (open && !dlg.open) {
      setQuery('');
      setActiveIdx(0);
      dlg.showModal();
      window.setTimeout(() => inputRef.current?.focus(), 20);
    } else if (!open && dlg.open) {
      dlg.close();
    }
  }, [open]);

  // Live universe search when query >= 2 chars
  useEffect(() => {
    const q = query.trim();
    if (!open || q.length < 2) {
      setSearchResults({ users: [], planets: [] });
      return;
    }
    const timer = window.setTimeout(() => {
      apiFetch<{
        users?: { id: number; username: string; score_total: number }[];
        planets?: { id: number; name: string; galaxy: number; system: number; position: number; username: string }[];
      }>(`/api/search?q=${encodeURIComponent(q)}`)
        .then((res) =>
          setSearchResults({
            users: res.users ?? [],
            planets: res.planets ?? [],
          }),
        )
        .catch(() => {});
    }, 180);
    return () => window.clearTimeout(timer);
  }, [open, query]);

  const actions = useMemo<PaletteAction[]>(() => {
    const q = query.trim().toLowerCase();
    const list: PaletteAction[] = [];

    // Colonies
    state.planets.forEach((p, idx) => {
      if (!q || p.name.toLowerCase().includes(q) || `${p.galaxy}:${p.system}:${p.position}`.includes(q)) {
        list.push({
          id: `planet-${p.id}`,
          group: 'Colonies',
          label: `Switch to ${p.name}`,
          hint: `[${p.galaxy}:${p.system}:${p.position}]${idx < 9 ? ` · Key ${idx + 1}` : ''}`,
          run: () => {
            setActivePlanet(p.id);
            onClose();
          },
        });
      }
    });

    // Navigation
    const navList = state.user.isAdmin
      ? [...NAV_COMMANDS, { tab: 'admin' as NavTab, label: 'Admin Control', keywords: 'settings speed spawn ai event' }]
      : NAV_COMMANDS;
    for (const nav of navList) {
      if (!q || nav.label.toLowerCase().includes(q) || nav.keywords.includes(q)) {
        list.push({
          id: `nav-${nav.tab}`,
          group: 'Navigation',
          label: nav.label,
          run: () => {
            setActiveTab(nav.tab);
            onClose();
          },
        });
      }
    }

    // Quick Actions
    const quick: PaletteAction[] = [
      {
        id: 'act-fleetsave',
        group: 'Quick Actions',
        label: `Emergency Fleet Save (${planet.name})`,
        hint: 'Evacuate all ships & resources',
        run: async () => {
          onClose();
          try {
            const res = await apiFetch<{ shipsSaved: number; destination: string }>(
              `/api/planets/${planet.id}/emergency-fleet-save`,
              { method: 'POST' },
            );
            pushToast(`Evacuated ${res.shipsSaved} ships to ${res.destination}!`, 'success');
            refreshState();
          } catch (err) {
            pushToast((err as Error).message, 'error');
          }
        },
      },
      {
        id: 'act-techtree',
        group: 'Quick Actions',
        label: 'Open Interactive Tech Tree',
        run: () => {
          onClose();
          onOpenTechTree();
        },
      },
      {
        id: 'act-bg',
        group: 'Quick Actions',
        label: 'Toggle Dynamic Sci-Fi Space Background',
        run: () => {
          toggleDynamicBg();
          onClose();
        },
      },
      {
        id: 'act-sound',
        group: 'Quick Actions',
        label: 'Toggle Audio Cues',
        run: () => {
          toggleSound();
          onClose();
        },
      },
    ];
    for (const qa of quick) {
      if (!q || qa.label.toLowerCase().includes(q) || (qa.hint ?? '').toLowerCase().includes(q)) {
        list.push(qa);
      }
    }

    // Universe Search Results
    for (const p of searchResults.planets.slice(0, 5)) {
      list.push({
        id: `uni-p-${p.id}`,
        group: 'Universe Search',
        label: `${p.name} (${p.username})`,
        hint: `Spy [${p.galaxy}:${p.system}:${p.position}]`,
        run: () => {
          setFleetPrefill({
            target: { galaxy: p.galaxy, system: p.system, position: p.position },
            missionType: 'espionage',
          });
          setActiveTab('fleet');
          onClose();
        },
      });
    }

    return list.slice(0, 14);
  }, [
    query,
    state.planets,
    state.user.isAdmin,
    planet.id,
    planet.name,
    searchResults.planets,
    setActivePlanet,
    setActiveTab,
    toggleDynamicBg,
    toggleSound,
    pushToast,
    refreshState,
    setFleetPrefill,
    onOpenTechTree,
    onClose,
  ]);

  useEffect(() => {
    setActiveIdx(0);
  }, [query]);

  return (
    <dialog
      ref={dialogRef}
      onClose={onClose}
      onClick={(e) => {
        if (e.target === dialogRef.current) onClose();
      }}
      className="m-auto w-full max-w-xl rounded-2xl border border-cyan-500/35 bg-slate-950/95 p-0 text-slate-100 shadow-2xl shadow-cyan-950/60"
    >
      <div className="flex items-center gap-2.5 border-b border-slate-800 px-4 py-3">
        <Search className="h-4 w-4 text-cyan-400" />
        <input
          ref={inputRef}
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'ArrowDown') {
              e.preventDefault();
              setActiveIdx((i) => Math.min(actions.length - 1, i + 1));
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              setActiveIdx((i) => Math.max(0, i - 1));
            } else if (e.key === 'Enter' && actions[activeIdx]) {
              e.preventDefault();
              actions[activeIdx].run();
            }
          }}
          placeholder="Jump to tab, switch colony, run Fleet Save, or search universe..."
          className="flex-1 bg-transparent text-sm text-white placeholder-slate-500 focus:outline-none"
        />
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1 text-slate-400 hover:bg-slate-800 hover:text-white"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      <div className="max-h-80 overflow-y-auto p-2">
        {actions.length === 0 ? (
          <div className="p-6 text-center text-xs text-slate-500">No matching commands found.</div>
        ) : (
          actions.map((act, idx) => (
            <button
              key={act.id}
              type="button"
              onClick={act.run}
              onMouseEnter={() => setActiveIdx(idx)}
              className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-left text-xs transition ${
                idx === activeIdx
                  ? 'bg-cyan-500/20 text-white ring-1 ring-cyan-500/40'
                  : 'text-slate-300 hover:bg-slate-900'
              }`}
            >
              <span className="flex items-center gap-2.5">
                {act.group === 'Colonies' ? (
                  <Globe2 className="h-3.5 w-3.5 text-cyan-400" />
                ) : act.id === 'act-fleetsave' ? (
                  <ShieldAlert className="h-3.5 w-3.5 text-rose-400" />
                ) : act.id === 'act-bg' ? (
                  <Orbit className="h-3.5 w-3.5 text-indigo-300" />
                ) : act.id === 'act-sound' ? (
                  <Volume2 className="h-3.5 w-3.5 text-amber-300" />
                ) : act.group === 'Universe Search' ? (
                  <Rocket className="h-3.5 w-3.5 text-emerald-300" />
                ) : (
                  <Terminal className="h-3.5 w-3.5 text-slate-400" />
                )}
                <span className="font-medium">{act.label}</span>
              </span>
              <span className="flex items-center gap-2 font-mono text-[10px] text-slate-400">
                {act.hint && <span>{act.hint}</span>}
                <span className="rounded bg-slate-900 px-1.5 py-0.5 text-slate-500">
                  {act.group}
                </span>
              </span>
            </button>
          ))
        )}
      </div>

      <div className="flex items-center justify-between border-t border-slate-800 px-4 py-2 text-[10px] text-slate-500">
        <span>↑↓ Navigate · Enter Select · Esc Close</span>
        <span>Tip: Press 1–9 anytime to switch colonies</span>
      </div>
    </dialog>
  );
}
