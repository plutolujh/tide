import { test, beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { aiAskResponse, extractArticleText, resetAiState } from './ai.js';

const tmpRoot = mkdtempSync(join(tmpdir(), 'tide-ai-test-'));
mkdirSync(join(tmpRoot, 'demo-post'), { recursive: true });
writeFileSync(
  join(tmpRoot, 'demo-post', 'index.html'),
  `<!doctype html><html><head><title>测试文章</title></head><body>
    <nav class="tide-topbar"><a href="/">潮汐</a></nav>
    <section class="container"><h1>标题</h1><p>这是一段用于测试的正文内容。</p><script>alert(1)</script></section>
    <footer class="tide-article-footer">页脚</footer>
  </body></html>`
);

beforeEach(() => {
  resetAiState();
});

test('extractArticleText strips scripts and keeps title + body', () => {
  const out = extractArticleText(
    '<title>A &amp; B</title><section class="container"><p>Hello</p><script>bad()</script></section><footer class="tide-article-footer">Footer</footer>'
  );
  assert.equal(out.title, 'A & B');
  assert.equal(out.text, 'Hello');
  assert.ok(!out.text.includes('bad'));
  assert.ok(!out.text.includes('Footer'));
});

test('returns 503 when GEMINI_API_KEY is missing', async () => {
  const res = await aiAskResponse({
    slug: 'demo-post',
    question: '总结一下',
    articleRoot: tmpRoot,
  });
  assert.equal(res.status, 503);
});

test('rejects invalid slugs and path traversal attempts', async () => {
  for (const bad of ['', '../etc/passwd', 'demo/sub', 'DEMO', 'a b']) {
    const res = await aiAskResponse({
      slug: bad,
      question: '总结一下',
      apiKey: 'test-key',
      articleRoot: tmpRoot,
    });
    assert.equal(res.status, 400, `slug=${bad} should be 400`);
  }
});

test('returns 404 for unknown article slug', async () => {
  const res = await aiAskResponse({
    slug: 'no-such-article',
    question: '总结一下',
    apiKey: 'test-key',
    articleRoot: tmpRoot,
  });
  assert.equal(res.status, 404);
});

test('rejects empty or overly long questions', async () => {
  const empty = await aiAskResponse({
    slug: 'demo-post',
    question: '   ',
    apiKey: 'test-key',
    articleRoot: tmpRoot,
  });
  assert.equal(empty.status, 400);

  const tooLong = await aiAskResponse({
    slug: 'demo-post',
    question: 'a'.repeat(501),
    apiKey: 'test-key',
    articleRoot: tmpRoot,
  });
  assert.equal(tooLong.status, 400);
});

test('calls Gemini API with article context and returns answer', async () => {
  let capturedUrl = '';
  let capturedHeaders = null;
  let capturedBody = null;

  const fakeFetch = async (url, init) => {
    capturedUrl = url;
    capturedHeaders = init.headers;
    capturedBody = JSON.parse(init.body);
    return {
      ok: true,
      async json() {
        return {
          candidates: [{ content: { parts: [{ text: '这篇文章讲了测试正文。' }] } }],
        };
      },
    };
  };

  const res = await aiAskResponse({
    slug: 'demo-post',
    question: '这篇文章讲了什么？',
    history: [{ role: 'user', text: 'hi' }, { role: 'model', text: 'hello' }],
    ip: '1.2.3.4',
    apiKey: 'secret-key',
    model: 'gemini-3.5-flash-lite',
    articleRoot: tmpRoot,
    fetchImpl: fakeFetch,
  });

  assert.equal(res.status, 200);
  assert.equal(res.body.answer, '这篇文章讲了测试正文。');
  assert.equal(res.body.model, 'gemini-3.5-flash-lite');
  assert.ok(capturedUrl.includes('/v1beta/models/gemini-3.5-flash-lite:generateContent'));
  assert.equal(capturedHeaders['x-goog-api-key'], 'secret-key');
  assert.ok(capturedBody.system_instruction.parts[0].text.includes('这是一段用于测试的正文内容'));
  assert.equal(capturedBody.contents.length, 3);
});

test('enforces per-minute rate limit per IP', async () => {
  const fakeFetch = async () => ({
    ok: true,
    async json() {
      return { candidates: [{ content: { parts: [{ text: 'ok' }] } }] };
    },
  });

  const now = 1_700_000_000_000;
  for (let i = 0; i < 6; i++) {
    const r = await aiAskResponse({
      slug: 'demo-post',
      question: `q${i}`,
      ip: '9.9.9.9',
      apiKey: 'k',
      articleRoot: tmpRoot,
      fetchImpl: fakeFetch,
      now: now + i * 1000,
    });
    assert.equal(r.status, 200);
  }

  const blocked = await aiAskResponse({
    slug: 'demo-post',
    question: 'q-over',
    ip: '9.9.9.9',
    apiKey: 'k',
    articleRoot: tmpRoot,
    fetchImpl: fakeFetch,
    now: now + 7000,
  });
  assert.equal(blocked.status, 429);
});

test('returns 502 without leaking upstream details on Gemini failure', async () => {
  const fakeFetch = async () => ({ ok: false, status: 500 });
  const res = await aiAskResponse({
    slug: 'demo-post',
    question: '总结',
    apiKey: 'k',
    articleRoot: tmpRoot,
    fetchImpl: fakeFetch,
  });
  assert.equal(res.status, 502);
  assert.ok(res.body.error);
});
