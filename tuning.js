// Used by both the WebView preview and the running bot.
function tune(params, context, mode = "balanced") {
  const tier = !params ? "Размер неизвестен" : params <= 2 ? "До 2B" :
    params <= 4 ? "До 4B" : params < 12 ? "Средняя" : params < 30 ? "Крупная" : "30B+";
  const rank = !params ? 1 : params <= 2 ? 0 : params <= 4 ? 1 : params < 12 ? 2 : params < 30 ? 3 : 4;
  const factor = mode === "fast" ? 0.65 : mode === "detail" ? 1.4 : 1;
  const budget = (base, share, min) => Math.max(min, Math.floor(Math.min(base * factor, context * share)));
  const cap = [512, 768, 1024, 1536, 2048][rank];
  return { tier, settings: {
    temp: [0.55, 0.62, 0.7, 0.76, 0.78][rank],
    deepTemp: rank < 2 ? 0.45 : 0.55,
    webTemp: 0.2,
    topP: rank < 2 ? 0.9 : 0.94,
    topK: [16, 20, 32, 40, 48][rank],
    penalty: 1.05,
    brief: budget(80 + rank * 20, 1/6, 48),
    length: budget(cap, 0.32, 64),
    long: budget(cap * 2.5, 0.48, 64),
    spoken: budget(56 + rank * 12, 0.12, 20),
    history: Math.min(24, budget(4 + rank * 4, 1/384, 2)),
  }};
}
// Runtime metadata wins over estimates. No conversation or probe is sent on selection.
function tokens(n) {
  return Number.isSafeInteger(+n) && +n >= 512 ? +n : 0;
}
function describe(m, native = true) {
  const instance = m.loaded_instances?.[0];
  const id = native ? m.key : m.id;
  const source = [m.params_string, id].filter(Boolean).join(' ');
  const count = /(?:^|[-/:_ .])(\d+(?:\.\d+)?)\s*([bm])(?=$|[-/:_ .])/i.exec(source);
  const params = Number(m.parameter_count) > 0 ? m.parameter_count / 1e9 :
    count ? +count[1] / (count[2].toLowerCase() === "m" ? 1000 : 1) : 0;
  const max = tokens(m.max_context_length || m.context_length);
  const active = tokens(instance?.config?.context_length);
  const target = Math.min(max || Infinity, native ? 8192 : 4096);
  const options = m.capabilities?.reasoning?.allowed_options || [];
  const context = active || target;
  const { tier, settings } = tune(params, context);
  return {
    tier,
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
if (typeof module !== "undefined") module.exports = { tune, describe, loadPlans };
