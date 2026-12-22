/**
 * 读者 AI 助手后端（基于 Gemini REST API）。
 *
 * 设计原则：
 * 1. 只回答「本站这篇文章」的问题 —— 后端自己根据 slug 从磁盘读正文，
 *    不接受前端任意塞入大段上下文，避免接口被白嫖成通用代理。
 * 2. IP 滑动窗口限流（每分钟 + 每日两道上限），防止配额被刷爆。
 * 3. 没有配 GEMINI_API_KEY 时返回 503，页面给出温和提示，不影响阅读。
 */

import { existsSync, readFileSync } from 'fs';
import { join, resolve, sep } from 'path';

const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const DEFAULT_BASE_URL = 'https://generativelanguage.googleapis.com';

const MAX_QUESTION_CHARS = 500;
const MAX_HISTORY_TURNS = 6;
const MAX_HISTORY_ITEM_CHARS = 1200;
const MAX_ARTICLE_CHARS = 28000;

const RATE_WINDOW_MIN_MS = 60 * 1000;
const RATE_LIMIT_PER_MIN = 6;
const RATE_WINDOW_DAY_MS = 24 * 60 * 60 * 1000;
const RATE_LIMIT_PER_DAY = 40;
const MAX_TRACKED_IPS = 2000;

const SLUG_RE = /^[a-z0-9][a-z0-9-]{0,120}$/;

const articleCache = new Map();
const rateStore = new Map();

function decodeEntities(text) {
  return text
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'");
}

/**
 * 从文章页 HTML 里抽出标题与纯文本正文。
 * 只取 <section class="container"> 到页脚之间的正文，避开顶栏和脚本。
 */
export function extractArticleText(html) {
  const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeEntities(titleMatch[1]).trim() : '';

  let body = html;
  const start = html.indexOf('<section class="container"');
  if (start !== -1) {
    const end = html.indexOf('<footer class="tide-article-footer">', start);
    body = end !== -1 ? html.slice(start, end) : html.slice(start);
  }

  const text = decodeEntities(
    body
      .replace(/<script\b[^>]*>[\s\S]*?<\/script>/gi, ' ')
      .replace(/<style\b[^>]*>[\s\S]*?<\/style>/gi, ' ')
      .replace(/<svg\b[^>]*>[\s\S]*?<\/svg>/gi, ' ')
      .replace(/<\/(p|div|h[1-6]|li|blockquote|pre|tr|section)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .replace(/[ \t\r]+/g, ' ')
    .replace(/\n[ \t]+/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();

  return {
    title,
    text: text.slice(0, MAX_ARTICLE_CHARS),
  };
}

function readArticle(slug, articleRoot) {
  const root = resolve(articleRoot);
  const filePath = resolve(root, slug, 'index.html');
  if (!filePath.startsWith(root + sep)) return null;
  if (!existsSync(filePath)) return null;

  const cacheKey = filePath;
  if (articleCache.has(cacheKey)) return articleCache.get(cacheKey);

  const html = readFileSync(filePath, 'utf8');
  const extracted = extractArticleText(html);
  articleCache.set(cacheKey, extracted);
  return extracted;
}

/** 检查并记录 IP 限流。返回 null 表示放行，否则返回提示文案。 */
export function checkRateLimit(ip, now = Date.now()) {
  const key = String(ip || 'unknown').trim() || 'unknown';

  if (rateStore.size > MAX_TRACKED_IPS) {
    for (const [k, stamps] of rateStore) {
      const fresh = stamps.filter((t) => now - t < RATE_WINDOW_DAY_MS);
      if (fresh.length) rateStore.set(k, fresh);
      else rateStore.delete(k);
    }
  }

  const prev = rateStore.get(key) || [];
  const dayStamps = prev.filter((t) => now - t < RATE_WINDOW_DAY_MS);
  const minStamps = dayStamps.filter((t) => now - t < RATE_WINDOW_MIN_MS);

  if (minStamps.length >= RATE_LIMIT_PER_MIN) {
    return '提问太频繁，请稍等一分钟再试。';
  }
  if (dayStamps.length >= RATE_LIMIT_PER_DAY) {
    return '今天的免费提问次数已用完，明天再来吧。';
  }

  dayStamps.push(now);
  rateStore.set(key, dayStamps);
  return null;
}

/** 测试用：清空缓存与限流记录。 */
export function resetAiState() {
  articleCache.clear();
  rateStore.clear();
}

function sanitizeHistory(raw) {
  if (!Array.isArray(raw)) return [];
  const out = [];
  for (const item of raw.slice(-MAX_HISTORY_TURNS)) {
    if (!item || typeof item !== 'object') continue;
    const role = item.role === 'model' ? 'model' : item.role === 'user' ? 'user' : null;
    const text = typeof item.text === 'string' ? item.text.trim() : '';
    if (!role || !text) continue;
    out.push({
      role,
      parts: [{ text: text.slice(0, MAX_HISTORY_ITEM_CHARS) }],
    });
  }
  return out;
}

/**
 * 处理 POST /api/ai/ask 的核心逻辑，与 Express 解耦以便单测。
 */
export async function aiAskResponse({
  slug,
  question,
  history = [],
  ip = 'unknown',
  apiKey,
  model = DEFAULT_MODEL,
  baseUrl = DEFAULT_BASE_URL,
  articleRoot = join(process.cwd(), 'article'),
  fetchImpl = fetch,
  now = Date.now(),
}) {
  if (!apiKey) {
    return { status: 503, body: { error: 'AI 助手尚未配置，请联系站长开启。' } };
  }

  const cleanSlug = typeof slug === 'string' ? slug.trim() : '';
  if (!SLUG_RE.test(cleanSlug)) {
    return { status: 400, body: { error: '无效的文章标识。' } };
  }

  const cleanQuestion = typeof question === 'string' ? question.trim() : '';
  if (!cleanQuestion) {
    return { status: 400, body: { error: '请输入你想问的问题。' } };
  }
  if (cleanQuestion.length > MAX_QUESTION_CHARS) {
    return { status: 400, body: { error: `问题不能超过 ${MAX_QUESTION_CHARS} 字。` } };
  }

  const article = readArticle(cleanSlug, articleRoot);
  if (!article || !article.text) {
    return { status: 404, body: { error: '找不到这篇文章的正文。' } };
  }

  const limitErr = checkRateLimit(ip, now);
  if (limitErr) {
    return { status: 429, body: { error: limitErr } };
  }

  const useModel = (model || DEFAULT_MODEL).trim();
  const rootUrl = (baseUrl || DEFAULT_BASE_URL).replace(/\/+$/, '');
  const endpoint = `${rootUrl}/v1beta/models/${encodeURIComponent(useModel)}:generateContent`;

  const systemText = [
    '你是「潮汐 · Tides」博客的文章阅读助手。',
    '请严格基于下面提供的文章内容回答读者的问题，回答要清晰、简洁、有条理。',
    '默认使用与读者提问相同的语言（中文提问用中文，英文提问用英文）。',
    '如果读者问到文章中未提及的内容，请明确说明文中没有提到，不要编造。',
    '输出为纯文本加简单 Markdown（列表、加粗、行内代码），不要使用 LaTeX 或数学公式语法（例如 $\\rightarrow$），箭头等符号请直接写 →、×、≤ 这类 Unicode 字符。',
    '',
    `文章标题：${article.title || cleanSlug}`,
    '--- 文章正文 ---',
    article.text,
  ].join('\n');

  const contents = [
    ...sanitizeHistory(history),
    { role: 'user', parts: [{ text: cleanQuestion }] },
  ];

  try {
    const res = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey,
      },
      body: JSON.stringify({
        system_instruction: { parts: [{ text: systemText }] },
        contents,
        generationConfig: {
          temperature: 0.4,
          maxOutputTokens: 1200,
        },
      }),
    });

    if (!res.ok) {
      return { status: 502, body: { error: 'AI 服务暂时不可用，请稍后再试。' } };
    }

    const data = await res.json();
    const parts = data?.candidates?.[0]?.content?.parts || [];
    const answer = parts
      .map((p) => (typeof p.text === 'string' ? p.text : ''))
      .join('')
      .trim();

    if (!answer) {
      return { status: 502, body: { error: 'AI 没有返回内容，请换个问法再试。' } };
    }

    return { status: 200, body: { answer, model: useModel } };
  } catch {
    return { status: 502, body: { error: '连接 AI 服务失败，请稍后再试。' } };
  }
}
