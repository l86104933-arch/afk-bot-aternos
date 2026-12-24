# AYUSH SMP AI Admin Bot v3

Mineflayer bot with reconnect handling, optional anti-AFK movement, OpenAI-powered chat, health endpoint, and a token-protected admin API.

## Railway deployment

1. Create a Railway project and deploy this GitHub repository from branch feature/ai-admin-railway.
2. Add the environment variables below in Railway -> service -> Variables.
3. Deploy. Railway uses npm install and npm start.
4. Open the generated Railway domain. The /health endpoint shows connection state.

## Required variables

- MC_HOST: current Aternos Java host.
- MC_PORT: current Java port shown by Aternos.
- BOT_USERNAME: Minecraft username for the bot.
- ADMIN_API_TOKEN: long random secret for admin API.

## Optional variables

- MC_AUTH: offline for offline-mode accounts.
- MC_AUTH_PASSWORD: only if your server login plugin requires it. Use a new password and never commit it.
- MC_VERSION: leave blank for protocol auto-detection.
- OPENAI_API_KEY: OpenAI API key for !ai questions. Store only in Railway Variables.
- OPENAI_MODEL: defaults to gpt-4o-mini.
- ANTI_AFK: set false to disable movement.
- PORT: Railway provides this automatically.

## Minecraft chat

- !ai <question>: ask AI; 15-second per-player cooldown.
- !bot help
- !bot status

## Admin API

Admin actions are not authorized by Minecraft username. Offline-mode servers allow username impersonation, so username-based admin checks are unsafe.

Send HTTPS requests to your Railway domain:
- POST /api/admin/command
- Header: Authorization: Bearer <ADMIN_API_TOKEN>
- JSON body: {"command":"time day"}

Allowed commands: time day, weather clear, list, and say <message>. Arbitrary commands are blocked. The bot needs relevant server permission/OP.

GET /api/errors with the same token returns this bot process's recent errors. GET /health is public.

## Important

- The bot can report its own runtime/connection errors. It cannot read Aternos console logs unless an authorized log source is separately connected.
- Start Aternos normally first. This bot does not bypass queues, hosting limits, or platform restrictions.
- The bot uses one player slot.
- Offline-mode username authentication is not secure.
- Rotate any Minecraft login password or Discord webhook previously committed in repository history. Deleting a file from the latest commit does not erase old Git history.
- Never commit .env, API keys, passwords, or admin tokens.
