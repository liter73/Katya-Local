const D = require("discord.js"),
  P = D.PermissionFlagsBits;
// permission, description, required arguments
const specs = {
  ban: ["BanMembers", "Забанить участника", "user reason"],
  unban: ["BanMembers", "Снять бан по ID", "id reason"],
  kick: ["KickMembers", "Исключить участника", "user reason"],
  timeout: [
    "ModerateMembers",
    "Тайм-аут в минутах, 0 снимает",
    "user minutes reason",
  ],
  nick: ["ManageNicknames", "Изменить ник", "user name"],
  grant: ["ManageRoles", "Выдать роль ниже своей", "user role"],
  revoke: ["ManageRoles", "Снять роль ниже своей", "user role"],
  role: ["ManageRoles", "Создать роль без прав", "name"],
  mute: ["MuteMembers", "Включить серверный мут", "user"],
  unmute: ["MuteMembers", "Снять серверный мут", "user"],
  disconnect: ["MoveMembers", "Отключить от голосового канала", "user"],
  move: ["MoveMembers", "Переместить в голосовой канал", "user channel"],
  purge: [
    "ManageMessages",
    "Удалить последние незакреплённые сообщения до 14 дней",
    "count reason",
  ],
  slow: [
    "ManageChannels",
    "Медленный режим в секундах, 0 отключает",
    "seconds",
  ],
  topic: ["ManageChannels", "Изменить тему канала", "text"],
  rename: ["ManageChannels", "Переименовать текущий канал", "name"],
  create: [
    "ManageChannels",
    "Создать текстовый канал в этой категории",
    "name",
  ],
  vocal: ["ManageChannels", "Создать голосовой канал в этой категории", "name"],
  pin: ["PinMessages", "Закрепить сообщение по ID", "id"],
  unpin: ["PinMessages", "Открепить сообщение по ID", "id"],
  audit: ["ViewAuditLog", "Пять последних событий журнала", ""],
  server: ["ManageGuild", "Сводка сервера", ""],
};
const cmd = new D.SlashCommandBuilder()
  .setName("admin")
  .setDescription("Управление сервером")
  .setDMPermission(false);
for (const [key, [perm, title, args]] of Object.entries(specs))
  cmd.addSubcommand((c) => {
    c.setName(key).setDescription(title);
    for (const arg of args.split(" ").filter(Boolean)) {
      const base = (o) => o.setName(arg).setDescription(arg).setRequired(true);
      if (arg === "user") c.addUserOption(base);
      else if (arg === "role") c.addRoleOption(base);
      else if (arg === "channel")
        c.addChannelOption((o) =>
          base(o).addChannelTypes(D.ChannelType.GuildVoice),
        );
      else if (["count", "minutes", "seconds"].includes(arg))
        c.addIntegerOption((o) =>
          base(o)
            .setMinValue(arg === "count" ? 1 : 0)
            .setMaxValue({ count: 100, minutes: 40319, seconds: 21600 }[arg]),
        );
      else
        c.addStringOption((o) =>
          base(o).setMaxLength(arg === "name" ? 32 : arg === "id" ? 20 : 300),
        );
    }
    if (["kick", "ban", "purge"].includes(key))
      c.addBooleanOption((o) =>
        o
          .setName("confirm")
          .setDescription("Подтверждаю действие")
          .setRequired(true),
      );
    return c;
  });
const channelOps = ["purge", "slow", "topic", "rename", "pin", "unpin"];
function above(actor, target) {
  return (
    target.id !== actor.guild.ownerId &&
    actor.id !== target.id &&
    (actor.id === actor.guild.ownerId ||
      actor.roles.highest.comparePositionTo(target.roles.highest) > 0)
  );
}
async function admin(i) {
  const g = i.guild,
    o = i.options,
    k = o.getSubcommand(),
    ch = i.channel;
  if (!g || !Object.hasOwn(specs, k)) return "Только на сервере.";
  const [p, , args] = specs[k],
    actor = await g.members.fetch({ user: i.user.id, force: true }),
    me = g.members.me;
  const denied =
    "Недостаточно прав у тебя или у Кати. Проверь также порядок ролей.";
  const allowed = (member, channel, perm = p) =>
    (channel ? channel.permissionsFor(member) : member.permissions)?.has(
      P[perm],
    );
  const local = channelOps.includes(k);
  if (!me || !actor) return denied;
  if (local && (!ch || ch.isThread())) return "Используй основной канал.";
  if (
    ![actor, me].every(
      (m) =>
        allowed(m, local ? ch : null) &&
        (!local || allowed(m, ch, "ViewChannel")),
    )
  )
    return denied;
  const reason = actor.id + " / " + (o.getString("reason") || k),
    name = o.getString("name"),
    id = o.getString("id");
  if (id && !/^\d{17,20}$/.test(id)) return "Нужен числовой ID.";
  if (["kick", "ban", "purge"].includes(k) && !o.getBoolean("confirm"))
    return "Действие отменено.";
  let target;
  if (args.includes("user")) {
    target = await g.members.fetch({ user: o.getUser("user").id, force: true });
    if (target.id === me.id || ![actor, me].every((m) => above(m, target)))
      return denied;
  }
  if (["mute", "unmute", "disconnect", "move"].includes(k)) {
    const src = target.voice.channel,
      dest = o.getChannel("channel");
    if (
      !src ||
      ![actor, me].every(
        (m) =>
          allowed(m, src) &&
          allowed(m, src, "ViewChannel") &&
          (!dest ||
            (allowed(m, dest) &&
              allowed(m, dest, "Connect") &&
              allowed(m, dest, "ViewChannel"))),
      )
    )
      return denied;
  }
  switch (k) {
    case "server":
      return [
        g.name,
        g.memberCount + " участников",
        g.channels.cache.size + " каналов",
        g.roles.cache.size + " ролей",
      ].join(" • ");
    case "audit":
      return (
        (await g.fetchAuditLogs({ limit: 5 })).entries
          .map((x) =>
            [D.AuditLogEvent[x.action], x.executorId, x.targetId].join(" • "),
          )
          .join("\n") || "Журнал пуст."
      );
    case "ban":
      await target.ban({ reason });
      break;
    case "unban":
      await g.members.unban(id, reason);
      break;
    case "kick":
      await target.kick(reason);
      break;
    case "timeout":
      if (!target.moderatable) return denied;
      await target.timeout(o.getInteger("minutes") * 60000 || null, reason);
      break;
    case "nick":
      await target.setNickname(name, reason);
      break;
    case "grant":
    case "revoke": {
      const role = await g.roles.fetch(o.getRole("role").id, { force: true });
      if (
        !role?.editable ||
        role.managed ||
        role.id === g.id ||
        (actor.id !== g.ownerId &&
          (actor.roles.highest.comparePositionTo(role) <= 0 ||
            !actor.permissions.has(role.permissions)))
      )
        return denied;
      await target.roles[k === "grant" ? "add" : "remove"](role, reason);
      break;
    }
    case "role":
      await g.roles.create({ name, permissions: [], reason });
      break;
    case "disconnect":
      await target.voice.disconnect(reason);
      break;
    case "move":
      await target.voice.setChannel(o.getChannel("channel"), reason);
      break;
    case "mute":
    case "unmute":
      await target.voice.setMute(k === "mute", reason);
      break;
    case "purge": {
      if (![actor, me].every((m) => allowed(m, ch, "ReadMessageHistory")))
        return denied;
      const list = (
        await ch.messages.fetch({ limit: o.getInteger("count") })
      ).filter((m) => !m.pinned && m.deletable);
      if (!list.size) return "Нет подходящих сообщений.";
      const gone = await ch.bulkDelete(list, true, reason);
      return "Удалено: " + gone.size;
    }
    case "slow":
      await ch.setRateLimitPerUser(o.getInteger("seconds"), reason);
      break;
    case "topic":
      await ch.setTopic(o.getString("text"), reason);
      break;
    case "rename":
      await ch.setName(name, reason);
      break;
    case "create":
    case "vocal":
      if (
        ch.parent?.type === D.ChannelType.GuildCategory &&
        ![actor, me].every((m) => allowed(m, ch.parent))
      )
        return denied;
      await g.channels.create({
        name,
        type: k === "vocal" ? 2 : 0,
        parent: ch.parent?.type === 4 ? ch.parentId : null,
        reason,
      });
      break;
    case "pin":
    case "unpin":
      if (![actor, me].every((m) => allowed(m, ch, "ReadMessageHistory")))
        return denied;
      await (await ch.messages.fetch(id))[k](reason);
      break;
  }
  return "Выполнено: " + k;
}
module.exports = { admin, above, command: cmd.toJSON(), specs };
