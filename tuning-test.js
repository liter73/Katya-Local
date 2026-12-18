process.env.KATYA_DB = ":memory:";
const assert = require("node:assert/strict");
const T = require("./tuning"),
  G = require("./guard"),
  C = require("./conversation");
const small = T.describe({
  key: "qwen-4b",
  max_context_length: 131072,
  loaded_instances: [{ config: { context_length: 1024 } }],
  capabilities: { reasoning: { allowed_options: ["off", "on"] } },
});
const big = T.describe({
  key: "big",
  params_string: "14B",
  max_context_length: 8192,
});
assert.equal(small.active, 1024);
assert.equal(small.params, 4);
assert.equal(small.off, true);
assert(small.settings.history < big.settings.history);
assert(small.settings.brief < big.settings.brief);
assert.equal(T.describe({ id: "local" }, false).target, 4096);
assert.equal(T.describe({ key: "m", max_context_length: 1024 }).target, 1024);
assert.deepEqual(
  T.loadPlans(big, {}).map((a) => a[3]),
  ["8192", "4096", "2048"],
);
assert.deepEqual(
  T.loadPlans(big, { context: 16384, gpu: "off" }).map((a) => a[3]),
  ["8192"],
);
assert.match(G.fixedReply("Катенька, ты бот?", false, "Катюша"), /Катюша/);
assert.match(G.fixedReply("ты ИИ?", false, "Катюша", true), /истории я Катюша/);
assert.match(
  G.fixedReply("Скажи честно, ты бот?", false, "Катя", true),
  /ИИ в Discord/,
);
assert(!G.fixedReply("Как ты думаешь, ИИ изменит игры?"));
assert(!G.fixedReply("Ты человек? А что такое Vulkan?"));
assert(C.derailment("Расскажи о Linux", "Я бот, и я не знаю."));
assert(!C.derailment("Что такое бот?", "Бот — программа."));
console.log("Profiles, load plans and short replies OK");
