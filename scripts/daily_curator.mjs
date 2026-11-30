import fs from "node:fs";
import path from "node:path";

const GEMINI_API_KEY = process.env.GEMINI_API_KEY || "";
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
const CURATION_PATH = path.resolve(process.cwd(), "daily_curation.json");

const FEEDS = [
  { source: "HegelPd · 帕多瓦黑格尔研究中心", group: "phil", lang: "en", url: "https://www.hegelpd.it/feed/" },
  { source: "NDPR · 圣母大学哲学书评", group: "phil", lang: "en", url: "https://ndpr.nd.edu/feed/" },
  { source: "Daily Nous · 国际哲学界", group: "phil", lang: "en", url: "https://dailynous.com/feed/" },
  { source: "APA Blog · 美国哲学学会", group: "phil", lang: "en", url: "https://blog.apaonline.org/feed/" },
  { source: "e-flux · 当代理论与艺术批评", group: "phil", lang: "en", url: "https://www.e-flux.com/rss/" },
  { source: "Aeon Philosophy", group: "phil", lang: "en", url: "https://aeon.co/feed.rss" },
  { source: "Psyche · 哲学与心灵", group: "phil", lang: "en", url: "https://psyche.co/feed" },
  { source: "Noema Magazine", group: "phil", lang: "en", url: "https://www.noemamag.com/feed/" },
  { source: "豆瓣最受欢迎书评", group: "phil", lang: "zh", url: "https://www.douban.com/feed/review/book" },
  { source: "豆瓣热门影评", group: "anime", lang: "zh", url: "https://www.douban.com/feed/review/movie" },
  { source: "Sakuga Blog · 日本动画作画批评", group: "anime", lang: "en", url: "https://blog.sakugabooru.com/feed/" },
  { source: "Full Frontal · 动画深度访谈", group: "anime", lang: "en", url: "https://fullfrontal.moe/feed/" },
  { source: "Real Sound 映画部", group: "anime", lang: "ja", url: "https://realsound.jp/movie/feed" },
  { source: "MUBI Notebook · 影像美学", group: "anime", lang: "en", url: "https://mubi.com/notebook/posts.rss" },
  { source: "Cartoon Brew · 全球动画评论", group: "anime", lang: "en", url: "https://www.cartoonbrew.com/feed" },
  { source: "Anime Feminist · 动画文化批评", group: "anime", lang: "en", url: "https://www.animefeminist.com/feed/" },
  { source: "Anime News Network", group: "anime", lang: "en", url: "https://www.animenewsnetwork.com/all/rss.xml" },
  { source: "机核 GCORES", group: "anime", lang: "zh", url: "https://www.gcores.com/rss" },
  { source: "游研社", group: "anime", lang: "zh", url: "https://www.yystv.cn/rss/feed" },
  { source: "巴哈姆特 GNN", group: "anime", lang: "zh", url: "https://gnn.gamer.com.tw/rss.xml" }
];

function hasChinese(str = "") {
  return /[\u4e00-\u9fff]/.test(str);
}

const BOOST_IDEALISM = /hegel|kant|schelling|fichte|idealism|dialectic|philosophy|metaphysics|subjectivity|adorno|benjamin|zizek|heidegger|黑格尔|康德|谢林|观念论|哲学|思想|社会|现代性|书评/i;
const BOOST_ANIME = /anime|sakuga|otaku|manga|animation|director|studio|oshii|otomo|kon|yuasa|ghibli|アニメ|監督|作画|映画|动画|番剧|剧场版|监督|御宅|东浩纪|宇野常宽/i;
const DOWNWEIGHT = /neuroscience|brain|architecture|dinosaur|fossil|smartphone|gpu|ps5|手游|氪金|显卡|越狱/i;

function stripCdata(s = "") {
  return s.replace(/^<!\[CDATA\[([\s\S]*?)\]\]>$/i, "$1").trim();
}

function stripHtml(s = "") {
  return s
    .replace(/<script[\s\S]*?<\/script>/gi, " ")
    .replace(/<style[\s\S]*?<\/style>/gi, " ")
    .replace(/<[^>]+>/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#(x[0-9a-f]+|\d+);/gi, (m, c) => {
      const n = c[0].toLowerCase() === "x" ? parseInt(c.slice(1), 16) : parseInt(c, 10);
      return Number.isFinite(n) ? String.fromCodePoint(n) : m;
    })
    .replace(/&(?:nbsp|hellip|mdash|ndash|lsquo|rsquo|ldquo|rdquo);/g, (m) => ({ "&nbsp;": " ", "&hellip;": "…", "&mdash;": "—", "&ndash;": "–", "&lsquo;": "‘", "&rsquo;": "’", "&ldquo;": "“", "&rdquo;": "”" })[m])
    .replace(/\s+/g, " ")
    .trim();
}

function extractTag(block, tag) {
  const re = new RegExp(`<${tag}[^>]*>([\\s\\S]*?)<\\/${tag}>`, "i");
  const m = block.match(re);
  return m ? stripCdata(m[1]) : "";
}

function extractAtomLink(block) {
  const m = block.match(/<link[^>]+href=["']([^"']+)["'][^>]*>/i);
  return m ? m[1].trim() : "";
}

function parseRssOrAtom(xml, feedMeta) {
  const items = [];
  const itemMatches = xml.match(/<item[\s>][\s\S]*?<\/item>/gi) || [];
  for (const block of itemMatches.slice(0, 8)) {
    const title = stripHtml(extractTag(block, "title"));
    const link = stripHtml(extractTag(block, "link"));
    const desc = stripHtml(extractTag(block, "description") || extractTag(block, "content:encoded")).slice(0, 320);
    if (title && link && link.startsWith("http")) {
      items.push({ source: feedMeta.source, group: feedMeta.group, lang: feedMeta.lang, title, url: link, excerpt: desc });
    }
  }
  if (items.length === 0) {
    const entryMatches = xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
    for (const block of entryMatches.slice(0, 8)) {
      const title = stripHtml(extractTag(block, "title"));
      const link = extractAtomLink(block);
      const desc = stripHtml(extractTag(block, "summary") || extractTag(block, "content")).slice(0, 320);
      if (title && link && link.startsWith("http")) {
        items.push({ source: feedMeta.source, group: feedMeta.group, lang: feedMeta.lang, title, url: link, excerpt: desc });
      }
    }
  }
  return items;
}

async function fetchFeed(feed) {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 12000);
  try {
    const res = await fetch(feed.url, {
      signal: ctrl.signal,
      headers: { "User-Agent": "GuanxiangRevueCurator/1.0" }
    });
    if (!res.ok) return [];
    const xml = await res.text();
    return parseRssOrAtom(xml, feed);
  } catch {
    return [];
  } finally {
    clearTimeout(timer);
  }
}

function getBeijingDate() {
  const now = new Date(Date.now() + 8 * 3600 * 1000);
  return now.toISOString().slice(0, 10);
}

async function translateFreeZh(text) {
  if (!text || !text.trim()) return "";
  try {
    const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=auto&tl=zh-CN&dt=t&q=${encodeURIComponent(text.slice(0, 400))}`;
    const res = await fetch(url);
    if (!res.ok) return text;
    const data = await res.json();
    return Array.isArray(data?.[0]) ? data[0].map((seg) => seg[0]).join("") : text;
  } catch {
    return text;
  }
}

function scoreCandidate(c) {
  const text = `${c.title} ${c.excerpt} ${c.source}`;
  let s = 0;
  if (BOOST_IDEALISM.test(text)) s += 45;
  if (BOOST_ANIME.test(text)) s += 42;
  if (c.source.includes("HegelPd") || c.source.includes("NDPR") || c.source.includes("Sakuga") || c.source.includes("Full Frontal")) s += 20;
  if (DOWNWEIGHT.test(text)) s -= 40;
  if (c.excerpt && c.excerpt.length > 80) s += 8;
  return s;
}

async function tryGeminiCuration(candidates, todayStr, issueLabel) {
  if (!GEMINI_API_KEY) return null;
  const numbered = candidates
    .map((c, idx) => `[${idx}] (${c.source}) ${c.title}\nURL: ${c.url}\nExcerpt: ${c.excerpt || "N/A"}`)
    .join("\n\n");

  const prompt = `你是高端人文与动画批评画报《观象 REVUE》的主编。请从下方候选池精选 6 篇（3 篇哲学/德国观念论/深度书评 + 3 篇动画/影像/御宅批评），并附一句德国观念论哲学家或动画/文化批评家的中文短引文，输出严格 JSON：
{"editorNote":"50-80字中文导语","quote":{"text":"20-50字中文短引文","by":"作者与出处"},"selected":[{"id":0,"tag":"简短中文标签","zhTitle":"信达雅中文标题","summary":"120-160字中文深度导读"}]}
今日：${todayStr}（${issueLabel}）
候选池：
${numbered}`;

  const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${GEMINI_MODEL}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
  try {
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        contents: [{ role: "user", parts: [{ text: prompt }] }],
        generationConfig: { temperature: 0.4, responseMimeType: "application/json" }
      })
    });
    if (!res.ok) {
      console.log(`Gemini API returned ${res.status}; seamlessly switching to built-in editorial curator.`);
      return null;
    }
    const data = await res.json();
    const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
    const parsed = JSON.parse(rawText.replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim());
    const items = [];
    for (const sel of (parsed.selected || []).slice(0, 6)) {
      const cand = candidates[Number(sel.id)];
      if (!cand) continue;
      let zhTitle = sel.zhTitle || cand.title;
      let summary = sel.summary || cand.excerpt;
      if (!hasChinese(zhTitle)) zhTitle = await translateFreeZh(zhTitle);
      if (summary && !hasChinese(summary)) summary = await translateFreeZh(summary);
      items.push({
        tag: sel.tag || "深度精选",
        source: cand.source,
        lang: cand.lang || "en",
        zhTitle,
        origTitle: cand.title,
        summary,
        url: cand.url
      });
    }
    if (items.length < 4) return null;
    const quote = parsed.quote && parsed.quote.text
      ? { text: String(parsed.quote.text).trim(), by: String(parsed.quote.by || "").trim() }
      : pickDailyQuote(todayStr);
    return {
      issue: issueLabel,
      date: todayStr,
      editorNote: parsed.editorNote || "本期由 AI 主编精选并精译，聚焦德国观念论、深度书评与日本动画批评。",
      quote,
      items
    };
  } catch (e) {
    console.log(`Gemini API unavailable (${e.message}); seamlessly switching to built-in editorial curator.`);
    return null;
  }
}

const FALLBACK_QUOTES = [
  { text: "密涅瓦的猫头鹰要等黄昏到来，才会起飞。", by: "黑格尔 · 《法哲学原理》" },
  { text: "有两样东西，越是经常而持久地对它们反复思考，它们就越是使心灵充满常新而日益增长的惊赞和敬畏：我头上的星空和我心中的道德律。", by: "康德 · 《实践理性批判》" },
  { text: "自然应当是可见的精神，精神应当是不可见的自然。", by: "谢林 · 《自然哲学理念》" },
  { text: "没有一样文化文献不同时也是野蛮的文献。", by: "瓦尔特·本雅明 · 《历史哲学论纲》" },
  { text: "在虚假的生活里，不存在正确的生活。", by: "阿多诺 · 《最低限度的道德》" },
  { text: "后现代的消费不再是对宏大叙事的消费，而是对背后数据库的消费。", by: "东浩纪 · 《动物化的后现代》" },
  { text: "动画不是对现实的模仿，而是通过线条与时间间隔重新发明运动的机器。", by: "托马斯·拉马尔 · 《动画机器》" },
  { text: "如果记忆可以被复制与改写，那么定义“我”的究竟是幽灵，还是承载它的义体？", by: "押井守 · 《攻壳机动队》" }
];

function pickDailyQuote(dateStr) {
  let hash = 0;
  for (let i = 0; i < dateStr.length; i++) hash = (hash * 31 + dateStr.charCodeAt(i)) >>> 0;
  return FALLBACK_QUOTES[hash % FALLBACK_QUOTES.length];
}

async function curateFallback(candidates, todayStr, issueLabel) {
  const scored = candidates.map((c) => ({ ...c, _score: scoreCandidate(c) }));
  scored.sort((a, b) => b._score - a._score);

  // Pick balanced 3 philosophy/book + 3 anime/film criticism from distinct sources
  const picked = [];
  const usedSources = new Map();
  const pickFrom = (group, count) => {
    for (const c of scored) {
      if (picked.length >= 6) break;
      if (c.group !== group) continue;
      const sc = usedSources.get(c.source) || 0;
      if (sc >= 2) continue;
      picked.push(c);
      usedSources.set(c.source, sc + 1);
      if (picked.filter((p) => p.group === group).length >= count) break;
    }
  };

  pickFrom("phil", 3);
  pickFrom("anime", 3);
  for (const c of scored) {
    if (picked.length >= 6) break;
    if (!picked.includes(c)) picked.push(c);
  }

  const items = [];
  for (const c of picked) {
    const isForeign = c.lang !== "zh";
    const zhTitle = isForeign ? await translateFreeZh(c.title) : c.title;
    const rawExcerpt = c.excerpt || "点击阅读原文查看完整深度评析（支持双语对照精读）。";
    const zhSummary = isForeign ? await translateFreeZh(rawExcerpt) : rawExcerpt;
    const tag = c.group === "phil" ? "哲学 · 思想与书评" : "动画批评 · 影像美学";
    items.push({
      tag,
      source: c.source,
      lang: c.lang || "en",
      zhTitle,
      origTitle: c.title,
      summary: zhSummary,
      url: c.url
    });
  }

  return {
    issue: issueLabel,
    date: todayStr,
    editorNote: "本期深潜聚焦德国观念论与哲学前沿、经典书评以及日本动画作画与文化批评（所有外语条目已自动译为中文，点击直达正文）。",
    quote: pickDailyQuote(todayStr),
    items
  };
}

async function main() {
  const existing = fs.existsSync(CURATION_PATH)
    ? JSON.parse(fs.readFileSync(CURATION_PATH, "utf8"))
    : { maxIssues: 30, issues: [] };

  const issues = Array.isArray(existing.issues) ? existing.issues : [];
  const todayStr = getBeijingDate();

  if (issues[0]?.date === todayStr && process.env.FORCE_UPDATE !== "1") {
    console.log(`Issue for ${todayStr} already exists. Skipping.`);
    return;
  }

  const seenUrls = new Set();
  for (const iss of issues) {
    for (const it of iss.items || []) {
      if (it.url) seenUrls.add(it.url);
    }
  }

  console.log(`Fetching ${FEEDS.length} curated feeds...`);
  const results = await Promise.allSettled(FEEDS.map(fetchFeed));
  const pool = [];
  for (const r of results) {
    if (r.status === "fulfilled") {
      for (const item of r.value) {
        if (!seenUrls.has(item.url)) {
          seenUrls.add(item.url);
          pool.push(item);
        }
      }
    }
  }

  console.log(`Collected ${pool.length} fresh unseen candidate articles.`);
  if (pool.length < 4) {
    console.log("Not enough fresh unseen articles today.");
    return;
  }

  const nextNum = issues.length + 1;
  const issueLabel = `第 ${String(nextNum).padStart(2, "0")} 期`;

  let newIssue = await tryGeminiCuration(pool.slice(0, 42), todayStr, issueLabel);
  if (!newIssue) {
    console.log("Running built-in taste curator + free Chinese translator...");
    newIssue = await curateFallback(pool, todayStr, issueLabel);
  }

  const updatedIssues = [newIssue, ...issues].slice(0, existing.maxIssues || 30);
  fs.writeFileSync(CURATION_PATH, JSON.stringify({ maxIssues: 30, issues: updatedIssues }, null, 2) + "\n", "utf8");
  console.log(`Successfully published ${issueLabel} (${todayStr}) with ${newIssue.items.length} curated articles.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
