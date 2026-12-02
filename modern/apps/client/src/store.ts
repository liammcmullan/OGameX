import { create } from 'zustand';
import type {
  ArtifactBreakthroughs,
  BuildingLevels,
  CharacterClassId,
  Coordinates,
  MissionType,
  PlanetSpecialization,
  ProductionBreakdown,
  ProductionPercentages,
  Resources,
  TechLevels,
  UnitCounts,
  UniverseSettings,
} from '@ogamex/game-core';
import { apiFetch, getStoredToken, setStoredToken } from './api';
import { playChime, sendBrowserNotification } from './sound';

export interface LiveChatItem {
  id: number;
  user_id?: number;
  username: string;
  body: string;
  created_at: number;
}

export interface BuildQueueItem {
  id: number;
  planet_id: number;
  object_id: string;
  target_level: number;
  started_at: number;
  completes_at: number;
}

export interface ResearchQueueItem {
  id: number;
  planet_id: number;
  object_id: string;
  target_level: number;
  started_at: number;
  completes_at: number;
}

export interface UnitQueueItem {
  id: number;
  planet_id: number;
  object_id: string;
  quantity: number;
  remaining: number;
  unit_duration_ms: number;
  next_unit_at: number;
}

export interface WreckFieldData {
  ships: UnitCounts;
  status: 'active' | 'repairing';
  startedAt: number;
  completesAt: number;
  expiresAt: number;
}

export interface PlanetData {
  id: number;
  name: string;
  galaxy: number;
  system: number;
  position: number;
  tempMax: number;
  maxFields: number;
  usedFields: number;
  resources: Resources;
  population?: number;
  maxPopulation?: number;
  populationGrowthPerHour?: number;
  workforceBonus?: number;
  specialization?: PlanetSpecialization;
  buildings: BuildingLevels;
  ships: UnitCounts;
  defenses: UnitCounts;
  productionPct: ProductionPercentages;
  production: ProductionBreakdown;
  wreckField: WreckFieldData | null;
  buildQueue: BuildQueueItem[];
  unitQueue: UnitQueueItem[];
  lastUpdatedMs: number;
}

export interface FleetMissionData {
  id: number;
  origin_planet_id: number;
  originCoords: Coordinates;
  targetCoords: Coordinates;
  mission_type: MissionType;
  ships: UnitCounts;
  cargo: Resources;
  status: 'outbound' | 'holding' | 'returning';
  departed_at: number;
  arrives_at: number;
  return_at: number;
  hold_until?: number;
  union_id?: number | null;
}

export interface IncomingFleetData {
  id: number;
  senderName: string;
  missionType: MissionType;
  originCoords: Coordinates;
  targetCoords: Coordinates;
  arrivesAt: number;
}

export interface MoonData {
  id: number;
  planetId: number;
  name: string;
  galaxy: number;
  system: number;
  position: number;
  diameter: number;
  maxFields: number;
  buildings: BuildingLevels;
  lastJumpAt: number;
}

export interface FleetTemplateData {
  id: number;
  name: string;
  ships: UnitCounts;
}

export interface GalacticEventData {
  id: number;
  eventType: 'pirate_boss' | 'gold_rush' | 'solar_flare';
  title: string;
  description: string;
  galaxy: number;
  system: number;
  position: number;
  bossShips: UnitCounts;
  rewardDm: number;
  rewardMetal: number;
  rewardCrystal: number;
  rewardDeuterium: number;
  status: 'active' | 'completed' | 'expired';
  winnerUsername: string | null;
  startedAt: number;
  expiresAt: number;
}

export interface OverseerConfigData {
  granted: boolean;
  enabled: boolean;
  role: 'general' | 'consultant' | 'overseer';
  scope: 'empire' | 'planet';
  targetPlanetId: number | null;
  autoFleetsave: boolean;
  autoDefenses: boolean;
  autoEconomy: boolean;
  lastActionAt: number;
  logs: { id: number; role: string; actionText: string; createdAt: number }[];
}

export interface GameStateData {
  serverTime: number;
  settings: UniverseSettings;
  user: {
    id: number;
    username: string;
    characterClass: CharacterClassId;
    activeTitle?: string;
    isAdmin: boolean;
    darkMatter: number;
    artifacts?: number;
    breakthroughs?: ArtifactBreakthroughs;
    ascended?: boolean;
    artifactOverdriveUntil?: number;
    techs: TechLevels;
    scoreEconomy: number;
    scoreResearch: number;
    scoreMilitary: number;
    scoreTotal: number;
    alliance: { id: number; tag: string; name: string; role: string } | null;
  };
  planets: PlanetData[];
  moons: MoonData[];
  fleetTemplates: FleetTemplateData[];
  researchQueue: ResearchQueueItem[];
  fleets: FleetMissionData[];
  incomingFleets: IncomingFleetData[];
  activeEvents: GalacticEventData[];
  overseer?: OverseerConfigData;
  unreadMessages: number;
}

export type NavTab =
  | 'overview'
  | 'resources'
  | 'facilities'
  | 'research'
  | 'shipyard'
  | 'defense'
  | 'fleet'
  | 'galaxy'
  | 'events'
  | 'directives'
  | 'artifacts'
  | 'sovereign'
  | 'moons'
  | 'classes'
  | 'merchant'
  | 'alliances'
  | 'empire'
  | 'simulator'
  | 'messages'
  | 'utilities'
  | 'highscores'
  | 'admin';

export interface FleetPrefill {
  target: Coordinates;
  missionType: MissionType;
  ships?: UnitCounts;
}

export interface SimPrefill {
  defenderUnits: UnitCounts;
  defenderTechs?: TechLevels;
  defenderResources?: Resources;
}

interface Toast {
  id: number;
  text: string;
  tone: 'info' | 'success' | 'error';
}

export interface OnlineUser {
  id: number;
  username: string;
  activeTitle?: string;
}

interface AppStore {
  token: string | null;
  state: GameStateData | null;
  activePlanetId: number | null;
  activeTab: NavTab;
  loading: boolean;
  toasts: Toast[];
  fleetPrefill: FleetPrefill | null;
  simPrefill: SimPrefill | null;
  liveChat: LiveChatItem[];
  liveAllianceChat: LiveChatItem[];
  onlineUsers: OnlineUser[];
  soundEnabled: boolean;
  notificationsEnabled: boolean;
  dynamicBgEnabled: boolean;
  wsConnected: boolean;

  setToken: (token: string | null) => void;
  setActivePlanet: (id: number) => void;
  setActiveTab: (tab: NavTab) => void;
  setFleetPrefill: (prefill: FleetPrefill | null) => void;
  setSimPrefill: (prefill: SimPrefill | null) => void;
  setLiveChat: (items: LiveChatItem[]) => void;
  setLiveAllianceChat: (items: LiveChatItem[]) => void;
  toggleSound: () => void;
  toggleNotifications: () => Promise<void>;
  toggleDynamicBg: () => void;
  pushToast: (text: string, tone?: 'info' | 'success' | 'error') => void;
  refreshState: () => Promise<void>;
  logout: () => Promise<void>;
  connectWs: () => void;
}

let wsInstance: WebSocket | null = null;
let wsReconnectTimer: number | null = null;
let toastSeq = 1;

export const useGameStore = create<AppStore>((set, get) => ({
  token: getStoredToken(),
  state: null,
  activePlanetId: null,
  activeTab: 'overview',
  loading: false,
  toasts: [],
  fleetPrefill: null,
  simPrefill: null,
  liveChat: [],
  liveAllianceChat: [],
  onlineUsers: [],
  soundEnabled: localStorage.getItem('ogamex_sound') !== 'false',
  notificationsEnabled: localStorage.getItem('ogamex_notify') === 'true',
  dynamicBgEnabled: localStorage.getItem('ogamex_dynamic_bg') !== 'false',
  wsConnected: false,

  setToken: (token) => {
    setStoredToken(token);
    set({ token });
    if (token) {
      get().refreshState();
      get().connectWs();
    } else {
      if (wsInstance) {
        wsInstance.close();
        wsInstance = null;
      }
      set({ state: null, activePlanetId: null, wsConnected: false });
    }
  },

  setActivePlanet: (id) => set({ activePlanetId: id }),
  setActiveTab: (tab) => set({ activeTab: tab }),
  setFleetPrefill: (fleetPrefill) => set({ fleetPrefill }),
  setSimPrefill: (simPrefill) => set({ simPrefill }),
  setLiveChat: (liveChat) => set({ liveChat }),
  setLiveAllianceChat: (liveAllianceChat) => set({ liveAllianceChat }),

  toggleSound: () => {
    const next = !get().soundEnabled;
    localStorage.setItem('ogamex_sound', String(next));
    set({ soundEnabled: next });
    if (next) playChime('chat');
  },

  toggleDynamicBg: () => {
    const next = !get().dynamicBgEnabled;
    localStorage.setItem('ogamex_dynamic_bg', String(next));
    set({ dynamicBgEnabled: next });
  },

  toggleNotifications: async () => {
    const cur = get().notificationsEnabled;
    if (!cur && typeof window !== 'undefined' && 'Notification' in window) {
      const perm = await Notification.requestPermission();
      if (perm !== 'granted') {
        get().pushToast('Browser notification permission was denied.', 'error');
        return;
      }
    }
    const next = !cur;
    localStorage.setItem('ogamex_notify', String(next));
    set({ notificationsEnabled: next });
    get().pushToast(next ? 'Browser alerts enabled.' : 'Browser alerts muted.', 'info');
  },

  pushToast: (text, tone = 'info') => {
    const id = toastSeq++;
    set((s) => ({ toasts: [...s.toasts.slice(-3), { id, text, tone }] }));
    window.setTimeout(() => {
      set((s) => ({ toasts: s.toasts.filter((t) => t.id !== id) }));
    }, 3800);
  },

  refreshState: async () => {
    if (!get().token) return;
    try {
      const data = await apiFetch<GameStateData>('/api/state');
      const currentPlanetId = get().activePlanetId;
      const validPlanet =
        data.planets.find((p) => p.id === currentPlanetId)?.id ?? data.planets[0]?.id ?? null;
      set({ state: data, activePlanetId: validPlanet, loading: false });
    } catch (err) {
      if ((err as { status?: number }).status === 401) {
        get().setToken(null);
      }
    }
  },

  logout: async () => {
    try {
      await apiFetch('/api/auth/logout', { method: 'POST' });
    } catch {
      // ignore
    }
    get().setToken(null);
  },

  connectWs: () => {
    const token = get().token;
    if (!token) return;
    if (wsInstance && (wsInstance.readyState === WebSocket.OPEN || wsInstance.readyState === WebSocket.CONNECTING)) {
      return;
    }
    const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const ws = new WebSocket(`${proto}//${window.location.host}/ws?token=${encodeURIComponent(token)}`);
    wsInstance = ws;

    ws.onopen = () => {
      set({ wsConnected: true });
      apiFetch<OnlineUser[]>('/api/presence')
        .then((onlineUsers) => set({ onlineUsers }))
        .catch(() => {});
    };
    ws.onmessage = (ev) => {
      try {
        const msg = JSON.parse(ev.data) as {
          event: string;
          payload?: unknown;
        };
        if (msg.event === 'presence:update' && Array.isArray(msg.payload)) {
          set({ onlineUsers: msg.payload as OnlineUser[] });
        } else if (msg.event === 'state:update') {
          get().refreshState();
          if (get().soundEnabled) playChime('build');
        } else if (msg.event === 'message:new') {
          const p = (msg.payload ?? {}) as { category?: string; subject?: string };
          get().refreshState();
          const subj = p.subject;
          const cat = p.category;
          if (subj) {
            get().pushToast(subj, cat === 'combat' ? 'error' : 'info');
            if (get().soundEnabled) {
              playChime(cat === 'combat' || subj.includes('WARNING') ? 'alert' : 'fleet');
            }
            if (get().notificationsEnabled) {
              sendBrowserNotification('OGameX Command', subj);
            }
          }
        } else if (msg.event === 'chat:new' && msg.payload) {
          const incoming = msg.payload as LiveChatItem;
          if (incoming.id) {
            set((s) =>
              s.liveChat.some((c) => c.id === incoming.id)
                ? s
                : { liveChat: [...s.liveChat.slice(-60), incoming] },
            );
            if (get().soundEnabled) playChime('chat');
          }
        } else if (msg.event === 'alliance_chat:new' && msg.payload) {
          const incoming = msg.payload as LiveChatItem;
          if (incoming.id) {
            set((s) =>
              s.liveAllianceChat.some((c) => c.id === incoming.id)
                ? s
                : { liveAllianceChat: [...s.liveAllianceChat.slice(-60), incoming] },
            );
            if (get().soundEnabled) playChime('chat');
          }
        }
      } catch {
        // ignore
      }
    };
    ws.onclose = () => {
      set({ wsConnected: false });
      wsInstance = null;
      if (get().token && !wsReconnectTimer) {
        wsReconnectTimer = window.setTimeout(() => {
          wsReconnectTimer = null;
          get().connectWs();
        }, 3000);
      }
    };
  },
}));
