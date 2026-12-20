const B = require("./boundary");
const { silence } = require("./guard");
const Facts = require("./facts");
const D = require("discord.js"),
  E = require("./engine");
const { speak } = require("./voice");
const live = require("./live"),
  admin = require("./admin");
const {
  Guilds,
  GuildMessages,
  DirectMessages,
  MessageContent,
  GuildVoiceStates,
} = D.GatewayIntentBits;
const client = new D.Client({
  intents: [
    Guilds,
    GuildMessages,
    DirectMessages,
    MessageContent,
    GuildVoiceStates,
  ],
  partials: [D.Partials.Channel],
  allowedMentions: { parse: [], repliedUser: false },
});
const cmds = {
  autofacts: "Включить, отключить или стереть мои автоматические факты",
  myid: "Показать мой Discord ID только мне",
  join: "Слушать мою речь локально и отвечать вслух. Текст сохраняется",
  leave: "Перестать слушать меня",
  search: "Найти в интернете. Начни с «новости» для Google Новостей",
  admin: "Управление сервером и модерация",
  ask: "Спросить Катю",
  think: "Подумать над сложным вопросом",
  remember:
    "Факт здесь. Начни с + для общего профиля сервера, один + удаляет ручную заметку",
  memory: "Показать мои заметки и размер истории",
  forget: "Удалить мою историю и заметки здесь",
  reset: "Очистить диалог, сохранив заметки",
  chat: "Включить или выключить ответы без упоминания",
  say: "Озвучить текст в вашем голосовом канале",
  voice: "Ответить голосом на вопрос",
  poll: "Создать опрос на сутки",
  thread: "Начать ветку",
  help: "Как общаться с Катей",
  ping: "Проверить связь",
};
const commands = Object.entries(cmds).map(([name, description]) => {
  if (name === "admin") return admin.command;
  const c = new D.SlashCommandBuilder()
    .setName(name)
    .setDescription(description);
  if (
    [
      "ask",
      "think",
      "remember",
      "say",
      "voice",
      "poll",
      "thread",
      "search",
    ].includes(name)
  )
    c.addStringOption((o) =>
      o
        .setName("text")
        .setDescription(
          name === "poll" ? "Вопрос | Вариант 1 | Вариант 2" : "Текст",
        )
        .setRequired(true)
        .setMaxLength({ remember: 180, thread: 90, say: 500 }[name] || 1800),
    );
  if (["ask", "think"].includes(name))
    c.addAttachmentOption((o) =>
      o.setName("file").setDescription("Изображение или текстовый файл"),
    );
  if (name === "autofacts")
    c.addStringOption((o) =>
      o
        .setName("mode")
        .setDescription("Действие")
        .setRequired(true)
        .addChoices(
          { name: "Отключить", value: "off" },
          { name: "Включить", value: "on" },
          { name: "Стереть автофакты и отключить", value: "erase" },
        ),
    );
  if (name === "leave")
    c.addBooleanOption((o) =>
      o
        .setName("all")
        .setDescription(
          "Отключить всех. Требуется право перемещения участников",
        ),
    );
  if (
    ["chat", "say", "voice", "thread", "poll", "join", "leave"].includes(name)
  )
    c.setDMPermission(false);
  if (name === "chat")
    c.setDefaultMemberPermissions(D.PermissionFlagsBits.ManageChannels);
  return c.toJSON();
});
let count = 0, voiceRun = 0;
const waiting = [], priority = [];
function queue(fn, voice = false) {
  if (count >= (E.cfg.queue ?? 12)) throw Error("Очередь заполнена");
  return new Promise((resolve, reject) => {
    (voice ? priority : waiting).push({fn, resolve, reject});
    if (++count === 1) void drain();
  });
}
async function drain() {
  while (count) {
    const nextVoice = priority.length && (!waiting.length || voiceRun < 2);
    const job = (nextVoice ? priority : waiting).shift();
    voiceRun = nextVoice ? voiceRun + 1 : 0;
    try { job.resolve(await Promise.resolve().then(job.fn)); }
    catch (e) { job.reject(e); }
    finally { count--; }
  }
  voiceRun = 0;
}
const permit = B.burstGuard();
const scope = (x, u) => [x.guildId || "dm", x.channelId, u.id].join("/");
async function attachment(a) {
  if (!a) return [null, ""];
  const url = new URL(a.url);
  const mime = a.contentType?.split(";")[0];
  const pic = ["image/png", "image/jpeg", "image/webp"].includes(mime);
  if (
    url.host !== "cdn.discordapp.com" ||
    url.username ||
    url.password ||
    url.protocol !== "https:" ||
    a.size > (pic ? 5000000 : 100000) ||
    (!pic && !/\.(txt|md|json|csv|js|py|log)$/i.test(a.name))
  )
    throw Error("Формат или размер вложения");
  const r = await fetch(url, {
    redirect: "error",
    signal: AbortSignal.timeout(15000),
  });
  if (!r.ok) throw Error("Ошибка вложения");
  const b = await B.bytes(r, pic ? 5000000 : 100000);
  return pic
    ? ["data:" + mime + ";base64," + b.toString("base64"), ""]
    : [null, b.toString("utf8").slice(0, 2400)];
}
async function chunks(answer, send) {
  const chars = Array.from(answer);
  while (chars.length) {
    let end = 0,
      len = 0,
      br = 0;
    while (end < chars.length && len + chars[end].length <= 1950) {
      len += chars[end].length;
      if (chars[end++] === "\n") br = end;
    }
    await send(chars.splice(0, end < chars.length && br ? br : end).join(""));
  }
}
function failure(e) {
  console.error(
    e.code || e.name,
    String(e.message).split("\n")[0].slice(0, 120),
  );
  if (e.message === "Очередь заполнена") return "Очередь заполнена. Попробуй чуть позже.";
  if (e.code === "EMPTY_MODEL" || /Пустой ответ модели/.test(e.message))
    return "Не смогла сформулировать ответ. Попробуешь спросить иначе?";
  if (e.code === "CONTEXT" || /Контекст слишком мал/.test(e.message))
    return "Не хватает контекста модели. Сократи сообщение или увеличь окно на сервере.";
  if (/LU отклонил токен|Сервер модели: (401|403)/.test(e.message))
    return "Сервер модели отклонил доступ. Проверь ключ API в настройках Кати.";
  if (e.name === "TimeoutError") return "Истекло время ожидания ответа. Попробуй ещё раз.";
  if (e.cause?.code === "ECONNREFUSED" || e.code === "ENOENT" && e.path === "lms")
    return "Не удалось подключиться к модели. Проверь запуск локального сервера.";
  if (/вложения/.test(e.message)) return "Не удалось прочитать вложение. Проверь размер и формат файла.";
  if ([50001,50013].includes(e.code)) return "У бота недостаточно прав в этом канале.";
  if (/^Сервер модели: \d+$/.test(e.message)) return e.message + ". Подробности в журнале сервера.";
  return "Не удалось ответить. Проверь журнал Кати в момент ошибки.";
}
client.on("voiceStateUpdate", live.changed);
const { Participation } = require("./participation");
const participation = new Participation({
  engine: E,
  enqueue: queue,
  respond,
  report: failure,
  wait: E.cfg.wait ?? 1400,
});
async function respond(m, q, side = "", active = () => true, direct = false, addressed = false) {
  if (!active()) return false;
  const typing = () => {
    if (active()) m.channel.sendTyping().catch(() => {});
  };
  typing();
  const timer = setInterval(typing, 8000);
  try {
    const [image, extra] = direct
      ? await attachment(m.attachments.first())
      : [];
    const web = require("./search");
    const intent = !m.attachments.size && web.intent(q, E.cfg,
      addressed || /^(?:катя|катюша|катенька|екатерина)[, !:]+/i.test(q));
    const answer = intent ? intent.blocked
      ? "Для поиска пришли короткий запрос без личных данных, ссылок и упоминаний."
      : await web.search(intent.query, scope(m,m.author), m.author.displayName, intent.news, false, active)
      : await E.ask(
      scope(m, m.author),
      m.member?.displayName || m.author.displayName,
      q || (m.attachments.size ? "Опиши вложение" : "Привет"),
      false,
      image,
      extra,
      "",
      active,
      side,
      Facts.shared(m.channel),
      { reply: await require("./conversation").discordReply(m, client.user.id), nick: m.member?.displayName || m.author.displayName },
    );
    if (!active()) return false;
    if (
      answer.length < 10 &&
      /^\p{Extended_Pictographic}\uFE0F?$/u.test(answer)
    ) {
      try {
        await m.react(answer);
        return true;
      } catch {}
    }
    await chunks(answer, (t) => m.reply(t));
    return true;
  } finally {
    clearInterval(timer);
  }
}
client.on("messageDelete", (m) => participation.reset(m.channelId));
client.on("messageCreate", async (m) => {
  if (
    (!m.guildId && E.cfg.dm === false) ||
    m.author.bot ||
    m.webhookId ||
    m.system
  )
    return;
  let direct = false;
  try {
    const mention = m.mentions.users.has(client.user.id);
    const ref = m.reference?.messageId;
    let replying =
      m.mentions.repliedUser?.id ||
      m.channel.messages.cache.get(ref)?.author.id;
    if (ref && !replying && !mention && m.reference.channelId === m.channelId)
      replying = (await m.fetchReference().catch(() => null))?.author.id;
    direct = !m.guildId || mention || replying === client.user.id;
    if (!direct && !E.room(m.channelId)) return;
    if (!permit(m.author.id)) return;
    const q = m.content
      .replaceAll(new RegExp("<@!?" + client.user.id + ">", "g"), "")
      .trim()
      .slice(0, 1800);
    if (silence(q)) return;
    if (B.secret(q)) {
      if (direct)
        await m.reply("Проверь, нет ли в сообщении секретных данных.");
      return;
    }
    if (!q && !m.attachments.size && !mention) return;
    if (!direct && E.cfg.initiative !== "all") {
      participation.add(
        m,
        q,
        false,
        !!ref || m.mentions.users.size > 0 || m.mentions.everyone,
      );
      return;
    }
    const side = participation.add(m, q, true, false);
    await queue(() => respond(m, q, side, () => true, true, direct));
  } catch (e) {
    const msg = failure(e);
    if (direct) await m.reply(msg).catch(() => {});
  }
});
async function action(i) {
  if (i.commandName === "myid") return i.user.id;
  if (!i.guildId && E.cfg.dm === false) return "Личные сообщения отключены.";
  if (
    i.commandName === "admin" &&
    (E.cfg.admin === false ||
      E.cfg.disabled?.includes(i.options.getSubcommand()))
  )
    return "Модерация отключена.";
  if (i.commandName === "search" && E.cfg.search === false)
    return "Поиск отключён.";
  if (["join", "say", "voice"].includes(i.commandName) && E.cfg.voice === false)
    return "Голос отключён.";
  if (["remember", "memory"].includes(i.commandName) && E.cfg.memory === false)
    return "Память отключена.";
  if (i.commandName === "admin") return admin.admin(i);
  const n = i.commandName,
    t = i.options.getString("text"),
    s = scope(i, i.user);
  if (["join", "leave"].includes(n)) return live.command(i, queue);
  if (n === "search")
    return queue(() => require("./search").search(t, s, i.user.displayName));
  if (n === "help")
    return (
      "В общих каналах факты о тебе могут использоваться на этом сервере. Настройка — /autofacts. Пиши в личку или упомяни меня. Можно прикрепить картинку или текст. Помню последние реплики отдельно для каждого пользователя и канала.\n" +
      Object.entries(cmds)
        .map(([k, v]) => "/" + k + " — " + v)
        .join("\n")
    );
  if (n === "ping")
    return (
      "Discord " + client.ws.ping + " мс. Запросов в очереди и работе: " + count
    );
  if (n === "chat" && i.memberPermissions?.has("ManageChannels")) {
    participation.reset(i.channelId);
    setImmediate(channels);
  }
  if (n === "chat")
    return i.inGuild() &&
      i.memberPermissions.has(D.PermissionFlagsBits.ManageChannels)
      ? E.room(i.channelId, true)
        ? E.cfg.initiative === "all"
          ? "Отвечаю на каждое сообщение."
          : "Читаю общий чат и выбираю, когда вступить в разговор."
        : "Снова отвечаю по упоминанию."
      : "Нужно право управления каналом.";
  if (n === "thread") {
    if (!i.memberPermissions?.has("CreatePublicThreads"))
      return "Требуется право создавать ветки.";
    const th = await i.channel.threads.create({
      name: t,
      type: D.ChannelType.PublicThread,
    });
    return "Ветка " + th;
  }
  if (n === "poll") {
    if (!i.memberPermissions?.has("SendPolls"))
      return "Требуется право создавать опросы.";
    const [question, ...opts] = t.split("|").map((x) => x.trim());
    if (
      !question ||
      question.length > 300 ||
      opts.length < 2 ||
      opts.length > 10 ||
      opts.some((x) => !x || x.length > 55)
    )
      return "Введи вопрос и 2–10 вариантов до 55 символов через |";
    await i.channel.send({
      poll: {
        question: { text: question },
        answers: opts.map((text) => ({ text })),
        duration: 24,
        allowMultiselect: false,
      },
    });
    return "Опрос опубликован.";
  }
  const voice = ["say", "voice"].includes(n);
  const ch = voice && i.guild?.members.cache.get(i.user.id)?.voice.channel;
  if (
    voice &&
    ch &&
    (!ch.permissionsFor(i.user)?.has(["ViewChannel", "Connect", "Speak"]) ||
      i.guild.members.cache.get(i.user.id)?.voice.serverMute)
  )
    return "В канале нет права говорить.";
  if (voice && ch?.type !== D.ChannelType.GuildVoice)
    return "Сначала зайди в обычный голосовой канал.";
  return queue(async () => {
    if (
      voice &&
      (!ch.members.has(i.user.id) ||
        !ch.permissionsFor(i.user)?.has(["Connect", "Speak"]) ||
        ch.members.get(i.user.id)?.voice.serverMute)
    )
      return "Участник вышел или потерял право говорить.";
    if (voice && live.sessions.has(i.guildId))
      return "Сейчас идёт разговор. Используй /join.";
    const d = E.read(s);
    if (n === "autofacts") {
      const mode = i.options.getString("mode");
      E.setAuto(s, mode);
      return mode === "erase"
        ? "Автофакты удалены, сбор отключён. История остаётся."
        : mode === "on"
          ? "Автофакты разрешены."
          : "Автофакты отключены.";
    }
    if (n === "remember" && (B.secret(t) || !require("./guard").safeNote(t)))
      return "Записываю только факты. Роли и правила задаются в приложении.";
    if (n === "remember" && t.startsWith("+") && i.guildId) {
      E.save(E.profile(s), {
        ...E.read(E.profile(s)),
        history: [],
        notes: t.slice(1).trim() ? [t.slice(1).trim()] : [],
      });
      return t.trim() === "+"
        ? "Ручная заметка профиля удалена. Автофакты меняются через /autofacts."
        : "Профиль обновлён. Он доступен во всех каналах сервера.";
    }
    if (n === "forget") {
      participation.reset(i.channelId);
      E.forget(s);
      return "История и заметки канала удалены. Для автофактов всего сервера используй /autofacts.";
    }
    if (n === "reset") {
      participation.reset(i.channelId);
      E.clear(s);
      E.save(s, {
        notes: d.notes,
        history: [],
        ...(d.facts ? { facts: d.facts } : {}),
      });
      return "Диалог очищен.";
    }
    if (n === "memory")
      return (
        "Автофакты: " +
        [...(E.read(E.profile(s)).facts || []), ...(d.facts || [])]
          .map((f) => f.text)
          .join("; ")
          .slice(0, 1250) +
        "\nПрофиль сервера: " +
        (E.read(E.profile(s)).notes[0] || "нет") +
        (d.givenName ? "\nИмя из диалога: " + d.givenName : "") +
        "\nПар реплик: " +
        d.history.length +
        "\n" +
        (d.notes.join("\n") || "Заметок пока нет.")
      );
    if (n === "remember") {
      d.notes.push(t);
      if (d.notes.length > 8)
        return "Уже есть 8 заметок. /forget удалит их вместе с историей.";
      E.save(s, d);
      return "Запомнила. Могу упомянуть это в ответах здесь.";
    }
    const a =
      n === "say"
        ? t
        : await E.ask(
            voice ? [i.guildId, ch.id, i.user.id].join("/") : s,
            i.user.displayName,
            t,
            n === "think",
            ...(await attachment(i.options.getAttachment("file"))),
            voice ? "voice" : "",
            () => true,
            "",
            Facts.shared(i.channel) && (!voice || Facts.shared(ch)),
          );
    if (voice) {
      if (live.sessions.has(i.guildId) || !ch.members.has(i.user.id))
        return "Голосовой канал занят или изменился.";
      await speak(ch, a);
    }
    return voice
      ? "Озвучила первые " + Math.min(500, a.length) + " символов.\n" + a
      : a;
  });
}
client.on("interactionCreate", async (i) => {
  if (!i.isChatInputCommand() || !Object.hasOwn(cmds, i.commandName)) return;
  try {
    if (
      !["leave", "forget", "autofacts", "memory", "reset"].includes(
        i.commandName,
      ) &&
      !permit(i.user.id)
    )
      return await i.reply({
        content: "Слишком много запросов. Подожди немного.",
        flags: D.MessageFlags.Ephemeral,
      });
    if (["ask", "think", "voice"].includes(i.commandName) && silence(i.options.getString("text"))) {
      await i.deferReply({ flags: D.MessageFlags.Ephemeral });
      return await i.deleteReply();
    }
    const visible = ["ask", "think"].includes(i.commandName);
    await i.deferReply(visible ? {} : { flags: D.MessageFlags.Ephemeral });
    let first = true;
    await chunks(await action(i), async (t) => {
      if (first) await i.editReply(t);
      else
        await i.followUp(
          visible
            ? { content: t }
            : { content: t, flags: D.MessageFlags.Ephemeral },
        );
      first = false;
    });
  } catch (e) {
    const msg = failure(e);
    if (i.deferred) await i.editReply(msg).catch(() => {});
  }
});
function channels() {
  if (!process.send || !client.isReady()) return;
  const items = [];
  for (const g of client.guilds.cache.values())
    for (const ch of g.channels.cache.values()) {
      if (
        ch.type === D.ChannelType.GuildText &&
        ch.permissionsFor(g.members.me)?.has(["ViewChannel", "SendMessages"])
      )
        items.push({
          name: g.name + " / #" + ch.name,
          id: ch.id,
          enabled: E.room(ch.id),
        });
    }
  process.send({ kind: "channels", items });
}
if (process.send) {
  process.on("disconnect", () => process.exit());
  process.on("message", (m) => {
    if (
      m.op === "channel" &&
      client.channels.cache.has(m.id) &&
      E.room(m.id) !== m.enabled
    ) {
      participation.reset(m.id);
      E.room(m.id, true);
    }
    channels();
  });
  client.on("guildCreate", channels);
}
client.once("clientReady", async (c) => {
  channels();
  console.log("Онлайн:", c.user.tag);
  if (E.cfg.status)
    c.user.setActivity(E.cfg.status, { type: D.ActivityType.Playing });
  console.log(
    c.generateInvite({
      scopes: ["bot", "applications.commands"],
      permissions: [
        "ViewChannel",
        "SendMessages",
        "SendMessagesInThreads",
        "ReadMessageHistory",
        "AddReactions",
        "CreatePublicThreads",
        "SendPolls",
        "Connect",
        "Speak",
      ],
    }),
  );
  try {
    console.log(
      "Дополнительная ссылка для модерации (выдавай только нужные права):",
      c.generateInvite({
        scopes: ["bot", "applications.commands"],
        permissions: [
          ...new Set(Object.values(admin.specs).map((x) => x[0])),
          "ViewChannel",
          "SendMessages",
          "SendMessagesInThreads",
          "ReadMessageHistory",
          "AddReactions",
          "CreatePublicThreads",
          "SendPolls",
          "Connect",
          "Speak",
        ],
      }),
    );
    for (const cmd of commands) await c.application.commands.create(cmd);
    console.log("Команды готовы");
  } catch (e) {
    failure(e);
  }
});
client.on("error", failure);
client.on("shardDisconnect", (e) => {
  if (e.code === 4014)
    console.error("Включи Message Content Intent и перезапусти бота");
});
if (require.main === module) {
  if (E.cfg.sapi) process.env.KATYA_SAPI = "1";
  const token =
    process.env.DISCORD_TOKEN ||
    require("node:fs").readFileSync(0, "utf8").trim();
  delete process.env.DISCORD_TOKEN;
  client
    .login(token)
    .then(() => E.ready())
    .catch((e) => {
      failure(e);
      client.destroy();
      process.exitCode = 1;
      if (process.connected) process.disconnect();
    });
}
module.exports = { commands, scope, queue, chunks, action };
