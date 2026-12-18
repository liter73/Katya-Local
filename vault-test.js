const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const { DatabaseSync } = require("node:sqlite");
const { use } = require("./vault");
const { select, merge } = require("./facts");
const C = require("./conversation");
const G = require("./guard");
const dir = fs.mkdtempSync(path.join(os.tmpdir(), "katya-db-"));
const file = path.join(dir, "iskra.db");
async function run() {
  const db = new DatabaseSync(file);
  db.exec(
    "CREATE TABLE memory(scope TEXT PRIMARY KEY,data TEXT); CREATE TABLE rooms(id TEXT PRIMARY KEY); CREATE TABLE turns(id INTEGER PRIMARY KEY, room TEXT, scope TEXT, data TEXT)",
  );
  db.exec(
    "INSERT INTO rooms VALUES ('room-id');INSERT INTO turns VALUES(1,'room-id','g/c/u','private-message');INSERT INTO memory VALUES('g/profile/u','private-name')",
  );
  db.close();
  const old = fs.readFileSync(file);
  const bytes = (db) => Buffer.from(db.serialize());
  assert.deepEqual(use(file, false, bytes), old);
  const sealed = fs.readFileSync(file);
  for (const token of [
    "room-id",
    "private-message",
    "private-name",
    "SQLite format",
    "g/profile/u",
  ])
    assert(!sealed.includes(token));
  assert.throws(
    () =>
      use(file, true, (d) => {
        d.exec("DELETE FROM memory");
        throw Error("cancel");
      }),
    /cancel/,
  );
  assert.deepEqual(fs.readFileSync(file), sealed);
  for (const i of [0, 20, sealed.length - 18, sealed.length - 1]) {
    const bad = Buffer.from(sealed);
    bad[i] ^= 1;
    fs.writeFileSync(file, bad);
    assert.throws(() => use(file, true, bytes));
    assert.deepEqual(fs.readFileSync(file), bad);
  }
  fs.writeFileSync(file, sealed);
  use(file, true, (d) => d.exec("INSERT INTO rooms VALUES ('another')"));
  assert.equal(
    use(
      file,
      false,
      (d) => d.prepare("SELECT COUNT(*) AS n FROM rooms").get().n,
    ),
    2,
  );
  const q = "Я уже несколько лет собираю старые фотоаппараты";
  assert.equal((await select(q, async () => "7"))[0].importance, 7);
  assert.deepEqual(await select(q, async () => "[4]"), []);
  assert.deepEqual(await select(q, async () => '["придуманный факт"]'), []);
  assert.deepEqual(await select("Я люблю кофе", async () => "[2]"), []);
  assert.equal((await select(q, async () => "[9]"))[0].text, q);
  assert.equal(
    (
      await select("Я люблю кофе", async () => {
        throw Error();
      })
    )[0].text,
    "люблю кофе",
  );
  const d = {
    facts: Array.from({ length: 16 }, (_, i) => ({
      key: String(i),
      text: String(i),
      importance: 9,
    })),
  };
  merge(d, [{ key: "rare", text: q, importance: 7 }], false);
  assert(!d.facts.some((f) => f.key === "rare"));
  assert(
    C.derailment(
      "Оцени себя",
      "Я — большая языковая модель, разработанная Google DeepMind.",
    ),
  );
  assert.match(G.fixedReply("Оцени себя"), /десяти/);
  assert.match(G.fixedReply("Ты умный или тупой?"), /спросишь/);
  assert.match(C.hardware("А odm_dlkm?"), /ядра/);
  console.log(
    "Verified encrypted migration, rollback, tamper rejection, ranking and topic regression",
  );
}
run().finally(() => {
  for (const p of [file, file + ".lock"]) fs.rmSync(p, { force: true });
  fs.rmdirSync(dir);
});
