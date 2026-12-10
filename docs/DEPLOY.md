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

When the bot joins a server it posts a welcome message and, if `carolAnnounceChannelId` is set, follows that announcement channel into the welcome channel (`src/bot/welcome.ts`). Following needs **Manage Webhooks** and the "캐롤봇 채널 만들기" button needs **Manage Channels**; `/invite` asks for both (permissions `2952809488`). The bot profile's "Add App" button does not use `/invite`: in the Developer Portal, **Installation → Default Install Settings → Guild Install**, add the `bot` scope (next to `applications.commands`) and the same permissions, for each application (dev and production). Without the `bot` scope the app installs only its commands and the bot never joins, so no welcome is posted.

The production bot must be a member of the server that owns `carolAnnounceChannelId`, and that channel must be an Announcement channel (Community servers only).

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
