# OGameX → DevBox 3 Modernization Plan

> **Target Host:** `devbox3` (`192.168.1.234`)  
> **Target Ports:** `5184` (Web App) / `3004` (API & WebSocket Server, if split)  
> **Process Manager:** PM2 (`0.0.0.0` binding, persisted via `pm2 save`)  
> **Standard Branding:** Includes **About** modal/footer with Version, Build Date, and **`A LIam's HomeLab App`**

---

## 1. Executive Summary & Current State Audit

OGameX is a feature-rich, open-source PHP/Laravel recreation of classic OGame (pre-Lifeforms era) with solid backend domain logic, 10 fleet mission types, a dual PHP/Rust combat engine, and 228 automated tests. However, **its deployment model and frontend are fundamentally mismatched with both modern web standards and the `devbox3` HomeLab environment**.

### Codebase Audit (`/Volumes/devbox3/OGameX`)
| Area | Current State | Assessment |
|---|---|---|
| **Backend** | Laravel 13 (`php ^8.5`), 35 Eloquent models, 34 services, 97 DB migrations, 228 Pest tests | Well-structured domain logic, but coupled to Blade HTML views and 4 separate daemon roles (`app`, `scheduler`, `queue`, `reverb`) |
| **Battle Engine** | Dual implementation: `PhpBattleEngine` + `RustBattleEngine` (via PHP FFI) | High maintenance overhead; requires Rust toolchain (`cargo`) to build |
| **Frontend** | 216 Blade templates (`main.blade.php` is 2,025 lines), **jQuery 1.12.4**, jQuery UI 1.12.1, a **1.4 MB obfuscated legacy JS blob** (`e7c74974620fa35b197315ebdbb8c2.js`), Vite 8 used only to concatenate non-ESM scripts | Heavily dated, fixed-width (~1000px) 2010 desktop layout, no mobile/responsive support, full-page reloads, inline `<script>` tags |
| **Assets** | `107 MB` of GameForge raster images/sprites in `public/img/` | Bloated, non-WebP, includes copyrighted/legacy sprite sheets |
| **Incomplete/Stub Features** | `PaymentController` (empty iframe), `RewardsController` (placeholder), `PremiumController` / `ShopController` (static stubs), `#TODO_` links in layout | Dead links and commercial OGame remnants |
| **Deployment** | 7-container Docker Compose stack (`db`, `app`, `scheduler`, `queue`, `nginx`, `reverb`, `phpmyadmin`) on ports `80/443/8080/8090` | Heavyweight and incompatible with `devbox3` as-is |

### DevBox 3 Environment Audit (`192.168.1.234`)
| Resource / Runtime | Current Status on `devbox3` | Impact on Plan |
|---|---|---|
| **RAM / Disk** | `8.0 GiB` RAM (`7.2 GiB` available) / `40 GB` disk (**`12 GB` free**) | **Critical constraint:** Installing Docker + 7 containers + Rust toolchain would consume ~5–8 GB and risk filling the disk |
| **Node.js / npm / PM2** | **Installed:** Node `v20.20.2`, npm `11.16.0`, PM2 `7.0.1` | Native runtime for all other HomeLab apps (`alphacentauri`, `spacetrader`, `dashboard`, `towers`, etc.) |
| **MariaDB** | **Installed & Running:** MariaDB `11.8.9` on `127.0.0.1:3306` | Can reuse directly — no containerized database needed |
| **Docker / PHP / Composer / Cargo / Nginx** | **Not installed** | Running Laravel natively would require installing PHP 8.5 + extensions + Composer; Docker is not present |
| **Port Allocation** | `5173–5183` and `3000–3003` are in use | Next free ports: **`5184`** (web) and **`3004`** (API/WS) |

---

## 2. Architecture Strategy: Two Viable Paths

Before writing code, choose between two modernization paths:

### Option A (Recommended): Native TypeScript / React / Node.js Modernization
Port the OGameX game rules, formulas, and database schema into a clean TypeScript monorepo matching the rest of `devbox3` (same pattern as `alphacentauri` and `spacetrader`):
- **Frontend (`apps/client`, port `5184`):** React 19 + TypeScript + Vite + Tailwind CSS + Zustand/TanStack Query.
- **Backend (`apps/server`, port `3004`):** Node.js + Fastify (or Express) + Socket.IO/WebSockets + Drizzle ORM connected to `devbox3`'s existing **MariaDB 11.8.9** (or SQLite for zero-config portability).
- **Shared Core (`packages/game-core`):** Pure TypeScript game formulas, object definitions, combat engine, and fleet math — shared between server and client (enables instant client-side previews & built-in combat simulator).
- **Process Management:** 1–2 lightweight PM2 processes (`ogamex-client`, `ogamex-server`), `< 150 MB` RAM total, `< 300 MB` disk.

### Option B: Headless Laravel 13 API + Modern React SPA
Keep the existing Laravel backend and replace only the frontend + Docker layer:
- Install **PHP 8.5 + Composer** natively on `devbox3` (skipping Docker and Rust; use `PhpBattleEngine`).
- Convert Laravel controllers to JSON API endpoints (or add Inertia.js / API routes) backed by existing MariaDB 11.8.9.
- Build a new React/Vite SPA on port `5184` talking to Laravel on `3004`.
- Manage PHP server, queue worker, scheduler, and Reverb via PM2.

### Comparison Matrix
| Criteria | Option A: TS / React / Node Monorepo | Option B: Headless Laravel + React SPA |
|---|---|---|
| **DevBox 3 Consistency** | 100% native (`Node 20` + `PM2`, zero new system packages) | Adds PHP 8.5 + Composer + 4 PHP daemons to a Node box |
| **Disk / RAM Footprint** | Very low (~250 MB disk, ~120 MB RAM) | Moderate (~600 MB disk, ~350 MB RAM) |
| **Time to Full Feature Parity** | Longer (phased port of 10 missions & formulas, using PHP repo as spec) | Faster for backend mechanics (reuses existing PHP services & 228 tests) |
| **Frontend Quality & Real-Time UX** | Modern SPA + shared TS formulas for live calculators/simulators | Modern SPA, but formulas duplicated or fetched via API |
| **Long-Term Maintainability** | Single language (TypeScript) across full stack | Split stack (PHP 8.5 + TypeScript) |

> **Recommendation:** **Option A** if you want a clean, fast, HomeLab-native space strategy web app with AI bots and modern UX that fits seamlessly alongside `alphacentauri` and `spacetrader`. Choose **Option B** if 100% OGame-accurate legacy parity (ACS unions, moon destruction, phalanx, jump gates, wreck fields) on day one is the top priority.

---

## 3. What Should Be Updated (Modernized)

### 3.1 Frontend & UI/UX
- **Replace all 216 Blade templates & jQuery 1.12.4** with a component-based **React + TypeScript + Tailwind CSS** SPA.
- **Responsive Design:** Replace the fixed ~1000px layout with a fluid dark-mode command-center interface that works cleanly on desktop monitors, laptops, and tablets/phones.
- **Zero Full-Page Reloads:** Instant client-side navigation between Overview, Resources, Facilities, Research, Shipyard, Defense, Fleet, Galaxy, Messages, and Alliance.
- **Real-Time State via WebSockets:**
  - Smooth 60fps/1s client-side resource tickers synced to server timestamps.
  - Live countdowns for building, research, shipyard queues, and fleet flights.
  - Instant push notifications for incoming attacks, battle reports, espionage reports, and chat messages (no polling).
- **Modern Fleet Dispatch UX:** Replace the clunky 3-step OGame form with a streamlined single-screen fleet composer featuring saved templates, target autocomplete/bookmarks, live fuel/cargo/flight-time calculators, and one-click "Send Max Cargo" / "Spy" / "Recycle" actions.
- **Interactive Galaxy Map:** Fast keyboard/scroll system navigation with visual indicators for debris fields, moons, activity timers, and one-click espionage/attack/colonize buttons.

### 3.2 Assets & Performance
- **Optimize the `107 MB` `public/img/` directory:** Convert raster sprites to **WebP/AVIF**, strip unused legacy UI chrome/borders/gifs, and replace icon sprites with crisp SVGs (Lucide icons + custom sci-fi SVGs). Target total asset size: **`< 10 MB`**.
- **Clean Vite Build:** Remove the `concatLegacyBundles` hack in `vite.config.js` and use standard ES modules with code-splitting and tree-shaking.

### 3.3 Backend & Infrastructure
- **Database:** Connect directly to `devbox3`'s existing **MariaDB 11.8.9** with a dedicated `ogamex` database and least-privilege user (replacing hardcoded `root`/`toor` credentials). Consolidate the 97 historical migrations into a clean baseline schema if doing Option A.
- **Background Jobs & Timers:** Consolidate the separate `scheduler`, `queue-worker`, and `reverb` containers into an integrated event loop / cron scheduler inside the PM2-managed server process, using atomic DB transactions to prevent fleet/queue race conditions.
- **Authentication:** Clean, lightweight auth with Argon2/bcrypt password hashing, HTTP-only cookies/JWT, and a simplified registration flow suitable for a private HomeLab server.

---

## 4. What Should Be Added

### 4.1 HomeLab-First Gameplay Enhancements
Classic OGame assumes hundreds of concurrent human players. On a private `devbox3` HomeLab server (solo or 2–6 friends), the universe feels empty without these additions:
1. **AI Bot Empires (Configurable NPCs):**
   - Autonomous AI players with distinct personalities (*Turtle/Miner*, *Aggressive Raider*, *Balanced Explorer*).
   - Bots upgrade mines, research tech, colonize nearby planets, build fleets/defenses, and periodically probe or raid players based on difficulty settings.
   - Makes espionage, defense building, fleet-saving, and combat genuinely fun even in single-player!
2. **Universe Speed Presets & Live Admin Controls:**
   - One-click presets: **Solo Sandbox** (25x economy / 10x fleet / 25x research), **Weekend Blitz** (100x / 20x / 100x), **Relaxed** (5x / 2x / 5x), or **Classic** (1x).
   - Live admin sliders to tweak economy speed, fleet speed, debris ratio, defense repair rate, and AI aggression without restarting.
3. **Built-In Combat Simulator:**
   - Integrated right into the Fleet & Espionage Report views ("Simulate Battle" button pre-fills enemy ships/defenses/tech from an espionage report!).
   - Runs 10–100 Monte Carlo rounds in milliseconds and displays win/draw/loss probability, expected losses, loot, and debris field size.
4. **Empire Overview (Multi-Planet Command Screen):**
   - Single-table overview of all owned planets & moons: resources, hourly production, storage fill bars, active build/shipyard queues, and stationed fleets (classic OGame paid Commander feature, unlocked free for everyone).
5. **Browser Notifications & Optional Audio Cues:**
   - Optional Web Notification alerts and subtle sci-fi sound effects for build completions, fleet arrivals, and incoming attacks.

### 4.2 DevBox 3 HomeLab Standards
1. **Standard About Modal / Footer:**
   - Displays **Version** (from `package.json`), **Build Date** (injected via Vite `define`), and the required tag: **`A LIam's HomeLab App`**.
2. **DevBox 3 Dashboard Integration:**
   - Add an OGameX card/link to `dashboard` (`http://192.168.1.234:5180`).
   - Document allocated ports (`5184`, `3004`) in `/Volumes/devbox3/AGENTS.md`.
3. **Observability & Backups:**
   - `/api/health` endpoint returning DB connectivity, active fleet queue status, uptime, and version.
   - Lightweight daily `mysqldump` cron script with 7-day rolling backups stored locally.

---

## 5. What Should Be Dropped (Removed)

| Component to Drop | Why |
|---|---|
| **7-Container Docker Stack** (`Dockerfile`, `docker-compose*.yml`, `docker/`, `ogamex-phpmyadmin`) | Docker is not installed on `devbox3`; `12 GB` free disk cannot comfortably host multi-container builds + Rust; PM2 + native MariaDB is far leaner. |
| **Rust FFI Battle Engine** (`rust/`) | Requires installing `rustup`/`cargo` (~1.5 GB disk) and maintaining two parallel engines. For HomeLab player counts, a single TypeScript (or pure PHP) battle engine simulates 6-round battles in a few milliseconds. |
| **Commercial / Monetization Stubs** (`PaymentController`, `ShopController` static DM boosters, `PremiumController` paywalls, `RewardsController`, GameForge legal/privacy/support links) | Non-functional placeholders from commercial OGame. Replace Dark Matter paywalls with purely earned gameplay rewards (or remove Officers entirely). |
| **Legacy jQuery Ecosystem** (`jquery-1.12.4`, `jquery-ui-1.12.1`, `anythingslider`, `jquery.ba-bbq`, `jquery.colorpicker`, `1.4 MB` obfuscated `e7c749...js`, `outgame/*.js`) | Security vulnerabilities, unmaintainable obfuscated code, incompatible with modern SPA architecture. |
| **Commented-Out Lifeforms Stubs** | Dead HTML/CSS comments for Population/Food/Lifeforms in `main.blade.php`. |
| **Public MMO Anti-Cheat / Multi-Account Heuristics** (`ServerAdministrationController` IP-collision banning) | Unnecessary overhead on a private LAN/HomeLab server where family/friends share an IP. |
| **Unused Integrations** (`spatie/laravel-discord-alerts`, `laravel/sail`, `laravel/ui`, `barryvdh/laravel-debugbar`) | Bloat not needed in the modernized app. |

---

## 6. What Needs Tweaking & Cleanup

1. **Universe Size Defaults (`UniverseConstants`):**
   - Current default: `9 galaxies × 499 systems × 15 slots` (**67,365 planet slots**) — way too sparse for 1–5 players.
   - **Tweak:** Default to **`1–2 galaxies × 50–100 systems × 15 slots`** (configurable at universe creation) so players and AI bots are within exciting flight range.
2. **Default Game Speeds:**
   - Current `1x` speed makes early-game mines and research take hours/days.
   - **Tweak:** Default to **`10x` Economy, `5x` Fleet, `10x` Research** for snappy, rewarding HomeLab sessions.
3. **Dark Matter & Officers Rebalance:**
   - Keep Dark Matter as an **earned-only resource** from Expeditions, achievements, and passive regeneration, usable for fun conveniences (Planet Relocation, Merchant calls, Queue Halving) with zero payment UI.
4. **Network & Port Binding:**
   - Never bind to `localhost`/`127.0.0.1` or ports `80/443`.
   - Bind frontend to `0.0.0.0:5184` and API/WebSockets to `0.0.0.0:3004`, accessed via `http://192.168.1.234:5184`.
5. **macOS SMB AppleDouble Cleanup:**
   - Currently the repo contains macOS `._*` metadata files (including `.git/objects/pack/._pack-*.idx`, which triggers `error: non-monotonic index` in `git`).
   - **Tweak:** Remove all `._*` files via SSH on `devbox3` and add `._*` and `.DS_Store` to `.gitignore`.
6. **Clean Environment Configuration:**
   - Replace `.env.example` defaults (`DB_PASSWORD=toor`, `APP_URL=http://localhost`, `REVERB_HOST=localhost`) with secure generated secrets and `192.168.1.234` host defaults.

---

## 7. Phased Implementation Roadmap

### Phase 0: Architecture Decision & Environment Prep
- Confirm **Option A (TS/React/Node Monorepo)** vs. **Option B (Headless Laravel + React SPA)**.
- Clean up `._*` AppleDouble files and fix `.git` pack warnings on `devbox3`.
- Provision dedicated `ogamex` database & user in `devbox3`'s MariaDB 11.8.9.
- Reserve ports `5184` (client) and `3004` (server) in `/Volumes/devbox3/AGENTS.md`.

### Phase 1: Foundation & Playable Shell
- Scaffold project structure, Vite + React + Tailwind CSS frontend, API/WebSocket server, and PM2 ecosystem config (`ecosystem.config.cjs`).
- Implement Authentication (login/register, first user = admin) and initial planet creation.
- Build the responsive Command Center shell: top resource bar (live tickers), collapsible left nav, planet switcher sidebar, and **About modal** (`Version`, `Build Date`, `A LIam's HomeLab App`).
- Deploy skeleton to `http://192.168.1.234:5184` via PM2 and register on `dashboard` (`:5180`).

### Phase 2: Core Economy & Progression Loop
- Implement all Buildings (Mines, Solar/Fusion, Storages), Facilities (Robotics, Nanite, Shipyard, Research Lab, Missile Silo), Research Tech Tree, Shipyard, and Defenses.
- Implement server-authoritative build/research/unit queues with atomic completion processing and live WebSocket updates.
- Add Energy balance calculations, resource production settings, and the **Empire Overview** screen.

### Phase 3: Galaxy, Fleet Dispatch & Combat Engine
- Build the interactive Galaxy Map (colonize, spy, attack, recycle, debris fields).
- Implement the Fleet Mission engine: Transport, Deployment, Colonisation, Espionage, Attack, Recycle, and Expedition.
- Implement the unified **Battle Engine** (6-round combat, rapid-fire, shield bounce, hull explosion, loot, debris generation, defense repair) with comprehensive unit tests ported from OGameX's test suite.
- Build rich interactive **Battle Reports**, **Espionage Reports**, and the **Built-In Combat Simulator**.

### Phase 4: HomeLab Differentiators
- Implement **AI Bot Empires** (configurable count, difficulty, and archetypes) that expand, mine, build fleets, and interact with the player.
- Build the **Admin & Universe Control Panel** (live speed presets, resource/fleet grants, AI controls, universe reset).
- Add browser notifications, optional sound effects, and automated MariaDB backup script.

### Phase 5: Advanced Mechanics & Polish
- Add Moons (creation from debris, Lunar Base, Sensor Phalanx, Jump Gate), Wreck Fields / Space Dock, Character Classes, Alliances, Highscores, and real-time Chat.
- Optimize/compress all visual assets (`< 10 MB`), polish mobile/tablet layouts, and run end-to-end verification on `devbox3`.

---

## 8. Key Decisions Needed Before Implementation

1. **Stack Choice:** Do you want **Option A** (full TypeScript/React/Node.js modernization — zero PHP, 100% consistent with your other `devbox3` apps) or **Option B** (keep Laravel 13 PHP backend + new React SPA)?
2. **Visual Direction:** Should we optimize and reuse the classic OGameX planet/ship artwork (converted to WebP), or create a fresh, original modern sci-fi aesthetic?
3. **Gameplay Scope:** Will this primarily be **Solo vs. AI Bots**, **LAN Multiplayer with friends**, or **Both**?
4. **Dark Matter & Officers:** Keep Dark Matter as an earned-only gameplay currency (expeditions/milestones), or drop Dark Matter & Officers completely?

---

## 9. Implementation Status & Changelog (Current: `v1.4.0`)

> **Live Web App:** `http://192.168.1.234:5184` · **API Health:** `http://192.168.1.234:3004/api/health` · **Dashboard:** `http://192.168.1.234:5180`  
> **Release Status:** **`v1.4.0` AI Overseer & Away-Mode Guardian** — Admin-governed AI General / Consultant / Overseer delegation system running natively on DevBox 3.

### Completed Milestones
- [x] **Core Foundation (`v0.1.0`):** Native TypeScript monorepo (`modern/packages/game-core`, `apps/server`, `apps/client`) running on `devbox3` via PM2 (`:5184` web, `:3004` API/WS), SQLite persistence, authentic OGameX formulas, 6-round combat engine, Monte Carlo simulator, 7 fleet missions, 6 seeded AI Bot Empires, and standard **About** modal (`Version`, `Build Date`, `A LIam's HomeLab App`).
- [x] **Dashboard, Backups & Visual Upgrade (`v0.2.0`):** Registered on DevBox 3 Dashboard (`:5180`), nightly SQLite backup cron (`modern/scripts/backup-db.sh`, 7-day retention), `63` object + `15` orbital biome WebP artwork (`107 MB` → `324 KB`), animated starfield/orbit hero, live queue countdown banners, and visual round-by-round **Battle Report** & **Espionage Report** cards.
- [x] **Smarter AI Bot Empires, Beginner Protection & 5-Slot Build Queue (`v0.3.0`):**
  - AI bots research tech, colonize up to 3 worlds, harvest debris fields, launch fair scaled raids with incoming warnings, and post `[GALAXY NEWS]` transmissions.
  - Admin controls: **Spawn New AI Empire**, **Run AI Bot Decision Cycle**, **Reset Universe**, and **Beginner Immunity Threshold** slider (`500` pts default — blocks AI & PvP probes/raids against new players).
  - **5-Slot Sequential Construction Queue** per planet with projected requirements, chained timers, and clean gap-packing refunds.
- [x] **Classic OGame Deep Mechanics (`v0.4.0`):**
  - **Moons:** Debris-based moon creation, Lunar Base, Sensor Phalanx scanner, and Quantum Jump Gate.
  - **Alliances:** Create/join alliances, member rosters, combined score rankings, and Alliance Comms.
  - **Merchant & Fleet Templates:** Trade resources at 3:2:1 using 500 earned Dark Matter; save/load reusable fleet compositions.
  - **Missile Attacks:** Missile Silo capacity + Anti-Ballistic & Interplanetary Missile strikes against planetary defenses.
- [x] **Real-Time Polish & Quality of Life (`v0.5.0`):**
  - Live WebSocket Chat streaming in both **Universe Comms** and **Alliance Comms**.
  - Toggleable Browser Notifications + procedural Web Audio sci-fi chimes in the top bar.
  - Interactive **Tech Tree** modal with search, live met/unmet prerequisites, and reverse-unlock links.
- [x] **Resource Settings & Colony Management (`v0.6.0`):**
  - Per-planet `0–100%` power sliders for Mines, Solar/Fusion Plants, and Solar Satellites with live Energy/output preview.
  - **Queue Halving (`-50%` for `250 DM`)** on active Construction and Research banners.
  - **Planet Relocation (`2,500 DM`)** (updates orbital temperature & moves Moon) and two-step confirmed **Colony Abandonment**.
- [x] **Character Classes, Wreck Fields & Commander Utilities (`v0.7.0`):**
  - **Character Classes:** Collector, General, and Discoverer (free first pick, `1,000 DM` to switch) wired into mine output, energy, cargo, combat tech, fleet speed, fuel, research speed, expeditions, and Space Dock recovery.
  - **Space Dock & Wreck Fields:** 0-field orbital Space Dock salvages destroyed defending ships into repairable Wreck Fields with live repair countdowns.
  - **Intel & Notes Tab:** Universe-wide Search (Commanders, Planets, Alliances), Target Bookmarks (plus 1-click ★ Bookmark on Galaxy Map), and priority-tagged Commander Notes.

- [x] **Automated Supply Routes, Mine ROI Advisor & Score Graphs (`v0.8.0`):**
  - **Automated Supply Routes (Cargo Convoys):** Schedule recurring colony-to-colony transport convoys (`5–60 min`, configurable reserve %) with Pause/Resume and **Run Now** triggers on **Empire View**.
  - **Mine ROI Advisor:** Live Metal-Equivalent payback calculator on the **Resources** tab highlighting the fastest payback mine with a `★ Best ROI` badge.
  - **Empire Score History Graph:** Multi-line SVG progression chart (Total, Economy, Research, Military) persisted in SQLite (`score_history`).

- [x] **Interactive 2D Starmap, Dynamic Galactic Events, Directives, Affordability Clocks & ACS / Moon Destruction (`v0.9.0`):**
  - **Dynamic Sci-Fi Space Background:** Full-viewport GPU-friendly HTML5 canvas with drifting cosmic nebulae, 3-layer mouse-parallax starfield, hyperspace streaks, orbital HUD radar rings, Red-Alert hostile pulse, and header toggle (`Orbit` icon).
  - **Interactive 2D Sector Starmap:** Toggleable galaxy radar on the **Galaxy Map** showing all 50 systems, color-coded ownership (yours/ally/rival), moons, debris, active events, and live animated fleet trajectories.
  - **Dynamic Galactic Events & Pirate Bosses:** Automated & Admin-triggerable timed events (**Pirate Dreadnought Bosses** with real 6-round combat & DM bounties, **Asteroid Gold Rushes**, and **Solar Flare +35% Production Surges**) broadcast in `[GALAXY NEWS]` with a live Overview banner.
  - **Imperial Directives & Commander Titles:** 10 progression milestones rewarding earned Dark Matter and equippable Commander Titles displayed on your Command Overview.
  - **Live Affordability Clocks:** Real-time `Ready in HH:MM:SS` countdown strip with bottleneck resource, storage-cap, and zero-income warnings on every build, research, shipyard, and defense card.
  - **ACS (Alliance Combat System) & Moon Destruction:** Synchronized **ACS Attack Unions** (join/create joint strikes with proportional loot & survivor split), **ACS Defend** orbital holding fleets, and authentic OGame **Deathstar Moon Destruction** graviton rolls (`(100 - √d) × √RIPs` & `√d / 2` backfire).
  - **One-Click Emergency Fleet Save, Storage Fill Bars & Command Palette (`⌘K`):** Instant raid-evacuation button on Overview (packs all flyable ships + max Deuterium/Crystal/Metal to another colony or safe expedition), live top-bar storage fill bars with `Full in HH:MM:SS` & overflow pulse warnings, and a spotlight `⌘K` Command Palette + `1–9` colony hotkeys.
  - **Build Queue Reordering:** Move pending queued buildings (`#2–#5`) up/down with automatic prerequisite & level validation and seamless timer re-chaining.
- [x] **`v1.0.0` General Availability Release Polish:**
  - **Fleet Speed Slider (`10%–100%`) & Wall-Clock ETA:** Fuel-saving speed throttling with live **`Arrives At`** and **`Returns At`** clock times in Fleet Dispatch.
  - **Smart Espionage Report Actions:** 1-click **Simulate Battle** (including scanned resources) and **Auto-Cargo Raid** (calculating exact Large/Small Cargos needed for 50% of scanned loot).
  - **Sidebar Colony Status Indicators:** Color-coded status dots per colony (**pulsing rose** = under attack, **amber** = storage ≥85%, **cyan** = building, **slate** = idle).
  - **Installable PWA:** Added `manifest.webmanifest` and custom sci-fi SVG icon for full-screen home-screen installation.
- [x] **`v1.1.0` Expansion — Classic & Sci-Fi Facilities/Techs, Live Presence & Visual Polish:**
  - **Shipyard & Defense Queue Reordering:** Sequential batch chaining with `↑` / `↓` controls on pending batches.
  - **Multiplayer Presence & 1-on-1 DMs:** Real-time WebSocket `presence:update` online commander dots/pills + direct messaging with reply buttons.
  - **Sci-Fi Command Deck Visuals:** Animated Fleet Transit Bars, Living Planetary Orbital Diorama (orbiting Moon, Solar Satellites, Shield Dome, construction arc), Hyperspace Warp-Burst on colony switch, HUD corner brackets & energy shimmer, and Galactic Event SVG emblems.
  - **7 New Facilities, Researches & Units:** **Alliance Depot**, **Intergalactic Research Network**, **Graviton Technology** (Energy-gated), **Crawler** (planetary mining drone), **Quantum Fuel Refinery** (`-4%`/lv fuel discount), **Dark Matter Synthesizer** (`+5 DM/hr`/lv), and **Automated Logistics Tech** (`+2` supply routes & `+5%` cargo speed/lv).
- [x] **`v1.2.0` Original Expansion — Solaris Alloy, Ancient Artifacts & Living Colonies:**
  - **Storage Reorganized under Facilities:** Moved Metal Storage, Crystal Storage, and Deuterium Tank into **Facilities** so **Resources** stays focused on Extraction & Power.
  - **Solaris Alloy (Hot-Orbit Resource):** Added **Thermal Core Extractor** (up to `2.5×` output on scorching inner worlds) & **Solaris Containment Vault** with live top-bar `S:` ticker + storage fill bar and custom `.webp` artwork.
  - **Ancient Artifacts & Artifact Lab:** Exploration-only resource recovered from **Expeditions**, **Pirate Bosses (+3)**, and **Imperial Directives (+1)**, spent on 5 permanent Lv.1–5 Empire Breakthroughs (*Overclocked Reactors*, *Hyper-Alloy Hulls*, *Subspace Slipstream*, *Quantum Assembly*, *Xenobiology Archive*).
  - **Colonists & Planetary Specialization:** Added **Habitat Dome** (`+15,000` capacity/lv), live population growth, Workforce Speed bonus (`+1%` per 10k colonists, up to `+25%`), and 1-click **Planetary Specializations** (*Balanced*, *Mining World*, *Research Hub*, *Fortress World*) on Overview.
- [x] **`v1.3.0` The Sovereign Expansion — Daily Replayability & Endgame Progression:**
  - **Daily Command Contracts & 7-Day Streak:** 3 rotating daily contracts paying DM, Solaris Alloy, and Ancient Artifacts with escalating streak multipliers.
  - **Interactive Deep-Space Anomaly Encounters:** Multi-choice sci-fi anomaly events (Low/Medium/High risk) yielding Artifacts, Solaris, DM, and Flagship XP.
  - **Customizable Empire Flagship (`INS Sovereign`):** Renameable RPG-style flagship that gains XP, levels up, and slots up to 3 swappable tactical modules (with custom `.webp` art).
  - **Galactic Megastructures:** 3 multi-stage wonders (**Dyson Swarm**, **Hyper-Relay Spire**, **Aegis Orbital Citadel**) built with Metal, Crystal, Deuterium & Solaris Alloy (each with custom `.webp` art).
  - **AI Diplomacy & Trade Pacts:** Reputation & stance system (*Hostile / Neutral / Friendly / Trade Pact*) with AI empires featuring Diplomatic Gifts, Non-Aggression Trade Pacts, Daily Tributes, and Taunts.
- [x] **`v1.4.0` Admin-Granted AI General / Consultant / Overseer (Away-Mode Guardian):**
  - **Admin Control Panel:** Grant or revoke AI Overseer access per human commander, assign roles (**AI General**, **AI Consultant**, **AI Overseer**), toggle away-mode guard remotely, and trigger immediate Overseer cycles.
  - **Autonomous Away-Mode Protection (10s tick):** Automatically executes **Emergency Fleet Saves** ahead of incoming attacks (`<60s`), starts **Space Dock Wreck Field** repairs, fortifies planetary defenses, prevents energy deficits and storage overflows, and logs every action in a live **Recent Overseer Actions** feed on **Overview**.
