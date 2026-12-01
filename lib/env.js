/**
 * Shared secret loading.
 *
 * The secret file lives OUTSIDE the web root (/etc/tide/tide.env on the VPS)
 * so that a web server can never serve it. The web root used to hold
 * /var/www/tide/.env, which made the keys readable at
 * https://hao123456.cn/.env -- anything the browser can fetch, anyone can
 * fetch.
 *
 * Lookup order:
 *   1. process.env           -- systemd EnvironmentFile=, CI environment
 *   2. $TIDE_ENV_FILE        -- explicit path override
 *   3. /etc/tide/tide.env    -- production default
 *   4. ./.env                -- local development fallback
 *
 * The first candidate that exists wins for the file; values already present
 * in process.env always win over the file, so an explicit environment
 * (systemd, CI) is never silently overridden by a stale file.
 */

import { readFileSync, existsSync } from 'fs';

const CANDIDATES = [
  process.env.TIDE_ENV_FILE,
  '/etc/tide/tide.env',
  '.env',
].filter(Boolean);

function parse(text) {
  const env = {};
  for (const line of text.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx <= 0) continue;
    const key = trimmed.slice(0, idx).trim();
    if (!key) continue;
    let val = trimmed.slice(idx + 1).trim();
    if (val.length >= 2 && val.startsWith('"') && val.endsWith('"')) {
      val = val.slice(1, -1);
    }
    env[key] = val;
  }
  return env;
}

export function loadEnv() {
  const env = {};

  for (const candidate of CANDIDATES) {
    try {
      if (!existsSync(candidate)) continue;
      Object.assign(env, parse(readFileSync(candidate, 'utf8')));
      break;
    } catch {
      // Unreadable candidate -- try the next one.
    }
  }

  // The environment always wins over the file.
  for (const [key, val] of Object.entries(process.env)) {
    if (val !== undefined && val !== '') env[key] = val;
  }

  return env;
}
