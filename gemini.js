const B = require("./boundary");

const endpoint = "https://generativelanguage.googleapis.com/v1beta";
const enabled = (c) => c.server === "gemini";
const { saved, key, save, erase } = require("./credentials")("gemini", "GEMINI_API_KEY");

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
