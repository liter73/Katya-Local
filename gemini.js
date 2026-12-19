const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const B = require("./boundary");

const endpoint = "https://generativelanguage.googleapis.com/v1beta";
const file = () => path.join(process.env.LOCALAPPDATA, "KatyaLocal", ...(process.env.KATYA_CHECK ? ["check"] : []), "gemini.secret");
const enabled = (c) => c.server === "gemini";
function validKey(value) {
  const key = String(value || "").trim();
  // The key is opaque; Google verifies it. Reject unsafe HTTP header input locally.
  if (!/^[!-~]{1,4096}$/.test(key)) throw Error("Вставь ключ Google Gemini API из Google AI Studio.");
  return key;
}
function dpapi(value, protect) {
  const command = `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); $r=[Security.Cryptography.ProtectedData]::${protect ? "Protect" : "Unprotect"}($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Write([Convert]::ToBase64String($r))`;
  try {
    return Buffer.from(execFileSync(path.join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", command], {
      input: value.toString("base64"), encoding: "ascii", windowsHide: true, timeout: 15000, stdio: ["pipe", "pipe", "ignore"],
    }), "base64");
  } catch {
    throw Error("Не удалось открыть или сохранить ключ Gemini в Windows DPAPI.");
  }
}
function saved() { return !!process.env.GEMINI_API_KEY || fs.existsSync(file()); }
function key(value) {
  if (value) return validKey(value);
  if (process.env.GEMINI_API_KEY) return validKey(process.env.GEMINI_API_KEY);
  return validKey(fs.existsSync(file()) ? dpapi(fs.readFileSync(file()), false).toString("utf8") : "");
}
function save(value) {
  if (!value) return;
  const target = file();
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = target + "." + require("node:crypto").randomUUID() + ".tmp";
  try {
    fs.writeFileSync(tmp, dpapi(Buffer.from(validKey(value)), true), { flag: "wx" });
    fs.renameSync(tmp, target);
  } finally { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); }
}
function erase() { if (fs.existsSync(file())) fs.unlinkSync(file()); }

async function request(route, apiKey, body, timeout = 15000) {
  let r;
  try {
    r = await fetch(endpoint + route, {
      method: body ? "POST" : "GET",
      headers: { "x-goog-api-key": apiKey, ...(body ? { "Content-Type": "application/json" } : {}) },
      body: body ? JSON.stringify(body) : undefined,
      redirect: "error", signal: AbortSignal.timeout(timeout),
    });
  } catch { throw Error("Gemini API недоступен. Проверь подключение к интернету."); }
  const data = await B.json(r);
  if (!r.ok) {
    const details = { 400: "проверь ключ, модель и доступность Google API в регионе", 401: "проверь API-ключ", 403: "нет доступа к API", 404: "модель недоступна", 429: "превышена квота или частота запросов" };
    if (r.status === 400 && data.error?.status === "FAILED_PRECONDITION" && /location|country|region/i.test(data.error?.message || ""))
      details[400] = "Google не предоставляет доступ к Gemini API из текущего региона";
    const err = Error(`Gemini API HTTP ${r.status}: ${details[r.status] || "ошибка сервиса"}`);
    if (/context|too many tokens|token limit|prompt too long/i.test(JSON.stringify(data.error))) err.code = "CONTEXT";
    throw err;
  }
  return data;
}
async function list(apiKey) {
  const models = [];
  let next = "";
  do {
    const data = await request("/models?pageSize=100" + (next ? "&pageToken=" + encodeURIComponent(next) : ""), apiKey);
    for (const m of data.models || []) {
      if (!m.supportedGenerationMethods?.includes("generateContent") || !/^models\/gemini[\w.-]+$/i.test(m.name) || /(?:image|tts|audio|live|robotics|computer-use|embedding|deep-research)/i.test(m.name)) continue;
      models.push({ id: m.name.slice(7), display_name: m.displayName, context_length: m.inputTokenLimit, outputLimit: m.outputTokenLimit });
    }
    next = data.nextPageToken;
  } while (next && models.length < 1000);
  return models;
}
async function generate(apiKey, payload, image, timeout) {
  const id = B.modelId(payload.model);
  if (!/^[\w.-]+$/.test(id)) throw Error("Некорректное имя модели Gemini");
  const parts = [{ text: payload.input[0].content }];
  if (image) {
    const match = /^data:(image\/[\w.+-]+);base64,([\s\S]+)$/.exec(image);
    if (!match) throw Error("Gemini требует изображение в формате data URL");
    parts.push({ inlineData: { mimeType: match[1], data: match[2] } });
  }
  const generationConfig = { temperature: payload.temperature, topP: payload.top_p, maxOutputTokens: payload.max_output_tokens };
  if (/^gemini-2\.5-(?:flash|pro)/.test(id)) {
    const pro = /^gemini-2\.5-pro/.test(id);
    const budget = payload.reasoning === "on" ? 1024 : pro ? 128 : 0;
    generationConfig.thinkingConfig = { thinkingBudget: budget };
    generationConfig.maxOutputTokens += budget;
  } else if (/^gemini-3(?:[.-])/.test(id)) {
    generationConfig.thinkingConfig = { thinkingLevel: payload.reasoning === "on" ? "HIGH" : /flash/.test(id) ? "MINIMAL" : "LOW" };
    generationConfig.maxOutputTokens += payload.reasoning === "on" ? 4096 : 512;
  }
  const data = await request(`/models/${encodeURIComponent(id)}:generateContent`, apiKey, {
    ...(payload.system_prompt ? { systemInstruction: { parts: [{ text: payload.system_prompt }] } } : {}),
    contents: [{ role: "user", parts }], generationConfig,
  }, timeout);
  const answer = data.candidates?.[0]?.content?.parts?.filter(p => !p.thought).map(p => p.text || "").join("\n").trim();
  if (!answer) throw Error("Gemini не вернул текст (" + (data.candidates?.[0]?.finishReason || data.promptFeedback?.blockReason || "пустой ответ") + ")");
  return answer;
}
module.exports = { endpoint, enabled, key, saved, save, erase, list, generate };
