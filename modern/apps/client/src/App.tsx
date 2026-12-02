import { useEffect, useMemo, useState } from 'react';
import {
  ArrowLeftRight,
  Atom,
  Award,
  Bell,
  BellOff,
  Building2,
  Crown,
  Flame,
  FlaskConical,
  GitBranch,
  Globe2,
  Info,
  LayoutDashboard,
  Layers,
  LogOut,
  Mail,
  Medal,
  Menu,
  Moon,
  NotebookPen,
  Orbit,
  Pickaxe,
  Rocket,
  Search,
  Shield,
  SlidersHorizontal,
  Sparkles,
  Swords,
  Trophy,
  Users,
  Volume2,
  VolumeX,
  Wrench,
  X,
  Zap,
} from 'lucide-react';
import { AboutModal } from './components/AboutModal';
import { AuthScreen } from './components/AuthScreen';
import { CommandPaletteModal } from './components/CommandPaletteModal';
import { OverviewView, UnitBuildView, UpgradeGridView } from './components/CoreViews';
import { AlliancesView, CharacterClassView, MerchantView, MoonsView } from './components/DeepMechanicsViews';
import { ArtifactLabView, DirectivesView, GalacticEventsView } from './components/EventsDirectivesViews';
import {
  EmpireView,
  FleetDispatchView,
  GalaxyView,
  SimulatorView,
} from './components/OperationsViews';
import { AdminView, HighscoresChatView, MessagesView } from './components/SocialAdminViews';
import { SovereignHubView } from './components/SovereignViews';
import { StarfieldCanvas } from './components/StarfieldCanvas';
import { TechTreeModal } from './components/TechTreeModal';
import { UtilitiesView } from './components/UtilitiesView';
import { fmtCompact, fmtDuration, fmtNum } from './components/format';
import { useGameStore, type NavTab } from './store';

export function App() {
  const {
    token,
    state,
    activePlanetId,
    activeTab,
    toasts,
    soundEnabled,
    notificationsEnabled,
    dynamicBgEnabled,
    wsConnected,
    setActivePlanet,
    setActiveTab,
    toggleSound,
    toggleNotifications,
    toggleDynamicBg,
    refreshState,
    connectWs,
    logout,
  } = useGameStore();

  const [now, setNow] = useState(() => Date.now());
  const [aboutOpen, setAboutOpen] = useState(false);
  const [techTreeOpen, setTechTreeOpen] = useState(false);
  const [paletteOpen, setPaletteOpen] = useState(false);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  // Global keyboard shortcuts: Cmd/Ctrl+K for Command Palette, 1-9 for instant colony switching
  useEffect(() => {
    if (!token) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPaletteOpen((v) => !v);
        return;
      }
      const tag = (e.target as HTMLElement | null)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (!e.metaKey && !e.ctrlKey && !e.altKey && /^[1-9]$/.test(e.key)) {
        const idx = Number(e.key) - 1;
        const targetPlanet = state?.planets[idx];
        if (targetPlanet) {
          setActivePlanet(targetPlanet.id);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [token, state?.planets, setActivePlanet]);

  useEffect(() => {
    if (token) {
      refreshState();
      connectWs();
    }
  }, [token, refreshState, connectWs]);

  // Smooth 1-second local clock for resource interpolation & countdowns
  useEffect(() => {
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, []);

  // Periodic background resync every 20s as safety net
  useEffect(() => {
    if (!token) return;
    const id = window.setInterval(() => refreshState(), 20000);
    return () => window.clearInterval(id);
  }, [token, refreshState]);

  const planet = useMemo(
    () => state?.planets.find((p) => p.id === activePlanetId) ?? state?.planets[0] ?? null,
    [state, activePlanetId],
  );

  // Live interpolated resources
  const liveResources = useMemo(() => {
    if (!planet) return { metal: 0, crystal: 0, deuterium: 0, solaris: 0 };
    const elapsedHrs = Math.max(0, (now - planet.lastUpdatedMs) / 3600000);
    const curSol = planet.resources.solaris ?? 0;
    const capSol = planet.production.storageCapacity.solaris ?? 5000;
    return {
      metal:
        planet.resources.metal >= planet.production.storageCapacity.metal
          ? planet.resources.metal
          : Math.min(
            planet.production.storageCapacity.metal,
            planet.resources.metal + planet.production.metalPerHour * elapsedHrs,
          ),
      crystal:
        planet.resources.crystal >= planet.production.storageCapacity.crystal
          ? planet.resources.crystal
          : Math.min(
            planet.production.storageCapacity.crystal,
            planet.resources.crystal + planet.production.crystalPerHour * elapsedHrs,
          ),
      deuterium:
        planet.resources.deuterium >= planet.production.storageCapacity.deuterium
          ? planet.resources.deuterium
          : Math.min(
            planet.production.storageCapacity.deuterium,
            planet.resources.deuterium + planet.production.deuteriumPerHour * elapsedHrs,
          ),
      solaris:
        curSol >= capSol
          ? curSol
          : Math.min(capSol, curSol + (planet.production.solarisPerHour ?? 0) * elapsedHrs),
    };
  }, [planet, now]);

  const hasHostileIncoming = useMemo(
    () =>
      Boolean(
        state?.incomingFleets.some(
          (f) => f.missionType === 'attack' || f.missionType === 'espionage',
        ),
      ),
    [state],
  );

  if (!token) {
    return (
      <>
        <StarfieldCanvas enabled={dynamicBgEnabled} />
        <div className="relative z-10">
          <AuthScreen />
        </div>
      </>
    );
  }

  if (!state || !planet) {
    return (
      <>
        <StarfieldCanvas enabled={dynamicBgEnabled} />
        <div className="relative z-10 flex min-h-screen items-center justify-center text-sm text-cyan-300">
          Synchronizing with DevBox 3 Command Server...
        </div>
      </>
    );
  }

  const navItems: { id: NavTab; label: string; icon: React.ComponentType<{ className?: string }>; badge?: number }[] = [
    { id: 'overview', label: 'Overview', icon: LayoutDashboard },
    { id: 'sovereign', label: 'Sovereign Hub', icon: Crown },
    { id: 'resources', label: 'Resources', icon: Pickaxe },
    { id: 'facilities', label: 'Facilities', icon: Building2 },
    { id: 'research', label: 'Research', icon: FlaskConical },
    { id: 'shipyard', label: 'Shipyard', icon: Wrench },
    { id: 'defense', label: 'Defense', icon: Shield },
    { id: 'fleet', label: 'Fleet Dispatch', icon: Rocket, badge: state.fleets.length || undefined },
    { id: 'galaxy', label: 'Galaxy Map', icon: Globe2 },
    { id: 'events', label: 'Galactic Events', icon: Flame, badge: state.activeEvents?.length || undefined },
    { id: 'directives', label: 'Directives', icon: Medal },
    { id: 'artifacts', label: 'Artifact Lab', icon: Atom, badge: state.user.artifacts || undefined },
    { id: 'moons', label: 'Moons', icon: Moon, badge: state.moons.length || undefined },
    { id: 'classes', label: 'Classes', icon: Award },
    { id: 'merchant', label: 'Merchant', icon: ArrowLeftRight },
    { id: 'alliances', label: 'Alliances', icon: Users },
    { id: 'empire', label: 'Empire View', icon: Layers },
    { id: 'simulator', label: 'Combat Sim', icon: Swords },
    { id: 'messages', label: 'Messages', icon: Mail, badge: state.unreadMessages || undefined },
    { id: 'utilities', label: 'Intel & Notes', icon: NotebookPen },
    { id: 'highscores', label: 'Rankings & Chat', icon: Trophy },
    ...(state.user.isAdmin ? [{ id: 'admin' as NavTab, label: 'Admin Control', icon: SlidersHorizontal }] : []),
  ];

  return (
    <>
      <StarfieldCanvas enabled={dynamicBgEnabled} alertMode={hasHostileIncoming} warpKey={planet.id} />
      <div className="relative z-10 flex min-h-screen flex-col">
        {/* Top Resource Bar */}
        <header className="sticky top-0 z-30 border-b border-slate-800/90 bg-slate-950/90 backdrop-blur">
          <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-3 px-4 py-2.5">
            <div className="flex items-center gap-3">
              <button
                type="button"
                onClick={() => setMobileMenuOpen((v) => !v)}
                className="rounded-lg p-1.5 text-slate-300 hover:bg-slate-800 lg:hidden"
                aria-label="Toggle Menu"
              >
                {mobileMenuOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
              </button>
              <div className="flex items-center gap-2">
                <Rocket className="h-5 w-5 text-cyan-400" />
                <span className="font-bold tracking-tight text-white">OGameX</span>
                <span
                  className={`h-2 w-2 rounded-full ${wsConnected ? 'bg-emerald-400' : 'bg-amber-400'}`}
                  title={wsConnected ? 'Live WebSocket Connected' : 'Reconnecting...'}
                />
              </div>
            </div>

            {/* Live Resource Tickers with Storage Fill-Time Bars */}
            <div className="flex flex-wrap items-center gap-2 text-xs tabular-nums sm:gap-3">
              {(
                [
                  {
                    key: 'metal',
                    short: 'M',
                    label: 'Metal',
                    val: liveResources.metal,
                    perHour: planet.production.metalPerHour,
                    cap: planet.production.storageCapacity.metal,
                    labelCls: 'text-slate-400',
                    valCls: 'text-slate-100',
                    rateCls: 'text-emerald-400',
                    barCls: 'bg-slate-300',
                  },
                  {
                    key: 'crystal',
                    short: 'C',
                    label: 'Crystal',
                    val: liveResources.crystal,
                    perHour: planet.production.crystalPerHour,
                    cap: planet.production.storageCapacity.crystal,
                    labelCls: 'text-cyan-400',
                    valCls: 'text-cyan-200',
                    rateCls: 'text-cyan-400',
                    barCls: 'bg-cyan-400',
                  },
                  {
                    key: 'deuterium',
                    short: 'D',
                    label: 'Deuterium',
                    val: liveResources.deuterium,
                    perHour: planet.production.deuteriumPerHour,
                    cap: planet.production.storageCapacity.deuterium,
                    labelCls: 'text-emerald-400',
                    valCls: 'text-emerald-200',
                    rateCls: 'text-emerald-400',
                    barCls: 'bg-emerald-400',
                  },
                  {
                    key: 'solaris',
                    short: 'S',
                    label: 'Solaris Alloy',
                    val: liveResources.solaris,
                    perHour: planet.production.solarisPerHour ?? 0,
                    cap: planet.production.storageCapacity.solaris ?? 5000,
                    labelCls: 'text-amber-400',
                    valCls: 'text-amber-200',
                    rateCls: 'text-amber-400',
                    barCls: 'bg-amber-400',
                  },
                ] as const
              ).map((r) => {
                const pct = r.cap > 0 ? Math.min(100, (r.val / r.cap) * 100) : 0;
                const isFull = r.val >= r.cap;
                const isNearFull = !isFull && pct >= 85;
                const secToFull =
                  !isFull && r.perHour > 0 ? Math.ceil(((r.cap - r.val) / r.perHour) * 3600) : null;
                const tooltip = isFull
                  ? `${r.label}: ${fmtNum(r.val)} / ${fmtNum(r.cap)} (100% — STORAGE FULL! Upgrade storage to resume production)`
                  : `${r.label}: ${fmtNum(r.val)} / ${fmtNum(r.cap)} (${pct.toFixed(0)}%)${
                      secToFull !== null ? ` · Full in ${fmtDuration(secToFull)}` : ''
                    }`;
                return (
                  <div
                    key={r.key}
                    title={tooltip}
                    className={`relative overflow-hidden rounded-lg border bg-slate-900/90 px-2.5 pt-1 pb-1.5 ${
                      isFull
                        ? 'animate-pulse border-rose-500/70'
                        : isNearFull
                          ? 'border-amber-500/60'
                          : 'border-slate-800'
                    }`}
                  >
                    <div>
                      <span className={r.labelCls}>{r.short}:</span>{' '}
                      <strong className={`font-mono ${isFull ? 'text-rose-300' : r.valCls}`}>
                        {fmtCompact(r.val)}
                      </strong>
                      <span className={`ml-1 hidden text-[10px] sm:inline ${r.rateCls}`}>
                        +{fmtCompact(r.perHour)}/h
                      </span>
                    </div>
                    <div className="absolute right-0 bottom-0 left-0 h-[2px] bg-slate-800">
                      <div
                        className={`h-full transition-all duration-500 ${
                          isFull ? 'bg-rose-500' : isNearFull ? 'bg-amber-400' : r.barCls
                        }`}
                        style={{ width: `${pct}%` }}
                      />
                    </div>
                  </div>
                );
              })}
              <div className="flex items-center gap-1 rounded-lg border border-slate-800 bg-slate-900/90 px-2.5 py-1">
                <Zap className="h-3.5 w-3.5 text-amber-400" />
                <strong
                  className={`font-mono ${planet.production.energyBalance < 0 ? 'text-rose-400' : 'text-amber-200'
                    }`}
                >
                  {fmtNum(planet.production.energyBalance)}
                </strong>
              </div>
              <div className="hidden items-center gap-1 rounded-lg border border-indigo-500/30 bg-indigo-950/40 px-2.5 py-1 md:flex" title="Dark Matter">
                <Sparkles className="h-3.5 w-3.5 text-indigo-300" />
                <strong className="font-mono text-indigo-200">{fmtNum(state.user.darkMatter)}</strong>
              </div>
              <button
                type="button"
                onClick={() => setActiveTab('artifacts')}
                className="hidden items-center gap-1 rounded-lg border border-fuchsia-500/30 bg-fuchsia-950/40 px-2.5 py-1 hover:bg-fuchsia-900/40 lg:flex"
                title="Ancient Artifacts (click to open Artifact Lab)"
              >
                <Atom className="h-3.5 w-3.5 text-fuchsia-300" />
                <strong className="font-mono text-fuchsia-200">{fmtNum(state.user.artifacts ?? 0)}</strong>
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              {state.fleets.length > 0 && (() => {
                const soonestMs = Math.min(
                  ...state.fleets.map((f) =>
                    f.status === 'outbound'
                      ? f.arrives_at
                      : f.status === 'holding' && f.hold_until
                        ? f.hold_until
                        : f.return_at,
                  ),
                );
                const remSec = Math.max(0, (soonestMs - now) / 1000);
                return (
                  <button
                    type="button"
                    onClick={() => setActiveTab('fleet')}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-cyan-500/40 bg-cyan-950/50 px-2.5 py-1 text-xs font-medium text-cyan-200 hover:bg-cyan-900/50"
                    title={`${state.fleets.length} active fleet(s) in flight — click to view live progress`}
                  >
                    <Rocket className="h-3.5 w-3.5 text-cyan-400" />
                    <span className="font-mono font-bold">{state.fleets.length}</span>
                    <span className="font-mono text-[11px] text-emerald-300 tabular-nums">
                      {fmtDuration(remSec)}
                    </span>
                  </button>
                );
              })()}
              <button
                type="button"
                onClick={() => setPaletteOpen(true)}
                className="inline-flex items-center gap-1.5 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-slate-300 ring-1 ring-slate-800 hover:bg-slate-800 hover:text-white"
                title="Open Quick Command Palette (Cmd+K / Ctrl+K)"
              >
                <Search className="h-3.5 w-3.5 text-cyan-400" />
                <span className="hidden md:inline">Command</span>
                <kbd className="hidden rounded bg-slate-800 px-1 font-mono text-[10px] text-slate-400 md:inline">
                  ⌘K
                </kbd>
              </button>
              <button
                type="button"
                onClick={() => setTechTreeOpen(true)}
                className="inline-flex items-center gap-1 rounded-lg bg-slate-900 px-2.5 py-1.5 text-xs font-medium text-cyan-300 ring-1 ring-slate-800 hover:bg-slate-800"
                title="Open Interactive Tech Tree"
              >
                <GitBranch className="h-3.5 w-3.5" />
                <span className="hidden sm:inline">Tech Tree</span>
              </button>
              <button
                type="button"
                onClick={toggleDynamicBg}
                className={`rounded-lg p-1.5 hover:bg-slate-800 ${dynamicBgEnabled ? 'text-cyan-300' : 'text-slate-500'
                  }`}
                title={
                  dynamicBgEnabled
                    ? 'Dynamic Space Background On (click for static)'
                    : 'Dynamic Space Background Paused (click to animate)'
                }
              >
                <Orbit className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={toggleSound}
                className={`rounded-lg p-1.5 hover:bg-slate-800 ${soundEnabled ? 'text-cyan-300' : 'text-slate-500'
                  }`}
                title={soundEnabled ? 'Audio Cues On (click to mute)' : 'Audio Cues Muted'}
              >
                {soundEnabled ? <Volume2 className="h-4 w-4" /> : <VolumeX className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={toggleNotifications}
                className={`rounded-lg p-1.5 hover:bg-slate-800 ${notificationsEnabled ? 'text-amber-300' : 'text-slate-500'
                  }`}
                title={
                  notificationsEnabled
                    ? 'Browser Notifications On'
                    : 'Enable Browser Notifications'
                }
              >
                {notificationsEnabled ? <Bell className="h-4 w-4" /> : <BellOff className="h-4 w-4" />}
              </button>
              <button
                type="button"
                onClick={() => setAboutOpen(true)}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-slate-800 hover:text-cyan-300"
                title="About OGameX Command"
              >
                <Info className="h-4 w-4" />
              </button>
              <button
                type="button"
                onClick={logout}
                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-500/20 hover:text-rose-300"
                title="Sign Out"
              >
                <LogOut className="h-4 w-4" />
              </button>
            </div>
          </div>
        </header>

        {/* Main Workspace */}
        <div className="mx-auto flex w-full max-w-7xl flex-1 gap-5 px-4 py-5">
          {/* Sidebar */}
          <aside
            className={`${mobileMenuOpen ? 'block' : 'hidden'
              } fixed inset-y-14 left-0 z-20 w-60 shrink-0 overflow-y-auto border-r border-slate-800 bg-slate-950 p-4 lg:static lg:block lg:border-0 lg:bg-transparent lg:p-0`}
          >
            {/* Planet Switcher */}
            <div className="mb-4 rounded-2xl border border-slate-800 bg-slate-900/75 p-3">
              <div className="mb-2 text-[10px] font-semibold uppercase tracking-wider text-slate-500">
                Your Colonies ({state.planets.length})
              </div>
              <div className="space-y-1">
                {state.planets.map((p) => {
                  const underAttack = state.incomingFleets.some(
                    (f) =>
                      (f.missionType === 'attack' || f.missionType === 'espionage') &&
                      f.targetCoords.galaxy === p.galaxy &&
                      f.targetCoords.system === p.system &&
                      f.targetCoords.position === p.position,
                  );
                  const nearFull =
                    p.resources.metal / Math.max(1, p.production.storageCapacity.metal) >= 0.85 ||
                    p.resources.crystal / Math.max(1, p.production.storageCapacity.crystal) >= 0.85 ||
                    p.resources.deuterium / Math.max(1, p.production.storageCapacity.deuterium) >= 0.85;
                  const building = p.buildQueue.length > 0;
                  const dotCls = underAttack
                    ? 'bg-rose-500 animate-pulse'
                    : nearFull
                      ? 'bg-amber-400'
                      : building
                        ? 'bg-cyan-400'
                        : 'bg-slate-600';
                  const dotTitle = underAttack
                    ? 'Incoming hostile fleet!'
                    : nearFull
                      ? 'Storage >= 85% full'
                      : building
                        ? 'Construction in progress'
                        : 'Idle';
                  return (
                    <button
                      key={p.id}
                      type="button"
                      onClick={() => {
                        setActivePlanet(p.id);
                        setMobileMenuOpen(false);
                      }}
                      className={`flex w-full items-center justify-between rounded-xl px-2.5 py-2 text-left text-xs transition ${p.id === planet.id
                        ? 'bg-cyan-500/20 font-semibold text-cyan-200 ring-1 ring-cyan-500/40'
                        : 'text-slate-300 hover:bg-slate-800/70'
                        }`}
                    >
                      <span className="flex min-w-0 items-center gap-2">
                        <span
                          className={`h-2 w-2 shrink-0 rounded-full ${dotCls}`}
                          title={dotTitle}
                        />
                        <span className="truncate">{p.name}</span>
                      </span>
                      <span className="font-mono text-[10px] text-slate-400">
                        {p.galaxy}:{p.system}:{p.position}
                      </span>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Navigation */}
            <nav className="space-y-1">
              {navItems.map((item) => {
                const Icon = item.icon;
                const active = activeTab === item.id;
                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => {
                      setActiveTab(item.id);
                      setMobileMenuOpen(false);
                    }}
                    className={`flex w-full items-center justify-between rounded-xl px-3 py-2 text-xs font-medium transition ${active
                      ? 'bg-gradient-to-r from-cyan-500/20 to-indigo-500/15 text-white ring-1 ring-cyan-500/40'
                      : 'text-slate-400 hover:bg-slate-900 hover:text-slate-100'
                      }`}
                  >
                    <span className="flex items-center gap-2.5">
                      <Icon className={`h-4 w-4 ${active ? 'text-cyan-300' : 'text-slate-500'}`} />
                      {item.label}
                    </span>
                    {item.badge !== undefined && (
                      <span className="rounded-full bg-cyan-500/20 px-1.5 py-0.5 font-mono text-[10px] text-cyan-200">
                        {item.badge}
                      </span>
                    )}
                  </button>
                );
              })}
            </nav>

            {/* Standard HomeLab Footer */}
            <div className="mt-6 rounded-2xl border border-slate-800/80 bg-slate-900/50 p-3 text-[11px] text-slate-400">
              <div className="font-semibold text-amber-300">A LIam&apos;s HomeLab App</div>
              <div className="mt-0.5 flex items-center justify-between text-[10px] text-slate-500">
                <span>v{__APP_VERSION__}</span>
                <button
                  type="button"
                  onClick={() => setAboutOpen(true)}
                  className="text-cyan-400 hover:underline"
                >
                  About
                </button>
              </div>
            </div>
          </aside>

          {/* Active View */}
          <main key={activeTab} className="view-fade-in min-w-0 flex-1">
            {activeTab === 'overview' && <OverviewView state={state} planet={planet} now={now} />}
            {activeTab === 'sovereign' && <SovereignHubView state={state} planet={planet} now={now} />}
            {activeTab === 'resources' && (
              <UpgradeGridView
                category="resource"
                state={state}
                planet={planet}
                liveResources={liveResources}
                now={now}
              />
            )}
            {activeTab === 'facilities' && (
              <UpgradeGridView
                category="facility"
                state={state}
                planet={planet}
                liveResources={liveResources}
                now={now}
              />
            )}
            {activeTab === 'research' && (
              <UpgradeGridView
                category="research"
                state={state}
                planet={planet}
                liveResources={liveResources}
                now={now}
              />
            )}
            {activeTab === 'shipyard' && (
              <UnitBuildView
                category="ship"
                state={state}
                planet={planet}
                liveResources={liveResources}
                now={now}
              />
            )}
            {activeTab === 'defense' && (
              <UnitBuildView
                category="defense"
                state={state}
                planet={planet}
                liveResources={liveResources}
                now={now}
              />
            )}
            {activeTab === 'fleet' && <FleetDispatchView state={state} planet={planet} now={now} />}
            {activeTab === 'galaxy' && <GalaxyView state={state} planet={planet} />}
            {activeTab === 'events' && <GalacticEventsView state={state} planet={planet} now={now} />}
            {activeTab === 'directives' && <DirectivesView />}
            {activeTab === 'artifacts' && <ArtifactLabView state={state} planet={planet} now={now} />}
            {activeTab === 'moons' && <MoonsView state={state} planet={planet} />}
            {activeTab === 'classes' && <CharacterClassView state={state} />}
            {activeTab === 'merchant' && <MerchantView state={state} planet={planet} />}
            {activeTab === 'alliances' && <AlliancesView />}
            {activeTab === 'empire' && <EmpireView state={state} />}
            {activeTab === 'simulator' && <SimulatorView state={state} />}
            {activeTab === 'messages' && <MessagesView />}
            {activeTab === 'utilities' && <UtilitiesView />}
            {activeTab === 'highscores' && <HighscoresChatView state={state} />}
            {activeTab === 'admin' && state.user.isAdmin && (
              <AdminView state={state} planet={planet} />
            )}
          </main>
        </div>

        {/* Toast Stack */}
        <div className="fixed right-4 bottom-4 z-50 flex flex-col gap-2">
          {toasts.map((t) => (
            <div
              key={t.id}
              className={`rounded-xl border px-4 py-2.5 text-xs font-medium shadow-xl backdrop-blur ${t.tone === 'error'
                ? 'border-rose-500/40 bg-rose-950/90 text-rose-100'
                : t.tone === 'success'
                  ? 'border-emerald-500/40 bg-emerald-950/90 text-emerald-100'
                  : 'border-cyan-500/40 bg-slate-900/95 text-cyan-100'
                }`}
            >
              {t.text}
            </div>
          ))}
        </div>

        <AboutModal open={aboutOpen} onClose={() => setAboutOpen(false)} />
        <TechTreeModal
          open={techTreeOpen}
          onClose={() => setTechTreeOpen(false)}
          state={state}
          planet={planet}
        />
        <CommandPaletteModal
          open={paletteOpen}
          onClose={() => setPaletteOpen(false)}
          state={state}
          planet={planet}
          onOpenTechTree={() => setTechTreeOpen(true)}
        />
      </div>
    </>
  );
}
