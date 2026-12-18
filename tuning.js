// Runtime metadata wins over estimates. No conversation or probe is sent on selection.
function tokens(n) {
  return Number.isSafeInteger(+n) && +n >= 512 ? +n : 0;
}
function describe(m, native = true) {
  const instance = m.loaded_instances?.[0];
  const id = native ? m.key : m.id;
  const count =
    /(\d+(?:\.\d+)?)\s*B\b/i.exec(m.params_string || "") ||
    /(?:^|[-/:_])(\d+(?:\.\d+)?)b(?=$|[-/:_])/i.exec(id);
  const params = Number(count?.[1]) || 0;
  const max = tokens(m.max_context_length || m.context_length);
  const active = tokens(instance?.config?.context_length);
  const target = Math.min(max || Infinity, native ? 8192 : 4096);
  const options = m.capabilities?.reasoning?.allowed_options || [];
  const context = active || target;
  const compact = context <= 2048 || (params > 0 && params <= 4);
  const large = !compact && params >= 12;
  const settings = {
    temp: compact ? 0.62 : large ? 0.78 : 0.7,
    deepTemp: compact ? 0.45 : 0.55,
    webTemp: 0.2,
    topP: compact ? 0.9 : 0.94,
    topK: compact ? 20 : 40,
    penalty: 1.05,
    brief: Math.min(compact ? 104 : 144, Math.floor(context / 6)),
    length: Math.min(large ? 1536 : 960, Math.floor(context * 0.32)),
    long: Math.min(large ? 4096 : 2560, Math.floor(context * 0.48)),
    spoken: compact ? 72 : 96,
    history: Math.max(2, Math.min(compact ? 6 : 12, Math.floor(context / 640))),
  };
  return {
    id,
    name: m.display_name || id,
    loaded: !!instance,
    active,
    max,
    target,
    params,
    off: options.includes("off"),
    on: options.includes("on"),
    settings,
  };
}
function loadPlans(info, cfg) {
  const goal = Math.min(
    info.max || Infinity,
    tokens(cfg.context) || info.target,
  );
  const sizes = cfg.context
    ? [goal]
    : [goal, Math.min(goal, 4096), Math.min(goal, 2048)];
  return [...new Set(sizes)].map((size) => [
    "load",
    info.id,
    "--context-length",
    String(size),
    "--parallel",
    "1",
    ...(cfg.gpu ? ["--gpu", cfg.gpu] : []),
    "-y",
  ]);
}
module.exports = { describe, loadPlans };
