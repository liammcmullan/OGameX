import { db } from './db.js';
import { sendMessage, syncPlanetResources } from './engine.js';

export function getTodayKey(now = Date.now()): string {
  return new Date(now).toISOString().slice(0, 10);
}

// ===================== 1. DAILY CONTRACTS & STREAK =====================
export function touchLoginStreak(userId: number, now = Date.now()): number {
  const today = getTodayKey(now);
  const yesterday = getTodayKey(now - 86400 * 1000);
  const row = db
    .prepare('SELECT login_streak, last_login_day FROM users WHERE id = ?')
    .get(userId) as { login_streak?: number; last_login_day?: string } | undefined;
  if (!row) return 1;
  if (row.last_login_day === today) return row.login_streak ?? 1;

  const nextStreak = row.last_login_day === yesterday ? Math.min(7, (row.login_streak ?? 1) + 1) : 1;
  db.prepare('UPDATE users SET login_streak = ?, last_login_day = ? WHERE id = ?').run(
    nextStreak,
    today,
    userId,
  );
  return nextStreak;
}

const CONTRACT_POOL = [
  {
    type: 'build',
    title: 'Expand Infrastructure',
    description: 'Queue or upgrade 2 buildings or facilities on any colony.',
    target: 2,
    dm: 200,
    solaris: 500,
    artifacts: 1,
  },
  {
    type: 'units',
    title: 'Commission Fleet & Defenses',
    description: 'Order at least 5 ships or defensive turrets in the Shipyard.',
    target: 5,
    dm: 200,
    solaris: 600,
    artifacts: 1,
  },
  {
    type: 'fleet',
    title: 'Project Stellar Reach',
    description: 'Dispatch 1 fleet mission (Expedition, Raid, Transport, or Recycle).',
    target: 1,
    dm: 250,
    solaris: 750,
    artifacts: 1,
  },
  {
    type: 'research',
    title: 'Scientific Advancement',
    description: 'Start 1 Research upgrade in your Research Lab.',
    target: 1,
    dm: 250,
    solaris: 500,
    artifacts: 1,
  },
];

export function ensureDailyContracts(userId: number, now = Date.now()) {
  const dayKey = getTodayKey(now);
  const existing = db
    .prepare('SELECT * FROM daily_contracts WHERE user_id = ? AND day_key = ? ORDER BY id ASC')
    .all(userId, dayKey);
  if (existing.length > 0) return existing;

  // Pick 3 rotating contracts based on date hash
  const dayNum = Math.floor(now / (86400 * 1000));
  const picked = [
    CONTRACT_POOL[dayNum % CONTRACT_POOL.length],
    CONTRACT_POOL[(dayNum + 1) % CONTRACT_POOL.length],
    CONTRACT_POOL[(dayNum + 2) % CONTRACT_POOL.length],
  ];
  const ins = db.prepare(
    `INSERT INTO daily_contracts
     (user_id, day_key, contract_type, title, description, target, progress, reward_dm, reward_solaris, reward_artifacts, claimed)
     VALUES (?, ?, ?, ?, ?, ?, 0, ?, ?, ?, 0)`,
  );
  for (const c of picked) {
    ins.run(userId, dayKey, c.type, c.title, c.description, c.target, c.dm, c.solaris, c.artifacts);
  }
  return db
    .prepare('SELECT * FROM daily_contracts WHERE user_id = ? AND day_key = ? ORDER BY id ASC')
    .all(userId, dayKey);
}

export function incrementContractProgress(
  userId: number,
  contractType: 'build' | 'units' | 'fleet' | 'research',
  amount = 1,
): void {
  const dayKey = getTodayKey();
  ensureDailyContracts(userId);
  db.prepare(
    `UPDATE daily_contracts
     SET progress = MIN(target, progress + ?)
     WHERE user_id = ? AND day_key = ? AND contract_type = ? AND claimed = 0`,
  ).run(Math.max(1, amount), userId, dayKey, contractType);
}

export function claimDailyContract(userId: number, contractId: number, planetId: number) {
  const row = db
    .prepare('SELECT * FROM daily_contracts WHERE id = ? AND user_id = ?')
    .get(contractId, userId) as
    | {
        id: number;
        target: number;
        progress: number;
        reward_dm: number;
        reward_solaris: number;
        reward_artifacts: number;
        claimed: number;
      }
    | undefined;
  if (!row) throw new Error('Contract not found.');
  if (row.claimed === 1) throw new Error('Contract already claimed.');
  if (row.progress < row.target) throw new Error('Contract objective not yet completed.');

  const streak = touchLoginStreak(userId);
  const mult = 1 + (streak - 1) * 0.1; // +10% per consecutive day up to +60%
  const dm = Math.floor(row.reward_dm * mult);
  const solaris = Math.floor(row.reward_solaris * mult);
  const artifacts = row.reward_artifacts;

  db.prepare('UPDATE daily_contracts SET claimed = 1 WHERE id = ?').run(row.id);
  db.prepare(
    'UPDATE users SET dark_matter = dark_matter + ?, artifacts = COALESCE(artifacts, 0) + ? WHERE id = ?',
  ).run(dm, artifacts, userId);

  const planet = syncPlanetResources(planetId, Date.now());
  if (planet && planet.user_id === userId) {
    db.prepare('UPDATE planets SET solaris = COALESCE(solaris, 0) + ? WHERE id = ?').run(
      solaris,
      planet.id,
    );
  }
  awardFlagshipXp(userId, 35);
  return { dm, solaris, artifacts, streak };
}

// ===================== 2. INTERACTIVE DEEP-SPACE ANOMALIES =====================
interface AnomalyChoice {
  id: string;
  label: string;
  risk: 'low' | 'medium' | 'high';
  hint: string;
}

const ANOMALY_SCENARIOS: { title: string; prompt: string; choices: AnomalyChoice[] }[] = [
  {
    title: 'Derelict Precursor Dreadnought',
    prompt:
      'Long-range sensors locked onto an ancient obsidian dreadnought drifting near an unstable pulsar. Faint power signatures pulse inside its vault.',
    choices: [
      { id: 'board', label: 'Board the Vault Core', risk: 'high', hint: 'Chance for 2–3 Ancient Artifacts' },
      { id: 'salvage', label: 'Strip Outer Armor Plating', risk: 'low', hint: 'Safe Metal & Solaris Alloy salvage' },
      { id: 'scan', label: 'Deep-Scan Tactical Logs', risk: 'medium', hint: 'Dark Matter & Flagship XP boost' },
    ],
  },
  {
    title: 'Quantum Singularity Echo',
    prompt:
      'A miniature wormhole flickers in Sector 16, broadcasting repeating mathematical harmonics from an uncharted galaxy.',
    choices: [
      { id: 'probe', label: 'Send Drone Through Event Horizon', risk: 'high', hint: 'High Artifact & DM yield' },
      { id: 'harvest', label: 'Siphon Accretion Plasma', risk: 'low', hint: 'Guaranteed Solaris & Deuterium' },
      { id: 'decode', label: 'Decode Subspace Harmonics', risk: 'medium', hint: 'Dark Matter & Flagship XP' },
    ],
  },
  {
    title: 'Crystalline Leviathan Graveyard',
    prompt:
      'Your fleet glides into a silent nebula filled with colossal crystalline husks from a forgotten spacefaring species.',
    choices: [
      { id: 'extract', label: 'Extract Core Relics', risk: 'high', hint: 'Up to 3 Ancient Artifacts' },
      { id: 'mine', label: 'Harvest Crystal & Solaris Shards', risk: 'low', hint: 'Safe Crystal & Solaris haul' },
      { id: 'catalog', label: 'Archive Xenobiology Samples', risk: 'medium', hint: 'Colonist boost + 1 Artifact' },
    ],
  },
];

export const ANOMALY_SCAN_COOLDOWN_MS = 30 * 60 * 1000; // 30 minutes between manual scans
export const ANOMALY_MAX_DAILY_SCANS = 3; // 3 manual deep-space scans per UTC day

export function getAnomalyScanStatus(userId: number, now = Date.now()) {
  const today = getTodayKey(now);
  const row = db
    .prepare('SELECT scan_day, scans_today, last_scan_at FROM anomaly_scan_limits WHERE user_id = ?')
    .get(userId) as { scan_day: string; scans_today: number; last_scan_at: number } | undefined;

  const scansUsedToday = row && row.scan_day === today ? row.scans_today : 0;
  const scansRemainingToday = Math.max(0, ANOMALY_MAX_DAILY_SCANS - scansUsedToday);
  const lastScanAt = row?.last_scan_at ?? 0;
  const cooldownEndsAt = lastScanAt > 0 && lastScanAt + ANOMALY_SCAN_COOLDOWN_MS > now
    ? lastScanAt + ANOMALY_SCAN_COOLDOWN_MS
    : 0;

  return {
    scansUsedToday,
    scansRemainingToday,
    maxDailyScans: ANOMALY_MAX_DAILY_SCANS,
    cooldownEndsAt,
    cooldownMs: ANOMALY_SCAN_COOLDOWN_MS,
  };
}

export function spawnAnomaly(userId: number, now = Date.now()) {
  const pendingCount = (
    db
      .prepare(`SELECT COUNT(*) as c FROM anomalies WHERE user_id = ? AND status = 'pending'`)
      .get(userId) as { c: number }
  ).c;
  if (pendingCount >= 3) return null;

  const lastRow = db
    .prepare('SELECT title FROM anomalies WHERE user_id = ? ORDER BY id DESC LIMIT 1')
    .get(userId) as { title: string } | undefined;
  const pool =
    lastRow && ANOMALY_SCENARIOS.length > 1
      ? ANOMALY_SCENARIOS.filter((s) => s.title !== lastRow.title)
      : ANOMALY_SCENARIOS;
  const scen = pool[Math.floor(Math.random() * pool.length)];
  const info = db
    .prepare(
      `INSERT INTO anomalies (user_id, title, prompt, choices_json, status, outcome_text, created_at)
       VALUES (?, ?, ?, ?, 'pending', '', ?)`,
    )
    .run(userId, scen.title, scen.prompt, JSON.stringify(scen.choices), now);
  sendMessage(
    userId,
    'expedition',
    `Anomaly Detected: ${scen.title}`,
    `${scen.prompt} Open the Sovereign Hub to choose your tactical response!`,
  );
  return db.prepare('SELECT * FROM anomalies WHERE id = ?').get(info.lastInsertRowid);
}

export function scanForAnomaly(userId: number, now = Date.now()) {
  const status = getAnomalyScanStatus(userId, now);
  if (status.scansRemainingToday <= 0) {
    throw new Error(
      `Daily Deep-Space Scanner limit reached (${ANOMALY_MAX_DAILY_SCANS}/${ANOMALY_MAX_DAILY_SCANS}). Resets daily — or send Expeditions to Slot 16!`,
    );
  }
  if (status.cooldownEndsAt > now) {
    const waitMin = Math.ceil((status.cooldownEndsAt - now) / 60000);
    throw new Error(`Deep-Space Scanner is recharging (${waitMin}m remaining).`);
  }

  const anomaly = spawnAnomaly(userId, now);
  if (!anomaly) {
    throw new Error('Resolve existing pending anomalies first (max 3 active).');
  }

  const today = getTodayKey(now);
  db.prepare(
    `INSERT INTO anomaly_scan_limits (user_id, scan_day, scans_today, last_scan_at)
     VALUES (?, ?, 1, ?)
     ON CONFLICT(user_id) DO UPDATE SET
       scans_today = CASE WHEN anomaly_scan_limits.scan_day = excluded.scan_day THEN anomaly_scan_limits.scans_today + 1 ELSE 1 END,
       scan_day = excluded.scan_day,
       last_scan_at = excluded.last_scan_at`,
  ).run(userId, today, now);

  return { anomaly, scanStatus: getAnomalyScanStatus(userId, now) };
}

export function resolveAnomaly(userId: number, anomalyId: number, choiceId: string, planetId: number) {
  const row = db
    .prepare(`SELECT * FROM anomalies WHERE id = ? AND user_id = ? AND status = 'pending'`)
    .get(anomalyId, userId) as
    | { id: number; title: string; choices_json: string }
    | undefined;
  if (!row) throw new Error('Pending anomaly not found.');

  const choices: AnomalyChoice[] = JSON.parse(row.choices_json);
  const chosen = choices.find((c) => c.id === choiceId);
  if (!chosen) throw new Error('Invalid anomaly choice.');

  const planet = syncPlanetResources(planetId, Date.now());
  let outcomeText = '';
  let xp = 40;

  if (chosen.risk === 'high') {
    if (Math.random() < 0.72) {
      const arts = 2 + (Math.random() < 0.35 ? 1 : 0);
      const dm = 300;
      db.prepare(
        'UPDATE users SET dark_matter = dark_matter + ?, artifacts = COALESCE(artifacts, 0) + ? WHERE id = ?',
      ).run(dm, arts, userId);
      outcomeText = `Critical Success! Your strike team recovered ${arts} Ancient Artifacts and ${dm} Dark Matter!`;
      xp = 80;
    } else {
      const dm = 100;
      db.prepare('UPDATE users SET dark_matter = dark_matter + ? WHERE id = ?').run(dm, userId);
      outcomeText = `Subspace surge forced an emergency retreat — salvaged ${dm} Dark Matter and valuable telemetry (+40 Flagship XP).`;
    }
  } else if (chosen.risk === 'low') {
    let metal = 0;
    let crystal = 0;
    let deuterium = 0;
    let solaris = 1500;
    if (chosen.id === 'harvest') {
      deuterium = 6000;
      solaris = 1800;
    } else if (chosen.id === 'mine') {
      crystal = 10000;
      solaris = 1600;
    } else {
      metal = 12000;
      crystal = 4000;
      solaris = 1500;
    }
    if (planet && planet.user_id === userId) {
      db.prepare(
        'UPDATE planets SET metal = metal + ?, crystal = crystal + ?, deuterium = deuterium + ?, solaris = COALESCE(solaris, 0) + ? WHERE id = ?',
      ).run(metal, crystal, deuterium, solaris, planet.id);
    }
    const parts: string[] = [];
    if (metal > 0) parts.push(`${metal.toLocaleString()} Metal`);
    if (crystal > 0) parts.push(`${crystal.toLocaleString()} Crystal`);
    if (deuterium > 0) parts.push(`${deuterium.toLocaleString()} Deuterium`);
    if (solaris > 0) parts.push(`${solaris.toLocaleString()} Solaris Alloy`);
    outcomeText = `Clean salvage operation! Delivered ${parts.join(', ')} to ${planet?.name ?? 'your colony'}.`;
    xp = 45;
  } else {
    const dm = 350;
    const arts = 1;
    db.prepare(
      'UPDATE users SET dark_matter = dark_matter + ?, artifacts = COALESCE(artifacts, 0) + ? WHERE id = ?',
    ).run(dm, arts, userId);
    outcomeText = `Breakthrough telemetry! Gained ${dm} Dark Matter, ${arts} Ancient Artifact, and +65 Flagship XP.`;
    xp = 65;
  }

  db.prepare(`UPDATE anomalies SET status = 'resolved', outcome_text = ? WHERE id = ?`).run(
    outcomeText,
    row.id,
  );
  awardFlagshipXp(userId, xp);
  return { outcomeText, xp };
}

// ===================== 3. EMPIRE FLAGSHIP =====================
export const FLAGSHIP_MODULES = [
  { id: 'graviton_cannon', name: 'Graviton Cannon', bonus: '+5% Fleet Firepower' },
  { id: 'salvage_beam', name: 'Salvage Tractor Beam', bonus: '+15% Debris & Expedition Salvage' },
  { id: 'warp_amplifier', name: 'Warp Amplifier', bonus: '+10% Fleet Flight Speed' },
  { id: 'aegis_matrix', name: 'Aegis Shield Matrix', bonus: '+10% Fleet Shielding' },
  { id: 'solaris_array', name: 'Solaris Collector Array', bonus: '+10% Solaris Extraction' },
  { id: 'command_relay', name: 'Tactical Command Relay', bonus: '+1 Fleet Slot & +15% Flagship XP' },
] as const;

export function getOrCreateFlagship(userId: number) {
  let row = db.prepare('SELECT * FROM flagships WHERE user_id = ?').get(userId) as
    | { user_id: number; name: string; level: number; xp: number; modules_json: string }
    | undefined;
  if (!row) {
    db.prepare(
      `INSERT INTO flagships (user_id, name, level, xp, modules_json) VALUES (?, 'INS Sovereign', 1, 0, '["graviton_cannon"]')`,
    ).run(userId);
    row = db.prepare('SELECT * FROM flagships WHERE user_id = ?').get(userId) as {
      user_id: number;
      name: string;
      level: number;
      xp: number;
      modules_json: string;
    };
  }
  const modules: string[] = JSON.parse(row.modules_json);
  const uRow = db.prepare('SELECT breakthroughs_json FROM users WHERE id = ?').get(userId) as
    | { breakthroughs_json?: string }
    | undefined;
  const breakthroughs = uRow?.breakthroughs_json ? JSON.parse(uRow.breakthroughs_json) : {};
  const singularityBonusSlot = (breakthroughs.precursor_singularity ?? 0) >= 1 ? 1 : 0;
  const maxSlots = Math.min(3 + singularityBonusSlot, 1 + Math.floor(row.level / 2) + singularityBonusSlot);
  const xpNeeded = row.level * 100;
  return {
    name: row.name,
    level: row.level,
    xp: row.xp,
    xpNeeded,
    maxSlots,
    modules,
  };
}

export function awardFlagshipXp(userId: number, baseXp: number) {
  const ship = getOrCreateFlagship(userId);
  const mult = ship.modules.includes('command_relay') ? 1.15 : 1.0;
  let xp = ship.xp + Math.round(baseXp * mult);
  let level = ship.level;
  while (xp >= level * 100) {
    xp -= level * 100;
    level++;
  }
  db.prepare('UPDATE flagships SET level = ?, xp = ? WHERE user_id = ?').run(level, xp, userId);
}

export function updateFlagship(userId: number, name?: string, modules?: string[]) {
  const ship = getOrCreateFlagship(userId);
  const nextName = (name ?? ship.name).trim().slice(0, 32) || 'INS Sovereign';
  const validIds = new Set<string>(FLAGSHIP_MODULES.map((m) => m.id));
  const nextModules = modules
    ? Array.from(new Set(modules.filter((m) => validIds.has(m)))).slice(0, ship.maxSlots)
    : ship.modules;
  db.prepare('UPDATE flagships SET name = ?, modules_json = ? WHERE user_id = ?').run(
    nextName,
    JSON.stringify(nextModules),
    userId,
  );
  return getOrCreateFlagship(userId);
}

// ===================== 4. GALACTIC MEGASTRUCTURES =====================
export const MEGASTRUCTURE_DEFS = [
  {
    id: 'dyson_swarm',
    name: 'Dyson Swarm',
    image: '/assets/objects/mega_dyson_swarm.webp',
    description: 'Orbital mirror constellation harvesting stellar energy (+25,000 Energy & +8% empire production per stage).',
    maxStage: 3,
    baseCost: { metal: 45000, crystal: 35000, deuterium: 15000, solaris: 3000 },
    stageSeconds: 90,
  },
  {
    id: 'hyper_relay',
    name: 'Hyper-Relay Spire',
    image: '/assets/objects/mega_hyper_relay.webp',
    description: 'Subspace beacon network reducing empire-wide fleet flight times by -8% per stage (up to -24%).',
    maxStage: 3,
    baseCost: { metal: 40000, crystal: 50000, deuterium: 25000, solaris: 3500 },
    stageSeconds: 90,
  },
  {
    id: 'aegis_citadel',
    name: 'Aegis Orbital Citadel',
    image: '/assets/objects/mega_aegis_citadel.webp',
    description: 'Planetary defense ring cutting raid losses and boosting orbital fortification strength by +15% per stage.',
    maxStage: 3,
    baseCost: { metal: 60000, crystal: 30000, deuterium: 20000, solaris: 4000 },
    stageSeconds: 90,
  },
] as const;

export function getUserMegastructures(userId: number) {
  const rows = db
    .prepare('SELECT * FROM megastructures WHERE user_id = ?')
    .all(userId) as {
      id: number;
      planet_id: number;
      structure_type: string;
      stage: number;
      status: string;
      completes_at: number;
    }[];
  const byType = new Map(rows.map((r) => [r.structure_type, r]));

  return MEGASTRUCTURE_DEFS.map((def) => {
    const r = byType.get(def.id);
    const stage = r?.stage ?? 0;
    const mult = Math.pow(2, stage);
    return {
      ...def,
      stage,
      status: r?.status ?? 'idle',
      planetId: r?.planet_id ?? null,
      completesAt: r?.completes_at ?? 0,
      nextCost: {
        metal: def.baseCost.metal * mult,
        crystal: def.baseCost.crystal * mult,
        deuterium: def.baseCost.deuterium * mult,
        solaris: def.baseCost.solaris * mult,
      },
    };
  });
}

export function startMegastructureStage(userId: number, planetId: number, structureType: string) {
  const def = MEGASTRUCTURE_DEFS.find((d) => d.id === structureType);
  if (!def) throw new Error('Invalid megastructure.');

  const now = Date.now();
  const planet = syncPlanetResources(planetId, now);
  if (!planet || planet.user_id !== userId) throw new Error('Planet not found.');

  const existing = db
    .prepare('SELECT * FROM megastructures WHERE user_id = ? AND structure_type = ?')
    .get(userId, structureType) as { id: number; stage: number; status: string } | undefined;
  const stage = existing?.stage ?? 0;
  if (existing?.status === 'building') throw new Error(`${def.name} is already under construction.`);
  if (stage >= def.maxStage) throw new Error(`${def.name} is already complete (Stage ${def.maxStage}).`);

  const mult = Math.pow(2, stage);
  const cost = {
    metal: def.baseCost.metal * mult,
    crystal: def.baseCost.crystal * mult,
    deuterium: def.baseCost.deuterium * mult,
    solaris: def.baseCost.solaris * mult,
  };
  if (
    planet.metal < cost.metal ||
    planet.crystal < cost.crystal ||
    planet.deuterium < cost.deuterium ||
    (planet.solaris ?? 0) < cost.solaris
  ) {
    throw new Error(
      `Insufficient resources (needs ${cost.metal.toLocaleString()} M, ${cost.crystal.toLocaleString()} C, ${cost.deuterium.toLocaleString()} D, ${cost.solaris.toLocaleString()} Solaris).`,
    );
  }

  db.prepare(
    'UPDATE planets SET metal = ?, crystal = ?, deuterium = ?, solaris = COALESCE(solaris, 0) - ? WHERE id = ?',
  ).run(planet.metal - cost.metal, planet.crystal - cost.crystal, planet.deuterium - cost.deuterium, cost.solaris, planet.id);

  const uRow = db.prepare('SELECT breakthroughs_json FROM users WHERE id = ?').get(userId) as
    | { breakthroughs_json?: string }
    | undefined;
  const breakthroughs = uRow?.breakthroughs_json ? JSON.parse(uRow.breakthroughs_json) : {};
  const singLvl = Math.min(3, breakthroughs.precursor_singularity ?? 0);
  const speedFactor = Math.max(0.4, 1 - 0.2 * singLvl);
  const completesAt = now + Math.max(10, Math.floor(def.stageSeconds * (stage + 1) * speedFactor)) * 1000;
  if (existing) {
    db.prepare(`UPDATE megastructures SET planet_id = ?, status = 'building', completes_at = ? WHERE id = ?`).run(
      planet.id,
      completesAt,
      existing.id,
    );
  } else {
    db.prepare(
      `INSERT INTO megastructures (user_id, planet_id, structure_type, stage, status, completes_at)
       VALUES (?, ?, ?, 0, 'building', ?)`,
    ).run(userId, planet.id, structureType, completesAt);
  }
  return { ok: true, completesAt };
}

export function processMegastructures(now = Date.now()): void {
  const done = db
    .prepare(`SELECT * FROM megastructures WHERE status = 'building' AND completes_at <= ?`)
    .all(now) as { id: number; user_id: number; structure_type: string; stage: number }[];

  for (const m of done) {
    const nextStage = m.stage + 1;
    db.prepare(`UPDATE megastructures SET stage = ?, status = 'idle', completes_at = 0 WHERE id = ?`).run(
      nextStage,
      m.id,
    );
    const def = MEGASTRUCTURE_DEFS.find((d) => d.id === m.structure_type);
    awardFlagshipXp(m.user_id, 100);
    sendMessage(
      m.user_id,
      'system',
      `Megastructure Complete: ${def?.name ?? m.structure_type} Stage ${nextStage}`,
      `${def?.name ?? m.structure_type} has reached Stage ${nextStage}/${def?.maxStage ?? 3}! Its empire-wide bonuses are now active.`,
    );
  }
}

// ===================== 5. AI DIPLOMACY & TRADE PACTS =====================
export function hasAiPact(userId: number, botId: number): boolean {
  const row = db
    .prepare('SELECT stance FROM ai_diplomacy WHERE user_id = ? AND bot_id = ?')
    .get(userId, botId) as { stance: string } | undefined;
  return row?.stance === 'pact';
}

export function getAiDiplomacy(userId: number) {
  const bots = db
    .prepare('SELECT id, username, bot_personality, score_total FROM users WHERE is_bot = 1 ORDER BY score_total DESC')
    .all() as { id: number; username: string; bot_personality: string | null; score_total: number }[];
  const rels = db
    .prepare('SELECT * FROM ai_diplomacy WHERE user_id = ?')
    .all(userId) as { bot_id: number; reputation: number; stance: string; last_tribute_day: string }[];
  const byBot = new Map(rels.map((r) => [r.bot_id, r]));
  const today = getTodayKey();

  return bots.map((b) => {
    const r = byBot.get(b.id);
    return {
      botId: b.id,
      username: b.username,
      personality: b.bot_personality ?? 'balanced',
      score: b.score_total,
      reputation: r?.reputation ?? 0,
      stance: (r?.stance ?? 'neutral') as 'hostile' | 'neutral' | 'friendly' | 'pact',
      tributeAvailable: r?.stance === 'pact' && r.last_tribute_day !== today,
    };
  });
}

export function performDiplomacyAction(
  userId: number,
  botId: number,
  action: 'gift' | 'pact' | 'taunt' | 'tribute',
  planetId: number,
) {
  const bot = db
    .prepare('SELECT id, username, bot_personality FROM users WHERE id = ? AND is_bot = 1')
    .get(botId) as { id: number; username: string; bot_personality: string | null } | undefined;
  if (!bot) throw new Error('AI empire not found.');

  const now = Date.now();
  const today = getTodayKey(now);
  const existing = db
    .prepare('SELECT * FROM ai_diplomacy WHERE user_id = ? AND bot_id = ?')
    .get(userId, botId) as
    | { reputation: number; stance: string; last_tribute_day: string }
    | undefined;

  let rep = existing?.reputation ?? 0;
  let stance = existing?.stance ?? 'neutral';
  let lastTribute = existing?.last_tribute_day ?? '';
  let replyText = '';

  if (action === 'gift') {
    const planet = syncPlanetResources(planetId, now);
    if (!planet || planet.user_id !== userId) throw new Error('Planet not found.');
    if (planet.metal < 5000 || planet.crystal < 3000) {
      throw new Error('Diplomatic Gift requires 5,000 Metal and 3,000 Crystal.');
    }
    db.prepare('UPDATE planets SET metal = metal - 5000, crystal = crystal - 3000 WHERE id = ?').run(planet.id);
    rep = Math.min(100, rep + 25);
    if (stance !== 'pact') stance = rep >= 25 ? 'friendly' : 'neutral';
    replyText = `${bot.username}: "Your tribute is appreciated, Commander. Our borders remain calm." (+25 Reputation)`;
  } else if (action === 'pact') {
    if (rep < 50) throw new Error('Requires at least +50 Reputation to sign a Non-Aggression & Trade Pact.');
    stance = 'pact';
    replyText = `${bot.username}: "Non-Aggression & Trade Pact ratified! Our warships will stand down and daily trade convoys are open."`;
  } else if (action === 'tribute') {
    if (stance !== 'pact') throw new Error('Requires an active Trade Pact.');
    if (lastTribute === today) throw new Error('Daily trade tribute already claimed today.');
    const planet = syncPlanetResources(planetId, now);
    if (!planet || planet.user_id !== userId) throw new Error('Planet not found.');
    db.prepare(
      'UPDATE planets SET metal = metal + 10000, crystal = crystal + 6000, solaris = COALESCE(solaris, 0) + 1200 WHERE id = ?',
    ).run(planet.id);
    lastTribute = today;
    replyText = `Received daily Trade Pact shipment from ${bot.username}: +10,000 Metal, +6,000 Crystal, +1,200 Solaris Alloy!`;
  } else {
    rep = Math.max(-100, rep - 40);
    stance = 'hostile';
    replyText = `${bot.username}: "Bold words, Commander. Our battlecruisers will remember this insult!" (-40 Reputation)`;
  }

  db.prepare(
    `INSERT INTO ai_diplomacy (user_id, bot_id, reputation, stance, last_tribute_day, updated_at)
     VALUES (?, ?, ?, ?, ?, ?)
     ON CONFLICT(user_id, bot_id) DO UPDATE SET
       reputation = excluded.reputation,
       stance = excluded.stance,
       last_tribute_day = excluded.last_tribute_day,
       updated_at = excluded.updated_at`,
  ).run(userId, botId, rep, stance, lastTribute, now);

  return { reputation: rep, stance, replyText };
}
