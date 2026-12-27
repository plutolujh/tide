/**
 * Multi-Source RSS Sync → Supabase blog_posts
 * Sources: HN, TechCrunch, The Verge, Ars Technica
 * Bilingual: English + Chinese titles and AI summaries
 *
 * Usage: node sync-all.js [count] [--loop=hours] [--source=hn|tc|verge|ars|all]
 *
 * Provider:
 * - minimax for both summarizing and translation.
 *   (doubao / deepseek removed on 2026-11-25 -- the `both` race-and-judge
 *    mode was never enabled; minimax is used exclusively now.)
 */

import { createProvider } from './providers/index.js';
import { loadEnv } from './lib/env.js';
import { appendFileSync, existsSync, mkdirSync, readFileSync, readdirSync, unlinkSync, writeFileSync } from 'fs';
import { createRequire } from 'module';
const require = createRequire(import.meta.url);
const sourcesConfig = require('./sources.json');

// Build flattened SOURCES map from groups config
const SOURCES = {};
const GROUPS = {};

for (const [groupKey, group] of Object.entries(sourcesConfig.groups)) {
  if (!group.enabled) continue;
  GROUPS[groupKey] = {
    name: group.name,
    nameEn: group.nameEn,
    categoryId: group.categoryId,
    sortOrder: group.sortOrder,
    syncIntervalHours: group.syncIntervalHours
  };
  for (const [sourceKey, source] of Object.entries(group.sources)) {
    SOURCES[sourceKey] = {
      name: source.name,
      tag: sourceKey,
      category_id: group.categoryId,
      rssUrl: source.rssUrl,
      scrapeUrl: source.scrapeUrl,
      parseFn: source.parseFn
    };
  }
}

const LOG_DIR = './logs';

function getLogFile() {
  return `${LOG_DIR}/sync-all-${new Date().toISOString().slice(0, 10)}.log`;
}

function log(...args) {
  const msg = args.map(a => typeof a === 'object' ? JSON.stringify(a) : String(a)).join(' ');
  const timestamp = new Date().toISOString();
  const line = `[${timestamp}] ${msg}`;
  console.log(line);
  try {
    if (!existsSync(LOG_DIR)) {
      mkdirSync(LOG_DIR, { recursive: true });
    }
    appendFileSync(getLogFile(), line + '\n');
  } catch (e) {
    console.error('Failed to write log:', e.message);
  }
}

const env = loadEnv();
const SUPABASE_URL = env.SUPABASE_URL;
const SUPABASE_KEY = env.SUPABASE_KEY;

// Provider configuration (minimax only)
const SUMMARIZER_PROVIDER = env.SUMMARIZER_PROVIDER || 'minimax';
const TRANSLATOR_PROVIDER = env.TRANSLATOR_PROVIDER || 'minimax';

const JINA_API_URL = 'https://r.jina.ai/';

const ANON_KEY = SUPABASE_KEY;
const HN_API = 'https://hn.algolia.com/api/v1';

// ---------- Fetch with retry ----------
async function fetchWithRetry(url, options = {}, retries = 3, delayMs = 1000) {
  for (let i = 0; i < retries; i++) {
    try {
      const res = await fetch(url, options);
      if (!res.ok && res.status >= 500 && i < retries - 1) {
        log(`  [retry] ${res.status} from ${url}, attempt ${i + 1}/${retries}`);
        await new Promise(r => setTimeout(r, delayMs * (i + 1)));
        continue;
      }
      return res;
    } catch (err) {
      if (i < retries - 1) {
        log(`  [retry] ${err.message}, attempt ${i + 1}/${retries}`);
        await new Promise(r => setTimeout(r, delayMs * (i + 1)));
      } else {
        throw err;
      }
    }
  }
}

// ---------- Parse RSS/Atom ----------
function parseRSS(xml) {
  const items = [];
  const itemRegex = /<item[^>]*>([\s\S]*?)<\/item>/gi;
  let match;
  while ((match = itemRegex.exec(xml)) !== null) {
    const item = match[1];
    const titleMatch = item.match(/<title[^>]*><!\[CDATA\[([\s\S]*?)\]\]><\/title>|<title[^>]*>([\s\S]*?)<\/title>/i);
    const linkMatch = item.match(/<link[^>]*>([\s\S]*?)<\/link>/i);
    const descMatch = item.match(/<description[^>]*><!\[CDATA\[([\s\S]*?)\]\]><\/description>|<description[^>]*>([\s\S]*?)<\/description>/i);

    let title = titleMatch ? (titleMatch[1] || titleMatch[2] || '').trim() : '';
    let link = linkMatch ? linkMatch[1].trim().replace(/<[^>]+>/g, '') : '';
    const desc = descMatch ? (descMatch[1] || descMatch[2] || '').trim() : '';

    if (title && link) {
      items.push({ title, url: link, desc });
    }
  }
  return items;
}

function parseAtom(xml) {
  const items = [];
  const entryRegex = /<entry[^>]*>([\s\S]*?)<\/entry>/gi;
  let match;
  while ((match = entryRegex.exec(xml)) !== null) {
    const entry = match[1];
    const titleMatch = entry.match(/<title[^>]*><!\[CDATA\[([\s\S]*?)\]\]><\/title>|<title[^>]*>([\s\S]*?)<\/title>/i);
    const linkMatch = entry.match(/<link[^>]*href=["']([^"']+)["'][^>]*>|<link[^>]*>([\s\S]*?)<\/link>/i);
    const summaryMatch = entry.match(/<summary[^>]*><!\[CDATA\[([\s\S]*?)\]\]><\/summary>|<summary[^>]*>([\s\S]*?)<\/summary>/i);
    const contentMatch = entry.match(/<content[^>]*><!\[CDATA\[([\s\S]*?)\]\]><\/content>|<content[^>]*>([\s\S]*?)<\/content>/i);

    let title = titleMatch ? (titleMatch[1] || titleMatch[2] || '').trim() : '';
    let link = linkMatch ? (linkMatch[1] || linkMatch[2] || '').trim().replace(/<[^>]+>/g, '') : '';
    const desc = summaryMatch ? (summaryMatch[1] || summaryMatch[2] || '').trim() : ''
              || contentMatch ? (contentMatch[1] || contentMatch[2] || '').trim() : '';

    if (title && link) {
      items.push({ title, url: link, desc });
    }
  }
  return items;
}

// ---------- Fetch stories from RSS ----------
async function fetchRSS(source, count = 5) {
  const cfg = SOURCES[source];
  if (!cfg || !cfg.rssUrl) return [];

  const res = await fetchWithRetry(cfg.rssUrl, {
    headers: { 'Accept': 'application/rss+xml, application/xml, text/xml, */*' }
  }, 3, 2000);

  const xml = await res.text();
  let items = cfg.parseFn === 'atom' ? parseAtom(xml) : parseRSS(xml);
  items = items.filter(s => s.url && s.url.startsWith('http')).slice(0, count);

  return items.map(s => ({ title: s.title, url: s.url, desc: s.desc || '' }));
}

// ---------- Fetch HN stories ----------
async function fetchHNStories(count = 5) {
  const res = await fetchWithRetry(
    `${HN_API}/search?tags=front_page&hitsPerPage=${count}`,
    { headers: { 'Accept': 'application/json' } },
    3, 2000
  );
  const data = await res.json();
  return data.hits.filter(s => s.url).map(s => ({
    id: s.objectID, title: s.title, url: s.url,
    score: s.points || 0, by: s.author || 'unknown', descendants: s.num_comments || 0
  }));
}

// ---------- Fetch stories via Jina AI scrape ----------
async function fetchScrape(source, count = 5) {
  const cfg = SOURCES[source];
  if (!cfg || !cfg.scrapeUrl) return [];

  // Fetch page via Jina AI
  let text;
  try {
    const res = await fetchWithRetry(
      `${JINA_API_URL}${encodeURIComponent(cfg.scrapeUrl)}`,
      { headers: { 'Accept': 'text/plain' } },
      3, 5000
    );
    text = await res.text();
  } catch (err) {
    log(`  [ERROR] Jina scrape failed: ${err.message}`);
    return [];
  }

  // Find URLs and extract title/views from surrounding context
  const urlRegex = /https?:\/\/www\.autohome\.com\.cn\/news\/\d+\/\d+\.html/g;
  const urlMatches = [...text.matchAll(urlRegex)];

  const seen = new Set();
  const articles = [];

  for (const m of urlMatches) {
    const rawUrl = m[0].split('#')[0];
    if (seen.has(rawUrl)) continue;
    seen.add(rawUrl);

    const pos = m.index;
    const before = text.substring(Math.max(0, pos - 600), pos);

    // Extract title: find ### after [![Image
    const imgIdx = before.lastIndexOf('[Image');
    const titleStart = before.indexOf('###', imgIdx);
    let title = '';
    if (titleStart > -1) {
      const titleEnd = before.indexOf('_', titleStart);
      if (titleEnd > -1 && titleEnd - titleStart < 200) {
        title = before.substring(titleStart + 3, titleEnd).trim();
      }
    }

    // Extract views: find pattern _number_ or _X万_ before [category]
    const bracketIdx = before.lastIndexOf('[汽车之家');
    let views = 0;
    if (bracketIdx > -1) {
      const viewsArea = before.substring(bracketIdx - 100, bracketIdx);
      const viewMatch = viewsArea.match(/_(\d+(?:\.\d+)?万?)_\s*_(\d+)_/);
      if (viewMatch) {
        const viewStr = viewMatch[1];
        if (viewStr.includes('万')) {
          views = parseFloat(viewStr) * 10000;
        } else {
          views = parseInt(viewStr, 10);
        }
      }
    }

    if (title && rawUrl.includes('/news/')) {
      articles.push({ title, url: rawUrl, views });
    }
  }

  // Sort by views descending, take top N
  articles.sort((a, b) => b.views - a.views);
  return articles.slice(0, count);
}

// ---------- Fetch article text ----------
async function fetchArticleText(url) {
  try {
    const res = await fetchWithRetry(
      `${JINA_API_URL}${encodeURIComponent(url)}`,
      { headers: { 'Accept': 'text/plain' } },
      2, 1500
    );
    if (!res.ok) return null;
    let text = await res.text();
    return text
      .replace(/!\[([^\]]*)\]\([^)]+\)/g, '')
      .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
      .replace(/^#{1,6}\s*/gm, '')
      .replace(/^\*\s/gm, '')
      .replace(/^-\s/gm, '')
      .replace(/\n{3,}/g, '\n\n')
      .trim().substring(0, 3000);
  } catch (err) {
    log(`   [fetch error]: ${err.message}`);
    return null;
  }
}

// ---------- Upsert ----------
async function upsertBlogPost(story, {
  titleEn, titleZh, contentEn, contentZh,
  titleZhMinimax, titleZhDoubao = null, titleTranslationScore = null, titleWinner = 'minimax',
  contentZhMinimax, contentZhDoubao = null, contentTranslationScore = null, contentWinner = 'minimax',
  source, categoryId,
  usingFallback = false
}) {
  const minContentLen = usingFallback ? 80 : 200;
  if (!contentEn || contentEn.length < minContentLen) {
    log(`  [SKIP] content_en too short (${contentEn?.length || 0}), need ${minContentLen}+`);
    return false;
  }
  const minZhLen = usingFallback ? 50 : 200;
  if (!contentZh || contentZh.length < minZhLen) {
    log(`  [SKIP] content_zh too short (${contentZh?.length || 0}), need ${minZhLen}+`);
    return false;
  }
  if (!titleZh || titleZh === 'null' || titleZh === 'undefined') {
    log(`  [SKIP] title_zh is null/invalid`);
    return false;
  }

  const payload = {
    title: `${titleEn} → ${titleZh}`,
    content: `Source: ${story.url}`,
    title_en: titleEn,
    title_zh: titleZh,
    content_en: contentEn,
    content_zh: contentZh,
    original_url: story.url,
    category_id: categoryId || SOURCES[source]?.category_id || '9126cc45-ac4c-42de-aca8-175d51351ab2',
    source: source,
    title_zh_minimax: titleZhMinimax,
    title_zh_doubao: titleZhDoubao,
    title_translation_score: titleTranslationScore,
    title_winner: titleWinner,
    content_zh_minimax: contentZhMinimax,
    content_zh_doubao: contentZhDoubao,
    content_translation_score: contentTranslationScore,
    content_winner: contentWinner
  };

  const checkRes = await fetch(
    `${SUPABASE_URL}/rest/v1/blog_posts?or=(title_en.eq.${encodeURIComponent(titleEn)},original_url.eq.${encodeURIComponent(story.url)})&select=id`,
    { headers: { 'apikey': ANON_KEY, 'Authorization': `Bearer ${ANON_KEY}`, 'Prefer': 'representation' } }
  );
  let existing = [];
  try { existing = JSON.parse(await checkRes.text()); } catch (e) {}

  if (existing.length > 0) {
    log(`  [SKIP] Duplicate: "${titleEn}"`);
    return false;
  }

  const insertRes = await fetch(`${SUPABASE_URL}/rest/v1/blog_posts`, {
    method: 'POST',
    headers: { 'apikey': ANON_KEY, 'Authorization': `Bearer ${ANON_KEY}`, 'Content-Type': 'application/json', 'Prefer': 'representation' },
    body: JSON.stringify(payload)
  });
  log(`  [ADDED] ${titleEn} → ${titleZh} (${source})`);
  if (titleTranslationScore !== null) {
    log(`    Title winner: ${titleWinner} (score: ${titleTranslationScore})`);
    log(`    Content winner: ${contentWinner} (score: ${contentTranslationScore})`);
  }
  return true;
}

// ---------- Check if text is primarily Chinese ----------
function isChineseText(text) {
  const chineseChars = (text.match(/[\u4e00-\u9fff]/g) || []).length;
  const totalChars = text.replace(/\s/g, '').length;
  return totalChars > 0 && chineseChars / totalChars > 0.5;
}

// ---------- Process single story ----------
async function processStory(story, source, { summarizer, translator, minimaxTranslator }) {
  const cfg = SOURCES[source];

  // Quick URL check before any expensive operations
  try {
    const urlCheckRes = await fetch(
      `${SUPABASE_URL}/rest/v1/blog_posts?original_url=eq.${encodeURIComponent(story.url)}&select=id`,
      { headers: { 'apikey': ANON_KEY, 'Authorization': `Bearer ${ANON_KEY}` } }
    );
    const urlCheckData = await urlCheckRes.json();
    if (urlCheckData && urlCheckData.length > 0) {
      log(`  [SKIP] URL already exists: "${story.url}"`);
      return;
    }
  } catch (e) {}

  // For Chinese sources (scrape), translate title to English for title_en
  let titleEn = story.title;
  if (cfg.parseFn === 'scrape' && isChineseText(story.title)) {
    log(`  Detected Chinese source, translating title to English...`);
    try {
      // Use minimaxTranslator for Chinese->English translation
      titleEn = await minimaxTranslator.complete(
        `Translate to English: ${story.title}`,
        'You are a professional translator. Output only the English translation.'
      );
      titleEn = titleEn || story.title;
      log(`  Title EN: ${titleEn}`);
    } catch (err) {
      log(`  [WARN] Title translation to English failed: ${err.message}, using original`);
    }
  }

  // Check duplicate
  const dupCheckRes = await fetch(
    `${SUPABASE_URL}/rest/v1/blog_posts?or=(title_en.eq.${encodeURIComponent(titleEn)},original_url.eq.${encodeURIComponent(story.url)})&select=id`,
    { headers: { 'apikey': ANON_KEY, 'Authorization': `Bearer ${ANON_KEY}`, 'Prefer': 'representation' } }
  );
  let isDup = false;
  try {
    const dupData = await dupCheckRes.json();
    if (dupData && dupData.length > 0) isDup = true;
  } catch (e) {}

  if (isDup) {
    log(`  [SKIP] Already exists: "${titleEn}"`);
    return;
  }

  // Fetch article text, fallback to RSS description if unavailable
  let articleText = await fetchArticleText(story.url);
  let usingFallback = false;
  if (!articleText) {
    if (story.desc && story.desc.length > 50) {
      articleText = story.desc;
      usingFallback = true;
      log(`  [FALLBACK] Using RSS description (${articleText.length} chars)`);
    } else {
      log(`  No article text, skipping`);
      return;
    }
  } else {
    log(`  Article fetched (${articleText.length} chars), summarizing...`);
  }

  // Step 1: Summarize article
  let contentEn;
  try {
    if (usingFallback) {
      contentEn = await summarizer.complete(
        `Write the longest and most detailed English summary possible from this short description. Try to expand on every point mentioned:\n\n${articleText.substring(0, 1500)}`,
        'You are a tech writer. Write the longest, most detailed summary possible. Do not abbreviate or simplify.'
      );
    } else {
      contentEn = await summarizer.complete(
        `Write a detailed English summary, at least 300 characters, plain prose:\n\n${articleText.substring(0, 3000)}`,
        'You are a tech writer. Write clear, detailed summaries.'
      );
    }
  } catch (err) {
    log(`  [ERROR] Summarization failed: ${err.message}`);
    return;
  }

  if (!contentEn) {
    log(`  Summarization failed, skipping`);
    return;
  }

  const cleanedContentEn = contentEn
    .replace(/^>\s*/gm, '').replace(/^#{1,6}\s*/gm, '')
    .replace(/\*\*(.*?)\*\*/g, '$1').replace(/\*(.*?)\*/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/^- {1,3}/gm, '').replace(/^[\s]*[-*_]{3,}\s*$/gm, '')
    .replace(/\n{3,}/g, '\n\n').trim();

  if (cleanedContentEn.length < (usingFallback ? 80 : 200)) {
    log(`  [SKIP] Summary too short (${cleanedContentEn.length}), need ${usingFallback ? 80 : 200}+`);
    return;
  }

  log(`  EN: ${cleanedContentEn.substring(0, 60)}...`);

  // Step 2: Translate (minimax only)
  let titleZh, contentZh;
  let titleZhMinimax, contentZhMinimax;

  try {
    titleZh = await translator.complete(
      `Translate to Chinese: ${story.title}`,
      "You are a professional translator. Output only the Chinese translation."
    );
    contentZh = await translator.complete(
      `Translate to Chinese. Only output Chinese, nothing else:\n${cleanedContentEn.substring(0, 1500)}`,
      "You are a professional translator."
    );
  } catch (err) {
    log(`  [ERROR] Translation failed: ${err.message}`);
    return;
  }

  titleZhMinimax = titleZh;
  contentZhMinimax = contentZh;

  if (!contentZh || contentZh.length < 50) {
    log(`  [SKIP] Translation too short or failed`);
    return;
  }

  await upsertBlogPost(story, {
    titleEn: titleEn,
    titleZh,
    contentEn: cleanedContentEn,
    contentZh,
    titleZhMinimax, titleZhDoubao: null,
    titleTranslationScore: TRANSLATOR_PROVIDER === 'both' ? titleScore : null,
    titleWinner: TRANSLATOR_PROVIDER === 'both' ? titleWinner : TRANSLATOR_PROVIDER,
    contentZhMinimax, contentZhDoubao: null,
    contentTranslationScore: TRANSLATOR_PROVIDER === 'both' ? contentScore : null,
    contentWinner: TRANSLATOR_PROVIDER === 'both' ? contentWinner : TRANSLATOR_PROVIDER,
    source,
    categoryId: cfg?.category_id,
    usingFallback
  });

  await new Promise(r => setTimeout(r, 500));
}

// ---------- Horizon daily digest feed ----------
// Reads the JSON exported by horizon/export_tide_feed.py and inserts each item
// directly via upsertBlogPost, skipping tide's own Jina/minimax pipeline since
// Horizon already produced bilingual titles and summaries.
async function syncHorizonFeed(count) {
  const feedPath = env.HORIZON_FEED_FILE || 'horizon/feed.json';
  if (!existsSync(feedPath)) {
    log(`  [SKIP] Horizon feed not found: ${feedPath}`);
    return 0;
  }

  let feed;
  try {
    feed = JSON.parse(readFileSync(feedPath, 'utf8'));
  } catch (err) {
    log(`  [ERROR] Invalid Horizon feed JSON: ${err.message}`);
    return 0;
  }

  // If the feed is stale (older than HORIZON_FEED_MAX_AGE_HOURS), skip it to
  // avoid republishing yesterday's digest on a failed Horizon CI run.
  const maxAgeHours = parseFloat(env.HORIZON_FEED_MAX_AGE_HOURS || '48');
  if (maxAgeHours > 0 && feed.generated_at) {
    const ageHours = (Date.now() - new Date(feed.generated_at).getTime()) / 3600000;
    if (Number.isFinite(ageHours) && ageHours > maxAgeHours) {
      log(`  [SKIP] Horizon feed is stale (${ageHours.toFixed(1)}h old)`);
      return 0;
    }
  }

  const items = Array.isArray(feed.items) ? feed.items : [];
  log(`  Horizon feed: ${items.length} items (run=${feed.run_id || 'unknown'})`);

  const categoryId = SOURCES.horizon?.category_id || 'd4e5f6a7-b8c9-4012-9abc-def012345678';
  let added = 0;
  for (const item of items.slice(0, count)) {
    if (!item || !item.original_url || !item.title_en || !item.title_zh ||
        !item.content_en || !item.content_zh) {
      log(`  [SKIP] Incomplete Horizon item: ${item?.original_url || '(no url)'}`);
      continue;
    }

    // Append Horizon's editorial score when available.
    const scoreLine = item.score !== null && item.score !== undefined
      ? `\n\nHorizon 评分：${item.score}/10${item.profile ? ` · 分类：${item.profile}` : ''}`
      : '';
    const contentEn = `${item.content_en.trim()}${scoreLine ? `\n\nHorizon score: ${item.score}/10${item.profile ? ` (${item.profile})` : ''}` : ''}`;
    const contentZh = `${item.content_zh.trim()}${scoreLine}`;

    const inserted = await upsertBlogPost(
      { url: item.original_url, title: item.title_en, desc: contentEn },
      {
        titleEn: item.title_en.trim(),
        titleZh: item.title_zh.trim(),
        contentEn,
        contentZh,
        // The zh text is Horizon's own translation, so it is what belongs in
        // the *_minimax columns. The winner columns stay null: they record
        // which translation provider won a race, and no race happened here.
        titleZhMinimax: item.title_zh.trim(),
        contentZhMinimax: item.content_zh.trim(),
        titleWinner: null,
        contentWinner: null,
        source: 'horizon',
        categoryId,
        usingFallback: true
      }
    );
    if (inserted) added++;
    await new Promise(r => setTimeout(r, 300));
  }
  log(`  Horizon sync done: ${added} added, ${items.slice(0, count).length - added} skipped`);
  return added;
}

// ---------- Main ----------
async function main() {
  // Rebuild the static artifacts without running a sync and without touching
  // the database: TIDE_STATIC_ONLY=1 node sync-all.js
  if (process.env.TIDE_STATIC_ONLY === '1') {
    await generateStaticIndex();
    return;
  }

  const args = process.argv.slice(2);
  const countArg = args.find(a => !a.startsWith('--'));
  const count = countArg ? parseInt(countArg, 10) : 5;
  const loopHours = parseFloat(args.find(a => a.startsWith('--loop='))?.split('=')[1] || '0');
  const sourceArg = args.find(a => a.startsWith('--source='))?.split('=')[1] || 'all';
  const intervalMs = loopHours > 0 ? loopHours * 60 * 60 * 1000 : 0;

  log(`[PROVIDERS] summarizer=${SUMMARIZER_PROVIDER}, translator=${TRANSLATOR_PROVIDER}`);

  let summarizer, translator, minimaxTranslator;
  try {
    summarizer = await createProvider(SUMMARIZER_PROVIDER);
    translator = await createProvider(TRANSLATOR_PROVIDER);
    minimaxTranslator = await createProvider('minimax');
  } catch (err) {
    console.error(`[PROVIDER ERROR] Failed to initialize providers: ${err.message}`);
    process.exit(1);
  }

  const sourcesToFetch = sourceArg === 'all' ? Object.keys(SOURCES) : sourceArg.split(',');

  async function run() {
    log(`\n[${new Date().toISOString()}] Starting sync for: ${sourcesToFetch.join(', ')}`);

    for (const source of sourcesToFetch) {
      const cfg = SOURCES[source];
      if (!cfg) {
        log(`Unknown source: ${source}`);
        continue;
      }

      log(`\n--- ${cfg.name} (${source}) ---`);

      let stories = [];
      try {
        if (cfg.parseFn === 'horizon') {
          await syncHorizonFeed(count);
          stories = [];
        } else if (source === 'hn') {
          stories = await fetchHNStories(count);
        } else if (cfg.parseFn === 'scrape') {
          stories = await fetchScrape(source, count);
        } else {
          stories = await fetchRSS(source, count);
        }
      } catch (err) {
        log(`  [ERROR] Failed to fetch from ${source}: ${err.message}`);
        continue;
      }

      log(`Got ${stories.length} stories`);

      for (const story of stories) {
        log(`Processing: ${story.title}`);
        await processStory(story, source, { summarizer, translator, minimaxTranslator });
      }
    }

    log(`\n[${new Date().toISOString()}] Done!`);
    await generateStaticIndex();
  }

  await run();

  if (intervalMs > 0) {
    log(`\nScheduled to run every ${loopHours}h. Press Ctrl+C to stop.`);
    setInterval(run, intervalMs);
  }
}

// ---------- Generate static index.html from latest DB posts ----------
function escapeHtml(text) {
  return (text || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

function formatDate(dateStr) {
  return new Date(dateStr).toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' });
}

function decodeHtmlEntities(text) {
  return text.replace(/&(#\d+|#x[0-9a-fA-F]+|[a-zA-Z]+);/g, (match) => {
    const entities = {
      '&amp;': '&', '&lt;': '<', '&gt;': '>', '&quot;': '"',
      '&#39;': "'", '&apos;': "'", '&#8217;': "'", '&#8212;': '—',
      '&#8220;': '"', '&#8221;': '"', '&#8230;': '…', '&nbsp;': ' ',
      '&ndash;': '–', '&mdash;': '—',
      '&ldquo;': '"', '&rdquo;': '"', '&hellip;': '…'
    };
    if (entities[match]) return entities[match];
    if (match.startsWith('&#x')) return String.fromCharCode(parseInt(match.slice(2), 16));
    if (match.startsWith('&#')) return String.fromCharCode(parseInt(match.slice(2), 10));
    return match;
  });
}

function sanitizeString(s) {
  if (typeof s !== 'string') return s;
  return decodeHtmlEntities(s.replace(/\ufffd/g, ' '));
}

async function generateStaticIndex() {
  log('[STATIC] Generating posts.json...');

  // Fetch latest 30 posts from Supabase
  let url = `${SUPABASE_URL}/rest/v1/blog_posts?select=*,categories(id,title,sort_order)&order=created_at.desc&limit=30`;
  const res = await fetchWithRetry(url, {
    headers: { 'apikey': ANON_KEY, 'Authorization': `Bearer ${ANON_KEY}` }
  });
  const posts = await res.json();

  // The list view only needs a title, a category and a short excerpt. The
  // bodies go into one file per post under posts/, so opening a post
  // downloads that post alone instead of the whole bundle. Every page load
  // stays small.
  // The longest excerpt each language mode can ask for: 200 characters of
  // English ("all" mode) and 150 of Chinese (the default view).
  const EXCERPT_EN = 200;
  const EXCERPT_ZH = 150;
  const categoryTitle = c => (c ? { title: c.title } : null);

  const listPosts = posts.map(p => ({
    id: p.id,
    title: sanitizeString(p.title),
    title_en: sanitizeString(p.title_en),
    title_zh: sanitizeString(p.title_zh),
    excerpt_en: sanitizeString(p.content_en || '').substring(0, EXCERPT_EN),
    excerpt_zh: sanitizeString(p.content_zh || '').substring(0, EXCERPT_ZH),
    source: p.source,
    created_at: p.created_at,
    categories: categoryTitle(p.categories)
  }));

  writeFileSync('posts.json', JSON.stringify({
    updated: new Date().toISOString(),
    posts: listPosts
  }));
  log('[STATIC] Written posts.json with ' + listPosts.length + ' posts');

  // One file per post. Stale files are pruned here and by the deploy rsync.
  if (!existsSync('posts')) mkdirSync('posts');
  const keep = new Set(posts.map(p => `${p.id}.json`));
  for (const f of readdirSync('posts')) {
    if (!keep.has(f)) unlinkSync(`posts/${f}`);
  }
  for (const p of posts) {
    const post = {
      id: p.id,
      title: sanitizeString(p.title),
      title_en: sanitizeString(p.title_en),
      title_zh: sanitizeString(p.title_zh),
      content_en: sanitizeString(p.content_en),
      content_zh: sanitizeString(p.content_zh),
      source: p.source,
      created_at: p.created_at,
      original_url: p.original_url,
      categories: categoryTitle(p.categories)
    };
    writeFileSync(`posts/${p.id}.json`, JSON.stringify(post));
  }
  log('[STATIC] Written ' + posts.length + ' post files to posts/');

  // Per-category static files: so a tab click loads a local file instead of
  // waiting ~2s for the Supabase API. The "all" tab already uses posts.json;
  // this extends the same speed to every other tab.
  //
  // Filter by category_id (not categories.title): filtering on a joined
  // table's column leaves the joined data null in the response.
  const catMap = {};
  for (const p of posts) {
    if (p.categories?.title && p.categories?.id) {
      catMap[p.categories.title] = p.categories.id;
    }
  }
  for (const [catTitle, catId] of Object.entries(catMap)) {
    const catRes = await fetchWithRetry(
      `${SUPABASE_URL}/rest/v1/blog_posts?select=*,categories(id,title,sort_order)&category_id=eq.${catId}&order=created_at.desc&limit=30`,
      { headers: { 'apikey': ANON_KEY, 'Authorization': `Bearer ${ANON_KEY}` } }
    );
    const catPosts = await catRes.json();
    const catList = catPosts.map(p => ({
      id: p.id,
      title: sanitizeString(p.title),
      title_en: sanitizeString(p.title_en),
      title_zh: sanitizeString(p.title_zh),
      excerpt_en: sanitizeString(p.content_en || '').substring(0, EXCERPT_EN),
      excerpt_zh: sanitizeString(p.content_zh || '').substring(0, EXCERPT_ZH),
      source: p.source,
      created_at: p.created_at,
      categories: categoryTitle(p.categories)
    }));
    writeFileSync(`posts-${catTitle}.json`, JSON.stringify({
      updated: new Date().toISOString(),
      posts: catList
    }));
    log(`[STATIC] Written posts-${catTitle}.json with ${catList.length} posts`);
  }
}

main();
