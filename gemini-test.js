const assert = require("node:assert/strict");
const Gemini = require("./gemini");
const B = require("./boundary");

const key = "AIza" + "x".repeat(35);
const authKey = "AQ." + "xZ_9-".repeat(16);
const model = "gemini-2.5-flash";
let calls = [];
global.fetch = async (url, options) => {
  calls.push({ url, options });
  if (url.includes("/models?")) {
    if (url.includes("pageToken=")) return Response.json({ models: [] });
    return Response.json({
      models: [
        { name: "models/" + model, supportedGenerationMethods: ["generateContent"], inputTokenLimit: 1000000 },
        { name: "models/gemini-image", supportedGenerationMethods: ["generateContent"] },
      ],
      nextPageToken: "second",
    });
  }
  return Response.json({ candidates: [{ content: { parts: [
    { text: "thought", thought: true }, { text: "Привет" },
  ] } }] });
};

async function main() {
  assert(B.secret(key));
  assert(B.secret(authKey));
  assert.throws(() => B.endpoint(Gemini.endpoint));
  for (const candidate of [key, authKey]) {
    calls = [];
    const models = await Gemini.list(Gemini.key(` ${candidate} `));
    assert.deepEqual(models.map(m => m.id), [model]);
    assert.equal(calls.length, 2);
    for (const { url, options } of calls) {
      assert(!url.includes(candidate));
      assert.equal(options.headers["x-goog-api-key"], candidate);
      assert.equal(options.redirect, "error");
    }
  }
  const count = calls.length;
  for (const invalid of [" ", "AQ.bad key", "AQ.bad\r\nX-Injected: yes", "AQ.bad\u0000key", "AQ.ключ", "x".repeat(4097)]) {
    assert.throws(() => Gemini.list(Gemini.key(invalid)), /ключ Google Gemini API/);
  }
  assert.equal(calls.length, count);
  const payload = { model, system_prompt: "system", input: [{ content: "user" }], max_output_tokens: 40, reasoning: "off" };
  assert.equal(await Gemini.generate(key, payload, "data:image/png;base64,AAAA", 2000), "Привет");
  const { url, options } = calls.at(-1);
  assert(url.startsWith(Gemini.endpoint));
  assert(!url.includes(key));
  assert.equal(options.headers["x-goog-api-key"], key);
  assert.equal(options.redirect, "error");
  const body = JSON.parse(options.body);
  assert.equal(body.systemInstruction.parts[0].text, "system");
  assert.equal(body.contents[0].parts[1].inlineData.mimeType, "image/png");
  assert.equal(body.generationConfig.thinkingConfig.thinkingBudget, 0);
  global.fetch = async () => Response.json({ error: { status: "FAILED_PRECONDITION", message: "User location is not supported" } }, { status: 400 });
  await assert.rejects(Gemini.list(key), /текущего региона/);
  console.log("Gemini API model discovery, generation, credentials and regional errors OK");
}
main().catch(error => { console.error(error); process.exitCode = 1; });
