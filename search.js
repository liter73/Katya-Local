const B = require("./boundary");
const G = require("./guard");
const { XMLParser } = require("fast-xml-parser");
const clean = s => G.clean(String(s || "").replace(/<[^>]*>/g, "")
  .replaceAll("&amp;", "&").replaceAll("&quot;", '"').replaceAll("&#39;", "'"));

function unsafe(q) {
  return B.secret(q) || G.suspicious(q) ||
    /@|https?:|discord\.gg|<[#@]|(?:\d[ ().+-]*){9}|парол|токен|ключ\s*api|мой адрес|мой номер|моя почта|мой логин|sk-[\w-]{12}/i.test(q);
}
function intent(text, cfg, directed = false) {
  if (cfg.search === false || !directed || !text) return null;
  const q = text.trim().replace(/^(?:катя|катюша|катенька|екатерина)[, !:]+/i,"")
    .replace(/^(?:пожалуйста[, ]+|можешь\s+|давай\s+)+/i,"");
  const explicit = /^(?:найди|поищи|загугли|погугли|посмотри в интернете|проверь в интернете|проверь в сети|найти в интернете)(?: мне)?(?: в интернете| в сети| в гугле)?[,: ]+(.+)/iu.exec(q);
  const news = /^(?:(?:какие|покажи|расскажи|свежие|последние)\s+)*новости(?:\s|$|[?])/i;
  const fresh = news.test(q) || /(?:сколько (?:сейчас )?стоит|цен[аыу] на |курс (?:доллара|евро|рубля|биткоина|usd|eur)|погод[ауы] в |(?:последн|актуальн|свеж)[а-яё]* (?:верси|обновлен|драйвер|данные|новост)|что нового в |что произошло |что случилось |кто сейчас (?:президент|премьер|глава)|когда (?:выш|выйд)|что (?:сегодня|сейчас) происходит)/i.test(q);
  if (!explicit && (!fresh || cfg.autoSearch === false)) return null;
  const query = (explicit?.[1] || q).trim();
  if (unsafe(text) || query.length > 240 || /[\r\n]/.test(text))
    return {blocked:true};
  return {query, news:news.test(query)};
}
function relevant(query, item) {
  const terms = (query.toLowerCase().match(/[\p{L}\d]+/gu) || [])
    .filter(w=>w.length>=3 && !/^(сколько|стоит|сейчас|какая|какие|какой|какую|когда|сегодня|про|для|это|что|новост.*|свеж.*|последн.*|актуальн.*|цен[аыу]|верси.*|погод.*|расскажи|покажи|мне|завтра|есть|информаци.*|пожалуйста)$/.test(w));
  const hay = (item.title+" "+(item.description || "")).toLowerCase();
  const match = w=>hay.includes(w.replace(/[а-яё]{5,}/g,x=>x.slice(0,-1)));
  return terms.filter(w=>/\d/.test(w)).every(match) &&
    terms.filter(match).length >= Math.ceil(terms.length * 0.6);
}
async function feed(q, provider) {
  const news = provider === "Google Новости";
  const brave = provider === "Brave Search";
  const base = news ? "https://news.google.com/rss/search?hl=ru&gl=RU&ceid=RU:ru&q=" :
    brave ? "https://api.search.brave.com/res/v1/web/search?count=8&q=" :
    "https://www.bing.com/search?format=rss&q=";
  const r = await fetch(base + encodeURIComponent(q), {
    redirect:"error", signal:AbortSignal.timeout(6500),
    headers:brave ? {"X-Subscription-Token":process.env.BRAVE_API_KEY} : {},
  });
  if (!r.ok) throw Error("HTTP " + r.status);
  let rows;
  if (brave) rows=(await B.json(r)).web?.results || [];
  else {
    const xml=(await B.bytes(r, 1024*1024)).toString("utf8");
    if (/<!DOCTYPE|<!ENTITY/i.test(xml)) throw Error("Недопустимый RSS");
    rows=[new XMLParser({processEntities:false}).parse(xml).rss?.channel?.item || []].flat();
  }
  return rows.map(x=>({
    title:clean(x.title).slice(0,180),
    url:String(x.link || x.url || "").replaceAll("&amp;","&"),
    description:news ? undefined : clean(x.description).slice(0,420),
    date:news ? x.pubDate : undefined,
    provider,
  })).filter(x=>x.title && x.url.length<=1000 && /^https:\/\/[^\s<>]+$/.test(x.url)
    && !B.secret(x.url) && !G.suspicious(x.title+" "+(x.description || ""))
    && !B.secret(x.title+" "+(x.description || "")));
}
async function find(q, news = false) {
  if (unsafe(q)) throw Error("Закрытые данные");
  const cfg=require("./engine").cfg;
  const query=q.slice(0,240).replace(/^(?:(?:какие|покажи|расскажи|свежие|последние)\s+)*новости(?:\s+(?:о|об|про|по))?\s*/i,"").trim() || "главные новости";
  const version=/^(?:какая )?(?:последняя|свежая|актуальная) версия ([a-z][a-z0-9 +.\-]+)[?!.]*$/i.exec(query);
  const providers=news ? ["Google Новости"] : [
    ...(cfg.provider!=="bing" && process.env.BRAVE_API_KEY ? ["Brave Search"] : []),
    "Bing","Google Новости"];
  let reached=false;
  for (const provider of providers) {
    try {
      const rows=await feed(version && provider==="Bing" ? version[1].trim()+" latest version" : query,provider);
      reached=true;
      const hits=rows.filter(x=>relevant(query,x));
      if (provider==="Google Новости") {
        const now=Date.now();
        const recent=hits.filter(x=>Date.parse(x.date)>now-30*86400000 && Date.parse(x.date)<=now+3600000);
        recent.sort((a,b)=>Date.parse(b.date)-Date.parse(a.date));
        if(recent.length) return recent.slice(0,cfg.results??4);
      } else if(hits.length) return hits.slice(0,cfg.results??4);
    } catch(e) { console.warn("Поиск:",provider,e.name); }
  }
  if (!reached) throw Error("Поиск недоступен");
  return [];
}
async function search(q, scope, name, news=/^новости\s/i.test(q), voice=false, active=()=>true) {
  if (require("./engine").cfg.search === false) return "Поиск отключён.";
  if (unsafe(q)) return "Убери личные данные, ссылки и упоминания из запроса.";
  let items;
  try { items=await find(q,news); }
  catch { return "Не смогла подключиться к поиску. Попробуй чуть позже."; }
  if (!items.length) return "Не нашла подходящих источников. Уточни запрос.";
  if (!active()) return "";
  const extra=JSON.stringify(items.map(({url,provider,...info},i)=>({source:i+1,...info})));
  const response=await require("./engine").ask(scope,name,q,false,null,extra,
    voice?"voice":"privateWeb",active);
  const summary=response.replace(/https?:\/\/\S+/gi,"").trim();
  if (voice) return summary;
  return summary+"\n\n"+items[0].provider+"\n"+items.map((x,i)=>
    "["+(i+1)+"] "+x.title.slice(0,115)+(x.date?" · "+new Date(x.date).toLocaleDateString("ru-RU"):"")+" <"+x.url+">").join("\n");
}
module.exports={find,search,intent,relevant};
