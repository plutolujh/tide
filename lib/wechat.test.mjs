/**
 * 微信 JS-SDK 签名的自检。
 *
 * 签名算错了不会报错，只会让分享卡片是空白的 —— 所以这里把算法的每一步
 * 都钉住：参数的顺序、哈希的值、票据的缓存。
 *
 * Run: node --test lib/wechat.test.mjs
 */

import { test } from 'node:test';
import assert from 'node:assert/strict';
import {
  signJsapi,
  makeNonceStr,
  getJsapiTicket,
  createJsapiConfig,
  jsapiResponse,
  resetTicketCache,
} from './wechat.js';

test('the signature is sha1 over the four values in alphabetical order', () => {
  // 微信的算法：jsapi_ticket、nonceStr、timestamp、url 按字典序拼成
  // key=value&key=value…，取 sha1。这串固定的期望值是算法的锚 ——
  // 改了拼接顺序或换了哈希函数，这里就会红。
  const sig = signJsapi({
    ticket: 'TICKET',
    nonceStr: 'NONCE',
    timestamp: '1234567890',
    url: 'https://blog.hao123456.cn/article/x/',
  });
  assert.equal(sig, '58ee3ec0848a237e81d874d28ee247e4a5cbcd9e');
});

test('the signature is 40 hex characters', () => {
  const sig = signJsapi({
    ticket: 'T',
    nonceStr: 'N',
    timestamp: '1',
    url: 'https://blog.hao123456.cn/',
  });
  assert.match(sig, /^[0-9a-f]{40}$/);
});

test('every part of the signature changes it', () => {
  const base = {
    ticket: 'TICKET',
    nonceStr: 'NONCE',
    timestamp: '1234567890',
    url: 'https://blog.hao123456.cn/article/x/',
  };
  const sig = signJsapi(base);
  for (const [key, value] of [
    ['ticket', 'OTHER'],
    ['nonceStr', 'OTHER'],
    ['timestamp', '9999999999'],
    ['url', 'https://blog.hao123456.cn/article/y/'],
  ]) {
    assert.notEqual(signJsapi({ ...base, [key]: value }), sig, `${key} 变了签名却没变`);
  }
});

test('the nonce is random and long enough', () => {
  const a = makeNonceStr();
  const b = makeNonceStr();
  assert.notEqual(a, b, '两次不该撞车');
  assert.ok(a.length >= 8 && a.length <= 32, `长度不对：${a.length}`);
  assert.match(a, /^[0-9a-f]+$/);
});

test('the ticket is fetched once and then reused', async () => {
  resetTicketCache();
  let calls = 0;
  const fetchImpl = async (url) => {
    calls++;
    if (url.includes('/cgi-bin/token')) {
      return { json: async () => ({ access_token: 'ACCESS' }) };
    }
    return { json: async () => ({ ticket: 'TICKET' }) };
  };

  const first = await getJsapiTicket({ appId: 'APP', secret: 'SECRET', fetchImpl });
  const second = await getJsapiTicket({ appId: 'APP', secret: 'SECRET', fetchImpl });

  assert.equal(first, 'TICKET');
  assert.equal(second, 'TICKET');
  // 两次调用只打了一次微信 —— 票据两小时才过期，不能每次都去要。
  assert.equal(calls, 2, '只该问一次 access_token 和一次 ticket');
});

test('a ticket that never arrives is an error, not a silent empty string', async () => {
  resetTicketCache();
  const fetchImpl = async () => ({ json: async () => ({ errcode: 40013, errmsg: 'invalid appid' }) });
  await assert.rejects(
    () => getJsapiTicket({ appId: 'APP', secret: 'SECRET', fetchImpl }),
    /40013/
  );
});

test('the config the browser gets has everything wx.config needs', async () => {
  resetTicketCache();
  const fetchImpl = async (url) => {
    if (url.includes('/cgi-bin/token')) {
      return { json: async () => ({ access_token: 'ACCESS' }) };
    }
    return { json: async () => ({ ticket: 'TICKET' }) };
  };

  const url = 'https://blog.hao123456.cn/article/x/';
  const cfg = await createJsapiConfig({ appId: 'APP', secret: 'SECRET', url, fetchImpl });

  assert.equal(cfg.appId, 'APP');
  assert.equal(cfg.url, url);
  assert.ok(Number.isInteger(cfg.timestamp), '时间戳要是整数秒');
  assert.ok(cfg.nonceStr.length >= 8);
  assert.match(cfg.signature, /^[0-9a-f]{40}$/);
  // 签名里用的就是这个随机串与时间戳。
  assert.equal(
    cfg.signature,
    signJsapi({ ticket: 'TICKET', nonceStr: cfg.nonceStr, timestamp: cfg.timestamp, url })
  );
});

// ---- 接口本身 ---------------------------------------------------------------

function fakeFetch(overrides = {}) {
  return async (url) => {
    if (url.includes('/cgi-bin/token')) {
      return { json: async () => overrides.token ?? { access_token: 'ACCESS' } };
    }
    return { json: async () => overrides.ticket ?? { ticket: 'TICKET' } };
  };
}

test('without credentials the endpoint answers 404', async () => {
  // 没配公众号凭据时，页面上的分享要能退回到二维码那一层 —— 所以这里必须是
  // 404（不是 500），前端才认得出「没配」这件事。
  const r = await jsapiResponse({
    url: 'https://blog.hao123456.cn/article/x/',
    appId: '',
    secret: '',
  });
  assert.equal(r.status, 404);
  assert.match(r.body.error, /not configured/);
});

test('the endpoint signs a page of this site', async () => {
  resetTicketCache();
  const url = 'https://blog.hao123456.cn/article/x/';
  const r = await jsapiResponse({
    url,
    appId: 'APP',
    secret: 'SECRET',
    fetchImpl: fakeFetch(),
  });
  assert.equal(r.status, 200);
  assert.equal(r.body.appId, 'APP');
  assert.equal(r.body.url, url);
  assert.match(r.body.signature, /^[0-9a-f]{40}$/);
});

test('the endpoint refuses to sign an address that is not ours', async () => {
  // 签名接口要是能签任意地址，就成了一台「什么都能签」的机器。
  resetTicketCache();
  for (const url of [
    'https://evil.example.com/article/x/',
    'https://hao123456.cn.evil.com/x/',
    'not a url',
  ]) {
    const r = await jsapiResponse({ url, appId: 'APP', secret: 'SECRET', fetchImpl: fakeFetch() });
    assert.equal(r.status, 400, `不该签：${url}`);
  }
});

test('a failure at WeChat comes back as 502, not a stack trace', async () => {
  resetTicketCache();
  const r = await jsapiResponse({
    url: 'https://blog.hao123456.cn/article/x/',
    appId: 'APP',
    secret: 'SECRET',
    fetchImpl: fakeFetch({ token: { errcode: 40013, errmsg: 'invalid appid' } }),
  });
  assert.equal(r.status, 502);
  assert.deepEqual(Object.keys(r.body), ['error']);
});
