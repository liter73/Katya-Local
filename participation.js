const G = require("./guard");
// Ambient text lives only in this process, scoped to one Discord channel.
class Participation {
  constructor({
    engine,
    enqueue,
    respond,
    report,
    wait = 1300,
    now = Date.now,
  }) {
    Object.assign(this, { engine, enqueue, respond, report, wait, now });
    this.rooms = new Map();
  }
  reset(id) {
    const r = this.rooms.get(id);
    if (r) {
      clearTimeout(r.timer);
      clearTimeout(r.expiry);
      this.rooms.delete(id);
    }
  }
  valid(r) {
    return this.rooms.get(r.id) === r && this.engine.room(r.id);
  }
  add(m, q, direct, elsewhere) {
    if (G.suspicious(q) || G.draft(q)) return;
    const id = m.channelId;
    if (!this.engine.room(id)) return;
    const r = this.rooms.get(id) || { id, items: [], last: 0, version: 0 };
    this.rooms.set(id, r);
    clearTimeout(r.expiry);
    r.expiry = setTimeout(() => this.reset(id), 90000);
    r.expiry.unref();
    if (direct) {
      this.reset(id);
      return this.context(r);
    }
    const time = this.now();
    r.items = r.items.filter((x) => time - x.time < 90000).slice(-9);
    const candidate =
      !elsewhere &&
      !!q &&
      !/^(?:[!/.]\S|https?:\/\/\S+$|<a?:\w+:\d+>$)/iu.test(q) &&
      /[\p{L}\p{N}]/u.test(q);
    if (!q) return;
    if (this.engine.cfg.memory === false && !candidate) return;
    r.items.push({
      m,
      name: G.displayName(m.member?.displayName || m.author.displayName),
      q,
      time,
      pending: candidate,
    });
    r.version++;
    if (!r.first && candidate) r.first = time;
    this.schedule(r);
  }
  context(r, omit) {
    if (this.engine.cfg.memory === false) return "";
    return r.items
      .filter((x) => x !== omit && this.now() - x.time < 90000)
      .slice(-5)
      .map(
        (x) =>
          x.name.slice(0, 32) + ": " + x.q.replace(/\s+/g, " ").slice(0, 170),
      )
      .join("\n");
  }
  schedule(r) {
    if (r.busy || !r.first || !this.valid(r)) return;
    clearTimeout(r.timer);
    r.timer = setTimeout(
      () => this.flush(r),
      Math.min(this.wait, Math.max(0, 4500 - (this.now() - r.first))),
    );
  }
  async flush(r) {
    clearTimeout(r.timer);
    if (r.busy || !this.valid(r)) return;
    const batch = r.items
      .filter((x) => x.pending && this.now() - x.time < 20000)
      .slice(-6);
    r.first = 0;
    for (const x of r.items) x.pending = false;
    if (!batch.length) return;
    const v = r.version;
    let chosen = false;
    const fresh = () =>
      this.valid(r) &&
      r.version === v &&
      this.now() - batch.at(-1).time < 25000;
    r.busy = true;
    try {
      await this.enqueue(async () => {
        if (!fresh()) return;
        const scope = r.id;
        const past =
          this.engine.cfg.memory === false
            ? []
            : this.engine
                .recent([batch[0].m.guildId, scope, ""].join("/"))
                .filter(
                  (t) =>
                    this.now() - t.at < 90000 &&
                    G.safeNote(t.said) &&
                    G.safeNote(t.reply),
                )
                .slice(-2);
        const previous = past
          .map(
            (t) =>
              G.displayName(t.name) +
              ": " +
              t.said.slice(0, 110) +
              "\nТы: " +
              t.reply.slice(0, 150),
          )
          .join("\n");
        const background =
          this.engine.cfg.memory === false
            ? ""
            : r.items
                .filter((x) => !batch.includes(x))
                .slice(-3)
                .map((x) => x.name + ": " + x.q.slice(0, 110))
                .join("\n");
        const pick = await this.engine.decide(
          batch,
          [previous, background].filter(Boolean).join("\n"),
        );
        const hit = batch[pick];
        if (!hit || !fresh()) return;
        const cooldown = (this.engine.cfg.cooldown ?? 15) * 1000;
        if (
          r.last &&
          this.now() - r.last < cooldown &&
          hit.m.author.id !== r.lastUser &&
          !this.engine.addressed(hit.q)
        )
          return;
        chosen = true;
        const sent = await this.respond(
          hit.m,
          hit.q,
          this.context(r, hit),
          fresh,
        );
        if (sent) {
          r.last = this.now();
          r.lastUser = hit.m.author.id;
          r.items = r.items.filter((x) => x !== hit);
        }
      });
    } catch (e) {
      this.report(e);
    } finally {
      // If the topic changed during classification, reassess with the new context once.
      if (!chosen && this.valid(r) && r.version !== v && r.first) {
        for (const x of batch)
          if (!x.retried) {
            x.pending = true;
            x.retried = true;
          }
      }
      if (this.engine.cfg.memory === false)
        r.items = r.items.filter((x) => x.pending);
      r.busy = false;
      this.schedule(r);
    }
  }
}
module.exports = { Participation };
