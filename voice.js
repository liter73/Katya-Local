const v = require("@discordjs/voice");
const { promisify } = require("node:util");
const exec = promisify(require("node:child_process").execFile);
const { Readable } = require("node:stream");
const dir = "vits-piper-ru_RU-irina-medium/";
let tts;
async function warmup() {
  if (process.env.KATYA_SAPI || !require("fs").existsSync(dir+"ru_RU-irina-medium.onnx")) return;
  tts ??= require("sherpa-onnx-node").OfflineTts.createAsync({
      model: {
        vits: {
          model: dir + "ru_RU-irina-medium.onnx",
          tokens: dir + "tokens.txt",
          dataDir: dir + "espeak-ng-data",
        },
        numThreads: require("./tuning").speechThreads(require("./engine").cfg, require("node:os").availableParallelism()),
        provider: "cpu",
        debug: 0,
      },
      maxNumSentences: 1,
    });
  try { await tts; } catch (e) { tts = null; throw e; }
}

async function speech(text) {
  if (
    process.env.KATYA_SAPI ||
    !require("fs").existsSync(dir + "ru_RU-irina-medium.onnx")
  )
    return windowsSpeech(text);
  try {
    const sherpa = require("sherpa-onnx-node");
    await warmup();
    const audio = await (await tts).generateAsync({
      text: text.slice(0, 500),
      sid: 0,
      speed: require("./engine").cfg.speed ?? 1.04,
    });
    const samples = new sherpa.LinearResampler(audio.sampleRate, 48000).flush(
      audio.samples,
    );
    if (!samples.length) throw Error("Пустой ответ Piper");
    const volume = require("./engine").cfg.volume ?? 100;
    const pcm = Buffer.alloc(Math.ceil(samples.length / 960) * 3840);
    for (let i = 0; i < samples.length; i++) {
      const value = Math.min(
        32767,
        Math.max(-32768, Math.round(samples[i] * 32767 * (volume / 100))),
      );
      pcm.writeInt16LE(value, i * 4);
      pcm.writeInt16LE(value, i * 4 + 2);
    }
    return v.createAudioResource(Readable.from([pcm]), {
      inputType: v.StreamType.Raw,
    });
  } catch (e) {
    console.error("Piper:", e.message);
    return windowsSpeech(text);
  }
}
async function windowsSpeech(text) {
  const { stdout } = await exec(
    require("node:path").join(
      process.env.SystemRoot,
      "System32",
      "WindowsPowerShell",
      "v1.0",
      "powershell.exe",
    ),
    [
      "-NoProfile",
      "-ExecutionPolicy",
      "Bypass",
      "-File",
      require("path").join(__dirname, "speech.ps1"),
    ],
    {
      windowsHide: true,
      encoding: "buffer",
      maxBuffer: 32000000,
      timeout: 30000,
      env: {
        SystemRoot: process.env.SystemRoot,
        TEMP: process.env.TEMP,
        USERPROFILE: process.env.USERPROFILE,
        VOICE_DATA: Buffer.from(text.slice(0, 500)).toString("base64"),
      },
    },
  );
  if (!stdout.length) throw Error("Нет аудио");
  return v.createAudioResource(Readable.from([stdout]), {
    inputType: v.StreamType.Raw,
  });
}
async function speak(channel, text) {
  const resource = await speech(text);
  if (v.getVoiceConnection(channel.guild.id))
    throw Error("Голосовой канал занят");
  const conn = v.joinVoiceChannel({
    channelId: channel.id,
    guildId: channel.guild.id,
    adapterCreator: channel.guild.voiceAdapterCreator,
    selfDeaf: true,
  });
  const player = v.createAudioPlayer();
  const stop = () => {
    if (conn.state.status !== v.VoiceConnectionStatus.Destroyed) conn.destroy();
  };
  conn.on("error", stop);
  player.on("error", stop);
  try {
    await v.entersState(conn, v.VoiceConnectionStatus.Ready, 20000);
    conn.subscribe(player);
    player.play(resource);
    await v.entersState(player, v.AudioPlayerStatus.Playing, 10000);
    await v.entersState(player, v.AudioPlayerStatus.Idle, 180000);
  } finally {
    player.stop();
    stop();
  }
}
module.exports = { warmup, speech, speak };
