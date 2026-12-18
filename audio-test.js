const { speech } = require("./voice");
const Opus = require("opusscript");
async function test() {
  const opus = new Opus(48000, 2, Opus.Application.VOIP);
  const audio = await speech("Привет Искра как у тебя дела сегодня");
  const frames = [];
  for await (const packet of audio.playStream)
    frames.push(Buffer.from(opus.decode(packet)));
  opus.delete();
  const q = await require("./asr").transcribe(Buffer.concat(frames));
  console.log(q);
  if (!/привет/i.test(q)) throw Error("ASR failed");
}
test();
