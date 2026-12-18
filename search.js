const B = require("./boundary");
const { XMLParser } = require("fast-xml-parser");
const clean = (s) =>
  String(s || "")
    .replace(/<[^>]*>/g, "")
    .trim();
async function find(q, news) {
  if (B.secret(q)) throw Error("Закрытые данные");
  const options = { signal: AbortSignal.timeout(10000), redirect: "error" };
  let items;
  if (
    news ||
    require("./engine").cfg.provider === "bing" ||
    !process.env.BRAVE_API_KEY
  ) {
    const r = await fetch(
      (news
        ? "https://news.google.com/rss/search?hl=ru&gl=RU&ceid=RU:ru&q="
        : "https://www.bing.com/search?format=rss&mkt=ru-RU&q=") +
        encodeURIComponent(q.slice(0, 240)),
      options,
    );
    if (!r.ok) throw Error("RSS " + r.status);
    const xml = (await B.bytes(r, 1024 * 1024)).toString("utf8");
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error("Недопустимый RSS");
    const data = new XMLParser({ processEntities: false }).parse(xml);
    items = [data.rss?.channel?.item || []].flat().map((x) => ({
      title: clean(x.title),
      url: String(x.link).replaceAll("&amp;", "&"),
      description: news ? undefined : clean(x.description).slice(0, 420),
      date: news ? x.pubDate : undefined,
    }));
  } else {
    const r = await fetch(
      "https://api.search.brave.com/res/v1/web/search?count=5&q=" +
        encodeURIComponent(q.slice(0, 240)),
      {
        ...options,
        headers: {
          "X-Subscription-Token":
            require("./engine").cfg.provider !== "bing" &&
            process.env.BRAVE_API_KEY,
        },
      },
    );
    if (!r.ok) throw Error("Brave " + r.status);
    items =
      (await B.json(r)).web?.results?.map((x) => ({
        title: clean(x.title),
        url: x.url,
        description: clean(x.description).slice(0, 360),
      })) || [];
  }
  return items
    .filter(
      (x) =>
        x.title && x.url.length <= 1000 && /^https:\/\/[^\s<>]+$/.test(x.url),
    )
    .slice(0, require("./engine").cfg.results ?? 4);
}
async function search(q, scope, name) {
  const news = /^новости\s/i.test(q);
  const items = await find(q, news);
  if (!items.length) return "Поиск не дал результатов.";
  const extra = JSON.stringify(
    items.map(({ url, ...info }, i) => ({ source: i + 1, ...info })),
  );
  const response = await require("./engine").ask(
    scope,
    name,
    q,
    false,
    null,
    extra,
    "privateWeb",
  );
  return (
    response +
    "\n\n" +
    (news
      ? "Google Новости"
      : require("./engine").cfg.provider !== "bing" && process.env.BRAVE_API_KEY
        ? "Brave Search"
        : "Bing") +
    "\n" +
    items
      .map(
        (x, j) =>
          "[" + (j + 1) + "] " + x.title.slice(0, 130) + " <" + x.url + ">",
      )
      .join("\n")
  );
}
module.exports = { find, search };
