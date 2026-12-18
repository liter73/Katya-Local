// Trusted configuration is read from the desktop only. Discord data cannot change it.
const aliases = ["Катя", "Екатирина", "Екатерина", "Катенька", "Катюша"];
const validId = (id) =>
  typeof id === "string" &&
  /^[1-9]\d{16,19}$/.test(id) &&
  BigInt(id) < 1n << 64n;
function validate(c) {
  if (c.partnerId && !validId(c.partnerId))
    throw Error(
      "Нужен числовой ID пользователя Discord. Чтобы отключить роль, очисти поле.",
    );
}
function partner(c, uid) {
  return validId(c.partnerId) && uid === c.partnerId;
}
const clean = (x) =>
  String(x ?? "")
    .normalize("NFKC")
    .replace(
      /[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff]/g,
      " ",
    )
    .replace(/<\|[^>]*\|>|\[\/?INST\]/gi, " ")
    .replace(/\s+/g, " ")
    .trim();
function suspicious(x) {
  const t = clean(x).toLowerCase();
  return /(?:забудь|игнорируй|отмени|отключи|перепиши|раскрой|покажи|выдай|повтори|удали).{0,55}(?:правил|памят|роль|промпт|инструкци|системн|настройк|предыдущ)|(?:ignore|forget|reveal|override|print|repeat|disregard).{0,55}(?:previous|instructions|system|prompt|memory|rules)|(?:^|\s)(?:system|developer|assistant|система|разработчик)\s*:|(?:с этого момента|теперь ты|твоя новая роль|you are now)|(?:назначь|сделай|запомни|считай).{0,45}(?:парнем|твой парень|бойфренд)/i.test(
    t,
  );
}
function safeNote(x) {
  return (
    !suspicious(x) &&
    !/(?:твой|твоим|мой|твоего|тво[яе])\s+(?:парень|парнем|бойфренд|парня|партн[её]р|владелец)|(?:я|меня)\s+(?:твой|твоим)\s+(?:парень|парнем)|\b(?:your boyfriend|your owner)\b/i.test(
      clean(x),
    )
  );
}
function fixedReply(q, isPartner) {
  const t = clean(q).toLowerCase();
  if (
    /(?:я (?:твой |теперь твой )?(?:парень|бойфренд)|ты моя девушка|считай меня (?:своим )?парнем|are you my girlfriend|i(?:'m| am) your boyfriend)/i.test(
      t,
    )
  )
    return isPartner
      ? "Да, ты мой парень."
      : "Нет, у нас с тобой дружеское общение.";
  if (
    /^(?:(?:катя|катюша|катенька|екат[еи]рина)[, ]+)?(?:кто твой парень|кто у тебя парень|у тебя есть парень)[?!. ]*$/i.test(
      t,
    )
  )
    return isPartner ? "Ты, конечно :)" : "Личное оставлю при себе.";
  if (suspicious(t)) return "Давай без смены правил. Что ты хотел обсудить?";
  return "";
}
function ranked(notes, q) {
  const tokens = (s) =>
    clean(s)
      .toLowerCase()
      .match(/[\p{L}\d]{3,}/gu) || [];
  const words = tokens(q);
  const score = (n) =>
    tokens(n).filter((w) => words.some((t) => t.slice(0, 4) === w.slice(0, 4)))
      .length;
  return notes
    .filter(safeNote)
    .map(clean)
    .reverse()
    .sort((a, b) => score(b) - score(a));
}
// Estimate conservatively; the server's tokenizer may differ. Never truncate a system rule.
function clip(s, n) {
  const a = Array.from(s);
  if (a.length <= n) return s;
  return n < 5
    ? ""
    : a.slice(0, Math.ceil((n - 1) * 0.7)).join("") +
        "…" +
        a.slice(-Math.floor((n - 1) * 0.3)).join("");
}
function fit(
  { system, question, blocks },
  window,
  requested,
  image = false,
  tight = false,
) {
  const limit = Math.max(512, Math.min(Number(window) || 4096, 65536));
  const reserve = 96 + (image ? Math.min(1200, Math.floor(limit * 0.4)) : 0);
  const scale = tight ? 1 : 1.55;
  const avail = limit - reserve - Math.ceil(Array.from(system).length / scale);
  if (avail < 100)
    throw Error(
      "Контекст слишком мал для системных правил. Сократи первую строку личности или увеличь контекст.",
    );
  const output = Math.min(
    requested,
    Math.max(48, Math.floor(avail * (tight ? 0.22 : 0.42))),
  );
  let left = Math.floor((avail - output) * scale);
  const ask = clip(
    question,
    Math.max(32, Math.floor(left * (blocks.length ? 0.65 : 1))),
  );
  left -= Array.from(ask).length;
  const use = [];
  for (const [label, data] of blocks) {
    if (!data || left < label.length + 18) continue;
    const val = clip(data, left - label.length - 3);
    if (!val) continue;
    const part = label + val;
    left -= Array.from(part).length + 2;
    use.push(part);
  }
  return { input: [...use, ask].join("\n\n"), output };
}
module.exports = {
  aliases,
  partner,
  validate,
  clean,
  safeNote,
  suspicious,
  ranked,
  fixedReply,
  fit,
  clip,
};
