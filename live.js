const V = require("@discordjs/voice"),
  Opus = require("opusscript"),
  asr = require("./asr"),
  E = require("./engine");
const { speech } = require("./voice");
const sessions = new Map();
function close(s) {
  if (sessions.get(s.ch.guild.id) !== s) return;
  sessions.delete(s.ch.guild.id);
  clearTimeout(s.timer);
  for (const u of s.users.values()) u.stream?.destroy();
  s.users.clear();
  s.player.stop(true);
  if (s.conn.state.status !== V.VoiceConnectionStatus.Destroyed)
    s.conn.destroy();
}
function resetTimer(s) {
  clearTimeout(s.timer);
  s.timer = setTimeout(() => close(s), (E.cfg.idle ?? 15) * 60000);
}
function remove(s, id) {
  const u = s.users.get(id);
  if (!u) return;
  s.users.delete(id);
  u.stream?.destroy();
  if (s.speaker === id) s.player.stop(true);
  if (!s.users.size) close(s);
}
function changed(before, after) {
  const s = sessions.get(before.guild.id);
  if (!s || before.channelId !== s.ch.id || after.channelId === s.ch.id) return;
  if (before.id === before.client.user.id) close(s);
  else remove(s, before.id);
}
function report(e) {
  console.error("Voice:", e.message.slice(0, 150));
}
async function capture(s, id) {
  const u = s.users.get(id);
  if (!u || u.stream || s.ch.guild.members.me.voice.channelId !== s.ch.id)
    return;
  if (s.speaker && E.cfg.interrupt === false) return;
  if (s.speaker) {
    s.player.stop(true);
    s.speaker = null;
  }
  const stream = s.conn.receiver.subscribe(id, {
    end: {
      behavior: V.EndBehaviorType.AfterSilence,
      duration: E.cfg.pause ?? 750,
    },
  });
  u.stream = stream;
  const decoder = new Opus(48000, 2, Opus.Application.VOIP);
  const buffers = [];
  let total = 0;
  const timeout = setTimeout(
    () => stream.push(null),
    ((E.cfg.seconds ?? 20) + 2) * 1000,
  );
  try {
    for await (const packet of stream) {
      const data = Buffer.from(decoder.decode(packet));
      total += data.length;
      if (total > 192000 * Math.min(45, E.cfg.seconds ?? 20)) break;
      buffers.push(data);
      if (buffers.length >= (E.cfg.seconds ?? 20) * 50) break;
    }
  } finally {
    clearTimeout(timeout);
    decoder.delete();
    stream.destroy();
    u.stream = null;
  }
  const active = () =>
    s.users.get(id) === u &&
    s.ch.members.has(id) &&
    s.ch.guild.members.me.voice.channelId === s.ch.id;
  if (!active() || !buffers.length) return;
  resetTimer(s);
  await s.queue(async () => {
    if (!active()) return;
    let q = await asr.transcribe(Buffer.concat(buffers));
    if (!q || !active() || require("./boundary").secret(q)) return;
    const web =
      E.cfg.search !== false &&
      /^(?:катя )?найди (новости |в интернете )?(.+)$/i.exec(
        q.replace(
          new RegExp(
            "^(?:" +
              [
                require("./conversation").alias(),
                ...require("./guard").aliases,
              ].join("|") +
              ")[, ]+",
            "i",
          ),
          "",
        ),
      );
    let extra = "";
    if (web) {
      const items = await require("./search").find(
        web[2],
        web[1] === "новости ",
      );
      if (!items.length) return play("Свежих новостей не нашла.");
      extra = JSON.stringify(
        items.map(({ title, description }) => ({ title, description })),
      );
    }
    if (!active()) return;
    const answer = await E.ask(
      u.scope,
      u.name,
      q,
      false,
      null,
      extra,
      "voice",
      active,
      "",
      require("./facts").shared(s.ch),
    );
    await play(answer);
    async function play(text) {
      if (!active()) return;
      const resource = await speech(
        text.replace(/https?:\/\/\S+|[*_#`]/g, "").slice(0, 450),
      );
      if (!active()) return;
      s.speaker = id;
      try {
        s.player.play(resource);
        await V.entersState(s.player, V.AudioPlayerStatus.Playing, 8000);
        await V.entersState(s.player, V.AudioPlayerStatus.Idle, 90000);
      } finally {
        s.player.stop(true);
        s.speaker = null;
      }
    }
  });
}
async function command(i, queue) {
  const id = i.user.id,
    g = i.guild;
  if (!g) return "Только на сервере.";
  let s = sessions.get(g.id);
  if (i.commandName === "leave") {
    if (!s) return "Я уже вышла.";
    if (
      i.options.getBoolean("all") &&
      s.ch.permissionsFor(i.user)?.has(["ViewChannel", "MoveMembers"])
    )
      close(s);
    else remove(s, id);
    return "Твой микрофон больше не слушаю.";
  }
  const ch = g.members.cache.get(id)?.voice.channel;
  if (ch?.type !== 2 || !ch.joinable || !ch.speakable)
    return "Зайди в голосовой канал, где мне разрешено говорить.";
  if ((s && s.ch.id !== ch.id) || (!s && V.getVoiceConnection(g.id)))
    return "Я уже занята в другом разговоре.";
  if (!s) {
    const conn = V.joinVoiceChannel({
      channelId: ch.id,
      guildId: g.id,
      adapterCreator: g.voiceAdapterCreator,
      selfDeaf: false,
    });
    s = { conn, ch, queue, player: V.createAudioPlayer(), users: new Map() };
    sessions.set(g.id, s);
    conn.on("error", (e) => {
      report(e);
      close(s);
    });
    conn.on(V.VoiceConnectionStatus.Disconnected, () => close(s));
    s.player.on("error", report);
    conn.subscribe(s.player);
    conn.receiver.speaking.on("start", (uid) => capture(s, uid).catch(report));
  }
  if (!s.users.has(id) && s.users.size >= 12)
    return "В голосовой сессии уже 12 участников.";
  resetTimer(s);
  const u = { scope: [g.id, ch.id, id].join("/"), name: i.user.displayName };
  s.users.get(id)?.stream?.destroy();

  s.users.set(id, u);
  try {
    await Promise.all([
      asr.init(),
      V.entersState(s.conn, V.VoiceConnectionStatus.Ready, 20000),
    ]);
    if (s.users.get(id) !== u || !ch.members.has(id)) {
      if (s.users.get(id) === u) remove(s, id);
      return "Подключение отменено.";
    }
    return `Слушаю до /leave или выхода. До ${E.cfg.seconds ?? 20} секунд на фразу. Ответ слышат все. ${E.cfg.memory === false ? "" : "Текст хранится в памяти канала. В общедоступном канале факты могут использоваться на сервере. Управление — /autofacts."} ${E.cfg.search === false ? "" : "«Найди …» отправляет запрос в поисковик."}`;
  } catch (e) {
    if (s.users.get(id) === u) remove(s, id);
    throw e;
  }
}
module.exports = { command, changed, sessions, capture };
