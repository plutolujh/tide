/**
 * Tests for lib/env.js -- the secret loader.
 *
 * Run: node lib/env.test.js
 */

import { writeFileSync, mkdirSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';

const TMP = join(tmpdir(), `tide-env-test-${process.pid}`);
let failures = 0;

function check(name, actual, expected) {
  const ok = actual === expected;
  if (!ok) failures++;
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name}${ok ? '' : ` (got ${JSON.stringify(actual)}, want ${JSON.stringify(expected)})`}`);
}

async function main() {
  mkdirSync(TMP, { recursive: true });

  const file = join(TMP, 'custom.env');
  writeFileSync(file, 'SUPABASE_URL=https://example.test\nSYNC_TOKEN="quoted-token"\n# comment\nEMPTY=\n');

  // 1. Explicit override wins over every default path.
  process.env.TIDE_ENV_FILE = file;
  let env = (await import('./env.js?case=1')).loadEnv();
  check('TIDE_ENV_FILE is read', env.SUPABASE_URL, 'https://example.test');
  check('double quotes are stripped', env.SYNC_TOKEN, 'quoted-token');
  check('empty value is kept as empty', env.EMPTY, '');

  // 2. The environment beats the file.
  process.env.SUPABASE_URL = 'https://from-env.test';
  env = (await import('./env.js?case=2')).loadEnv();
  check('process.env overrides the file', env.SUPABASE_URL, 'https://from-env.test');
  delete process.env.SUPABASE_URL;

  // 3. A missing file is not an error -- the loader falls through.
  process.env.TIDE_ENV_FILE = join(TMP, 'does-not-exist.env');
  env = (await import('./env.js?case=3')).loadEnv();
  check('missing file does not throw', typeof env, 'object');

  // 4. Values without a key separator are ignored.
  const junk = join(TMP, 'junk.env');
  writeFileSync(junk, 'garbage line\n=novalue\nGOOD=yes\n');
  process.env.TIDE_ENV_FILE = junk;
  env = (await import('./env.js?case=4')).loadEnv();
  check('junk lines are skipped', env.GOOD, 'yes');
  check('junk line is not a key', env.garbage, undefined);

  delete process.env.TIDE_ENV_FILE;
  rmSync(TMP, { recursive: true, force: true });

  console.log(failures === 0 ? '\nall tests passed' : `\n${failures} test(s) failed`);
  process.exit(failures === 0 ? 0 : 1);
}

main();
