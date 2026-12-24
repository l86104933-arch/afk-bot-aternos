# AYUSH SMP AI Minecraft Bot v3.1

Game-aware Mineflayer bot with reconnect, configurable AFK/survival modules, OpenAI chat companion, diagnostics, and a token-protected admin brain API.

## Features
- Reconnect with exponential backoff; no scheduled leave/rejoin cycle.
- Anti-AFK look/jump/sneak options.
- Optional pathfinder circle-walk and destination.
- Optional mob avoidance, mob combat, auto-eat, bed-sleep and repeating chat.
- Auto-login/register only when MC_AUTH_PASSWORD is configured.
- Optional Discord connect/disconnect notifications.
- Player chat: !ai <question>, !bot help, !bot status.
- Live game state: players, position, health, hunger, dimension, weather, nearby entities and inventory.
- Admin AI brain can inspect game state, recent runtime errors/events, send public messages, move near a player, inspect nearby blocks and use a strict safe command allowlist.

## Railway
Deploy branch feature/ai-admin-railway with Node 20+. Railway runs npm start and health-checks /health.

Required Variables:
- MC_HOST: Aternos Java address.
- MC_PORT: current Java port shown by Aternos.
- BOT_USERNAME: bot Minecraft username.
- ADMIN_API_TOKEN: long random secret.

AI:
- OPENAI_API_KEY: keep only in Railway Variables.
- OPENAI_MODEL: defaults to gpt-4o-mini. AI API usage may incur separate charges.

Optional settings are documented in .env.example.

## Admin API
All endpoints except /health and /api/public/status require:
Authorization: Bearer YOUR_ADMIN_API_TOKEN

- GET /api/admin/status: live state, errors, events and chat.
- GET /api/admin/errors: recent errors.
- GET /api/admin/chat: recent player chat.
- POST /api/admin/server-logs: ingest authorized server log lines as JSON `{"lines":["...","..."]}`. The AI can then inspect these logs with its `get_server_logs` tool.
- POST /api/admin/brain: JSON {"prompt":"Check bot health, diagnose recent errors and report what you find."}
- POST /api/admin/command: JSON {"command":"time day"}; allowlist: list, time day/night, weather clear/rain.

AI tools cannot run arbitrary shell or Minecraft commands, op, ban, kick, permission changes, file access or destructive actions. Minecraft username-based admin checks are intentionally not used because offline-mode usernames can be impersonated.

## Important limitations
- Start Aternos normally. This bot does not bypass queues, hosting limits, or platform rules.
- The bot occupies one player slot. Aternos may disconnect automated clients; uninterrupted uptime is not guaranteed.
- The bot reads its own runtime logs. It cannot access Aternos console logs unless an authorized log source is separately connected.
- Potentially disruptive modules (combat, mob avoidance, circle walk, random jump, auto-eat, bed sleep, repeating chat) are disabled by default.
- Rotate any Minecraft password or Discord webhook ever committed to Git history. Deleting a file from the latest commit does not erase old history.
- Never commit .env, API keys, passwords, webhooks or admin tokens.
