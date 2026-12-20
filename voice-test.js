process.env.KATYA_DB = ":memory:";
const assert = require("node:assert/strict");
const {Readable} = require("node:stream");
const {queue} = require("./bot");
const E = require("./engine"), asr = require("./asr");
const live = require("./live");
const Opus = require("opusscript");
async function run() {
  assert.equal(live.pause({pause:750}),500);
  assert.equal(live.pause({pause:750,voiceRevision:1}),750);
  assert.equal(live.pause({pause:950}),950);
  assert.equal(live.classify("Катя, стоп!"),"namedStop");
  assert.equal(live.classify("стоп кадр"),"talk");
  assert.equal(live.classify("катя какой сегодня день"),"address");
  const sequence = [];
  const enqueue = (n,v=false)=>queue(()=>sequence.push(n),v);
  Object.assign(E.cfg,{queue:10,interrupt:true,seconds:10});
  await Promise.all([enqueue(0),enqueue(3),enqueue(1,true),enqueue(2,true),enqueue(4,true)]);
  assert.deepEqual(sequence,[0,1,2,3,4]);
  let stops=0, phrase="", jobs=0;
  const opus = new Opus(48000,2,Opus.Application.VOIP);
  const packet=Buffer.from(opus.encode(Buffer.alloc(3840),960));
  opus.delete();
  const s={
    ch:{id:"c",guild:{members:{me:{voice:{channelId:"c"}}}},members:new Set(["u","v"])},
    users:new Map([["u",{}],["v",{}]]),
    conn:{receiver:{subscribe:()=>Readable.from([packet])}},
    playing:{},speaker:"u",player:{stop:()=>stops++},
    queue:async (fn,priority)=>{assert.equal(priority,true);jobs++;return "";}
  };
  asr.transcribe=async()=>phrase;
  for (phrase of ["","угу","шум","привет","стоп кадр","кто там","а"]) await live.capture(s,"u");
  assert.equal(stops,0);
  assert.equal(jobs,0);
  phrase="стоп";
  await live.capture(s,"v");
  assert.equal(stops,0);
  phrase="катя стоп";
  await live.capture(s,"u");
  assert.equal(stops,1);
  E.cfg.interrupt=false;
  await live.capture(s,"u");
  assert.equal(stops,1);
  E.cfg.interrupt=true;
  asr.transcribe=async()=>{s.playing={};return "катя стоп"};
  await live.capture(s,"u");
  assert.equal(stops,1);
  asr.transcribe=async()=>"катя ещё один вопрос";
  await live.capture(s,"u");
  clearTimeout(s.timer);
  assert.equal(jobs,1);
  assert.equal(stops,1);
  console.log("Voice priority, noise, stop and playback isolation OK");
}
run().catch(e=>{console.error(e);process.exitCode=1});
