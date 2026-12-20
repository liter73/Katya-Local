const dir = "sherpa-onnx-zipformer-ru-int8-2025-04-20/";
let model;
async function init() {
  if (!model) {
    const transducer = {
      encoder: dir + "encoder.int8.onnx",
      decoder: dir + "decoder.onnx",
      joiner: dir + "joiner.int8.onnx",
    };
    for (const f of [...Object.values(transducer), dir + "tokens.txt"])
      require("fs").accessSync(f);
    model = require("sherpa-onnx-node").OfflineRecognizer.createAsync({
      featConfig: { sampleRate: 16000, featureDim: 80 },
      modelConfig: {
        transducer,
        tokens: dir + "tokens.txt",
        numThreads: require("./tuning").speechThreads(require("./engine").cfg, require("node:os").availableParallelism()),
        provider: "cpu",
        debug: 0,
      },
      decodingMethod: "greedy_search",
    });
  }
  return model;
}
async function transcribe(pcm) {
  if (pcm.length < 48000) return "";
  // Give the recognizer 80 ms of silence before the first Discord packet.
  const lead = 3840;
  const samples = new Float32Array(pcm.length / 4 + lead);
  let energy = 0;
  for (let i = 0; i < pcm.length / 4; i++) {
    const x = (pcm.readInt16LE(4 * i) + pcm.readInt16LE(4 * i + 2)) / 65536;
    samples[i + lead] = x;
    energy += x * x;
  }
  if (energy / (samples.length - lead) < 0.000002) return "";
  const r = await init(),
    stream = r.createStream();
  stream.acceptWaveform({
    sampleRate: 16000,
    samples: new (require("sherpa-onnx-node").LinearResampler)(
      48000,
      16000,
    ).flush(samples),
  });
  const result = await r.decodeAsync(stream);
  return (result || r.getResult(stream)).text.trim();
}
module.exports = { init, transcribe };
