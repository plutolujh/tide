/**
 * 微信 JS-SDK 签名。
 *
 * 微信的 JS-SDK 要用签名把「这一页」和「这个公众号」绑起来：服务端把
 * jsapi_ticket、nonceStr、timestamp、url 四个值按字典序拼成一行，取 sha1，
 * 浏览器拿这行签名去 wx.config。没有这一步，wx.updateTimelineShareData
 * 不会生效 —— 分享出去的卡片是空白的。
 *
 * jsapi_ticket 两小时有效，缓存在内存里，别把接口打到微信去。
 *
 * 没有公众号凭据时这套什么都不做（见 sync-server.js）：接口返回 404，
 * 页面上的分享退回到「二维码 + 复制链接」那一层。
 */

import { createHash, randomBytes } from 'crypto';

// 微信给 jsapi_ticket 的有效期是 7200 秒。留一点余量，别用过期的那张。
const TICKET_TTL_MS = 7200 * 1000 - 60 * 1000;

let ticketCache = { ticket: '', expires: 0 };

/** 签名：四个值按字典序排好，拼成 key=value&… ，取 sha1。 */
export function signJsapi({ ticket, nonceStr, timestamp, url }) {
  const raw = [
    `jsapi_ticket=${ticket}`,
    `nonceStr=${nonceStr}`,
    `timestamp=${timestamp}`,
    `url=${url}`,
  ].join('&');
  return createHash('sha1').update(raw, 'utf8').digest('hex');
}

/** 随机串。微信只要求 16 位以内的随机字符串。 */
export function makeNonceStr() {
  return randomBytes(8).toString('hex');
}

/**
 * 拿一张可用的 jsapi_ticket。优先用缓存里的。
 * @param {{appId:string, secret:string, fetchImpl?:typeof fetch}} opts
 */
export async function getJsapiTicket({ appId, secret, fetchImpl = fetch }) {
  const now = Date.now();
  if (ticketCache.ticket && ticketCache.expires > now) return ticketCache.ticket;

  const tokenRes = await fetchImpl(
    `https://api.weixin.qq.com/cgi-bin/token?grant_type=client_credential&appid=${encodeURIComponent(appId)}&secret=${encodeURIComponent(secret)}`
  );
  const tokenJson = await tokenRes.json();
  if (tokenJson.errcode || !tokenJson.access_token) {
    throw new Error(`wechat token failed: ${tokenJson.errcode || 'no access_token'} ${tokenJson.errmsg || ''}`.trim());
  }

  const ticketRes = await fetchImpl(
    `https://api.weixin.qq.com/cgi-bin/ticket/getticket?access_token=${encodeURIComponent(tokenJson.access_token)}`
  );
  const ticketJson = await ticketRes.json();
  if (ticketJson.errcode || !ticketJson.ticket) {
    throw new Error(`wechat ticket failed: ${ticketJson.errcode || 'no ticket'} ${ticketJson.errmsg || ''}`.trim());
  }

  ticketCache = { ticket: ticketJson.ticket, expires: now + TICKET_TTL_MS };
  return ticketCache.ticket;
}

/** 测试用：把缓存清掉。 */
export function resetTicketCache() {
  ticketCache = { ticket: '', expires: 0 };
}

/**
 * 给一个页面地址算一份配置，浏览器拿去 wx.config。
 * @param {{appId:string, secret:string, url:string, fetchImpl?:typeof fetch}} opts
 */
export async function createJsapiConfig({ appId, secret, url, fetchImpl = fetch }) {
  const ticket = await getJsapiTicket({ appId, secret, fetchImpl });
  const timestamp = Math.floor(Date.now() / 1000);
  const nonceStr = makeNonceStr();
  return {
    appId,
    timestamp,
    nonceStr,
    url,
    signature: signJsapi({ ticket, nonceStr, timestamp, url }),
  };
}

// 只有本站的地址能签名 —— 这个接口不该变成「什么都能签」的机器。
const SITE_HOSTS = ['hao123456.cn'];

function hostOf(url) {
  try {
    return new URL(url).hostname.toLowerCase();
  } catch {
    return '';
  }
}

/**
 * 接口的逻辑，与 express 无关 —— 这样能直接测。
 *
 * 没有公众号凭据就 404：页面上的分享会自动退回到二维码那一层，
 * 别的访客什么都感觉不到。
 *
 * @param {{url:string, appId?:string, secret?:string, fetchImpl?:typeof fetch}} opts
 * @returns {Promise<{status:number, body:object}>}
 */
export async function jsapiResponse({ url, appId, secret, fetchImpl = fetch }) {
  if (!appId || !secret) {
    return { status: 404, body: { error: 'wechat js-sdk is not configured' } };
  }

  const host = hostOf(url);
  const onSite = SITE_HOSTS.some((h) => host === h || host.endsWith(`.${h}`));
  if (!host || !onSite) {
    return { status: 400, body: { error: 'url is not on this site' } };
  }

  try {
    const config = await createJsapiConfig({ appId, secret, url, fetchImpl });
    return { status: 200, body: config };
  } catch {
    // 微信那边出错了不告诉访客细节 —— 只说签名没成。
    return { status: 502, body: { error: 'wechat signing failed' } };
  }
}
