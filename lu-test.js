const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const T = require("./tuning");
const LU = require("./lu");
const model = "lu/Qwen3.5-4B-Q4_K_M.gguf";
assert.equal(T.describe({id: model}, false).params, 4);
assert.equal(T.describe({id: "ollama/qwen:0.5b"}, false).params, 0.5);
assert.equal(T.describe({id: "lu/chat-800M.gguf"}, false).params, 0.8);
assert.equal(T.describe({id: "lu/chat-8b", parameter_count: 3e9}, false).params, 3);
assert.equal(T.describe({id: "lu/unknown"}, false).params, 0);
for (const size of [1,4,8,14,32]) {
  const [fast, normal, detail] = ["fast","balanced","detail"].map(m => T.tune(size, 8192, m).settings);
  assert(fast.length < normal.length && normal.length < detail.length);
  assert(T.tune(size, 1024, "detail").settings.long <= 492);
}
assert.throws(() => LU.headers("bad\nkey"));
assert.throws(() => LU.check({status:401}), /токен/);
assert.deepEqual(LU.options("ollama/qwen", 4, 1), {});
const cwd = process.cwd();
const tmp = fs.mkdtempSync(path.join(require("node:os").tmpdir(), "katya-lu-"));
async function test() {
  process.chdir(tmp);
  process.env.KATYA_DB = ":memory:";
  process.env.KATYA_LU_TOKEN = "test-token";
  fs.writeFileSync("settings.json",JSON.stringify({server:"lu", endpoint:"http://localhost:9000/v1", model, memory:false, ...T.tune(4,4096).settings}));
  fs.copyFileSync(path.join(cwd,"personality.txt"), "personality.txt");
  let calls = 0;
  global.fetch = async (url, opts) => {
    assert.equal(url, "http://127.0.0.1:8129/v1/chat/completions");
    assert.equal(opts.headers.Authorization, "Bearer test-token");
    assert.equal(opts.redirect, "error");
    const body = JSON.parse(opts.body);
    assert.equal(body.model, model);
    assert.equal(body.top_k, 20);
    assert.equal(body.stream, false);
    calls++;
    return Response.json({choices:[{message:{content:"Солнечно."}}]});
  };
  const E = require("./engine");
  await E.ask("g/c/u", "Ира", "Как сегодня на улице?", false, null, "", "", () => true, "", false);
  assert(calls > 0);
  E.closeDatabase();
  console.log("LU chat and tuning OK");
}
test().finally(() => {
  process.chdir(cwd);
  fs.rmSync(tmp, {recursive:true, force:true});
});
