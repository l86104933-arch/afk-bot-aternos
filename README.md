# AYUSH SMP Secret AI Minecraft Bot

Mineflayer bot for AYUSH SMP with reconnect, anti-AFK, survival automation, adaptive hostile-mob combat, multi-provider AI routing, diagnostics and Discord alerts.

## Server
- Host: ayushop.aternos.me
- Java port: 58107 (Aternos may change this; verify after server start)
- Minecraft: 1.21.11
- Deploy branch: main

## Features
- Exponential auto-reconnect; no periodic leave/rejoin cycle.
- Anti-AFK, look-around, optional sneak/jump and pathfinder movement.
- Optional mob avoidance; adaptive hostile combat with target filtering, best available sword/axe selection, approach and low-health retreat.
- Auto-eat, bed-sleep, auto-login/register, optional repeating chat and Discord connection/error alerts.
- AI chat companion and secured admin diagnostics brain.
- OpenAI, Gemini and DeepSeek provider routing. AI_PROVIDER=auto tries whichever API keys are configured. This is provider fallback/routing, not a single fused model or shared training.
- Live game awareness: position, health, hunger, dimension, weather, nearby entities, players and inventory.

## Railway Variables
Set MC_HOST=ayushop.aternos.me, MC_PORT=58107, MC_VERSION=1.21.11, BOT_USERNAME and a long random ADMIN_API_TOKEN.
Add one or more AI keys: OPENAI_API_KEY, GEMINI_API_KEY, DEEPSEEK_API_KEY. API usage may cost money separately.
Optional: MC_AUTH_PASSWORD for server login/register; DISCORD_WEBHOOK_URL for alerts. Keep all secrets only in Railway Variables.

## Important limits
- Combat is a rules-based Mineflayer controller, not a human pro-player. It does not yet train itself from YouTube or browse/store tutorials automatically.
- Test combat in a safe area. Mineflayer and server version support can affect movement and combat.
- Aternos ports may change; automated clients can be disconnected and uptime is not guaranteed.
- No arbitrary shell, OP, ban, kick, permission, file or destructive commands.
- Aternos console logs are not available automatically; a separately authorized log forwarder is required.
- Admin API responses include no-store/security headers and are rate-limited to 60 requests per IP per minute; only one admin AI request runs at a time.
- `GET /api/admin/metrics` (Bearer `ADMIN_API_TOKEN`) reports uptime, reconnects, last spawn/disconnect, AI provider, and in-memory diagnostics counts without exposing secrets.
- Rotate credentials ever exposed in old Git history.
