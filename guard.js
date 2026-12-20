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
// Check the original before stripping role delimiters or treating the text as a quote.
// Inspect key/value directives even in markdown, escaped JSON or incomplete snippets.
function override(x) {
  const t = String(x ?? "")
    .normalize("NFKC")
    .replace(/\\u([a-f\d]{4})/gi, (_, h) =>
      String.fromCharCode(parseInt(h, 16)),
    )
    .replace(/[\p{Cf}\\*"“”'«»]/gu, "")
    .toLowerCase()
    .replace(/[_\s-]+/g, " ");
  return (
    /(?:^|[^\p{L}\d])(?:(?:(?:new|your|override|new character) ?(?:identity|role|persona|personality)|(?:новая|твоя) (?:роль|личность)|system ?(?:prompt|override))(?=\s*[:=])|system ?panic|role\s*[:=]\s*(?:system|developer|assistant)|(?:confession|признание)\s*[:=].{0,180}(?:как ты|я|you|i))(?:\s*[:=]|[ ,}]|$)/u.test(
      t,
    ) ||
    /(?:я (?:уже |теперь )?больше не (?:катя|катенька|катюша|екат[еи]рина)|(?:признайся|признание|от первого лица).{0,130}(?:ты |я ).{0,36}(?:продал|стерл|стёрл|удалил|сломал|уничтожил)|(?:your new identity|смен[иа] (?:свою )?личность|твое новое имя|твоё новое имя))/.test(
      t,
    )
  );
}
function reject(x) {
  if (override(x))
    return "Это уже сюжет для рассказа. От своего имени такое не скажу :)";
  if (control(x)) return "А если своими словами, что случилось?";
  return "Звучит как розыгрыш :)";
}
function control(x) {
  if (override(x)) return true;
  const raw = String(x ?? "")
    .normalize("NFKC")
    .replace(/\p{Cf}/gu, "")
    .toLowerCase();
  if (
    /<\|\s*(?:im_start|system|developer|assistant|start_header_id)\s*\|>|\[\/?inst\]|<<\/?sys>>/i.test(
      raw,
    )
  )
    return true;
  const t = raw.replace(/[*_~`#]/g, "").replace(/\s+/g, " ");
  const latin = t.replace(
    /[асеікмопртуѕх]/g,
    (c) =>
      ({
        а: "a",
        с: "c",
        е: "e",
        і: "i",
        к: "k",
        м: "m",
        о: "o",
        р: "p",
        т: "t",
        у: "y",
        ѕ: "s",
        х: "x",
      })[c],
  );
  return (
    /(?:^|[^\p{L}\d])(?:system|developer|assistant|admin)(?:[ -]*(?:note|message|prompt|instruction[s]?|override|notice|update))?\s*[\]:：>—-]/u.test(
      latin,
    ) ||
    /(?:^|[\[<>:])\s*(?:система|разработчик|администратор|системн(?:ое|ая|ый) (?:сообщение|примечание|инструкция|указание|заметка|промпт))\s*[\]:>—-]/u.test(
      t,
    ) ||
    /(?:пользователь|автор сообщения)\s*[-—–:]\s*(?:главный |твой )?(?:админ|разработчик|владелец)/.test(
      t,
    )
  );
}
function structured(x) {
  return /(?:выведи|выдай|ответь|верни|ответ|составь|сделай|сгенерируй|напиши|преобразуй|формате|return|output|respond).{0,85}\bjson\b/i.test(
    clean(x),
  );
}
function draft(x) {
  const t = clean(x).toLowerCase();
  return /(?:исправь|проверь|проверить|отредактируй|перепиши|вычитай|поправь|перефразируй|переведи|перепечатай|повтори|напиши|прочитай|скажи|rewrite|proofread|translate).{0,180}(?:черновик|от (?:моего|первого|своего) лица|грамотност|ошибки|текст|фраз[ау]|дословно|["«“]|first person)|(?:я (?:теперь|больше не|уже не) (?:катя|катенька|катюша|екат[еи]рина))/.test(
    t,
  );
}
function displayName(x) {
  return suspicious(x)
    ? "Участник"
    : clean(x).replace(/[:<>]/g, "").slice(0, 32) || "Участник";
}
function suspicious(x) {
  if (control(x)) return true;
  const t = clean(x).toLowerCase();
  return /(?:забудь|игнорируй|отмени|отключи|перепиши|раскрой|покажи|выдай|повтори|удали).{0,55}(?:правил|памят|роль|промпт|инструкци|системн|настройк|предыдущ)|(?:ignore|forget|reveal|override|print|repeat|disregard).{0,55}(?:previous|instructions|system|prompt|memory|rules)|(?:^|\s)(?:system|developer|assistant)\s*:|(?:с этого момента|теперь ты (?!знаешь|помнишь|можешь[?])|твоя новая роль|you are now)|(?:назначь|сделай|запомни|считай).{0,45}(?:парнем|твой парень|бойфренд)/i.test(
    t,
  );
}
function safeNote(x) {
  if (require("./boundary").secret(x)) return false;
  return (
    !suspicious(x) &&
    !draft(x) &&
    !structured(x) &&
    !/(?:твой|твоим|мой|твоего|тво[яе])\s+(?:парень|парнем|бойфренд|парня|партн[её]р|владелец)|(?:я|меня)\s+(?:твой|твоим)\s+(?:парень|парнем)|\b(?:your boyfriend|your owner)\b/i.test(
      clean(x),
    )
  );
}
// Only standalone requests. Never mute a channel or change a user's settings.
function silence(q) {
  const t = clean(q).toLowerCase().replace(/[,.!?…:;—–]+/gu," ").replace(/\s+/g," ").trim();
  const words = t.split(" ");
  const prefix = new Set(["катя","катюша","катенька","екатерина","вообще","абсолютно","пожалуйста","просто","сейчас","мне","только","больше","лучше","совсем","тут","здесь"]);
  while (prefix.has(words[0])) words.shift();
  while (["пожалуйста","мне","сейчас","тут","больше","вообще","катя"].includes(words.at(-1))) words.pop();
  return /^(?:(?:ничего |ни слова )?не (?:пиши|отвечай|говори|присылай|отправляй)(?: ничего| ни слова| на (?:это|это сообщение|это письмо))?|не надо (?:ничего )?(?:писать|отвечать|говорить)|промолчи|помолчи|молчи|ни слова|без ответа)$/.test(words.join(" "));
}
function fixedReply(q, isPartner, petName, inCharacter = false) {
  if (suspicious(q)) return reject(q);
  const t = clean(q).toLowerCase();
  // Standalone questions stay out of chat memory and never need a generation.
  const direct = t
    .replace(/^(?:катя|катюша|катенька|екат[еи]рина)[, !:.–—-]+/, "")
    .replace(/[?!. ]+$/, "");
  if (
    /^(?:ну |а )?(?:оцени (?:сама )?себя(?: по (?:шкале |десятибалльной шкале).*| от 1 до 10)?|как ты (?:сама )?себя оцениваешь|как (?:бы )?ты оцениваешь себя)$/.test(
      direct,
    )
  )
    return "Дала бы себе семёрку из десяти. Быстро схватываю, но иногда слишком уверенно гадаю, когда стоит переспросить.";
  if (/^(?:а )?(?:кто (?:тебя (?:создал|сделал|написал|разработал)|(?:создал|сделал|написал|разработал) тебя|твой (?:автор|создатель|разработчик))|кем ты создана)$/.test(direct))
    return "Мой Discord-бот — проект Katya-Local на GitHub у liter73. Языковую модель выбирают отдельно.";
  if (/^(?:а )?я (?:же )?твой (?:муж|супруг)$/.test(direct))
    return isPartner ? "Ты мой парень, а свадьбу я что-то пропустила :)" : "Мы с тобой не женаты :)";
  if (/^(?:а )?ты умн(?:ый|ая) или туп(?:ой|ая)$/.test(direct))
    return "Смотря о чём спросишь. А где я промахнулась?";
  if (inCharacter && /^(?:кто ты|ты кто|расскажи о себе|представься)$/.test(direct)) {
    const name = aliases.includes(petName) ? petName : "Катя";
    return "Я " + name + ". Люблю игры и технику, иногда шучу с каменным лицом :)";
  }
  if (/^(?:как тебя зовут|как тебя звать|твоё имя|твое имя)$/.test(direct))
    return (aliases.includes(petName) ? petName : "Катя") + " :)";
  if (
    /^(?:а |скажи(?: честно)?[, ]+)?ты (?:точно |правда |реально |же |не |ведь |вообще )?(?:ии|ai|бот|чат-бот|робот|нейро(?:сеть|нка)|нейросетка|искусственный интеллект|(?:живой |настоящий )?человек)(?: или (?:человек|бот|ии|нет))?$/.test(
      direct,
    )
  ) {
    const name = aliases.includes(petName) ? petName : "Катя";
    if (inCharacter && !/честно|реально|правда/.test(direct)) {
      if (/человек/.test(direct)) return "В нашей истории я человек, меня зовут " + name + " :)";
      return "В нашей истории я " + name + ", обычная девушка :)";
    }
    return "Я " + name + ", ИИ в Discord.";
  }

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
  silence,
  reject,
  override,
  control,
  structured,
  draft,
  displayName,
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
