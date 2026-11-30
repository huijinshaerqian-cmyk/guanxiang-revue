// 观象 REVUE · 云端预抓取 + 预翻译（GitHub Actions 每 2 小时运行）
// 产出 feed.json，前端直接读取，无需 rss2json 与浏览器端翻译。
import fs from "node:fs";
import path from "node:path";

const FEED_PATH = path.resolve(process.cwd(), "feed.json");

export const SOURCES = [
  { name: "机核 GCORES", cat: "criticism", lang: "zh", limit: 9, url: "https://www.gcores.com/rss" },
  { name: "游研社", cat: "criticism", lang: "zh", limit: 5, url: "https://www.yystv.cn/rss/feed" },
  { name: "豆瓣书评", cat: "book", lang: "zh", limit: 10, url: "https://www.douban.com/feed/review/book" },
  { name: "豆瓣影评", cat: "book", lang: "zh", limit: 6, url: "https://www.douban.com/feed/review/movie" },
  { name: "巴哈姆特 GNN", cat: "news", lang: "zh", limit: 5, url: "https://gnn.gamer.com.tw/rss.xml" },
  { name: "Anime News Network", cat: "news", lang: "en", limit: 5, url: "https://www.animenewsnetwork.com/all/rss.xml" },
  { name: "Sakuga Blog", cat: "intl", lang: "en", limit: 6, url: "https://blog.sakugabooru.com/feed/" },
  { name: "Full Frontal", cat: "intl", lang: "en", limit: 5, url: "https://fullfrontal.moe/feed/" },
  { name: "Real Sound 映画部", cat: "intl", lang: "ja", limit: 6, url: "https://realsound.jp/movie/feed" },
  { name: "Daily Nous 哲学界", cat: "intl", lang: "en", limit: 6, url: "https://dailynous.com/feed/" },
  { name: "Aeon 思想", cat: "intl", lang: "en", limit: 3, url: "https://aeon.co/feed.rss" },
  { name: "HegelPd 黑格尔研究", cat: "intl", lang: "en", limit: 4, url: "https://www.hegelpd.it/feed/" }
];

// —— 选稿口味（唯一权威来源；前端仅在降级模式下使用简化版）——
const BOOST_IDEALISM = /黑格尔|康德|谢林|费希特|观念论|辩证|齐泽克|现象学|存在主义|法兰克福|阿多诺|本雅明|福柯|马克思|阿伦特|哲学|思想史|现代性|主体性|社会评论|社会学|政治哲学|美学|伦理|形而上学|hegel|kant|schelling|fichte|idealism|dialectic|philosophy|philosoph|zizek|adorno|benjamin|critical theory|modernity|subjectivity|social/i;
const BOOST_ANIME_OTAKU = /动画|番剧|新番|剧场版|监督|作画|演出|御宅|宅文化|东浩纪|漫画|轻小说|宫崎骏|押井守|庵野|汤浅|今敏|京阿尼|科学猴|细田守|新海诚|声优|anime|otaku|sakuga|manga|animation|director|studio|ghibli|yuasa|anno|shinkai|アニメ|監督|作画|オタク|漫画|映画/i;
const DOWNWEIGHT_NOISE = /神经科学|脑科学|神经元|大脑机制|建筑设计|摩天大楼|恐龙|化石|基因编辑|量子计算|显卡|越狱主机|手游|抽卡|氪金|赛季上线|neuroscience|brain scan|architecture|architectural|dinosaur|fossil|biology|evolutionary|smartphone|gpu|ps5 pro/i;
const PREMIUM_SOURCES = ["Sakuga Blog", "Full Frontal", "Daily Nous 哲学界", "HegelPd 黑格尔研究", "NDPR 哲学书评"];

function tasteScore(a) {
  const text = `${a.title} ${a.excerpt || ""} ${a.source}`;
  let s = 0;
  if (BOOST_IDEALISM.test(text)) s += 45;
  if (BOOST_ANIME_OTAKU.test(text)) s += 40;
  if (PREMIUM_SOURCES.includes(a.source)) s += 20;
  if (a.source === "豆瓣书评") s += 16;
  if (DOWNWEIGHT_NOISE.test(text)) s -= 38;
  return s;
}

// —— XML / HTML 工具 ——
const NAMED = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", hellip: "…", mdash: "—", ndash: "–", lsquo: "‘", rsquo: "’", ldquo: "“", rdquo: "”", middot: "·" };
export function decodeEntities(s = "") {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code) => {
    if (code[0] === "#") {
      const n = code[1].toLowerCase() === "x" ? parseInt(code.slice(2), 16) : parseInt(code.slice(1), 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    }
    return NAMED[code.toLowerCase()] ?? m;
  });
}
const stripCdata = (s = "") => s.replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1");
function stripHtml(s = "") {
  return decodeEntities(
    stripCdata(s)
      .replace(/<script[\s\S]*?<\/script>/gi, " ")
      .replace(/<style[\s\S]*?<\/style>/gi, " ")
      .replace(/<figure[\s\S]*?<\/figure>/gi, " ")
      .replace(/<[^>]+>/g, " ")
  ).replace(/\s+/g, " ").trim();
}
function tag(block, name) {
  const re = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${name}>`, "i");
  const m = block.match(re);
  return m ? m[1] : "";
}
function attr(block, tagName, attrName) {
  const re = new RegExp(`<${tagName}[^>]*\\s${attrName}=["']([^"']+)["']`, "i");
  const m = block.match(re);
  return m ? decodeEntities(m[1]) : "";
}
function findImage(block) {
  const enc = block.match(/<enclosure[^>]+url=["']([^"']+)["'][^>]*>/i);
  if (enc && /\.(jpe?g|png|webp|gif)/i.test(enc[1])) return decodeEntities(enc[1]);
  const media = attr(block, "media:content", "url") || attr(block, "media:thumbnail", "url");
  if (media && /^https?:/.test(media)) return media;
  const html = decodeEntities(stripCdata(tag(block, "content:encoded") + " " + tag(block, "description")));
  const m = html.match(/<img[^>]+src=["']([^"']+)["']/i);
  if (m && /^https?:/.test(m[1]) && !/pixel|tracker|gravatar|emoji|icon|feeds\.feedburner/i.test(m[1])) return m[1];
  return "";
}

function parseFeed(xml, src) {
  const blocks = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
  const out = [];
  for (const b of blocks.slice(0, src.limit)) {
    const title = stripHtml(tag(b, "title"));
    let link = stripHtml(tag(b, "link"));
    if (!/^https?:/.test(link)) link = attr(b, "link", "href");
    if (!title || !/^https?:/.test(link)) continue;
    const excerpt = stripHtml(tag(b, "description") || tag(b, "summary") || tag(b, "content:encoded") || tag(b, "content")).slice(0, 260);
    const pubRaw = stripHtml(tag(b, "pubDate") || tag(b, "published") || tag(b, "updated") || tag(b, "dc:date"));
    const d = new Date(pubRaw);
    const art = {
      title, link, excerpt,
      image: findImage(b),
      pubDate: isNaN(d.getTime()) ? "" : d.toISOString(),
      source: src.name, cat: src.cat, lang: src.lang
    };
    art.taste = tasteScore(art);
    out.push(art);
  }
  return out;
}

async function fetchText(url, ms = 15000) {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctrl.signal, headers: { "User-Agent": "Mozilla/5.0 (GuanxiangRevueFeedBot/2.0)" } });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.text();
  } finally { clearTimeout(t); }
}

// —— 翻译（复用上一版 feed.json 中已有译文，避免重复请求）——
async function translateZh(text) {
  if (!text || !text.trim()) return "";
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=${encodeURIComponent(text.slice(0, 400))}`;
    const res = await fetch(url);
    if (!res.ok) return "";
    const data = await res.json();
    return Array.isArray(data?.[0]) ? data[0].map((seg) => seg[0]).join("") : "";
  } catch { return ""; }
}
async function pool(items, size, fn) {
  let i = 0;
  await Promise.all(Array.from({ length: size }, async () => { while (i < items.length) { const k = i++; await fn(items[k]); } }));
}

async function main() {
  const prev = fs.existsSync(FEED_PATH) ? JSON.parse(fs.readFileSync(FEED_PATH, "utf8")) : { items: [] };
  const prevMap = new Map((prev.items || []).map((it) => [it.link, it]));

  const results = await Promise.allSettled(SOURCES.map(async (s) => parseFeed(await fetchText(s.url), s)));
  const status = {};
  const seen = new Set();
  const merged = [];
  results.forEach((r, idx) => {
    const name = SOURCES[idx].name;
    if (r.status !== "fulfilled") { status[name] = `fail: ${r.reason?.message || r.reason}`; return; }
    status[name] = r.value.length;
    for (const it of r.value) { if (!seen.has(it.link)) { seen.add(it.link); merged.push(it); } }
  });
  // 某个源本轮抓取失败时，保留上一轮该源的条目，避免频道突然变空
  for (const s of SOURCES) {
    if (typeof status[s.name] === "number" && status[s.name] > 0) continue;
    for (const old of prev.items || []) if (old.source === s.name && !seen.has(old.link)) { seen.add(old.link); merged.push(old); }
  }

  const foreign = merged.filter((it) => it.lang !== "zh");
  await pool(foreign, 4, async (it) => {
    const old = prevMap.get(it.link);
    if (old?.zhTitle && old.title === it.title) { it.zhTitle = old.zhTitle; it.zhExcerpt = old.zhExcerpt || ""; return; }
    it.zhTitle = (await translateZh(it.title)) || "";
    it.zhExcerpt = it.excerpt ? (await translateZh(it.excerpt)) || "" : "";
  });

  const now = Date.now();
  const rank = (a) => (a.taste || 0) - Math.min(14, Math.max(0, (now - (new Date(a.pubDate).getTime() || now)) / 86400000)) * 4;
  merged.sort((a, b) => rank(b) - rank(a));

  if (merged.length < 8) { console.log(`Only ${merged.length} items; keep previous feed.json.`); return; }
  fs.writeFileSync(FEED_PATH, JSON.stringify({ generatedAt: new Date().toISOString(), sources: status, items: merged }, null, 1) + "\n", "utf8");
  console.log(`feed.json written: ${merged.length} items`, status);
}

main().catch((e) => { console.error(e); process.exit(1); });
