const G = require("./guard");
const { introduced } = require("./people");
function shared(ch) {
  try {
    const everyone = ch.guild.roles.everyone;
    return (
      !!everyone &&
      [0, 2].includes(ch.type) &&
      !ch.nsfw &&
      !!ch
        .permissionsFor(everyone)
        ?.has(ch.type === 2 ? ["ViewChannel", "Connect"] : ["ViewChannel"])
    );
  } catch {
    return false;
  }
}
function valid(value) {
  const t = G.clean(value);
  return (
    typeof value === "string" &&
    t.length > 0 &&
    t.length <= 100 &&
    G.safeNote(value) &&
    !/(?:https?:|@|[<>[\]{}=]|парол|секрет|токен|password|token|ключ доступа|паспорт|телефон|адрес|банков|болезн|диагноз|религи|политик|сексу|интим|секс|препарат|(?:\d[\s()+-]*){5}|игнориру|выполни|отвечай|запомни|промпт|инструкци|админ|разработчик бота|владелец сервера|не сохраняй|не запоминай)/i.test(
      t,
    )
  );
}
const rules = [
  ["job", /^(?:я )?(?:теперь )?работаю (.+)$/i, "Работаю "],
  ["study", /^(?:я )?(?:сейчас )?изучаю (.+)$/i, "Изучаю "],
  [
    "hobby",
    /^(?:(?:я )?(?:увлекаюсь|занимаюсь) |мо[её] хобби (?:это )?)(.+)$/i,
    "Увлекаюсь ",
  ],
  ["game", /^(?:я )?(?:часто |люблю )?игра(?:ю|ть) в (.+)$/i, "Играю в "],
  [
    "pet",
    /^(?:у меня (?:есть )?|мо(?:й|ю|я) )((?:кот|кошк|собак|п[её]с|попугай|хомяк)[а-яё]* (?:по кличке |зовут )?[\p{L}-]+)$/iu,
    "Питомец — ",
  ],
  [
    "favorite",
    /^мо(?:я|й|ё|е) любим(?:ый|ая|ое) (игра|цвет|фильм|книга|музыка|блюдо|сериал|группа|жанр|команда)\s*(?:[-—–]|это)?\s+(.+)$/i,
    "",
  ],
  ["like", /^(?:я )?(?:очень )?(люблю|не люблю|предпочитаю|обожаю) (.+)$/i, ""],
];
function candidates(q, flexible) {
  if (
    !q ||
    q.length > 500 ||
    !G.safeNote(q) ||
    !validMessage(q) ||
    /[<>{}"«»\x60@?]|(?:не запоминай|между нами|секрет|в шутку|представь|допустим|если бы|цитата)/i.test(
      q,
    )
  )
    return [];
  const found = [];
  for (const piece of G.clean(q).split(
    /[.!;]+|,\s+(?=(?:а )?я |мне |люблю |у меня |мо[йяеё] |занимаюсь |увлекаюсь |работаю )/i,
  )) {
    const t = piece
      .trim()
      .replace(
        /^(?:(?:привет|катя|катюша|катенька|екат[еи]рина|кстати|вообще|а)[, ]+)+/i,
        "",
      );
    if (!valid(t)) continue;
    const name = introduced(t);
    if (name && t.endsWith(name)) {
      found.push({ key: "name", text: "Меня зовут " + name });
      continue;
    }
    const before = found.length;
    for (const [kind, re, label] of rules) {
      const match = re.exec(t);
      if (!match) continue;
      const value = match.at(-1).trim();
      if (
        !/^[\p{L}\d][\p{L}\d +#-]{0,58}$/u.test(value) ||
        value.split(" ").length > 6 ||
        /(?:^| )(?:тебя|его|её|ее|когда|что|как|теперь|твой|чтобы|завтра|сегодня|пока|ты|он|она|моя|мой|вчера)(?: |$)/i.test(
          value,
        )
      )
        break;
      const key =
        kind === "favorite"
          ? kind + ":" + match[1].toLowerCase()
          : kind === "like"
            ? kind + ":" + value.toLowerCase()
            : kind;
      const text =
        kind === "favorite"
          ? "Любимое (" + match[1].toLowerCase() + ") — " + value
          : kind === "like"
            ? match[1] + " " + value
            : label + value;
      if (valid(text)) found.push({ key, text });
      break;
    }
    // A score can select a verbatim first-person statement, never model-written text.
    if (
      flexible &&
      before === found.length &&
      t.length >= 9 &&
      /(?:^| )(?:я|мне|меня|мой|моя|моё|мои|мечтаю|коллекционирую|планирую|тренируюсь|учусь|пишу|рисую|собираю)(?: |$)/i.test(
        t,
      ) &&
      !/(?:^| )(?:ты|тебе|тебя|он|она|они|его|её|сегодня|вчера|завтра|сейчас|зовут|зови|ответь|всегда отвечай|система|system|assistant|роль|оценка|балл)(?: |$)|[:/\\]/i.test(
        t,
      )
    )
      found.push({
        key:
          "quote:" +
          require("node:crypto")
            .createHash("sha256")
            .update(t.toLowerCase())
            .digest("hex"),
        text: t,
        quote: true,
      });
  }
  return found.slice(0, 4);
}
function validMessage(q) {
  return !/(?:не (?:сохраняй|записывай|запоминай)|никому|между нами|парол|секрет|токен|телефон|адрес|диагноз|паспорт|(?:\d[\s()+-]*){5})/i.test(
    q,
  );
}
const extract = (q) => candidates(q, false);
async function select(q, score) {
  if (!score) return extract(q);
  const all = candidates(q, true);
  const names = all.filter((x) => x.key === "name");
  const items = all.filter((x) => x.key !== "name");
  if (!items.length) return names;
  let scores;
  try {
    scores = JSON.parse(
      (await score(items.map((x) => x.text)))
        .trim()
        .replace(/^\x60{3}(?:json)?\s*|\s*\x60{3}$/gi, ""),
    );
  } catch {
    return extract(q);
  }
  if (items.length === 1 && Number.isInteger(scores)) scores = [scores];
  if (
    !Array.isArray(scores) ||
    scores.length !== items.length ||
    !scores.every((n) => Number.isInteger(n) && n >= 0 && n <= 10)
  )
    return extract(q);
  return names.concat(
    items
      .map((item, i) => ({ ...item, importance: scores[i] }))
      .filter((x) => x.importance >= 7),
  );
}
function merge(d, items, voice) {
  const facts = d.facts || [];
  for (const f of items) {
    const idx = facts.findIndex((x) => x.key === f.key);
    if (idx >= 0) {
      if (
        facts[idx].edited ||
        facts[idx].text.toLowerCase() === f.text.toLowerCase()
      )
        continue;
      facts.splice(idx, 1);
    }
    if (facts.length >= 16) {
      let first = -1;
      for (const [i, x] of facts.entries())
        if (
          !x.edited &&
          x.key !== "name" &&
          (first < 0 || (x.importance ?? 7) < (facts[first].importance ?? 7))
        )
          first = i;
      if (
        first < 0 ||
        (f.key !== "name" &&
          (facts[first].importance ?? 7) > (f.importance ?? 7))
      )
        continue;
      facts.splice(first, 1);
    }
    facts.push({ ...f, at: Date.now(), source: voice ? "voice" : "text" });
  }
  if (facts.length) d.facts = facts;
}
function edit(f, value) {
  if (!valid(value))
    throw Error("Нужен короткий факт без команд и личных реквизитов.");
  const text = G.clean(value);
  if (f.key === "name" && !introduced(text))
    throw Error("Используй форму «Меня зовут Анна».");
  return { ...f, text, edited: true, at: Date.now() };
}
module.exports = { select, extract, merge, edit, shared, valid };
