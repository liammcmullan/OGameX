# OGameX Command × Centauri Dawn — Mashup Plan

> **Working Title:** **Centauri Imperium** *(OGameX Command × Centauri Dawn)*  
> **Target Host:** `devbox3` (`192.168.1.234`)  
> **Proposed Ports:** `5185` (Unified Client) / `3005` (Unified Server) — *keeping `:5182` and `:5184` intact while building*  
> **HomeLab Standard:** PM2-managed, `0.0.0.0` binding, About modal with Version, Build Date, and **`A LIam's HomeLab App`**

---

## 1. The Vision: Two-Scale Sci-Fi Grand Strategy

**OGameX Command** and **Centauri Dawn** are a near-perfect architectural and gameplay match:

| Dimension | OGameX Command (`:5184`) | Centauri Dawn (`:5182`) | Combined (**Centauri Imperium**) |
|---|---|---|---|
| **Scale** | **Macro / Galactic:** Galaxies, systems, fleets, moons, jump gates, orbital combat | **Micro / Planetary Surface:** Isometric PixiJS 8 alien world, bases, terraforming, Bloom ecology, ground/sea/air RTS | **Seamless Two-Layer Empire:** Command fleets in orbit, then zoom straight down to build and fight on the planet surface |
| **Tech Stack** | TypeScript 5, React 19, Vite 6, Zustand, Fastify 5, WS, SQLite | TypeScript 5, React 19, Vite 6, Zustand, **PixiJS v8**, Fastify 5, WS, SQLite | **100% shared stack** — zero language friction, direct package reuse |
| **Simulation** | Real-time persistent server ticks | Deterministic fixed-timestep RTS (`1×/2×/4×` + Pause) | Persistent galactic clock + on-demand live surface RTS with AI Governors |
| **Opponents** | 6+ autonomous AI empires (Miner / Raider / Balanced) | 7 ideological factions + Native Bloom lifeforms | Ideological galactic empires with surface armies & living alien worlds |

Think **OGame** + **Sid Meier's Alpha Centauri** + **Star Wars: Empire at War**: you expand across a galaxy of star systems, fight 6-round fleet battles in orbit, and drop custom-designed ground armies onto living alien worlds to conquer or terraform them.

---

## 2. How the Two Games Mesh Together

```mermaid
flowchart TB
  subgraph Orbit["Galactic & Orbital Layer (@ogamex/game-core)"]
    G[Galaxy Map & Star Systems]
    F[Fleet Dispatch & 6-Round Space Combat]
    M[Moons, Phalanx, Jump Gates & IPMs]
    R[Empire Research & Dark Matter Merchant]
  end

  subgraph Bridge["Orbital-to-Surface Bridge"]
    B1[Planet Seed & Biome Mapping]
    B2[Resource Extraction & Orbital Drops]
    B3[Orbital Supremacy -> Ground Invasion]
    B4[Ideological Factions & Secret Projects]
  end

  subgraph Surface["Planetary Surface Layer (@centauri/engine + PixiJS 8)"]
    S1[Isometric Living Planet & Bloom Ecology]
    S2[Colony Bases, 21-Tile Yields & Terraforming]
    S3[Modular Unit Workshop & Ground/Sea/Air RTS]
    S4[Social Engineering & Planetary Council]
  end

  Orbit <--> Bridge
  Bridge <--> Surface
```

### 2.1 "Land on Planet" — Deterministic Planet Generation from Orbital Slots
Every planet in the Galaxy Map (`[Galaxy:System:Position]`) deterministically seeds a unique **Centauri Dawn** isometric map (`seed = hash(universeSeed, galaxy, system, position)`):
- **Inner Orbits (Slots 1–3, Hot):** Arid/volcanic terrain, high solar energy yield, low rainfall, scarce Bloom. Ideal for **Energy & Crystal** worlds.
- **Habitable Zone (Slots 4–11, Temperate):** Oceans, rivers, fertile valleys, active **Native Bloom** ecosystems, ruins/landing pods. Ideal for **Capital & Population** worlds.
- **Outer Orbits (Slots 12–15, Cold):** Frozen tundra, deep rocky mountains, rich **Deuterium** ice shelves, harsh terrain. Ideal for **Fuel & Mining** outposts.

### 2.2 Unified Resource & Economy Bridge
Instead of two disconnected economies, the surface directly powers the orbital empire:
- **Surface Minerals → Orbital Metal** (base mineral surplus converts into hourly Metal income + mine efficiency bonus).
- **Surface Energy & Labs → Orbital Crystal & Research** (surface Energy Exchange & Research Labs boost galactic Crystal output and accelerate OGameX tech research).
- **Surface Boreholes / Ocean Platforms / Bloom Harvesting → Orbital Deuterium & Dark Matter** (harvesting alien Bloom or rare planetary ruins generates earned Dark Matter).
- **Orbital Supply Drops:** Send a **Transport Fleet** from a rich industrial world to drop Metal/Crystal or prefabricated **Colony Pods / Engineer Rigs** directly onto a newly colonized planet's surface!

### 2.3 Two-Stage Planetary Conquest (Orbit + Ground)
Conquering an enemy world becomes a thrilling two-stage operation:
1. **Stage 1 — Orbital Supremacy (OGameX Battle Engine):**
   - Your space fleet fights the defender's orbital ships and planetary defenses (6-round battle with rapidfire & shields).
   - Winning grants **Orbital Blockade** over the planet for 30 minutes.
   - Surviving **Bombers** and **Interplanetary Missiles** can bombard surface bases to weaken Fortified Perimeters before landing.
2. **Stage 2 — Ground Invasion (Centauri Dawn Engine):**
   - Load custom **Unit Workshop** ground/air divisions (*Particle Rovers, Aegis Infantry, Hovertanks, Aero-Gliders*) into **Assault Transports** (new ship type or Large Cargo retrofit).
   - Drop them onto the defender's isometric surface map!
   - **Player Choice:**
     - **Command Live:** Zoom into the PixiJS surface map and fight the real-time ground assault directly (against the defender if online, or their `@centauri/ai` Governor if offline/AI).
     - **Auto-Resolve:** Click "Auto-Resolve Ground Assault" to simulate the battle instantly using `@centauri/engine`'s combat resolver — so you never *have* to micro every raid.
   - Capturing the enemy's surface bases flips ownership of the entire planet (or lets you loot/raze it and withdraw to orbit)!

### 2.4 Ideological Factions & Social Engineering Across Both Layers
When creating your Commander, you pick one of Centauri Dawn's **7 Ideological Factions**, and your **Social Engineering** policies (`Politics`, `Economics`, `Values`, `Future Society`) apply empire-wide:

| Faction | Galactic Bonus (OGameX Layer) | Surface Bonus (Centauri Dawn Layer) |
|---|---|---|
| **Lumen Collegium** | +20% Empire Research Speed | +2 Research, free starting tech |
| **Ironhold Legion** | +1 Weapons & Armour Tech effective level | +1 Morale, veteran ground units |
| **Meridian Exchange** | Better Merchant ratios & +15% Cargo capacity | +1 Economy, trade income |
| **Verdant Accord** | Higher Deuterium & Dark Matter from Expeditions | +1 Planet, early Bloom yields |
| **Nadir Collective** | -15% Building & Shipyard construction time | +1 Industry, +1 Growth |
| **The Concord Directorate** | +15% Planetary Defense repair & shield bonus | +2 Police, cheaper base defenses |
| **The Ascendant Covenant** | +2 Espionage Tech effective level & stronger Phalanx | +1 Morale, +1 Probe |

### 2.5 Cross-Layer Tech Tree, Secret Projects & Ecology Backlash
- **Shared Tech Progression:** Galactic techs unlock advanced surface Unit Workshop components (*Plasma Tech* → Plasma Lance, *Hyperspace Drive* → Orbital Lancer chassis, *Graviton* → Zero-Point Reactor). Surface techs unlock galactic bonuses (e.g., *Bio-Genesis* boosts planet max fields).
- **World-Unique Secret Projects:** Building a Secret Project on a planet's surface (e.g., *Orbital Transit Grid*, *Planetary War College*, *Zero-Point Spire*) grants an **empire-wide galactic buff** — and makes that planet a high-value strategic target worth defending with Moons and Fleets!
- **Industrial Eco-Backlash:** Cranking OGameX Metal/Crystal Mines past Lv.15 on a living planet increases surface **Eco-Damage**, triggering **Bloom Eruptions** and Native Swarmer attacks on your surface bases unless you invest in ecological facilities or terraform responsibly!

### 2.6 Unified Victory Conditions
On a HomeLab server, players (and AI empires) can pursue any of 4 grand victory paths:
1. **Galactic Domination:** Control ≥50% of inhabited systems or eliminate rival empires.
2. **Transcendence Victory:** Build *Ascent to Transcendence* on a flagship world and **defend it in orbit** for a countdown window while rival AI empires rally fleets to stop you!
3. **Galactic Council:** Win a ≥75% Diplomatic vote among all empires.
4. **Endless Sandbox:** Keep playing after victory (classic HomeLab mode).

---

## 3. Solving the 3 Hard Design Challenges

### Challenge 1: Time Scale Mismatch (24/7 Persistent Orbit vs. Fast RTS Surface)
- **Problem:** OGameX fleets and mines run continuously 24/7, while Centauri Dawn's RTS runs at `1×/2×/4×` with Pause.
- **Solution — Macro/Micro Time Decoupling:**
  - While you are in **Galactic View**, your planets run in **Strategic Summary Mode** (calculating hourly surface yields and eco-damage cleanly in SQLite without burning CPU on 50 active tilemaps).
  - When you click **"Land on Planet"** (or launch a **Ground Invasion**), the client loads that planet's deterministic `@centauri/engine` state into the live PixiJS 8 renderer.
  - When you **Return to Orbit**, the surface snapshot (bases, yields, units, eco-damage) commits back to the server and immediately updates your planet's galactic production & garrison stats!

### Challenge 2: Micromanagement Fatigue Across Multiple Colonies
- **Problem:** Managing 21-tile maps on 6+ colonies at once would feel overwhelming.
- **Solution — Built-In Planetary Governors (`@centauri/ai`):**
  - Every colony has a toggleable **AI Governor** (*Economic Focus*, *Fortress Defense*, *Eco-Harmony*, or *Manual Command*) powered directly by Centauri Dawn's existing `@centauri/ai` package!
  - You only zoom down to the surface on planets you *want* to personally architect, terraform, or invade — while Governors keep your other colonies growing automatically.

### Challenge 3: DevBox 3 Resource Budget (`8 GB RAM`, `12 GB Free Disk`)
- Both games are pure TypeScript + Node 20 + SQLite + Vite.
- A unified build adds **~150 MB disk** and **~120 MB RAM** under PM2 — comfortably within DevBox 3's limits, with zero Docker or extra runtimes needed.

---

## 4. Technical Architecture Options

| Option | Approach | Pros | Cons |
|---|---|---|---|
| **Option A (Recommended): Unified Monorepo (`centauri-imperium`)** | New workspace repo on `devbox3` (`:5185` / `:3005`) importing `@ogamex/game-core`, `@centauri/engine`, `@centauri/rules-data`, and `@centauri/ai` directly | Single login, seamless Orbit ↔ Surface zoom, unified DB, shared state & audio suite, leaves both standalone games untouched | Requires wiring a clean adapter package (`packages/bridge`) |
| **Option B: Microservice Federation** | Keep `:5184` and `:5182` running separately and link them with shared JWT + webhook sync | Lowest initial refactor | Clunky tab-switching UX, harder to keep resources & invasions atomic |

### Proposed Monorepo Structure (Option A)
```text
/home/liam/game/centauri-imperium
├── packages/
│   ├── galactic-core/    ← from OGameX @ogamex/game-core (fleets, space combat, galaxy, moons)
│   ├── surface-engine/   ← from Centauri Dawn @centauri/engine (isometric map, RTS, Bloom, combat)
│   ├── surface-ai/       ← from Centauri Dawn @centauri/ai (AI rivals + friendly Planetary Governors)
│   ├── rules-data/       ← unified JSON rules (factions, techs, ships, workshop parts, projects)
│   └── bridge/           ← NEW: planet-seed mapper, resource conversion, orbital-drop & invasion resolver
├── apps/
│   ├── server/           ← Fastify 5 + WS + SQLite (port 3005)
│   └── client/           ← React 19 + Tailwind v4 + PixiJS 8 + Centauri Audio Suite (port 5185)
└── ecosystem.config.cjs  ← PM2 config (centauri-imperium + centauri-imperium-server)
```

---

## 5. Phased Implementation Roadmap

### Phase 1: Foundation & "Land on Planet" (`v0.1.0`)
- Scaffold `/home/liam/game/centauri-imperium` on `devbox3` (ports `5185` / `3005`), register in `AGENTS.md` and Dashboard (`:5180`), include standard **About** modal (`A LIam's HomeLab App`).
- Import `@ogamex/game-core` and `@centauri/engine` + PixiJS 8 `PlanetRenderer`.
- Add **"Land on Planet"** button to the OGameX Overview & Galaxy views that deterministically generates and renders that planet's biome-matched Centauri Dawn isometric surface map, with instant **"Return to Orbit"** toggle and SQLite surface-snapshot persistence.

### Phase 2: Unified Economy, Factions & Planetary Governors (`v0.3.0`)
- Add **7 Ideological Factions** selector at registration + **Social Engineering** panel affecting both galactic & surface multipliers.
- Wire **Surface → Orbit resource yields** (Minerals → Metal, Energy/Labs → Crystal/Research, Boreholes/Bloom → Deuterium/Dark Matter).
- Enable **Planetary Governors** (powered by `@centauri/ai`) so secondary colonies develop automatically while you focus on your key worlds.

### Phase 3: Orbital Drops & Two-Stage Planetary Conquest (`v0.5.0`)
- Add **Assault Transport** ship class + Unit Workshop garrison staging on planets.
- Implement **Orbital Blockade → Orbital Bombardment → Ground Drop** mission flow.
- Support both **Live PixiJS Ground Invasion** and **One-Click Auto-Resolve**, flipping planet ownership on base capture.

### Phase 4: Shared Secret Projects, Eco-Backlash & Grand Victory (`v0.8.0`)
- Connect high-level OGameX mines to surface **Eco-Damage & Bloom Eruptions**.
- Wire **Secret Projects** built on planet surfaces to empire-wide galactic buffs.
- Implement the **Transcendence Siege Event** (AI empires unite to attack your flagship planet in orbit while the Transcendence countdown ticks!) and **Galactic Council**.

### Phase 5: Audio, Polish & Balance (`v1.0.0`)
- Bring in Centauri Dawn's **Web Audio SFX & Music crossfade system** (ambient space theme in Galaxy View, planetary theme on Surface View, battle stingers on combat).
- Add automated nightly SQLite backups and end-to-end tests across both layers.

---

## 6. Decisions to Confirm Before Starting
1. **Separate New App vs. In-Place Evolution:** Should we build this as a brand-new standalone mashup app (`/home/liam/game/centauri-imperium` on `:5185` / `:3005`) so both **OGameX Command** (`:5184`) and **Centauri Dawn** (`:5182`) stay untouched? *(Recommended: Yes!)*
2. **Default Invasion Mode:** When invading a planet, should **Live Surface RTS** be the default (with an Auto-Resolve button), or **Auto-Resolve** by default (with a "Command Ground Battle Live" button)?
3. **Multiplayer Scope:** Solo vs. 6–7 Ideological AI Empires, or LAN Co-op / PvP with friends?

---

## 7. Implementation Status
- [x] **Phase 1 Prototype Live (`/home/liam/game/centauri-imperium` on `:5185` / `:3005`):** Standalone monorepo built and deployed via PM2 alongside DevBox 3 Dashboard (`:5180`), leaving both **OGameX Command (`:5184`)** and **Centauri Dawn (`:5182`)** completely separate and untouched. Includes 7 ideological factions, deterministic planet seeding, **Land on Planet (Surface RTS)**, **Return to Orbit** resource extraction sync, and **Ground Drop** invasions.
- *(Currently paused while active development focuses on standalone OGameX Command.)*
