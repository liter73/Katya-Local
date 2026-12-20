process.env.KATYA_DB = ":memory:";
const assert = require("node:assert/strict");
const E = require("./engine");
const { commands, scope, queue, chunks, action } = require("./bot");
async function test() {
  assert.equal(new Set(commands.map((c) => c.name)).size, 19);
  const { admin, above, specs } = require("./admin");
  assert.equal(Object.keys(specs).length, 22);
  const actor = {
    id: "a",
    permissions: { has: () => false },
    guild: { ownerId: "owner" },
    roles: { highest: { comparePositionTo: (x) => 3 - x } },
  };
  assert.equal(above(actor, { id: "owner" }), false);
  assert.equal(above(actor, { id: "b", roles: { highest: 3 } }), false);
  assert.equal(above(actor, { id: "b", roles: { highest: 2 } }), true);
  for (const key of Object.keys(specs)) {
    const refusal = await admin({
      guild: { members: { fetch: async () => actor } },
      user: actor,
      channel: {
        isThread: () => false,
        permissionsFor: () => actor.permissions,
      },
      options: { getSubcommand: () => key },
    });
    assert.match(refusal, /Недостаточно/);
  }
  const user = { id: "a" };
  const i = {
    guildId: "g",
    channelId: "c",
    user,
    options: { getString: () => "зелёный" },
  };
  const s = scope(i, user);
  const run = (commandName) => action({ ...i, commandName });
  await run("remember");
  assert.deepEqual(E.read(s).notes, ["зелёный"]);
  for (const other of ["g/c/b", "dm/c/a", "g/d/a"])
    assert.deepEqual(E.read(other).notes, []);
  assert.equal(E.room("c", true), true);
  assert.equal(E.room("c", true), false);
  const a = [];
  await chunks("🧊".repeat(2200), (t) => a.push(t));
  assert.ok(a.every((t) => t.length <= 2000));
  assert.equal(a.join(""), "🧊".repeat(2200));
  await assert.rejects(
    queue(async () => {
      throw Error("test");
    }),
  );
  assert.equal(await queue(() => 1), 1);
  E.save(s, { ...E.read(s), history: [["a", "b"]] });
  await run("reset");
  assert.deepEqual(E.read(s), { history: [], notes: ["зелёный"] });
  await run("forget");
  assert.deepEqual(E.read(s), { history: [], notes: [] });
  E.record("g/c/a", "Макс", "лалала", "ок");
  assert.equal(E.recent("g/c/b")[0].name, "Макс");
  assert.equal(E.recent("g/x/a").length, 0);
  assert.equal(E.recent("dm/c/a").length, 0);
  E.forget("g/c/a");
  assert.equal(E.recent("g/c/b").length, 0);
  assert.equal(E.profile("g/c/a"), E.profile("g/d/a"));
  assert.notEqual(E.profile("g/c/a"), E.profile("g/c/b"));
  const live = require("./live");
  let stopped = 0;
  const room = {
    users: new Map([["second", {}]]),
    speaker: "first", playing: {},
    player: { stop: () => stopped++ },
    ch: {
      id: "r",
      guild: { members: { me: { voice: { channelId: "r" } } } },
      members: new Set(["second"]),
    },
    conn: {
      receiver: { subscribe: () => require("stream").Readable.from([]) },
    },
  };
  await live.capture(room, "stranger");
  assert.equal(stopped, 0);
  await live.capture(room, "second");
  assert.equal(stopped, 0, "An empty microphone stream must not interrupt playback");
  console.log("OK");
}
test().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
