const G = require("./guard");
const { DatabaseSync } = require("node:sqlite");
const { execFileSync } = require("node:child_process");
const C = require("./conversation");
const fs = require("node:fs");
const cfg = fs.existsSync("settings.json")
  ? JSON.parse(fs.readFileSync("settings.json", "utf8").replace(/^\uFEFF/, ""))
  : { native: true };
const key =
  cfg.model ||
  "qwen3.5-4b-claude-4.6-os-auto-variable-heretic-uncensored-thinking";
const base = (cfg.endpoint || "http://127.0.0.1:1234/api/v1") + "/";
if (!/^http:\/\/(127\.0\.0\.1|localhost):\d+\//.test(base))
  throw Error("Только локальные модели");
let reasoning = false,
  windowSize = Number(cfg.context) || 4096;
const db = new DatabaseSync(
  process.env.KATYA_DB ||
    process.env.ISKRA_DB ||
    (fs.existsSync("iskra.db") ? "iskra.db" : "katya.db"),
);
db.exec(`PRAGMA secure_delete=ON;
CREATE TABLE IF NOT EXISTS memory(scope TEXT PRIMARY KEY, data TEXT);
CREATE TABLE IF NOT EXISTS rooms(id TEXT PRIMARY KEY);`);
const read = (s) =>
  JSON.parse(
    db.prepare("SELECT data FROM memory WHERE scope=?").get(s)?.data ||
      '{"history":[],"notes":[]}',
  );
function save(s, d) {
  db.prepare("INSERT OR REPLACE INTO memory VALUES (?,?)").run(
    s,
    JSON.stringify(d),
  );
}
function forget(s) {
  clear(s);
  db.prepare("DELETE FROM memory WHERE scope=?").run(s);
}
function room(id, toggle = false) {
  let active = !!db.prepare("SELECT id FROM rooms WHERE id=?").get(id);
  if (toggle)
    db.prepare(
      active ? "DELETE FROM rooms WHERE id=?" : "INSERT INTO rooms VALUES (?)",
    ).run(id);
  return toggle ? !active : active;
}
db.exec(
  "CREATE TABLE IF NOT EXISTS turns(id INTEGER PRIMARY KEY, room TEXT, scope TEXT, data TEXT); CREATE INDEX IF NOT EXISTS byroom ON turns(room,id)",
);
const channel = (s) => s.split("/").slice(0, 2).join("/");
function profile(s) {
  const [guild, , id] = s.split("/");
  return guild + "/profile/" + id;
}
function clear(s) {
  db.prepare("DELETE FROM turns WHERE scope=?").run(s);
}
function recent(s) {
  return db
    .prepare("SELECT data FROM turns WHERE room=? ORDER BY id DESC LIMIT ?")
    .all(channel(s), cfg.history ?? 8)
    .reverse()
    .map((x) => JSON.parse(x.data));
}
function record(s, name, q, a) {
  const room = channel(s);
  db.prepare("INSERT INTO turns(room,scope,data) VALUES(?,?,?)").run(
    room,
    s,
    JSON.stringify({
      name,
      id: s.split("/").at(-1),
      at: Date.now(),
      said: q.slice(0, 220),
      reply: a.slice(0, 230),
    }),
  );
  db.prepare(
    "DELETE FROM turns WHERE room=? AND id NOT IN (SELECT id FROM turns WHERE room=? ORDER BY id DESC LIMIT ?)",
  ).run(room, room, cfg.history ?? 8);
}
async function ready() {
  if (!cfg.native) return key;
  const run = (...args) =>
    execFileSync("lms", args, { stdio: "inherit", windowsHide: true });
  const list = async () => {
    const r = await fetch(base + "models", {
      signal: AbortSignal.timeout(5000),
    });
    if (!r.ok) throw Error("LM Studio HTTP " + r.status);
    const m = (await r.json()).models.find((x) => x.key === key);
    reasoning = !!m?.capabilities?.reasoning?.allowed_options?.includes("off");
    return m?.loaded_instances;
  };
  let models;
  try {
    models = await list();
  } catch (e) {
    if (e.cause?.code !== "ECONNREFUSED") throw e;
    try {
      run("server", "start", "--bind", "127.0.0.1", "--port", "1234");
    } catch {
      run("daemon", "up");
      run("server", "start", "--bind", "127.0.0.1", "--port", "1234");
    }
    models = await list();
  }
  if (!models) throw Error("Модель не найдена в LM Studio");
  if (!models.length) {
    if (!cfg.context && !cfg.gpu && !key.startsWith("qwen3.5-4b-claude-4.6-os"))
      run("load", key, "--parallel", "1", "-y");
    else
      for (const gpu of cfg.gpu ? [cfg.gpu] : ["0.65", "0.35", "off"]) {
        try {
          run(
            "load",
            key,
            "--context-length",
            String(cfg.context || 8192),
            "--parallel",
            "1",
            "--gpu",
            gpu,
            "-y",
          );
          break;
        } catch (e) {
          if (gpu === "off") throw e;
        }
      }
    models = await list();
  }
  if (!models.length) throw Error("Не удалось загрузить модель");
  windowSize =
    Number(models[0].config?.context_length) || Number(cfg.context) || 4096;
  return models[0].id;
}
async function ask(
  scope,
  name,
  question,
  deep = false,
  image,
  extra = "",
  mode = "",
  active = () => true,
  side = "",
) {
  const uid = scope.split("/").at(-1);
  const fixed = G.fixedReply(question, G.partner(cfg, uid));
  if (fixed) return fixed;
  const model = await ready(),
    d = read(scope);
  const memory = cfg.memory !== false;
  const assembled = C.prompt({
    config: cfg,
    name,
    uid: scope.split("/").at(-1),
    question,
    deep,
    mode,
    extra,
    image,
    turns: memory ? recent(scope) : [],
    notes: memory ? [...read(profile(scope)).notes, ...d.notes] : [],
    side,
    style: cfg.style,
  });
  const { system, short, tech, core } = assembled;
  const input = [{ type: "text", content: assembled.input }];
  if (image) input.push({ type: "image", data_url: image });
  const payload = {
    model,
    input,
    system_prompt: system,
    store: false,
    reasoning: reasoning ? (deep ? "on" : "off") : undefined,
    temperature:
      mode.toLowerCase().endsWith("web") || (mode === "voice" && extra)
        ? (cfg.webTemp ?? 0.25)
        : deep
          ? (cfg.deepTemp ?? 0.6)
          : tech
            ? Math.min(cfg.temp ?? 0.78, 0.4)
            : (cfg.temp ?? 0.78),
    top_p: cfg.topP ?? 0.93,
    top_k: cfg.topK ?? 20,
    repeat_penalty: cfg.penalty ?? 1.05,
    max_output_tokens:
      mode === "voice"
        ? (cfg.spoken ?? 110)
        : deep
          ? (cfg.long ?? 2400)
          : short
            ? Math.min(cfg.brief ?? 160, cfg.length ?? 1000)
            : (cfg.length ?? 1000),
  };
  const known = !image && !extra && !deep && C.hardware(question);
  const request = async (tight = false) => {
    const minimal = core + " Ответь кратко по существу.";
    const protectedPrompt =
      tight || system.length > windowSize * 0.58 ? minimal : system;
    const packed = G.fit(
      { ...assembled, system: protectedPrompt },
      windowSize,
      payload.max_output_tokens,
      !!image,
      tight,
    );
    return generate(
      {
        ...payload,
        system_prompt: protectedPrompt,
        max_output_tokens: packed.output,
        input: [{ type: "text", content: packed.input }, ...input.slice(1)],
      },
      image,
    );
  };
  let answer =
    known ||
    (await request().catch((e) => {
      if (e.code === "CONTEXT") return request(true);
      throw e;
    }));
  if (short && C.derailment(question, answer)) {
    answer = await request(true);
    if (C.derailment(question, answer))
      answer = "Уточни, что именно имеешь в виду?";
  }
  if (short) answer = C.plain(answer) || answer;
  if (!answer) throw Error("Пустой ответ модели");
  if (active() && memory && G.safeNote(question) && G.safeNote(answer)) {
    d.history.push([question.slice(0, 600), answer.slice(0, 900)]);
    while (d.history.length > 12 || JSON.stringify(d.history).length > 3600)
      d.history.shift();
    save(scope, d);
    if (!mode.startsWith("private")) record(scope, name, question, answer);
  }
  return answer;
}
async function decide(batch, previous) {
  const model = await ready();
  const { system, input } = C.gate(
    batch.map((m) => ({
      ...m,
      limit: Math.max(28, Math.floor((windowSize - 650) / batch.length) - 42),
    })),
    G.clip(previous || "", Math.max(0, windowSize - 1400)),
    cfg.initiative,
  );
  const answer = await generate(
    {
      model,
      system_prompt: system,
      input: [{ type: "text", content: input }],
      store: false,
      reasoning: reasoning ? "off" : undefined,
      temperature: 0,
      max_output_tokens: 5,
    },
    null,
    12000,
  );
  return C.choice(answer, batch.length);
}
async function generate(payload, image, timeout = 300000) {
  const { model, input } = payload;
  const content = image
    ? [
        { type: "text", text: input[0].content },
        { type: "image_url", image_url: { url: image } },
      ]
    : input[0].content;
  const body = cfg.native
    ? payload
    : {
        model,
        messages: [
          { role: "system", content: payload.system_prompt },
          { role: "user", content },
        ],
        temperature: payload.temperature,
        top_p: payload.top_p,
        max_tokens: payload.max_output_tokens,
        stream: false,
      };
  const r = await fetch(base + (cfg.native ? "chat" : "chat/completions"), {
    method: "POST",
    redirect: "error",
    headers: { "Content-Type": "application/json" },
    signal: AbortSignal.timeout(timeout),
    body: JSON.stringify(body),
  });
  const result = await r.json();
  if (!r.ok) {
    const err = Error("Сервер модели: " + r.status);
    if (
      /context|too many tokens|token limit|prompt too long/i.test(
        JSON.stringify(result.error),
      )
    )
      err.code = "CONTEXT";
    throw err;
  }
  const answer = (
    cfg.native
      ? result.output
          .filter((x) => x.type === "message")
          .map((x) => x.content)
          .join("\n")
      : result.choices?.[0]?.message?.content || ""
  )
    .replace(/<think>[\s\S]*?(<\/think>|$)/gi, "")
    .trim();
  return answer;
}
module.exports = {
  cfg,
  decide,
  addressed: C.addressed,
  profile,
  clear,
  record,
  recent,
  ask,
  read,
  save,
  forget,
  room,
  ready,
};
