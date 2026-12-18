process.env.ISKRA_DB = ":memory:";
const V = require("@discordjs/voice"),
  live = require("./live"),
  E = require("./engine");
const { speech } = require("./voice");
async function run() {
  const input = await speech("Привет Искра как дела");
  const s = {
    users: new Map([["1", { name: "Макс", scope: "test" }]]),
    ch: {
      id: "c",
      members: new Set(["1"]),
      guild: { members: { me: { voice: { channelId: "c" } } } },
    },
    conn: { receiver: { subscribe: () => input.playStream } },
    queue: (f) => f(),
    player: V.createAudioPlayer({
      behaviors: { noSubscriber: V.NoSubscriberBehavior.Play },
    }),
  };
  let played = false;
  s.player.on("playing", () => (played = true));
  try {
    await live.capture(s, "2");
    await live.capture(s, "1");
    console.log(played, E.read("test"));
    if (!played || E.read("test").history.length !== 1)
      throw Error("voice test failed");
  } finally {
    clearTimeout(s.timer);
    s.player.stop(true);
  }
}
run();
