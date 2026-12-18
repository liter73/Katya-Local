process.env.KATYA_DB = ":memory:";
const assert = require("node:assert/strict");
const E = require("./engine");
const C = require("./conversation");
const { Participation } = require("./participation");
const req = {
  name: "Миша",
  uid: "a",
  mode: "",
  question: "Привет!",
  notes: [],
  turns: [],
};
assert.equal(C.derailment("как работает Vulkan?", "Я не ИИ, а человек."), true);
assert.equal(
  C.derailment("как работает Vulkan?", "Vulkan — графический API."),
  false,
);
const first = C.prompt(req);
const earlier = {
  id: "b",
  name: "Ваня",
  said: "я отошел",
  reply: "поняла",
  at: Date.now(),
};
assert.equal(
  C.prompt({
    ...req,
    question: "Катя, ты тут?",
    turns: [earlier],
    side: "Ваня: я отошел",
  }).input,
  "Катя, ты тут?",
);
assert.match(
  C.prompt({ ...req, question: "а на Linux?", turns: [earlier] }).input,
  /поняла/,
);
assert.equal(first.input, "Привет!");
assert.ok(first.system.length < 280);
assert.doesNotMatch(first.system, /24|биогра|персонаж|модел/);
assert.equal(C.prompt({ ...req, question: "Сравни RAM и VRAM" }).tech, true);
assert.doesNotMatch(
  C.prompt({ ...req, question: "какая у тебя видеокарта?" }).system,
  /человек|24|персонаж/,
);
assert.equal(C.prompt({ ...req, question: "Объясни по шагам" }).short, false);
assert.equal(C.plain("Да.\n\n- Уже иду!"), "Да. Уже иду!");
assert.equal(C.plain("Привет! Чем могу помочь?"), "Привет!");
assert.equal(C.plain("~~~\n    a\n~~~"), "~~~\n    a\n~~~");
assert.equal(C.plain("1. x\n2. y"), "x y");
assert.equal(C.prompt({ ...req, question: "Сделай список" }).short, false);
assert.match(C.hardware("у тебя сколько оперативки?"), /не вижу/i);
assert.equal(
  C.hardware("как узнать сколько у тебя оперативки на windows?"),
  "",
);
assert.equal(C.choice("0", 2), -1);
assert.equal(C.choice("2", 2), 1);
assert.equal(C.choice("3", 2), -1);
assert.equal(C.choice("1 или 2", 2), -1);
assert.equal(C.choice("", 2), -1);
assert.equal(
  C.transcript(
    [{ name: "Миша", said: "устарело", reply: "я человек", at: Date.now() }],
    "Миша",
    "a",
  ).history,
  "",
);
async function run() {
  const replies = [],
    seen = [];
  let pick = -1,
    now = 100000;
  const engine = {
    ...E,
    cfg: {},
    decide: async (batch) => {
      seen.push(batch.map((x) => x.q));
      return pick;
    },
  };
  const h = new Participation({
    engine,
    enqueue: (f) => f(),
    respond: async (m, q, ctx) => {
      replies.push([q, ctx]);
      return true;
    },
    report: (e) => {
      throw e;
    },
    now: () => now,
  });
  const add = (q, id = "a", ref = false) =>
    h.add(
      { channelId: "c", guildId: "g", author: { id, displayName: id } },
      q,
      false,
      ref,
    );
  const flush = () => h.flush(h.rooms.get("c"));
  E.room("c", true);
  add("Лёша, ты где?", "a", true);
  add("ага", "b");
  await flush();
  assert.deepEqual(seen, [["ага"]]);
  assert.equal(replies.length, 0);
  assert.deepEqual(E.recent("g/c/a"), []);
  pick = 1;
  add("пошли гулять");
  add("как включить звук?", "b");
  await flush();
  assert.equal(replies[0][0], "как включить звук?");
  assert.ok(replies[0][1].includes("пошли гулять"));
  pick = 0;
  add("другая тема");
  await flush();
  assert.equal(replies.length, 1);
  now += 20000;
  add("проверка");
  await flush();
  assert.equal(replies.length, 2);
  engine.decide = async () => {
    h.reset("c");
    return 0;
  };
  add("уже не нужно");
  await flush();
  assert.equal(replies.length, 2);
  h.reset("c");
  E.room("c", true);
  add("в выключенном канале");
  assert.equal(h.rooms.size, 0);
  console.log("Диалог, маршрутизация, сброс и пауза — OK");
}
run().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
