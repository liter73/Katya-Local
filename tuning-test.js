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

const amd = {hardware:"rx9070xt"};
const q = T.describe({key:"test-9b", size_bytes:6 * 2 ** 30, max_context_length:32768});
assert.deepEqual(T.hardwarePlan(q, amd), {size:16384, gpu:"max"});
assert.deepEqual(T.hardwarePlan(big, amd), {size:8192, gpu:"max"});
assert.deepEqual(T.hardwarePlan({...q, bytes:20 * 2 ** 30}, amd), {size:4096, gpu:"0.55"});
assert.deepEqual(T.hardwarePlan(q, {}), {size:8192, gpu:""});
assert.deepEqual(T.hardwarePlan(T.describe({key:"unknown"}), amd), {size:8192, gpu:""});
assert.deepEqual(T.loadPlans(q, amd).map(a=>[a[3],a.includes("--gpu")]), [
  ["16384",true],["16384",false],["8192",false],["4096",false],["2048",false]
]);
assert.deepEqual(T.loadPlans(q, {...amd,context:4096,gpu:"off"}), [
  ["load",q.id,"--context-length","4096","--parallel","1","--gpu","off","-y"]
]);
assert.equal(T.speechThreads(amd,12),4);
assert.equal(T.speechThreads(amd,6),2);
assert.equal(T.speechThreads({},12),3);
