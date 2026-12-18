const Facts = require("./facts");
// Read the bot's SQLite file only on demand. Never send full database dumps to WebView.
const fs = require("node:fs");
const { DatabaseSync } = require("node:sqlite");
const { createHash } = require("node:crypto");
const G = require("./guard");
const version = (data) => createHash("sha256").update(data).digest("hex");
function archive(
  query = {},
  remove = null,
  file = fs.existsSync("iskra.db") ? "iskra.db" : "katya.db",
) {
  const size = 8;
  const empty = { rows: [], page: 0, total: 0, pages: 1 };
  if (!fs.existsSync(file)) return empty;
  const db = new DatabaseSync(file, { readOnly: !remove });
  try {
    db.exec("PRAGMA busy_timeout=1000");
    const table = (t) =>
      db
        .prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name=?")
        .get(t);
    if (!table("memory")) return empty;
    const hasTurns = !!table("turns");
    if (remove) {
      db.exec("PRAGMA secure_delete=ON; BEGIN IMMEDIATE");
      const { scope, rev, field, index } = remove;
      const raw = db
        .prepare("SELECT data FROM memory WHERE scope=?")
        .get(scope)?.data;
      if (!raw || version(raw) !== rev)
        throw Error("Запись изменилась. Обнови список.");
      const d = JSON.parse(raw);
      if (field === "fact" && Number.isInteger(index) && d.facts?.[index]) {
        if (remove.value !== undefined)
          d.facts[index] = Facts.edit(d.facts[index], remove.value);
        else d.facts.splice(index, 1);
      } else if (
        field === "note" &&
        remove.value !== undefined &&
        Number.isInteger(index) &&
        d.notes[index] != null
      ) {
        if (!Facts.valid(remove.value))
          throw Error("Проверь текст заметки (до 100 знаков).");
        d.notes[index] = G.clean(remove.value);
      } else if (field === "name") {
        delete d.givenName;
        d.hideOldName = true;
      } else if (
        field === "note" &&
        Number.isInteger(index) &&
        index >= 0 &&
        index < d.notes.length
      )
        d.notes.splice(index, 1);
      else if (field === "history") {
        d.history = [];
        if (hasTurns) db.prepare("DELETE FROM turns WHERE scope=?").run(scope);
      } else throw Error("Выбери запись ещё раз.");
      if (
        !d.history.length &&
        !d.notes.length &&
        !d.givenName &&
        !d.facts?.length &&
        !d.optOut
      )
        db.prepare("DELETE FROM memory WHERE scope=?").run(scope);
      else
        db.prepare("UPDATE memory SET data=? WHERE scope=?").run(
          JSON.stringify(d),
          scope,
        );
      db.exec("COMMIT");
    }
    const term = String(query.text || "")
      .slice(0, 120)
      .trim()
      .toLowerCase();
    const type = query.type;
    const page = Math.max(0, Math.floor(+query.page || 0));
    const rows = [];
    let total = 0;
    db.exec("BEGIN");
    const sql = hasTurns
      ? "SELECT m.scope,m.data,t.data last FROM memory m LEFT JOIN (SELECT scope,MAX(id) latest FROM turns GROUP BY scope) x ON x.scope=m.scope LEFT JOIN turns t ON t.id=x.latest ORDER BY x.latest DESC,m.rowid DESC"
      : "SELECT scope,data FROM memory ORDER BY rowid DESC";
    for (const row of db.prepare(sql).iterate()) {
      const [server, channel, user] = row.scope.split("/");
      const profile = channel === "profile";
      const d = JSON.parse(row.data),
        last = JSON.parse(row.last || "{}");
      if (
        !d.history.length &&
        !d.notes.length &&
        !d.givenName &&
        !d.facts?.length
      )
        continue;
      if (
        (type === "facts" && !d.facts?.length) ||
        (type === "dm" && server !== "dm") ||
        (type === "profile" && !profile) ||
        (type === "notes" && !d.notes.length) ||
        (type === "history" && !d.history.length) ||
        (type === "guild" && (profile || server === "dm"))
      )
        continue;
      if (
        term &&
        ![
          row.scope,
          last.name,
          d.givenName,
          ...(d.facts || []).map((f) => f.text),
          ...d.notes,
          ...d.history.flat(),
        ].some((v) =>
          String(v || "")
            .toLowerCase()
            .includes(term),
        )
      )
        continue;
      const n = total++;
      if (n < page * size || n >= (page + 1) * size) continue;
      rows.push({
        scope: row.scope,
        rev: version(row.data),
        server,
        channel,
        user,
        profile,
        nick: last.name || "",
        at: last.at || 0,
        name: d.givenName || "",
        facts: d.facts || [],
        notes: d.notes.map((text) => ({ text, excluded: !G.safeNote(text) })),
        history: d.history
          .map(([q, a]) => ({
            q,
            a,
            excluded: !G.safeNote(q) || !G.safeNote(a),
          }))
          .reverse(),
      });
    }
    db.exec("COMMIT");
    const pages = Math.max(1, Math.ceil(total / size));
    if (page >= pages)
      return archive({ ...query, page: pages - 1 }, null, file);
    return { rows, total, page, pages };
  } finally {
    db.close();
  }
}
module.exports = { archive };
