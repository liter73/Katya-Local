// Enforce byte ceilings while streaming, including responses without Content-Length.
async function bytes(response, limit) {
  if (Number(response.headers.get("content-length")) > limit) {
    await response.body?.cancel();
    throw Error("Слишком большой ответ");
  }
  const parts = [];
  let size = 0;
  if (response.body)
    for await (const chunk of response.body) {
      size += chunk.byteLength;
      if (size > limit) throw Error("Слишком большой ответ");
      parts.push(chunk);
    }
  return Buffer.concat(parts, size);
}
async function json(response) {
  return JSON.parse((await bytes(response, 4 * 1024 * 1024)).toString("utf8"));
}
function endpoint(value) {
  if (
    typeof value !== "string" ||
    !/^http:\/\/(?:127\.0\.0\.1|localhost):[1-9]\d{0,4}\/[a-zA-Z0-9/]+$/.test(
      value,
    )
  )
    throw Error("Укажи локальный адрес с портом и /v1");
  const u = new URL(value);
  if (u.port === "0" || !u.pathname.replaceAll("/", ""))
    throw Error("Проверь адрес сервера");
  return value.replace(/\/+$/, "");
}
function secret(text) {
  return /(?:\b(?:password|token|secret|api[_ -]?key|bearer|private key)|пароль|токен|код подтверждения|секретный ключ)\s*[:= ]+\S{4,}|(?:^|\s)[\w-]{22,30}\.[\w-]{6,8}\.[\w-]{25,}|\bsk-[\w-]{18,}|\bAIza[\w-]{30,100}|\bAQ\.[\w.-]{20,}/iu.test(
    String(text),
  );
}
function modelId(id) {
  if (
    typeof id !== "string" ||
    id.length > 256 ||
    /^(?:\s|-)|[\p{Cc}]/u.test(id) ||
    !id
  )
    throw Error("Некорректное имя модели");
  return id;
}
function burstGuard(max = 10, windowMs = 15000) {
  const counts = new Map();
  return (user, now = Date.now()) => {
    const prev = counts.get(user);
    if (prev && prev.end > now) return ++prev.count <= max;
    if (counts.size >= 4000) {
      for (const [k, v] of counts) if (v.end <= now) counts.delete(k);
      if (counts.size >= 4000) return false;
    }
    counts.set(user, { count: 1, end: now + windowMs });
    return true;
  };
}
function modelReply(data, native, limit) {
  const choice = data.choices?.[0];
  const visible = value => Array.isArray(value)
    ? value.filter(x => ["text","output_text"].includes(x?.type) && typeof x.text === "string")
        .map(x => x.text).join("")
    : typeof value === "string" ? value : "";
  const content = native
    ? (Array.isArray(data.output) ? data.output : []).filter(x => x?.type === "message")
        .map(x => visible(x.content)).join("\n")
    : visible(choice?.message?.content);
  const text = content.replace(/<think>[\s\S]*?(<\/think>|$)/gi, "").trim();
  const reason = choice?.finish_reason || data.stop_reason || data.stats?.stop_reason;
  const used = data.stats?.total_output_tokens ?? data.usage?.completion_tokens;
  const limited = ["length","max_tokens","max_output_tokens","maxPredictedTokensReached"].includes(reason)
    || (!reason && used >= limit && !/[.!?…]$/u.test(text));
  return { text, limited };
}
module.exports = { modelReply, burstGuard, bytes, json, endpoint, secret, modelId };
