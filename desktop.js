const B = require("./boundary");
const fs = require("node:fs"),
  path = require("node:path"),
  cp = require("node:child_process"),
  crypto = require("node:crypto");
const T = require("./tuning");
const LU = require("./lu");
const Gemini = require("./gemini");
const run = require("node:util").promisify(cp.execFile);
process.chdir(process.env.KATYA_HOME);
delete process.env.DISCORD_TOKEN;
const send = (kind, data = {}) =>
  console.log(JSON.stringify({ kind, ...data }));
const text = (kind, text) => send(kind, { text });
const defaults = fs.readFileSync(
  path.join(__dirname, "personality.txt"),
  "utf8",
);
function loadPersonality() {
  const saved = fs.readFileSync("personality.txt", "utf8");
  const hash = crypto
    .createHash("sha256")
    .update(saved.replace(/\r/g, "").trim())
    .digest("hex");
  if (
    hash === "52ad06e328a82f2ecfc197ee99f9e49ae38c778a18aac0c005363b768ed12a51"
  )
    return defaults;
  return saved.replace(/^Ты Искра(?=[.,\s]|$)/u, "Ты Катя");
}
function config() {
  return fs.existsSync("settings.json")
    ? JSON.parse(
        fs.readFileSync("settings.json", "utf8").replace(/^\uFEFF/, ""),
      )
    : {};
}
const local = (c) => LU.enabled(c) ? LU.endpoint : B.endpoint(c.endpoint);
function save(c) {
  require("./guard").validate(c);
  if (c.publicHardware && B.secret(c.publicHardware)) throw Error("Проверь публичное описание ПК. Там может быть секретный ключ.");
  if (Gemini.enabled(c)) {
    Gemini.key(c.apiKey);
    Gemini.save(c.apiKey);
    c.endpoint = Gemini.endpoint;
    c.native = false;
  } else if (LU.enabled(c)) {
    LU.key(c.luToken);
    LU.save(c.luToken);
    c.endpoint = LU.endpoint;
    c.native = false;
    send("luSaved", { saved: LU.saved() });
  } else c.endpoint = local(c);
  delete c.luToken;
  delete c.apiKey;
  if (c.model) B.modelId(c.model);
  const prompt = c.personality;
  delete c.personality;
  fs.writeFileSync("settings.tmp", JSON.stringify(c, null, 2));
  fs.renameSync("settings.tmp", "settings.json");
  fs.writeFileSync("personality.txt", prompt || defaults);
}
async function scan(c) {
  if (Gemini.enabled(c)) {
    const models = (await Gemini.list(Gemini.key(c.apiKey))).map(m => T.describe(m, false));
    if (!models.length) throw Error("Gemini API не вернул доступных чат-моделей.");
    return send("models", { models, scanId: c.scanId });
  }
  const headers = LU.enabled(c) ? LU.headers(c.luToken) : {};
  const url = local(c) + "/models";
  const read = async () => {
    const r = await fetch(url, {
      headers,
      redirect: "error",
      signal: AbortSignal.timeout(6000),
    });
    if (LU.enabled(c)) LU.check(r);
    if (!r.ok) throw Error("HTTP " + r.status);
    return B.json(r);
  };
  let data;
  try {
    data = await read();
  } catch (e) {
    if (LU.enabled(c)) throw Error(e.message.startsWith("LU ") ? e.message : "Включи Local API в LU на порту 8129. " + e.message);
    if (!c.native)
      throw Error("Сервер не отвечает. Запусти его и проверь адрес.");
    const lms = (...args) =>
      run("lms.exe", args, { windowsHide: true, timeout: 18000 });
    const start = () =>
      lms("server", "start", "--bind", "127.0.0.1", "--port", "1234");
    try {
      await start();
    } catch {
      try {
        await lms("daemon", "up");
        await start();
      } catch {
        throw Error(
          "Открой LM Studio и включи локальный сервер на порту 1234.",
        );
      }
    }
    data = await read();
  }
  const models = c.native
    ? data.models.filter((m) => m.type === "llm").map((m) => T.describe(m))
    : data.data.map((m) => T.describe(m, false));
  if (!models.length && LU.enabled(c)) throw Error("Загрузи чат-модель в LU и нажми «Обновить».");
  if (!models.length)
    throw Error(
      "Моделей пока нет. Скачай чат-модель в выбранной программе и нажми «Обновить».",
    );
  send("models", { models, scanId: c.scanId });
}
let bot,
  loading = false;
function start(token) {
  if (bot) throw Error("Сначала останови текущего бота.");
  if (!token.trim())
    throw Error("Вставь токен бота из Discord Developer Portal.");
  const child = (bot = cp.spawn(
    process.execPath,
    [path.join(__dirname, "bot.js")],
    { windowsHide: true, stdio: ["pipe", "pipe", "pipe", "ipc"] },
  ));
  child.on("message", (m) => {
    if (m.kind === "channels") send("channels", { items: m.items });
  });
  child.stdin.on("error", () => {});
  child.stdin.end(token.trim());
  const line = (s) => {
    if (s.includes(token.trim()) || B.secret(s)) return;
    const url = s.match(
      /https:\/\/discord\.com\/(?:api\/)?oauth2\/authorize\S+/,
    );
    if (url)
      return send("invite", { url: url[0], admin: s.includes("модерации") });
    if (s.startsWith("Онлайн:")) send("online", { name: s.slice(7).trim() });
    if (/TokenInvalid|invalid token|incorrect login|401 Unauthorized/i.test(s))
      s = "Discord отклонил токен. Скопируй новый во вкладке Bot.";
    if (/disallowed intents|4014/i.test(s))
      s = "Включи Message Content Intent в Discord и перезапусти бота.";
    if (!/ExperimentalWarning|trace-warnings/.test(s))
      text("log", s.slice(0, 350));
  };
  for (const input of [child.stdout, child.stderr])
    require("node:readline").createInterface({ input }).on("line", line);
  child.on("exit", () => {
    if (child === bot) {
      bot = null;
      send("stopped");
    }
  });
  send("starting");
}
const packs = [
  [
    "asr-models",
    "sherpa-onnx-zipformer-ru-int8-2025-04-20",
    "d6a651569aacc9a177259fa54705dd76acae23f6a4d62ea6797bd220d4b57163",
    "encoder.int8.onnx",
  ],
  [
    "tts-models",
    "vits-piper-ru_RU-irina-medium",
    "1fc0f54e5e084fe287c07909f2f6e0ba6d857864cf800e3ab80286a4e8233008",
    "ru_RU-irina-medium.onnx",
  ],
];
async function voices() {
  if (loading) return;
  loading = true;
  try {
    for (const [tag, name, hash, file] of packs) {
      if (
        fs.existsSync(name + "/" + file) &&
        fs.existsSync(name + "/tokens.txt")
      )
        continue;
      const archive = name + ".tar.bz2";
      text(
        "voice",
        tag === "asr-models"
          ? "Загрузка распознавания • 60 МБ"
          : "Загрузка голоса • 67 МБ",
      );
      await run(
        path.join(process.env.SystemRoot, "System32", "curl.exe"),
        [
          "-q",
          "--proto",
          "=https",
          "--proto-redir",
          "=https",
          "-fsSL",
          "--retry",
          "2",
          "--max-time",
          "300",
          "https://github.com/k2-fsa/sherpa-onnx/releases/download/" +
            tag +
            "/" +
            archive,
          "-o",
          archive,
        ],
        { windowsHide: true },
      );
      if (
        crypto
          .createHash("sha256")
          .update(fs.readFileSync(archive))
          .digest("hex") !== hash
      )
        throw Error("Ошибка проверки архива");
      await run(
        path.join(process.env.SystemRoot, "System32", "tar.exe"),
        ["-xf", archive],
        { windowsHide: true },
      );
      fs.unlinkSync(archive);
    }
    text("voice", "Голос готов");
  } catch {
    text("voice", "Ошибка загрузки. Нажми «Повторить».");
  } finally {
    loading = false;
  }
}
async function handle({ op, c, token, saved, id, enabled }) {
  switch (op) {
    case "channels":
    case "channel":
      if (bot?.connected) bot.send({ op, id, enabled });
      break;
    case "init":
      send("init", {
        admin: Object.entries(require("./admin").specs).map(([id, a]) => [
          id,
          a[1],
        ]),
        c: {
          ...config(),
          personality: fs.existsSync("personality.txt")
            ? loadPersonality()
            : defaults,
        },
        saved,
        luSaved: LU.saved(),
        geminiSaved: Gemini.saved(),
        defaults,
      });
      require("./vault").migrate();
      if (!process.env.KATYA_CHECK && config().voice !== false) voices();
      break;
    case "scan":
      try { await scan(c); }
      catch (e) { send("scanError", { scanId: c.scanId, text: e.message }); }
      break;
    case "eraseLU":
      LU.erase();
      send("luSaved", { saved: LU.saved() });
      break;
    case "eraseGemini":
      Gemini.erase();
      send("geminiSaved", { saved: Gemini.saved() });
      break;
    case "save":
      save(c);
      send("savedSettings", {});
      send("geminiSaved", { saved: Gemini.saved() });
      text(
        "log",
        bot
          ? "Сохранено. Перезапусти бота для применения."
          : "Настройки сохранены.",
      );
      break;
    case "start":
      if (c.voice) voices();
      if (!c.model) throw Error("Сначала выбери модель.");
      save(c);
      send("savedSettings", {});
      send("geminiSaved", { saved: Gemini.saved() });
      start(token);
      break;
    case "stop":
      bot?.kill();
      break;
    case "voice":
      await voices();
      break;
    case "archive": {
      try {
        if (c.remove && bot) throw Error("Останови бота перед правкой.");
        send("archive", {
          request: c.request,
          ...require("./archive").archive(c, c.remove),
        });
      } catch (e) {
        send("archive", { request: c.request, error: e.message });
      }
      break;
    }
    case "clear": {
      if (bot) throw Error("Останови бота перед очисткой.");
      const vault = require("./vault");
      if (fs.existsSync(vault.filename()))
        vault.use(vault.filename(), true, (db) => {
          for (const t of ["memory", "turns"])
            if (
              db.prepare("SELECT name FROM sqlite_master WHERE name=?").get(t)
            )
              db.exec("PRAGMA secure_delete=ON; DELETE FROM " + t);
        });
      text("log", "Память очищена.");
      break;
    }
    case "test": {
      if (!c.model) throw Error("Сначала выбери модель.");
      if (Gemini.enabled(c)) {
        const answer = await Gemini.generate(Gemini.key(c.apiKey), {
          model: c.model, input: [{ content: "Скажи привет по-русски одним словом" }],
          temperature: c.temp, top_p: c.topP, max_output_tokens: c.brief || 144, reasoning: "off",
        }, null, 120000);
        return text("log", "Ответ Gemini • " + answer.slice(0, 120));
      }
      const url = local(c) + (c.native ? "/chat" : "/chat/completions");
      const q = "Скажи привет по-русски одним словом";
      const body = c.native
        ? {
            model: c.model,
            input: q,
            store: false,
            max_output_tokens: Math.max(512, c.brief || 0),
            reasoning: c.off ? "off" : undefined,
            temperature: c.temp,
            top_p: c.topP,
            top_k: c.topK,
            repeat_penalty: c.penalty,
          }
        : {
            model: c.model,
            messages: [{ role: "user", content: q }],
            ...(LU.enabled(c) ? LU.options(c.model, c.topK, c.penalty) : {}),
            stream: false,
            max_tokens: Math.max(512, c.brief || 0),
            temperature: c.temp,
            top_p: c.topP,
          };
      const r = await fetch(url, {
        method: "POST",
        headers: { "Content-Type": "application/json", ...(LU.enabled(c) ? LU.headers(c.luToken) : {}) },
        body: JSON.stringify(body),
        redirect: "error",
        signal: AbortSignal.timeout(120000),
      });
      if (LU.enabled(c)) LU.check(r);
      if (!r.ok) throw Error("Модель не ответила. HTTP " + r.status);
      const data = await B.json(r);
      const a = B.modelReply(data, c.native, body.max_tokens || body.max_output_tokens).text;
      text(
        "log",
        a
          ? "Ответ модели • " + a.slice(0, 120)
          : "Сервер доступен, но модель не завершила ответ.",
      );
      break;
    }
  }
}
require("node:readline")
  .createInterface({ input: process.stdin })
  .on("line", (line) =>
    handle(JSON.parse(line)).catch((e) => text("error", e.message)),
  )
  .on("close", () => {
    bot?.kill();
    process.exit();
  });
