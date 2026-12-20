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
  clearTimeout(s.disconnectTimer);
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
function pause(cfg) {
  return cfg.pause === 750 && !cfg.voiceRevision ? 500 : cfg.pause ?? 500;
}
function classify(q) {
  const text = q.toLowerCase().replace(/[,.!?…:;—–]+/g," ").replace(/\s+/g," ").trim();
  const name = /^(?:катя|катюша|катенька|екатерина)(?: |$)/.exec(text);
  const body = name ? text.slice(name[0].length) : text;
  if (/^(?:стоп|остановись|замолчи|пауза|тише)(?: пожалуйста)?$/.test(body) ||
      require("./guard").silence(q)) return name ? "namedStop" : "stop";
  return name && body ? "address" : "talk";
}
async function capture(s, id) {
  const u = s.users.get(id);
  if (!u || u.stream || s.ch.guild.members.me.voice.channelId !== s.ch.id)
    return;
  const overlapping = s.playing;
  if (overlapping && E.cfg.interrupt === false) return;
  const stream = s.conn.receiver.subscribe(id, {
    end: {
      behavior: V.EndBehaviorType.AfterSilence,
      duration: pause(E.cfg),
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
  // Serialize recognizer access without waiting for previous audio or text jobs.
  const started = Date.now();
  const decoded = (s.decoding || Promise.resolve()).then(() => active() ?
    asr.transcribe(Buffer.concat(buffers)) : "");
  s.decoding = decoded.catch(() => {});
  const q = await decoded;
  if (!q || !active() || require("./boundary").secret(q)) return;
  const kind = classify(q);
  if (kind === "stop" || kind === "namedStop") {
    if (E.cfg.interrupt !== false && overlapping && s.playing === overlapping &&
        (kind === "namedStop" || s.speaker === id)) s.player.stop(true);
    return;
  }
  // Ambient speech, speaker echo and keyboard noise cannot interrupt a reply.
  if (overlapping && kind !== "address") return;
  if (!/[\p{L}\d]{2}/u.test(q) || /^(?:э+|м+|а+|угу|ага|хм+)$/i.test(q)) return;
  resetTimer(s);
  const web = require("./search");
  const intent = web.intent(q, {...E.cfg, autoSearch:E.cfg.autoSearch !== false && kind === "address"}, true);
  const text = await s.queue(async () => {
    if (!active()) return "";
    if (intent) {
      if (intent.blocked) return "Скажи короткий запрос без личных данных.";
      return web.search(intent.query,u.scope,u.name,intent.news,true,active);
    }
    return E.ask(u.scope,u.name,q,false,null,"","voice",active,"",require("./facts").shared(s.ch));
  }, true);
  if (!active() || !text) return;
  // Only the player is exclusive to a guild. The model can serve the next turn.
  const plain = text.replace(/https?:\/\/\S+|[*_#\x60]/g,"").trim().slice(0,450);
  if (!plain) return;
  const job = (s.playback || Promise.resolve()).then(async () => {
    if (!active()) return;
    const resource = await speech(plain);
    if (!active()) return;
    s.speaker = id;
    s.playing = {};
    try {
      s.player.play(resource);
      await V.entersState(s.player, V.AudioPlayerStatus.Playing, 8000);
      console.log("Голос: от конца записи до воспроизведения", Date.now()-started, "мс");
      await V.entersState(s.player, V.AudioPlayerStatus.Idle, 90000);
    } finally {
      s.player.stop(true);
      s.speaker = null;
      s.playing = null;
    }
  });
  s.playback = job.catch(() => {});
  await job;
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
    conn.on(V.VoiceConnectionStatus.Disconnected, () => {
      clearTimeout(s.disconnectTimer);
      s.disconnectTimer = setTimeout(() => {
        if (conn.state.status !== V.VoiceConnectionStatus.Ready) close(s);
      }, 8000);
    });
    conn.on(V.VoiceConnectionStatus.Ready, () => clearTimeout(s.disconnectTimer));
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
    require("./voice").warmup().catch(report);
    await Promise.all([
      asr.init(),
      V.entersState(s.conn, V.VoiceConnectionStatus.Ready, 20000),
    ]);
    if (s.users.get(id) !== u || !ch.members.has(id)) {
      if (s.users.get(id) === u) remove(s, id);
      return "Подключение отменено.";
    }
    return `Слушаю до /leave или выхода. До ${E.cfg.seconds ?? 20} секунд на фразу. Ответ слышат все. ${E.cfg.memory === false ? "" : "Текст хранится в памяти канала. В общедоступном канале факты могут использоваться на сервере. Управление — /autofacts."} ${E.cfg.search === false ? "" : "«Найди …» отправляет запрос в поисковик." + (E.cfg.autoSearch === false ? "" : " Вопросы о свежих данных по имени Кати тоже.")}`;
  } catch (e) {
    if (s.users.get(id) === u) remove(s, id);
    throw e;
  }
}
module.exports = { pause, classify, command, changed, sessions, capture };
