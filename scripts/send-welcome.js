#!/usr/bin/env node
/**
 * 개발용: 서버 입장 인사(src/bot/welcome.ts welcomeMessage)를 지금 DB 의 문구 그대로 한 채널(또는 DM)에 보내 본다.
 * 봇을 추방했다가 다시 초대하지 않고 /관리 → 문구에서 고친 welcome.* 문구를 시험할 때 쓴다.
 * - 게이트웨이에 붙지 않고 REST 만 쓴다(돌고 있는 봇과 겹치지 않게). guild_welcomes·user_welcomes 에는 아무것도 남기지 않는다.
 * - 빌드된 dist 를 쓰므로 welcome.ts 를 고쳤으면 먼저 npm run build.
 * - config.json 의 봇(token·guildId)과 DATABASE_URL 의 DB 문구·명령어 이름을 쓴다.
 *
 * 사용: (DATABASE_URL 을 셸에 넣고)
 *   node scripts/send-welcome.js                  config.guildId 서버의 시스템 채널
 *   node scripts/send-welcome.js --channel <id>   그 채널
 *   node scripts/send-welcome.js --dm <userId>    그 사람 DM(앱으로 추가했을 때 받는 모양)
 *   ... --delete <channelId>/<messageId>          보내기 전에 예전 시험 메시지를 지운다
 */
const path = require("path");
const dist = (p) => require(path.join(__dirname, "..", "dist", p));

function arg(name) {
  const i = process.argv.indexOf(name);
  return i >= 0 ? process.argv[i + 1] : undefined;
}

async function main() {
  const { CONFIG } = dist("config");
  const { REST, Routes } = require("discord.js");
  const storage = dist("storage");
  const { loadMessages } = dist("messages");
  const { loadCommandOverrides } = dist("commandOverrides");
  const { setLiveCommands } = dist("bot/utils/commandMention");
  const { welcomeMessage } = dist("bot/welcome");

  const rest = new REST({ version: "10" }).setToken(CONFIG.token);
  await storage.initializeStorage();
  await loadMessages();
  await loadCommandOverrides();

  // 명령 멘션: 봇이 등록할 때처럼 디스코드에 올라가 있는 명령 ID·이름을 명령 키(코드의 원래 이름)에 묶는다.
  const me = await rest.get(Routes.user());
  const appId = CONFIG.clientId || me.id;
  const guildId = CONFIG.guildId || null;
  const registered = await rest.get(guildId ? Routes.applicationGuildCommands(appId, guildId) : Routes.applicationCommands(appId));
  const kv = await storage.getKvCache("command_overrides");
  const overrides = kv ? JSON.parse(kv.data) : {};
  const keyByName = new Map(Object.entries(overrides).filter(([, o]) => o && o.name).map(([k, o]) => [o.name, k]));
  setLiveCommands(new Map(registered.filter((r) => (r.type ?? 1) === 1).map((r) => [keyByName.get(r.name) ?? r.name, { id: r.id, name: r.name }])), guildId);

  const avatarUrl = me.avatar ? rest.cdn.avatar(me.id, me.avatar) : null;

  const old = arg("--delete");
  if (old) {
    const [ch, id] = old.split("/");
    await rest.delete(Routes.channelMessage(ch, id)).then(() => console.log(`지움 ${old}`), (e) => console.warn(`지우지 못함 ${old}: ${e.message}`));
  }

  const dmUser = arg("--dm");
  let channelId = arg("--channel");
  let payload;
  if (dmUser) {
    const dm = await rest.post(Routes.userChannels(), { body: { recipient_id: dmUser } });
    channelId = dm.id;
    payload = welcomeMessage(null, avatarUrl);
  } else {
    if (!channelId) {
      if (!guildId) throw new Error("config.guildId 가 없습니다. --channel <id> 로 채널을 정해 주세요.");
      const guild = await rest.get(Routes.guild(guildId));
      channelId = guild.system_channel_id;
      if (!channelId) throw new Error("이 서버에는 시스템 채널이 없습니다. --channel <id> 로 채널을 정해 주세요.");
    }
    payload = welcomeMessage(guildId, avatarUrl);
  }

  const sent = await rest.post(Routes.channelMessages(channelId), {
    body: {
      components: payload.components.map((c) => c.toJSON()),
      flags: payload.flags,
      allowed_mentions: { parse: [] },
    },
  });
  const where = dmUser ? "@me" : guildId;
  console.log(`보냄 ${channelId}/${sent.id}`);
  console.log(`https://discord.com/channels/${where}/${channelId}/${sent.id}`);
  await storage.closeStorage();
}

main().then(() => process.exit(0), (e) => {
  console.error(e && e.message ? e.message : e);
  process.exit(1);
});
