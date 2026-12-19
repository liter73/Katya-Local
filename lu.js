const credentials = require("./credentials")("lu", "KATYA_LU_TOKEN");
const endpoint = "http://127.0.0.1:8129/v1";
const enabled = c => c.server === "lu";
function headers(token) {
  return { Authorization: "Bearer " + credentials.key(token) };
}
function options(model, topK, penalty) {
  return model?.startsWith("lu/") ? { top_k: topK, repeat_penalty: penalty } : {};
}
function check(response) {
  if ([401, 403].includes(response.status))
    throw Error("LU отклонил токен. Скопируй его из настроек Local API.");
}
module.exports = { ...credentials, endpoint, enabled, headers, options, check };
