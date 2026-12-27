# AYUSH SMP AI Minecraft Bot

## Customer Hosting Platform

The service now exposes three pages:
- \`/\` — customer registration, login, server request, UPI payment instructions, UTR submission and service status.
- \`/admin\` — private admin portal for quotes, manual UPI verification, approvals, worker start/stop and customer directory. Sign in with the existing \`ADMIN_API_TOKEN\`.
- \`/bot-admin\` — the original AG AYUSH Gaming bot operations dashboard.

### Payment and activation flow
1. A customer creates an account and submits a public Java server hostname, port, Minecraft version and bot username.
2. Admin reviews the request and sets the 30-day price in INR.
3. The customer pays to \`rajpoothimanshu710@okhdfcbank\` (or the configured \`UPI_ID\`) and submits the transaction reference / UTR.
4. Admin checks the received payment in their UPI/bank app and only then presses **Verify payment & start bot**. This is manual UPI verification; there is no bank API or automatic payment confirmation in this release.
5. Each customer bot runs in a separate Node worker process. \`MAX_CUSTOMER_BOTS\` defaults to `0` (no arbitrary software worker cap). Set a positive value only if you want an operator-enforced limit; real concurrency remains bounded by Railway CPU/RAM, process limits and Minecraft server availability.

### Required Railway setup
- Keep \`ADMIN_API_TOKEN\` set to a long random secret.
- Add \`PLATFORM_DATA_DIR=/data\`.
- Attach a Railway Volume mounted at **\`/data\`**. Customer accounts, password hashes, sessions and payment/order records are stored in \`/data/platform.json\`. Without a persistent volume, Railway redeploys/restarts can lose customer records.
- Set \`UPI_ID=rajpoothimanshu710@okhdfcbank\` and choose \`MAX_CUSTOMER_BOTS\` based on service resources.
- Optional: \`PLATFORM_SESSION_DAYS=7\` (allowed range 1–90).

### Current service limitations
- Customer workers currently support public, offline-mode **Minecraft Java** connections and provide basic AFK activity plus reconnect handling. Microsoft-authenticated online-mode and Bedrock-only connections are not enabled.
- Customers can register with email/password, but email verification and password-reset email are not configured yet.
- A UPI transaction reference is not proof of payment by itself; admin must verify it externally.
- The platform cannot guarantee 24/7 uptime. The customer's Minecraft server must be online and reachable, Aternos availability/limits still apply, and Railway capacity/network conditions can affect the worker.
- A service approval starts a 30-day term. A positive configured `MAX_CUSTOMER_BOTS` limit can leave approved services waiting for a worker slot; `0` removes this software cap but not hardware/provider limits.


Mineflayer bot for AYUSH SMP with reconnect, anti-AFK, survival automation, adaptive hostile-mob combat, multi-provider AI routing, bounded admin rate limiting, diagnostics and Discord alerts.

## Server
- Host: ayushop.aternos.me
- Java port: 58107 (Aternos may change this; verify after server start)
- Minecraft: 1.21.11
- Deploy branch: main

## Features
- Autonomous-agent safety: each task is limited to 3 game-changing actions. The timeline distinguishes actions sent to Minecraft from actions independently confirmed by fresh game/server state; transmission alone is not proof of success.
- Exponential auto-reconnect; no periodic leave/rejoin cycle.
- Anti-AFK, look-around, optional sneak/jump and pathfinder movement.
- Optional mob avoidance; adaptive hostile combat with target filtering, best available sword/axe selection, approach and low-health retreat. The smart survival planner (enabled by default; set `SMART_SURVIVAL=false` to disable) checks every 2.5 seconds and, at 8 HP or lower, retreats from a nearby hostile mob instead of initiating combat. Auto-eat now also checks inventory every 5 seconds when `AUTO_EAT=true`.
- Auto-eat (food safety/priority selection), bed-sleep, auto-login/register, optional repeating chat and Discord connection/error alerts.
- AI chat companion plus an Antigravity-style autonomous task agent: creates a task plan, runs safe game/research tools, records a step-by-step event artifact, and exposes background task polling through the secured admin API.
- Zero-cost API routing only: Gemini API Free tier, Groq Free plan, and OpenRouter `openrouter/free` (or model IDs ending `:free`). `AI_PROVIDER=auto` tries configured free providers; paid OpenRouter model IDs are blocked.
- Persistent curated knowledge base: the admin brain and `!ai` companion retrieve relevant saved notes before answering. Knowledge is stored as `data/knowledge.json`; mount a Railway Volume and set `KNOWLEDGE_DIR` to its mount path if it must survive redeploys/restarts.
- YouTube research endpoint: admin can search public video metadata; reviewed notes/transcripts can be ingested into the knowledge base. Search does not automatically extract video transcripts or autonomously train the model.
- Free Wikipedia search requires no API key. The admin brain can search Wikipedia and YouTube during a question; the model council assigns different expert roles to configured free models (planner, survival/combat expert, independent reviewer).
- Live game awareness: position, health, hunger, dimension, weather, nearby entities, players and inventory.

## Railway Variables
Copy `.env.example` as a reference and set MC_HOST, MC_PORT, MC_VERSION, BOT_USERNAME, and a long random ADMIN_API_TOKEN in Railway Variables. Only free-tier AI providers are supported: GEMINI_API_KEY, GROQ_API_KEY, and OPENROUTER_API_KEY. OpenRouter must use `openrouter/free` or a model ID ending in `:free`; paid model IDs are blocked. `AI_PROVIDER=auto` enables fallback across configured free providers. Never commit real keys or passwords.
Optional: MC_AUTH_PASSWORD for server login/register; DISCORD_WEBHOOK_URL for alerts. Keep all secrets only in Railway Variables.

- Autonomous agent task history is now atomically persisted in `KNOWLEDGE_DIR/agent-runs.json` (last 30 runs, up to 80 events each). On restart, unfinished tasks are marked `interrupted` instead of appearing to continue. A persistent Railway Volume is required to retain this history across redeploys.

## Mining Mission Live Safety Check (v6.6.0)\n\n- `POST /api/admin/resources/mission-check` accepts `{ material, x, y, z, dimension? }` and rechecks the exact target against the live loaded block, current health/food, nearby hostile mobs, adjacent hazards, 24-block radius and optional expected dimension.\n- Returns explicit blocking reasons and a timestamp. It is a read-only check; `safe: true` is not an execution authorization and no movement/mining is enabled. Recheck immediately before manual gathering.\n\n## Mining Mission Planner + Threat Screening (v6.5.0)

- `POST /api/admin/resources/mission-plan` accepts a supported `material` and a scan `radius` from 8 to 24. It checks nearby loaded source blocks, hostile mobs and adjacent lava/fire/cactus/magma hazards; targets are ranked clear-first, then by distance. Unsafe targets are labelled and excluded from the suggested first target.
- The dashboard Resource Manager includes **Plan nearby gathering mission**. It returns up to 20 visible targets with per-target risk labels, blocked-target count and warnings; it does not create an executable job.
- Strictly planning-only: no pathfinding, movement, digging, mining, item pickup, tool equipping or crafting. Re-run the plan after moving or when the world state changes.

## Nearby Resource Scout (v6.3.0)

- `GET /api/admin/resources/targets?material=oak_planks` scans currently loaded blocks within 24 blocks for supported source blocks (logs, sand, clay, stone, deepslate and andesite).
- Results include block type, coordinates and distance, sorted nearest-first; maximum 20 targets.
- The Resource Manager dashboard includes a material selector and nearby-source scan. This is read-only: it does not pathfind, move, mine, gather or craft. Unloaded chunks are not searched.

## Resource Manager (v6.2.0)

- `GET /api/admin/resources/status` returns a read-only inventory summary for the connected bot.
- `POST /api/admin/resources/plan` accepts the same `{ "blocks": [...] }` blueprint shape as the Smart Build Planner and returns exact inventory shortages plus suggested gathering targets for supported materials.
- The dashboard Resource Manager can refresh inventory or analyze the current Smart Blueprint. This is planning only: it does not pathfind, mine, craft, move items or place blocks. Gathering hints are not exact recipe/yield calculations.

## Serialized build execution (v6.1.0)

- Only one approved build proposal can execute at a time. Concurrent approval requests receive HTTP 409 with the active proposal ID; this prevents overlapping equip/place actions from competing for the bot.
- The lock is released on success, placement failure, persistence failure or thrown errors. It is process-local, so it protects one running bot instance; do not run multiple bot replicas against the same Minecraft account.
- `GET /api/admin/metrics` now reports `buildExecutionBusy` and `activeBuildId` for the dashboard/monitoring layer.

## AI Structure Designer (v6.0.0)

- The protected dashboard includes an AI Structure Designer. Describe a compact build and a configured free-tier provider returns a bounded JSON blueprint (maximum 64 blocks) plus a live smart-plan report for materials, occupied targets and support.
- AI output is treated as untrusted: coordinates are restricted to a small box near the bot, duplicate coordinates and non-allowlisted blocks are rejected, and the normal smart planner rechecks the result.
- Design is planning-only. The dashboard's separate Create pending build proposal(s) action saves a proposal but does not place blocks. Every build still requires explicit admin approval; multi-stage builds require approval stage by stage. No paid AI provider or API is introduced.
- POST /api/admin/build/ai-design accepts { "goal": "..." } and returns { name, origin, blocks, plan, approvalRequired }. It requires a connected bot and at least one configured free-tier provider. The existing POST /api/admin/build/smart-plan remains available for manually supplied blueprints.

## Control center, survival intelligence, exploration and approved builder (v5.5.0)

The builder persistence handlers run asynchronously and save verified placement progress after each block; an interrupted build is never silently resumed.
- The root URL (`/`) now serves a responsive admin control center. Enter `ADMIN_API_TOKEN` in the page to load metrics, survival assessment, world snapshots, agent tasks and strategy history. The token is stored in that browser's local storage; do not use this on a shared device.
- `GET /api/admin/survival/assessment` returns a read-only health, hunger and nearby-hostile assessment.
- `GET /api/admin/explore/nearby?target=ores|ancient_debris|village_blocks` performs a bounded 24-block read-only scan (up to 20 matches). It does not mine, move, or change blocks.
- The AI agent has read-only `get_survival_assessment` and `explore_nearby_blocks` tools for planning.
- Visual Structure Builder: choose `platform_3x3`, `wall_4x2`, `pillar_1x4`, or `floor_4x4` through `GET /api/admin/build/templates` and `POST /api/admin/build/templates/preview` with integer anchor `x/y/z` and an allowed material. The dashboard exposes the same templates. Generated plans still require explicit approval and retain all v5.2 limits and checks.
- Smart build planner (v5.9.0): `POST /api/admin/build/smart-plan` accepts 1-64 approved block coordinates, sorts them bottom-up, splits them into 16-block stages, totals material requirements against inventory, and reports occupied targets and missing support. It is planning-only and never places blocks. The protected dashboard includes a JSON input and plan report.
- Build visualizer (v5.8.0): `GET /api/admin/build/proposals/:id/visualization` returns a top-down ASCII map for each Y layer, coordinate bounds, material symbols, and placement progress. The protected dashboard can render this view for a selected proposal before approval.
- Multi-stage builder planner (v5.7.0): `POST /api/admin/build/staged-preview` accepts a reviewed blueprint of 17-64 approved blocks and splits it into proposals of at most 16 blocks each. Every stage is saved separately, requires its own explicit approval, and later stages are blocked until the immediately previous stage is completed. Each stage reuses the normal distance, block allowlist, inventory, air-target and support checks; this is staged execution, not an autonomous unrestricted builder.
- Visual blueprint library (v5.6.0): the dashboard template selector includes a 4×4 watchtower frame blueprint. It plans four 3-block corner pillars plus a 4-block top frame (16 blocks total), then uses the existing preview/material/bounds checks and requires explicit approval. It is a frame, not a finished enclosed tower; all targets must be within the builder's existing range and have valid support.
- Build Manager dashboard (v5.5.0): the control center now shows proposal history, per-build status, verified placed/total counts, errors and creation times. Refresh history on demand; enter a proposal ID and cancel only while it is still `pending_approval`. Live metrics now include total, pending, completed and interrupted proposal counts. This is an admin-only dashboard view; the existing explicit approval and placement safeguards remain unchanged.\n- Build proposal control (v5.4.0): proposals are atomically saved to `KNOWLEDGE_DIR/build-proposals.json` (last 50 records). After restart, proposals that were pending, approved or executing are marked `interrupted` and cannot resume automatically; completed/cancelled/failed records remain visible. Cancel a pending proposal with `POST /api/admin/build/proposals/:id/cancel`. Preview responses include per-material required/available counts and the build bounding box. Use `GET /api/admin/build/proposals` to inspect history. A fresh preview and explicit approval are required for every new build.\n- Permission-based builder: create a blueprint preview with `POST /api/admin/build/proposals` using `{ "name": "...", "blocks": [{ "x": 10, "y": 64, "z": 10, "block": "oak_planks" }] }`, inspect the returned proposal, then explicitly approve that exact ID through `POST /api/admin/build/proposals/:id/approve`. The dashboard includes the same preview/approval controls. Each build is limited to 16 approved block types within 8 horizontal / 6 vertical blocks of the bot; it checks inventory, air targets and solid support before placement. It never mines or breaks blocks. Build proposals are persisted in `KNOWLEDGE_DIR/build-proposals.json`; interrupted builds are never resumed automatically.

## Persistent memory and strategy learning (v5.0.0)
- AI chat history is stored per Minecraft username in `KNOWLEDGE_DIR/player-memory.json` (maximum 100 players and 12 messages per player). Set `PLAYER_MEMORY_PERSIST=false` to disable disk persistence; `!ai reset` deletes that player's saved chat history. Password/login-like questions are not saved.
- Strategy outcomes can be recorded through `POST /api/admin/strategies` with `{ "name": "...", "outcome": "success|failure", "notes": "..." }`. The last 100 observations are atomically stored in `KNOWLEDGE_DIR/strategies.json`; matching outcomes are supplied to the autonomous agent as evidence, not guarantees or model retraining. Read them through `GET /api/admin/strategies`.
- Read recent world snapshots through `GET /api/admin/world-memory` (admin token required).
- The bot records bounded world snapshots in `KNOWLEDGE_DIR/world-memory.json` when it moves to a meaningfully different area. Snapshots include dimension, approximate coordinates, health/food, nearby mobs and inventory summary (maximum 200 snapshots). This is operational game-state memory, not a full map or automatic block-level world scan.
- Persistent memory files can contain player chat and game coordinates. Restrict access to the Railway Volume and do not expose the data directory publicly.

## Important limits
- Combat is a rules-based Mineflayer controller, not a human pro-player. It does not yet train itself from YouTube or browse/store tutorials automatically.
- Test combat in a safe area. Mineflayer and server version support can affect movement and combat.
- Aternos ports may change; automated clients can be disconnected and uptime is not guaranteed.
- No arbitrary shell, OP, ban, kick, permission, file or destructive commands.
- Aternos console logs are not available automatically; a separately authorized log forwarder is required.
- Admin API responses include no-store/security headers and are rate-limited to 60 requests per IP per minute; only one admin AI request runs at a time.
- Free-tier AI safety guard: `AI_DAILY_CALL_LIMIT` caps all provider attempts per UTC day (default 100), while `AI_PROVIDER_DAILY_LIMIT` caps each provider (default 60). Usage and failed attempts are visible in `/api/admin/metrics`; limits reset at 00:00 UTC. These are local request caps, not provider balance checks, so configure conservatively. Daily counters are atomically saved to `KNOWLEDGE_DIR/ai-usage.json` and restored after restarts. On Railway, mount a persistent Volume at the same `KNOWLEDGE_DIR` path (for example `/data`) to retain counters across redeploys; without persistent storage, the file may be lost. This is still a local guard, not a hard provider billing/quota guarantee.
- `POST /api/admin/agent` with `{ "prompt": "..." }` starts a background task and returns a `taskId`; poll `GET /api/admin/agent/:id` for its plan, timeline, tool results, status and final report. `GET /api/admin/agent` lists recent runs. The agent uses only the existing safe tool allowlist; task artifacts are persisted in `KNOWLEDGE_DIR/agent-runs.json`; unfinished tasks are marked interrupted after a restart. Each task is capped at three game-changing actions, and transmitted actions are labeled unverified until independently confirmed.
- `GET /api/admin/metrics` (Bearer `ADMIN_API_TOKEN`) reports uptime, reconnects, last spawn/disconnect, AI provider, and diagnostics counts without exposing secrets.
- Runtime files under `KNOWLEDGE_DIR` are local data and are excluded from Git by `.gitignore`; use a persistent Railway Volume mounted at `/data` and set `KNOWLEDGE_DIR=/data`.
- `GET /api/admin/learn/youtube?q=<search>` searches YouTube videos (requires `YOUTUBE_API_KEY`).
- `GET /api/admin/learn/web?q=<search>` uses Wikipedia's free search API; no key required.
- `POST /api/admin/council` with JSON `{ "prompt": "..." }` asks each configured free provider with a different expert role. It makes multiple free-tier requests, so quotas still apply.
- `POST /api/admin/knowledge` with JSON `{ "title": "...", "sourceUrl": "https://...", "content": "reviewed notes or transcript text..." }` stores reviewed learning; `GET /api/admin/knowledge` lists saved entries; `DELETE /api/admin/knowledge/:id` removes one.
- Optional variables: `PLAYER_MEMORY_PERSIST` (default true), `GEMINI_MODEL`, `GROQ_MODEL`, `OPENROUTER_MODEL`, `YOUTUBE_API_KEY`, `KNOWLEDGE_DIR`, `AI_DAILY_CALL_LIMIT` (default 100), `AI_PROVIDER_DAILY_LIMIT` (default 60). Free tiers have request/token limits and can change; verify active limits in each provider dashboard.
- YouTube captions are not freely downloadable for every public video through the Data API; caption download is restricted by authorization/access rules. Add only content you have permission to use.
- Rotate credentials ever exposed in old Git history.

## Runtime health and diagnostics (v6.8.0)
- `GET /health/live` is a lightweight process liveness probe.
- `GET /health/ready` reports readiness and returns HTTP 503 while the Minecraft bot is disconnected, its entity is not ready, or shutdown is underway. It includes process memory, uptime and recent error metadata without exposing credentials.
- `GET /api/admin/diagnostics` (Bearer `ADMIN_API_TOKEN`) adds Node runtime, reconnect, build and agent-task indicators for the dashboard's Health Diagnostics panel.
- These endpoints are observational only; they never move the bot or change the Minecraft world.

## Final reliability pass (v6.9.0)
- Admin API rate limiting now uses a bounded in-memory client table, resets safely on clock rollback, and returns standard limit/remaining/retry headers. This prevents unbounded growth from many unique client IPs.
- The HTTP dashboard port is validated at startup; invalid `PORT` values fail with a clear configuration message instead of a runtime listen error.
- CI reports all npm advisories and fails if any high or critical severity remains. Known moderate Mineflayer dependency advisories are reported without forcing an incompatible major downgrade.
- New unit tests cover rate-limit budgets, reset behavior, clock rollback, and client-map bounds.
