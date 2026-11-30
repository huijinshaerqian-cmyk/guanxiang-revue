import fs from "node:fs";
import path from "node:path";

const GEMINI_API_KEY = process.env.GEMINI_API_KEY;
const GEMINI_MODEL = process.env.GEMINI_MODEL || "gemini-3.8-flash";
const CURATION_PATH = path.resolve(process.cwd(), "daily_curation.json");

if (!GEMINI_API_KEY) {
  console.error("Missing GEMINI_API_KEY environment variable.");
  process.exit(1);
}

// High-signal global feeds across German Idealism, Philosophy, Anime & Otaku Criticism, and Book Reviews
const FEEDS = [
  { source: "HegelPd · 帕多瓦黑格尔研究中心", lang: "en", url: "https://www.hegelpd.it/feed/" },
  { source: "NDPR · 圣母大学哲学书评", lang: "en", url: "https://ndpr.nd.edu/feed/" },
  { source: "Daily Nous · 国际哲学界", lang: "en", url: "https://dailynous.com/feed/" },
  { source: "Aeon Philosophy", lang: "en", url: "https://aeon.co/feed.rss" },
  { source: "Noema Magazine", lang: "en", url: "https://www.noemamag.com/feed/" },
  { source: "Sakuga Blog · 日本动画作画批评", lang: "en", url: "https://blog.sakugabooru.com/feed/" },
  { source: "Full Frontal · 动画深度访谈", lang: "en", url: "https://fullfrontal.moe/feed/" },
  { source: "Real Sound 映画部", lang: "ja", url: "https://realsound.jp/movie/feed" },
  { source: "MUBI Notebook · 影像美学", lang: "en", url: "https://mubi.com/notebook/posts.rss" },
  { source: "Anime Feminist · 动画文化批评", lang: "en", url: "https://www.animefeminist.com/feed/" },
  { source: "豆瓣最受欢迎书评", lang: "zh", url: "https://www.douban.com/feed/review/book" },
  { source: "机核 GCORES", lang: "zh", url: "https://www.gcores.com/rss" }
];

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
      items.push({ source: feedMeta.source, lang: feedMeta.lang, title, url: link, excerpt: desc });
    }
  }
  if (items.length === 0) {
    const entryMatches = xml.match(/<entry[\s>][\s\S]*?<\/entry>/gi) || [];
    for (const block of entryMatches.slice(0, 8)) {
      const title = stripHtml(extractTag(block, "title"));
      const link = extractAtomLink(block);
      const desc = stripHtml(extractTag(block, "summary") || extractTag(block, "content")).slice(0, 320);
      if (title && link && link.startsWith("http")) {
        items.push({ source: feedMeta.source, lang: feedMeta.lang, title, url: link, excerpt: desc });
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
      headers: { "User-Agent": "GuanxiangRevueCurator/1.0 (+https://guanxiang-revue-hub.netlify.app)" }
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

async function listAvailableModels() {
  try {
    const res = await fetch(`https://generativelanguage.googleapis.com/v1beta/models?key=${encodeURIComponent(GEMINI_API_KEY)}`);
    if (!res.ok) return [];
    const data = await res.json();
    return (data.models || [])
      .filter((m) => Array.isArray(m.supportedGenerationMethods) && m.supportedGenerationMethods.includes("generateContent"))
      .map((m) => m.name.replace(/^models\//, ""))
      .filter((name) => /gemini/i.test(name) && !/embedding|vision|tts|image|audio|aqa/i.test(name));
  } catch {
    return [];
  }
}

async function curateWithGemini(candidates, todayStr, issueLabel) {
  const numbered = candidates
    .map((c, idx) => `[${idx}] (${c.source}) ${c.title}\nURL: ${c.url}\nExcerpt: ${c.excerpt || "N/A"}`)
    .join("\n\n");

  const prompt = `你是高端人文与动画批评画报《观象 REVUE》的主编。
请从下方候选文章池中，精选出 **6 篇最有思想深度、最值得精读的文章**。

【选稿偏好（极重要）】：
1. 优先选择：德国观念论（康德、黑格尔、谢林、费希特）、当代欧陆哲学、社会与文化评论、日本动画深度批评（作画/演出/监督访谈/美学）、御宅族文化理论（如东浩纪、宇野常宽、媒介理论）、深度文学/人文书评。
2. 尽量避免：纯手游促销、数码硬件参数评测、娱乐八卦、神经科学/纯理工科普。
3. 兼顾平衡：尽量 2–3 篇哲学/德国观念论/深度书评 + 3–4 篇动画/影像/御宅文化深度批评。

【输出要求（严格 JSON，不要包含 Markdown 代码块之外的多余解释）】：
- 每一篇必须提供：
  - "id": 候选列表中的整数编号（必须是下方真实存在的编号）
  - "tag": 精炼的中文栏目标签（如 "德国观念论 · 新书评"、"动画美学 · 作画批评"）
  - "zhTitle": 信达雅、有杂志格调的中文标题（外语文章必须翻译为流畅中文）
  - "summary": 110–170 字高质量中文深度导读，点出文章的核心问题意识与精彩论点
- 另外提供一句 50–80 字的 "editorNote"（本期卷首导语）。

输出严格遵循此 JSON 结构：
{
  "editorNote": "...",
  "selected": [
    { "id": 0, "tag": "...", "zhTitle": "...", "summary": "..." }
  ]
}

今日日期：${todayStr}（${issueLabel}）
候选文章池：
${numbered}`;

  const bodyStr = JSON.stringify({
    contents: [{ role: "user", parts: [{ text: prompt }] }],
    generationConfig: {
      temperature: 0.4,
      responseMimeType: "application/json"
    }
  });

  const discovered = await listAvailableModels();
  const flashModels = discovered.filter((m) => /flash/i.test(m));
  const proModels = discovered.filter((m) => /pro/i.test(m) && !/flash/i.test(m));
  const modelQueue = [...new Set([GEMINI_MODEL, ...flashModels, ...proModels])].slice(0, 6);
  console.log("Model fallback queue:", modelQueue.join(" -> "));

  let data = null;
  let lastErr = "";
  for (const model of modelQueue) {
    const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent?key=${encodeURIComponent(GEMINI_API_KEY)}`;
    for (let attempt = 1; attempt <= 2; attempt++) {
      console.log(`Calling ${model} (attempt ${attempt}/2)...`);
      const res = await fetch(endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: bodyStr
      });
      if (res.ok) {
        data = await res.json();
        console.log(`Succeeded with model: ${model}`);
        break;
      }
      lastErr = `${model} (${res.status}): ${await res.text()}`;
      if ((res.status === 429 || res.status === 503 || res.status === 500) && attempt < 2) {
        console.log(`${model} busy (${res.status}), waiting 12s before retry...`);
        await new Promise((r) => setTimeout(r, 12000));
        continue;
      }
      console.log(`Switching away from ${model} due to ${res.status}`);
      break;
    }
    if (data) break;
  }

  if (!data) {
    throw new Error(`All Gemini models failed. Last error: ${lastErr}`);
  }

  const rawText = data?.candidates?.[0]?.content?.parts?.[0]?.text || "";
  const cleaned = rawText.replace(/^```json\s*/i, "").replace(/```\s*$/i, "").trim();
  const parsed = JSON.parse(cleaned);

  const items = [];
  for (const sel of (parsed.selected || []).slice(0, 6)) {
    const cand = candidates[Number(sel.id)];
    if (!cand) continue;
    items.push({
      tag: sel.tag || "深度精选",
      source: cand.source,
      zhTitle: sel.zhTitle || cand.title,
      origTitle: cand.title,
      summary: sel.summary || cand.excerpt,
      url: cand.url // Strictly verified exact permalink from RSS!
    });
  }

  if (items.length === 0) {
    throw new Error("Gemini returned 0 valid selected items.");
  }

  return {
    issue: issueLabel,
    date: todayStr,
    editorNote: parsed.editorNote || "本期由 AI 主编自动深潜并精译，聚焦德国观念论、深度书评与日本动画批评。",
    items
  };
}

async function main() {
  const existing = fs.existsSync(CURATION_PATH)
    ? JSON.parse(fs.readFileSync(CURATION_PATH, "utf8"))
    : { maxIssues: 30, issues: [] };

  const issues = Array.isArray(existing.issues) ? existing.issues : [];
  const todayStr = getBeijingDate();

  // Avoid duplicate issue for the exact same Beijing date unless FORCE_UPDATE=1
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
    console.log("Not enough fresh unseen articles today; keeping existing archive.");
    return;
  }

  const nextNum = issues.length + 1;
  const issueLabel = `第 ${String(nextNum).padStart(2, "0")} 期`;
  const newIssue = await curateWithGemini(pool.slice(0, 48), todayStr, issueLabel);

  const updatedIssues = [newIssue, ...issues].slice(0, existing.maxIssues || 30);
  const out = { maxIssues: 30, issues: updatedIssues };
  fs.writeFileSync(CURATION_PATH, JSON.stringify(out, null, 2) + "\n", "utf8");
  console.log(`Successfully published ${issueLabel} (${todayStr}) with ${newIssue.items.length} curated articles.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
