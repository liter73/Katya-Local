const fs = require("node:fs");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
module.exports = function credentials(name, variable) {
  const file = () => path.join(process.env.LOCALAPPDATA, "KatyaLocal", ...(process.env.KATYA_CHECK ? ["check"] : []), name + ".secret");
  function validKey(value) {
    const key = String(value || "").trim();
    // The key is opaque; the provider verifies it. Reject unsafe HTTP header input locally.
    if (!/^[!-~]{1,4096}$/.test(key)) throw Error(name === "gemini" ? "Вставь ключ Google Gemini API из Google AI Studio." : "Вставь токен Local API из LU.");
    return key;
  }
  function dpapi(value, protect) {
    const command = `$ErrorActionPreference='Stop'; Add-Type -AssemblyName System.Security; $b=[Convert]::FromBase64String([Console]::In.ReadToEnd()); $r=[Security.Cryptography.ProtectedData]::${protect ? "Protect" : "Unprotect"}($b,$null,[Security.Cryptography.DataProtectionScope]::CurrentUser); [Console]::Write([Convert]::ToBase64String($r))`;
    try {
      return Buffer.from(execFileSync(path.join(process.env.SystemRoot, "System32/WindowsPowerShell/v1.0/powershell.exe"), ["-NoProfile", "-NonInteractive", "-Command", command], {
        input: value.toString("base64"), encoding: "ascii", windowsHide: true, timeout: 15000, stdio: ["pipe", "pipe", "ignore"],
      }), "base64");
    } catch {
      throw Error("Не удалось открыть или сохранить ключ " + name + " в Windows DPAPI.");
    }
  }
  function saved() { return !!process.env[variable] || fs.existsSync(file()); }
  function key(value) {
    if (value) return validKey(value);
    if (process.env[variable]) return validKey(process.env[variable]);
    return validKey(fs.existsSync(file()) ? dpapi(fs.readFileSync(file()), false).toString("utf8") : "");
  }
  function save(value) {
    if (!value) return;
    const target = file();
    fs.mkdirSync(path.dirname(target), { recursive: true });
    const tmp = target + "." + require("node:crypto").randomUUID() + ".tmp";
    try {
      fs.writeFileSync(tmp, dpapi(Buffer.from(validKey(value)), true), { flag: "wx" });
      fs.renameSync(tmp, target);
    } finally { if (fs.existsSync(tmp)) fs.unlinkSync(tmp); }
  }
  function erase() { if (fs.existsSync(file())) fs.unlinkSync(file()); }
  return { saved, key, save, erase };
};
