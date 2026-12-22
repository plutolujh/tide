/**
 * Lightweight sync trigger server
 * POST /api/sync - triggers sync-all.js
 * Auth: Bearer token in Authorization header
 */

import express from 'express';
import { spawn } from 'child_process';
import { createHash, timingSafeEqual } from 'crypto';
import { loadEnv } from './lib/env.js';
import { jsapiResponse } from './lib/wechat.js';
import { aiAskResponse } from './lib/ai.js';

const app = express();
const PORT = 3001;

// Read the auth token from the environment (see lib/env.js for the lookup
// order). There is deliberately no fallback value: a service that starts
// without a token would accept the well-known default from an old build.
const env = loadEnv();
const validToken = env.SYNC_TOKEN;
if (!validToken) {
  console.error('[fatal] SYNC_TOKEN is not set -- refusing to start.');
  process.exit(1);
}

// Compare digests, not the tokens themselves. A plain string comparison
// leaks, through its running time, how many leading characters of the token
// an attacker guessed correctly. Hashing first also makes the two operands
// the same length, which timingSafeEqual requires.
const validTokenDigest = createHash('sha256').update(validToken, 'utf8').digest();

function tokenMatches(candidate) {
  const digest = createHash('sha256').update(candidate, 'utf8').digest();
  return timingSafeEqual(digest, validTokenDigest);
}

// CORS for frontend
app.use((req, res, next) => {
  res.header('Access-Control-Allow-Origin', '*');
  res.header('Access-Control-Allow-Headers', 'Authorization, Content-Type');
  if (req.method === 'OPTIONS') {
    return res.sendStatus(200);
  }
  next();
});

app.use(express.json());

// Auth middleware
function authenticate(req, res, next) {
  const auth = req.headers.authorization;
  if (!auth || !auth.startsWith('Bearer ')) {
    return res.status(401).json({ error: 'Missing auth token' });
  }
  const authToken = auth.slice(7);
  if (!tokenMatches(authToken)) {
    return res.status(403).json({ error: 'Invalid token' });
  }
  next();
}

// Sync endpoint
app.post('/api/sync', authenticate, (req, res) => {
  console.log(`[${new Date().toISOString()}] Sync triggered`);

  const child = spawn('node', ['sync-all.js', '5'], {
    cwd: process.cwd(),
    env: { ...process.env }
  });

  let output = '';

  child.stdout.on('data', (data) => {
    const text = data.toString();
    output += text;
    process.stdout.write(text);
  });

  child.stderr.on('data', (data) => {
    process.stderr.write(data.toString());
  });

  child.on('close', (code) => {
    console.log(`[${new Date().toISOString()}] Sync completed with code ${code}`);
    res.json({ success: code === 0, code, output: output.slice(-2000) });
  });

  child.on('error', (err) => {
    console.error(`[${new Date().toISOString()}] Sync failed: ${err.message}`);
    res.status(500).json({ error: err.message });
  });
});

// Health check
app.get('/health', (req, res) => {
  res.json({ status: 'ok' });
});

// 微信 JS-SDK 签名。
//
// 页面上点了「分享」、又确实在微信里时，会来问一份签名，好在 wx.config 里
// 把分享卡片（标题、封面）预置好。没有配公众号凭据时这个接口是 404 ——
// 页面自动退回到二维码那一层，不影响别人浏览。
app.get('/api/wechat/jsapi', async (req, res) => {
  const out = await jsapiResponse({
    url: String(req.query.url || ''),
    appId: env.WECHAT_APPID,
    secret: env.WECHAT_SECRET,
  });
  if (out.status !== 200) {
    console.error(`[wechat] ${out.status} ${out.body.error}`);
  }
  res.status(out.status).json(out.body);
});

// 读者 AI 助手（Gemini）：按 slug 从本地读文章正文，仅回答本站文章相关问题，带 IP 限流。
app.post('/api/ai/ask', async (req, res) => {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  const ip = String(req.headers['x-real-ip'] || forwarded || req.ip || 'unknown');
  const { slug, question, history } = req.body || {};
  const out = await aiAskResponse({
    slug,
    question,
    history,
    ip,
    apiKey: env.GEMINI_API_KEY,
    model: env.GEMINI_MODEL || undefined,
    baseUrl: env.GEMINI_BASE_URL || undefined,
  });
  if (out.status >= 500) {
    console.error(`[ai] ${out.status} ${out.body.error}`);
  }
  res.status(out.status).json(out.body);
});

// NOTE: the Cloudflare Web Analytics proxy used to live here.
// It was split into its own service on 2026-11-25 (see /var/www/analytics-api)
// so that dumuqiao's dashboard does not depend on this process.

// Bind to loopback only: nginx proxies to this service locally, and leaving
// it on all interfaces exposed /health and /api/sync directly to the
// internet, bypassing nginx. The standalone analytics-api service uses the
// same 127.0.0.1 binding.
app.listen(PORT, '127.0.0.1', () => {
  console.log(`Sync server listening on port ${PORT}`);
});
