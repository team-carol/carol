# Remote deployment

Set `POSTGRES_PASSWORD`, `DATABASE_URL`, and `CF_TUNNEL_TOKEN` in `.env`, then:

```sh
docker compose up -d --remove-orphans
```

Compose runs PostgreSQL, the bot, and cloudflared. Numbered idempotent
PostgreSQL migrations run during bot startup; `DATABASE_URL` is required.
There is no SQLite import or rollback path.

Old-domain support ended on 2026-10-01. The temporary `cloudflared-old`
service has been removed; `--remove-orphans` also removes its existing
`carol-tunnel-old` container when deploying the updated Compose file.
Remove `CF_TUNNEL_TOKEN_OLD` from the deployment host's `.env` and delete
the retired tunnel and its old-domain DNS record in Cloudflare. Keep
`CF_TUNNEL_TOKEN` set to the current domain's tunnel token.

## Install settings and the welcome message

When the app is first added, it sends a greeting with a short start guide (`src/bot/welcome.ts`). Configure both in the Developer Portal for each application (dev and production):

1. **Added to a server**: the bot posts the guide in the server's system channel. The bot profile's "Add App" button does not use `/invite`. Under **Installation → Default Install Settings → Guild Install**, add the `bot` scope next to `applications.commands`, with the same permissions as `/invite` (`2415938560`). Without the `bot` scope the app installs only its commands, the bot never joins the server, and no guide is posted.
2. **Added to a user account**: the gateway never reports this, so the bot receives it as a Discord event webhook and DMs the guide. Under **Webhooks**, set **Endpoint URL** to `{baseUrl}/discord/events` (production: `https://maimai.team-carol.com/discord/events`). Turn on **Events**, select **APPLICATION_AUTHORIZED**, and save. The bot must be running, because it loads the app's public key at startup to verify Discord's signature. While it is down the endpoint answers 503 and Discord's check fails. Discord also sends invalid signatures on purpose; the endpoint rejects them with 401, as Discord requires.

## Discord Activity (chart player inside Discord)

Optional. Without it the bot works as before and `/보면` shows no "디스코드에서 보기" button. Since 2.6.1 the button is hidden and the `/검색` "채보 보기" links point to the mai-notes chart page instead of the Activity (`SHOW_ACTIVITY_ENTRIES` in `src/activity.ts`): Discord has blocked Activities in South Korea since 2026-07, so only developer-team members can launch them there.
In the Discord Developer Portal, for each application (dev and production bots are separate):

1. **Activities → Settings**: enable Activities. Discord creates the Entry Point command ("Launch"); `syncCommands` keeps it on every global command sync and switches it to app-handled (handler 1) so launches don't post a "game invite" message. Launching from the App Launcher or an Activity link (`/검색` "채보 보기") then needs the bot online.
2. **Activities → URL Mappings**: root mapping `/` → the bot's public host without protocol (production: `maimai.team-carol.com`). The page lives at `/activity`; a root request carrying `frame_id` is redirected there.
3. **Activities → Settings → Supported Platforms**: tick iOS and Android to allow mobile.

Then restart the bot or press "디스코드에 반영" in /관리 → 명령어 so it re-reads the application flags.

For local development:

```sh
docker compose -f docker-compose.yml -f docker-compose.dev.yml up --build
```
