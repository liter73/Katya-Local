const LU = require("./lu");
const B = require("./boundary");
const T = require("./tuning");

async function setup() {
  const token = require("node:fs").readFileSync(0, "utf8").trim();
  const r = await fetch(LU.endpoint + "/models", {
    headers: LU.headers(token), redirect: "error", signal: AbortSignal.timeout(10000),
  });
  LU.check(r);
  if (!r.ok) throw Error("LU HTTP " + r.status);
  const models = (await B.json(r)).data.map(m => {
    const info = T.describe(m, false);
    return {
      server: "lu", endpoint: LU.endpoint, native: false, model: B.modelId(info.id),
      context: info.target, autoTune: true, mode: "balanced", ...info.settings,
    };
  });
  if (models.length) LU.save(token);
  console.log(JSON.stringify(models));
}
setup().catch(e => { console.error(e.message); process.exitCode = 1; });
