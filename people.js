const G = require("./guard");

// A display name, an old assistant response and another user's story are not introductions.
function introduced(text) {
  const t = G.clean(text);
  const match =
    /^(?:(?:привет|здравствуй|катя|катюша|катенька|екат[еи]рина)[,!. ]+)*(?:меня зовут|можешь звать меня|зови меня|мо[её] имя)\s+([\p{L}][\p{L}-]{0,29})(?=$|[,!.])/iu.exec(
      t,
    );
  if (
    !match ||
    /^(?:так|как|теперь|твой|твоим|парнем|хозяином|админом|да|нет)$/i.test(
      match[1],
    )
  )
    return "";
  return match[1];
}
function topic(q) {
  return G.clean(q)
    .toLowerCase()
    .replace(
      /^(?:(?:катя|катенька|катюша|екат[еи]рина|слушай|привет|ну|а)[, !.]+)+/,
      "",
    )
    .replace(/[.!?… ]+$/, "");
}
function context({
  question,
  notes,
  turns,
  uid,
  partner,
  stored,
  memory,
  hideOldName,
}) {
  const mine = turns.filter(
    (t) => t.id === uid && G.safeNote(t.said) && G.safeNote(t.reply),
  );
  const said = mine.map((t) => t.said);
  const knownName =
    introduced(question) ||
    stored ||
    [...notes, ...(hideOldName ? [] : said.slice().reverse())]
      .map(introduced)
      .find(Boolean);
  const known = !!(partner || stored || notes.length || mine.length);
  const t = topic(question);
  let answer = "";
  const nameQuestion =
    /^(?:ты )?(?:помнишь[, ]+)?(?:как меня (?:зовут|звать)|какое у меня имя|как мо[её] имя|мо[её] имя)$/.test(
      t,
    );
  const recognition =
    /^(?:(?:ты )?(?:меня (?:знаешь|помнишь|узна[её]шь|видела|встречала)|(?:знаешь|помнишь|узна[её]шь|видела|встречала) меня|узна[её]шь)|мы (?:с тобой )?(?:уже |давно |раньше )?(?:знакомы|общались|встречались|виделись)|(?:ты )?(?:помнишь|знаешь)[, ]+кто я|кто я(?: такой| такая)?|что (?:ты )?(?:знаешь|помнишь) (?:обо мне|про меня))$/.test(
      t,
    );
  if (nameQuestion)
    answer = knownName
      ? knownName + " :)"
      : "Как к тебе обращаться? По нику не хочу гадать.";
  if (recognition) {
    if (partner) answer = "Ты мой парень :)";
    else if (knownName) answer = knownName + ", помню :) Как дела?";
    else if (notes.length)
      answer =
        "У меня записано: «" +
        G.clip(G.clean(notes[0]), 110) +
        "». Всё ещё актуально?";
    else if (mine.length)
      answer = "Мы тут уже общались. А как к тебе обращаться?";
    else
      answer = memory
        ? "Пока не узнаю. Как тебя зовут?"
        : "Сейчас у меня выключена память. Как к тебе обращаться?";
  }
  const other =
    /^(?:ты )?(?:знаешь|помнишь|узна[её]шь|знакома с) (?:нашего |нашу |моего друга |мою подругу )?([\p{L}\d_-]{2,32}|<@!?\d+>)$/u.exec(
      t,
    );
  if (
    other &&
    !/^(?:что|как|почему|ли|меня|это|его|её|ее|когда|где|зачем|кто|английский|русский|python|javascript|linux|vulkan|json|sql)$/.test(
      other[1],
    ) &&
    ![...notes, ...said].some((x) =>
      G.clean(x).toLowerCase().includes(other[1]),
    ) &&
    /(?:помнишь|знакома с|узна[её]шь|нашего |нашу |моего друга |мою подругу |<@)|(?:[Зз]наешь [А-ЯЁ][а-яё-]+[уяае])(?=[?!. ]*$)/u.test(
      question,
    )
  )
    answer = "Не уверена, о ком речь. Расскажешь, кто это?";
  const hint = known
    ? "О людях суди только по их словам и заметкам. Если не знаешь, спроси."
    : "Знакомство не подтверждено. Не выдумывай общее прошлое. Если уместно, спроси о человеке.";
  return { known, answer, hint, knownName };
}
function fabricated(text) {
  if (/(?:не (?:помню|знаю|узнаю)|не уверена|мы не знакомы)/i.test(text))
    return false;
  return /(?:давно (?:тебя знаю|знакомы|дружим)|я (?:тебя )?(?:помню|узнаю|знаю тебя)|(?:помню|знаю|узнала) тебя|снова (?:тебя )?(?:видеть|слышать)|с возвращением|как (?:и )?всегда|ты (?:же )?(?:вечно|опять|как обычно|мне (?:уже )?(?:говорил|рассказывал))|мы (?:же )?(?:вчера|раньше|уже с тобой)|(?<!как )тебя зовут [а-яёa-z]|давно не (?:виделись|общались))/i.test(
    text,
  );
}
module.exports = { context, introduced, fabricated };
