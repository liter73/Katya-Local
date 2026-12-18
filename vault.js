// The only on-disk SQLite handle is an empty cross-process lock. All
// application tables and temporary SQLite work live in memory.
const fs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const { execFileSync } = require("node:child_process");
const { DatabaseSync } = require("node:sqlite");
const magic = Buffer.from("KATYADB1");
const sqlite = Buffer.from("SQLite format 3\0");
const filename = () => (fs.existsSync("iskra.db") ? "iskra.db" : "katya.db");
let cached;
function dpapi(bytes, protect) {
  const cmd = [
    "$ErrorActionPreference='Stop'",
    "Add-Type -AssemblyName System.Security",
    "$b=[Convert]::FromBase64String([Console]::In.ReadToEnd())",
    "$r=[Security.Cryptography.ProtectedData]::" +
      (protect ? "Protect" : "Unprotect") +
      "($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser)",
    "[Console]::Write([Convert]::ToBase64String($r))",
  ].join(";");
  try {
    const out = execFileSync(
      path.join(
        process.env.SystemRoot,
        "System32/WindowsPowerShell/v1.0/powershell.exe",
      ),
      ["-NoProfile", "-NonInteractive", "-Command", cmd],
      {
        input: bytes.toString("base64"),
        encoding: "ascii",
        windowsHide: true,
        timeout: 15000,
        stdio: ["pipe", "pipe", "ignore"],
      },
    );
    const result = Buffer.from(out, "base64");
    if (protect ? !result.length || result.length > 4096 : result.length !== 32)
      throw Error();
    return result;
  } catch {
    throw Error(
      "Не удалось открыть ключ памяти. Проверь профиль Windows и доступ к DPAPI.",
    );
  }
}
function createKey() {
  const key = crypto.randomBytes(32);
  const wrapped = dpapi(key, true);
  if (!dpapi(wrapped, false).equals(key)) throw Error("Ошибка проверки ключа.");
  return (cached = { key, wrapped });
}
function seal(data, { key, wrapped }) {
  const size = Buffer.alloc(2);
  size.writeUInt16LE(wrapped.length);
  const iv = crypto.randomBytes(12);
  const header = Buffer.concat([magic, size, wrapped, iv]);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  cipher.setAAD(header);
  return Buffer.concat([
    header,
    cipher.update(data),
    cipher.final(),
    cipher.getAuthTag(),
  ]);
}
function unlock(raw) {
  const end = 10 + raw.readUInt16LE(8);
  if (end <= 10 || end > 4106 || raw.length < end + 28)
    throw Error("Повреждён заголовок памяти.");
  const wrapped = raw.subarray(10, end);
  if (!cached?.wrapped.equals(wrapped))
    cached = { wrapped: Buffer.from(wrapped), key: dpapi(wrapped, false) };
  const decipher = crypto.createDecipheriv(
    "aes-256-gcm",
    cached.key,
    raw.subarray(end, end + 12),
  );
  decipher.setAAD(raw.subarray(0, end + 12));
  decipher.setAuthTag(raw.subarray(-16));
  try {
    return Buffer.concat([
      decipher.update(raw.subarray(end + 12, -16)),
      decipher.final(),
    ]);
  } catch {
    throw Error(
      "Проверка целостности памяти не пройдена. Файл сохранён без изменений.",
    );
  }
}
function replace(file, data, keys, original) {
  const tmp = file + "." + crypto.randomUUID() + ".tmp";
  const fd = fs.openSync(tmp, "wx", 0o600);
  try {
    try {
      fs.writeFileSync(fd, seal(data, keys));
      fs.fsyncSync(fd);
    } finally {
      fs.closeSync(fd);
    }
    if (!unlock(fs.readFileSync(tmp)).equals(data))
      throw Error("Ошибка проверки записи.");
    if (original && !fs.readFileSync(file).equals(original))
      throw Error("Файл памяти изменён извне.");
    fs.renameSync(tmp, file);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}
function use(file, write, fn) {
  const lock = new DatabaseSync(file + ".lock");
  const db = new DatabaseSync(":memory:");
  try {
    lock.exec("PRAGMA busy_timeout=10000; BEGIN IMMEDIATE");
    if (["-wal", "-shm", "-journal"].some((s) => fs.existsSync(file + s)))
      throw Error(
        "Заверши работу старого клиента и восстанови журнал SQLite перед переносом.",
      );
    const raw = fs.existsSync(file) ? fs.readFileSync(file) : null;
    const legacy = raw?.subarray(0, sqlite.length).equals(sqlite);
    db.exec("PRAGMA temp_store=MEMORY; PRAGMA trusted_schema=OFF");
    if (raw) {
      if (!legacy && !raw.subarray(0, magic.length).equals(magic))
        throw Error("Неизвестный формат базы. Файл оставлен без изменений.");
      const plain = legacy ? raw : unlock(raw);
      if (plain.length < 512 || plain[18] !== 1 || plain[19] !== 1)
        throw Error("Требуется целая база SQLite в обычном режиме журнала.");
      db.deserialize(plain);
      if (
        legacy &&
        db.prepare("PRAGMA integrity_check").get().integrity_check !== "ok"
      )
        throw Error("Не удалось проверить старую базу.");
    }
    const keys = legacy || !raw ? createKey() : cached;
    if (legacy) replace(file, raw, keys, raw);
    if (!write) db.exec("PRAGMA query_only=ON");
    const result = fn(db);
    if (write) {
      if (db.isTransaction || result?.then)
        throw Error("Незавершённая операция с памятью.");
      replace(file, Buffer.from(db.serialize()), keys);
    }
    return result;
  } finally {
    db.close();
    lock.close();
  }
}
function migrate() {
  const file = filename();
  if (fs.existsSync(file)) use(file, false, () => {});
}
module.exports = { use, filename, migrate };
